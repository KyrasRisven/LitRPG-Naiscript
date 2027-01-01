import type {
  CompiledRuleset,
  ConditionalFlag,
  SettingDef,
  SettingOptionDef,
  StoreState,
} from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';

function normalizeOptions(options?: Array<SettingOptionDef | string>): Array<{ value: string; label: string }> {
  if (!Array.isArray(options)) return [];
  return options
    .map((o) =>
      typeof o === 'string'
        ? { value: o, label: o }
        : { value: String(o?.value ?? ''), label: String(o?.label ?? o?.value ?? '') }
    )
    .filter((o) => o.value.length > 0);
}

export function hasSpeechGagSupport(compiled: CompiledRuleset): boolean {
  const m = compiled.manifest;
  if (m.speechGag) return true;
  const caps = m.equipment?.capabilities || [];
  if (caps.includes('speech') || caps.includes('clear_speech')) return true;
  const isGagCaps = (arr?: string[]) => Array.isArray(arr) && arr.some((c) => c === 'speech' || c === 'clear_speech');
  for (const rDef of Object.values(m.restraints?.restraints || {})) {
    if (rDef?.gagLevel !== undefined || rDef?.gagStyle !== undefined || isGagCaps(rDef?.blocksCapabilities)) return true;
  }
  for (const iDef of Object.values(m.items || {})) {
    if (
      iDef?.gagLevel !== undefined ||
      iDef?.gagStyle !== undefined ||
      iDef?.restraint?.gagLevel !== undefined ||
      iDef?.restraint?.gagStyle !== undefined ||
      isGagCaps(iDef?.blocksCapabilities)
    ) {
      return true;
    }
  }
  for (const cDef of Object.values(m.conditions || {})) {
    if (cDef?.gagLevel !== undefined || cDef?.gagStyle !== undefined || isGagCaps(cDef?.blocksCapabilities)) return true;
  }
  return false;
}

/**
 * Returns manifest-defined settings plus built-in toggles when applicable.
 */
export function getEffectiveSettingDefs(compiled: CompiledRuleset): SettingDef[] {
  const defs: SettingDef[] = [...(compiled.manifest.settings || [])];
  const hasAutoStage = defs.some((d) => d.key === 'autoApplyStage');
  if (!hasAutoStage && compiled.manifest.stage) {
    defs.push({
      key: 'autoApplyStage',
      label: 'Auto-Apply Scene',
      description: 'Automatically apply Observer-detected stage/location changes.',
      type: 'boolean',
      default: compiled.manifest.observer?.autoApplyStage === true,
      group: 'Observer',
    });
  }
  if ((compiled.manifest.aiTurnActions?.length || 0) > 0 && !defs.some((d) => d.key === 'batchAiTurns')) {
    defs.push({
      key: 'batchAiTurns',
      label: 'Batch AI Turns',
      description: 'Combine consecutive AI enemy turns into one cohesive wave before the next player turn.',
      type: 'boolean',
      default: true,
      group: 'Combat',
    });
  }
  if (compiled.id !== 'unloaded' && !defs.some((d) => d.key === 'autoParagraphBreak')) {
    defs.push({
      key: 'autoParagraphBreak',
      label: 'Auto Newline After Turn',
      description: 'Automatically insert a paragraph break after a turn completes when documentEdit is allowed.',
      type: 'boolean',
      default: true,
      group: 'Combat',
    });
  }
  if (hasSpeechGagSupport(compiled) && !defs.some((d) => d.key === 'gagSpeech')) {
    defs.push({
      key: 'gagSpeech',
      label: 'Gag Speech Filter',
      description: 'Automatically muffle Say dialogue when the speaking character is gagged (partial or full).',
      type: 'enum',
      default: 'say_only',
      options: [
        { value: 'say_only', label: 'Say Only' },
        { value: 'say_and_do_quotes', label: 'Say + Do Quotes' },
        { value: 'off', label: 'Off' },
      ],
      group: 'Roleplay',
    });
  }
  return defs;
}

function coerceSettingValue(def: SettingDef, raw: any): boolean | string | number {
  if (def.type === 'boolean') {
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'number') return raw !== 0;
    const low = String(raw ?? '').trim().toLowerCase();
    if (low === 'true' || low === 'on' || low === 'yes' || low === '1') return true;
    if (low === 'false' || low === 'off' || low === 'no' || low === '0') return false;
    return Boolean(def.default);
  }
  if (def.type === 'enum') {
    const opts = normalizeOptions(def.options);
    const q = String(raw ?? '').trim().toLowerCase();
    const hit = opts.find((o) => o.value.toLowerCase() === q || o.label.toLowerCase() === q);
    return hit ? hit.value : String(def.default);
  }
  const n = Number(raw);
  let val = Number.isFinite(n) ? n : Number(def.default);
  if (typeof def.min === 'number') val = Math.max(def.min, val);
  if (typeof def.max === 'number') val = Math.min(def.max, val);
  return val;
}

