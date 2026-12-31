import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, HookAction, Rng, StoreState } from '../core/types.ts';
import { evalExpr, rollDiceChannel } from '../expr/evaluator.ts';
import { aggregateActorItemMods, getItemDef } from '../manifest/itemEffects.ts';
import { getActorComputed } from '../state/cache.ts';
import { dispatchHooks, executeHookActions } from './hooks.ts';
import { computeSlotGroupPenalties } from './bodyGear.ts';
import { lookup1d, lookup2d } from './tablesDecks.ts';
import { resolveSettingsMap } from './settings.ts';
import { applyResourceDelta } from './transactions.ts';

export interface CheckResult {
  checkId: string;
  mode: string;
  total: number;
  dc?: number;
  defenderId?: string;
  defenderName?: string;
  defenderRoll?: number;
  weaponName?: string;
  outcomeId: string;
  outcomeLabel: string;
  isFailure?: boolean;
  resultSummary?: string;
  secondaryOutcomeIds: string[];
  channels: Record<string, any>;
  axes: Record<string, number>;
  stepsRun: string[];
  hitBand?: 'miss' | 'armor_only' | 'flesh';
  outputs: Record<string, any>;
  itemMutations: Array<{ prop: string; value: any }>;
  cues: string[];
  deferredActions?: HookAction[];
  combatFlags?: {
    noDivideStress?: boolean;
    stressDivisorMod?: number;
    targetExplosion?: string;
    zeroStressOnWin?: boolean;
    zeroStressOnFail?: boolean;
  };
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
    defenderAttr?: number;
    deferActions?: boolean;
    inputs?: Record<string, any>;
  } = {},
  deps: { rng?: Rng } = {}
): CheckResult {
  const cDef = compiled.manifest.resolution?.checks?.[checkId];
  if (!cDef) throw new Error(`Check '${checkId}' not found.`);

  const rng = deps.rng ?? createRng();
  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  const itemMods = actor ? aggregateActorItemMods(compiled, store, actor) : null;
  if (itemMods?.sidelined) {
    return {
      checkId,
      mode: cDef.mode,
      total: 0,
      outcomeId: 'sidelined',
      outcomeLabel: 'Sidelined (unable to act)',
      secondaryOutcomeIds: [],
      channels: {},
      axes: {},
      stepsRun: [],
      outputs: {},
      itemMutations: [],
      cues: [`${actor.name} is sidelined and cannot act right now.`],
    };
  }
  const computed = getActorComputed(compiled, store, actorId);
  let resolvedDefenderId = opts.defenderId;
  if (!resolvedDefenderId && (cDef.mode === 'opposed' || cDef.mode === 'attack_vs_derived')) {
    const activeTarget = store.ui.actionTargetId ? store.actors[store.ui.actionTargetId] : undefined;
    if (activeTarget && activeTarget.id !== actorId && activeTarget.inScene) {
      resolvedDefenderId = activeTarget.id;
    } else {
      const others = Object.values(store.actors).filter((a) => a.id !== actorId && a.inScene);
      const living = others.filter((a) => (a.res?.hp ?? 1) > 0);
      const pool = living.length > 0 ? living : others;
      const oppFaction = actor.faction ? pool.find((a) => a.faction && a.faction !== actor.faction) : undefined;
      const fillRole = compiled.manifest.stage?.encounterFillRole;
      const preferred = oppFaction || (fillRole ? pool.find((a) => a.role === fillRole) : undefined);
      resolvedDefenderId = preferred?.id || pool[0]?.id;
    }
  }
  const defender = resolvedDefenderId ? store.actors[resolvedDefenderId] : undefined;
  const defenderComputed = defender ? getActorComputed(compiled, store, defender.id) : undefined;

  // Resolve active weapon (or unarmed baseline)
  const equippedWeapons = (actor.inventory || [])
    .filter((i) => i?.equipped)
    .map((i) => ({ item: i, def: getItemDef(compiled, i.key) }))
    .filter((x) => Boolean(x.def?.weapon));
  equippedWeapons.sort((a, b) => (a.def?.slot === 'held_main' ? -1 : b.def?.slot === 'held_main' ? 1 : 0));
  const usableWeapon = equippedWeapons.find(({ def }) => {
    const req = def?.weapon?.requiresCapability;
    return !req || computed.capabilities.has(req);
  });
  const unarmedDef = compiled.manifest.resolution?.unarmedWeapon || {
    damageExpr: '1d4 + max(mod.might, mod.grace)',
    critDamageExpr: '2d4 + max(mod.might, mod.grace)',
    damageResource: 'hp',
    damageType: 'bludgeoning',
  };
  const activeWeaponDef = usableWeapon?.def?.weapon || unarmedDef;
  const activeWeaponName = usableWeapon?.def?.name || 'Unarmed';
  const activeWeaponIsUnarmed = !usableWeapon;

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

  let effectiveAttrKey = opts.attr || activeWeaponDef.attackAttr || '';
  const activeCombatMods = (itemMods?.combatMods || []).filter((cm) => {
    if (Array.isArray(cm.checkIds) && cm.checkIds.length > 0 && !cm.checkIds.includes(checkId)) return false;
    if (cm.when) {
      const wOk = Boolean(
        evalExpr(cm.when, {
          actor,
          self: actor,
          defender: defender ? { ...defender, derived: defenderComputed?.derived, attr: defenderComputed?.attr, mod: defenderComputed?.mod } : undefined,
          attr: computed.attr,
          mod: computed.mod,
          derived: computed.derived,
          res: actor.res,
          world: store.world,
          stage: store.stage,
          attrKey: effectiveAttrKey,
          choice,
        }, { rng }).value
      );
      if (!wOk) return false;
    }
    return true;
  });
  for (const cm of activeCombatMods) {
    if (cm.attrSubstitute?.to && (!cm.attrSubstitute.from || cm.attrSubstitute.from === effectiveAttrKey)) {
      effectiveAttrKey = cm.attrSubstitute.to;
    }
  }
  const effectiveAttr = effectiveAttrKey ? computed.attr[effectiveAttrKey] ?? 0 : 0;
  const helpers = {
    lookup1d: (tid: string, val: number, col?: string) => lookup1d(compiled, tid, val, col),
    lookup2d: (tid: string, rv: number | string, cv: number | string) => lookup2d(compiled, tid, rv, cv),
    mod: (key: string | number) => {
      if (typeof key === 'string' && key in computed.mod) return computed.mod[key];
      if (effectiveAttrKey && effectiveAttrKey in computed.mod) return computed.mod[effectiveAttrKey];
      return 0;
    },
    biometric: (key: string) => computed.biometrics[key] ?? 0,
    hasCapability: (cap: string) => computed.capabilities.has(cap),
    hasEdge: (edgeType: string, fromRef: string, toRef: string) => {
      const resolveRef = (ref: string) =>
        ref === 'self' ? actorId : ref === 'target' ? (defender?.id || '') : ref;
      const fromId = resolveRef(fromRef);
      const toId = resolveRef(toRef);
      if (!fromId || !toId) return false;
      return store.relationships.some(
        (e) => e.edgeType === edgeType && e.from === fromId && e.to === toId && e.value > 0
      );
    },
    edgeValue: (edgeType: string, fromRef: string, toRef: string) => {
      const resolveRef = (ref: string) =>
        ref === 'self' ? actorId : ref === 'target' ? (defender?.id || '') : ref;
      const fromId = resolveRef(fromRef);
      const toId = resolveRef(toRef);
      if (!fromId || !toId) return 0;
      const found = store.relationships.find(
        (e) => e.edgeType === edgeType && e.from === fromId && e.to === toId
      );
      return found ? Number(found.value || 0) : 0;
    },
    hasCondition: (key: string) => (actor.conditions || []).some((c) => c.key === key),
    hasPower: (name: string) => {
      const q = String(name || '').toLowerCase();
      const ps = actor.flags?.powers;
      return (Array.isArray(ps) && ps.some((p: any) => String(p || '').toLowerCase() === q)) || (actor.traits || []).some((t) => String(t || '').toLowerCase() === q);
    },
    hasItem: (keyOrCode: string) => {
      const q = String(keyOrCode || '').trim().toLowerCase();
      return (actor.inventory || []).some((i: any) => String(i?.key || '').toLowerCase() === q || String(i?.key || '').toLowerCase() === `item_${q}` || String(i?.name || '').toLowerCase() === q);
    },
    includesText: (str: any, substr: string) =>
      String(str ?? '').toLowerCase().includes(String(substr ?? '').toLowerCase()),
    hasArchetype: (targetObj: any, name: string) => {
      const low = String(name || '').trim().toLowerCase();
      if (!low || !Array.isArray(targetObj?.archetypes)) return false;
      return targetObj.archetypes.some((a: any) => String(a || '').trim().toLowerCase() === low);
    },
  };

  const pendingCheckMod = actor?.flags?.pendingCheckMod;
  const pDieMod = pendingCheckMod ? (Number(pendingCheckMod.dieMod) || 0) : 0;
  const pAttrMod = pendingCheckMod ? (Number(pendingCheckMod.attrMod) || 0) : 0;
  const pResMod = pendingCheckMod ? (Number(pendingCheckMod.resultMod) || 0) : 0;
  if (pendingCheckMod) {
    delete actor.flags.pendingCheckMod;
    if (actorId === store.activeActorId && store.ui.rollDraft) {
      store.ui.rollDraft.boostDie = 0;
      store.ui.rollDraft.boostAttr = 0;
    }
  }
  const slotPen = computeSlotGroupPenalties(compiled, store, actorId);
  const defenderCtx = defender
    ? { ...defender, derived: defenderComputed?.derived, attr: defenderComputed?.attr, mod: defenderComputed?.mod }
    : undefined;
  const baseCtx: Record<string, any> = {
    actor,
    self: actor,
    defender: defenderCtx,
    target: defenderCtx,
    attr: computed.attr,
    attrDieSizes: computed.attrDieSizes,
    mod: computed.mod,
    derived: computed.derived,
    biometrics: computed.biometrics,
    res: actor.res,
    flags: actor.flags || {},
    world: store.world,
    stage: store.stage,
    capabilities: computed.capabilities,
    choice,
    effectiveAttr: effectiveAttr + pAttrMod,
    defenderAttr: opts.defenderAttr ?? (defenderComputed && effectiveAttrKey ? (defenderComputed.attr[effectiveAttrKey] ?? 0) : 0),
    dieMod: (opts.dieMod ?? 0) + slotPen.dieMod + (itemMods?.dieMod ?? 0) + pDieMod,
    resultMod: (opts.resultMod ?? 0) + slotPen.resultMod + (itemMods?.resultMod ?? 0) + pResMod,
    dc: typeof opts.dc === 'number' ? opts.dc : (cDef.defaultDc ?? compiled.manifest.resolution?.defaultDc ?? 10),
    bp: opts.bp ?? 0,
    sim: {},
  };

  // Dynamic DC & True Opposed Roll
  let defenderRoll: number | undefined;
  if (typeof opts.dc !== 'number') {
    if (cDef.mode === 'opposed' && defender && cDef.opposedDefendExpr) {
      defenderRoll = Math.round(
        Number(evalExpr(compiled.astCache.get(cDef.opposedDefendExpr) ?? cDef.opposedDefendExpr, baseCtx, { rng, helpers }).value ?? baseCtx.dc)
      );
      baseCtx.dc = defenderRoll;
    } else if (cDef.dcExpr) {
      baseCtx.dc = Math.round(
        Number(evalExpr(compiled.astCache.get(cDef.dcExpr) ?? cDef.dcExpr, baseCtx, { rng, helpers }).value ?? baseCtx.dc)
      );
    }
  }

  // Weapon damage context (rolled once per attack check)
  const doubleLeadingDice = (expr: string) =>
    expr.replace(/^(\s*)(\d+)d(\d+)/i, (_, sp, n, s) => `${sp}${Number(n) * 2}d${s}`);
  const dmgExpr = activeWeaponDef.damageExpr || '1d4 + max(mod.might, mod.grace)';
  const critExpr = activeWeaponDef.critDamageExpr || doubleLeadingDice(dmgExpr);
  const rolledDmg = Math.max(1, Math.round(Number(evalExpr(dmgExpr, baseCtx, { rng, helpers }).value ?? 1)));
  const rolledCritDmg = Math.max(2, Math.round(Number(evalExpr(critExpr, baseCtx, { rng, helpers }).value ?? rolledDmg * 2)));
  baseCtx.weapon = {
    name: activeWeaponName,
    key: usableWeapon?.def?.key || 'unarmed',
    isUnarmed: activeWeaponIsUnarmed,
    damageResource: activeWeaponDef.damageResource || 'hp',
    damageType: activeWeaponDef.damageType || 'bludgeoning',
    attackAttr: activeWeaponDef.attackAttr || effectiveAttrKey,
    damage: rolledDmg,
    critDamage: rolledCritDmg,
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
        const passed = typeof sub.isFailure === 'boolean'
          ? !sub.isFailure
          : (sub.outcomeId !== 'fail' && sub.outcomeId !== 'crit_fail' && sub.outcomeId !== 'fumble');
        if (passed && st.onPass === 'stop') break;
        if (!passed && st.onFail === 'stop') break;
      }
    }
    return last;
  }

  // Handle manifest-defined check modifiers (role/edge/archetype rules, advantage, auto-outcomes)
  const matchedMods = (cDef.modifiers || []).filter((m) =>
    Boolean(evalExpr(compiled.astCache.get(m.when) ?? m.when, baseCtx, { rng, helpers }).value)
  );
  const cues: string[] = [];
  const deferredActions: HookAction[] = [];
  const runOrDefer = (acts: HookAction[], ctxObj: Record<string, any>) => {
    if (!Array.isArray(acts) || acts.length === 0) return;
    if (opts.deferActions) {
      deferredActions.push(...acts);
    } else {
      const hr = executeHookActions(compiled, store, acts, ctxObj, { rng, applyResourceDelta });
      cues.push(...hr.cues);
    }
  };
  for (const cm of activeCombatMods) {
    if (typeof cm.dieMod === 'number') baseCtx.dieMod += cm.dieMod;
    if (cm.dieModExpr) baseCtx.dieMod += Number(evalExpr(cm.dieModExpr, baseCtx, { rng, helpers }).value ?? 0);
    if (typeof cm.resultMod === 'number') baseCtx.resultMod += cm.resultMod;
    if (cm.resultModExpr) baseCtx.resultMod += Number(evalExpr(cm.resultModExpr, baseCtx, { rng, helpers }).value ?? 0);
  }
  for (const m of matchedMods) {
    if (typeof m.dieMod === 'number') baseCtx.dieMod += m.dieMod;
    if (m.dieModExpr) baseCtx.dieMod += Number(evalExpr(m.dieModExpr, baseCtx, { rng, helpers }).value ?? 0);
    if (typeof m.resultMod === 'number') baseCtx.resultMod += m.resultMod;
    if (m.resultModExpr) baseCtx.resultMod += Number(evalExpr(m.resultModExpr, baseCtx, { rng, helpers }).value ?? 0);
    if (Array.isArray(m.onStartActions) && m.onStartActions.length > 0) {
      runOrDefer(m.onStartActions, baseCtx);
    }
  }
  const autoMod = matchedMods.find((m) => Boolean(m.autoOutcome));
  if (autoMod?.autoOutcome) {
    const ao = autoMod.autoOutcome;
    if (Array.isArray(ao.actions) && ao.actions.length > 0) {
      runOrDefer(ao.actions, baseCtx);
    }
    if (ao.narrativeHint) cues.push(ao.narrativeHint);
    if (!opts.deferActions) {
      const chkHooks = dispatchHooks(compiled, store, 'onCheck', { ...baseCtx, outcomeId: ao.id, outcomeLabel: ao.label, checkId }, { rng, applyResourceDelta });
      cues.push(...chkHooks.cues);
    }
    return {
      checkId,
      mode: cDef.mode,
      total: ao.id === 'win' ? 1 : 0,
      outcomeId: ao.id,
      outcomeLabel: ao.label,
      secondaryOutcomeIds: [],
      channels: {},
      axes: {},
      stepsRun: [],
      outputs: {},
      itemMutations: [],
      cues,
      ...(opts.deferActions ? { deferredActions } : {}),
    };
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
      if (activeCombatMods.some((cm) => cm.rollMode === 'advantage') || matchedMods.some((m) => m.rollMode === 'advantage')) {
        const dr2 = rollDiceChannel(chDef.diceExpr, baseCtx, rng);
        const s1 = rolls.reduce((a, b) => a + b, 0);
        const s2 = dr2.rolls.reduce((a, b) => a + b, 0);
        if (s2 > s1) {
          rolls = dr2.rolls;
          rawRolls = dr2.rawRolls;
        }
      } else if (matchedMods.some((m) => m.rollMode === 'disadvantage')) {
        const dr2 = rollDiceChannel(chDef.diceExpr, baseCtx, rng);
        const s1 = rolls.reduce((a, b) => a + b, 0);
        const s2 = dr2.rolls.reduce((a, b) => a + b, 0);
        if (s2 < s1) {
          rolls = dr2.rolls;
          rawRolls = dr2.rawRolls;
        }
      }
    }

    // Apply die face remapping from active combat items (e.g. Card Dueling, Death Reaper)
    for (const cm of activeCombatMods) {
      if (cm.dieRemap) {
        rolls = rolls.map((r) => (String(r) in cm.dieRemap! ? cm.dieRemap![String(r)] : r));
      }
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
  for (const cm of activeCombatMods) {
    if (cm.overrideTotalExpr) {
      total = Number(evalExpr(cm.overrideTotalExpr, baseCtx, { rng, helpers }).value ?? total);
    }
    if (cm.bonusResultExpr) {
      total += Number(evalExpr(cm.bonusResultExpr, baseCtx, { rng, helpers }).value ?? 0);
    }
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
  if (cDef.attackHitBands) {
    const baseDef = Number(evalExpr(cDef.attackHitBands.baseDefenseExpr, baseCtx, { rng, helpers }).value ?? 0);
    const totalDef = Number(evalExpr(cDef.attackHitBands.totalDefenseExpr, baseCtx, { rng, helpers }).value ?? baseDef);
    if (total < baseDef) hitBand = 'miss';
    else if (total < totalDef) {
      hitBand = 'armor_only';
      runOrDefer(cDef.attackHitBands.onArmorOnlyHit, baseCtx);
    } else {
      hitBand = 'flesh';
    }
  }

  const DEFAULT_FAIL_IDS = ['fail', 'lose', 'rejected', 'auto_fail', 'fumble', 'crit_fail'];
  // Outcomes
  let outcomeId = 'ok';
  let outcomeLabel = 'OK';
  let matchedOutcomeDef: any;
  const outputs: Record<string, any> = {};
  const itemMutations: Array<{ prop: string; value: any }> = [];
  if (Array.isArray(cDef.outcomes) && cDef.outcomes.length > 0) {
    for (const o of cDef.outcomes) {
      if (evalExpr(compiled.astCache.get(o.when) ?? o.when, baseCtx, { rng, helpers }).value) {
        outcomeId = o.id;
        outcomeLabel = o.label;
        matchedOutcomeDef = o;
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
          runOrDefer(o.actions, baseCtx);
        }
        break;
      }
    }
  }

  // Auto-fail / Auto-win overrides from items & facilities (e.g., Banana Peel, Flying Guillotine)
  const autoFailedFace = (ch.main?.rawRolls || []).some((r: number) => itemMods?.autoFailFaces.has(r));
  const autoWinHit = activeCombatMods.some((cm) => cm.autoWinWhen && Boolean(evalExpr(cm.autoWinWhen, baseCtx, { rng, helpers }).value));
  const autoFailHit = autoFailedFace || activeCombatMods.some((cm) => cm.autoFailWhen && Boolean(evalExpr(cm.autoFailWhen, baseCtx, { rng, helpers }).value));
  if (autoFailHit) {
    outcomeId = 'auto_fail';
    outcomeLabel = autoFailedFace ? 'Auto-Fail (Fumble)' : 'Auto-Fail';
    matchedOutcomeDef = undefined;
  } else if (autoWinHit) {
    outcomeId = 'auto_win';
    outcomeLabel = 'Auto-Win';
    matchedOutcomeDef = undefined;
  }

  const isFailOutcome =
    typeof matchedOutcomeDef?.isFailure === 'boolean'
      ? matchedOutcomeDef.isFailure
      : DEFAULT_FAIL_IDS.includes(outcomeId);

  // Execute modifier onFailActions when check fails/loses/is rejected
  if (isFailOutcome) {
    for (const m of matchedMods) {
      if (Array.isArray(m.onFailActions) && m.onFailActions.length > 0) {
        runOrDefer(m.onFailActions, baseCtx);
      }
    }
  } else if (cDef.mode === 'attack_vs_derived' && Array.isArray(activeWeaponDef.onHitActions) && activeWeaponDef.onHitActions.length > 0) {
    runOrDefer(activeWeaponDef.onHitActions, baseCtx);
  }

  const resultSummary = matchedOutcomeDef?.resultSummaryExpr
    ? String(evalExpr(matchedOutcomeDef.resultSummaryExpr, baseCtx, { rng, helpers }).value ?? '').trim() || undefined
    : undefined;

  // Secondary outcomes
  const secondaryOutcomeIds: string[] = [];
  for (const so of cDef.secondaryOutcomes || []) {
    if (evalExpr(compiled.astCache.get(so.when) ?? so.when, { ...baseCtx, outcome: outcomeId }, { rng, helpers }).value) {
      secondaryOutcomeIds.push(so.id);
      runOrDefer(so.actions, baseCtx);
    }
  }

  const combatFlags: CheckResult['combatFlags'] = {};
  for (const cm of activeCombatMods) {
    if (cm.noDivideStress) combatFlags.noDivideStress = true;
    if (typeof cm.stressDivisorMod === 'number') combatFlags.stressDivisorMod = (combatFlags.stressDivisorMod ?? 0) + cm.stressDivisorMod;
    if (cm.targetExplosion) combatFlags.targetExplosion = cm.targetExplosion;
    if (cm.zeroStressOnWin) combatFlags.zeroStressOnWin = true;
    if (cm.zeroStressOnFail) combatFlags.zeroStressOnFail = true;
  }

  if (!opts.deferActions) {
    const chkHooks = dispatchHooks(compiled, store, 'onCheck', { ...baseCtx, outcomeId, outcomeLabel, checkId }, { rng, applyResourceDelta });
    cues.push(...chkHooks.cues);
  }

  return {
    checkId,
    mode: cDef.mode,
    total,
    dc: baseCtx.dc,
    ...(defender ? { defenderId: defender.id, defenderName: defender.name } : {}),
    ...(defenderRoll !== undefined ? { defenderRoll } : {}),
    weaponName: activeWeaponName,
    outcomeId,
    outcomeLabel,
    isFailure: isFailOutcome,
    ...(resultSummary ? { resultSummary } : {}),
    secondaryOutcomeIds,
    channels: ch,
    axes,
    stepsRun: [],
    hitBand,
    outputs,
    itemMutations,
    cues,
    ...(opts.deferActions ? { deferredActions } : {}),
    combatFlags,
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
  const allInScene = Object.values(store.actors).filter((a) => a.inScene && (a.res?.hp ?? 1) > 0);
  const partySize = Math.max(1, allInScene.filter((a) => a.playerControlled || a.faction === 'party').length);
  const hostileCount = allInScene.filter((a) => a.faction === 'hostile').length;
  const settings = resolveSettingsMap(compiled, store);

  for (const actorId of actorIds) {
    const actor = store.actors[actorId];
    if (!actor) continue;
    const computed = getActorComputed(compiled, store, actorId);
    const ctx = {
      actor,
      self: actor,
      attr: computed.attr,
      mod: computed.mod,
      derived: computed.derived,
      res: actor.res,
      flags: actor.flags || {},
      partySize,
      hostileCount,
      world: store.world,
      stage: store.stage,
      settings,
    };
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
