import { createRng } from '../core/rng.ts';
import type {
  ActorRuntimeState,
  AiTurnActionDef,
  CompiledRuleset,
  HookAction,
  PendingTurnPlan,
  Rng,
  StoreState,
} from '../core/types.ts';
import { evalExpr, rollDiceChannel } from '../expr/evaluator.ts';
import { getActiveActorPowerDefs, getItemDef, getPowerDef } from '../manifest/itemEffects.ts';
import { getEffectiveAttributes } from '../manifest/rolesClasses.ts';
import { renderPromptTemplate, resolveAiPrompt } from '../narrative/prompts.ts';
import { getActorComputed } from '../state/cache.ts';
import { computeSlotGroupPenalties } from './bodyGear.ts';
import { executeHookActions, resolveRollTableId } from './hooks.ts';
import { useItemAction, usePowerAction } from './itemsFacilities.ts';
import { runCheck } from './resolution.ts';
import { rollTable } from './tablesDecks.ts';
import { getAiEligibleTargets, resolveActionTargeting } from './targeting.ts';
import { applyResourceDelta, executeSpendAction } from './transactions.ts';

function aiTurnExtractBalancedJson(raw: string): string | null {
  const s = String(raw || '').trim();
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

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
    slotPenaltyDie: computeSlotGroupPenalties(compiled, store, actor.id).dieMod,
    slotPenaltyResult: computeSlotGroupPenalties(compiled, store, actor.id).resultMod,
  };
}

function resolveAiActionTargeting(compiled: CompiledRuleset, def: AiTurnActionDef) {
  if (def.targeting) return def.targeting;
  if (def.kind === 'power' && def.powerKey) {
    const pDef = getPowerDef(compiled, def.powerKey);
    const aa = def.powerActionId
      ? pDef?.activeActions?.find((a) => a.id === def.powerActionId)
      : pDef?.activeActions?.[0];
    return resolveActionTargeting(compiled, pDef, aa);
  }
  if (def.kind === 'item' && def.itemKey) {
    const iDef = getItemDef(compiled, def.itemKey);
    const aa = def.itemActionId
      ? iDef?.activeActions?.find((a) => a.id === def.itemActionId)
      : iDef?.activeActions?.[0];
    return resolveActionTargeting(compiled, iDef, aa);
  }
  if (def.kind === 'check' && def.checkId) {
    return compiled.manifest.resolution?.checks?.[def.checkId]?.targeting;
  }
  return undefined;
}

