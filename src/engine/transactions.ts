import { LIMITS } from '../core/limits.ts';
import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, ResourceDef, Rng, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';
import { dispatchHooks, executeHookActions } from './hooks.ts';
import { rollTable } from './tablesDecks.ts';

export interface ResourceTxInput {
  targetId: string;
  resource: string;
  delta: number;
  sourceTag?: string;
  damageType?: string;
  causedBy?: string;
}

export interface ResourceTxResult {
  appliedDelta: number;
  overflow: number;
  triggeredThresholds: string[];
  cycled: boolean;
  defeated: string | null;
  cues: string[];
  log: string[];
}

export function convertCurrency(
  resourceDef: ResourceDef,
  amounts: Record<string, number>
): { baseTotal: number; weight: number } {
  let baseTotal = 0;
  let weight = 0;
  for (const den of resourceDef.denominations || []) {
    const qty = Number(amounts[den.key] ?? 0);
    baseTotal += qty * den.ratioToBase;
    weight += qty * (den.weightPerUnit ?? 0);
  }
  return {
    baseTotal: Math.round(baseTotal * 1e9) / 1e9,
    weight: Math.round(weight * 1e9) / 1e9,
  };
}

/**
 * Deterministic 6-step ResourceTransaction pipeline:
 * 1. onResourceDelta hooks
 * 2. absorptionChain redirection
 * 3. clamp & overflowTo
 * 4. thresholds[] sorted descending by priority
 * 5. onMaxCycle (if res >= max)
 * 6. defeatConditions[] sorted descending by priority
 */
