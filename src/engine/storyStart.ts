import { createRng } from '../core/rng.ts';
import type {
  CompiledRuleset,
  Rng,
  StoreState,
  StoryStartScenarioDef,
} from '../core/types.ts';
import { getRoleLabel } from '../manifest/rolesClasses.ts';
import { buildCharacterAppearance } from '../narrative/appearance.ts';
import {
  buildPromptTemplateContext,
  renderPromptTemplate,
  resolveAiPrompt,
  summarizeActor,
} from '../narrative/prompts.ts';
import { projectStorytellerView } from '../narrative/spoilerFirewall.ts';
import { getActorComputed } from '../state/cache.ts';
import { createInitialActor } from '../state/store.ts';
import {
  applyPresetToSpec,
  generateActorFromSpec,
  spawnEncounter,
} from './actorGenerator.ts';
import { dispatchHooks, executeHookActions } from './hooks.ts';
import { evalConditionFlag, resolveSettingsMap } from './settings.ts';
import {
  formatStageSummary,
  generateStage,
  getActiveSceneMode,
  setSceneMode,
  setStageName,
} from './stage.ts';
import { rollWorldWeather } from './timeAndSafety.ts';
import { applyResourceDelta } from './transactions.ts';
import { startTurnTracker } from './turns.ts';

export const FREEFORM_SCENARIO_ID = '__freeform__';

export interface StoryStartDraft {
  step: 'setup' | 'preview';
  scenarioId: string;
  launchMode: 'ai_scene' | 'editor_generate' | 'manual';
  premise: string;
  autoRollStage: boolean;
  autoRollWeather: boolean;
  spawnCast: boolean;
  scenarioPage: number;
  draftProse: string;
  usedFallback: boolean;
  error: string;
}

export interface StoryStartReadiness {
  hasActor: boolean;
  chargenDone: boolean;
  stageRolled: boolean;
  castCount: number;
  hasStage: boolean;
  hasWeather: boolean;
  hasScenarios: boolean;
}

export function isStageRolled(compiled: CompiledRuleset, store: StoreState): boolean {
  if (!compiled.manifest.stage) return true;
  if (store.stage.name && store.stage.name.trim().length > 0) return true;
  for (const [k, v] of Object.entries(store.stage.fields || {})) {
    if (k.startsWith('_')) continue;
    if (v !== undefined && v !== null && String(v).trim() !== '' && !(Array.isArray(v) && v.length === 0)) {
      return true;
    }
  }
  return false;
}

export function getStoryStartScenarios(compiled: CompiledRuleset): StoryStartScenarioDef[] {
  const list = compiled.manifest.storyStart?.scenarios;
  return Array.isArray(list) ? list : [];
}

export function getStoryStartScenarioById(
  compiled: CompiledRuleset,
  scenarioId?: string
): StoryStartScenarioDef | undefined {
  if (!scenarioId || scenarioId === FREEFORM_SCENARIO_ID) return undefined;
  const q = String(scenarioId).trim().toLowerCase();
  const list = getStoryStartScenarios(compiled);
  return list.find((s) => s.id.toLowerCase() === q || s.label.toLowerCase() === q);
}

export function getStoryStartReadiness(
  compiled: CompiledRuleset,
  store: StoreState
): StoryStartReadiness {
  const actor = store.actors[store.activeActorId];
  const chargenSteps = compiled.manifest.chargen || [];
  const scenarios = getStoryStartScenarios(compiled);
  return {
    hasActor: Boolean(actor),
    chargenDone: Boolean(actor && (actor.flags?.chargenComplete || chargenSteps.length === 0)),
    stageRolled: isStageRolled(compiled, store),
    castCount: Object.keys(store.actors).length,
    hasStage: Boolean(compiled.manifest.stage),
    hasWeather: Boolean(compiled.manifest.stage?.worldWeatherTableId),
    hasScenarios: scenarios.length > 0,
  };
}

export function createStoryStartDraft(
  compiled: CompiledRuleset,
  store: StoreState,
  overrides: Partial<StoryStartDraft> = {}
): StoryStartDraft {
  const cfg = compiled.manifest.storyStart;
  const settingsMap = resolveSettingsMap(compiled, store);
  const flagCtx = { world: store.world, stage: store.stage, settings: settingsMap };
  const scenarios = getStoryStartScenarios(compiled);
  const defaultScenarioId =
    (cfg?.defaultScenarioId && scenarios.some((s) => s.id === cfg.defaultScenarioId)
      ? cfg.defaultScenarioId
      : scenarios[0]?.id) || FREEFORM_SCENARIO_ID;
  const chosenScenario = getStoryStartScenarioById(compiled, overrides.scenarioId || defaultScenarioId);
  const hasCastSpawn = Boolean(
    chosenScenario && ((chosenScenario.spawnPresetIds?.length || 0) > 0 || chosenScenario.encounterTemplateId)
  );
  return {
    step: 'setup',
    scenarioId: defaultScenarioId,
    launchMode: cfg?.defaultLaunchMode || 'ai_scene',
    premise: '',
    autoRollStage: evalConditionFlag(cfg?.autoRollStage, flagCtx, true),
    autoRollWeather: evalConditionFlag(cfg?.autoRollWeather, flagCtx, true),
    spawnCast: hasCastSpawn,
    scenarioPage: 0,
    draftProse: '',
    usedFallback: false,
    error: '',
    ...overrides,
  };
}

