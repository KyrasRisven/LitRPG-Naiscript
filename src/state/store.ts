import type { ActorRuntimeState, CompiledRuleset, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { createRng } from '../core/rng.ts';

export function createInitialActor(
  compiled: CompiledRuleset,
  id: string,
  name: string,
  opts: { role?: string; seed?: number } = {}
): ActorRuntimeState {
  const m = compiled.manifest;
  const rng = createRng(opts.seed);
  const attr: Record<string, number> = {};
  const mod: Record<string, number> = {};
  for (const a of m.attributes || []) {
    attr[a.key] = a.defaultValue;
    mod[a.key] = Number(evalExpr(a.modExpr, { val: a.defaultValue, attr, mod }, { rng }).value ?? 0);
  }

  const biometrics: Record<string, number> = {};
  if (m.anatomy?.biometrics) {
    const bioMap = new Map(m.anatomy.biometrics.map((b) => [b.key, b]));
    for (const k of compiled.biometricOrder) {
      const def = bioMap.get(k);
      if (def) {
        const v = Number(evalExpr(def.rollOrFormulaExpr, { attr, mod, biometrics, actor: { level: 1, attr, biometrics } }, { rng }).value ?? 0);
        biometrics[k] = v;
      }
    }
  }

  const derived: Record<string, number> = {};
  const dMap = new Map((m.derivedStats || []).map((d) => [d.key, d]));
  for (const k of compiled.derivedOrder) {
    const def = dMap.get(k);
    if (def) {
      let v = Number(evalExpr(def.formulaExpr, { attr, mod, derived, biometrics, actor: { level: 1, attr, mod, biometrics } }, { rng }).value ?? 0);
      if (typeof def.min === 'number') v = Math.max(def.min, v);
      if (typeof def.max === 'number') v = Math.min(def.max, v);
      derived[k] = v;
    }
  }

  const res: Record<string, number> = {};
  const resMax: Record<string, number> = {};
  for (const r of m.resources || []) {
    const maxVal = r.maxExpr
      ? Number(evalExpr(r.maxExpr, { attr, mod, derived, res, actor: { level: 1, attr, mod } }, { rng }).value ?? 0)
      : 0;
    resMax[r.key] = maxVal;
    if (r.startExpr === 'max') {
      res[r.key] = maxVal;
    } else if (r.startExpr) {
      res[r.key] = Number(evalExpr(r.startExpr, { attr, mod, derived, res, actor: { level: 1, attr, mod } }, { rng }).value ?? 0);
    } else {
      res[r.key] = 0;
    }
  }

  const hands: Record<string, any[]> = {};
  for (const dk of Object.keys(m.decks || {})) hands[dk] = [];

  return {
    id,
    name,
    role: opts.role || 'pc',
    inScene: true,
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
    inventory: [],
    flags: {},
    memoizedRolls: {},
    biometrics,
    hands,
  };
}

export function createInitialStore(
  compiled: CompiledRuleset,
  opts: { actorName?: string; actorId?: string; seed?: number } = {}
): StoreState {
  const actorId = opts.actorId || 'pc_1';
  const actorName = opts.actorName || 'Adventurer';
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
    actors: { [actorId]: createInitialActor(compiled, actorId, actorName, { seed: opts.seed }) },
    tracks,
    relationships: [],
    decks,
    world: { timeMinutes: 0, period: 'day', day: 1, month: 1, isNight: false, weather: 'clear', vars: {} },
    stage: { name: '', roundScale: compiled.manifest.resolution?.defaultRoundScale || 'combat', fields: {} },
    ui: { activeTab: 'play', pendingDecision: null, primedCue: '' },
    log: [],
    snapshots: [],
    memoizedRolls: {},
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
    tracks: store.tracks,
    relationships: store.relationships,
    decks: store.decks,
    world: store.world,
    stage: store.stage,
    ui: store.ui,
    log: store.log,
    snapshots: store.snapshots,
    memoizedRolls: store.memoizedRolls,
  });
}
