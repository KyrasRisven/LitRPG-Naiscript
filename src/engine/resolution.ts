import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, Rng, StoreState } from '../core/types.ts';
import { evalExpr, rollDiceChannel } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';
import { dispatchHooks, executeHookActions } from './hooks.ts';
import { computeSlotGroupPenalties } from './bodyGear.ts';
import { lookup1d, lookup2d } from './tablesDecks.ts';
import { applyResourceDelta } from './transactions.ts';

export interface CheckResult {
  checkId: string;
  mode: string;
  total: number;
  outcomeId: string;
  outcomeLabel: string;
  secondaryOutcomeIds: string[];
  channels: Record<string, any>;
  axes: Record<string, number>;
  stepsRun: string[];
  hitBand?: 'miss' | 'armor_only' | 'flesh';
  outputs: Record<string, any>;
  itemMutations: Array<{ prop: string; value: any }>;
  cues: string[];
}

function makeChannelObj(rolls: number[], rawRolls: number[], sym: Record<string, number>, baseCtx: Record<string, any>, rng: Rng): any {
  return {
    rolls,
    rawRolls,
    firstRoll: rolls[0] ?? 0,
    sum: rolls.reduce((a, b) => a + b, 0),
    max: rolls.length ? Math.max(...rolls) : 0,
    min: rolls.length ? Math.min(...rolls) : 0,
    sym,
    hasMatch: () => rolls.length >= 2 && new Set(rolls).size < rolls.length,
    count: (predExpr: string) =>
      rolls.filter((r) => Boolean(evalExpr(predExpr, { ...baseCtx, r }, { rng }).value)).length,
  };
}