export async function prepareStoryWorldAndCast(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: {
    scenarioId?: string;
    premise?: string;
    autoRollStage?: boolean;
    autoRollWeather?: boolean;
    spawnCast?: boolean;
    launchMode?: 'ai_scene' | 'editor_generate' | 'manual';
    rng?: Rng;
    readShard?: (entryName: string) => Promise<any>;
  } = {}
): Promise<{
  ok: boolean;
  scenario?: StoryStartScenarioDef;
  spawnedNames: string[];
  stageSummary: string;
  primedCue: string;
  summary: string;
}> {
  const rng = opts.rng ?? createRng();

  // 1. Ensure active actor exists
  if (!store.actors[store.activeActorId]) {
    const roles = compiled.manifest.ui?.actorCreateRoles || [];
    const role =
      roles[0] ||
      compiled.manifest.companionSync?.castDefaultRole ||
      Object.keys(compiled.manifest.roles || {})[0] ||
      '';
    const id = `${role || 'actor'}_1`;
    const defaultName = compiled.manifest.roles?.[role]?.defaultName || 'Character';
    store.actors[id] = createInitialActor(compiled, id, defaultName, { role, playerControlled: true });
    store.activeActorId = id;
  }

  const scenario = getStoryStartScenarioById(compiled, opts.scenarioId);
  const spawnedNames: string[] = [];

  // 2. Stage roll / overrides
  if (compiled.manifest.stage) {
    const shouldRollStage =
      Boolean(scenario?.stageOverrides) ||
      scenario?.rollStage === true ||
      (opts.autoRollStage !== false && !isStageRolled(compiled, store));
    if (shouldRollStage) {
      await generateStage(compiled, store, {
        name: scenario?.stageName,
        overrides: scenario?.stageOverrides,
        resetTracks: false,
        rng,
        readShard: opts.readShard,
      });
    } else if (scenario?.stageName) {
      setStageName(store, scenario.stageName);
    }
  }

  // 3. World & weather overrides / roll
  if (scenario?.worldOverrides) {
    const wo = scenario.worldOverrides;
    if (typeof wo.day === 'number') store.world.day = wo.day;
    if (typeof wo.month === 'number') store.world.month = wo.month;
    if (typeof wo.timeMinutes === 'number') store.world.timeMinutes = wo.timeMinutes;
    if (typeof wo.period === 'string' && wo.period.trim()) store.world.period = wo.period.trim();
    if (typeof wo.weather === 'string' && wo.weather.trim()) store.world.weather = wo.weather.trim();
  }
  if (scenario?.weather) {
    store.world.weather = scenario.weather;
  } else if (compiled.manifest.stage?.worldWeatherTableId) {
    const initWeather = compiled.manifest.stage.initialWorld?.weather;
    const isDefaultWeather =
      !store.world.weather ||
      store.world.weather === 'clear' ||
      (initWeather !== undefined && store.world.weather === initWeather);
    const shouldRollWeather =
      scenario?.rollWeather === true ||
      (opts.autoRollWeather !== false && isDefaultWeather);
    if (shouldRollWeather) {
      await rollWorldWeather(compiled, store, { rng, readShard: opts.readShard });
    }
  }

  // 4. Supporting cast / encounter spawns (idempotent per scenarioId)
  if (opts.spawnCast !== false && scenario) {
    const alreadyStartedThis =
      Boolean(store.story?.started) && store.story?.scenarioId === scenario.id;
    if (scenario.encounterTemplateId && !alreadyStartedThis) {
      const enc = spawnEncounter(compiled, store, scenario.encounterTemplateId, { rng });
      if (enc.ok) {
        for (const a of enc.spawned) {
          a.flags.storyStartScenarioId = scenario.id;
          spawnedNames.push(a.name);
        }
      }
    }
    if (Array.isArray(scenario.spawnPresetIds) && scenario.spawnPresetIds.length > 0) {
      const presets = compiled.manifest.actorGenerator?.presets || [];
      for (const presetId of scenario.spawnPresetIds) {
        const exists = Object.values(store.actors).some(
          (a) =>
            a.flags?.storyStartScenarioId === scenario.id &&
            a.flags?.spawnedFromPreset === presetId
        );
        if (exists) continue;
        const preset = presets.find((p) => p.id === presetId);
        if (!preset) continue;
        const gen = generateActorFromSpec(compiled, store, applyPresetToSpec(preset), {
          rng,
          commit: true,
          switchTo: false,
        });
        gen.actor.flags.storyStartScenarioId = scenario.id;
        gen.actor.flags.spawnedFromPreset = presetId;
        spawnedNames.push(gen.actor.name);
      }
    }
  }

  // 5. Scene mode & turn tracker
  if (scenario?.sceneMode && compiled.manifest.sceneModes?.[scenario.sceneMode]) {
    setSceneMode(compiled, store, scenario.sceneMode, { rng });
  }
  if (scenario?.startTurns === true && !store.turns?.active && Object.keys(store.actors).length > 0) {
    startTurnTracker(compiled, store, { rng });
  }

  // 6. Scenario onStart actions & onStoryStart global hook
  const activeActor = store.actors[store.activeActorId];
  const computed = activeActor ? getActorComputed(compiled, store, activeActor.id) : null;
  const hookCtx: Record<string, any> = {
    actor: activeActor,
    self: activeActor,
    attr: computed?.attr || {},
    mod: computed?.mod || {},
    derived: computed?.derived || {},
    res: activeActor?.res || {},
    resMax: activeActor?.resMax || {},
    world: store.world,
    stage: store.stage,
    settings: resolveSettingsMap(compiled, store),
    scenarioId: scenario?.id || FREEFORM_SCENARIO_ID,
  };
  if (Array.isArray(scenario?.onStart) && scenario!.onStart.length > 0) {
    executeHookActions(compiled, store, scenario!.onStart, hookCtx, { rng, applyResourceDelta });
  }
  dispatchHooks(compiled, store, 'onStoryStart', hookCtx, { rng, applyResourceDelta });

  // 7. Primed opening cue
  const tplCtx = buildPromptTemplateContext(compiled, store, {
    vars: {
      scenario: {
        id: scenario?.id || FREEFORM_SCENARIO_ID,
        label: scenario?.label || 'Freeform',
        summary: scenario?.summary || '',
      },
      premise: String(opts.premise || '').trim(),
    },
  });
  const stageSummary = formatStageSummary(compiled, store);
  const rawCue =
    String(opts.premise || '').trim() ||
    scenario?.primedCue ||
    scenario?.summary ||
    (activeActor
      ? `Opening scene in ${store.stage.name || compiled.manifest.stage?.label || 'the scene'} with ${activeActor.name}.`
      : '');
  const primedCue = rawCue ? renderPromptTemplate(rawCue, tplCtx).trim() : '';
  if (primedCue) store.ui.primedCue = primedCue;

  // 8. Persist story started flag
  store.story = {
    started: true,
    dismissed: false,
    scenarioId: scenario?.id || FREEFORM_SCENARIO_ID,
    scenarioLabel: scenario?.label || 'Freeform',
    premise: String(opts.premise || '').trim(),
    launchMode: opts.launchMode || 'manual',
    startedAtMinutes: store.world.timeMinutes,
  };
  store.stateRev++;

  const parts = [`Started: ${store.story.scenarioLabel}`];
  if (compiled.manifest.stage && store.stage.name) parts.push(`Stage: ${store.stage.name}`);
  if (spawnedNames.length > 0) parts.push(`Cast: +${spawnedNames.join(', ')}`);
  return {
    ok: true,
    scenario,
    spawnedNames,
    stageSummary,
    primedCue,
    summary: parts.join(' · '),
  };
}

