import type { ActorComputedState, CompiledRuleset, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';

const memo = new Map<string, ActorComputedState>();

/**
 * Returns derived actor state memoized per (contentHash, actorId, stateRev).
 * Attribute precedence: base -> add -> mult -> floor -> override -> clamp.
 */
export function getActorComputed(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): ActorComputedState {
  const actor = store.actors[actorId];
  if (!actor) throw new Error(`Actor '${actorId}' not found in store.`);
  const cacheKey = `${compiled.contentHash}:${actorId}:${store.stateRev}`;
  const hit = memo.get(cacheKey);
  if (hit) return hit;

  // Keep cache bounded to prevent memory drift across revisions
  if (memo.size > 64) memo.clear();

  const m = compiled.manifest;
  const attr: Record<string, number> = {};
  const mod: Record<string, number> = {};
  for (const def of m.attributes || []) {
    let val = actor.attr[def.key] ?? def.defaultValue;
    if (val < def.min) val = def.min;
    if (val > def.max) val = def.max;
    attr[def.key] = val;
    const modAst = compiled.astCache.get(def.modExpr) ?? def.modExpr;
    mod[def.key] = Number(evalExpr(modAst, { val, attr, mod, actor }).value ?? 0);
  }

  const biometrics: Record<string, number> = { ...(actor.biometrics || {}) };
  const derived: Record<string, number> = {};
  const dMap = new Map((m.derivedStats || []).map((d) => [d.key, d]));
  for (const k of compiled.derivedOrder) {
    const def = dMap.get(k);
    if (!def) continue;
    const ast = compiled.astCache.get(def.formulaExpr) ?? def.formulaExpr;
    let v = Number(evalExpr(ast, { actor, attr, mod, derived, biometrics, res: actor.res }).value ?? 0);
    if (typeof def.min === 'number') v = Math.max(def.min, v);
    if (typeof def.max === 'number') v = Math.min(def.max, v);
    derived[k] = v;
  }

  const baseCaps = m.equipment?.capabilities || [
    'hands', 'legs', 'speech', 'vision', 'somatic', 'verbal', 'item_use', 'movement', 'rest_recovery', 'escape_self',
  ];
  const capabilities = new Set<string>(baseCaps);
  for (const ar of actor.activeRestraints || []) {
    const rDef = m.restraints?.restraints?.[ar.key];
    for (const c of rDef?.blocksCapabilities || []) capabilities.delete(c);
  }
  for (const ac of actor.conditions || []) {
    const cDef = compiled.conditionMap.get(ac.key);
    for (const c of cDef?.blocksCapabilities || []) capabilities.delete(c);
  }

  const computed: ActorComputedState = { rev: store.stateRev, attr, mod, biometrics, derived, capabilities };
  memo.set(cacheKey, computed);
  return computed;
}
