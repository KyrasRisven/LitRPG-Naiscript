import type {
  ActionTargetingDef,
  ActorRuntimeState,
  CompiledRuleset,
  ItemActiveActionDef,
  Rng,
  StoreState,
  TargetListDef,
} from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';

export const DEFAULT_TARGET_LISTS: TargetListDef[] = [
  { id: 'enemy', label: 'Enemies', factionRelation: 'enemy', includeSelf: false },
  { id: 'ally', label: 'Allies', factionRelation: 'ally', includeSelf: true },
  { id: 'neutral', label: 'Neutrals', factionRelation: 'neutral', includeSelf: false },
  { id: 'self', label: 'Self', factionRelation: 'self', includeSelf: true },
];

function isNeutralFaction(f?: string): boolean {
  const clean = String(f || '').trim().toLowerCase();
  return !clean || clean === 'neutral';
}

function buildTargetEvalCtx(
  compiled: CompiledRuleset,
  store: StoreState,
  caster: ActorRuntimeState,
  candidate: ActorRuntimeState
): Record<string, any> {
  let computed: any;
  try {
    computed = getActorComputed(compiled, store, candidate.id);
  } catch {
    computed = { attr: candidate.attr || {}, mod: {}, derived: {} };
  }
  const condMap: Record<string, number> = {};
  for (const c of candidate.conditions || []) condMap[c.key] = c.stacks ?? 1;
  return {
    actor: candidate,
    self: caster,
    target: candidate,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    res: candidate.res || {},
    resMax: candidate.resMax || {},
    cond: condMap,
    flags: candidate.flags || {},
    world: store.world,
    stage: store.stage,
  };
}

export function getTargetLists(compiled: CompiledRuleset): TargetListDef[] {
  const configured = compiled.manifest.targeting?.lists;
  if (Array.isArray(configured) && configured.length > 0) return configured;
  return DEFAULT_TARGET_LISTS;
}

export function resolveActionTargeting(
  compiled: CompiledRuleset,
  def?: { targeting?: ActionTargetingDef },
  aa?: ItemActiveActionDef
): ActionTargetingDef | undefined {
  if (aa?.targeting) return aa.targeting;
  if (def?.targeting) return def.targeting;
  if (aa?.targetRequired) {
    return {
      mode: 'single',
      preferredList: compiled.manifest.targeting?.defaultListId || 'enemy',
    };
  }
  return undefined;
}

export function resolvePreferredListId(
  compiled: CompiledRuleset,
  targeting?: ActionTargetingDef
): string {
  const lists = getTargetLists(compiled);
  if (lists.length === 0) return 'enemy';
  if (targeting?.preferredList) {
    const hit = lists.find((l) => l.id === targeting.preferredList);
    if (hit) return hit.id;
  }
  if (targeting?.mode === 'self') {
    const selfList = lists.find((l) => l.factionRelation === 'self' || l.id === 'self');
    if (selfList) return selfList.id;
  }
  if (targeting?.preferredFaction) {
    const byFac = lists.find((l) => l.factionRelation === targeting.preferredFaction);
    if (byFac) return byFac.id;
  }
  if (Array.isArray(targeting?.preferredRoles) && targeting!.preferredRoles!.length > 0) {
    const roleSet = new Set(targeting!.preferredRoles!);
    const byRole = lists.find((l) => Array.isArray(l.roles) && l.roles.some((r) => roleSet.has(r)));
    if (byRole) return byRole.id;
  }
  const defId = compiled.manifest.targeting?.defaultListId;
  if (defId && lists.some((l) => l.id === defId)) return defId;
  return lists[0].id;
}

export function isTargetListBlocked(
  list: TargetListDef,
  targeting: ActionTargetingDef | undefined,
  preferredListId: string
): boolean {
  if (!targeting) return false;
  if (Array.isArray(targeting.blockedLists) && targeting.blockedLists.includes(list.id)) return true;
  if (targeting.onlyPreferredTargets && list.id !== preferredListId) return true;
  if (list.factionRelation === 'self' && targeting.includeSelf === false) return true;
  return false;
}

export function getAllowedTargetLists(
  compiled: CompiledRuleset,
  targeting?: ActionTargetingDef
): { preferredListId: string; lists: TargetListDef[] } {
  const all = getTargetLists(compiled);
  const preferredListId = resolvePreferredListId(compiled, targeting);
  const unblocked = all.filter((l) => !isTargetListBlocked(l, targeting, preferredListId));
  const preferred = unblocked.find((l) => l.id === preferredListId);
  const ordered = preferred
    ? [preferred, ...unblocked.filter((l) => l.id !== preferredListId)]
    : unblocked;
  return { preferredListId: preferred?.id || ordered[0]?.id || preferredListId, lists: ordered };
}

function matchesFactionRelation(
  caster: ActorRuntimeState,
  candidate: ActorRuntimeState,
  rel: TargetListDef['factionRelation']
): boolean {
  if (!rel || rel === 'any') return true;
  if (rel === 'self') return candidate.id === caster.id;
  if (rel === 'neutral') return isNeutralFaction(candidate.faction);
  if (rel === 'ally') {
    if (candidate.id === caster.id) return true;
    if (isNeutralFaction(caster.faction)) return false;
    return !isNeutralFaction(candidate.faction) && candidate.faction === caster.faction;
  }
  if (rel === 'enemy') {
    if (candidate.id === caster.id) return false;
    if (isNeutralFaction(caster.faction)) return false;
    return !isNeutralFaction(candidate.faction) && candidate.faction !== caster.faction;
  }
  return true;
}

