import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { executeHookActions } from './hooks.ts';
import { applyResourceDelta } from './transactions.ts';

function toMinutes(duration: number | undefined, unit: string | undefined): number | undefined {
  if (typeof duration !== 'number') return undefined;
  switch (unit) {
    case 'hours': return duration * 60;
    case 'days': return duration * 1440;
    case 'weeks': return duration * 10080;
    case 'months': return duration * 43200;
    case 'years': return duration * 525600;
    case 'decades': return duration * 5256000;
    case 'permanent': return undefined;
    case 'minutes':
    default: return duration;
  }
}

export function applyCondition(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  key: string,
  opts: { duration?: number; unit?: string; data?: Record<string, any> } = {}
): void {
  const actor = store.actors[actorId];
  if (!actor) return;
  const def = compiled.conditionMap.get(key);
  const unit = opts.unit || 'minutes';
  const remaining = unit === 'turns' ? opts.duration : toMinutes(opts.duration, unit);
  const existing = actor.conditions.find((c) => c.key === key);
  if (existing && (def?.stacking === 'refresh' || def?.stacking === 'non_stacking' || !def?.stacking)) {
    existing.remaining = remaining;
    existing.unit = unit === 'turns' ? 'turns' : 'minutes';
  } else {
    actor.conditions.push({ key, remaining, unit: unit === 'turns' ? 'turns' : 'minutes', data: opts.data });
  }
  store.stateRev++;
}

/**
 * Returns active conditions excluding those mutually suspended by an active opposing condition.
 */
export function getEffectiveConditions(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): Array<{ key: string; remaining?: number; unit?: string; data?: Record<string, any> }> {
  const actor = store.actors[actorId];
  if (!actor) return [];
  const activeKeys = new Set(actor.conditions.map((c) => c.key));
  return actor.conditions.filter((c) => {
    const opposed = compiled.opposesMap.get(c.key) || [];
    return !opposed.some((oppKey) => activeKeys.has(oppKey));
  });
}

export function advanceTimeMinutes(
  compiled: CompiledRuleset,
  store: StoreState,
  minutes: number
): void {
  const dt = Math.max(0, minutes);
  store.world.timeMinutes += dt;
  for (const actor of Object.values(store.actors)) {
    actor.conditions = actor.conditions.filter((c) => {
      if (c.unit === 'minutes' && typeof c.remaining === 'number') {
        c.remaining -= dt;
        return c.remaining > 0;
      }
      return true;
    });
    for (const ar of actor.activeRestraints || []) {
      if (ar.lockState?.locked && typeof ar.lockState.unlockAtMinutes === 'number' && store.world.timeMinutes >= ar.lockState.unlockAtMinutes) {
        ar.lockState.locked = false;
      }
    }
  }
  store.stateRev++;
}

export function invokeSafetyOverride(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): { ok: boolean; cues: string[] } {
  const safety = compiled.manifest.safetyOverride;
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, cues: [] };
  const cues: string[] = [];
  if (safety?.actions) {
    const res = executeHookActions(compiled, store, safety.actions, { self: actor, actor, res: actor.res }, { applyResourceDelta });
    cues.push(...res.cues);
  } else {
    actor.activeRestraints = [];
  }
  store.stateRev++;
  return { ok: true, cues };
}
