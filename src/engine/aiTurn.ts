import { createRng } from '../core/rng.ts';
import type { ActorRuntimeState, AiTurnActionDef, CompiledRuleset, Rng, StoreState } from '../core/types.ts';
import { evalExpr, rollDiceChannel } from '../expr/evaluator.ts';
import { getEffectiveAttributes } from '../manifest/rolesClasses.ts';
import { renderPromptTemplate } from '../narrative/prompts.ts';
import { getActorComputed } from '../state/cache.ts';
import { computeSlotGroupPenalties } from './bodyGear.ts';
import { runCheck } from './resolution.ts';
import { rollTable } from './tablesDecks.ts';
import { executeSpendAction } from './transactions.ts';

function aiTurnBuildEvalCtx(compiled: CompiledRuleset, store: StoreState, actor: ActorRuntimeState): Record<string, any> {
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
    cond: condMap,
    world: store.world,
    stage: store.stage,
    uniformPenalty: computeSlotGroupPenalties(compiled, store, actor.id).dieMod,
  };
}

function aiTurnPickAttrKey(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  allowedAttrs: string[] | undefined,
  mode: AiTurnActionDef['attrMode'],
  fixedAttr: string | undefined,
  computedAttr: Record<string, number>,
  rng: Rng
): string {
  const effAttrs = getEffectiveAttributes(compiled, actor).map((a) => a.key);
  const pool = Array.isArray(allowedAttrs) && allowedAttrs.length > 0
    ? allowedAttrs.filter((k) => effAttrs.includes(k))
    : effAttrs;
  if (fixedAttr && effAttrs.includes(fixedAttr)) return fixedAttr;
  if (pool.length === 0) return effAttrs[0] || '';
  if (mode === 'lowest') {
    return [...pool].sort((a, b) => (computedAttr[a] ?? 0) - (computedAttr[b] ?? 0))[0];
  }
  if (mode === 'random') {
    return pool[Math.floor(rng.nextFloat() * pool.length) % pool.length];
  }
  return [...pool].sort((a, b) => (computedAttr[b] ?? 0) - (computedAttr[a] ?? 0))[0];
}

function aiTurnPickDefender(
  store: StoreState,
  actor: ActorRuntimeState,
  def: AiTurnActionDef,
  rng: Rng
): ActorRuntimeState | undefined {
  let pool = Object.values(store.actors).filter((a) => a.id !== actor.id && a.inScene);
  if (Array.isArray(def.targetRoles) && def.targetRoles.length > 0) {
    pool = pool.filter((a) => def.targetRoles!.includes(a.role));
  }
  if (pool.length === 0) return undefined;
  if (def.preferOppositeControl) {
    const opp = pool.filter((a) => Boolean(a.playerControlled) !== Boolean(actor.playerControlled));
    if (opp.length > 0) pool = opp;
  }
  return pool[Math.floor(rng.nextFloat() * pool.length) % pool.length];
}

function aiTurnRollOpposedTotal(
  compiled: CompiledRuleset,
  store: StoreState,
  defender: ActorRuntimeState,
  checkDef: any,
  rng: Rng
): number {
  const defComputed = getActorComputed(compiled, store, defender.id);
  const attrKey = aiTurnPickAttrKey(compiled, defender, checkDef.allowedAttrs, 'highest', undefined, defComputed.attr, rng);
  const effAttr = attrKey ? (defComputed.attr[attrKey] ?? 0) : 0;
  const defPen = computeSlotGroupPenalties(compiled, store, defender.id);
  const mainCh = checkDef.channels?.main;
  const chCtx = { actor: defender, attr: defComputed.attr, mod: defComputed.mod, derived: defComputed.derived };
  const rolls = mainCh ? rollDiceChannel(mainCh.diceExpr || '1d6', chCtx, rng).rolls : [rng.rollDie(6)];
  const sum = rolls.reduce((a: number, b: number) => a + b, 0);
  const baseCtx = {
    actor: defender,
    self: defender,
    attr: defComputed.attr,
    mod: defComputed.mod,
    derived: defComputed.derived,
    effectiveAttr: effAttr,
    attrVal: effAttr,
    ch: { main: { rolls, sum } },
    dieMod: defPen.dieMod,
    resultMod: defPen.resultMod,
    totalMod: defPen.resultMod,
    modVal: attrKey ? (defComputed.mod[attrKey] ?? 0) : 0,
    profBonus: defComputed.derived?.pb ?? 0,
  };
  if (checkDef.totalExpr) {
    return Math.round(Number(evalExpr(checkDef.totalExpr, baseCtx, { rng }).value ?? 0));
  }
  return sum + (attrKey ? (defComputed.mod[attrKey] ?? 0) : 0) + defPen.resultMod;
}

