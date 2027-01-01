import { LIMITS } from '../core/limits.ts';
import type { ActorRuntimeState, CompiledRuleset, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { createRng } from '../core/rng.ts';
import {
  findClassDef,
  getEffectiveAttributes,
  getEffectiveDerivedStats,
  getEffectiveResources,
  recalcActorResources,
  rollActorBehaviorHint,
} from '../manifest/rolesClasses.ts';

export const STORE_STORAGE_KEY = 'litrpg_interpreter_state_v1';

function resolveDefaultSceneMode(compiled: CompiledRuleset): string {
  const modes = compiled.manifest.sceneModes;
  if (!modes || typeof modes !== 'object') return '';
  const keys = Object.keys(modes);
  if (keys.length === 0) return '';
  const defKey = compiled.manifest.defaultSceneMode;
  if (defKey && defKey in modes) return defKey;
  return keys[0];
}

export function createInitialActor(
  compiled: CompiledRuleset,
  id: string,
  name: string,
  opts: { role?: string; faction?: string; seed?: number; playerControlled?: boolean } = {}
): ActorRuntimeState {
  const m = compiled.manifest;
  const rng = createRng(opts.seed);
  const roleKeys = Object.keys(m.roles || {});
  const defaultRole =
    m.companionSync?.castDefaultRole && m.roles?.[m.companionSync.castDefaultRole]
      ? m.companionSync.castDefaultRole
      : (roleKeys[0] || '');
  const role = opts.role || defaultRole;
  const roleRef = { role, archetypes: [], level: 1 };
  const effAttrs = getEffectiveAttributes(compiled, roleRef);
  const effAttrMap = new Map(effAttrs.map((a) => [a.key, a]));

  const attr: Record<string, number> = {};
  const mod: Record<string, number> = {};
  for (const a of m.attributes || []) {
    const def = effAttrMap.get(a.key) || a;
    attr[a.key] = def.defaultValue;
    mod[a.key] = Number(evalExpr(def.modExpr, { val: def.defaultValue, attr, mod }, { rng }).value ?? 0);
  }

  const biometrics: Record<string, number> = {};
  if (m.anatomy?.biometrics) {
    const bioMap = new Map(m.anatomy.biometrics.map((b) => [b.key, b]));
    for (const k of compiled.biometricOrder) {
      const def = bioMap.get(k);
      if (def) {
        const v = Number(evalExpr(def.rollOrFormulaExpr, { attr, mod, biometrics, actor: { level: 1, role, attr, biometrics } }, { rng }).value ?? 0);
        biometrics[k] = v;
      }
    }
  }

  const effDerived = getEffectiveDerivedStats(compiled, roleRef);
  const dMap = new Map(effDerived.map((d) => [d.key, d]));
  const derived: Record<string, number> = {};
  for (const k of compiled.derivedOrder) {
    const def = dMap.get(k);
    if (def) {
      let v = Number(evalExpr(def.formulaExpr, { attr, mod, derived, biometrics, actor: { level: 1, role, attr, mod, biometrics } }, { rng }).value ?? 0);
      if (typeof def.min === 'number') v = Math.max(def.min, v);
      if (typeof def.max === 'number') v = Math.min(def.max, v);
      derived[k] = v;
    }
  }

  const effResources = getEffectiveResources(compiled, roleRef);
  const res: Record<string, number> = {};
  const resMax: Record<string, number> = {};
  for (const r of effResources) {
    const maxVal = r.maxExpr
      ? Number(evalExpr(r.maxExpr, { attr, mod, derived, res, actor: { level: 1, role, attr, mod } }, { rng }).value ?? 0)
      : 0;
    resMax[r.key] = maxVal;
    if (r.startExpr === 'max') {
      res[r.key] = maxVal;
    } else if (r.startExpr) {
      res[r.key] = Number(evalExpr(r.startExpr, { attr, mod, derived, res, actor: { level: 1, role, attr, mod } }, { rng }).value ?? 0);
    } else {
      res[r.key] = 0;
    }
  }

  const hands: Record<string, any[]> = {};
  for (const dk of Object.keys(m.decks || {})) hands[dk] = [];

  const defaultInv = (m.roles?.[role]?.defaultInventory || []).map((item) => ({ ...item }));

  const actor: ActorRuntimeState = {
    id,
    name,
    role,
    ...(opts.faction ?? m.roles?.[role]?.defaultFaction ? { faction: opts.faction ?? m.roles?.[role]?.defaultFaction } : {}),
    inScene: true,
    playerControlled: Boolean(opts.playerControlled),
    level: 1,
    archetypes: [],
    archetypeLevels: {},
    archetypeXp: {},
    traits: [],
    attr,
    res,
    resMax,
    bodyPartHp: {},
    disabledZones: [],
    skillState: {},
    conditions: [],
    activeRestraints: [],
    revealedCurses: [],
    knownCurseRemovals: [],
    inventory: defaultInv,
    flags: {},
    memoizedRolls: {},
    biometrics,
    hands,
    achievements: [],
  };
  if (!actor.playerControlled) {
    rollActorBehaviorHint(compiled, actor, { rng });
  }
  return actor;
}

export function createInitialStore(
  compiled: CompiledRuleset,
  opts: { actorName?: string; actorId?: string; seed?: number; emptyActors?: boolean } = {}
): StoreState {
  const emptyActors = Boolean(opts.emptyActors);
  const roleKeys = Object.keys(compiled.manifest.roles || {});
  const defaultRole =
    compiled.manifest.companionSync?.castDefaultRole && compiled.manifest.roles?.[compiled.manifest.companionSync.castDefaultRole]
      ? compiled.manifest.companionSync.castDefaultRole
      : (roleKeys[0] || '');
  const actorId = emptyActors ? '' : (opts.actorId || `${defaultRole || 'actor'}_1`);
  const actorName = opts.actorName || compiled.manifest.roles?.[defaultRole]?.defaultName || 'Character';
  const tracks: Record<string, number> = {};
  for (const t of compiled.manifest.tracks || []) tracks[t.key] = 0;

  const decks: Record<string, { drawPile: string[]; discardPile: string[] }> = {};
  for (const [dk, dDef] of Object.entries(compiled.manifest.decks || {})) {
    decks[dk] = { drawPile: dDef.cards.map((c) => c.id), discardPile: [] };
  }

  return {
    schemaVersion: 1,
    rulesetId: compiled.id,
    stateRev: 1,
    activeActorId: actorId,
    actors: emptyActors ? {} : { [actorId]: createInitialActor(compiled, actorId, actorName, { seed: opts.seed }) },
    turns: { active: false, round: 0, index: 0, order: [], mode: '' },
    tracks,
    relationships: [],
    decks,
    world: (() => {
      const iw = compiled.manifest.stage?.initialWorld;
      const initMin = iw?.timeMinutes ?? 0;
      const periods = compiled.manifest.stage?.worldClockPeriods;
      const minsPerDay =
        (compiled.manifest.stage?.calendar?.minutesPerHour ?? 60) *
        (compiled.manifest.stage?.calendar?.hoursPerDay ?? 24);
      let period = iw?.period || 'day';
      let isNight = false;
      if (!iw?.period && Array.isArray(periods) && periods.length > 0) {
        const modMin = ((initMin % minsPerDay) + minsPerDay) % minsPerDay;
        const hit = periods.find((p) => modMin < p.maxMinute) || periods[periods.length - 1];
        period = hit.period;
        isNight = Boolean(hit.isNight);
      }
      return {
        timeMinutes: initMin,
        period,
        day: iw?.day ?? 1,
        month: iw?.month ?? 1,
        isNight,
        weather: iw?.weather ?? 'clear',
        vars: {},
      };
    })(),
    settings: {},
    story: { started: false, dismissed: false },
    stage: {
      name: '',
      roundScale: compiled.manifest.resolution?.defaultRoundScale || Object.keys(compiled.manifest.resolution?.roundScales || {})[0] || '',
      mode: resolveDefaultSceneMode(compiled),
      fields: {},
    },
    ui: {
      activeTab: 'play',
      pendingDecision: null,
      primedCue: '',
      observerEnabled: false,
      aiPlannerEnabled: Boolean(
        compiled.manifest.aiTurnPlanner && compiled.manifest.aiTurnPlanner.enabledByDefault !== false
      ),
      pendingTurnPlan: null,
      suggestedSceneMode: null,
      suggestedStage: null,
      recentDeterministicEvents: [],
      clearDataConfirmStep: 0,
      documentEditMissing: false,
      lorebookEditMissing: false,
      rollDraft: {
        attr: compiled.manifest.attributes?.[0]?.key || '',
        dc: compiled.manifest.resolution?.defaultDc ?? compiled.manifest.resolution?.checks?.[compiled.manifest.resolution?.defaultCheckId]?.defaultDc ?? 10,
        boostDie: 0,
        boostAttr: 0,
      },
    },
    log: [],
    snapshots: [],
    memoizedRolls: {},
    achievements: [],
  };
}

export function bumpStateRev(store: StoreState): number {
  store.stateRev = (store.stateRev || 0) + 1;
  return store.stateRev;
}

/**
 * Serializes only compact delta state for NovelAI storyStorage.
 * Never includes CompiledRuleset or AST caches.
 */
export function serializeStoreForStorage(store: StoreState): string {
  return JSON.stringify({
    schemaVersion: store.schemaVersion,
    rulesetId: store.rulesetId,
    stateRev: store.stateRev,
    activeActorId: store.activeActorId,
    actors: store.actors,
    ...(store.actorLorebookIds ? { actorLorebookIds: store.actorLorebookIds } : {}),
    turns: store.turns,
    tracks: store.tracks,
    relationships: store.relationships,
    decks: store.decks,
    world: store.world,
    settings: store.settings || {},
    story: store.story,
    stage: store.stage,
    ui: store.ui,
    log: store.log,
    snapshots: store.snapshots,
    memoizedRolls: store.memoizedRolls,
    achievements: store.achievements || [],
    ...(store.customOverlay ? { customOverlay: store.customOverlay } : {}),
    activeCategoryId: store.activeCategoryId ?? null,
    activeCategoryName: store.activeCategoryName || '',
  });
}

function parseRawStorage(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' ? (raw as Record<string, any>) : null;
}

export function peekStoredRuleset(
  raw: unknown
): { rulesetId?: string; activeCategoryId?: string | null } | null {
  const parsed = parseRawStorage(raw);
  if (!parsed || parsed.schemaVersion !== 1) return null;
  return {
    rulesetId: typeof parsed.rulesetId === 'string' ? parsed.rulesetId : undefined,
    activeCategoryId:
      typeof parsed.activeCategoryId === 'string' ? parsed.activeCategoryId : null,
  };
}

export function normalizeActorState(
  id: string,
  ra: Record<string, any>
): ActorRuntimeState {
  const actor: ActorRuntimeState = {
    id: typeof ra.id === 'string' ? ra.id : id,
    name: typeof ra.name === 'string' ? ra.name : id,
    role: typeof ra.role === 'string' ? ra.role : 'pc',
    ...(typeof ra.faction === 'string' ? { faction: ra.faction } : {}),
    inScene: typeof ra.inScene === 'boolean' ? ra.inScene : true,
    playerControlled: Boolean(ra.playerControlled),
    level: typeof ra.level === 'number' ? ra.level : 1,
    archetypes: Array.isArray(ra.archetypes) ? ra.archetypes : [],
    archetypeLevels: ra.archetypeLevels && typeof ra.archetypeLevels === 'object' ? ra.archetypeLevels : {},
    archetypeXp: ra.archetypeXp && typeof ra.archetypeXp === 'object' ? ra.archetypeXp : {},
    traits: Array.isArray(ra.traits) ? ra.traits : [],
    attr: ra.attr && typeof ra.attr === 'object' ? ra.attr : {},
    res: ra.res && typeof ra.res === 'object' ? ra.res : {},
    resMax: ra.resMax && typeof ra.resMax === 'object' ? ra.resMax : {},
    bodyPartHp: ra.bodyPartHp && typeof ra.bodyPartHp === 'object' ? ra.bodyPartHp : {},
    disabledZones: Array.isArray(ra.disabledZones) ? ra.disabledZones : [],
    skillState: ra.skillState && typeof ra.skillState === 'object' ? ra.skillState : {},
    conditions: Array.isArray(ra.conditions) ? ra.conditions : [],
    activeRestraints: Array.isArray(ra.activeRestraints) ? ra.activeRestraints : [],
    revealedCurses: Array.isArray(ra.revealedCurses) ? ra.revealedCurses : [],
    knownCurseRemovals: Array.isArray(ra.knownCurseRemovals) ? ra.knownCurseRemovals : [],
    inventory: Array.isArray(ra.inventory) ? ra.inventory : [],
    flags: ra.flags && typeof ra.flags === 'object' ? { ...ra.flags } : {},
    memoizedRolls: ra.memoizedRolls && typeof ra.memoizedRolls === 'object' ? ra.memoizedRolls : {},
    biometrics: ra.biometrics && typeof ra.biometrics === 'object' ? ra.biometrics : {},
    hands: ra.hands && typeof ra.hands === 'object' ? ra.hands : {},
    achievements: Array.isArray(ra.achievements) ? ra.achievements : [],
    ...(Array.isArray(ra.timedEffects) ? { timedEffects: ra.timedEffects } : {}),
    ...(ra.itemModes && typeof ra.itemModes === 'object' ? { itemModes: ra.itemModes } : {}),
    ...(ra.itemTimers && typeof ra.itemTimers === 'object' ? { itemTimers: { ...ra.itemTimers } } : {}),
    ...(ra.tickTimers && typeof ra.tickTimers === 'object' ? { tickTimers: { ...ra.tickTimers } } : {}),
    ...(ra.itemCharges && typeof ra.itemCharges === 'object' ? { itemCharges: { ...ra.itemCharges } } : {}),
    ...(ra.itemCooldowns && typeof ra.itemCooldowns === 'object' ? { itemCooldowns: { ...ra.itemCooldowns } } : {}),
    ...(Array.isArray(ra.shields)
      ? { shields: ra.shields.map((s: any) => (s && typeof s === 'object' ? { ...s } : s)) }
      : ra.shields && typeof ra.shields === 'object'
        ? { shields: JSON.parse(JSON.stringify(ra.shields)) }
        : {}),
    ...(Array.isArray(ra.mirrorTargets) ? { mirrorTargets: ra.mirrorTargets.map((m: any) => (m && typeof m === 'object' ? { ...m } : m)) } : {}),
    ...(ra.profileMods && typeof ra.profileMods === 'object' ? { profileMods: JSON.parse(JSON.stringify(ra.profileMods)) } : {}),
  };
  return actor;
}

export function reconcileStoreWithCompiled(
  compiled: CompiledRuleset,
  store: StoreState
): StoreState {
  const fresh = createInitialStore(compiled, { emptyActors: true });
  store.rulesetId = compiled.id;
  store.tracks = { ...fresh.tracks, ...(store.tracks || {}) };
  store.decks = { ...fresh.decks, ...(store.decks || {}) };

  const actors = store.actors || {};
  for (const actor of Object.values(actors)) {
    if (!actor || typeof actor !== 'object') continue;
    for (const a of getEffectiveAttributes(compiled, actor)) {
      if (actor.attr[a.key] === undefined) {
        actor.attr[a.key] = a.defaultValue;
      }
    }
    recalcActorResources(compiled, actor, { resetToStart: false });
  }

  const actorIds = Object.keys(actors);
  if (actorIds.length === 0) {
    store.activeActorId = '';
  } else if (!actors[store.activeActorId]) {
    store.activeActorId = actorIds[0];
  }
  store.stateRev = (store.stateRev || 0) + 1;
  return store;
}

export function deserializeStoreFromStorage(
  compiled: CompiledRuleset,
  raw: unknown,
  opts: { extendsId?: string } = {}
): StoreState | null {
  const parsed = parseRawStorage(raw);
  const parentId = opts.extendsId || compiled.manifest.extends;
  const isCompatibleRuleset = Boolean(
    parsed &&
    parsed.schemaVersion === 1 &&
    (parsed.rulesetId === compiled.id ||
      (parentId && parsed.rulesetId === parentId))
  );
  if (!parsed || !isCompatibleRuleset) {
    return null;
  }
  const isExtensionUpgrade = parsed.rulesetId !== compiled.id;

  const base = createInitialStore(compiled);
  const rawActors = parsed.actors && typeof parsed.actors === 'object' ? parsed.actors : {};
  const actors: Record<string, ActorRuntimeState> = {};

  for (const [id, a] of Object.entries(rawActors)) {
    if (!a || typeof a !== 'object') continue;
    const norm = normalizeActorState(id, a as Record<string, any>);
    if (isExtensionUpgrade) {
      for (const attrDef of getEffectiveAttributes(compiled, norm)) {
        if (norm.attr[attrDef.key] === undefined) {
          norm.attr[attrDef.key] = attrDef.defaultValue;
        }
      }
      recalcActorResources(compiled, norm, { resetToStart: false });
    }
    actors[id] = norm;
  }

  // Auto-migrate legacy "(Age <expr>)" archetype labels and backfill missing age flags
  const migRng = createRng();
  const ageStep = (compiled.manifest.chargen || []).find(
    (st) => st.kind === 'roll_flag' && String(st.config?.flagKey || st.id) === 'age'
  );
  for (const actor of Object.values(actors)) {
    const legacyRe = /^(.+?)\s*\(Age\s+([^)]+)\)$/i;
    let legacyAgeExpr: string | undefined;
    const nextArchs: string[] = [];
    for (const arch of actor.archetypes) {
      const m = legacyRe.exec(String(arch));
      if (m) {
        const cleanName = m[1].trim();
        legacyAgeExpr = legacyAgeExpr || m[2].trim();
        nextArchs.push(cleanName);
        if (actor.archetypeLevels[arch] !== undefined && actor.archetypeLevels[cleanName] === undefined) {
          actor.archetypeLevels[cleanName] = actor.archetypeLevels[arch];
          delete actor.archetypeLevels[arch];
        }
      } else {
        nextArchs.push(arch);
      }
    }
    actor.archetypes = nextArchs;

    const hasAge = actor.flags.age !== undefined && actor.flags.age !== null && actor.flags.age !== '';
    if (!hasAge && legacyAgeExpr) {
      let val = Math.floor(Number(evalExpr(legacyAgeExpr, { actor, attr: actor.attr, res: actor.res }, { rng: migRng }).value ?? 0));
      if (typeof ageStep?.config?.min === 'number') val = Math.max(ageStep.config.min, val);
      if (typeof ageStep?.config?.max === 'number') val = Math.min(ageStep.config.max, val);
      actor.flags.age = val;
      actor.flags.ageExpr = legacyAgeExpr;
    } else if (!hasAge && ageStep && (actor.flags.chargenComplete || actor.archetypes.length > 0)) {
      let expr: string | undefined;
      for (const name of actor.archetypes) {
        const cls = findClassDef(compiled, name);
        if (cls?.flagRolls?.age) {
          expr = cls.flagRolls.age;
          break;
        }
      }
      if (!expr) {
        expr =
          (typeof actor.flags.ageExpr === 'string' && actor.flags.ageExpr) ||
          ageStep.config?.roleExprMap?.[actor.role] ||
          (typeof ageStep.config?.expr === 'string' ? ageStep.config.expr : undefined);
      }
      if (expr) {
        let val = Math.floor(Number(evalExpr(expr, { actor, attr: actor.attr, res: actor.res }, { rng: migRng }).value ?? 0));
        if (typeof ageStep.config?.min === 'number') val = Math.max(ageStep.config.min, val);
        if (typeof ageStep.config?.max === 'number') val = Math.min(ageStep.config.max, val);
        actor.flags.age = val;
        actor.flags.ageExpr = expr;
      }
    }
    if (!actor.playerControlled && actor.flags.aiBehaviorHint === undefined) {
      rollActorBehaviorHint(compiled, actor, { rng: migRng });
    }
  }

  const actorIds = Object.keys(actors);
  const hasExplicitActorsObj = Boolean(parsed.actors && typeof parsed.actors === 'object' && !Array.isArray(parsed.actors));
  if (actorIds.length === 0 && !hasExplicitActorsObj) return null;

  const activeActorId =
    actorIds.length === 0
      ? ''
      : typeof parsed.activeActorId === 'string' && actors[parsed.activeActorId]
        ? parsed.activeActorId
        : actorIds[0];

  const snapshots = Array.isArray(parsed.snapshots)
    ? parsed.snapshots.slice(-LIMITS.maxSnapshots)
    : [];

  const rawTurns = parsed.turns && typeof parsed.turns === 'object' ? parsed.turns : null;
  const restoredOrder = Array.isArray(rawTurns?.order)
    ? rawTurns.order.filter((e: any) => e && typeof e.actorId === 'string' && Boolean(actors[e.actorId]))
    : [];
  const restoredTurns = rawTurns
    ? {
        active: Boolean(rawTurns.active) && restoredOrder.length > 0,
        round: typeof rawTurns.round === 'number' && rawTurns.round > 0 ? Math.floor(rawTurns.round) : (restoredOrder.length > 0 ? 1 : 0),
        index: restoredOrder.length > 0 ? Math.max(0, Math.min(Math.floor(Number(rawTurns.index) || 0), restoredOrder.length - 1)) : 0,
        order: restoredOrder,
        mode: typeof rawTurns.mode === 'string' ? rawTurns.mode : '',
        autoAdvance: Boolean(rawTurns.autoAdvance),
      }
    : base.turns;

  return {
    schemaVersion: 1,
    rulesetId: compiled.id,
    stateRev: typeof parsed.stateRev === 'number' ? parsed.stateRev : 1,
    activeActorId,
    actors,
    ...(parsed.actorLorebookIds && typeof parsed.actorLorebookIds === 'object' && !Array.isArray(parsed.actorLorebookIds)
      ? { actorLorebookIds: { ...parsed.actorLorebookIds } }
      : {}),
    turns: restoredTurns,
    tracks: parsed.tracks && typeof parsed.tracks === 'object' ? { ...base.tracks, ...parsed.tracks } : base.tracks,
    relationships: Array.isArray(parsed.relationships) ? parsed.relationships : [],
    decks: parsed.decks && typeof parsed.decks === 'object' ? { ...base.decks, ...parsed.decks } : base.decks,
    world: parsed.world && typeof parsed.world === 'object' ? { ...base.world, ...parsed.world, vars: { ...(parsed.world.vars || {}) } } : base.world,
    settings: (() => {
      const out: Record<string, boolean | string | number> = {};
      if (parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings)) {
        for (const [k, v] of Object.entries(parsed.settings)) {
          if (typeof v === 'boolean' || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) {
            out[k] = v;
          }
        }
      }
      return out;
    })(),
    story: parsed.story && typeof parsed.story === 'object'
      ? {
          started: Boolean(parsed.story.started),
          dismissed: Boolean(parsed.story.dismissed),
          ...(typeof parsed.story.scenarioId === 'string' ? { scenarioId: parsed.story.scenarioId } : {}),
          ...(typeof parsed.story.scenarioLabel === 'string' ? { scenarioLabel: parsed.story.scenarioLabel } : {}),
          ...(typeof parsed.story.premise === 'string' ? { premise: parsed.story.premise } : {}),
          ...(parsed.story.launchMode === 'ai_scene' || parsed.story.launchMode === 'editor_generate' || parsed.story.launchMode === 'manual'
            ? { launchMode: parsed.story.launchMode }
            : {}),
          ...(typeof parsed.story.startedAtMinutes === 'number' ? { startedAtMinutes: parsed.story.startedAtMinutes } : {}),
        }
      : { started: false, dismissed: false },
    stage: parsed.stage && typeof parsed.stage === 'object'
      ? {
          ...base.stage,
          ...parsed.stage,
          mode:
            typeof parsed.stage.mode === 'string' &&
            (!compiled.manifest.sceneModes ||
              Object.keys(compiled.manifest.sceneModes).length === 0 ||
              parsed.stage.mode in compiled.manifest.sceneModes)
              ? parsed.stage.mode
              : base.stage.mode,
          fields: { ...(parsed.stage.fields || {}) },
        }
      : base.stage,
    ui: parsed.ui && typeof parsed.ui === 'object'
      ? {
          ...base.ui,
          ...parsed.ui,
          observerEnabled: Boolean(parsed.ui.observerEnabled),
          aiPlannerEnabled:
            typeof parsed.ui.aiPlannerEnabled === 'boolean'
              ? parsed.ui.aiPlannerEnabled
              : Boolean(base.ui.aiPlannerEnabled),
          suggestedSceneMode:
            typeof parsed.ui.suggestedSceneMode === 'string' &&
            Boolean(compiled.manifest.sceneModes?.[parsed.ui.suggestedSceneMode])
              ? parsed.ui.suggestedSceneMode
              : null,
          suggestedStage: null,
          recentDeterministicEvents: [],
          clearDataConfirmStep: 0,
          documentEditMissing: false,
          lorebookEditMissing: false,
          rollDraft: parsed.ui.rollDraft && typeof parsed.ui.rollDraft === 'object'
            ? { ...base.ui.rollDraft, ...parsed.ui.rollDraft }
            : base.ui.rollDraft,
        }
      : base.ui,
    log: Array.isArray(parsed.log) ? parsed.log.slice(-25) : [],
    snapshots,
    memoizedRolls: parsed.memoizedRolls && typeof parsed.memoizedRolls === 'object' ? parsed.memoizedRolls : {},
    achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
    ...(parsed.customOverlay && typeof parsed.customOverlay === 'object' ? { customOverlay: parsed.customOverlay } : {}),
    activeCategoryId: typeof parsed.activeCategoryId === 'string' ? parsed.activeCategoryId : null,
    activeCategoryName: typeof parsed.activeCategoryName === 'string' ? parsed.activeCategoryName : '',
  };
}
