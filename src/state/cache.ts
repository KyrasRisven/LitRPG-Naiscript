import type { ActorComputedState, CompiledRuleset, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getEffectiveAttributes, getEffectiveDerivedStats } from '../manifest/rolesClasses.ts';
import { aggregateActorItemMods } from '../manifest/itemEffects.ts';

const memo = new WeakMap<StoreState, Map<string, ActorComputedState>>();

/**
 * Returns derived actor state memoized per (store instance, contentHash, actorId, stateRev).
 * Attribute precedence: base -> add -> mult -> floor -> override -> clamp.
 */
export function getActorComputed(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): ActorComputedState {
  const actor = store.actors[actorId];
  if (!actor) throw new Error(`Actor '${actorId}' not found in store.`);
  let storeMap = memo.get(store);
  if (!storeMap) {
    storeMap = new Map<string, ActorComputedState>();
    memo.set(store, storeMap);
  }
  const cacheKey = `${compiled.contentHash}:${actorId}:${store.stateRev}`;
  const hit = storeMap.get(cacheKey);
  if (hit) return hit;

  // Keep per-store cache bounded to prevent memory drift across revisions
  if (storeMap.size > 64) storeMap.clear();

  const m = compiled.manifest;
  const effAttrs = getEffectiveAttributes(compiled, actor);
  const effAttrMap = new Map(effAttrs.map((a) => [a.key, a]));
  const itemMods = aggregateActorItemMods(compiled, store, actor);
  const attr: Record<string, number> = {};
  const attrDieSizes: Record<string, number> = {};
  const mod: Record<string, number> = {};
  for (const baseDef of m.attributes || []) {
    const def = effAttrMap.get(baseDef.key) || baseDef;
    let val = actor.attr[def.key] ?? def.defaultValue;
    const ov = itemMods.attrOverrides[def.key];
    const hasExactSet = Boolean(ov && typeof ov.set === 'number');
    if (hasExactSet) val = ov.set!;
    if (typeof itemMods.statMods[def.key] === 'number') val += itemMods.statMods[def.key];
    if (typeof itemMods.statMults[def.key] === 'number') val = Math.floor(val * itemMods.statMults[def.key]);
    if (ov && typeof ov.min === 'number') val = Math.max(ov.min, val);
    if (ov && typeof ov.max === 'number') val = Math.min(ov.max, val);
    if (itemMods.disabledAttrs.has(def.key)) {
      val = 0;
    } else if (!hasExactSet) {
      if (val < def.min) val = def.min;
      if (val > def.max) val = def.max;
    }
    attr[def.key] = val;
    if (def.valueType === 'die_step' && Array.isArray(def.steps) && def.steps.length > 0) {
      if (def.steps.includes(val)) attrDieSizes[def.key] = val;
      else if (val >= 1 && val <= def.steps.length) attrDieSizes[def.key] = def.steps[Math.floor(val) - 1];
      else attrDieSizes[def.key] = def.steps[0];
    }
    const modAst = compiled.astCache.get(def.modExpr) ?? def.modExpr;
    mod[def.key] = Number(evalExpr(modAst, { val, attr, mod, actor }).value ?? 0);
  }

  const biometrics: Record<string, number> = { ...(actor.biometrics || {}) };
  const derived: Record<string, number> = {};
  const effDerived = getEffectiveDerivedStats(compiled, actor);
  const dMap = new Map(effDerived.map((d) => [d.key, d]));
  for (const k of compiled.derivedOrder) {
    const baseDef = dMap.get(k);
    if (!baseDef) continue;
    const dOv = itemMods.derivedOverrides[k];
    const def = dOv ? { ...baseDef, ...dOv } : baseDef;
    const ast = compiled.astCache.get(def.formulaExpr) ?? def.formulaExpr;
    let v = Number(evalExpr(ast, { actor, attr, mod, derived, biometrics, res: actor.res }).value ?? 0);
    const pMod = actor.profileMods?.derivedMods?.[k];
    if (typeof pMod === 'number' && Number.isFinite(pMod)) v += pMod;
    if (typeof itemMods.statMods[k] === 'number') v += itemMods.statMods[k];
    if (typeof itemMods.statMults[k] === 'number') v = Math.floor(v * itemMods.statMults[k]);
    if (typeof def.min === 'number') v = Math.max(def.min, v);
    if (typeof def.max === 'number') v = Math.min(def.max, v);
    derived[k] = v;
  }

  const baseCaps = m.equipment?.capabilities || [];
  const capabilities = new Set<string>(baseCaps);
  for (const ar of actor.activeRestraints || []) {
    const rDef = m.restraints?.restraints?.[ar.key];
    for (const c of rDef?.blocksCapabilities || []) capabilities.delete(c);
  }
  for (const ac of actor.conditions || []) {
    const cDef = compiled.conditionMap.get(ac.key);
    for (const c of cDef?.blocksCapabilities || []) capabilities.delete(c);
  }
  for (const c of itemMods.blocksCapabilities || []) capabilities.delete(c);
  const traitDefs = (m as any).traits;
  if (traitDefs) {
    const traitList = Array.isArray(traitDefs)
      ? traitDefs
      : (typeof traitDefs === 'object' ? Object.entries(traitDefs).map(([k, v]: [string, any]) => ({ key: k, ...(v || {}) })) : []);
    for (const tKey of actor.traits || []) {
      const needle = String(tKey || '').trim().toLowerCase();
      if (!needle) continue;
      const td = traitList.find((t: any) =>
        String(t?.key || '').trim().toLowerCase() === needle ||
        String(t?.name || '').trim().toLowerCase() === needle
      );
      for (const cap of td?.bypassCapabilities || []) capabilities.add(cap);
    }
  }

  const computed: ActorComputedState = { rev: store.stateRev, attr, mod, biometrics, derived, capabilities, attrDieSizes };
  storeMap.set(cacheKey, computed);
  return computed;
}