export function getTargetsForList(
  compiled: CompiledRuleset,
  store: StoreState,
  casterId: string,
  listId: string,
  targeting?: ActionTargetingDef,
  rng?: Rng
): ActorRuntimeState[] {
  const caster = store.actors[casterId];
  if (!caster) return [];
  const lists = getTargetLists(compiled);
  const list = lists.find((l) => l.id === listId);
  if (!list) return [];
  const preferredListId = resolvePreferredListId(compiled, targeting);
  const blockedRoles = Array.isArray(targeting?.blockedRoles) && targeting!.blockedRoles!.length > 0
    ? new Set(targeting!.blockedRoles!)
    : null;
  const selfListBlocked = Array.isArray(targeting?.blockedLists) && targeting!.blockedLists!.includes('self');
  const allowSelf =
    list.factionRelation === 'self'
      ? targeting?.includeSelf !== false && !selfListBlocked
      : (targeting?.includeSelf !== undefined ? targeting.includeSelf : list.includeSelf !== false) && !selfListBlocked;
  const enforcePreferredRoles =
    !targeting?.preferredList &&
    listId === preferredListId &&
    Array.isArray(targeting?.preferredRoles) &&
    targeting!.preferredRoles!.length > 0;
  const prefRoleSet = enforcePreferredRoles ? new Set(targeting!.preferredRoles!) : null;
  const hasRoles = Array.isArray(list.roles) && list.roles.length > 0;
  const hasFaction = Boolean(list.factionRelation && list.factionRelation !== 'any');

  const pool = Object.values(store.actors).filter((cand) => {
    if (!cand.inScene) return false;
    if (cand.id === caster.id && !allowSelf) return false;
    if (blockedRoles && blockedRoles.has(cand.role)) return false;
    if (hasRoles && hasFaction) {
      if (list.factionRelation === 'ally' && !list.roles!.includes(caster.role)) {
        if (!matchesFactionRelation(caster, cand, 'ally')) return false;
      } else {
        if (!list.roles!.includes(cand.role)) return false;
        if (!matchesFactionRelation(caster, cand, list.factionRelation)) return false;
      }
    } else if (hasRoles) {
      if (!list.roles!.includes(cand.role)) return false;
    } else if (hasFaction) {
      if (!matchesFactionRelation(caster, cand, list.factionRelation)) return false;
    }
    if (prefRoleSet && cand.id !== caster.id && !prefRoleSet.has(cand.role)) return false;
    if (list.when || targeting?.targetWhen) {
      const ctx = buildTargetEvalCtx(compiled, store, caster, cand);
      if (list.when && !Boolean(evalExpr(list.when, ctx, { rng }).value)) return false;
      if (targeting?.targetWhen && !Boolean(evalExpr(targeting.targetWhen, ctx, { rng }).value)) return false;
    }
    return true;
  });

  return pool.sort((a, b) => {
    const aLive = (a.res?.hp ?? 1) > 0 ? 0 : 1;
    const bLive = (b.res?.hp ?? 1) > 0 ? 0 : 1;
    if (aLive !== bLive) return aLive - bLive;
    const aSelf = a.id === caster.id ? 0 : 1;
    const bSelf = b.id === caster.id ? 0 : 1;
    return aSelf - bSelf;
  });
}

export function getAiEligibleTargets(
  compiled: CompiledRuleset,
  store: StoreState,
  caster: ActorRuntimeState,
  targeting: ActionTargetingDef,
  rng?: Rng
): ActorRuntimeState[] {
  if (targeting.mode === 'self') return [caster];
  const preferredListId = resolvePreferredListId(compiled, targeting);
  return getTargetsForList(compiled, store, caster.id, preferredListId, targeting, rng);
}

export function isTargetAllowedForAction(
  compiled: CompiledRuleset,
  store: StoreState,
  casterId: string,
  targetId: string,
  targeting: ActionTargetingDef | undefined,
  rng?: Rng
): { ok: boolean; reason?: string } {
  if (!targeting || targeting.mode === 'none') return { ok: true };
  if (targeting.mode === 'self') {
    return targetId === casterId
      ? { ok: true }
      : { ok: false, reason: 'This action can only target self.' };
  }
  if (targetId === casterId && Array.isArray(targeting.blockedLists) && targeting.blockedLists.includes('self')) {
    return { ok: false, reason: 'This action cannot target self.' };
  }
  const target = store.actors[targetId];
  if (!target || !target.inScene) {
    return { ok: false, reason: 'Target is not in the current scene.' };
  }
  const { lists } = getAllowedTargetLists(compiled, targeting);
  for (const list of lists) {
    const cands = getTargetsForList(compiled, store, casterId, list.id, targeting, rng);
    if (cands.some((c) => c.id === targetId)) return { ok: true };
  }
  return {
    ok: false,
    reason: targeting.onlyPreferredTargets
      ? `${target.name} is not an allowed target for this action (preferred targets only).`
      : `${target.name} is blocked by this action's targeting rules.`,
  };
}
