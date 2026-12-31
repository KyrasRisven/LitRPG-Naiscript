import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { advanceTimeMinutes } from '../engine/timeAndSafety.ts';

export function handleCompanionMessage(
  compiled: CompiledRuleset,
  store: StoreState,
  msg: { channel: string; payload?: Record<string, any> },
  _deps: Record<string, any> = {}
): { handled: boolean } {
  const payload = msg?.payload || {};
  if (msg?.channel === 'WTH_STATE_SYNC') {
    if (typeof payload.timeMinutes === 'number') {
      const delta = payload.timeMinutes - store.world.timeMinutes;
      const shouldTick = compiled.manifest.companionSync?.timeTickOnWthMinutes !== false;
      if (delta > 0 && shouldTick) advanceTimeMinutes(compiled, store, delta);
      else store.world.timeMinutes = payload.timeMinutes;
    }
    if (typeof payload.isNight === 'boolean') store.world.isNight = payload.isNight;
    if (typeof payload.period === 'string') store.world.period = payload.period;
    if (typeof payload.day === 'number') store.world.day = payload.day;
    if (typeof payload.month === 'number') store.world.month = payload.month;
    if (typeof payload.weather === 'string') store.world.weather = payload.weather;
    store.stateRev++;
    return { handled: true };
  }
  if (msg?.channel === 'CM_CAST_SYNC' && Array.isArray(payload.members)) {
    for (const mem of payload.members) {
      if (mem?.id && store.actors[mem.id]) {
        store.actors[mem.id].inScene = Boolean(mem.inScene);
      }
    }
    store.stateRev++;
    return { handled: true };
  }
  return { handled: false };
}
