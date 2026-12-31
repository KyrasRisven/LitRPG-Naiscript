import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, Rng, StoreState, TurnEntry } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getRoleLabel } from '../manifest/rolesClasses.ts';
import { getActorComputed } from '../state/cache.ts';
import { dispatchHooks } from './hooks.ts';
import { rollInitiativeOrder } from './resolution.ts';
import { advanceTimeMinutes } from './timeAndSafety.ts';
import { applyResourceDelta } from './transactions.ts';

export interface CurrentTurnInfo {
  active: boolean;
  round: number;
  index: number;
  total: number;
  mode: string;
  autoAdvance: boolean;
  currentEntry?: TurnEntry;
  currentActor?: StoreState['actors'][string];
  nextEntry?: TurnEntry;
  nextActor?: StoreState['actors'][string];
  order: TurnEntry[];
}

function getLiveTurnOrder(store: StoreState): TurnEntry[] {
  const raw = store.turns?.order || [];
  return raw.filter((entry) => {
    const a = store.actors[entry.actorId];
    return Boolean(a && a.inScene);
  });
}

function buildHookCtx(compiled: CompiledRuleset, store: StoreState, actorId: string) {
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
    cond: condMap,
    world: store.world,
    stage: store.stage,
  };
}

function shouldSkipActorTurn(compiled: CompiledRuleset, store: StoreState, actorId: string): boolean {
  const expr = compiled.manifest.resolution?.initiativeSource?.skipTurnWhen;
  if (!expr) return false;
  const actor = store.actors[actorId];
  if (!actor) return true;
  return Boolean(evalExpr(expr, buildHookCtx(compiled, store, actorId)).value);
}

export function getCurrentTurnInfo(_compiled: CompiledRuleset, store: StoreState): CurrentTurnInfo {
  const ts = store.turns;
  if (!ts?.active) {
    return { active: false, round: 0, index: 0, total: 0, mode: ts?.mode || '', autoAdvance: Boolean(ts?.autoAdvance), order: [] };
  }
  const order = getLiveTurnOrder(store);
  if (order.length === 0) {
    return { active: false, round: ts.round || 0, index: 0, total: 0, mode: ts.mode || '', autoAdvance: Boolean(ts.autoAdvance), order: [] };
  }
  const idx = Math.max(0, Math.min(ts.index || 0, order.length - 1));
  const currentEntry = order[idx];
  const nextEntry = order.length > 1 ? order[(idx + 1) % order.length] : undefined;
  return {
    active: true,
    round: ts.round || 1,
    index: idx,
    total: order.length,
    mode: ts.mode || 'spotlight',
    autoAdvance: Boolean(ts.autoAdvance),
    currentEntry,
    currentActor: store.actors[currentEntry.actorId],
    nextEntry,
    nextActor: nextEntry ? store.actors[nextEntry.actorId] : undefined,
    order,
  };
}

export function getConsecutiveAiTurnActorIds(
  compiled: CompiledRuleset,
  store: StoreState,
  maxCount = 4
): string[] {
  const info = getCurrentTurnInfo(compiled, store);
  if (!info.active || !info.currentActor || info.currentActor.playerControlled) return [];
  const cap = Math.max(1, Math.min(info.order.length, Math.floor(maxCount)));
  const out: string[] = [];
  const seen = new Set<string>();
  for (let offset = 0; offset < info.order.length && out.length < cap; offset++) {
    const idx = (info.index + offset) % info.order.length;
    if (offset > 0 && idx === info.index) break;
    const entry = info.order[idx];
    const actor = store.actors[entry.actorId];
    if (!actor || !actor.inScene) continue;
    if (actor.playerControlled) break;
    if (shouldSkipActorTurn(compiled, store, actor.id)) continue;
    if (seen.has(actor.id)) break;
    seen.add(actor.id);
    out.push(actor.id);
  }
  return out;
}