export function applyResourceDelta(
  compiled: CompiledRuleset,
  store: StoreState,
  txInput: ResourceTxInput,
  deps: { rng?: Rng; depth?: number; seenHookIds?: Set<string> } = {}
): ResourceTxResult {
  const rng = deps.rng ?? createRng();
  const depth = deps.depth ?? 0;
  const maxDepth = compiled.manifest.hookGuardrails?.maxDepth ?? LIMITS.maxHookDepth;
  const seen = deps.seenHookIds ?? new Set<string>();
  const out: ResourceTxResult = {
    appliedDelta: 0,
    overflow: 0,
    triggeredThresholds: [],
    cycled: false,
    defeated: null,
    cues: [],
    log: [],
  };
  if (depth >= maxDepth) return out;

  const actor = store.actors[txInput.targetId];
  if (!actor) return out;
  const rDef = compiled.manifest.resources.find((r) => r.key === txInput.resource);
  const computedBefore = getActorComputed(compiled, store, actor.id);

  // Step 1: onResourceDelta hooks
  const tx = {
    resource: txInput.resource,
    delta: txInput.delta,
    sourceTag: txInput.sourceTag || '',
    damageType: txInput.damageType || '',
    causedBy: txInput.causedBy || '',
  };
  const hRes = dispatchHooks(
    compiled,
    store,
    'onResourceDelta',
    { self: actor, actor, target: actor, res: actor.res, attr: computedBefore.attr, mod: computedBefore.mod, derived: computedBefore.derived, tx },
    { rng, depth, seenHookIds: seen, applyResourceDelta }
  );
  if (hRes.txDelta !== null) tx.delta = hRes.txDelta;
  out.cues.push(...hRes.cues);

  let remaining = tx.delta;

  // Step 2: absorptionChain redirection for negative deltas (e.g. tempHp -> hp)
  if (remaining < 0 && Array.isArray(rDef?.absorptionChain) && rDef!.absorptionChain.length > 0) {
    for (const chainKey of rDef!.absorptionChain) {
      if (remaining >= 0) break;
      if (chainKey === tx.resource) break;
      const avail = actor.res[chainKey] ?? 0;
      if (avail > 0) {
        const absorb = Math.min(avail, -remaining);
        actor.res[chainKey] = avail - absorb;
        remaining += absorb;
      }
    }
  }

  // Step 3: apply delta, clamp, and overflowTo
  const prev = actor.res[tx.resource] ?? 0;
  const nextRaw = prev + remaining;
  if (rDef && rDef.min !== null && nextRaw < rDef.min) {
    actor.res[tx.resource] = rDef.min;
    out.overflow = nextRaw - rDef.min; // negative remainder
    out.appliedDelta = rDef.min - prev;
    if (rDef.overflowTo && out.overflow !== 0) {
      if (rDef.overflowTo.targetType === 'resource') {
        const ov = applyResourceDelta(
          compiled,
          store,
          { targetId: actor.id, resource: rDef.overflowTo.key, delta: out.overflow, sourceTag: `${tx.resource}_overflow` },
          { rng, depth: depth + 1, seenHookIds: seen }
        );
        out.cues.push(...ov.cues);
        out.triggeredThresholds.push(...ov.triggeredThresholds);
      } else {
        actor.attr[rDef.overflowTo.key] = (actor.attr[rDef.overflowTo.key] ?? 0) + out.overflow;
      }
    }
  } else {
    actor.res[tx.resource] = nextRaw;
    out.appliedDelta = remaining;
  }

  store.stateRev++;
  const computedAfter = getActorComputed(compiled, store, actor.id);
  const evalCtx = {
    self: actor,
    actor,
    target: actor,
    res: actor.res,
    attr: computedAfter.attr,
    mod: computedAfter.mod,
    derived: computedAfter.derived,
    biometrics: computedAfter.biometrics,
    capabilities: computedAfter.capabilities,
    tx,
  };

  // Step 4: thresholds[] sorted by descending priority
  if (Array.isArray(rDef?.thresholds) && rDef!.thresholds.length > 0) {
    const sorted = [...rDef!.thresholds].sort((a, b) => b.priority - a.priority);
    for (const th of sorted) {
      const ok = Boolean(evalExpr(compiled.astCache.get(th.when) ?? th.when, evalCtx, { rng }).value);
      if (ok) {
        out.triggeredThresholds.push(th.id);
        const thRes = executeHookActions(compiled, store, th.actions, evalCtx, { rng, depth: depth + 1, seenHookIds: seen, applyResourceDelta });
        out.cues.push(...thRes.cues);
      }
    }
  }

  // Step 5: onMaxCycle (e.g., Arousal / Climax cycle)
  const maxVal = actor.resMax[tx.resource] ?? 0;
  if (rDef?.onMaxCycle && maxVal > 0 && actor.res[tx.resource] >= maxVal) {
    out.cycled = true;
    const cycle = rDef.onMaxCycle;
    const resetVal = Number(evalExpr(cycle.resetToExpr, evalCtx, { rng }).value ?? 0);
    actor.res[tx.resource] = resetVal;
    if (cycle.cycleCounterKey) {
      actor.res[cycle.cycleCounterKey] = (actor.res[cycle.cycleCounterKey] ?? 0) + 1;
    }
    const cRes = executeHookActions(compiled, store, cycle.actions, evalCtx, { rng, depth: depth + 1, seenHookIds: seen, applyResourceDelta });
    out.cues.push(...cRes.cues);
    store.stateRev++;
  }

  // Step 6: defeatConditions[] sorted by descending priority
  const computedFinal = getActorComputed(compiled, store, actor.id);
  const defeatCtx = {
    self: actor,
    actor,
    target: actor,
    res: actor.res,
    attr: computedFinal.attr,
    mod: computedFinal.mod,
    derived: computedFinal.derived,
    biometrics: computedFinal.biometrics,
    capabilities: computedFinal.capabilities,
    tx,
  };
  const defeats = [...(compiled.manifest.resolution?.defeatConditions || [])].sort((a, b) => b.priority - a.priority);
  for (const dc of defeats) {
    const ok = Boolean(evalExpr(dc.when, defeatCtx, { rng }).value);
    if (ok) {
      out.defeated = dc.id;
      const dRes = executeHookActions(compiled, store, dc.actions, defeatCtx, { rng, depth: depth + 1, seenHookIds: seen, applyResourceDelta });
      out.cues.push(...dRes.cues);
      break;
    }
  }

  return out;
}

export interface SpendActionResult {
  ok: boolean;
  cost: number;
  resource: string;
  message: string;
  cues: string[];
  rolled?: { tableId: string; roll: number; label: string };
}

/**
 * Executes a manifest SpendActionDef: checks requiresExpr & affordability,
 * deducts cost via applyResourceDelta, and runs actions including `roll_table`.
 */