export function runCheck(
  compiled: CompiledRuleset,
  store: StoreState,
  checkId: string,
  opts: {
    actorId?: string;
    defenderId?: string;
    attr?: string;
    dc?: number;
    bp?: number;
    dieMod?: number;
    resultMod?: number;
    fixedRoll?: number;
    defenderTotal?: number;
    inputs?: Record<string, any>;
  } = {},
  deps: { rng?: Rng } = {}
): CheckResult {
  const cDef = compiled.manifest.resolution?.checks?.[checkId];
  if (!cDef) throw new Error(`Check '${checkId}' not found.`);

  const rng = deps.rng ?? createRng();
  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  const computed = getActorComputed(compiled, store, actorId);
  const defender = opts.defenderId ? store.actors[opts.defenderId] : undefined;
  const defenderComputed = defender ? getActorComputed(compiled, store, defender.id) : undefined;

  const choice: Record<string, any> = {};
  for (const inp of cDef.inputs || []) {
    if (opts.inputs && inp.key in opts.inputs) {
      choice[inp.key] = opts.inputs[inp.key];
    } else if (inp.defaultExpr) {
      choice[inp.key] = evalExpr(inp.defaultExpr, { actor, attr: computed.attr, mod: computed.mod, derived: computed.derived }, { rng }).value;
    }
  }
  if (opts.inputs) {
    for (const [k, v] of Object.entries(opts.inputs)) choice[k] = v;
  }

  const effectiveAttrKey = opts.attr || '';
  const effectiveAttr = effectiveAttrKey ? computed.attr[effectiveAttrKey] ?? 0 : 0;
  const helpers = {
    lookup1d: (tid: string, val: number, col?: string) => lookup1d(compiled, tid, val, col),
    lookup2d: (tid: string, rv: number | string, cv: number | string) => lookup2d(compiled, tid, rv, cv),
    mod: (key: string) => computed.mod[key] ?? 0,
    biometric: (key: string) => computed.biometrics[key] ?? 0,
    hasCapability: (cap: string) => computed.capabilities.has(cap),
  };

  const slotPen = computeSlotGroupPenalties(compiled, store, actorId);
  const baseCtx: Record<string, any> = {
    actor,
    self: actor,
    defender: defender ? { ...defender, derived: defenderComputed?.derived, attr: defenderComputed?.attr, mod: defenderComputed?.mod } : undefined,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    biometrics: computed.biometrics,
    res: actor.res,
    capabilities: computed.capabilities,
    choice,
    effectiveAttr,
    dieMod: (opts.dieMod ?? 0) + slotPen.dieMod,
    resultMod: (opts.resultMod ?? 0) + slotPen.resultMod,
    dc: opts.dc ?? 10,
    bp: opts.bp ?? 0,
    sim: {},
  };

  // Handle chained mode
  if (cDef.mode === 'chained') {
    const stepsRun: string[] = [];
    let last: CheckResult = {
      checkId, mode: 'chained', total: 0, outcomeId: 'pass', outcomeLabel: 'Pass',
      secondaryOutcomeIds: [], channels: {}, axes: {}, stepsRun, outputs: {}, itemMutations: [], cues: [],
    };
    for (const st of cDef.steps || []) {
      stepsRun.push(st.id);
      if (st.checkId) {
        const sub = runCheck(compiled, store, st.checkId, opts, deps);
        last = { ...sub, stepsRun };
        const passed = sub.outcomeId !== 'fail' && sub.outcomeId !== 'crit_fail' && sub.outcomeId !== 'fumble';
        if (passed && st.onPass === 'stop') break;
        if (!passed && st.onFail === 'stop') break;
      }
    }
    return last;
  }

  // Handle simulation intermediate variables
  if (Array.isArray(cDef.variables)) {
    const sim: Record<string, any> = {};
    baseCtx.sim = sim;
    for (const v of cDef.variables) {
      sim[v.key] = evalExpr(compiled.astCache.get(v.expr) ?? v.expr, baseCtx, { rng, helpers }).value;
    }
  }

  // Roll all channels
  const ch: Record<string, any> = {};
  const allRolls: number[] = [];
  const allSym: Record<string, number> = {};
  for (const [chId, chDef] of Object.entries(cDef.channels || {})) {
    if (chDef.when && !evalExpr(chDef.when, baseCtx, { rng, helpers }).value) continue;
    let rolls: number[];
    let rawRolls: number[];
    const sym: Record<string, number> = {};

    if (typeof opts.fixedRoll === 'number') {
      rolls = [opts.fixedRoll];
      rawRolls = [opts.fixedRoll];
    } else if (Array.isArray(chDef.faces) && chDef.faces.length > 0) {
      const dr = rollDiceChannel(chDef.diceExpr, baseCtx, rng);
      rolls = [];
      rawRolls = dr.rawRolls;
      for (const r of dr.rawRolls) {
        const face = chDef.faces[(r - 1) % chDef.faces.length];
        if (typeof face === 'number') {
          rolls.push(face);
        } else if (face && typeof face === 'object') {
          rolls.push(0);
          for (const [sk, sv] of Object.entries(face)) {
            sym[sk] = (sym[sk] || 0) + Number(sv);
            allSym[sk] = (allSym[sk] || 0) + Number(sv);
          }
        }
      }
    } else {
      const dr = rollDiceChannel(chDef.diceExpr, baseCtx, rng);
      rolls = dr.rolls;
      rawRolls = dr.rawRolls;
    }

    ch[chId] = makeChannelObj(rolls, rawRolls, sym, baseCtx, rng);
    allRolls.push(...rolls);
  }
  ch.all = makeChannelObj(allRolls, allRolls, allSym, baseCtx, rng);
  baseCtx.ch = ch;

  // Compute total
  let total = 0;
  if (cDef.totalExpr) {
    total = Number(evalExpr(compiled.astCache.get(cDef.totalExpr) ?? cDef.totalExpr, baseCtx, { rng, helpers }).value ?? 0);
  } else if (ch.main) {
    total = ch.main.sum;
  }
  baseCtx.total = total;

  // Multi-axis evaluation (Genesys)
  const axes: Record<string, number> = {};
  if (cDef.axes) {
    for (const [ak, expr] of Object.entries(cDef.axes)) {
      axes[ak] = Number(evalExpr(expr, baseCtx, { rng, helpers }).value ?? 0);
    }
  }

  // Two-tier armor hit bands
  let hitBand: 'miss' | 'armor_only' | 'flesh' | undefined;
  const cues: string[] = [];
  if (cDef.attackHitBands) {
    const baseDef = Number(evalExpr(cDef.attackHitBands.baseDefenseExpr, baseCtx, { rng, helpers }).value ?? 0);
    const totalDef = Number(evalExpr(cDef.attackHitBands.totalDefenseExpr, baseCtx, { rng, helpers }).value ?? baseDef);
    if (total < baseDef) hitBand = 'miss';
    else if (total < totalDef) {
      hitBand = 'armor_only';
      const ar = executeHookActions(compiled, store, cDef.attackHitBands.onArmorOnlyHit, baseCtx, { rng, applyResourceDelta });
      cues.push(...ar.cues);
    } else {
      hitBand = 'flesh';
    }
  }

  // Outcomes
  let outcomeId = 'ok';
  let outcomeLabel = 'OK';
  const outputs: Record<string, any> = {};
  const itemMutations: Array<{ prop: string; value: any }> = [];
  if (Array.isArray(cDef.outcomes) && cDef.outcomes.length > 0) {
    for (const o of cDef.outcomes) {
      if (evalExpr(compiled.astCache.get(o.when) ?? o.when, baseCtx, { rng, helpers }).value) {
        outcomeId = o.id;
        outcomeLabel = o.label;
        if (o.outputs) {
          for (const [ok, oExpr] of Object.entries(o.outputs)) {
            outputs[ok] = evalExpr(oExpr, baseCtx, { rng, helpers }).value;
          }
        }
        if (o.itemMutations) {
          for (const im of o.itemMutations) {
            itemMutations.push({ prop: im.prop, value: evalExpr(im.expr, baseCtx, { rng, helpers }).value });
          }
        }
        if (o.actions) {
          const ar = executeHookActions(compiled, store, o.actions, baseCtx, { rng, applyResourceDelta });
          cues.push(...ar.cues);
        }
        break;
      }
    }
  }

  // Secondary outcomes
  const secondaryOutcomeIds: string[] = [];
  for (const so of cDef.secondaryOutcomes || []) {
    if (evalExpr(compiled.astCache.get(so.when) ?? so.when, { ...baseCtx, outcome: outcomeId }, { rng, helpers }).value) {
      secondaryOutcomeIds.push(so.id);
      const sr = executeHookActions(compiled, store, so.actions, baseCtx, { rng, applyResourceDelta });
      cues.push(...sr.cues);
    }
  }

  return {
    checkId,
    mode: cDef.mode,
    total,
    outcomeId,
    outcomeLabel,
    secondaryOutcomeIds,
    channels: ch,
    axes,
    stepsRun: [],
    hitBand,
    outputs,
    itemMutations,
    cues,
  };
}

