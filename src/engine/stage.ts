import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, Rng, SceneModeDef, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getFacilityDef } from '../manifest/itemEffects.ts';
import { getActorComputed } from '../state/cache.ts';
import { dispatchHooks, executeHookActions } from './hooks.ts';
import { resolveSettingsMap } from './settings.ts';
import { resolveMatrixCellSubOption, rollTable } from './tablesDecks.ts';
import { applyResourceDelta } from './transactions.ts';
import { endTurnTracker, startTurnTracker } from './turns.ts';

function syncStageFacilitiesFromLabels(compiled: CompiledRuleset, store: StoreState, labels: any): void {
  const list = Array.isArray(labels) ? labels : (typeof labels === 'string' && labels.trim() ? [labels] : []);
  const prevSynced: string[] = Array.isArray(store.stage.fields._syncedFacilityKeys)
    ? store.stage.fields._syncedFacilityKeys
    : [];
  const prevSet = new Set(prevSynced);
  const retained = (store.stage.facilities || []).filter((k) => !prevSet.has(k));
  const nextSynced: string[] = [];
  for (const lbl of list) {
    const def = getFacilityDef(compiled, String(lbl || '').trim());
    if (def && !nextSynced.includes(def.key)) {
      nextSynced.push(def.key);
    }
  }
  const merged = [...retained];
  for (const k of nextSynced) {
    if (!merged.includes(k)) merged.push(k);
  }
  store.stage.facilities = merged;
  store.stage.fields._syncedFacilityKeys = nextSynced;
}

export function initStageDefaults(compiled: CompiledRuleset, store: StoreState): void {
  const def = compiled.manifest.stage;
  if (!def) return;
  if (!store.stage.name) {
    store.stage.name = def.defaultName || def.label;
  }
  for (const f of def.fields || []) {
    if (!(f.key in store.stage.fields) && f.defaultValue !== undefined) {
      store.stage.fields[f.key] = f.defaultValue;
    }
  }
}

export function buildEncounterTable(
  compiled: CompiledRuleset,
  store: StoreState
): Array<{ slot: number; actorId?: string; label: string }> {
  const def = compiled.manifest.stage;
  const size = def?.encounterTableSize || 0;
  if (size <= 0) {
    store.stage.encounterTable = [];
    return [];
  }

  const actors = Object.values(store.actors);
  const table: Array<{ slot: number; actorId?: string; label: string }> = [];
  for (let i = 0; i < Math.min(actors.length, size); i++) {
    table.push({ slot: i + 1, actorId: actors[i].id, label: actors[i].name });
  }

  const fillActor = def?.encounterFillRole
    ? actors.find((a) => a.role === def.encounterFillRole)
    : undefined;
  const fillLabel = fillActor?.name || def?.encounterFillLabel || '';

  while (fillLabel && table.length < size) {
    table.push({
      slot: table.length + 1,
      ...(fillActor ? { actorId: fillActor.id } : {}),
      label: fillLabel,
    });
  }

  store.stage.encounterTable = table;
  store.stateRev++;
  return table;
}

export function rollStageEncounter(
  compiled: CompiledRuleset,
  store: StoreState,
  deps: { rng?: Rng } = {}
): { ok: boolean; roll: number; entry: { slot: number; actorId?: string; label: string } | null } {
  const rng = deps.rng ?? createRng();
  const table =
    store.stage.encounterTable && store.stage.encounterTable.length > 0
      ? store.stage.encounterTable
      : buildEncounterTable(compiled, store);
  if (table.length === 0) {
    return { ok: false, roll: 0, entry: null };
  }
  const roll = rng.rollDie(table.length);
  const entry = table[roll - 1] || table[0];
  store.ui.primedCue = `Encounter [${roll}]: ${entry.label}`;
  store.stateRev++;
  return { ok: true, roll, entry };
}

