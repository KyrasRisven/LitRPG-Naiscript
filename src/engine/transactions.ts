import { LIMITS } from '../core/limits.ts';
import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, ResourceDef, Rng, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';
import { getEffectiveSpendActions, getRoleLabel, recalcActorResources } from '../manifest/rolesClasses.ts';
import { aggregateActorItemMods, getItemDef } from '../manifest/itemEffects.ts';
import { dispatchHooks, executeHookActions, resolveRollTableId } from './hooks.ts';
import { resolveSettingsMap } from './settings.ts';
import { rollTable } from './tablesDecks.ts';

export interface ResourceTxInput {
  targetId: string;
  resource: string;
  delta: number;
  sourceTag?: string;
  damageType?: string;
  causedBy?: string;
  maxTarget?: number;
  minTarget?: number;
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
export function recordDeterministicEvent(
  store: StoreState,
  entry: {
    kind: 'resource' | 'relationship' | 'track' | 'check' | 'spend';
    actorId?: string;
    actorName?: string;
    key: string;
    delta?: number;
    summary: string;
  }
): void {
  if (!store.ui) return;
  if (!Array.isArray(store.ui.recentDeterministicEvents)) {
    store.ui.recentDeterministicEvents = [];
  }
  store.ui.recentDeterministicEvents.push(entry);
  if (store.ui.recentDeterministicEvents.length > 12) {
    store.ui.recentDeterministicEvents.splice(0, store.ui.recentDeterministicEvents.length - 12);
  }
}

export function clearDeterministicEvents(store: StoreState): void {
  if (store.ui) {
    store.ui.recentDeterministicEvents = [];
  }
}

export function applyResourceDelta(
  compiled: CompiledRuleset,
  store: StoreState,
  txInput: ResourceTxInput,
  deps: { rng?: Rng; depth?: number; seenHookIds?: Set<string>; fromObserver?: boolean } = {}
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
  const itemMods = aggregateActorItemMods(compiled, store, actor);

  // Step 1: onResourceDelta hooks
  const tx = {
    resource: txInput.resource,
    delta: txInput.delta,
    sourceTag: txInput.sourceTag || '',
    damageType: txInput.damageType || '',
    causedBy: txInput.causedBy || '',
  };
  const isDamagePool = Boolean(rDef?.isDamagePool);
  if (tx.causedBy && tx.delta > 0 && isDamagePool) {
    if (!Array.isArray(actor.flags.damagedBy)) actor.flags.damagedBy = [];
    if (!actor.flags.damagedBy.includes(tx.causedBy)) actor.flags.damagedBy.push(tx.causedBy);
  }
  const hRes = dispatchHooks(
    compiled,
    store,
    'onResourceDelta',
    { self: actor, actor, target: actor, res: actor.res, attr: computedBefore.attr, mod: computedBefore.mod, derived: computedBefore.derived, flags: actor.flags || {}, world: store.world, stage: store.stage, capabilities: computedBefore.capabilities, tx },
    { rng, depth, seenHookIds: seen, applyResourceDelta }
  );
  if (hRes.txDelta !== null) tx.delta = hRes.txDelta;
  out.cues.push(...hRes.cues);

  let remaining = tx.delta;

  // Deplete-pool shield absorption (e.g. HP Ward Shields absorbing incoming negative deltas)
  if (isDamagePool && rDef?.direction === 'deplete' && remaining < 0 && actor.shields) {
    let incoming = -remaining;
    for (const [sKey, shield] of Object.entries(actor.shields)) {
      if (incoming <= 0) break;
      if (!shield || shield.cur <= 0) continue;
      const absorb = Math.min(shield.cur, incoming);
      shield.cur -= absorb;
      incoming -= absorb;
      if (shield.cur <= 0) {
        const srcDef = getItemDef(compiled, shield.sourceKey);
        const onBreak = srcDef?.shieldPool?.onBreak;
        if (onBreak) {
          const br = executeHookActions(compiled, store, onBreak, { self: actor, actor, target: actor, res: actor.res, derived: computedBefore.derived, tx }, { rng, depth: depth + 1, seenHookIds: seen, applyResourceDelta });
          out.cues.push(...br.cues);
        }
        delete actor.shields[sKey];
      }
    }
    remaining = -incoming;
  }

  // Apply item & facility resource/stress modifiers
  if (remaining > 0) {
    if (itemMods.blockResourceGain.has(tx.resource)) {
      remaining = 0;
    } else if (isDamagePool && tx.damageType && itemMods.damageTypeImmunities.has(tx.damageType)) {
      remaining = 0;
    } else {
      const mult = (itemMods.resourceGainMult[tx.resource] ?? 1) * (isDamagePool ? itemMods.stressTakenMult : 1);
      const add = (itemMods.resourceGainMod[tx.resource] ?? 0) + (isDamagePool ? itemMods.stressTakenMod : 0);
      if (mult !== 1) remaining = Math.floor(remaining * mult);
      if (add !== 0) remaining = Math.max(0, remaining + add);
      if (isDamagePool && remaining > 0 && actor.shields) {
        for (const [sKey, shield] of Object.entries(actor.shields)) {
          if (remaining <= 0) break;
          if (!shield || shield.cur <= 0) continue;
          const absorb = Math.min(shield.cur, remaining);
          shield.cur -= absorb;
          remaining -= absorb;
          if (shield.cur <= 0) {
            const srcDef = getItemDef(compiled, shield.sourceKey);
            const onBreak = srcDef?.shieldPool?.onBreak;
            if (onBreak) {
              const br = executeHookActions(compiled, store, onBreak, { self: actor, actor, target: actor, res: actor.res, derived: computedBefore.derived, tx }, { rng, depth: depth + 1, seenHookIds: seen, applyResourceDelta });
              out.cues.push(...br.cues);
            }
            delete actor.shields[sKey];
          }
        }
      }
      if (typeof txInput.maxTarget === 'number' && Number.isFinite(txInput.maxTarget) && remaining > 0) {
        const curPool = actor.res[tx.resource] ?? 0;
        remaining = Math.max(0, Math.min(remaining, txInput.maxTarget - curPool));
      }
      const capExpr = itemMods.resourceCapExpr[tx.resource] || (isDamagePool ? itemMods.stressCapExpr : null);
      if (capExpr && remaining > 0) {
        const capVal = Number(evalExpr(capExpr, { actor, attr: computedBefore.attr, mod: computedBefore.mod, derived: computedBefore.derived, res: actor.res }, { rng }).value ?? Infinity);
        const curPool = actor.res[tx.resource] ?? 0;
        if (Number.isFinite(capVal) && curPool + remaining > capVal) {
          remaining = Math.max(0, capVal - curPool);
        }
      }
      for (const sp of itemMods.splitResourceGains) {
        if (sp.resource === tx.resource && remaining > 0) {
          const diverted = remaining - Math.floor(remaining * (1 - sp.ratio));
          remaining -= diverted;
          if (!actor.itemCharges) actor.itemCharges = {};
          const nextCnt = (actor.itemCharges[sp.counterKey] ?? 0) + diverted;
          actor.itemCharges[sp.counterKey] = nextCnt;
          if (typeof sp.promoteAt === 'number' && nextCnt >= sp.promoteAt && !actor.flags[`promoted_${sp.counterKey}`]) {
            actor.flags[`promoted_${sp.counterKey}`] = true;
            const promoteName = sp.promoteName || 'Promoted Unit';
            const pId = `pet_${Object.keys(store.actors).length + 1}_${String(promoteName).toLowerCase().replace(/[^a-z0-9]/g, '')}`;
            const pAttr: Record<string, number> = {};
            for (const a of compiled.manifest.attributes || []) pAttr[a.key] = a.defaultValue;
            const pRes: Record<string, number> = {};
            const pResMax: Record<string, number> = {};
            for (const pr of compiled.manifest.resources || []) {
              pRes[pr.key] = pr.min ?? 0;
              if (pr.maxExpr) {
                pResMax[pr.key] = Math.max(0, Number(evalExpr(pr.maxExpr, { actor: { attr: pAttr }, attr: pAttr, mod: {}, derived: {}, res: pRes }, { rng }).value ?? 0));
              }
            }
            pRes[tx.resource] = nextCnt;
            const fallbackPromoteRole =
              compiled.manifest.companionSync?.castDefaultRole && compiled.manifest.roles?.[compiled.manifest.companionSync.castDefaultRole]
                ? compiled.manifest.companionSync.castDefaultRole
                : (Object.keys(compiled.manifest.roles || {})[0] || '');
            store.actors[pId] = {
              id: pId,
              name: promoteName,
              role: sp.promoteRole || fallbackPromoteRole,
              inScene: true,
              level: 1,
              archetypes: [],
              archetypeLevels: {},
              archetypeXp: {},
              traits: Array.isArray(sp.promoteTraits) ? [...sp.promoteTraits] : [],
              attr: pAttr,
              res: pRes,
              resMax: pResMax,
              bodyPartHp: {},
              disabledZones: [],
              skillState: {},
              conditions: [],
              activeRestraints: [],
              revealedCurses: [],
              knownCurseRemovals: [],
              inventory: [],
              flags: { promotedFrom: sp.itemKey },
              memoizedRolls: {},
              biometrics: {},
              hands: {},
            };
            const pRole = sp.promoteRole || fallbackPromoteRole;
            const cueTpl = sp.promoteCueTemplate;
            const cueText = cueTpl
              ? cueTpl
                  .replace(/\{\{\s*name\s*\}\}/g, promoteName)
                  .replace(/\{\{\s*count\s*\}\}/g, String(nextCnt))
                  .replace(/\{\{\s*resource\s*\}\}/g, tx.resource)
                  .replace(/\{\{\s*role\s*\}\}/g, pRole)
              : `${promoteName} reached ${nextCnt} ${tx.resource} and became a full ${pRole}!`;
            out.cues.push(cueText);
          }
        }
      }
    }
  } else if (remaining < 0 && itemMods.blockResourceLoss.has(tx.resource)) {
    remaining = 0;
  }
  if (typeof txInput.minTarget === 'number' && Number.isFinite(txInput.minTarget) && remaining < 0) {
    const curPool = actor.res[tx.resource] ?? 0;
    remaining = Math.min(0, Math.max(remaining, txInput.minTarget - curPool));
  }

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

  if (!deps.fromObserver && tx.sourceTag !== 'observer' && out.appliedDelta !== 0) {
    const sign = out.appliedDelta >= 0 ? '+' : '';
    const tagPart = tx.sourceTag ? ` (${tx.sourceTag})` : '';
    recordDeterministicEvent(store, {
      kind: 'resource',
      actorId: actor.id,
      actorName: actor.name,
      key: tx.resource,
      delta: out.appliedDelta,
      summary: `${actor.name} ${tx.resource} ${sign}${out.appliedDelta}${tagPart}`,
    });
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
    const thHelpers = {
      hasCondition: (k: string) => (actor.conditions || []).some((c) => c.key === k),
      hasPower: (n: string) => {
        const q = String(n || '').toLowerCase();
        const ps = actor.flags?.powers;
        return (Array.isArray(ps) && ps.some((p: any) => String(p || '').toLowerCase() === q)) || (actor.traits || []).some((t) => String(t || '').toLowerCase() === q);
      },
      hasArchetype: (obj: any, n: string) => Array.isArray(obj?.archetypes) && obj.archetypes.some((a: any) => String(a || '').toLowerCase() === String(n || '').toLowerCase()),
    };
    for (const th of sorted) {
      const ok = Boolean(evalExpr(compiled.astCache.get(th.when) ?? th.when, evalCtx, { rng, helpers: thHelpers }).value);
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

  // Forward mirrored resource deltas (e.g., Cursed Straw Doll)
  if (out.appliedDelta > 0 && Array.isArray(actor.mirrorTargets) && actor.mirrorTargets.length > 0 && depth + 1 < maxDepth) {
    for (const mt of actor.mirrorTargets) {
      if (mt.resource === tx.resource && mt.targetId && mt.targetId !== actor.id && store.actors[mt.targetId]) {
        const mr = applyResourceDelta(
          compiled,
          store,
          { targetId: mt.targetId, resource: mt.resource, delta: out.appliedDelta, sourceTag: `mirror:${mt.sourceKey}` },
          { rng, depth: depth + 1, seenHookIds: seen }
        );
        out.cues.push(...mr.cues);
      }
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
    targetId?: string;
    choice?: string | Record<string, string>;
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

  const allowedSpends = getEffectiveSpendActions(compiled, actor);
  if (!allowedSpends.some((x) => x.id === sa.id)) {
    return {
      ok: false,
      cost: 0,
      resource: sa.resource,
      message: `'${sa.label}' is not available for role '${getRoleLabel(compiled, actor.role)}'.`,
      cues: [],
    };
  }
  const spendItemMods = aggregateActorItemMods(compiled, store, actor);
  if (spendItemMods.blockResourceSpend.has(sa.resource)) {
    return { ok: false, cost: 0, resource: sa.resource, message: `Spending ${sa.resource} is currently blocked by an active item or curse.`, cues: [] };
  }
  if (spendItemMods.blockSpendActions.has(sa.id)) {
    return { ok: false, cost: 0, resource: sa.resource, message: `'${sa.label}' is currently blocked by an active item or facility.`, cues: [] };
  }

  const computed = getActorComputed(compiled, store, actor.id);
  const targetActor = (opts.targetId && store.actors[opts.targetId]) ? store.actors[opts.targetId] : actor;
  const choiceMap: Record<string, string> = {};
  let chosenAttrKey = '';
  if (Array.isArray(sa.choices) && sa.choices.length > 0) {
    for (const cDef of sa.choices) {
      let supplied: string | undefined;
      if (typeof opts.choice === 'string' && sa.choices.length === 1) supplied = opts.choice;
      else if (opts.choice && typeof opts.choice === 'object' && cDef.key in opts.choice) supplied = String(opts.choice[cDef.key]);
      if (cDef.kind === 'attribute') {
        const attrs = compiled.manifest.attributes || [];
        let picked = supplied
          ? attrs.find((a) => a.key.toLowerCase() === supplied!.trim().toLowerCase() || a.label.toLowerCase() === supplied!.trim().toLowerCase())
          : (sa.payoutExpr
              ? [...attrs].sort((a, b) => (actor.attr[b.key] ?? 0) - (actor.attr[a.key] ?? 0))[0]
              : attrs.find((a) => (actor.attr[a.key] ?? a.defaultValue) < a.max) || attrs[0]);
        if (supplied && !picked) {
          return { ok: false, cost: 0, resource: sa.resource, message: `Unknown attribute '${supplied}'.`, cues: [] };
        }
        if (picked) {
          if (sa.payoutExpr && (actor.attr[picked.key] ?? 0) <= picked.min) {
            return { ok: false, cost: 0, resource: sa.resource, message: `${picked.label} cannot go below ${picked.min}.`, cues: [] };
          }
          if (!sa.payoutExpr && sa.id === 'raise_attribute' && (actor.attr[picked.key] ?? 0) >= picked.max) {
            return { ok: false, cost: 0, resource: sa.resource, message: `${picked.label} is already at max (${picked.max}).`, cues: [] };
          }
          choiceMap[cDef.key] = picked.key;
          chosenAttrKey = picked.key;
        }
      } else if (cDef.kind === 'enum') {
        const optsList = cDef.options || [];
        if (supplied) {
          const hit = optsList.find((o) => o.toLowerCase() === supplied!.trim().toLowerCase());
          if (!hit) {
            return { ok: false, cost: 0, resource: sa.resource, message: `Invalid option '${supplied}' for ${cDef.label}.`, cues: [] };
          }
          choiceMap[cDef.key] = hit;
        } else if (optsList.length > 0) {
          choiceMap[cDef.key] = optsList[0];
        }
      } else if (supplied !== undefined) {
        choiceMap[cDef.key] = supplied;
      }
    }
  }
  const curLevel = chosenAttrKey ? (actor.attr[chosenAttrKey] ?? 0) : 0;
  const evalCtx: Record<string, any> = {
    actor,
    self: actor,
    target: targetActor,
    choice: choiceMap,
    chosenAttr: chosenAttrKey,
    curLevel,
    nextLevel: curLevel + 1,
    prevLevel: Math.max(0, curLevel - 1),
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    res: actor.res,
    world: store.world,
    stage: store.stage,
    settings: resolveSettingsMap(compiled, store),
    capabilities: computed.capabilities,
  };
  const evalHelpers = {
    hasCondition: (k: string) => (actor.conditions || []).some((c) => c.key === k),
    hasPower: (n: string) => {
      const q = String(n || '').toLowerCase();
      const ps = actor.flags?.powers;
      return (Array.isArray(ps) && ps.some((p: any) => String(p || '').toLowerCase() === q)) || (actor.traits || []).some((t) => String(t || '').toLowerCase() === q);
    },
    hasArchetype: (obj: any, n: string) => Array.isArray(obj?.archetypes) && obj.archetypes.some((a: any) => String(a || '').toLowerCase() === String(n || '').toLowerCase()),
  };

  if (sa.when) {
    const whenOk = Boolean(evalExpr(sa.when, evalCtx, { rng, helpers: evalHelpers }).value);
    if (!whenOk) {
      return {
        ok: false,
        cost: 0,
        resource: sa.resource,
        message: `Cannot use '${sa.label}' right now (condition not met).`,
        cues: [],
      };
    }
  }
  if (sa.requiresExpr) {
    const allowed = Boolean(evalExpr(sa.requiresExpr, evalCtx, { rng, helpers: evalHelpers }).value);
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

  const dieRemap = spendItemMods.spendDieRemap[sa.resource] || null;
  let cost = 0;
  if (dieRemap && sa.costExpr && /^\d*d\d+$/i.test(sa.costExpr.trim())) {
    const parts = sa.costExpr.trim().toLowerCase().split('d');
    const count = Math.max(1, Number(parts[0] || 1));
    const sides = Math.max(2, Number(parts[1] || 6));
    for (let i = 0; i < count; i++) {
      const r = rng.rollDie(sides);
      cost += dieRemap[String(r)] ?? r;
    }
  } else {
    cost = Math.max(0, Math.floor(Number(evalExpr(sa.costExpr || '0', evalCtx, { rng }).value ?? 0)));
  }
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
  let attrChanged = false;
  for (const act of sa.actions || []) {
    if (act.op === 'set_attr') attrChanged = true;
    if (act.op === 'roll_table') {
      const tableId = resolveRollTableId(store, act);
      if (!tableId || !compiled.manifest.tables?.[tableId]) {
        cues.push(`Table '${tableId || 'unknown'}' not found.`);
        continue;
      }
      const rolled = await rollTable(compiled, store, tableId, { actorId: actor.id }, { rng, readShard: opts.readShard });
      lastRolled = { tableId: rolled.tableId, roll: rolled.roll, label: rolled.label };
      lastPrefix = String(act.prefix ?? act.primePrefix ?? '');
      const cue = `${lastPrefix}[${rolled.roll}] ${rolled.label}`;
      store.ui.primedCue = cue;
      cues.push(cue);
      if (act.stressExprFromValues && rolled.values?.stressExpr) {
        const sDelta = Math.round(Number(evalExpr(String(rolled.values.stressExpr), evalCtx, { rng, helpers: evalHelpers }).value ?? 0));
        if (sDelta !== 0) {
          const sTx = applyResourceDelta(compiled, store, { targetId: actor.id, resource: 'stress', delta: sDelta, sourceTag: String(act.sourceTag || 'romantic_activity') }, { rng });
          cues.push(...sTx.cues);
        }
      }
    } else {
      const hRes = executeHookActions(compiled, store, [act], evalCtx, { rng, applyResourceDelta, helpers: evalHelpers });
      cues.push(...hRes.cues);
    }
  }

  if (sa.payoutResource && sa.payoutExpr) {
    const gain = Math.round(Number(evalExpr(sa.payoutExpr, evalCtx, { rng, helpers: evalHelpers }).value ?? 0));
    if (gain !== 0) {
      const pTx = applyResourceDelta(compiled, store, { targetId: actor.id, resource: sa.payoutResource, delta: gain, sourceTag: sa.id }, { rng });
      cues.push(...pTx.cues);
    }
  }

  if (attrChanged) {
    recalcActorResources(compiled, actor, { resetToStart: false, rng });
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