export function startTurnTracker(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { actorIds?: string[]; mode?: string; rng?: Rng } = {}
): { ok: boolean; message: string; order: TurnEntry[] } {
  const rng = opts.rng ?? createRng();
  const src = compiled.manifest.resolution?.initiativeSource;
  const mode = String(opts.mode || src?.mode || 'spotlight').toLowerCase();

  let ids = Array.isArray(opts.actorIds) && opts.actorIds.length > 0
    ? opts.actorIds.filter((id) => Boolean(store.actors[id]))
    : Object.values(store.actors).filter((a) => a.inScene).map((a) => a.id);
  if (ids.length === 0) {
    ids = Object.keys(store.actors);
  }
  if (ids.length === 0) {
    return { ok: false, message: 'No actors available for turns.', order: [] };
  }
  const activeIds = ids.filter((id) => !shouldSkipActorTurn(compiled, store, id));
  if (activeIds.length > 0) ids = activeIds;

  let order: TurnEntry[];
  if (mode === 'roll') {
    order = rollInitiativeOrder(compiled, store, ids, { rng });
  } else if (mode === 'role_order') {
    const roleOrder = Array.isArray(src?.roleOrder) ? src!.roleOrder : [];
    const roleRank = (role: string): number => {
      const idx = roleOrder.indexOf(role);
      return idx >= 0 ? idx : roleOrder.length;
    };
    const sorted = [...ids].sort((aId, bId) => {
      const a = store.actors[aId];
      const b = store.actors[bId];
      const ra = roleRank(a.role);
      const rb = roleRank(b.role);
      if (ra !== rb) return ra - rb;
      const pa = a.playerControlled ? 0 : 1;
      const pb = b.playerControlled ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return 0;
    });
    order = sorted.map((actorId, idx) => ({ actorId, pass: 1, init: sorted.length - idx }));
  } else {
    const sorted = [...ids].sort((aId, bId) => {
      const pa = store.actors[aId]?.playerControlled ? 0 : 1;
      const pb = store.actors[bId]?.playerControlled ? 0 : 1;
      return pa - pb;
    });
    order = sorted.map((actorId, idx) => ({ actorId, pass: 1, init: sorted.length - idx }));
  }

  if (order.length === 0) {
    return { ok: false, message: 'Failed to build turn order.', order: [] };
  }

  store.turns = {
    active: true,
    round: 1,
    index: 0,
    order,
    mode,
    autoAdvance: Boolean(src?.autoAdvanceOnGeneration),
  };
  store.activeActorId = order[0].actorId;

  const firstActor = store.actors[order[0].actorId];
  dispatchHooks(compiled, store, 'onRoundStart', { ...buildHookCtx(compiled, store, order[0].actorId), round: 1 }, { rng, applyResourceDelta });
  dispatchHooks(compiled, store, 'onTurnStart', { ...buildHookCtx(compiled, store, order[0].actorId), round: 1 }, { rng, applyResourceDelta });
  store.stateRev++;

  const orderNames = order.map((e) => {
    const a = store.actors[e.actorId];
    const pTag = e.pass > 1 ? ` · P${e.pass}` : '';
    return mode === 'roll' ? `${a?.name || e.actorId}(${e.init}${pTag})` : `${a?.name || e.actorId}${pTag ? ` (P${e.pass})` : ''}`;
  });
  return {
    ok: true,
    message: `Round 1 started (${mode}): ${orderNames.join(' → ')}. Turn: ${firstActor?.name || order[0].actorId}.`,
    order,
  };
}

export function endTurnTracker(store: StoreState): { ok: boolean; message: string } {
  store.turns = {
    active: false,
    round: 0,
    index: 0,
    order: [],
    mode: store.turns?.mode || '',
    autoAdvance: false,
  };
  store.stateRev++;
  return { ok: true, message: 'Turn tracker ended.' };
}