function rollMatrixValue(compiled: CompiledRuleset, tableId: string, rng: Rng): string {
  const tDef = compiled.manifest.tables?.[tableId];
  if (!tDef || tDef.kind !== 'matrix_2d' || !tDef.rows?.length || !tDef.cols?.length || !tDef.cells?.length) {
    return '';
  }
  const r = rng.rollDie(tDef.rows.length) - 1;
  const c = rng.rollDie(tDef.cols.length) - 1;
  const raw = String(tDef.cells[Math.min(r, tDef.cells.length - 1)]?.[Math.min(c, (tDef.cells[r]?.length || 1) - 1)] ?? '');
  return resolveMatrixCellSubOption(tDef, raw, rng);
}

/**
 * Generates or re-rolls the active Stage using declarative manifest.stage metadata.
 * Fields execute in order so dependent fields (e.g., Mansion Appearance by World)
 * read the already-rolled parent field.
 */
export async function generateStage(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: {
    name?: string;
    overrides?: Record<string, any>;
    resetTracks?: boolean;
    useDefaults?: boolean;
    rollWeather?: boolean;
    rng?: Rng;
    readShard?: (entryName: string) => Promise<any>;
  } = {}
): Promise<{ ok: boolean; name: string; fields: Record<string, any>; summary: string[] }> {
  const def = compiled.manifest.stage;
  if (!def) {
    return { ok: false, name: store.stage.name, fields: { ...store.stage.fields }, summary: ['No stage defined in ruleset.'] };
  }
  const rng = opts.rng ?? createRng();
  store.stage.name = opts.name || def.defaultName || def.label;
  if (opts.resetTracks !== false) {
    for (const t of compiled.manifest.tracks || []) {
      if (t.scope === 'stage') store.tracks[t.key] = 0;
    }
  }

  const summary: string[] = [];
  const settingsMap = resolveSettingsMap(compiled, store);
  for (const f of def.fields || []) {
    if (f.when && !evalExpr(f.when, { stage: store.stage, world: store.world, settings: settingsMap }, { rng }).value) {
      continue;
    }
    if (opts.overrides && f.key in opts.overrides) {
      store.stage.fields[f.key] = opts.overrides[f.key];
      summary.push(`${f.label}: ${String(opts.overrides[f.key])}`);
      continue;
    }

    let tableId: string | undefined;
    if (f.dependsOnField && f.tableByFieldValue) {
      const parentVal = store.stage.fields[f.dependsOnField];
      tableId = f.tableByFieldValue[String(parentVal)];
    } else {
      tableId = f.rollTableId;
    }

    if (tableId && compiled.manifest.tables?.[tableId]) {
      const tDef = compiled.manifest.tables[tableId];
      const count = Math.max(1, f.rollCount ?? 1);
      const rolledVals: string[] = [];
      for (let i = 0; i < count; i++) {
        let label = '';
        if (tDef.kind === 'matrix_2d') {
          label = rollMatrixValue(compiled, tableId, rng);
        } else {
          const r = await rollTable(compiled, store, tableId, {}, { rng, readShard: opts.readShard });
          label = r.label;
        }
        if (label) rolledVals.push(label);
      }
      store.stage.fields[f.key] = count > 1 || f.kind === 'list' ? rolledVals : rolledVals[0] || '';
      if (f.syncToFacilities) {
        syncStageFacilitiesFromLabels(compiled, store, store.stage.fields[f.key]);
      }
      summary.push(`${f.label}: ${rolledVals.join(', ')}`);
    } else if (f.rollExpr) {
      const val = evalExpr(f.rollExpr, { stage: store.stage, world: store.world }, { rng }).value;
      store.stage.fields[f.key] = val;
      summary.push(`${f.label}: ${String(val)}`);
    } else if (opts.useDefaults && f.defaultValue !== undefined) {
      store.stage.fields[f.key] = f.defaultValue;
      summary.push(`${f.label}: ${String(f.defaultValue)}`);
    } else if (f.kind === 'enum' && Array.isArray(f.options) && f.options.length > 0 && f.defaultValue === undefined) {
      const pick = f.options[rng.rollDie(f.options.length) - 1];
      store.stage.fields[f.key] = pick;
      summary.push(`${f.label}: ${pick}`);
    } else if (f.defaultValue !== undefined) {
      store.stage.fields[f.key] = f.defaultValue;
      summary.push(`${f.label}: ${String(f.defaultValue)}`);
    }
  }

  if (def.encounterTableSize) {
    buildEncounterTable(compiled, store);
  }
  store.stateRev++;
  return { ok: true, name: store.stage.name, fields: { ...store.stage.fields }, summary };
}