export async function executeSpendAction(
  compiled: CompiledRuleset,
  store: StoreState,
  actionId: string,
  opts: {
    actorId?: string;
    rng?: Rng;
    readShard?: (entryName: string) => Promise<any>;
  } = {}
): Promise<SpendActionResult> {
  const rng = opts.rng ?? createRng();
  const list = compiled.manifest.spendActions || [];
  const norm = String(actionId || '').trim().toLowerCase();
  const sa = list.find((s) => s.id === actionId || s.id.toLowerCase() === norm);
  if (!sa) {
    return { ok: false, cost: 0, resource: '', message: `Unknown spend action '${actionId}'.`, cues: [] };
  }

  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  if (!actor) {
    return { ok: false, cost: 0, resource: sa.resource, message: 'No active actor.', cues: [] };
  }

  const computed = getActorComputed(compiled, store, actor.id);
  const evalCtx: Record<string, any> = {
    actor,
    self: actor,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    res: actor.res,
    world: store.world,
    stage: store.stage,
    capabilities: computed.capabilities,
  };

  if (sa.requiresExpr) {
    const allowed = Boolean(evalExpr(sa.requiresExpr, evalCtx, { rng }).value);
    if (!allowed) {
      return {
        ok: false,
        cost: 0,
        resource: sa.resource,
        message: `Cannot use '${sa.label}' right now (requirement not met).`,
        cues: [],
      };
    }
  }

  const cost = Math.max(0, Math.floor(Number(evalExpr(sa.costExpr || '0', evalCtx, { rng }).value ?? 0)));
  const rDef = compiled.manifest.resources.find((r) => r.key === sa.resource);
  const resLabel = rDef?.label || sa.resource;
  if (rDef && rDef.min !== null && (actor.res[sa.resource] ?? 0) - cost < rDef.min) {
    return {
      ok: false,
      cost,
      resource: sa.resource,
      message: `Not enough ${resLabel} (need ${cost}, have ${actor.res[sa.resource] ?? 0}).`,
      cues: [],
    };
  }

  const cues: string[] = [];
  if (cost > 0) {
    const txRes = applyResourceDelta(
      compiled,
      store,
      { targetId: actor.id, resource: sa.resource, delta: -cost, sourceTag: 'spend_action' },
      { rng }
    );
    cues.push(...txRes.cues);
  }

  let lastRolled: { tableId: string; roll: number; label: string } | undefined;
  let lastPrefix = '';
  for (const act of sa.actions || []) {
    if (act.op === 'roll_table') {
      let tableId: string | undefined;
      if (act.stageFieldTableMap) {
        const val = store.stage?.fields?.[act.stageFieldTableMap.field];
        tableId = act.stageFieldTableMap.map?.[val] || act.stageFieldTableMap.defaultTableId;
      } else {
        tableId = act.tableId;
      }
      if (!tableId || !compiled.manifest.tables?.[tableId]) {
        cues.push(`Table '${tableId || 'unknown'}' not found.`);
        continue;
      }
      const rolled = await rollTable(compiled, store, tableId, { actorId: actor.id }, { rng, readShard: opts.readShard });
      lastRolled = { tableId: rolled.tableId, roll: rolled.roll, label: rolled.label };
      lastPrefix = String(act.primePrefix || '');
      const cue = `${lastPrefix}[${rolled.roll}] ${rolled.label}`;
      store.ui.primedCue = cue;
      cues.push(cue);
    } else {
      const hRes = executeHookActions(compiled, store, [act], evalCtx, { rng, applyResourceDelta });
      cues.push(...hRes.cues);
    }
  }

  store.stateRev++;
  let message: string;
  if (lastRolled) {
    message = `Spent ${cost} ${resLabel} → ${lastPrefix}[${lastRolled.roll}] ${lastRolled.label}`;
  } else if (cues.length > 0) {
    message = `Spent ${cost} ${resLabel}: ${cues[0]}`;
  } else {
    message = `Used ${sa.label} (-${cost} ${resLabel}).`;
  }
  return { ok: true, cost, resource: sa.resource, message, cues, rolled: lastRolled };
}