function aiTurnActionIsTargeted(compiled: CompiledRuleset, def: AiTurnActionDef, checkDef?: any): boolean {
  const t = resolveAiActionTargeting(compiled, def);
  if (t && (t.mode === 'single' || t.mode === 'any')) return true;
  return (
    checkDef?.mode === 'opposed' ||
    checkDef?.mode === 'attack_vs_derived' ||
    (Array.isArray(def.targetRoles) && def.targetRoles.length > 0) ||
    Boolean(def.targetFaction && def.targetFaction !== 'any')
  );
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

function isNeutralFaction(f?: string): boolean {
  return String(f || '').trim().toLowerCase() === 'neutral';
}

function aiTurnEligibleTargets(
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState,
  def: AiTurnActionDef,
  rng: Rng = createRng()
): ActorRuntimeState[] {
  const targeting = resolveAiActionTargeting(compiled, def);
  let pool: ActorRuntimeState[];
  if (targeting) {
    pool = getAiEligibleTargets(compiled, store, actor, targeting, rng);
  } else {
    pool = Object.values(store.actors).filter((a) => a.id !== actor.id && a.inScene);
    if (Array.isArray(def.targetRoles) && def.targetRoles.length > 0) {
      pool = pool.filter((a) => def.targetRoles!.includes(a.role));
    }
    if (def.targetFaction === 'enemy') {
      if (isNeutralFaction(actor.faction)) return [];
      if (actor.faction) {
        pool = pool.filter((a) => Boolean(a.faction) && !isNeutralFaction(a.faction) && a.faction !== actor.faction);
      }
    } else if (def.targetFaction === 'ally' && actor.faction) {
      pool = pool.filter((a) => a.faction === actor.faction);
    }
  }
  if (def.targetWhen) {
    pool = pool.filter((a) => Boolean(evalExpr(def.targetWhen!, aiTurnBuildEvalCtx(compiled, store, a), { rng }).value));
  }
  return pool;
}

function aiTurnActorHasUsablePower(
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState,
  powerKey: string,
  powerActionId?: string,
  rng: Rng = createRng()
): { usable: boolean; label: string } {
  const def = getPowerDef(compiled, powerKey);
  if (!def || !Array.isArray(def.activeActions) || def.activeActions.length === 0) {
    return { usable: false, label: powerKey };
  }
  const active = getActiveActorPowerDefs(compiled, store, actor);
  if (!active.some((p) => p.key === def.key)) {
    return { usable: false, label: def.name };
  }
  const aa = powerActionId ? def.activeActions.find((a) => a.id === powerActionId) : def.activeActions[0];
  if (!aa) return { usable: false, label: def.name };
  const chargeKey = `${def.key}:${aa.id}`;
  const maxCharges = aa.charges ?? (aa as any).usesPerSession;
  if (typeof maxCharges === 'number' && (actor.itemCharges?.[chargeKey] ?? 0) >= maxCharges) {
    return { usable: false, label: def.name };
  }
  if (aa.cooldownMinutes && (actor.itemCooldowns?.[chargeKey] ?? 0) > store.world.timeMinutes) {
    return { usable: false, label: def.name };
  }
  const evalCtx = aiTurnBuildEvalCtx(compiled, store, actor);
  if (aa.requiresExpr && !evalExpr(aa.requiresExpr, evalCtx, { rng }).value) {
    return { usable: false, label: def.name };
  }
  if (aa.costResource && aa.costExpr) {
    const rDef = compiled.manifest.resources.find((r) => r.key === aa.costResource);
    const cost = Math.max(0, Math.floor(Number(evalExpr(aa.costExpr, evalCtx, { rng }).value ?? 0)));
    if (rDef && rDef.min !== null && (actor.res[aa.costResource] ?? 0) - cost < rDef.min) {
      return { usable: false, label: def.name };
    }
  }
  return { usable: true, label: def.name };
}

function aiTurnActorHasUsableItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState,
  itemKey: string,
  itemActionId?: string
): { usable: boolean; label: string } {
  const def = getItemDef(compiled, itemKey);
  if (!def || !Array.isArray(def.activeActions) || def.activeActions.length === 0) {
    return { usable: false, label: itemKey };
  }
  const hasInv = (actor.inventory || []).some(
    (i) => i.key === def.key || String(i.name || '').toLowerCase() === def.name.toLowerCase()
  );
  if (!hasInv) return { usable: false, label: def.name };
  const aa = itemActionId ? def.activeActions.find((a) => a.id === itemActionId) : def.activeActions[0];
  if (!aa) return { usable: false, label: def.name };
  const chargeKey = `${def.key}:${aa.id}`;
  if (typeof aa.charges === 'number' && (actor.itemCharges?.[chargeKey] ?? 0) >= aa.charges) {
    return { usable: false, label: def.name };
  }
  if (aa.cooldownMinutes && (actor.itemCooldowns?.[chargeKey] ?? 0) > store.world.timeMinutes) {
    return { usable: false, label: def.name };
  }
  return { usable: true, label: def.name };
}

function aiTurnPickDefender(
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState,
  def: AiTurnActionDef,
  rng: Rng,
  explicitTargetId?: string
): ActorRuntimeState | undefined {
  let pool = aiTurnEligibleTargets(compiled, store, actor, def, rng);
  if (pool.length === 0) return undefined;
  if (explicitTargetId) {
    const exact = pool.find((a) => a.id === explicitTargetId);
    if (exact) return exact;
  }
  const edgePrefs = Array.isArray(def.preferTargetEdgeTypes) ? def.preferTargetEdgeTypes : [];
  if (edgePrefs.length > 0) {
    const edgeSet = new Set(edgePrefs);
    const preferredIds = new Set(
      (store.relationships || [])
        .filter((e) => edgeSet.has(e.edgeType) && e.value > 0 && (e.from === actor.id || e.to === actor.id))
        .map((e) => (e.from === actor.id ? e.to : e.from))
    );
    const preferred = pool.filter((a) => preferredIds.has(a.id));
    if (preferred.length > 0) pool = preferred;
  }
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
): { total: number; defenderAttr: number } {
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
    profBonus: defComputed.derived?.[compiled.manifest.resolution?.opposedProfBonusDerivedKey || 'pb'] ?? 0,
  };
  const total = checkDef.totalExpr
    ? Math.round(Number(evalExpr(checkDef.totalExpr, baseCtx, { rng }).value ?? 0))
    : sum + (attrKey ? (defComputed.mod[attrKey] ?? 0) : 0) + defPen.resultMod;
  return { total, defenderAttr: effAttr };
}