export function buildOpeningScenePrompt(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { scenarioId?: string; premise?: string } = {}
): { systemPrompt: string; userPrompt: string; fallbackStarter: string } {
  const cfg = compiled.manifest.storyStart;
  const scenario = getStoryStartScenarioById(compiled, opts.scenarioId || store.story?.scenarioId);
  const actor = store.actors[store.activeActorId];
  const view = projectStorytellerView(compiled, store);
  const tplCtx = buildPromptTemplateContext(compiled, store, {
    vars: {
      scenario: {
        id: scenario?.id || FREEFORM_SCENARIO_ID,
        label: scenario?.label || 'Freeform',
        summary: scenario?.summary || '',
        openingPrompt: scenario?.openingPrompt || '',
      },
      premise: String(opts.premise ?? store.story?.premise ?? '').trim(),
    },
  });

  let systemPrompt = '';
  if (cfg?.openingSystemPrompt?.trim()) {
    systemPrompt = renderPromptTemplate(cfg.openingSystemPrompt, tplCtx).trim();
  } else {
    const ssPrompt = resolveAiPrompt(compiled, store, 'story_start');
    if (ssPrompt.found) {
      systemPrompt = ssPrompt.systemPrompt;
    } else {
      const stPrompt = resolveAiPrompt(compiled, store, 'storyteller');
      systemPrompt = stPrompt.found
        ? `${stPrompt.systemPrompt}\n\nWrite a vivid 2-3 paragraph opening scene to begin the story.`
        : 'You are an immersive interactive-fiction storyteller. Write a vivid 2-3 paragraph opening scene to begin the story.';
    }
  }

  const guardrails: string[] = [
    'Pure immersive prose only. Do NOT include stat numbers, dice rolls, markdown headings, JSON, or [System: ...] boxes.',
  ];
  if (actor?.playerControlled) {
    guardrails.push(
      `Do NOT write actions, decisions, or dialogue for ${actor.name} (player-controlled); end on an inviting hook for the player to act.`
    );
  }
  if (view.safetyLines.length > 0) {
    guardrails.push(`Hard Lines (NEVER depict): ${view.safetyLines.join('; ')}.`);
  }
  if (view.safetyVeils.length > 0) {
    guardrails.push(`Veils (fade-to-black): ${view.safetyVeils.join('; ')}.`);
  }
  systemPrompt = `${systemPrompt}\n${guardrails.join(' ')}`.trim();

  const userLines: string[] = [`Ruleset: ${compiled.manifest.name}`];
  if (compiled.manifest.context?.genreCue) userLines.push(`Tone: ${compiled.manifest.context.genreCue}`);
  const activeMode = getActiveSceneMode(compiled, store);
  if (activeMode) userLines.push(`Scene Mode: ${activeMode.def.label}`);
  if (actor) {
    userLines.push(`Protagonist: ${summarizeActor(actor, compiled, store)}`);
    const app = buildCharacterAppearance(compiled, store, { actorId: actor.id });
    if (app.prose) userLines.push(`Appearance: ${app.prose}`);
  }
  const others = Object.values(store.actors).filter((a) => a.id !== actor?.id && a.inScene);
  if (others.length > 0) {
    userLines.push(
      `Other Characters Present: ${others
        .slice(0, 6)
        .map((a) => `${a.name} (${getRoleLabel(compiled, a.role)})`)
        .join(', ')}`
    );
  }
  if (compiled.manifest.stage) {
    userLines.push(`Stage: ${formatStageSummary(compiled, store)}`);
  }
  userLines.push(`World: Day ${store.world.day}, ${store.world.period}, Weather: ${store.world.weather}`);
  if (scenario) {
    userLines.push(`Scenario: ${scenario.label}${scenario.summary ? ` — ${scenario.summary}` : ''}`);
    if (scenario.openingPrompt) {
      userLines.push(`Opening Beat: ${renderPromptTemplate(scenario.openingPrompt, tplCtx)}`);
    }
  }
  const premise = String(opts.premise ?? store.story?.premise ?? '').trim();
  if (premise) {
    userLines.push(`Custom Premise: ${premise}`);
  }

  const userPrompt = cfg?.openingUserPromptTemplate?.trim()
    ? renderPromptTemplate(cfg.openingUserPromptTemplate, tplCtx).trim()
    : userLines.join('\n');

  let fallbackStarter = '';
  if (scenario?.openingProseTemplate?.trim()) {
    fallbackStarter = renderPromptTemplate(scenario.openingProseTemplate, tplCtx).trim();
  } else {
    const place = store.stage.name || compiled.manifest.stage?.label || 'the scene';
    const who = actor?.name || 'The traveler';
    const weatherBit = store.world.weather ? ` under ${store.world.weather.toLowerCase()} skies` : '';
    const castBit =
      others.length > 0
        ? ` Nearby, ${others.map((o) => o.name).join(' and ')} ${others.length === 1 ? 'waits' : 'wait'} in the unfolding moment.`
        : '';
    const hookBit = premise
      ? ` ${premise}`
      : scenario?.summary
        ? ` ${scenario.summary}`
        : ' The quiet hangs taut, waiting for the first move.';
    fallbackStarter = `Day ${store.world.day}, ${store.world.period}${weatherBit}: ${who} arrives at ${place}.${castBit}${hookBit}`;
  }

  return { systemPrompt, userPrompt, fallbackStarter };
}

export function cleanOpeningSceneOutput(rawText: string): string {
  let s = String(rawText ?? '').trim();
  if (!s) return '';
  s = s.replace(/^```(?:[a-zA-Z0-9_-]+)?\s*\r?\n?/, '').replace(/\r?\n?```\s*$/, '').trim();
  s = s.replace(/^\*{0,2}opening\s+scene\s*:?\*{0,2}\s*\r?\n+/i, '').trim();
  s = s.replace(/\[System:[^\]]*\]/gi, '').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s;
}
