import { LIMITS } from './limits.ts';
import type { Rng } from './types.ts';

/**
 * Deterministic Mulberry32 PRNG when a numeric seed is provided;
 * otherwise wraps Math.random(). rollDie(sides) is strictly O(1).
 */
export function createRng(seed?: number): Rng {
  let state = typeof seed === 'number' ? seed >>> 0 : 0;
  const seeded = typeof seed === 'number';

  function nextFloat(): number {
    if (!seeded) return Math.random();
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function rollDie(sides: number): number {
    const s = Math.floor(sides);
    if (!Number.isFinite(s) || s < 2 || s > LIMITS.maxDiceSides) {
      throw new Error(`Invalid die sides: ${sides} (allowed: 2..${LIMITS.maxDiceSides})`);
    }
    return Math.floor(nextFloat() * s) + 1;
  }

  return { nextFloat, rollDie };
}