export function rollInitiativeOrder(
  compiled: CompiledRuleset,
  store: StoreState,
  actorIds: string[],
  deps: { rng?: Rng } = {}
): Array<{ actorId: string; pass: number; init: number }> {
  const rng = deps.rng ?? createRng();
  const src = compiled.manifest.resolution?.initiativeSource;
  const entries: Array<{ actorId: string; pass: number; init: number }> = [];

  for (const actorId of actorIds) {
    const actor = store.actors[actorId];
    if (!actor) continue;
    const computed = getActorComputed(compiled, store, actorId);
    const ctx = { actor, self: actor, attr: computed.attr, mod: computed.mod, derived: computed.derived, res: actor.res };
    const passes = Math.max(1, Math.floor(Number(src?.passesPerRoundExpr ? evalExpr(src.passesPerRoundExpr, ctx, { rng }).value : 1)));
    const spacing = Number(src?.passSpacingExpr ? evalExpr(src.passSpacingExpr, ctx, { rng }).value : 0);

    let prevInit: number | null = null;
    for (let p = 1; p <= passes; p++) {
      const hRes = dispatchHooks(compiled, store, 'onPassStart', { ...ctx, pass: p }, { rng, applyResourceDelta });
      if (hRes.interrupted) break;
      const rolled =
        src?.mode === 'roll' && src.checkId
          ? runCheck(compiled, store, src.checkId, { actorId }, { rng }).total
          : 10;
      const init = prevInit === null ? rolled : Math.min(rolled, prevInit - spacing);
      prevInit = init;
      entries.push({ actorId, pass: p, init });
    }
  }

  entries.sort((a, b) => b.init - a.init);
  return entries;
}