export async function runAiTurnAction(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { actorId?: string; actionId?: string; force?: boolean; readShard?: any; rng?: Rng } = {}
): Promise<{ ok: boolean; actionId?: string; label?: string; message: string; cue?: string }> {
  const rng = opts.rng ?? createRng();
  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  if (actor.playerControlled && !opts.force) {
    return { ok: false, message: `${actor.name} is Player-Controlled; AI turn action skipped.` };
  }

  const defs = compiled.manifest.aiTurnActions || [];
  if (defs.length === 0) {
    return { ok: false, message: 'No aiTurnActions defined in this ruleset.' };
  }

  const evalCtx = aiTurnBuildEvalCtx(compiled, store, actor);
  const eligible: Array<{ def: AiTurnActionDef; weight: number }> = [];
  for (const def of defs) {
    if (Array.isArray(def.roles) && def.roles.length > 0 && !def.roles.includes(actor.role)) continue;
    if (def.when && !evalExpr(def.when, evalCtx, { rng }).value) continue;
    if (def.kind === 'check') {
      if (!def.checkId || !compiled.manifest.resolution?.checks?.[def.checkId]) continue;
      if (Array.isArray(def.targetRoles) && def.targetRoles.length > 0) {
        const hasTarget = Object.values(store.actors).some(
          (a) => a.id !== actor.id && a.inScene && def.targetRoles!.includes(a.role)
        );
        if (!hasTarget) continue;
      }
    } else if (def.kind === 'spend') {
      const spDef = (compiled.manifest.spendActions || []).find((s) => s.id === def.spendId);
      if (!spDef) continue;
      if (spDef.requiresExpr && !evalExpr(spDef.requiresExpr, evalCtx, { rng }).value) continue;
      const rDef = compiled.manifest.resources.find((r) => r.key === spDef.resource);
      if (rDef && rDef.min !== null) {
        const minCost = Number(evalExpr(spDef.costExpr || '0', evalCtx, { rng: { nextFloat: () => 0.99, rollDie: (s) => s } }).value ?? 0);
        if ((actor.res[spDef.resource] ?? 0) - minCost < rDef.min) continue;
      }
    } else if (def.kind === 'table') {
      if (!def.tableId || !compiled.manifest.tables?.[def.tableId]) continue;
    } else {
      continue;
    }
    const wRaw = def.weightExpr ? Number(evalExpr(def.weightExpr, evalCtx, { rng }).value ?? 1) : 1;
    const weight = Number.isFinite(wRaw) && wRaw > 0 ? wRaw : 0;
    if (weight > 0 || (opts.actionId && (def.id === opts.actionId || def.checkId === opts.actionId || def.spendId === opts.actionId))) {
      eligible.push({ def, weight: Math.max(weight, 0.01) });
    }
  }

  let chosen: AiTurnActionDef | undefined;
  if (opts.actionId) {
    const q = opts.actionId.trim().toLowerCase();
    chosen = eligible.find(
      (e) => e.def.id.toLowerCase() === q || (e.def.checkId || '').toLowerCase() === q || (e.def.spendId || '').toLowerCase() === q
    )?.def;
    if (!chosen) {
      return { ok: false, message: `AI action '${opts.actionId}' is not eligible for ${actor.name}.` };
    }
  } else {
    if (eligible.length === 0) {
      return { ok: false, message: `No eligible AI turn actions for ${actor.name}.` };
    }
    const totalW = eligible.reduce((sum, e) => sum + e.weight, 0);
    let pick = rng.nextFloat() * totalW;
    chosen = eligible[eligible.length - 1].def;
    for (const e of eligible) {
      pick -= e.weight;
      if (pick <= 0) {
        chosen = e.def;
        break;
      }
    }
  }

  if (chosen.kind === 'check' && chosen.checkId) {
    const checkDef = compiled.manifest.resolution.checks[chosen.checkId];
    const computed = getActorComputed(compiled, store, actor.id);
    const attrKey = aiTurnPickAttrKey(compiled, actor, checkDef.allowedAttrs, chosen.attrMode, chosen.attr, computed.attr, rng);
    const defender = checkDef.mode === 'opposed' ? aiTurnPickDefender(store, actor, chosen, rng) : undefined;
    const dc = defender
      ? aiTurnRollOpposedTotal(compiled, store, defender, checkDef, rng)
      : Math.round(Number(chosen.dcExpr ? evalExpr(chosen.dcExpr, evalCtx, { rng }).value : 6));
    const res = runCheck(
      compiled,
      store,
      chosen.checkId,
      { actorId: actor.id, defenderId: defender?.id, attr: attrKey, dc },
      { rng }
    );
    const cue = chosen.cueTemplate
      ? renderPromptTemplate(chosen.cueTemplate, {
          actor: { name: actor.name, role: actor.role },
          defender: defender ? { name: defender.name, role: defender.role } : { name: '' },
          action: { id: chosen.id, label: chosen.label },
          check: { id: chosen.checkId, attr: attrKey, total: res.total, dc, outcome: res.outcomeLabel },
        }).trim()
      : `AI Action (${actor.name}): ${chosen.label} (${attrKey}${defender ? ` vs ${defender.name}` : ''}) — ${res.outcomeLabel} (${res.total} vs ${dc})`;
    store.ui.primedCue = cue;
    store.stateRev++;
    return { ok: true, actionId: chosen.id, label: chosen.label, message: cue, cue };
  }

  if (chosen.kind === 'spend' && chosen.spendId) {
    const prevActive = store.activeActorId;
    store.activeActorId = actor.id;
    let sp: Awaited<ReturnType<typeof executeSpendAction>>;
    try {
      sp = await executeSpendAction(compiled, store, chosen.spendId, { readShard: opts.readShard, rng });
    } finally {
      store.activeActorId = prevActive;
    }
    const cue = store.ui.primedCue && store.ui.primedCue.includes('[')
      ? store.ui.primedCue
      : `AI Action (${actor.name}): ${sp.message}`;
    store.ui.primedCue = cue;
    store.stateRev++;
    return {
      ok: sp.ok,
      actionId: chosen.id,
      label: chosen.label,
      message: `AI Action (${actor.name}): ${sp.message}`,
      cue,
    };
  }

  if (chosen.kind === 'table' && chosen.tableId) {
    const rolled = await rollTable(compiled, store, chosen.tableId, { actorId: actor.id }, { readShard: opts.readShard, rng });
    const cue = `AI Action (${actor.name}): ${chosen.label} — [${rolled.roll}] ${rolled.label}`;
    store.ui.primedCue = cue;
    store.stateRev++;
    return { ok: true, actionId: chosen.id, label: chosen.label, message: cue, cue };
  }

  return { ok: false, message: `Unsupported AI action kind: ${chosen.kind}` };
}