export function resolveSettingsMap(
  compiled: CompiledRuleset,
  store: StoreState
): Record<string, boolean | string | number> {
  const out: Record<string, boolean | string | number> = {
    observerEnabled: Boolean(store.ui?.observerEnabled),
    aiPlannerEnabled: Boolean(store.ui?.aiPlannerEnabled),
  };
  const stored = store.settings && typeof store.settings === 'object' ? store.settings : {};
  for (const def of getEffectiveSettingDefs(compiled)) {
    if (def.key in stored) {
      out[def.key] = coerceSettingValue(def, stored[def.key]);
    } else {
      out[def.key] = def.default;
    }
  }
  for (const [k, v] of Object.entries(stored)) {
    if (!(k in out) && (typeof v === 'boolean' || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)))) {
      out[k] = v;
    }
  }
  return out;
}

export function buildSettingsEvalContext(
  compiled: CompiledRuleset,
  store: StoreState,
  extraCtx: Record<string, any> = {}
): Record<string, any> {
  const actor = store.actors[store.activeActorId];
  const computed = actor ? getActorComputed(compiled, store, actor.id) : null;
  const condMap: Record<string, boolean> = {};
  for (const c of actor?.conditions || []) condMap[c.key] = true;
  return {
    actor,
    self: actor,
    attr: computed?.attr || {},
    mod: computed?.mod || {},
    derived: computed?.derived || {},
    res: actor?.res || {},
    resMax: actor?.resMax || {},
    flags: actor?.flags || {},
    cond: condMap,
    world: store.world,
    stage: store.stage,
    settings: resolveSettingsMap(compiled, store),
    ...extraCtx,
  };
}

export function evalConditionFlag(
  flag: ConditionalFlag | undefined,
  ctx: Record<string, any>,
  fallback = false
): boolean {
  if (typeof flag === 'boolean') return flag;
  if (typeof flag === 'string' && flag.trim()) {
    return Boolean(evalExpr(flag, ctx).value);
  }
  return fallback;
}

export function getVisibleSettings(compiled: CompiledRuleset, store: StoreState): SettingDef[] {
  const defs = getEffectiveSettingDefs(compiled);
  const ctx = buildSettingsEvalContext(compiled, store);
  return defs.filter((def) => !def.when || Boolean(evalExpr(def.when, ctx).value));
}

export function formatSettingValue(def: SettingDef, value: boolean | string | number): string {
  if (def.type === 'boolean') return value ? 'On' : 'Off';
  if (def.type === 'enum') {
    const opts = normalizeOptions(def.options);
    const hit = opts.find((o) => o.value === value);
    return hit ? hit.label : String(value);
  }
  return String(value);
}

export function setSettingValue(
  compiled: CompiledRuleset,
  store: StoreState,
  key: string,
  rawVal: any
): { ok: boolean; key: string; value: boolean | string | number; label: string; message: string } {
  const q = String(key || '').trim().toLowerCase();
  const defs = getEffectiveSettingDefs(compiled);
  const def = defs.find((d) => d.key.toLowerCase() === q || d.label.toLowerCase() === q);
  if (!def) {
    return {
      ok: false,
      key,
      value: false,
      label: key,
      message: `Unknown setting '${key}'.${defs.length ? ` Available: ${defs.map((d) => d.key).join(', ')}` : ''}`,
    };
  }
  if (!store.settings) store.settings = {};
  let nextVal: boolean | string | number;
  if (def.type === 'boolean' && String(rawVal ?? '').trim().toLowerCase() === 'toggle') {
    const cur = resolveSettingsMap(compiled, store)[def.key];
    nextVal = !Boolean(cur);
  } else {
    nextVal = coerceSettingValue(def, rawVal);
  }
  store.settings[def.key] = nextVal;
  store.stateRev++;
  return {
    ok: true,
    key: def.key,
    value: nextVal,
    label: def.label,
    message: `${def.label}: ${formatSettingValue(def, nextVal)}`,
  };
}

export function cycleSettingValue(
  compiled: CompiledRuleset,
  store: StoreState,
  key: string,
  delta = 1
): { ok: boolean; key: string; value: boolean | string | number; label: string; message: string } {
  const q = String(key || '').trim().toLowerCase();
  const def = getEffectiveSettingDefs(compiled).find((d) => d.key.toLowerCase() === q || d.label.toLowerCase() === q);
  if (!def) {
    return { ok: false, key, value: false, label: key, message: `Unknown setting '${key}'.` };
  }
  const cur = resolveSettingsMap(compiled, store)[def.key];
  let nextVal: boolean | string | number = cur;
  if (def.type === 'boolean') {
    nextVal = !Boolean(cur);
  } else if (def.type === 'enum') {
    const opts = normalizeOptions(def.options);
    if (opts.length > 0) {
      const idx = Math.max(0, opts.findIndex((o) => o.value === cur));
      nextVal = opts[(idx + delta + opts.length) % opts.length].value;
    }
  } else {
    const step = def.step ?? 1;
    let n = Number(cur) + step * delta;
    if (typeof def.min === 'number') n = Math.max(def.min, n);
    if (typeof def.max === 'number') n = Math.min(def.max, n);
    nextVal = n;
  }
  return setSettingValue(compiled, store, def.key, nextVal);
}

export function resetSettings(_compiled: CompiledRuleset, store: StoreState): { ok: boolean; message: string } {
  store.settings = {};
  store.stateRev++;
  return { ok: true, message: 'Reset all settings to manifest defaults.' };
}