export function setStageField(
  compiled: CompiledRuleset,
  store: StoreState,
  key: string,
  rawValue: any
): { ok: boolean; key: string; value: any; message: string } {
  const def = compiled.manifest.stage;
  const fDef = def?.fields?.find((f) => f.key === key || f.key.toLowerCase() === key.toLowerCase());
  const targetKey = fDef?.key || key;
  let value: any = rawValue;

  if (fDef) {
    if (fDef.kind === 'number') {
      value = Number(rawValue);
      if (!Number.isFinite(value)) {
        return { ok: false, key: targetKey, value: rawValue, message: `Invalid number for ${fDef.label}.` };
      }
    } else if (fDef.kind === 'list' && typeof rawValue === 'string') {
      value = rawValue.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (fDef.kind === 'enum' && Array.isArray(fDef.options) && typeof rawValue === 'string') {
      const match = fDef.options.find((o) => o.toLowerCase() === rawValue.trim().toLowerCase());
      if (match) value = match;
    }
  }

  store.stage.fields[targetKey] = value;
  if (fDef?.syncToFacilities) {
    syncStageFacilitiesFromLabels(compiled, store, value);
  }
  store.stateRev++;
  const display = Array.isArray(value) ? value.join(', ') : String(value);
  return { ok: true, key: targetKey, value, message: `${fDef?.label || targetKey}: ${display}` };
}

export function setStageName(store: StoreState, name: string): void {
  store.stage.name = String(name || '').trim();
  store.stateRev++;
}

export function setStageRoundScale(
  compiled: CompiledRuleset,
  store: StoreState,
  scale: string
): boolean {
  const scales = compiled.manifest.resolution?.roundScales;
  if (scales && !(scale in scales)) return false;
  store.stage.roundScale = scale;
  store.stateRev++;
  return true;
}

function buildSceneModeHookCtx(
  compiled: CompiledRuleset,
  store: StoreState,
  prevMode: string,
  nextMode: string
): Record<string, any> {
  const actor = store.actors[store.activeActorId];
  const settingsMap = resolveSettingsMap(compiled, store);
  if (!actor) {
    return { world: store.world, stage: store.stage, settings: settingsMap, prevMode, nextMode };
  }
  const computed = getActorComputed(compiled, store, actor.id);
  const condMap: Record<string, boolean> = {};
  for (const c of actor.conditions || []) condMap[c.key] = true;
  return {
    actor,
    self: actor,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    res: actor.res,
    resMax: actor.resMax,
    capabilities: computed.capabilities,
    cond: condMap,
    world: store.world,
    stage: store.stage,
    settings: settingsMap,
    prevMode,
    nextMode,
  };
}

export function matchesSceneMode(modes: string[] | undefined, activeModeKey: string): boolean {
  if (!activeModeKey || !Array.isArray(modes) || modes.length === 0) return true;
  return modes.includes(activeModeKey);
}

export function getActiveSceneMode(
  compiled: CompiledRuleset,
  store: StoreState
): { key: string; def: SceneModeDef } | null {
  if (compiled.featureFlags?.sceneModes === false) return null;
  const modes = compiled.manifest.sceneModes;
  if (!modes || typeof modes !== 'object') return null;
  const keys = Object.keys(modes);
  if (keys.length === 0) return null;
  const cur = store.stage.mode;
  if (cur && cur in modes) return { key: cur, def: modes[cur] };
  const defKey = compiled.manifest.defaultSceneMode;
  if (defKey && defKey in modes) return { key: defKey, def: modes[defKey] };
  return { key: keys[0], def: modes[keys[0]] };
}

export function setSceneMode(
  compiled: CompiledRuleset,
  store: StoreState,
  modeKey: string,
  opts: { rng?: Rng; force?: boolean } = {}
): { ok: boolean; changed: boolean; mode: string; prevMode: string; label: string; message: string } {
  const modes = compiled.manifest.sceneModes;
  const prevMode = store.stage.mode || '';
  if (!modes || typeof modes !== 'object' || Object.keys(modes).length === 0) {
    return {
      ok: false,
      changed: false,
      mode: prevMode,
      prevMode,
      label: '',
      message: 'No scene modes defined for this ruleset.',
    };
  }
  const query = String(modeKey || '').trim().toLowerCase();
  const matchedEntry = Object.entries(modes).find(
    ([k, d]) => k.toLowerCase() === query || String(d?.label || '').trim().toLowerCase() === query
  );
  if (!matchedEntry) {
    return {
      ok: false,
      changed: false,
      mode: prevMode,
      prevMode,
      label: '',
      message: `Unknown scene mode '${String(modeKey || '').trim()}'. Available: ${Object.keys(modes).join(', ')}.`,
    };
  }
  const [resolvedKey, nextDef] = matchedEntry;
  if (prevMode === resolvedKey && !opts.force) {
    store.ui.suggestedSceneMode = null;
    return {
      ok: true,
      changed: false,
      mode: resolvedKey,
      prevMode,
      label: nextDef.label,
      message: `Scene mode is already ${nextDef.label}.`,
    };
  }

  const rng = opts.rng ?? createRng();
  const ctx = buildSceneModeHookCtx(compiled, store, prevMode, resolvedKey);

  if (prevMode && modes[prevMode]) {
    if (Array.isArray(modes[prevMode].onExit) && modes[prevMode].onExit!.length > 0) {
      executeHookActions(compiled, store, modes[prevMode].onExit, ctx, { rng, applyResourceDelta });
    }
    dispatchHooks(compiled, store, 'onSceneModeExit', ctx, { rng, applyResourceDelta });
  }

  store.stage.mode = resolvedKey;
  store.ui.suggestedSceneMode = null;

  if (nextDef.roundScale) {
    setStageRoundScale(compiled, store, nextDef.roundScale);
  }
  if (nextDef.turnsMode === 'active') {
    if (!store.turns?.active && Object.keys(store.actors).length > 0) {
      startTurnTracker(compiled, store, { rng });
    }
  } else if (nextDef.turnsMode === 'paused') {
    if (store.turns?.active) {
      endTurnTracker(store);
    }
  }
  if (nextDef.aiPlanner === 'enabled') {
    store.ui.aiPlannerEnabled = true;
  } else if (nextDef.aiPlanner === 'disabled') {
    store.ui.aiPlannerEnabled = false;
    store.ui.pendingTurnPlan = null;
  }

  ctx.stage = store.stage;
  if (Array.isArray(nextDef.onEnter) && nextDef.onEnter.length > 0) {
    executeHookActions(compiled, store, nextDef.onEnter, ctx, { rng, applyResourceDelta });
  }
  dispatchHooks(compiled, store, 'onSceneModeEnter', ctx, { rng, applyResourceDelta });

  store.stateRev++;
  return {
    ok: true,
    changed: true,
    mode: resolvedKey,
    prevMode,
    label: nextDef.label,
    message: `Scene mode: ${nextDef.label}`,
  };
}

export function formatStageSummary(compiled: CompiledRuleset, store: StoreState): string {
  const def = compiled.manifest.stage;
  if (!def) return 'No stage defined.';
  const parts: string[] = [];
  for (const f of def.fields || []) {
    const val = store.stage.fields[f.key];
    if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
    parts.push(`${f.label}=${Array.isArray(val) ? val.join(', ') : String(val)}`);
  }
  const head = store.stage.name ? `${def.label} (${store.stage.name})` : def.label;
  return parts.length > 0 ? `${head}: ${parts.join(' · ')}` : `${head}: Unrolled`;
}
