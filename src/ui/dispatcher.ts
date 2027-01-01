import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { getActorUnlockedAchievements, unlockAchievement } from '../engine/achievements.ts';
import {
  attemptEscape,
  GARMENT_STATES,
  getActiveRestraints,
  setSlotDamaged,
  setSlotGarmentState,
  tidyActorClothing,
  toggleEquipSlot,
  unequipItem,
} from '../engine/bodyGear.ts';
import {
  addStageFacility,
  equipCatalogItem,
  equipCostume,
  getCatalogCostumes,
  getSimpleInventory,
  grantCatalogItem,
  removeInventoryItem,
  removeStageFacility,
  rollAndGrantItem,
  setItemMode,
  unequipCatalogItem,
  useFacilityAction,
  useItemAction,
  usePowerAction,
} from '../engine/itemsFacilities.ts';
import {
  applyPresetToSpec,
  createActorGenDraft,
  endEncounter,
  generateActorFromSpec,
  getExactAgeConfig,
  isExactAgeEnabledForRole,
  spawnEncounter,
} from '../engine/actorGenerator.ts';
import { runChargen, startChargenWizard } from '../engine/chargen.ts';
import {
  buildOpeningScenePrompt,
  createStoryStartDraft,
  getStoryStartScenarios,
  prepareStoryWorldAndCast,
} from '../engine/storyStart.ts';
import {
  formatSettingValue,
  getVisibleSettings,
  resetSettings,
  resolveSettingsMap,
  setSettingValue,
  evalConditionFlag,
  buildSettingsEvalContext,
} from '../engine/settings.ts';
import {
  buildPartialGagAnHint,
  garbleSpeechText,
  resolveActorGagState,
  resolveSpeakingPlayerActor,
} from '../engine/speechGag.ts';
import { dispatchHooks } from '../engine/hooks.ts';
import { runCheck } from '../engine/resolution.ts';
import {
  formatStageSummary,
  generateStage,
  buildEncounterTable,
  getActiveSceneMode,
  rollStageEncounter,
  setSceneMode,
  setStageField,
  setStageName,
} from '../engine/stage.ts';
import { rollTable } from '../engine/tablesDecks.ts';
import {
  advanceTimeMinutes,
  invokeSafetyOverride,
  rollWorldWeather,
  setWorldVar,
} from '../engine/timeAndSafety.ts';
import { commitPendingTurnPlan, runAiTurnAction, stageAiTurnPlan } from '../engine/aiTurn.ts';
import {
  advanceTurn,
  endTurnTracker,
  getCurrentTurnInfo,
  setTurnActor,
  startTurnTracker,
  toggleAutoAdvanceTurns,
} from '../engine/turns.ts';
import { applyResourceDelta, executeSpendAction } from '../engine/transactions.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActiveActorPowerDefs } from '../manifest/itemEffects.ts';
import { createHomebrewDraft, listOverlayEntries } from '../engine/homebrew.ts';
import {
  applyClassToActor,
  changeActorRole,
  findClassDef,
  getActorClassFeatures,
  getClassesForRole,
  recalcActorResources,
  rollActorBehaviorHint,
  setActorPlayerControlled,
} from '../manifest/rolesClasses.ts';
import { buildCharacterAppearance } from '../narrative/appearance.ts';
import { listAiPromptTypes, resolveAiPrompt } from '../narrative/prompts.ts';
import { undoSnapshot } from '../state/snapshots.ts';
import { createInitialActor } from '../state/store.ts';
import { renderBottomBar, renderSidebarHeader } from './headerAndBar.ts';
import { uiCol } from './primitives.ts';
import { renderBodyTab } from './tabs/bodyTab.ts';
import { renderPlayTab } from './tabs/playTab.ts';
import { renderRollTab } from './tabs/rollTab.ts';
import { renderSheetTab } from './tabs/sheetTab.ts';
import { renderSystemTab } from './tabs/systemTab.ts';

export { renderBottomBar };

export function renderSidebarPanel(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any> = {}
): any {
  const header = renderSidebarHeader(compiled, store, actions);
  let body: any[];
  switch (store.ui.activeTab) {
    case 'roll': body = renderRollTab(compiled, store, actions); break;
    case 'sheet': body = renderSheetTab(compiled, store, actions); break;
    case 'body': body = renderBodyTab(compiled, store, actions); break;
    case 'system': body = renderSystemTab(compiled, store, actions); break;
    case 'play':
    default: body = renderPlayTab(compiled, store, actions); break;
  }

  return {
    type: 'sidebarPanel',
    id: 'ttrpg-interpreter-panel',
    name: compiled.manifest.ui?.panelTitle || compiled.manifest.name,
    content: [uiCol([...header, ...body])],
  };
}

export function createUiDispatcher(
  api: any,
  getState: () => { compiled: CompiledRuleset; store: StoreState; actions?: Record<string, any> }
): { requestUpdate: () => Promise<void> } {
  let updating = false;
  let queued = false;

  async function requestUpdate(): Promise<void> {
    if (updating) {
      queued = true;
      return;
    }
    updating = true;
    try {
      do {
        queued = false;
        const { compiled, store, actions } = getState();
        const extensions: any[] = [renderSidebarPanel(compiled, store, actions || {})];
        if (compiled.manifest.ui?.bottomBar?.enabled !== false) {
          extensions.push(renderBottomBar(compiled, store, actions || {}));
        }
        await api.v1.ui.update(extensions);
      } while (queued);
    } finally {
      updating = false;
    }
  }

  return { requestUpdate };
}

function handleActorAgeCommand(
  compiled: CompiledRuleset,
  store: StoreState,
  rawArg: string,
  deps: Record<string, any>
): { ok: boolean; message: string } {
  const actor = store.actors[store.activeActorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const arg = String(rawArg || '').trim();
  const argLow = arg.toLowerCase();
  if (!arg) {
    return actor.flags.age !== undefined && actor.flags.age !== ''
      ? { ok: true, message: `${actor.name}'s age: ${actor.flags.age}` }
      : { ok: true, message: `${actor.name}'s age is not set. Use /age <number|roll>.` };
  }
  if (argLow === 'roll') {
    const rng = deps.rng ?? createRng();
    let expr: string | undefined = typeof actor.flags.ageExpr === 'string' ? actor.flags.ageExpr : undefined;
    if (!expr) {
      for (const name of actor.archetypes || []) {
        const cls = findClassDef(compiled, name);
        if (cls?.flagRolls?.age) {
          expr = cls.flagRolls.age;
          break;
        }
      }
    }
    const ageStep = (compiled.manifest.chargen || []).find(
      (st) => st.kind === 'roll_flag' && String(st.config?.flagKey || st.id) === 'age'
    );
    if (!expr) {
      expr = ageStep?.config?.roleExprMap?.[actor.role] || ageStep?.config?.expr || 'd66';
    }
    let val = Math.floor(Number(evalExpr(expr, { actor, attr: actor.attr, res: actor.res }, { rng }).value ?? 0));
    if (typeof ageStep?.config?.min === 'number') val = Math.max(ageStep.config.min, val);
    if (typeof ageStep?.config?.max === 'number') val = Math.min(ageStep.config.max, val);
    actor.flags.age = val;
    actor.flags.ageExpr = expr;
    store.stateRev++;
    return { ok: true, message: `Rolled ${actor.name}'s age: ${val} (${expr}).` };
  }
  const parsed = Number(arg);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false, message: 'Usage: /age [number|roll]' };
  }
  const val = Math.floor(parsed);
  actor.flags.age = val;
  store.stateRev++;
  return { ok: true, message: `Set ${actor.name}'s age to ${val}.` };
}