export function advanceTurn(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { rng?: Rng } = {}
): { ok: boolean; message: string; round: number; actorId: string; wrappedRound: boolean } {
  const rng = opts.rng ?? createRng();
  if (!store.turns?.active || store.turns.order.length === 0) {
    const started = startTurnTracker(compiled, store, opts);
    return {
      ok: started.ok,
      message: started.message,
      round: store.turns?.round || 1,
      actorId: store.activeActorId,
      wrappedRound: false,
    };
  }

  const order = getLiveTurnOrder(store);
  if (order.length === 0) {
    endTurnTracker(store);
    return { ok: false, message: 'No in-scene actors left; turn tracker ended.', round: 0, actorId: store.activeActorId, wrappedRound: false };
  }
  store.turns.order = order;

  const curIdx = Math.max(0, Math.min(store.turns.index, order.length - 1));
  const endingId = order[curIdx].actorId;
  const endingActor = store.actors[endingId];
  if (endingActor) {
    dispatchHooks(compiled, store, 'onTurnEnd', { ...buildHookCtx(compiled, store, endingId), round: store.turns.round }, { rng, applyResourceDelta });
    if ((order[curIdx].pass ?? 1) <= 1) {
      endingActor.conditions = (endingActor.conditions || []).filter((c) => {
        if (c.unit === 'turns' && typeof c.remaining === 'number') {
          c.remaining -= 1;
          return c.remaining > 0;
        }
        return true;
      });
    }
  }

  let nextIdx = curIdx + 1;
  let wrappedRound = false;
  if (nextIdx >= order.length) {
    nextIdx = 0;
    store.turns.round = (store.turns.round || 1) + 1;
    wrappedRound = true;
  }
  let skipSteps = 0;
  while (skipSteps < order.length && shouldSkipActorTurn(compiled, store, order[nextIdx].actorId)) {
    nextIdx++;
    if (nextIdx >= order.length) {
      nextIdx = 0;
      store.turns.round = (store.turns.round || 1) + 1;
      wrappedRound = true;
    }
    skipSteps++;
  }
  store.turns.index = nextIdx;
  const nextId = order[nextIdx].actorId;
  const nextActor = store.actors[nextId];
  store.activeActorId = nextId;
  if (store.ui.pendingTurnPlan && store.ui.pendingTurnPlan.actorId !== nextId) {
    store.ui.pendingTurnPlan = null;
  }

  let roundNote = '';
  if (wrappedRound) {
    const roundMins = Number(compiled.manifest.resolution?.initiativeSource?.advanceMinutesOnRound ?? 0);
    if (roundMins > 0) {
      advanceTimeMinutes(compiled, store, roundMins, { rng });
      roundNote = ` (+${roundMins}m)`;
    }
    dispatchHooks(compiled, store, 'onRoundStart', { ...buildHookCtx(compiled, store, nextId), round: store.turns.round }, { rng, applyResourceDelta });
  }
  dispatchHooks(compiled, store, 'onTurnStart', { ...buildHookCtx(compiled, store, nextId), round: store.turns.round }, { rng, applyResourceDelta });
  store.stateRev++;

  const roleTag = nextActor ? getRoleLabel(compiled, nextActor.role) : '';
  const ctrlTag = nextActor?.playerControlled ? 'Player' : 'AI';
  return {
    ok: true,
    message: `Round ${store.turns.round}${roundNote} · Turn: ${nextActor?.name || nextId} (${ctrlTag}${roleTag ? ` ${roleTag}` : ''})`,
    round: store.turns.round,
    actorId: nextId,
    wrappedRound,
  };
}

export function setTurnActor(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  opts: { rng?: Rng } = {}
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: `Unknown actor '${actorId}'.` };
  if (!store.turns?.active) {
    startTurnTracker(compiled, store, { rng: opts.rng });
  }
  const ts = store.turns!;
  let idx = ts.order.findIndex((e) => e.actorId === actorId);
  if (idx < 0) {
    ts.order.push({ actorId, pass: 1, init: 0 });
    idx = ts.order.length - 1;
  }
  ts.index = idx;
  store.activeActorId = actorId;
  if (store.ui.pendingTurnPlan && store.ui.pendingTurnPlan.actorId !== actorId) {
    store.ui.pendingTurnPlan = null;
  }
  const rng = opts.rng ?? createRng();
  dispatchHooks(compiled, store, 'onTurnStart', { ...buildHookCtx(compiled, store, actorId), round: ts.round }, { rng, applyResourceDelta });
  store.stateRev++;
  return { ok: true, message: `Round ${ts.round} · Turn set to ${actor.name}.` };
}

export function toggleAutoAdvanceTurns(
  store: StoreState,
  value?: boolean
): { ok: boolean; autoAdvance: boolean; message: string } {
  if (!store.turns) {
    store.turns = { active: false, round: 0, index: 0, order: [], mode: '', autoAdvance: false };
  }
  const next = typeof value === 'boolean' ? value : !store.turns.autoAdvance;
  store.turns.autoAdvance = next;
  store.stateRev++;
  return { ok: true, autoAdvance: next, message: `Auto-advance turns: ${next ? 'ON' : 'OFF'}.` };
}
