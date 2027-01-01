import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, Rng, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { aggregateActorItemMods, getActiveActorItemDefs } from '../manifest/itemEffects.ts';
import { getActorComputed } from '../state/cache.ts';
import { dispatchHooks, executeHookActions } from './hooks.ts';
import { rollTable } from './tablesDecks.ts';
import { applyResourceDelta } from './transactions.ts';

function toMinutes(
  duration: number | undefined,
  unit: string | undefined,
  calendar?: { minutesPerHour?: number; hoursPerDay?: number; daysPerWeek?: number; daysPerMonth?: number; monthsPerYear?: number }
): number | undefined {
  if (typeof duration !== 'number') return undefined;
  const minPerHr = calendar?.minutesPerHour ?? 60;
  const minPerDay = minPerHr * (calendar?.hoursPerDay ?? 24);
  const daysPerWk = calendar?.daysPerWeek ?? 7;
  const daysPerMo = calendar?.daysPerMonth ?? 30;
  const monthsPerYr = calendar?.monthsPerYear ?? 12;
  switch (unit) {
    case 'hours': return duration * minPerHr;
    case 'days': return duration * minPerDay;
    case 'weeks': return duration * minPerDay * daysPerWk;
    case 'months': return duration * minPerDay * daysPerMo;
    case 'years': return duration * minPerDay * daysPerMo * monthsPerYr;
    case 'decades': return duration * minPerDay * daysPerMo * monthsPerYr * 10;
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
  const remaining = unit === 'turns' ? opts.duration : toMinutes(opts.duration, unit, compiled.manifest.stage?.calendar);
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

function deriveClockPeriod(
  minuteOfDay: number,
  periods?: Array<{ maxMinute: number; period: string; isNight: boolean }>
): { period: string; isNight: boolean } {
  if (Array.isArray(periods) && periods.length > 0) {
    for (const p of periods) {
      if (minuteOfDay < p.maxMinute) return { period: p.period, isNight: Boolean(p.isNight) };
    }
    const last = periods[periods.length - 1];
    return { period: last.period, isNight: Boolean(last.isNight) };
  }
  if (minuteOfDay < 360) return { period: 'late_night', isNight: true };
  if (minuteOfDay < 720) return { period: 'morning', isNight: false };
  if (minuteOfDay < 1020) return { period: 'noon', isNight: false };
  if (minuteOfDay < 1260) return { period: 'evening', isNight: false };
  return { period: 'night', isNight: true };
}

function tsRunIntervalTimer(
  nextAtMap: Record<string, number>,
  key: string,
  startTime: number,
  nowTime: number,
  interval: number,
  initialDelay: number,
  repeating: boolean,
  onFire: () => void
): void {
  const cur = nextAtMap[key];
  if (cur === -1) return; // Completed one-shot timer
  let nextAt = typeof cur === 'number' && Number.isFinite(cur) ? cur : startTime + initialDelay;
  let fires = 0;
  while (nowTime >= nextAt && fires < 20) {
    onFire();
    fires++;
    if (!repeating || interval <= 0) {
      nextAtMap[key] = -1;
      return;
    }
    nextAt += interval;
  }
  nextAtMap[key] = nextAt;
}

/**
 * World Handler time progression: updates calendar/period, expires conditions,
 * unlocks timed restraints, ticks resource decay/regen, and dispatches time hooks.
 */
export function advanceTimeMinutes(
  compiled: CompiledRuleset,
  store: StoreState,
  minutes: number,
  opts: { skipClockDerive?: boolean; rng?: Rng } = {}
): void {
  const dt = Math.max(0, minutes);
  const cal = compiled.manifest.stage?.calendar;
  const minPerHr = Math.max(1, cal?.minutesPerHour ?? 60);
  const hrsPerDay = Math.max(1, cal?.hoursPerDay ?? 24);
  const minPerDay = minPerHr * hrsPerDay;
  const daysPerMonth = Math.max(1, cal?.daysPerMonth ?? 30);
  const monthsPerYear = Math.max(1, cal?.monthsPerYear ?? 12);
  const prevTime = store.world.timeMinutes;
  const prevDay = store.world.day;
  const prevMonth = store.world.month;
  const prevHours = Math.floor(store.world.timeMinutes / minPerHr);
  store.world.timeMinutes += dt;

  if (!opts.skipClockDerive && dt > 0) {
    const totalDays = Math.floor(store.world.timeMinutes / minPerDay);
    store.world.day = (totalDays % daysPerMonth) + 1;
    store.world.month = (Math.floor(totalDays / daysPerMonth) % monthsPerYear) + 1;
    const derivedClock = deriveClockPeriod(
      store.world.timeMinutes % minPerDay,
      compiled.manifest.stage?.worldClockPeriods
    );
    store.world.period = derivedClock.period;
    store.world.isNight = derivedClock.isNight;
  }

  const elapsedHours = Math.floor(store.world.timeMinutes / minPerHr) - prevHours;
  const rng = opts.rng ?? createRng();

  for (const actor of Object.values(store.actors)) {
    const expiredConditions: string[] = [];
    actor.conditions = actor.conditions.filter((c) => {
      if (c.unit === 'minutes' && typeof c.remaining === 'number') {
        c.remaining -= dt;
        if (c.remaining <= 0) {
          expiredConditions.push(c.key);
          return false;
        }
      }
      return true;
    });
    if (expiredConditions.length > 0) {
      const expCtx = { actor, self: actor, attr: actor.attr, res: actor.res, resMax: actor.resMax, world: store.world, stage: store.stage };
      for (const cKey of expiredConditions) {
        const cDef = compiled.conditionMap.get(cKey);
        if (Array.isArray(cDef?.onExpire) && cDef.onExpire.length > 0) {
          executeHookActions(compiled, store, cDef.onExpire, expCtx, { rng, applyResourceDelta });
        }
      }
    }
    for (const ar of actor.activeRestraints || []) {
      if (
        ar.lockState?.locked &&
        typeof ar.lockState.unlockAtMinutes === 'number' &&
        store.world.timeMinutes >= ar.lockState.unlockAtMinutes
      ) {
        ar.lockState.locked = false;
      }
    }
    for (const inv of actor.inventory || []) {
      if (
        inv?.lockState?.locked &&
        typeof inv.lockState.unlockAtMinutes === 'number' &&
        store.world.timeMinutes >= inv.lockState.unlockAtMinutes
      ) {
        inv.lockState.locked = false;
        inv.locked = false;
        inv.bound = false;
      }
    }

    if (dt > 0) {
      const computed = getActorComputed(compiled, store, actor.id);
      const itemMods = aggregateActorItemMods(compiled, store, actor);
      const ctx = {
        actor,
        self: actor,
        attr: computed.attr,
        mod: computed.mod,
        derived: computed.derived,
        res: actor.res,
        resMax: actor.resMax,
        world: store.world,
        stage: store.stage,
      };
      for (const rDef of compiled.manifest.resources || []) {
        if (rDef.decayPerMinuteExpr) {
          const blocked = rDef.decayBlockedWhen
            ? Boolean(evalExpr(rDef.decayBlockedWhen, ctx, { rng }).value)
            : false;
          if (!blocked) {
            const baseRate = Number(evalExpr(rDef.decayPerMinuteExpr, ctx, { rng }).value ?? 0);
            const rate = baseRate * (itemMods.decayRateMult[rDef.key] ?? 1);
            const cur = actor.res[rDef.key] ?? 0;
            const minVal = rDef.min ?? 0;
            if (rate > 0 && cur > minVal) {
              const next = Math.max(minVal, cur - Math.floor(rate * dt));
              actor.res[rDef.key] = next;
              if (next === minVal) {
                if (Array.isArray(rDef.onReachMin) && rDef.onReachMin.length > 0) {
                  executeHookActions(compiled, store, rDef.onReachMin, ctx, { rng, applyResourceDelta });
                }
              }
            }
          }
        }
        if (rDef.regenPerHourExpr && elapsedHours > 0) {
          const rate = Number(evalExpr(rDef.regenPerHourExpr, ctx, { rng }).value ?? 0);
          const cur = actor.res[rDef.key] ?? 0;
          const maxVal = actor.resMax[rDef.key] ?? 0;
          if (rate > 0) {
            const next = maxVal > 0 ? Math.min(maxVal, cur + Math.floor(rate * elapsedHours)) : cur + Math.floor(rate * elapsedHours);
            actor.res[rDef.key] = next;
          }
        }
      }

      if (Array.isArray(actor.timedEffects) && actor.timedEffects.length > 0) {
        const surviving: typeof actor.timedEffects = [];
        for (const te of actor.timedEffects) {
          if (te.dotResource && te.dotResource.perMinute > 0) {
            applyResourceDelta(
              compiled,
              store,
              {
                targetId: actor.id,
                resource: te.dotResource.resource,
                delta: Math.floor(te.dotResource.perMinute * dt),
                sourceTag: te.dotResource.sourceTag || 'timed_dot',
              },
              { rng }
            );
          }
          te.remainingMinutes -= dt;
          if (te.remainingMinutes > 0) {
            surviving.push(te);
          } else {
            if (te.tempClassSwap?.prevArchetypes) {
              actor.archetypes = [...te.tempClassSwap.prevArchetypes];
            }
            if (Array.isArray(te.onExpire) && te.onExpire.length > 0) {
              executeHookActions(compiled, store, te.onExpire, ctx, { rng, applyResourceDelta });
            }
          }
        }
        actor.timedEffects = surviving;
      }

      // Active item mode DoTs & item timers
      const activeItems = getActiveActorItemDefs(compiled, store, actor);
      for (const iDef of activeItems) {
        const curModeId = iDef.modes?.length ? (actor.itemModes?.[iDef.key] || iDef.modes[0].id) : '';
        const curMode = iDef.modes?.length ? iDef.modes.find((m) => m.id === curModeId) : undefined;
        if (curMode?.dotResource) {
          const dr = curMode.dotResource;
          const condOk = !dr.when || Boolean(evalExpr(compiled.astCache.get(dr.when) ?? dr.when, ctx, { rng }).value);
          if (condOk) {
            const rate =
              typeof dr.perMinuteExpr === 'string' && dr.perMinuteExpr.trim()
                ? Number(evalExpr(compiled.astCache.get(dr.perMinuteExpr) ?? dr.perMinuteExpr, ctx, { rng }).value ?? 0)
                : Number(dr.perMinute ?? 0);
            const delta = Number.isFinite(rate) ? Math.trunc(rate * dt) : 0;
            if (delta !== 0) {
              applyResourceDelta(
                compiled,
                store,
                {
                  targetId: actor.id,
                  resource: dr.resource,
                  delta,
                  sourceTag: dr.sourceTag || `${iDef.key}:${curMode.id}`,
                  ...(typeof dr.maxTarget === 'number' && Number.isFinite(dr.maxTarget) ? { maxTarget: dr.maxTarget } : {}),
                  ...(typeof dr.minTarget === 'number' && Number.isFinite(dr.minTarget) ? { minTarget: dr.minTarget } : {}),
                },
                { rng }
              );
            }
          }
        }
        if (Array.isArray(iDef.timers) && iDef.timers.length > 0) {
          if (!actor.itemTimers) actor.itemTimers = {};
          for (const tm of iDef.timers) {
            if (Array.isArray(tm.activeModes) && tm.activeModes.length > 0 && !tm.activeModes.includes(curModeId)) {
              continue;
            }
            const rawInt =
              typeof tm.intervalMinutes === 'number' && tm.intervalMinutes > 0
                ? tm.intervalMinutes
                : tm.intervalExpr
                  ? Number(evalExpr(compiled.astCache.get(tm.intervalExpr) ?? tm.intervalExpr, ctx, { rng }).value ?? 0)
                  : 0;
            const interval = Number.isFinite(rawInt) && rawInt > 0 ? rawInt : 0;
            const initialDelay = typeof tm.delayMinutes === 'number' && tm.delayMinutes > 0 ? tm.delayMinutes : interval;
            if (initialDelay <= 0) continue;
            const repeating = tm.repeating !== undefined ? tm.repeating : interval > 0;
            tsRunIntervalTimer(
              actor.itemTimers,
              `${iDef.key}:${tm.id}`,
              prevTime,
              store.world.timeMinutes,
              interval,
              initialDelay,
              repeating,
              () => {
                if (tm.when && !evalExpr(compiled.astCache.get(tm.when) ?? tm.when, ctx, { rng }).value) return;
                executeHookActions(
                  compiled,
                  store,
                  tm.actions,
                  { ...ctx, item: iDef, timerId: tm.id },
                  { rng, applyResourceDelta }
                );
              }
            );
          }
        }
      }

      // Condition onTick timers
      for (const c of actor.conditions || []) {
        const cDef = compiled.conditionMap.get(c.key);
        if (!cDef?.tickIntervalExpr || !Array.isArray(cDef.onTick) || cDef.onTick.length === 0) continue;
        const interval = Number(evalExpr(compiled.astCache.get(cDef.tickIntervalExpr) ?? cDef.tickIntervalExpr, ctx, { rng }).value ?? 0);
        if (!Number.isFinite(interval) || interval <= 0) continue;
        if (!actor.tickTimers) actor.tickTimers = {};
        tsRunIntervalTimer(
          actor.tickTimers,
          `cond:${c.key}`,
          prevTime,
          store.world.timeMinutes,
          interval,
          interval,
          true,
          () => {
            executeHookActions(
              compiled,
              store,
              cDef.onTick!,
              { ...ctx, condition: c.key },
              { rng, applyResourceDelta }
            );
          }
        );
      }

      // Curse onTick timers
      for (const inv of actor.inventory || []) {
        if (!inv?.equipped || !inv.curse?.tickIntervalExpr || !Array.isArray(inv.curse.onTick) || inv.curse.onTick.length === 0) continue;
        const interval = Number(evalExpr(compiled.astCache.get(inv.curse.tickIntervalExpr) ?? inv.curse.tickIntervalExpr, ctx, { rng }).value ?? 0);
        if (!Number.isFinite(interval) || interval <= 0) continue;
        if (!actor.tickTimers) actor.tickTimers = {};
        tsRunIntervalTimer(
          actor.tickTimers,
          `curse:${inv.key}`,
          prevTime,
          store.world.timeMinutes,
          interval,
          interval,
          true,
          () => {
            executeHookActions(
              compiled,
              store,
              inv.curse.onTick,
              { ...ctx, item: inv },
              { rng, applyResourceDelta }
            );
          }
        );
      }

      dispatchHooks(compiled, store, 'onMinuteTick', { ...ctx, minutes: dt }, { rng, applyResourceDelta });
    }
  }

  if (dt > 0) {
    if (Object.keys(store.actors).length === 0) {
      dispatchHooks(compiled, store, 'onMinuteTick', { world: store.world, stage: store.stage, minutes: dt }, { rng, applyResourceDelta });
    }
    if (store.world.day !== prevDay || store.world.month !== prevMonth) {
      dispatchHooks(compiled, store, 'onDayChange', { world: store.world, stage: store.stage, day: store.world.day }, { rng, applyResourceDelta });
    }
  }
  store.stateRev++;
}

export async function rollWorldWeather(
  compiled: CompiledRuleset,
  store: StoreState,
  deps: { mode?: string; rng?: Rng; readShard?: (entryName: string) => Promise<any> } = {}
): Promise<{ ok: boolean; weather: string; roll?: number }> {
  const tables = compiled.manifest.tables || {};
  const weatherTables = compiled.manifest.stage?.weatherTables;
  let tableId: string | undefined;
  if (deps.mode && weatherTables?.[deps.mode] && tables[weatherTables[deps.mode]]) {
    tableId = weatherTables[deps.mode];
  } else {
    tableId =
      compiled.manifest.stage?.worldWeatherTableId ||
      Object.keys(tables).find((k) => k.toLowerCase().includes('weather'));
  }
  if (!tableId || !tables[tableId]) {
    return { ok: false, weather: store.world.weather };
  }
  const rolled = await rollTable(compiled, store, tableId, {}, deps);
  store.world.weather = rolled.label;
  store.ui.primedCue = `Weather: ${rolled.label}`;
  store.stateRev++;
  return { ok: true, weather: rolled.label, roll: rolled.roll };
}

export function setWorldVar(store: StoreState, key: string, value: any): void {
  store.world.vars[key] = value;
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
  for (const inv of actor.inventory || []) {
    if (!inv) continue;
    if (inv.bound || inv.lockState?.locked) {
      inv.bound = false;
      inv.locked = false;
      if (inv.lockState) inv.lockState.locked = false;
      inv.progress = 0;
      inv.equipped = false;
      inv.garmentState = 'removed';
    }
  }
  store.stateRev++;
  return { ok: true, cues };
}
