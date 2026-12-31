import { LIMITS } from '../core/limits.ts';
import type { StoreState } from '../core/types.ts';
import { bumpStateRev } from './store.ts';

function clonePayload(store: StoreState): Record<string, any> {
  return JSON.parse(
    JSON.stringify({
      activeActorId: store.activeActorId,
      actors: store.actors,
      ...(store.turns ? { turns: store.turns } : {}),
      tracks: store.tracks,
      relationships: store.relationships,
      decks: store.decks,
      world: store.world,
      stage: store.stage,
      ui: store.ui,
      log: store.log,
      memoizedRolls: store.memoizedRolls,
      achievements: store.achievements || [],
    })
  );
}

/**
 * Pushes a compact StoreState snapshot into the ring buffer (max 30).
 * Never stores CompiledRuleset or AST caches.
 */
export function pushSnapshot(store: StoreState): void {
  if (!Array.isArray(store.snapshots)) store.snapshots = [];
  store.snapshots.push(clonePayload(store));
  while (store.snapshots.length > LIMITS.maxSnapshots) {
    store.snapshots.shift();
  }
}

/**
 * Pops and restores the most recent snapshot, bumping stateRev.
 */
export function undoSnapshot(store: StoreState): boolean {
  if (!Array.isArray(store.snapshots) || store.snapshots.length === 0) return false;
  const snap = store.snapshots.pop();
  store.activeActorId = snap.activeActorId;
  store.actors = snap.actors;
  if (snap.turns) store.turns = snap.turns;
  store.tracks = snap.tracks;
  store.relationships = snap.relationships;
  store.decks = snap.decks;
  store.world = snap.world;
  store.stage = snap.stage;
  store.ui = snap.ui;
  store.log = snap.log;
  store.memoizedRolls = snap.memoizedRolls;
  store.achievements = Array.isArray(snap.achievements) ? snap.achievements : [];
  bumpStateRev(store);
  return true;
}
