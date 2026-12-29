import { LIMITS } from '../core/limits.ts';
import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, Rng, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';

export function tickTrack(
  compiled: CompiledRuleset,
  store: StoreState,
  trackKey: string,
  delta: number
): number {
  const tDef = (compiled.manifest.tracks || []).find((t) => t.key === trackKey);
  const next = Math.max(0, (store.tracks[trackKey] ?? 0) + delta);
  if (tDef?.style === 'clock' && typeof tDef.segments === 'number') {
    store.tracks[trackKey] = Math.min(tDef.segments, next);
  } else if (tDef?.style === 'progress' && typeof tDef.boxes === 'number') {
    store.tracks[trackKey] = Math.min(tDef.boxes * (tDef.ticksPerBox || 4), next);
  } else {
    store.tracks[trackKey] = next;
  }
  store.stateRev++;
  return store.tracks[trackKey];
}

export function computeSkillMod(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  skillKey: string
): number {
  const sDef = compiled.manifest.skills?.skills?.[skillKey];
  const actor = store.actors[actorId];
  if (!sDef || !actor) return 0;
  const computed = getActorComputed(compiled, store, actorId);
  const vals = (sDef.relatedAttrs || []).map((ra) => computed.mod[ra.attr] ?? 0);

  let base = 0;
  if (vals.length > 0) {
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sDef.attrCombine === 'sum') base = sum;
    else if (sDef.attrCombine === 'avg_trunc') base = Math.trunc(sum / vals.length);
    else if (sDef.attrCombine === 'avg_floor') base = Math.floor(sum / vals.length);
    else if (sDef.attrCombine === 'max') base = Math.max(...vals);
    else if (sDef.attrCombine === 'min') base = Math.min(...vals);
  }

  const st = actor.skillState[skillKey] || { pts: 0 };
  const lcPenalty =
    sDef.learningCurve !== undefined
      ? (st.lcRemaining ?? sDef.learningCurve.initialPenalty)
      : 0;
  const ptBonus = sDef.pointCurveExpr
    ? Number(evalExpr(sDef.pointCurveExpr, { val: st.pts, actor, attr: computed.attr, mod: computed.mod }).value ?? 0)
    : 0;
  return base + ptBonus + lcPenalty;
}

export function recordSkillUse(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  skillKey: string
): number {
  const sDef = compiled.manifest.skills?.skills?.[skillKey];
  const actor = store.actors[actorId];
  if (!sDef || !actor) return 0;
  if (!actor.skillState[skillKey]) {
    actor.skillState[skillKey] = {
      pts: 0,
      lcRemaining: sDef.learningCurve?.initialPenalty ?? 0,
      usesToday: 0,
    };
  }
  const st = actor.skillState[skillKey];
  const lc = sDef.learningCurve;
  if (lc && (st.lcRemaining ?? 0) < 0) {
    const maxPerDay = lc.maxUseDecaysPerDay ?? Infinity;
    if ((st.usesToday ?? 0) < maxPerDay) {
      st.lcRemaining = Math.min(0, (st.lcRemaining ?? lc.initialPenalty) + (lc.decayPerUse ?? 1));
      st.usesToday = (st.usesToday ?? 0) + 1;
    }
  }
  store.stateRev++;
  return computeSkillMod(compiled, store, actorId, skillKey);
}

export function deltaRelationshipEdge(
  compiled: CompiledRuleset,
  store: StoreState,
  edgeType: string,
  fromId: string,
  toId: string,
  delta: number
): number {
  const eDef = compiled.manifest.relationships?.edgeTypes.find((e) => e.key === edgeType);
  let ex = store.relationships.find((e) => e.edgeType === edgeType && e.from === fromId && e.to === toId);
  if (!ex) {
    ex = { edgeType, from: fromId, to: toId, value: eDef?.defaultValue ?? 0 };
    store.relationships.push(ex);
  }
  let next = ex.value + delta;
  if (typeof eDef?.minValue === 'number') next = Math.max(eDef.minValue, next);
  if (typeof eDef?.maxValue === 'number') next = Math.min(eDef.maxValue, next);
  ex.value = next;
  store.stateRev++;
  return ex.value;
}

export function spendRelationshipEdge(
  compiled: CompiledRuleset,
  store: StoreState,
  edgeType: string,
  fromId: string,
  toId: string,
  cost: number
): { ok: boolean; remaining: number } {
  const ex = store.relationships.find((e) => e.edgeType === edgeType && e.from === fromId && e.to === toId);
  if (!ex || ex.value < cost) return { ok: false, remaining: ex?.value ?? 0 };
  ex.value -= cost;
  store.stateRev++;
  return { ok: true, remaining: ex.value };
}

export function awardArchetypeXp(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  choice: Record<string, any>
): Record<string, number> {
  const actor = store.actors[actorId];
  if (!actor) return {};
  const triggers = compiled.manifest.progression?.archetypeXpTriggers || [];
  const gained: Record<string, number> = {};
  for (const tr of triggers) {
    if (evalExpr(tr.when, { actor, choice }).value) {
      const xp = Number(evalExpr(tr.xpExpr, { actor, choice }).value ?? 0);
      actor.archetypeXp[tr.archetypeKey] = (actor.archetypeXp[tr.archetypeKey] ?? 0) + xp;
      gained[tr.archetypeKey] = (gained[tr.archetypeKey] ?? 0) + xp;
    }
  }
  store.stateRev++;
  return gained;
}

export function buildCompositeUnit(
  compiled: CompiledRuleset,
  unitKey: string,
  memberStats: Array<Record<string, number>>
): Record<string, number> {
  const uDef = compiled.manifest.compositeUnits?.[unitKey];
  if (!uDef || memberStats.length === 0) return {};
  const out: Record<string, number> = {};
  for (const [field, reducer] of Object.entries(uDef.reducers || {})) {
    const vals = memberStats.map((m) => Number(m[field] ?? 0));
    if (reducer === 'sum') out[field] = vals.reduce((a, b) => a + b, 0);
    else if (reducer === 'avg') out[field] = vals.reduce((a, b) => a + b, 0) / vals.length;
    else if (reducer === 'min') out[field] = Math.min(...vals);
    else if (reducer === 'max') out[field] = Math.max(...vals);
  }
  return out;
}

export function runChargen(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  opts: { ageYears?: number; rng?: Rng } = {}
): { stepsRun: string[] } {
  const rng = opts.rng ?? createRng();
  const actor = store.actors[actorId];
  const stepsRun: string[] = [];
  if (!actor) return { stepsRun };

  for (const step of compiled.manifest.chargen || []) {
    if (step.kind === 'loop_age_years') {
      const years = Math.min(LIMITS.maxChargenLoopIterations, Math.max(0, Math.floor(opts.ageYears ?? Number(step.config?.years ?? 0))));
      for (let y = 0; y < years; y++) {
        // Placeholder age-loop hook point bounded by LIMITS.maxChargenLoopIterations
      }
    } else if (step.kind === 'roll_biometrics' && compiled.manifest.anatomy?.biometrics) {
      for (const b of compiled.manifest.anatomy.biometrics) {
        actor.biometrics[b.key] = Number(evalExpr(b.rollOrFormulaExpr, { actor, attr: actor.attr, biometrics: actor.biometrics }, { rng }).value ?? 0);
      }
    }
    stepsRun.push(step.id);
  }
  store.stateRev++;
  return { stepsRun };
}