function handleActorBehaviorCommand(
  compiled: CompiledRuleset,
  store: StoreState,
  rawArg: string,
  deps: Record<string, any>
): { ok: boolean; message: string } {
  const actor = store.actors[store.activeActorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const arg = String(rawArg || '').trim();
  const argLow = arg.toLowerCase();
  if (!arg) {
    if (actor.playerControlled) {
      return { ok: true, message: `${actor.name} is Player Controlled (AI behavior hints disabled). Use /player off to enable AI control.` };
    }
    const cur = typeof actor.flags?.aiBehaviorHint === 'string' ? actor.flags.aiBehaviorHint.trim() : '';
    return cur
      ? { ok: true, message: `${actor.name}'s AI Behavior: ${cur}` }
      : { ok: true, message: `${actor.name} has no AI Behavior hint set. Use /behavior roll or /behavior set <text>.` };
  }
  if (argLow === 'roll') {
    if (actor.playerControlled) {
      return { ok: false, message: `${actor.name} is marked Player Controlled (AI behavior hints disabled). Use /player off to enable AI control.` };
    }
    const rolled = rollActorBehaviorHint(compiled, actor, { rng: deps.rng, avoidCurrent: true });
    if (!rolled) {
      return { ok: false, message: `No AI Behavior hints defined for ${actor.name}'s role or class.` };
    }
    store.stateRev++;
    return { ok: true, message: `${actor.name}'s AI Behavior: ${rolled}` };
  }
  if (argLow === 'clear') {
    actor.flags.aiBehaviorHint = '';
    store.stateRev++;
    return { ok: true, message: `Cleared ${actor.name}'s AI Behavior hint.` };
  }
  if (argLow.startsWith('set ')) {
    if (actor.playerControlled) {
      return { ok: false, message: `${actor.name} is marked Player Controlled (AI behavior hints disabled). Use /player off to enable AI control.` };
    }
    const text = arg.slice(4).trim();
    if (!text) return { ok: false, message: 'Usage: /behavior set <text>' };
    actor.flags.aiBehaviorHint = text;
    store.stateRev++;
    return { ok: true, message: `Set ${actor.name}'s AI Behavior: ${text}` };
  }
  return { ok: false, message: 'Usage: /behavior [roll|set <text>|clear]' };
}

function handleActorPlayerCommand(
  compiled: CompiledRuleset,
  store: StoreState,
  rawArg: string,
  deps: Record<string, any>
): { ok: boolean; message: string } {
  const actor = store.actors[store.activeActorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const argLow = String(rawArg || '').trim().toLowerCase();
  if (!argLow) {
    return { ok: true, message: `${actor.name} is ${actor.playerControlled ? 'Player Controlled' : 'AI Controlled'}.` };
  }
  if (argLow === 'on' || argLow === 'true') {
    return setActorPlayerControlled(compiled, store, actor.id, true, { rng: deps.rng });
  }
  if (argLow === 'off' || argLow === 'false') {
    return setActorPlayerControlled(compiled, store, actor.id, false, { rng: deps.rng });
  }
  if (argLow === 'toggle') {
    return setActorPlayerControlled(compiled, store, actor.id, !actor.playerControlled, { rng: deps.rng });
  }
  return { ok: false, message: 'Usage: /player [on|off|toggle]' };
}

export async function runSlashCommand(
  compiled: CompiledRuleset,
  store: StoreState,
  rawCmd: string,
  deps: Record<string, any> = {}
): Promise<{ ok: boolean; message: string }> {
  const cmd = String(rawCmd || '').trim();
  if (!cmd) return { ok: false, message: 'Empty command.' };
  const low = cmd.toLowerCase();

  if (low === '/encounter' || low.startsWith('/encounter ')) {
    const rest = cmd.slice(10).trim();
    const restLow = rest.toLowerCase();
    const templates = compiled.manifest.actorGenerator?.encounterTemplates || [];
    if (restLow === 'list') {
      return templates.length > 0
        ? { ok: true, message: `Encounters: ${templates.map((t) => `${t.id} (${t.label})`).join(', ')}` }
        : { ok: false, message: 'No encounterTemplates defined for this ruleset.' };
    }
    if (restLow === 'end') {
      return endEncounter(compiled, store, { rng: deps.rng });
    }
    const arg = restLow.startsWith('spawn ') ? rest.slice(6).trim() : (rest || 'random');
    return spawnEncounter(compiled, store, arg, { rng: deps.rng });
  }

  if (low === '/npc' || low.startsWith('/npc ')) {
    const rest = cmd.slice(4).trim();
    const restLow = rest.toLowerCase();
    if (!rest) {
      store.ui.activeTab = 'sheet';
      store.ui.pendingDecision = {
        kind: 'actor_gen',
        prompt: 'Actor Studio',
        draft: createActorGenDraft(compiled, { mode: 'npc_builder' }),
      };
      store.stateRev++;
      return { ok: true, message: 'Opened Actor Studio (Quick NPC).' };
    }
    if (restLow.startsWith('preset ')) {
      const tokens = rest.slice(7).trim().split(/\s+/).filter(Boolean);
      const presetId = tokens[0] || '';
      const nameOverride = tokens.slice(1).join(' ').trim() || undefined;
      const presets = compiled.manifest.actorGenerator?.presets || [];
      const preset = presets.find(
        (p) => p.id.toLowerCase() === presetId.toLowerCase() || p.label.toLowerCase() === presetId.toLowerCase()
      );
      if (!preset) {
        return {
          ok: false,
          message: presets.length
            ? `Unknown preset '${presetId}'. Available: ${presets.map((p) => p.id).join(', ')}`
            : 'No actorGenerator presets defined for this ruleset.',
        };
      }
      const spec = applyPresetToSpec(preset, nameOverride);
      const gen = generateActorFromSpec(compiled, store, spec, { rng: deps.rng, commit: true, switchTo: true });
      store.ui.activeTab = 'sheet';
      if (spec.runChargen && (compiled.manifest.chargen?.length || 0) > 0) {
        startChargenWizard(compiled, store, gen.actor.id);
      }
      return { ok: true, message: gen.summary };
    }
    if (restLow.startsWith('gen ')) {
      const tokens = rest.slice(4).trim().split(/\s+/).filter(Boolean);
      const role = tokens[0];
      const kv: Record<string, string> = {};
      for (const tok of tokens.slice(1)) {
        const eq = tok.indexOf('=');
        if (eq > 0) kv[tok.slice(0, eq).toLowerCase()] = tok.slice(eq + 1);
      }
      const axisValues: Record<string, string> = {};
      const axisAliasMap: Record<string, string> = {};
      for (const ax of compiled.manifest.actorGenerator?.axes || []) {
        axisAliasMap[ax.key.toLowerCase()] = ax.key;
        for (const al of ax.cliAliases || []) axisAliasMap[al.toLowerCase()] = ax.key;
      }
      const numericAge = kv.age && /^\d+$/.test(kv.age) && isExactAgeEnabledForRole(compiled, role)
        ? Number(kv.age)
        : undefined;
      const ageAxisKey = getExactAgeConfig(compiled).ageAxisKey;
      if (Object.keys(axisAliasMap).length > 0) {
        for (const [k, v] of Object.entries(kv)) {
          if (numericAge !== undefined && (k === 'age' || axisAliasMap[k] === ageAxisKey)) {
            continue;
          }
          if (axisAliasMap[k]) axisValues[axisAliasMap[k]] = v;
        }
      }
      if (Object.keys(axisValues).length === 0) {
        if (kv.template) axisValues.roleTemplate = kv.template;
        if (kv.roletemplate) axisValues.roleTemplate = kv.roletemplate;
        if (numericAge === undefined && kv.age) axisValues.ageCurve = kv.age;
        if (kv.agecurve) axisValues.ageCurve = kv.agecurve;
        if (kv.apex) axisValues.apexAge = kv.apex;
        if (kv.apexage) axisValues.apexAge = kv.apexage;
        if (kv.size) axisValues.size = kv.size;
        if (kv.susc) axisValues.susceptibility = kv.susc;
        if (kv.susceptibility) axisValues.susceptibility = kv.susceptibility;
      }
      const spec = {
        role,
        name: kv.name ? kv.name.replace(/_/g, ' ') : undefined,
        level: kv.lv ? Number(kv.lv) : kv.level ? Number(kv.level) : undefined,
        ...(numericAge !== undefined ? { age: numericAge } : {}),
        archetype: kv.class || kv.archetype,
        axisValues,
      };
      const gen = generateActorFromSpec(compiled, store, spec, { rng: deps.rng, commit: true, switchTo: true });
      store.ui.activeTab = 'sheet';
      return { ok: true, message: gen.summary };
    }
    if (restLow.startsWith('ai ')) {
      const concept = rest.slice(3).trim();
      if (!concept) return { ok: false, message: 'Usage: /npc ai <concept description>' };
      if (typeof deps.onAiActorDraft === 'function') {
        return await deps.onAiActorDraft(concept);
      }
      return { ok: false, message: 'AI Actor Draft unavailable in this context.' };
    }
    if (restLow === 'extract') {
      if (typeof deps.onExtractNpcFromStory === 'function') {
        return await deps.onExtractNpcFromStory();
      }
      return { ok: false, message: 'AI Story Extract unavailable in this context.' };
    }
    return { ok: false, message: 'Usage: /npc [preset <id> [name]|gen <role> [lv=N] [template=...] [age=...] [size=...] [susc=...] [class=...] [name=...]|ai <concept>|extract]' };
  }

  if (low === '/say' || low.startsWith('/say ')) {
    const spoken = cmd.slice(4).trim();
    const speaker = resolveSpeakingPlayerActor(compiled, store) || store.actors[store.activeActorId];
    if (!speaker) return { ok: false, message: 'No active character.' };
    const gag = resolveActorGagState(compiled, store, speaker.id);
    if (!spoken) {
      const status = gag.state === 'none'
        ? 'ungagged'
        : `${gag.state} gag (Lv.${gag.level}, ${gag.style}${gag.primarySource ? `: ${gag.primarySource}` : ''})`;
      return { ok: true, message: `Usage: /say <text> — ${speaker.name} is ${status}.` };
    }
    if (gag.state === 'none') {
      return { ok: true, message: `${speaker.name} says: "${spoken}" (ungagged)` };
    }
    const cfg = compiled.manifest.speechGag;
    const garbled = garbleSpeechText(spoken, gag, {
      preserveEmotes: cfg?.preserveEmotes !== false,
      preserveOoc: cfg?.preserveOoc !== false,
    });
    const srcLabel = gag.primarySource || (gag.state === 'full' ? 'Full Gag' : 'Partial Gag');
    if (gag.state === 'partial') {
      const flagCtx = buildSettingsEvalContext(compiled, store);
      const wantsHint = evalConditionFlag(cfg?.partialHintInAn, flagCtx, true);
      if (wantsHint) {
        const hint = buildPartialGagAnHint(speaker.name, gag, spoken);
        if (hint) {
          store.ui.gagSpeechHint = hint;
          store.stateRev++;
        }
        return { ok: true, message: `${speaker.name} (${srcLabel}) says: "${garbled}" [AN partial-gag hint primed]` };
      }
      return { ok: true, message: `${speaker.name} (${srcLabel}) says: "${garbled}"` };
    }
    if (store.ui.gagSpeechHint) {
      store.ui.gagSpeechHint = '';
      store.stateRev++;
    }
    return { ok: true, message: `${speaker.name} (${srcLabel}) tries to speak: "${garbled}"` };
  }

  if (low === '/start' || low.startsWith('/start ')) {
    const rest = cmd.slice(6).trim();
    const restLow = rest.toLowerCase();
    if (!rest) {
      store.ui.activeTab = 'play';
      store.ui.pendingDecision = {
        kind: 'story_start',
        prompt: 'Start Story',
        draft: createStoryStartDraft(compiled, store),
      };
      store.stateRev++;
      return { ok: true, message: 'Opened Start Story setup card.' };
    }
    if (restLow === 'list') {
      const sc = getStoryStartScenarios(compiled);
      const list = sc.length > 0
        ? sc.map((s) => `${s.id} (${s.label})`).join(', ') + ', freeform'
        : 'freeform (no manifest scenarios configured)';
      return { ok: true, message: `Story start scenarios: ${list}` };
    }
    if (restLow === 'skip') {
      store.story = { ...(store.story || { started: false }), dismissed: true };
      if (store.ui.pendingDecision?.kind === 'story_start') store.ui.pendingDecision = null;
      store.stateRev++;
      return { ok: true, message: 'Dismissed Start Story banner.' };
    }
    if (restLow.startsWith('quick')) {
      const scId = rest.slice(5).trim() || undefined;
      const prep = await prepareStoryWorldAndCast(compiled, store, {
        scenarioId: scId,
        autoRollStage: true,
        autoRollWeather: true,
        spawnCast: true,
        launchMode: 'manual',
        rng: deps.rng,
        readShard: deps.readShard,
      });
      store.ui.activeTab = 'play';
      return { ok: prep.ok, message: prep.summary };
    }
    if (restLow.startsWith('ai')) {
      const tail = rest.slice(2).trim();
      const firstSp = tail.indexOf(' ');
      const scId = firstSp > 0 ? tail.slice(0, firstSp).trim() : (tail || undefined);
      const premise = firstSp > 0 ? tail.slice(firstSp + 1).trim() : '';
      if (typeof deps.onStartStoryAi === 'function') {
        return await deps.onStartStoryAi({ scenarioId: scId, premise, autoRollStage: true, autoRollWeather: true, spawnCast: true });
      }
      const prep = await prepareStoryWorldAndCast(compiled, store, {
        scenarioId: scId,
        premise,
        autoRollStage: true,
        autoRollWeather: true,
        spawnCast: true,
        launchMode: 'ai_scene',
        rng: deps.rng,
        readShard: deps.readShard,
      });
      const built = buildOpeningScenePrompt(compiled, store, { scenarioId: scId, premise });
      return { ok: prep.ok, message: `${prep.summary} — ${built.fallbackStarter}` };
    }
    if (restLow.startsWith('generate')) {
      const scId = rest.slice(8).trim() || undefined;
      if (typeof deps.onStartStoryEditorGenerate === 'function') {
        return await deps.onStartStoryEditorGenerate({ scenarioId: scId, autoRollStage: true, autoRollWeather: true, spawnCast: true });
      }
      const prep = await prepareStoryWorldAndCast(compiled, store, {
        scenarioId: scId,
        autoRollStage: true,
        autoRollWeather: true,
        spawnCast: true,
        launchMode: 'editor_generate',
        rng: deps.rng,
        readShard: deps.readShard,
      });
      return { ok: prep.ok, message: `${prep.summary} — Memory & Author's Note primed.` };
    }
    return { ok: false, message: 'Usage: /start [list|quick [scenarioId]|ai [scenarioId] [premise]|generate [scenarioId]|skip]' };
  }

  if (low === '/chargen' || low.startsWith('/chargen ')) {
    const arg = cmd.slice(8).trim();
    if (arg.toLowerCase() === 'wizard') {
      const prompt = startChargenWizard(compiled, store, store.activeActorId);
      return prompt
        ? { ok: true, message: 'Started character creation wizard.' }
        : { ok: false, message: 'No chargen steps defined for this ruleset.' };
    }
    const roleArg = arg && arg.toLowerCase() !== 'auto' ? arg : undefined;
    const res = await runChargen(compiled, store, store.activeActorId, {
      role: roleArg,
      rng: deps.rng,
      readShard: deps.readShard,
    });
    store.ui.activeTab = 'sheet';
    const fallbackRole =
      compiled.manifest.companionSync?.castDefaultRole || Object.keys(compiled.manifest.roles || {})[0] || '';
    return res.stepsRun.length > 0
      ? { ok: true, message: `Generated character (${store.actors[store.activeActorId]?.role || fallbackRole}).` }
      : { ok: false, message: 'No chargen steps defined for this ruleset.' };
  }

  if (low.startsWith('/ruleset ')) {
    const targetId = cmd.slice(9).trim();
    if (typeof deps.onSelectManifest === 'function') {
      await deps.onSelectManifest(targetId, null);
      return { ok: true, message: `Switched ruleset to ${targetId}.` };
    }
    return { ok: false, message: 'Ruleset switching unavailable.' };
  }

  const safetyCmd = compiled.manifest.safetyOverride?.command?.toLowerCase();
  if (safetyCmd && low === safetyCmd && compiled.featureFlags?.safetyOverride !== false) {
    invokeSafetyOverride(compiled, store, store.activeActorId);
    return { ok: true, message: 'Safety override invoked.' };
  }
  if (low === '/undo') {
    const ok = undoSnapshot(store);
    return { ok, message: ok ? 'Reverted snapshot.' : 'No snapshot available.' };
  }
  if (low === '/mode' || low.startsWith('/mode ')) {
    const arg = cmd.slice(5).trim();
    const argLow = arg.toLowerCase();
    const modes = compiled.manifest.sceneModes;
    if (!modes || Object.keys(modes).length === 0) {
      return { ok: false, message: 'No scene modes defined for this ruleset.' };
    }
    if (!arg || argLow === 'list') {
      const cur = getActiveSceneMode(compiled, store);
      const list = Object.entries(modes).map(([k, d]) => `${k} [${d.label}]`).join(', ');
      return {
        ok: true,
        message: `Scene mode: ${cur ? cur.def.label : 'none'}. Available: ${list}`,
      };
    }
    const res = setSceneMode(compiled, store, arg, { rng: deps.rng });
    return { ok: res.ok, message: res.message };
  }
  if (low === '/sync') {
    if (typeof deps.onSyncMemoryAndAn === 'function') {
      const res = await deps.onSyncMemoryAndAn(true);
      return {
        ok: Boolean(res?.ok),
        message: res?.ok
          ? "Synced Memory & Author's Note."
          : "Memory/AN sync failed or needs 'storyEdit' permission.",
      };
    }
    return { ok: false, message: 'Memory/AN sync is only available inside the live host.' };
  }
  if (low === '/reset' || low.startsWith('/reset ') || low === '/clearall' || low.startsWith('/clearall ')) {
    const arg = (low.startsWith('/reset') ? cmd.slice(6) : cmd.slice(9)).trim().toLowerCase();
    if (arg !== 'confirm') {
      return {
        ok: true,
        message: 'Use /reset confirm (or the double-confirm Clear All Data button in System) to erase all LitRPG data.',
      };
    }
    if (typeof deps.onClearAllData === 'function') {
      return await deps.onClearAllData();
    }
    return { ok: false, message: 'Clear all data is only available inside the live host.' };
  }
  if (low.startsWith('/equip ')) {
    const slotKey = cmd.slice(7).trim().toLowerCase();
    const actor = store.actors[store.activeActorId];
    const already = actor?.inventory?.find((i) => i.slot === slotKey && i.equipped);
    if (already) return { ok: true, message: `${already.name || slotKey} is already equipped.` };
    const res = toggleEquipSlot(compiled, store, store.activeActorId, slotKey);
    return { ok: res.ok, message: res.message };
  }
  if (low.startsWith('/unequip ') || low.startsWith('/remove ')) {
    const slotKey = cmd.slice(low.startsWith('/unequip ') ? 9 : 8).trim().toLowerCase();
    const res = unequipItem(compiled, store, store.activeActorId, slotKey);
    return { ok: res.ok, message: res.ok ? `Removed ${slotKey}.` : `Cannot remove ${slotKey}: ${res.reason}.` };
  }
  if (low.startsWith('/damage ')) {
    const slotKey = cmd.slice(8).trim().toLowerCase();
    const res = setSlotDamaged(compiled, store, store.activeActorId, slotKey, true);
    return { ok: res.ok, message: res.message };
  }
  if (low.startsWith('/repair ')) {
    const slotKey = cmd.slice(8).trim().toLowerCase();
    const res = setSlotDamaged(compiled, store, store.activeActorId, slotKey, false);
    return { ok: res.ok, message: res.message };
  }
  if (low.startsWith('/garment ') || low.startsWith('/clothing ')) {
    const rest = cmd.slice(low.startsWith('/garment ') ? 9 : 10).trim();
    const parts = rest.split(/\s+/).filter(Boolean);
    if (parts.length < 2) {
      return { ok: false, message: `Usage: /garment <slot> <${GARMENT_STATES.join('|')}>` };
    }
    const [slotKey, rawState] = parts;
    const res = setSlotGarmentState(compiled, store, store.activeActorId, slotKey, rawState.toLowerCase() as any);
    return { ok: res.ok, message: res.message };
  }
  if (low === '/tidy' || low.startsWith('/tidy ') || low === '/redress') {
    const arg = low.startsWith('/tidy ') ? cmd.slice(6).trim().toLowerCase() : '';
    const includeRemoved = low === '/redress' || arg === 'all';
    const res = tidyActorClothing(compiled, store, store.activeActorId, { includeRemoved });
    return { ok: res.ok, message: res.message };
  }
  if (low === '/achievements' || low.startsWith('/achievements ') || low === '/ach' || low.startsWith('/ach ')) {
    const catalog = compiled.manifest.achievements;
    if (!catalog || Object.keys(catalog).length === 0) {
      return { ok: false, message: 'No achievements defined for this ruleset.' };
    }
    const rest = low.startsWith('/achievements')
      ? cmd.slice(13).trim()
      : cmd.slice(4).trim();
    const restLow = rest.toLowerCase();
    if (!rest || restLow === 'list') {
      const unlocked = getActorUnlockedAchievements(store, store.activeActorId);
      const total = Object.keys(catalog).length;
      if (unlocked.length === 0) {
        return { ok: true, message: `Achievements (0/${total}): none unlocked yet.` };
      }
      return {
        ok: true,
        message: `Achievements (${unlocked.length}/${total}): ${unlocked.map((u) => u.title).join(', ')}`,
      };
    }
    if (restLow.startsWith('unlock ')) {
      const key = rest.slice(7).trim();
      const res = unlockAchievement(compiled, store, key, { rng: deps.rng });
      return { ok: res.ok, message: res.message };
    }
    return { ok: false, message: 'Usage: /ach [list|unlock <key>]' };
  }

  if (low === '/struggle' || low.startsWith('/struggle ')) {
    if (compiled.featureFlags?.restraints === false) {
      return { ok: false, message: 'Restraints are disabled for this ruleset.' };
    }
    const actor = store.actors[store.activeActorId];
    const first = getActiveRestraints(compiled, actor)[0];
    if (!first) return { ok: false, message: 'No active restraint.' };
    const methodArg = cmd.slice(9).trim().toLowerCase();
    const method = methodArg || first.def?.escapeMethods?.[0]?.method || 'struggle';
    if (method === 'ally_rescue') {
      if (typeof deps.onAllyRescue === 'function') {
        return await deps.onAllyRescue(first.key);
      }
      const res = attemptEscape(compiled, store, actor.id, first.key, method);
      if (res.reason === 'no_allies') {
        return { ok: false, message: 'No allies available for rescue.' };
      }
      return { ok: true, message: res.escaped ? `Escaped ${first.label}!` : `${method} failed (${res.roll} vs ${res.dc}).` };
    }
    const res = attemptEscape(compiled, store, actor.id, first.key, method);
    return { ok: true, message: res.escaped ? `Escaped ${first.label}!` : `${method} failed (${res.roll} vs ${res.dc}).` };
  }
  if (low === '/appearance' || low.startsWith('/appearance ') || low === '/look' || low.startsWith('/look ')) {
    const arg = (low.startsWith('/appearance') ? cmd.slice(11) : cmd.slice(5)).trim().toLowerCase();
    const app = buildCharacterAppearance(compiled, store);
    const rawLabel = compiled.manifest.appearanceConfig?.imageTagsLabel;
    const tagsHeader = rawLabel ? `${rawLabel} Tags` : 'Image Tags';
    if (arg === 'prose') {
      return { ok: true, message: app.prose || 'No appearance defined.' };
    }
    if (arg === 'tags' || arg === 'v5' || arg === 'image') {
      return { ok: true, message: app.imageTags || `No ${tagsHeader.toLowerCase()} defined.` };
    }
    const parts: string[] = [];
    if (app.prose) parts.push(`Prose: ${app.prose}`);
    if (app.imageTags) parts.push(`${tagsHeader}: ${app.imageTags}`);
    return { ok: true, message: parts.length > 0 ? parts.join('\n') : 'No appearance defined.' };
  }

  if (low === '/prompt' || low.startsWith('/prompt ')) {
    const callType = cmd.slice(7).trim();
    if (!callType) {
      const types = listAiPromptTypes(compiled);
      return {
        ok: true,
        message: types.length > 0 ? `AI prompts: ${types.join(', ')}` : 'No custom aiPrompts defined.',
      };
    }
    const res = resolveAiPrompt(compiled, store, callType);
    return res.found
      ? { ok: true, message: res.systemPrompt }
      : { ok: false, message: `No active prompt for '${callType}'.` };
  }

  if (low === '/stage' || low.startsWith('/stage ')) {
    const rest = cmd.slice(6).trim();
    const restLow = rest.toLowerCase();
    if (!rest) {
      return { ok: true, message: formatStageSummary(compiled, store) };
    }
    if (restLow === 'extract') {
      if (typeof deps.onExtractStageFromStory === 'function') {
        return await deps.onExtractStageFromStory();
      }
      return { ok: false, message: 'Scene extraction unavailable in this context.' };
    }
    if (restLow === 'roll') {
      const res = await generateStage(compiled, store, { readShard: deps.readShard, rng: deps.rng });
      return { ok: res.ok, message: res.ok ? formatStageSummary(compiled, store) : res.summary[0] };
    }
    if (restLow === 'encounter') {
      const res = rollStageEncounter(compiled, store, { rng: deps.rng });
      return res.ok && res.entry
        ? { ok: true, message: `Encounter [${res.roll}]: ${res.entry.label}` }
        : { ok: false, message: 'No encounter table defined.' };
    }
    if (restLow.startsWith('name ')) {
      const newName = rest.slice(5).trim().replace(/^["']|["']$/g, '');
      setStageName(store, newName);
      return { ok: true, message: `Stage renamed to ${newName}.` };
    }
    if (restLow.startsWith('set ')) {
      const setRest = rest.slice(4).trim();
      const sp = setRest.indexOf(' ');
      if (sp <= 0) return { ok: false, message: 'Usage: /stage set <field> <value>' };
      const key = setRest.slice(0, sp).trim();
      const val = setRest.slice(sp + 1).trim();
      const res = setStageField(compiled, store, key, val);
      return { ok: res.ok, message: res.message };
    }
    return { ok: false, message: 'Usage: /stage [roll|extract|encounter|name <text>|set <field> <value>]' };
  }

  if (low === '/settings' || low.startsWith('/settings ') || low === '/setting' || low.startsWith('/setting ')) {
    const rest = low.startsWith('/settings') ? cmd.slice(9).trim() : cmd.slice(8).trim();
    const restLow = rest.toLowerCase();
    if (!rest || restLow === 'list') {
      const defs = getVisibleSettings(compiled, store);
      if (defs.length === 0) return { ok: true, message: 'No settings defined for this ruleset.' };
      const cur = resolveSettingsMap(compiled, store);
      return {
        ok: true,
        message: defs.map((d) => `${d.key}=${formatSettingValue(d, cur[d.key])}`).join(' · '),
      };
    }
    if (restLow === 'reset') {
      const res = resetSettings(compiled, store);
      return { ok: res.ok, message: res.message };
    }
    const sp = rest.indexOf(' ');
    const key = sp > 0 ? rest.slice(0, sp).trim() : rest.trim();
    const val = sp > 0 ? rest.slice(sp + 1).trim() : 'toggle';
    const res = setSettingValue(compiled, store, key, val);
    if (res.ok) {
      dispatchHooks(compiled, store, 'onSettingChange', {
        key: res.key,
        value: res.value,
        world: store.world,
        stage: store.stage,
      });
    }
    return { ok: res.ok, message: res.message };
  }

  if (low.startsWith('/time ')) {
    const raw = cmd.slice(6).trim().toLowerCase().replace(/^\+/, '');
    const m = /^(\d+)\s*(m|min|mins|h|hr|hrs)?$/.exec(raw);
    if (!m) return { ok: false, message: 'Usage: /time +10m | +1h | 30' };
    const n = Number(m[1]);
    const unit = m[2] || 'm';
    const mins = unit.startsWith('h') ? n * 60 : n;
    advanceTimeMinutes(compiled, store, mins, { rng: deps.rng });
    return { ok: true, message: `Advanced +${mins}m (Day ${store.world.day}, ${store.world.period}).` };
  }

  if (low === '/weather' || low.startsWith('/weather ')) {
    const mode = cmd.slice(8).trim().toLowerCase();
    const res = await rollWorldWeather(compiled, store, {
      mode: mode || undefined,
      readShard: deps.readShard,
      rng: deps.rng,
    });
    return res.ok
      ? { ok: true, message: `Weather [${res.roll}]: ${res.weather}` }
      : { ok: false, message: 'No weather table defined.' };
  }

  if (low.startsWith('/world set ')) {
    const wRest = cmd.slice(11).trim();
    const sp = wRest.indexOf(' ');
    if (sp <= 0) return { ok: false, message: 'Usage: /world set <key> <value>' };
    const key = wRest.slice(0, sp).trim();
    const rawVal = wRest.slice(sp + 1).trim();
    let parsed: any = rawVal;
    if (rawVal.toLowerCase() === 'true') parsed = true;
    else if (rawVal.toLowerCase() === 'false') parsed = false;
    else if (/^-?\d+(\.\d+)?$/.test(rawVal)) parsed = Number(rawVal);
    setWorldVar(store, key, parsed);
    return { ok: true, message: `world.vars.${key} = ${String(parsed)}` };
  }

  if (low.startsWith('/spend ')) {
    const parts = cmd.slice(7).trim().split(/\s+/).filter(Boolean);
    const actionId = parts[0] || '';
    const a1 = parts[1];
    const a2 = parts[2];
    const isA1Actor = Boolean(a1 && store.actors[a1]);
    const choice = isA1Actor ? undefined : a1;
    const targetId = isA1Actor ? a1 : (a2 && store.actors[a2] ? a2 : undefined);
    const res = await executeSpendAction(compiled, store, actionId, {
      choice,
      targetId,
      readShard: deps.readShard,
      rng: deps.rng,
    });
    return { ok: res.ok, message: res.message };
  }

  if (low === '/event' || low.startsWith('/event ')) {
    const arg = cmd.slice(6).trim().toLowerCase();
    const spendList = compiled.manifest.spendActions || [];
    const normalId = compiled.manifest.stage?.eventSpendIds?.normal;
    const randomId = compiled.manifest.stage?.eventSpendIds?.random;
    if (arg === 'normal' && normalId && spendList.some((s) => s.id === normalId)) {
      const res = await executeSpendAction(compiled, store, normalId, {
        readShard: deps.readShard,
        rng: deps.rng,
      });
      return { ok: res.ok, message: res.message };
    }
    if (randomId && spendList.some((s) => s.id === randomId)) {
      const res = await executeSpendAction(compiled, store, randomId, {
        readShard: deps.readShard,
        rng: deps.rng,
      });
      return { ok: res.ok, message: res.message };
    }
    const eventTable = compiled.manifest.stage?.defaultEventTableId;
    if (eventTable) {
      const rolled = await rollTable(compiled, store, eventTable, {}, { readShard: deps.readShard, rng: deps.rng });
      store.ui.primedCue = `[${rolled.roll}] ${rolled.label}`;
      return { ok: true, message: `${eventTable} [${rolled.roll}]: ${rolled.label}` };
    }
    return { ok: false, message: 'No event action or table defined.' };
  }

  if (low.startsWith('/table ')) {
    const tableId = cmd.slice(7).trim();
    if (!compiled.manifest.tables?.[tableId]) {
      return { ok: false, message: `Unknown table: ${tableId}` };
    }
    const rolled = await rollTable(compiled, store, tableId, {}, { readShard: deps.readShard, rng: deps.rng });
    store.ui.primedCue = `[${rolled.roll}] ${rolled.label}`;
    return { ok: true, message: `${tableId} [${rolled.roll}]: ${rolled.label}` };
  }

  if (low.startsWith('/res ')) {
    const parts = cmd.slice(5).trim().split(/\s+/);
    let targetActorId = store.activeActorId;
    if (parts[0]?.startsWith('@')) {
      const targetQuery = parts.shift()!.slice(1).toLowerCase();
      const found = Object.values(store.actors).find(
        (a) => a.id.toLowerCase() === targetQuery || a.name.toLowerCase() === targetQuery
      );
      if (!found) return { ok: false, message: `Unknown actor target: @${targetQuery}` };
      targetActorId = found.id;
    }
    const resKey = parts[0];
    const expr = parts[1];
    const sourceTag = parts[2] || '';
    if (!resKey || !expr) return { ok: false, message: 'Usage: /res [@target] <resource> <+expr|-expr> [sourceTag]' };
    const rDef = compiled.manifest.resources.find((r) => r.key.toLowerCase() === resKey.toLowerCase());
    if (!rDef) return { ok: false, message: `Unknown resource: ${resKey}` };
    const rawExpr = expr.startsWith('+') ? expr.slice(1) : expr;
    const val = Math.round(Number(evalExpr(rawExpr, { res: store.actors[targetActorId]?.res || {} }, { rng: deps.rng }).value ?? 0));
    const tx = applyResourceDelta(
      compiled,
      store,
      { targetId: targetActorId, resource: rDef.key, delta: val, sourceTag },
      { rng: deps.rng }
    );
    const sign = tx.appliedDelta >= 0 ? `+${tx.appliedDelta}` : String(tx.appliedDelta);
    const targetName = store.actors[targetActorId]?.name || targetActorId;
    const cur = store.actors[targetActorId]?.res[rDef.key] ?? 0;
    const cuePart = tx.cues.length > 0 ? ` — ${tx.cues[0]}` : '';
    const who = targetActorId !== store.activeActorId ? `${targetName} ` : '';
    return { ok: true, message: `${who}${rDef.label} ${sign} (now ${cur})${cuePart}` };
  }

  if (low === '/boost' || low.startsWith('/boost ')) {
    const mode = (cmd.slice(6).trim().toLowerCase() === 'attr') ? 'attr' : 'die';
    const spendId = compiled.manifest.ui?.rollBuilder?.boostSpendId;
    const actor = store.actors[store.activeActorId];
    const hadPending = Boolean(actor?.flags?.pendingCheckMod);
    const hasSpend = Boolean(spendId && (compiled.manifest.spendActions || []).some((s) => s.id === spendId));
    if (hasSpend && spendId) {
      const sp = await executeSpendAction(compiled, store, spendId, { choice: mode, readShard: deps.readShard, rng: deps.rng });
      if (!sp.ok) return { ok: false, message: sp.message };
    }
    const armedBySpend = Boolean(!hadPending && actor?.flags?.pendingCheckMod);
    if (!armedBySpend) {
      if (!store.ui.rollDraft) store.ui.rollDraft = {};
      if (mode === 'attr') store.ui.rollDraft.boostAttr = (store.ui.rollDraft.boostAttr ?? 0) + 1;
      else store.ui.rollDraft.boostDie = (store.ui.rollDraft.boostDie ?? 0) + 1;
      store.stateRev++;
    }
    return { ok: true, message: `Armed +1 ${mode} boost for next roll.` };
  }

  if (low.startsWith('/raise ')) {
    const targetName = cmd.slice(7).trim().toLowerCase();
    const actor = store.actors[store.activeActorId];
    const raiseCfg = compiled.manifest.progression?.raiseAttribute;
    if (!raiseCfg) {
      return { ok: false, message: 'Raising attributes is not configured for this ruleset.' };
    }
    const aDef = (compiled.manifest.attributes || []).find(
      (a) => a.key.toLowerCase() === targetName || a.label.toLowerCase() === targetName
    );
    if (!actor || !aDef) return { ok: false, message: `Unknown attribute: ${targetName}` };
    const cur = actor.attr[aDef.key] ?? aDef.defaultValue;
    if (cur >= aDef.max) return { ok: false, message: `${aDef.label} is already at max (${aDef.max}).` };
    const favKey = raiseCfg.resource && compiled.manifest.resources.some((r) => r.key === raiseCfg.resource) ? raiseCfg.resource : '';
    const favLabel = (compiled.manifest.resources.find((r) => r.key === favKey)?.label) || favKey;
    const cost = raiseCfg.costExpr
      ? Math.max(0, Math.round(Number(evalExpr(raiseCfg.costExpr, { actor, self: actor, attr: actor.attr, res: actor.res, curLevel: cur, nextLevel: cur + 1 }, { rng: deps.rng }).value ?? 0)))
      : 0;
    if (favKey) {
      if ((actor.res[favKey] ?? 0) < cost) {
        return { ok: false, message: `Need ${cost} ${favLabel} to raise ${aDef.label} (have ${actor.res[favKey] ?? 0}).` };
      }
      applyResourceDelta(compiled, store, { targetId: actor.id, resource: favKey, delta: -cost, sourceTag: 'raise_attribute' }, { rng: deps.rng });
    }
    actor.attr[aDef.key] = cur + 1;
    store.stateRev++;
    return { ok: true, message: `Raised ${aDef.label} to ${cur + 1}${favKey ? ` (-${cost} ${favLabel})` : ''}.` };
  }

  if (low === '/sacrifice' || low.startsWith('/sacrifice ')) {
    const actor = store.actors[store.activeActorId];
    if (!actor) return { ok: false, message: 'No active actor.' };
    const sacDef = (compiled.manifest.spendActions || []).find(
      (sa) => typeof sa.payoutExpr === 'string' && sa.payoutExpr.trim()
    );
    if (!sacDef) {
      return { ok: false, message: 'No attribute-sacrifice spend action is configured for this ruleset.' };
    }
    if (sacDef.requiresExpr) {
      const allowed = Boolean(
        evalExpr(sacDef.requiresExpr, { actor, self: actor, attr: actor.attr, res: actor.res, world: store.world, stage: store.stage }, { rng: deps.rng }).value
      );
      if (!allowed) {
        return { ok: false, message: `Role '${actor.role}' cannot lower attributes for payout.` };
      }
    }
    const reqAttr = cmd.slice(10).trim().toLowerCase();
    const attrs = compiled.manifest.attributes || [];
    let chosen = reqAttr
      ? attrs.find((a) => a.key.toLowerCase() === reqAttr || a.label.toLowerCase() === reqAttr)
      : [...attrs].sort((a, b) => (actor.attr[b.key] ?? 0) - (actor.attr[a.key] ?? 0))[0];
    if (!chosen) return { ok: false, message: `Unknown attribute: ${reqAttr}` };
    const cur = actor.attr[chosen.key] ?? 0;
    if (cur <= chosen.min) return { ok: false, message: `${chosen.label} cannot go below ${chosen.min}.` };
    const spRes = await executeSpendAction(compiled, store, sacDef.id, {
      choice: chosen.key,
      readShard: deps.readShard,
      rng: deps.rng,
    });
    return { ok: spRes.ok, message: spRes.message };
  }

  if (low === '/rename' || low.startsWith('/rename ')) {
    const rawName = cmd.slice(7);
    if (!rawName.trim()) return { ok: false, message: 'Usage: /rename <newName>' };
    const actor = store.actors[store.activeActorId];
    if (!actor) return { ok: false, message: 'No active actor.' };
    const maxLen = Math.max(1, Math.floor(compiled.manifest.ui?.sheet?.nameInput?.maxLength || 48));
    const cleanName = rawName.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen).trim();
    if (!cleanName) return { ok: false, message: 'Character name cannot be empty.' };
    actor.name = cleanName;
    if (compiled.manifest.stage?.encounterTableSize) {
      buildEncounterTable(compiled, store);
    }
    store.stateRev++;
    return { ok: true, message: `Renamed character to ${cleanName}.` };
  }

  if (low === '/item' || low.startsWith('/item ')) {
    const rest = cmd.slice(5).trim();
    const parts = rest.split(/\s+/).filter(Boolean);
    const sub = (parts[0] || '').toLowerCase();
    const actor = store.actors[store.activeActorId];
    if (!actor) return { ok: false, message: 'No active actor.' };
    if (sub === 'roll') {
      const tableId = parts[1] || compiled.manifest.stage?.defaultItemTableId;
      if (!tableId) {
        return { ok: false, message: 'No default item table configured for this ruleset.' };
      }
      const r = await rollAndGrantItem(compiled, store, actor.id, tableId, { rng: deps.rng, readShard: deps.readShard, fixedRoll: deps.fixedRoll });
      return { ok: r.ok, message: r.message };
    }
    if (sub === 'grant' && parts[1]) {
      return grantCatalogItem(compiled, store, actor.id, parts.slice(1).join(' '), { rng: deps.rng });
    }
    if (sub === 'equip' && parts[1]) {
      return equipCatalogItem(compiled, store, actor.id, parts.slice(1).join(' '), { rng: deps.rng });
    }
    if (sub === 'unequip' && parts[1]) {
      return unequipCatalogItem(compiled, store, actor.id, parts.slice(1).join(' '), { rng: deps.rng });
    }
    if (sub === 'mode' && parts[1] && parts[2]) {
      return setItemMode(compiled, store, actor.id, parts[1], parts[2]);
    }
    if (sub === 'drop' && parts[1]) {
      return removeInventoryItem(compiled, store, actor.id, parts.slice(1).join(' '));
    }
    if (sub === 'use' && parts[1]) {
      const a2 = parts[2];
      const a3 = parts[3];
      const isA2Actor = Boolean(a2 && store.actors[a2]);
      const choice = isA2Actor ? undefined : a2;
      const targetId = isA2Actor ? a2 : (a3 && store.actors[a3] ? a3 : undefined);
      return useItemAction(compiled, store, actor.id, parts[1], undefined, { choice, targetId, rng: deps.rng });
    }
    return { ok: false, message: 'Usage: /item [roll|grant <key>|equip <key>|unequip <key>|drop <key>|mode <key> <mode>|use <key> [targetId]]' };
  }

  if (low === '/inv' || low === '/inventory') {
    const actor = store.actors[store.activeActorId];
    if (!actor) return { ok: false, message: 'No active actor.' };
    const entries = getSimpleInventory(compiled, actor);
    if (entries.length === 0) return { ok: true, message: 'Inventory is empty.' };
    const summary = entries.map((e) => `${e.equipped ? '[E] ' : ''}${e.name}${e.qty > 1 ? ` x${e.qty}` : ''}`).join(', ');
    return { ok: true, message: `Inventory: ${summary}` };
  }

  if (low === '/costume' || low.startsWith('/costume ')) {
    const actor = store.actors[store.activeActorId];
    if (!actor) return { ok: false, message: 'No active actor.' };
    const rest = cmd.slice(8).trim();
    const parts = rest.split(/\s+/).filter(Boolean);
    const sub = (parts[0] || '').toLowerCase();
    if (!sub || sub === 'list') {
      const cat = parts[1]?.toLowerCase() === 'primary' ? 'primary' : parts[1]?.toLowerCase() === 'accessory' ? 'accessory' : 'all';
      const list = getCatalogCostumes(compiled, { category: cat });
      if (list.length === 0) return { ok: false, message: 'No costumes defined in this ruleset.' };
      const preview = list.slice(0, 12).map((c) => `${c.rollCode || c.key}: ${c.name}`).join(', ');
      return { ok: true, message: `Costumes (${list.length}): ${preview}${list.length > 12 ? ', ...' : ''}` };
    }
    if (sub === 'remove' || sub === 'off') {
      const primarySlot = compiled.manifest.equipment?.costumeConfig?.primarySlot || 'primary_costume';
      const activePrimary = (actor.inventory || []).find((i) => i?.equipped && i.slot === primarySlot);
      if (!activePrimary) return { ok: true, message: 'No primary costume equipped.' };
      return unequipCatalogItem(compiled, store, actor.id, activePrimary.key, { rng: deps.rng });
    }
    const query = sub === 'wear' ? parts.slice(1).join(' ') : rest;
    if (!query) return { ok: false, message: 'Usage: /costume [list [primary|accessory]|wear <name/code>|remove]' };
    return equipCostume(compiled, store, actor.id, query, { enforceTurn: true, rng: deps.rng });
  }

  if (low === '/power' || low.startsWith('/power ') || low === '/feat' || low.startsWith('/feat ')) {
    const actor = store.actors[store.activeActorId];
    if (!actor) return { ok: false, message: 'No active actor.' };
    const isFeat = low.startsWith('/feat');
    const rest = cmd.slice(isFeat ? 5 : 6).trim();
    const parts = rest.split(/\s+/).filter(Boolean);
    const sub = (parts[0] || '').toLowerCase();
    if (!sub || sub === 'list') {
      const active = getActiveActorPowerDefs(compiled, store, actor);
      if (active.length === 0) return { ok: true, message: isFeat ? 'No active feats / powers.' : 'No active powers.' };
      return { ok: true, message: `${isFeat ? 'Feats / Powers' : 'Powers'}: ${active.map((p) => p.name).join(', ')}` };
    }
    if (sub === 'use' && parts[1]) {
      const pName = parts[1];
      const a2 = parts[2];
      const a3 = parts[3];
      const isA2Actor = Boolean(a2 && store.actors[a2]);
      const choice = isA2Actor ? undefined : a2;
      const targetId = isA2Actor ? a2 : (a3 && store.actors[a3] ? a3 : undefined);
      return usePowerAction(compiled, store, actor.id, pName, undefined, { choice, targetId, rng: deps.rng });
    }
    return { ok: false, message: `Usage: ${isFeat ? '/feat' : '/power'} [list|use <name/key> [choice|targetId]]` };
  }

  if (low === '/homebrew' || low.startsWith('/homebrew ') || low === '/hb' || low.startsWith('/hb ')) {
    const rest = cmd.slice(low.startsWith('/homebrew') ? 9 : 3).trim();
    const sp = rest.indexOf(' ');
    const sub = (sp >= 0 ? rest.slice(0, sp) : rest).toLowerCase();
    const tail = sp >= 0 ? rest.slice(sp + 1).trim() : '';
    if (!sub || sub === 'open') {
      store.ui.activeTab = 'system';
      store.ui.pendingDecision = { kind: 'homebrew', draft: createHomebrewDraft(compiled.manifest) };
      store.stateRev++;
      return { ok: true, message: 'Opened Homebrew Studio.' };
    }
    if (sub === 'list') {
      const entries = listOverlayEntries(deps.getOverlay?.() || store.customOverlay);
      if (entries.length === 0) return { ok: true, message: 'No custom homebrew entries yet.' };
      return { ok: true, message: `Homebrew (${entries.length}): ${entries.map((e) => `${e.section}:${e.entryId || e.key} (${e.label})`).join(', ')}` };
    }
    if (sub === 'export') {
      if (typeof deps.onHomebrewExport === 'function') return await deps.onHomebrewExport();
      const ov = deps.getOverlay?.() || store.customOverlay;
      return { ok: true, message: ov ? JSON.stringify(ov) : '{}' };
    }
    if (sub === 'remove' || sub === 'delete') {
      const parts = tail.split(/\s+/).filter(Boolean);
      if (parts.length < 2) return { ok: false, message: 'Usage: /homebrew remove <section> <key> [tableEntryId]' };
      if (typeof deps.onHomebrewRemove === 'function') {
        return await deps.onHomebrewRemove(parts[0], parts[1], parts[2]);
      }
      return { ok: false, message: 'Homebrew host handler unavailable.' };
    }
    if (sub === 'add') {
      const sp2 = tail.indexOf(' ');
      if (sp2 <= 0) return { ok: false, message: 'Usage: /homebrew add <section> <json>' };
      const sec = tail.slice(0, sp2).trim();
      const rawJson = tail.slice(sp2 + 1).trim();
      if (typeof deps.onHomebrewAdd === 'function') {
        return await deps.onHomebrewAdd(sec, rawJson);
      }
      return { ok: false, message: 'Homebrew host handler unavailable.' };
    }
    if (sub === 'draft') {
      const sp2 = tail.indexOf(' ');
      if (sp2 <= 0) return { ok: false, message: 'Usage: /homebrew draft <typeId> <description>' };
      const typeId = tail.slice(0, sp2).trim();
      const desc = tail.slice(sp2 + 1).trim();
      if (typeof deps.onHomebrewAiDraft === 'function') {
        return await deps.onHomebrewAiDraft(typeId, desc);
      }
      return { ok: false, message: 'AI Draft host handler unavailable.' };
    }
    return { ok: false, message: 'Usage: /homebrew [open|list|add <section> <json>|draft <typeId> <desc>|remove <section> <key>|export]' };
  }

  if (low === '/facility' || low.startsWith('/facility ')) {
    const rest = cmd.slice(9).trim();
    const parts = rest.split(/\s+/).filter(Boolean);
    const sub = (parts[0] || '').toLowerCase();
    if (!sub || sub === 'list') {
      const active = store.stage.facilities || [];
      return { ok: true, message: active.length > 0 ? `Facilities: ${active.join(', ')}` : 'No active stage facilities.' };
    }
    if (sub === 'add' && parts[1]) {
      return addStageFacility(compiled, store, parts.slice(1).join(' '));
    }
    if (sub === 'remove' && parts[1]) {
      return removeStageFacility(compiled, store, parts.slice(1).join(' '));
    }
    if (sub === 'use' && parts[1]) {
      const a2 = parts[2];
      const a3 = parts[3];
      const isA2Actor = Boolean(a2 && store.actors[a2]);
      const choice = isA2Actor ? undefined : a2;
      const targetId = isA2Actor ? a2 : (a3 && store.actors[a3] ? a3 : undefined);
      return useFacilityAction(compiled, store, store.activeActorId, parts[1], { choice, targetId, rng: deps.rng });
    }
    return { ok: false, message: 'Usage: /facility [list|add <key>|remove <key>|use <key> [targetId]]' };
  }

  if (low === '/role' || low.startsWith('/role ')) {
    const roleArg = cmd.slice(5).trim();
    if (!roleArg) {
      const roleKeys = Object.keys(compiled.manifest.roles || {});
      return { ok: true, message: `Current role: ${store.actors[store.activeActorId]?.role || 'pc'}. Available: ${roleKeys.join(', ') || 'none'}` };
    }
    const res = changeActorRole(compiled, store, store.activeActorId, roleArg, { resetInventory: true, rng: deps.rng });
    if (res.ok && compiled.manifest.stage?.encounterTableSize) {
      buildEncounterTable(compiled, store);
    }
    return res;
  }

  if (low === '/observer' || low.startsWith('/observer ')) {
    const arg = cmd.slice(9).trim().toLowerCase();
    if (arg === 'on' || arg === 'true') {
      store.ui.observerEnabled = true;
      store.stateRev++;
      return { ok: true, message: 'Post-generation Observer: ON.' };
    }
    if (arg === 'off' || arg === 'false') {
      store.ui.observerEnabled = false;
      store.stateRev++;
      return { ok: true, message: 'Post-generation Observer: OFF.' };
    }
    if (arg === 'toggle') {
      store.ui.observerEnabled = !store.ui.observerEnabled;
      store.stateRev++;
      return { ok: true, message: `Post-generation Observer: ${store.ui.observerEnabled ? 'ON' : 'OFF'}.` };
    }
    if (arg === 'run') {
      if (typeof deps.onRunObserver === 'function') {
        return await deps.onRunObserver();
      }
      return { ok: false, message: 'Observer runner not connected in this context.' };
    }
    return {
      ok: true,
      message: `Observer: ${store.ui.observerEnabled ? 'ON' : 'OFF'}. Usage: /observer [on|off|toggle|run]`,
    };
  }

  if (low === '/aiplan' || low.startsWith('/aiplan ')) {
    const arg = cmd.slice(7).trim().toLowerCase();
    if (arg === 'on' || arg === 'true') {
      store.ui.aiPlannerEnabled = true;
      store.stateRev++;
      return { ok: true, message: 'AI Turn Planner: ON.' };
    }
    if (arg === 'off' || arg === 'false') {
      store.ui.aiPlannerEnabled = false;
      store.stateRev++;
      return { ok: true, message: 'AI Turn Planner: OFF.' };
    }
    if (arg === 'toggle') {
      store.ui.aiPlannerEnabled = !store.ui.aiPlannerEnabled;
      store.stateRev++;
      return { ok: true, message: `AI Turn Planner: ${store.ui.aiPlannerEnabled ? 'ON' : 'OFF'}.` };
    }
    if (arg === 'clear') {
      store.ui.pendingTurnPlan = null;
      store.ui.primedCue = '';
      store.stateRev++;
      return { ok: true, message: 'Cleared staged AI turn plan.' };
    }
    if (arg === 'commit') {
      const cRes = commitPendingTurnPlan(compiled, store, { rng: deps.rng });
      return { ok: cRes.committed, message: cRes.committed ? cRes.summary : 'No staged AI turn plan to commit.' };
    }
    if (arg === 'run') {
      if (typeof deps.onRunAiPlanner === 'function') {
        return await deps.onRunAiPlanner({ replan: true });
      }
      const st = await stageAiTurnPlan(compiled, store, { readShard: deps.readShard, rng: deps.rng });
      return { ok: st.ok, message: st.message };
    }
    return {
      ok: true,
      message: `AI Turn Planner: ${store.ui.aiPlannerEnabled ? 'ON' : 'OFF'}. Usage: /aiplan [on|off|toggle|run|clear|commit]`,
    };
  }

  if (low === '/aiact' || low.startsWith('/aiact ') || low === '/ai act' || low.startsWith('/ai act ')) {
    const actionId = low.startsWith('/aiact') ? cmd.slice(6).trim() : cmd.slice(7).trim();
    const res = await runAiTurnAction(compiled, store, {
      actionId: actionId || undefined,
      readShard: deps.readShard,
      rng: deps.rng,
    });
    return { ok: res.ok, message: res.message };
  }

  if (low === '/init') {
    return startTurnTracker(compiled, store, { mode: 'roll', rng: deps.rng });
  }
  if (low === '/next') {
    return advanceTurn(compiled, store, { rng: deps.rng });
  }
  if (low === '/turn' || low.startsWith('/turn ')) {
    const rest = cmd.slice(5).trim();
    const restLow = rest.toLowerCase();
    if (!rest) {
      const info = getCurrentTurnInfo(compiled, store);
      if (!info.active || !info.currentActor) {
        return { ok: true, message: 'Turn tracker is inactive. Use /turn start or /init.' };
      }
      const ctrl = info.currentActor.playerControlled ? 'Player' : 'AI';
      return { ok: true, message: `Round ${info.round} · Turn: ${info.currentActor.name} (${ctrl})` };
    }
    if (restLow === 'start' || restLow.startsWith('start ')) {
      const modeArg = rest.slice(5).trim() || undefined;
      return startTurnTracker(compiled, store, { mode: modeArg, rng: deps.rng });
    }
    if (restLow === 'next') {
      return advanceTurn(compiled, store, { rng: deps.rng });
    }
    if (restLow === 'play' || restLow === 'runai') {
      if (typeof deps.onRunAiTurns === 'function') {
        return await deps.onRunAiTurns();
      }
      return { ok: false, message: 'Auto AI turn play is only available inside the live host.' };
    }
    if (restLow === 'end' || restLow === 'stop') {
      return endTurnTracker(store);
    }
    if (restLow === 'auto' || restLow.startsWith('auto ')) {
      const sub = rest.slice(4).trim().toLowerCase();
      if (sub === 'on' || sub === 'true') return toggleAutoAdvanceTurns(store, true);
      if (sub === 'off' || sub === 'false') return toggleAutoAdvanceTurns(store, false);
      return toggleAutoAdvanceTurns(store);
    }
    if (restLow.startsWith('set ')) {
      const q = rest.slice(4).trim().toLowerCase();
      const hit = Object.values(store.actors).find((a) => a.id.toLowerCase() === q || a.name.toLowerCase() === q);
      if (!hit) return { ok: false, message: `Unknown actor '${rest.slice(4).trim()}'.` };
      return setTurnActor(compiled, store, hit.id, { rng: deps.rng });
    }
    return { ok: false, message: 'Usage: /turn [start [mode]|next|end|auto [on|off|toggle]|set <name|id>]' };
  }

  if (low === '/player' || low.startsWith('/player ')) {
    return handleActorPlayerCommand(compiled, store, cmd.slice(7).trim(), deps);
  }
  if (low === '/pc' || low.startsWith('/pc ')) {
    return handleActorPlayerCommand(compiled, store, cmd.slice(3).trim(), deps);
  }

  if (low === '/behavior' || low.startsWith('/behavior ')) {
    return handleActorBehaviorCommand(compiled, store, cmd.slice(9).trim(), deps);
  }

  if (low === '/age' || low.startsWith('/age ')) {
    return handleActorAgeCommand(compiled, store, cmd.slice(4).trim(), deps);
  }

  if (low === '/class' || low.startsWith('/class ')) {
    const rest = cmd.slice(6).trim();
    const restLow = rest.toLowerCase();
    const actor = store.actors[store.activeActorId];
    if (!actor) return { ok: false, message: 'No active actor.' };
    const clsLabel = compiled.manifest.roles?.[actor.role]?.archetypeLabel || compiled.manifest.collections?.archetypes?.label || 'Archetype';
    const lvlLabel = compiled.manifest.progression?.levelLabel || 'Lv.';
    if (!rest || restLow === 'list') {
      const avail = getClassesForRole(compiled, actor.role);
      return {
        ok: true,
        message: avail.length > 0 ? `${clsLabel} options for ${actor.role}: ${avail.map((c) => c.label).join(', ')}` : `No ${clsLabel.toLowerCase()} options available for role '${actor.role}'.`,
      };
    }
    if (restLow.startsWith('set ')) {
      return applyClassToActor(compiled, store, actor.id, rest.slice(4).trim(), { replace: true, resetResources: true, rng: deps.rng });
    }
    if (restLow.startsWith('add ')) {
      return applyClassToActor(compiled, store, actor.id, rest.slice(4).trim(), { replace: false, resetResources: false, rng: deps.rng });
    }
    if (restLow === 'levelup' || restLow.startsWith('levelup ')) {
      const targetArg = rest.slice(7).trim();
      const targetName = targetArg
        ? (findClassDef(compiled, targetArg)?.label || targetArg)
        : actor.archetypes[0];
      if (!targetName) return { ok: false, message: `No ${clsLabel.toLowerCase()} assigned to level up.` };
      const beforeFeats = new Set(getActorClassFeatures(compiled, actor).map((f) => f.key));
      actor.level = (actor.level || 1) + 1;
      actor.archetypeLevels[targetName] = (actor.archetypeLevels[targetName] ?? 1) + 1;
      recalcActorResources(compiled, actor, { resetToStart: false, rng: deps.rng });
      const newFeats = getActorClassFeatures(compiled, actor)
        .filter((f) => !beforeFeats.has(f.key))
        .map((f) => f.label);
      store.stateRev++;
      const unlockedMsg = newFeats.length > 0 ? ` Unlocked: ${newFeats.join(', ')}.` : '';
      return { ok: true, message: `${actor.name} leveled up to ${lvlLabel}${actor.level} (${targetName} ${lvlLabel}${actor.archetypeLevels[targetName]}).${unlockedMsg}` };
    }
    return { ok: false, message: 'Usage: /class [list|set <name>|add <name>|levelup [name]]' };
  }

  if (low.startsWith('/actor ')) {
    const rest = cmd.slice(7).trim();
    const restLow = rest.toLowerCase();
    if (restLow === 'player' || restLow.startsWith('player ')) {
      return handleActorPlayerCommand(compiled, store, rest.slice(6).trim(), deps);
    }
    if (restLow === 'behavior' || restLow.startsWith('behavior ')) {
      return handleActorBehaviorCommand(compiled, store, rest.slice(8).trim(), deps);
    }
    if (restLow === 'age' || restLow.startsWith('age ')) {
      return handleActorAgeCommand(compiled, store, rest.slice(3).trim(), deps);
    }
    if (restLow.startsWith('role ')) {
      const roleArg = rest.slice(5).trim();
      const res = changeActorRole(compiled, store, store.activeActorId, roleArg, { resetInventory: true, rng: deps.rng });
      if (res.ok && compiled.manifest.stage?.encounterTableSize) {
        buildEncounterTable(compiled, store);
      }
      return res;
    }
    if (restLow === 'rename' || restLow.startsWith('rename ')) {
      const rawName = rest.slice(6);
      if (!rawName.trim()) return { ok: false, message: 'Usage: /actor rename <newName>' };
      const actor = store.actors[store.activeActorId];
      if (!actor) return { ok: false, message: 'No active actor.' };
      const maxLen = Math.max(1, Math.floor(compiled.manifest.ui?.sheet?.nameInput?.maxLength || 48));
      const cleanName = rawName.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen).trim();
      if (!cleanName) return { ok: false, message: 'Character name cannot be empty.' };
      actor.name = cleanName;
      if (compiled.manifest.stage?.encounterTableSize) {
        buildEncounterTable(compiled, store);
      }
      store.stateRev++;
      return { ok: true, message: `Renamed character to ${cleanName}.` };
    }
    if (restLow.startsWith('add ')) {
      const args = rest.slice(4).trim().split(/\s+/);
      const name = args[0];
      const role = args[1] || compiled.manifest.companionSync?.castDefaultRole || Object.keys(compiled.manifest.roles || {})[0] || '';
      if (!name) return { ok: false, message: 'Usage: /actor add <name> [role]' };
      const id = `actor_${Object.keys(store.actors).length + 1}_${name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      store.actors[id] = createInitialActor(compiled, id, name, { role });
      store.activeActorId = id;
      if (compiled.manifest.stage?.encounterTableSize) {
        buildEncounterTable(compiled, store);
      }
      store.stateRev++;
      return { ok: true, message: `Added actor ${name} (${role}).` };
    }
    if (restLow.startsWith('switch ')) {
      const target = rest.slice(7).trim().toLowerCase();
      const found = Object.values(store.actors).find(
        (a) => a.id.toLowerCase() === target || a.name.toLowerCase() === target
      );
      if (!found) return { ok: false, message: `Actor not found: ${target}` };
      store.activeActorId = found.id;
      store.stateRev++;
      return { ok: true, message: `Switched to ${found.name} (${found.role}).` };
    }
    if (restLow.startsWith('scene ')) {
      const args = rest.slice(6).trim().split(/\s+/).filter(Boolean);
      const last = (args[args.length - 1] || '').toLowerCase();
      const hasFlag = last === 'on' || last === 'off';
      const targetName = (hasFlag ? args.slice(0, -1) : args).join(' ').trim().toLowerCase();
      const found = Object.values(store.actors).find(
        (a) => a.id.toLowerCase() === targetName || a.name.toLowerCase() === targetName
      );
      if (!found) return { ok: false, message: `Actor not found: ${targetName}` };
      found.inScene = hasFlag ? last === 'on' : !found.inScene;
      store.stateRev++;
      return { ok: true, message: `${found.name} is now ${found.inScene ? 'In Scene' : 'Offstage'}.` };
    }
    if (restLow.startsWith('faction ')) {
      const args = rest.slice(8).trim().split(/\s+/).filter(Boolean);
      const faction = (args[args.length - 1] || '').toLowerCase();
      const targetName = args.slice(0, -1).join(' ').trim().toLowerCase();
      if (!targetName || !['party', 'hostile', 'neutral'].includes(faction)) {
        return { ok: false, message: 'Usage: /actor faction <nameOrId> <party|hostile|neutral>' };
      }
      const found = Object.values(store.actors).find(
        (a) => a.id.toLowerCase() === targetName || a.name.toLowerCase() === targetName
      );
      if (!found) return { ok: false, message: `Actor not found: ${targetName}` };
      found.faction = faction;
      store.stateRev++;
      return { ok: true, message: `${found.name} faction set to ${faction}.` };
    }
    if (restLow.startsWith('remove ')) {
      const target = rest.slice(7).trim().toLowerCase();
      const found = Object.values(store.actors).find(
        (a) => a.id.toLowerCase() === target || a.name.toLowerCase() === target
      );
      if (!found) return { ok: false, message: `Actor not found: ${target}` };
      delete store.actors[found.id];
      if (store.activeActorId === found.id) {
        store.activeActorId = Object.keys(store.actors)[0] || '';
      }
      if (compiled.manifest.stage?.encounterTableSize) {
        buildEncounterTable(compiled, store);
      }
      store.stateRev++;
      return { ok: true, message: `Removed actor ${found.name}.` };
    }
    return { ok: false, message: 'Usage: /actor [add <name> [role]|switch <idOrName>|scene <idOrName> [on|off]|remove <idOrName>|rename <newName>|role <roleKey>]' };
  }

  if (low.startsWith('/roll')) {
    const parts = cmd.slice(5).trim().split(/\s+/).filter(Boolean);
    const checks = compiled.manifest.resolution?.checks || {};
    const attrs = compiled.manifest.attributes || [];
    let checkId = compiled.manifest.resolution?.defaultCheckId;
    let attrKey = store.ui.rollDraft?.attr || attrs[0]?.key || '';
    let explicitDc: number | undefined;

    const unmatchedTokens: string[] = [];
    for (const tok of parts) {
      if (tok in checks) {
        checkId = tok;
      } else if (/^\d+$/.test(tok)) {
        explicitDc = Number(tok);
      } else {
        const aHit = attrs.find((a) => a.key.toLowerCase() === tok.toLowerCase() || (a.shortLabel || '').toLowerCase() === tok.toLowerCase());
        if (aHit) attrKey = aHit.key;
        else unmatchedTokens.push(tok);
      }
    }
    if (!checkId) return { ok: false, message: 'No default check defined.' };

    const cDef = checks[checkId];
    const dcForCheck = explicitDc !== undefined
      ? explicitDc
      : (cDef?.mode === 'target_number' ? store.ui.rollDraft?.dc : undefined);

    let defenderId: string | undefined;
    if (unmatchedTokens.length > 0) {
      const targetQuery = unmatchedTokens.join(' ').trim().toLowerCase();
      const hit = Object.values(store.actors).find(
        (a) => a.id !== store.activeActorId && (a.id.toLowerCase() === targetQuery || a.name.toLowerCase() === targetQuery)
      );
      if (hit) defenderId = hit.id;
    }
    if (!defenderId && store.ui.actionTargetId) {
      const curTarget = store.actors[store.ui.actionTargetId];
      if (curTarget && curTarget.id !== store.activeActorId && curTarget.inScene) {
        defenderId = curTarget.id;
      }
    }

    const canSpend = cDef?.attackerCanSpend !== false;
    const actor = store.actors[store.activeActorId];
    const hasPendingMod = Boolean(actor?.flags?.pendingCheckMod);
    const boostDie = canSpend && !hasPendingMod ? (store.ui.rollDraft?.boostDie ?? 0) : 0;
    const boostAttr = canSpend && !hasPendingMod ? (store.ui.rollDraft?.boostAttr ?? 0) : 0;
    const prevAttrVal = actor && attrKey ? (actor.attr[attrKey] ?? 0) : 0;
    if (actor && boostAttr > 0 && attrKey) {
      actor.attr[attrKey] = prevAttrVal + boostAttr;
    }

    const res = runCheck(
      compiled,
      store,
      checkId,
      { attr: attrKey, ...(dcForCheck !== undefined ? { dc: dcForCheck } : {}), dieMod: boostDie, fixedRoll: deps.fixedRoll, defenderId },
      { rng: deps.rng }
    );

    if (actor && boostAttr > 0 && attrKey) {
      actor.attr[attrKey] = prevAttrVal;
    }
    if (store.ui.rollDraft && canSpend) {
      store.ui.rollDraft.boostDie = 0;
      store.ui.rollDraft.boostAttr = 0;
    }

    const shownDc = res.dc ?? dcForCheck ?? cDef?.defaultDc ?? compiled.manifest.resolution?.defaultDc ?? 10;
    const vsBit = res.defenderName ? ` vs ${res.defenderName}` : '';
    const wpnBit = cDef?.mode === 'attack_vs_derived' && res.weaponName ? res.weaponName : attrKey;
    const oppBit = res.defenderRoll !== undefined ? ' opposed' : '';
    const extra = res.resultSummary ? ` · ${res.resultSummary}` : '';
    return {
      ok: true,
      message: `${checkId}${wpnBit ? ` (${wpnBit})` : ''}${vsBit}: ${res.outcomeLabel} (${res.total} vs ${shownDc}${oppBit})${extra}`,
    };
  }
  return { ok: false, message: `Unknown command: ${cmd}` };
}