export function getEligibleAiTurnActions(
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState,
  rng: Rng = createRng(),
  forcedActionId?: string
): Array<{ def: AiTurnActionDef; weight: number }> {
  const defs = compiled.manifest.aiTurnActions || [];
  const evalCtx = aiTurnBuildEvalCtx(compiled, store, actor);
  const eligible: Array<{ def: AiTurnActionDef; weight: number }> = [];

  for (const def of defs) {
    if (Array.isArray(def.roles) && def.roles.length > 0 && !def.roles.includes(actor.role)) continue;
    if (def.when && !evalExpr(def.when, evalCtx, { rng }).value) continue;
    if (def.kind === 'check') {
      const checkDef = def.checkId ? compiled.manifest.resolution?.checks?.[def.checkId] : undefined;
      if (!checkDef) continue;
      if (aiTurnActionIsTargeted(compiled, def, checkDef) && (resolveAiActionTargeting(compiled, def) || def.targetRoles?.length || def.targetFaction || def.targetWhen)) {
        if (aiTurnEligibleTargets(compiled, store, actor, def, rng).length === 0) continue;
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
    } else if (def.kind === 'item') {
      if (!def.itemKey) continue;
      if (!aiTurnActorHasUsableItem(compiled, store, actor, def.itemKey, def.itemActionId).usable) continue;
      if (aiTurnActionIsTargeted(compiled, def) && aiTurnEligibleTargets(compiled, store, actor, def, rng).length === 0) continue;
    } else if (def.kind === 'power') {
      if (!def.powerKey) continue;
      if (!aiTurnActorHasUsablePower(compiled, store, actor, def.powerKey, def.powerActionId, rng).usable) continue;
      if (aiTurnActionIsTargeted(compiled, def) && aiTurnEligibleTargets(compiled, store, actor, def, rng).length === 0) continue;
    } else if (def.kind === 'narrative') {
      if ((resolveAiActionTargeting(compiled, def) || def.targetRoles?.length || def.targetFaction || def.targetWhen)) {
        if (aiTurnEligibleTargets(compiled, store, actor, def, rng).length === 0) continue;
      }
    } else {
      continue;
    }
    const wRaw = def.weightExpr ? Number(evalExpr(def.weightExpr, evalCtx, { rng }).value ?? 1) : 1;
    const weight = Number.isFinite(wRaw) && wRaw > 0 ? wRaw : 0;
    const isForcedMatch = Boolean(
      forcedActionId &&
      (def.id === forcedActionId || def.checkId === forcedActionId || def.spendId === forcedActionId)
    );
    if (weight > 0 || isForcedMatch) {
      eligible.push({ def, weight: Math.max(weight, 0.01) });
    }
  }
  return eligible;
}

export function buildAiPlannerPrompt(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  recentStory: string
): {
  systemPrompt: string;
  userPrompt: string;
  eligible: Array<{ def: AiTurnActionDef; weight: number }>;
} {
  const actor = store.actors[actorId];
  if (!actor) return { systemPrompt: '', userPrompt: '', eligible: [] };

  const eligible = getEligibleAiTurnActions(compiled, store, actor);
  const effAttrs = getEffectiveAttributes(compiled, actor).map((a) => a.key);
  const actionLines = eligible.map(({ def }) => {
    const checkDef = def.checkId ? compiled.manifest.resolution?.checks?.[def.checkId] : undefined;
    const attrs = checkDef?.allowedAttrs?.length ? checkDef.allowedAttrs.filter((k) => effAttrs.includes(k)) : effAttrs;
    const targets = aiTurnActionIsTargeted(compiled, def, checkDef)
      ? aiTurnEligibleTargets(compiled, store, actor, def).map((a) => a.name)
      : [];
    const parts = [`- ${def.id} (${def.label})`];
    if (def.description) parts.push(def.description);
    if (def.kind === 'check' && attrs.length) parts.push(`attrs: ${attrs.join('/')}`);
    if (targets.length) parts.push(`targets: ${targets.join(', ')}`);
    return parts.join(' — ');
  });

  const plannerCfg = compiled.manifest.aiTurnPlanner;
  const resSummary = Object.entries(actor.res || {})
    .map(([k, v]) => {
      const mx = actor.resMax?.[k];
      return mx ? `${k} ${v}/${mx}` : `${k} ${v}`;
    })
    .join(', ');
  const condList = (actor.conditions || []).map((c) => c.key).join(', ');
  const rules = (plannerCfg?.promptRules || []).map((r) => `- ${r}`).join('\n');

  let systemPrompt = [
    `You are the tactical turn planner for AI-controlled character '${actor.name}' (${actor.role}) in '${compiled.manifest.name}'.`,
    actor.archetypes?.length ? `Archetypes: ${actor.archetypes.join(', ')}.` : '',
    actor.traits?.length ? `Traits: ${actor.traits.join(', ')}.` : '',
    actor.flags?.aiBehaviorHint ? `Behavior hint: ${actor.flags.aiBehaviorHint}` : '',
    resSummary ? `Resources: ${resSummary}.` : '',
    condList ? `Conditions: ${condList}.` : '',
    actionLines.length ? `Eligible actions:\n${actionLines.join('\n')}` : '',
    rules ? `Rules:\n${rules}` : '',
    'Respond with ONLY valid JSON: { "actionId": "<id>", "target": "<ExactActorName or null>", "attr": "<AttrKey or null>", "intent": "<short 1-sentence concrete action>" }.',
  ]
    .filter(Boolean)
    .join('\n');

  const customPlanner = resolveAiPrompt(compiled, store, 'turn_planner', {
    actorId,
    vars: { recentStory },
  });
  if (customPlanner.found) {
    systemPrompt =
      customPlanner.mode === 'replace'
        ? customPlanner.systemPrompt
        : `${systemPrompt}\n\n${customPlanner.systemPrompt}`;
  }

  const castList = Object.values(store.actors)
    .filter((a) => a.inScene)
    .map((a) => `${a.name} (${a.role}${a.playerControlled ? ', player' : ', AI'})`)
    .join(', ');
  const userPrompt = [
    `Active character: ${actor.name}`,
    castList ? `Cast in scene: ${castList}` : '',
    recentStory ? `Recent story:\n${recentStory.slice(-1200)}` : 'Recent story: (scene just started)',
    `Choose the single most in-character action for ${actor.name}'s turn.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { systemPrompt, userPrompt, eligible };
}

export function parseAiPlannerJson(
  rawText: string,
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState,
  eligible: Array<{ def: AiTurnActionDef; weight: number }>
): { valid: boolean; actionId?: string; targetId?: string; attr?: string; intent?: string } {
  const jsonText = aiTurnExtractBalancedJson(rawText) ?? rawText;
  let parsed: any;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { valid: false };
  }
  if (!parsed || typeof parsed !== 'object') return { valid: false };

  const rawAction = String(parsed.actionId || parsed.action || '').trim().toLowerCase();
  const hit = eligible.find(
    (e) =>
      e.def.id.toLowerCase() === rawAction ||
      (e.def.checkId || '').toLowerCase() === rawAction ||
      (e.def.spendId || '').toLowerCase() === rawAction
  )?.def;
  if (!hit) return { valid: false };

  let targetId: string | undefined;
  if (typeof parsed.target === 'string' && parsed.target.trim()) {
    const q = parsed.target.trim().toLowerCase();
    const candidates = aiTurnEligibleTargets(compiled, store, actor, hit);
    const tHit = candidates.find((a) => a.id.toLowerCase() === q || a.name.toLowerCase() === q);
    if (tHit) targetId = tHit.id;
  }

  let attr: string | undefined;
  if (typeof parsed.attr === 'string' && parsed.attr.trim() && hit.checkId) {
    const q = parsed.attr.trim().toLowerCase();
    const checkDef = compiled.manifest.resolution?.checks?.[hit.checkId];
    const effAttrs = getEffectiveAttributes(compiled, actor).map((a) => a.key);
    const allowed = checkDef?.allowedAttrs?.length
      ? checkDef.allowedAttrs.filter((k) => effAttrs.includes(k))
      : effAttrs;
    const aHit = allowed.find((k) => k.toLowerCase() === q);
    if (aHit) attr = aHit;
  }

  const intent = typeof parsed.intent === 'string'
    ? parsed.intent.replace(/[\r\n]+/g, ' ').trim().slice(0, 160)
    : undefined;

  return {
    valid: true,
    actionId: hit.id,
    ...(targetId ? { targetId } : {}),
    ...(attr ? { attr } : {}),
    ...(intent ? { intent } : {}),
  };
}

export function getMatchingAiTurnLock(
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState,
  rng: Rng = createRng()
): { locked: boolean; forceActionId?: string; id?: string } {
  const plannerCfg = compiled.manifest.aiTurnPlanner;
  const evalCtx = aiTurnBuildEvalCtx(compiled, store, actor);
  for (const lk of plannerCfg?.actionLocks || []) {
    if (evalExpr(lk.when, evalCtx, { rng }).value) {
      return {
        locked: true,
        id: lk.id,
        ...(lk.forceActionId ? { forceActionId: lk.forceActionId } : {}),
      };
    }
  }
  return { locked: false };
}

export async function stageAiTurnPlan(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: {
    actorId?: string;
    actionId?: string;
    targetId?: string;
    attr?: string;
    intent?: string;
    plannedBy?: 'ai' | 'fallback';
    force?: boolean;
    readShard?: any;
    rng?: Rng;
  } = {}
): Promise<{ ok: boolean; plan?: PendingTurnPlan; message: string }> {
  const rng = opts.rng ?? createRng();
  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  if (actor.playerControlled && !opts.force) {
    return { ok: false, message: `${actor.name} is Player-Controlled; AI turn plan skipped.` };
  }

  const plannedBy = opts.plannedBy || 'fallback';
  const round = store.turns?.round || 0;
  const plannerCfg = compiled.manifest.aiTurnPlanner;
  const evalCtx = aiTurnBuildEvalCtx(compiled, store, actor);
  let forcedActionId = opts.actionId;

  // Generic manifest-driven actionLocks (e.g., downed -> death save, stunned/0 HP NPC -> skip/incapacitated)
  for (const lk of plannerCfg?.actionLocks || []) {
    if (!evalExpr(lk.when, evalCtx, { rng }).value) continue;
    if (lk.forceActionId) {
      forcedActionId = lk.forceActionId;
      break;
    }
    const cue = renderPromptTemplate(lk.cueTemplate, {
      actor: { name: actor.name, role: actor.role, flags: actor.flags || {} },
    }).trim();
    const plan: PendingTurnPlan = {
      actorId: actor.id,
      actorName: actor.name,
      round,
      actionId: `locked_${lk.id}`,
      label: lk.id,
      kind: 'narrative',
      stagedActions: [],
      cue,
      plannedBy,
    };
    store.ui.pendingTurnPlan = plan;
    store.ui.primedCue = cue;
    store.stateRev++;
    return { ok: true, plan, message: cue };
  }

  const eligible = getEligibleAiTurnActions(compiled, store, actor, rng, forcedActionId);
  if (eligible.length === 0) {
    return { ok: false, message: `No eligible AI turn actions for ${actor.name}.` };
  }

  let chosen: AiTurnActionDef | undefined;
  if (forcedActionId) {
    const q = forcedActionId.trim().toLowerCase();
    chosen = eligible.find(
      (e) =>
        e.def.id.toLowerCase() === q ||
        (e.def.checkId || '').toLowerCase() === q ||
        (e.def.spendId || '').toLowerCase() === q
    )?.def;
    if (!chosen) {
      return { ok: false, message: `AI action '${forcedActionId}' is not eligible for ${actor.name}.` };
    }
  } else {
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

  const cleanIntent = opts.intent?.trim() || '';

  if (chosen.kind === 'check' && chosen.checkId) {
    const checkDef = compiled.manifest.resolution.checks[chosen.checkId];
    const computed = getActorComputed(compiled, store, actor.id);
    const attrKey = aiTurnPickAttrKey(
      compiled,
      actor,
      checkDef.allowedAttrs,
      chosen.attrMode,
      opts.attr || chosen.attr,
      computed.attr,
      rng
    );
    const defender = aiTurnActionIsTargeted(compiled, chosen, checkDef)
      ? aiTurnPickDefender(compiled, store, actor, chosen, rng, opts.targetId)
      : undefined;
    const defComputed = defender ? getActorComputed(compiled, store, defender.id) : undefined;
    const opposed = checkDef.mode === 'opposed' && defender
      ? aiTurnRollOpposedTotal(compiled, store, defender, checkDef, rng)
      : null;
    const dcCtx = {
      ...evalCtx,
      defender: defender
        ? { ...defender, attr: defComputed?.attr || {}, mod: defComputed?.mod || {}, derived: defComputed?.derived || {}, res: defender.res }
        : undefined,
    };
    const defaultDc = checkDef.defaultDc ?? compiled.manifest.resolution?.defaultDc ?? 10;
    const dc = opposed
      ? opposed.total
      : Math.round(Number(chosen.dcExpr ? evalExpr(chosen.dcExpr, dcCtx, { rng }).value : defaultDc));
    const defenderAttr = opposed ? opposed.defenderAttr : (defComputed && attrKey ? (defComputed.attr[attrKey] ?? 0) : 0);
    const modVal = attrKey ? (computed.mod[attrKey] ?? 0) : 0;

    const res = runCheck(
      compiled,
      store,
      chosen.checkId,
      {
        actorId: actor.id,
        defenderId: defender?.id,
        attr: attrKey,
        dc,
        defenderAttr,
        deferActions: true,
      },
      { rng }
    );
    const outcomeActs = [
      ...(res.deferredActions || []),
      ...(chosen.onOutcomeActions?.[res.outcomeId] || []),
      ...(chosen.onOutcomeActions?.['*'] || []),
    ];
    const core = chosen.cueTemplate
      ? renderPromptTemplate(chosen.cueTemplate, {
          actor: { name: actor.name, role: actor.role },
          defender: defender ? { name: defender.name, role: defender.role } : { name: '' },
          action: { id: chosen.id, label: chosen.label },
          check: { id: chosen.checkId, attr: attrKey, total: res.total, dc, outcome: res.outcomeLabel },
        }).trim()
      : `${chosen.label}${defender ? ` against ${defender.name}` : ''} — ${res.outcomeLabel}`;
    const cue = cleanIntent
      ? `AI Turn (${actor.name}): ${cleanIntent} (${res.outcomeLabel}). Narrate this exact attempt and outcome in one tight paragraph, leaving the target's response open.`
      : `AI Turn (${actor.name}): ${core}. Narrate this exact attempt and outcome in one tight paragraph, leaving the target's response open.`;

    const plan: PendingTurnPlan = {
      actorId: actor.id,
      actorName: actor.name,
      round,
      actionId: chosen.id,
      label: chosen.label,
      kind: 'check',
      ...(defender ? { targetId: defender.id, targetName: defender.name } : {}),
      attr: attrKey,
      ...(cleanIntent ? { intent: cleanIntent } : {}),
      outcomeId: res.outcomeId,
      outcomeLabel: res.outcomeLabel,
      total: res.total,
      dc,
      effectiveAttr: attrKey ? (computed.attr[attrKey] ?? 0) : 0,
      defenderAttr,
      modVal,
      stagedActions: outcomeActs,
      cue,
      plannedBy,
    };
    store.ui.pendingTurnPlan = plan;
    store.ui.primedCue = cue;
    store.stateRev++;
    return { ok: true, plan, message: cue };
  }

  if (chosen.kind === 'item' && chosen.itemKey) {
    const itemInfo = aiTurnActorHasUsableItem(compiled, store, actor, chosen.itemKey, chosen.itemActionId);
    const defender = (resolveAiActionTargeting(compiled, chosen) || chosen.targetRoles?.length || chosen.targetFaction || chosen.targetWhen)
      ? aiTurnPickDefender(compiled, store, actor, chosen, rng, opts.targetId)
      : undefined;
    const core = `uses ${itemInfo.label}${defender ? ` on ${defender.name}` : ''}`;
    const cue = cleanIntent
      ? `AI Turn (${actor.name}): ${cleanIntent} [${core}]. Narrate this exact action.`
      : `AI Turn (${actor.name}): ${core}. Narrate this exact action.`;
    const plan: PendingTurnPlan = {
      actorId: actor.id,
      actorName: actor.name,
      round,
      actionId: chosen.id,
      label: chosen.label,
      kind: 'item',
      ...(defender ? { targetId: defender.id, targetName: defender.name } : {}),
      itemKey: chosen.itemKey,
      ...(chosen.itemActionId ? { itemActionId: chosen.itemActionId } : {}),
      ...(cleanIntent ? { intent: cleanIntent } : {}),
      stagedActions: [],
      cue,
      plannedBy,
    };
    store.ui.pendingTurnPlan = plan;
    store.ui.primedCue = cue;
    store.stateRev++;
    return { ok: true, plan, message: cue };
  }

  if (chosen.kind === 'power' && chosen.powerKey) {
    const powerInfo = aiTurnActorHasUsablePower(compiled, store, actor, chosen.powerKey, chosen.powerActionId, rng);
    const defender = aiTurnActionIsTargeted(compiled, chosen)
      ? aiTurnPickDefender(compiled, store, actor, chosen, rng, opts.targetId)
      : undefined;
    const core = `uses ${powerInfo.label}${defender ? ` on ${defender.name}` : ''}`;
    const cue = cleanIntent
      ? `AI Turn (${actor.name}): ${cleanIntent} [${core}]. Narrate this exact action.`
      : `AI Turn (${actor.name}): ${core}. Narrate this exact action.`;
    const plan: PendingTurnPlan = {
      actorId: actor.id,
      actorName: actor.name,
      round,
      actionId: chosen.id,
      label: chosen.label,
      kind: 'power',
      ...(defender ? { targetId: defender.id, targetName: defender.name } : {}),
      powerKey: chosen.powerKey,
      ...(chosen.powerActionId ? { powerActionId: chosen.powerActionId } : {}),
      ...(cleanIntent ? { intent: cleanIntent } : {}),
      stagedActions: [],
      cue,
      plannedBy,
    };
    store.ui.pendingTurnPlan = plan;
    store.ui.primedCue = cue;
    store.stateRev++;
    return { ok: true, plan, message: cue };
  }

  if (chosen.kind === 'narrative') {
    const defender = (resolveAiActionTargeting(compiled, chosen) || chosen.targetRoles?.length || chosen.targetFaction || chosen.targetWhen)
      ? aiTurnPickDefender(compiled, store, actor, chosen, rng, opts.targetId)
      : undefined;
    const cue = cleanIntent
      ? `AI Turn (${actor.name}): ${cleanIntent} [${chosen.label}${defender ? ` → ${defender.name}` : ''}].`
      : `AI Turn (${actor.name}): ${chosen.label}${defender ? ` → ${defender.name}` : ''}${chosen.description ? ` — ${chosen.description}` : ''}.`;
    const plan: PendingTurnPlan = {
      actorId: actor.id,
      actorName: actor.name,
      round,
      actionId: chosen.id,
      label: chosen.label,
      kind: 'narrative',
      ...(defender ? { targetId: defender.id, targetName: defender.name } : {}),
      ...(cleanIntent ? { intent: cleanIntent } : {}),
      stagedActions: chosen.narrativeActions || [],
      cue,
      plannedBy,
    };
    store.ui.pendingTurnPlan = plan;
    store.ui.primedCue = cue;
    store.stateRev++;
    return { ok: true, plan, message: cue };
  }

  if (chosen.kind === 'spend' && chosen.spendId) {
    const spDef = (compiled.manifest.spendActions || []).find((s) => s.id === chosen.spendId);
    if (!spDef) return { ok: false, message: `Spend action '${chosen.spendId}' not found.` };
    const cost = Math.max(0, Math.floor(Number(evalExpr(spDef.costExpr || '0', evalCtx, { rng }).value ?? 0)));
    const stagedActions: HookAction[] = [];
    if (cost > 0) {
      stagedActions.push({
        op: 'delta_resource',
        target: 'self',
        resource: spDef.resource,
        expr: String(-cost),
        sourceTag: 'spend_action',
      });
    }
    let rolledText = '';
    for (const act of spDef.actions || []) {
      if (act.op === 'roll_table') {
        const tableId = resolveRollTableId(store, act);
        if (tableId && compiled.manifest.tables?.[tableId]) {
          const rolled = await rollTable(compiled, store, tableId, { actorId: actor.id }, { rng, readShard: opts.readShard });
          rolledText = `${String(act.prefix ?? act.primePrefix ?? '')}[${rolled.roll}] ${rolled.label}`;
        }
      } else {
        stagedActions.push(act);
      }
    }
    const detail = rolledText || spDef.label;
    const cue = cleanIntent
      ? `AI Turn (${actor.name}): ${cleanIntent} [${detail}]. Narrate this exact event.`
      : `AI Turn (${actor.name}): ${detail}. Narrate this exact event.`;
    const plan: PendingTurnPlan = {
      actorId: actor.id,
      actorName: actor.name,
      round,
      actionId: chosen.id,
      label: chosen.label,
      kind: 'spend',
      ...(cleanIntent ? { intent: cleanIntent } : {}),
      stagedActions,
      cue,
      plannedBy,
    };
    store.ui.pendingTurnPlan = plan;
    store.ui.primedCue = cue;
    store.stateRev++;
    return { ok: true, plan, message: cue };
  }

  if (chosen.kind === 'table' && chosen.tableId) {
    const rolled = await rollTable(compiled, store, chosen.tableId, { actorId: actor.id }, { readShard: opts.readShard, rng });
    const cue = cleanIntent
      ? `AI Turn (${actor.name}): ${cleanIntent} [${chosen.label}: [${rolled.roll}] ${rolled.label}].`
      : `AI Turn (${actor.name}): ${chosen.label} — [${rolled.roll}] ${rolled.label}.`;
    const plan: PendingTurnPlan = {
      actorId: actor.id,
      actorName: actor.name,
      round,
      actionId: chosen.id,
      label: chosen.label,
      kind: 'table',
      ...(cleanIntent ? { intent: cleanIntent } : {}),
      stagedActions: [],
      cue,
      plannedBy,
    };
    store.ui.pendingTurnPlan = plan;
    store.ui.primedCue = cue;
    store.stateRev++;
    return { ok: true, plan, message: cue };
  }

  return { ok: false, message: `Unsupported AI action kind: ${chosen.kind}` };
}

export function combineBatchedAiTurnPlans(
  _compiled: CompiledRuleset,
  store: StoreState,
  plans: PendingTurnPlan[]
): PendingTurnPlan {
  const valid = plans.filter(Boolean);
  if (valid.length === 1) {
    store.ui.pendingTurnPlan = valid[0];
    store.ui.primedCue = valid[0].cue;
    store.stateRev++;
    return valid[0];
  }
  const lead: PendingTurnPlan = { ...valid[0], batchedPlans: valid };
  const beats = valid.map((p, i) => {
    const prefix = i === 0 ? 'First' : i === valid.length - 1 ? 'Finally' : 'Then';
    if (p.intent) {
      return `${prefix}, ${p.actorName} ${p.intent} (${p.outcomeLabel || p.label})`;
    }
    const targetBit = p.targetName ? ` against ${p.targetName}` : '';
    const outBit = p.outcomeLabel ? ` — ${p.outcomeLabel}` : '';
    return `${prefix}, ${p.actorName} attempts ${p.label.toLowerCase()}${targetBit}${outBit}`;
  });
  const waveCue = `AI Wave (Round ${lead.round}): ${beats.join('; ')}. Narrate these linked enemy beats concisely in 1-2 tight paragraphs and end with a clear opening for the player to act.`;
  lead.cue = waveCue;
  store.ui.pendingTurnPlan = lead;
  store.ui.primedCue = waveCue;
  store.stateRev++;
  return lead;
}

export function commitPendingTurnPlan(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { rng?: Rng } = {}
): { committed: boolean; plan?: PendingTurnPlan; batchedCount: number; changes: string[]; cues: string[]; summary: string } {
  const plan = store.ui.pendingTurnPlan;
  if (!plan) return { committed: false, batchedCount: 0, changes: [], cues: [], summary: '' };
  store.ui.pendingTurnPlan = null;

  const rng = opts.rng ?? createRng();
  const plansToCommit = Array.isArray(plan.batchedPlans) && plan.batchedPlans.length > 0 ? plan.batchedPlans : [plan];
  const changes: string[] = [];
  const cues: string[] = [];

  for (const subPlan of plansToCommit) {
    const actor = store.actors[subPlan.actorId];
    const defender = subPlan.targetId ? store.actors[subPlan.targetId] : undefined;
    if (!actor) continue;

    const beforeRes: Record<string, Record<string, number>> = {};
    const beforeConds: Record<string, Set<string>> = {};
    for (const a of [actor, ...(defender ? [defender] : [])]) {
      beforeRes[a.id] = { ...(a.res || {}) };
      beforeConds[a.id] = new Set((a.conditions || []).map((c) => c.key));
    }

    if (subPlan.kind === 'item' && subPlan.itemKey) {
      const iRes = useItemAction(compiled, store, actor.id, subPlan.itemKey, subPlan.itemActionId, {
        targetId: subPlan.targetId,
        rng,
      });
      if (iRes.message) cues.push(iRes.message);
      cues.push(...iRes.cues);
    }

    if (subPlan.kind === 'power' && subPlan.powerKey) {
      const pRes = usePowerAction(compiled, store, actor.id, subPlan.powerKey, subPlan.powerActionId, {
        targetId: subPlan.targetId,
        rng,
      });
      if (pRes.message) cues.push(pRes.message);
      cues.push(...pRes.cues);
    }

    if (subPlan.stagedActions.length > 0) {
      const computed = getActorComputed(compiled, store, actor.id);
      const ctx: Record<string, any> = {
        actor,
        self: actor,
        ...(defender ? { defender, target: defender } : {}),
        attr: computed.attr,
        mod: computed.mod,
        derived: computed.derived,
        res: actor.res,
        effectiveAttr: subPlan.effectiveAttr ?? 0,
        defenderAttr: subPlan.defenderAttr ?? 0,
        modVal: subPlan.modVal ?? 0,
        total: subPlan.total ?? 0,
        dc: subPlan.dc ?? 0,
        world: store.world,
        stage: store.stage,
      };
      const hr = executeHookActions(compiled, store, subPlan.stagedActions, ctx, { rng, applyResourceDelta });
      cues.push(...hr.cues);
    }

    for (const a of [actor, ...(defender ? [defender] : [])]) {
      for (const [rk, afterVal] of Object.entries(a.res || {})) {
        const diff = afterVal - (beforeRes[a.id]?.[rk] ?? 0);
        if (diff !== 0) changes.push(`${a.name} ${rk} ${diff > 0 ? `+${diff}` : diff}`);
      }
      for (const c of a.conditions || []) {
        if (!beforeConds[a.id]?.has(c.key)) changes.push(`${a.name} +${c.key}`);
      }
    }
  }

  store.stateRev++;
  const summary = plansToCommit.length > 1
    ? changes.length > 0
      ? `Applied AI Wave (${plansToCommit.length} turns): ${changes.join(', ')}`
      : `Applied AI Wave (${plansToCommit.length} turns): ${plansToCommit.map((p) => p.actorName).join(', ')}`
    : changes.length > 0
      ? `Applied AI Turn (${plan.actorName}): ${changes.join(', ')}`
      : `Applied AI Turn (${plan.actorName}): ${plan.label}${plan.outcomeLabel ? ` — ${plan.outcomeLabel}` : ''}`;
  return { committed: true, plan, batchedCount: plansToCommit.length, changes, cues, summary };
}

export async function runAiTurnAction(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { actorId?: string; actionId?: string; targetId?: string; force?: boolean; readShard?: any; rng?: Rng } = {}
): Promise<{ ok: boolean; actionId?: string; label?: string; message: string; cue?: string }> {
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

  const prevPending = store.ui.pendingTurnPlan;
  const staged = await stageAiTurnPlan(compiled, store, {
    actorId: actor.id,
    actionId: opts.actionId,
    targetId: opts.targetId,
    plannedBy: 'fallback',
    force: opts.force,
    readShard: opts.readShard,
    rng: opts.rng,
  });
  if (!staged.ok || !staged.plan) {
    store.ui.pendingTurnPlan = prevPending;
    return { ok: false, message: staged.message };
  }
  commitPendingTurnPlan(compiled, store, { rng: opts.rng });
  store.ui.pendingTurnPlan = prevPending ?? null;
  store.ui.primedCue = staged.plan.cue;
  store.stateRev++;
  return {
    ok: true,
    actionId: staged.plan.actionId,
    label: staged.plan.label,
    message: staged.plan.cue,
    cue: staged.plan.cue,
  };
}
