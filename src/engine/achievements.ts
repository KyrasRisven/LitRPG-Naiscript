import { createRng } from '../core/rng.ts';
import type {
  AchievementDef,
  CompiledRuleset,
  Rng,
  StoreState,
  UnlockedAchievement,
} from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';
import { getItemGarmentState } from './bodyGear.ts';
import { dispatchHooks, executeHookActions } from './hooks.ts';
import { getActiveSceneMode, matchesSceneMode } from './stage.ts';
import { applyResourceDelta } from './transactions.ts';

function achBuildEvalCtx(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): Record<string, any> {
  const actor = store.actors[actorId];
  if (!actor) return { world: store.world, stage: store.stage };
  const computed = getActorComputed(compiled, store, actorId);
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
    flags: actor.flags || {},
    cond: condMap,
    world: store.world,
    stage: store.stage,
  };
}

function achBuildHelpers(
  store: StoreState,
  actorId: string
): Record<string, (...args: any[]) => any> {
  const actor = store.actors[actorId];
  return {
    hasCondition: (key: string) =>
      Boolean(actor && Array.isArray(actor.conditions) && actor.conditions.some((c) => c.key === key)),
    hasTrait: (trait: string) =>
      Boolean(actor && Array.isArray(actor.traits) && actor.traits.includes(trait)),
    hasAchievement: (achKey: string) =>
      hasUnlockedAchievement(store, achKey, actorId),
    hasEquippedSlot: (slotKey: string) =>
      Boolean(actor && (actor.inventory || []).some((i) => i?.equipped && i.slot === slotKey)),
    hasIntactSlot: (slotKey: string) =>
      Boolean(
        actor &&
        (actor.inventory || []).some(
          (i) =>
            i?.equipped &&
            i.slot === slotKey &&
            i.damaged !== true &&
            !(typeof i.wear === 'number' && i.wear <= 0) &&
            getItemGarmentState(i) === 'intact'
        )
      ),
    isSlotDamaged: (slotKey: string) =>
      Boolean(
        actor &&
        (actor.inventory || []).some(
          (i) =>
            i?.equipped &&
            i.slot === slotKey &&
            (i.damaged === true || (typeof i.wear === 'number' && i.wear <= 0))
        )
      ),
    slotGarmentState: (slotKey: string) => {
      const found = actor ? (actor.inventory || []).find((i) => i?.slot === slotKey) : undefined;
      return getItemGarmentState(found);
    },
    isSlotDisheveled: (slotKey: string) =>
      Boolean(
        actor &&
        (actor.inventory || []).some(
          (i) => i?.equipped && i.slot === slotKey && getItemGarmentState(i) === 'disheveled'
        )
      ),
    isSlotShifted: (slotKey: string) =>
      Boolean(
        actor &&
        (actor.inventory || []).some(
          (i) => i?.equipped && i.slot === slotKey && getItemGarmentState(i) === 'shifted'
        )
      ),
    hasEdge: (edgeType: string, fromRef: string, toRef: string) => {
      const fId = fromRef === 'self' ? actorId : fromRef;
      const tId = toRef === 'self' ? actorId : toRef;
      return (store.relationships || []).some(
        (e) => e.edgeType === edgeType && e.from === fId && e.to === tId && e.value > 0
      );
    },
    edgeValue: (edgeType: string, fromRef: string, toRef: string) => {
      const fId = fromRef === 'self' ? actorId : fromRef;
      const tId = toRef === 'self' ? actorId : toRef;
      const found = (store.relationships || []).find(
        (e) => e.edgeType === edgeType && e.from === fId && e.to === tId
      );
      return found ? Number(found.value || 0) : 0;
    },
    hasItem: (keyOrName: string) => {
      if (!actor) return false;
      const q = String(keyOrName || '').trim().toLowerCase();
      return (actor.inventory || []).some(
        (i) => String(i?.key || '').toLowerCase() === q || String(i?.name || '').toLowerCase() === q
      );
    },
  };
}

export function hasUnlockedAchievement(
  store: StoreState,
  key: string,
  actorId?: string,
  scope?: 'actor' | 'world'
): boolean {
  if (!key) return false;
  if (scope === 'world' || !scope) {
    if ((store.achievements || []).some((a) => a.key === key)) return true;
  }
  if (scope === 'actor' || !scope) {
    const id = actorId || store.activeActorId;
    const actor = store.actors[id];
    if (actor && (actor.achievements || []).some((a) => a.key === key)) return true;
  }
  return false;
}

export function getActorUnlockedAchievements(
  store: StoreState,
  actorId?: string
): UnlockedAchievement[] {
  const id = actorId || store.activeActorId;
  const actor = store.actors[id];
  const seen = new Set<string>();
  const out: UnlockedAchievement[] = [];
  for (const list of [actor?.achievements || [], store.achievements || []]) {
    for (const entry of list) {
      if (!entry || !entry.key || seen.has(entry.key)) continue;
      seen.add(entry.key);
      out.push(entry);
    }
  }
  return out;
}

export function getEligibleAchievements(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: {
    actorId?: string;
    aiOnly?: boolean;
    deterministicOnly?: boolean;
    maxCandidates?: number;
  } = {}
): Array<{ def: AchievementDef; actorId: string }> {
  if (compiled.featureFlags?.achievements === false) return [];
  const catalog = compiled.manifest.achievements;
  if (!catalog || typeof catalog !== 'object') return [];

  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  const activeMode = getActiveSceneMode(compiled, store);
  const modeKey = activeMode?.key || '';
  const evalCtx = achBuildEvalCtx(compiled, store, actorId);
  const helpers = achBuildHelpers(store, actorId);

  const eligible: Array<{ def: AchievementDef; actorId: string }> = [];
  for (const [k, rawDef] of Object.entries(catalog)) {
    if (!rawDef) continue;
    const def: AchievementDef = rawDef.key ? rawDef : { ...rawDef, key: k };
    const isAi = def.aiEvaluated !== false;
    if (opts.aiOnly && !isAi) continue;
    if (opts.deterministicOnly && (isAi || !def.when)) continue;
    if (!matchesSceneMode(def.modes, modeKey)) continue;
    if (def.scope !== 'world' && Array.isArray(def.roles) && def.roles.length > 0) {
      if (!actor || !def.roles.includes(actor.role)) continue;
    }
    if (!def.repeatable && hasUnlockedAchievement(store, def.key, actorId, def.scope)) continue;
    if (def.when) {
      const ok = Boolean(
        evalExpr(compiled.astCache.get(def.when) ?? def.when, evalCtx, { helpers }).value
      );
      if (!ok) continue;
    }
    eligible.push({ def, actorId });
  }

  eligible.sort((a, b) => (b.def.priority ?? 50) - (a.def.priority ?? 50));
  if (typeof opts.maxCandidates === 'number' && opts.maxCandidates > 0) {
    return eligible.slice(0, opts.maxCandidates);
  }
  return eligible;
}

export function unlockAchievement(
  compiled: CompiledRuleset,
  store: StoreState,
  key: string,
  opts: { actorId?: string; evidence?: string; force?: boolean; rng?: Rng } = {}
): { ok: boolean; unlocked: boolean; key: string; title: string; cues: string[]; message: string } {
  const catalog = compiled.manifest.achievements;
  const rawDef = catalog?.[key];
  if (!rawDef) {
    return {
      ok: false,
      unlocked: false,
      key,
      title: '',
      cues: [],
      message: `Unknown achievement '${key}'.`,
    };
  }
  const def: AchievementDef = rawDef.key ? rawDef : { ...rawDef, key };
  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  if (def.scope !== 'world' && !actor) {
    return {
      ok: false,
      unlocked: false,
      key: def.key,
      title: def.title,
      cues: [],
      message: 'No active actor for actor-scoped achievement.',
    };
  }

  const targetList =
    def.scope === 'world'
      ? (store.achievements || (store.achievements = []))
      : (actor!.achievements || (actor!.achievements = []));

  const existing = targetList.find((a) => a.key === def.key);
  if (existing && !def.repeatable && !opts.force) {
    return {
      ok: true,
      unlocked: false,
      key: def.key,
      title: def.title,
      cues: [],
      message: `Achievement already unlocked: ${def.title}.`,
    };
  }

  const cleanEvidence = typeof opts.evidence === 'string' && opts.evidence.trim()
    ? opts.evidence.trim().slice(0, 200)
    : undefined;

  if (existing) {
    existing.count = (existing.count || 1) + 1;
    existing.unlockedAtMinutes = store.world.timeMinutes;
    if (cleanEvidence) existing.evidence = cleanEvidence;
  } else {
    targetList.push({
      key: def.key,
      title: def.title,
      ...(def.description ? { description: def.description } : {}),
      ...(def.tier ? { tier: def.tier } : {}),
      ...(cleanEvidence ? { evidence: cleanEvidence } : {}),
      unlockedAtMinutes: store.world.timeMinutes,
      count: 1,
    });
  }

  const cue =
    def.cueText ||
    `Achievement Unlocked: ${def.title}${def.description ? ` — ${def.description}` : ''}`;
  store.ui.primedCue = cue;
  const cues: string[] = [cue];

  const rng = opts.rng ?? createRng();
  const evalCtx = achBuildEvalCtx(compiled, store, actorId);
  const helpers = achBuildHelpers(store, actorId);
  if (Array.isArray(def.onUnlock) && def.onUnlock.length > 0) {
    const hRes = executeHookActions(compiled, store, def.onUnlock, evalCtx, {
      rng,
      applyResourceDelta,
      helpers,
    });
    cues.push(...hRes.cues);
  }
  const gRes = dispatchHooks(
    compiled,
    store,
    'onAchievementUnlocked',
    { ...evalCtx, achievement: def, achievementKey: def.key, evidence: cleanEvidence || '' },
    { rng, applyResourceDelta, helpers }
  );
  cues.push(...gRes.cues);

  store.stateRev++;
  return {
    ok: true,
    unlocked: true,
    key: def.key,
    title: def.title,
    cues,
    message: `🏆 ${def.title}`,
  };
}

export function evaluateDeterministicAchievements(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { actorId?: string; rng?: Rng } = {}
): Array<{ key: string; title: string; cues: string[]; message: string }> {
  const eligible = getEligibleAchievements(compiled, store, {
    actorId: opts.actorId,
    deterministicOnly: true,
  });
  const unlocked: Array<{ key: string; title: string; cues: string[]; message: string }> = [];
  for (const { def, actorId } of eligible) {
    const res = unlockAchievement(compiled, store, def.key, { actorId, rng: opts.rng });
    if (res.unlocked) {
      unlocked.push({ key: res.key, title: res.title, cues: res.cues, message: res.message });
    }
  }
  return unlocked;
}
