import { LIMITS } from '../core/limits.ts';
import { createRng } from '../core/rng.ts';
import type { AppearanceDef, CompiledRuleset, HookAction, Rng, StoreState, TableDef, TableSubOptionDef } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';

export interface ResolvedTableEntry {
  label: string;
  proseCue?: string;
  appearance?: AppearanceDef;
  values?: Record<string, number | string>;
  subtableRef?: string;
  effects?: HookAction[];
  subRoll?: number;
  subTotal?: number;
}

export function resolveTableEntrySubOption(
  entry: {
    label: string;
    proseCue?: string;
    appearance?: AppearanceDef;
    values?: Record<string, number | string>;
    subtableRef?: string;
    effects?: HookAction[];
    subOptions?: TableSubOptionDef[];
  },
  rng: Rng,
  maxDepth = LIMITS.maxTableChainDepth
): ResolvedTableEntry {
  let label = entry.label;
  let proseCue = entry.proseCue;
  let appearance = entry.appearance;
  let values = entry.values ? { ...entry.values } : undefined;
  let subtableRef = entry.subtableRef;
  let effects = entry.effects;
  let subRoll: number | undefined;
  let subTotal: number | undefined;
  let curSubs = entry.subOptions;
  let depth = 0;

  while (Array.isArray(curSubs) && curSubs.length > 0 && depth < maxDepth) {
    const n = curSubs.length;
    const r = rng.rollDie(n);
    const picked = curSubs[r - 1] || curSubs[0];
    label = picked.label;
    if (picked.proseCue !== undefined) proseCue = picked.proseCue;
    if (picked.appearance !== undefined) appearance = picked.appearance;
    if (picked.values) values = { ...(values || {}), ...picked.values };
    if (picked.subtableRef !== undefined) subtableRef = picked.subtableRef;
    if (picked.effects !== undefined) effects = picked.effects;
    subRoll = r;
    subTotal = n;
    curSubs = picked.subOptions;
    depth++;
  }

  return {
    label,
    ...(proseCue !== undefined ? { proseCue } : {}),
    ...(appearance !== undefined ? { appearance } : {}),
    ...(values !== undefined ? { values } : {}),
    ...(subtableRef !== undefined ? { subtableRef } : {}),
    ...(effects !== undefined ? { effects } : {}),
    ...(subRoll !== undefined ? { subRoll, subTotal } : {}),
  };
}

export function resolveMatrixCellSubOption(tDef: TableDef, cellVal: string, rng: Rng): string {
  const subs = tDef.cellSubOptions?.[cellVal];
  if (!Array.isArray(subs) || subs.length === 0) return cellVal;
  return resolveTableEntrySubOption({ label: cellVal, subOptions: subs }, rng).label;
}

interface ShardEntry {
  range: string;
  min: number;
  max: number;
  label: string;
  effectExpr?: string;
}

const shardLru = new Map<string, ShardEntry[]>();

export function clearShardCache(): void {
  shardLru.clear();
}

function parseRangeBounds(rangeStr: string): { min: number; max: number } {
  const s = String(rangeStr ?? '').trim();
  const dash = s.indexOf('-');
  if (dash > 0) {
    const a = Number(s.slice(0, dash).trim());
    const b = Number(s.slice(dash + 1).trim());
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  const n = Number(s);
  return { min: n, max: n };
}

function parseShardText(text: string, format: 'json' | 'compact_tsv' = 'compact_tsv'): ShardEntry[] {
  if (format === 'json') {
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : [];
    return list.map((e: any) => {
      const b = parseRangeBounds(e.range);
      return { range: String(e.range), min: b.min, max: b.max, label: String(e.label || ''), effectExpr: e.effectExpr };
    });
  }
  const out: ShardEntry[] = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = rawLine.split('\t');
    if (parts.length < 2) continue;
    const range = parts[0].trim();
    const b = parseRangeBounds(range);
    out.push({
      range,
      min: b.min,
      max: b.max,
      label: (parts[1] || '').trim(),
      effectExpr: (parts[2] || '').trim() || undefined,
    });
  }
  return out;
}

function touchShardCache(key: string, rows: ShardEntry[], store: StoreState): void {
  if (shardLru.has(key)) shardLru.delete(key);
  shardLru.set(key, rows);
  while (shardLru.size > LIMITS.maxShardCache) {
    const oldest = shardLru.keys().next().value;
    if (oldest === undefined) break;
    shardLru.delete(oldest);
  }
  store.shardCacheSize = shardLru.size;
}

function saveMemoizedRoll(targetMap: Record<string, any>, key: string, value: any): void {
  const keys = Object.keys(targetMap);
  if (keys.length >= LIMITS.maxMemoRolls && !(key in targetMap)) {
    delete targetMap[keys[0]];
  }
  targetMap[key] = value;
}

export function lookup1d(compiled: CompiledRuleset, tableId: string, val: number, colKey?: string): any {
  const tDef = compiled.manifest.tables?.[tableId];
  if (!tDef || !Array.isArray(tDef.entries) || tDef.entries.length === 0) return 0;
  const parsed = tDef.entries.map((e) => ({ entry: e, ...parseRangeBounds(e.range) }));
  parsed.sort((a, b) => a.min - b.min);
  const hit = parsed.find((p) => val >= p.min && val <= p.max) || (val < parsed[0].min ? parsed[0] : parsed[parsed.length - 1]);
  if (colKey) {
    return hit.entry.values?.[colKey] ?? 0;
  }
  return hit.entry.label;
}

export function lookup2d(compiled: CompiledRuleset, tableId: string, rowVal: number | string, colVal: number | string): any {
  const tDef = compiled.manifest.tables?.[tableId];
  if (!tDef || tDef.kind !== 'matrix_2d' || !tDef.rows?.length || !tDef.cols?.length || !tDef.cells?.length) return 0;

  const findIndex = (axis: Array<number | string>, v: number | string): number => {
    const exact = axis.findIndex((x) => x === v || String(x) === String(v));
    if (exact >= 0) return exact;
    const nv = Number(v);
    if (Number.isFinite(nv)) {
      let best = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < axis.length; i++) {
        const ax = Number(axis[i]);
        if (Number.isFinite(ax) && Math.abs(ax - nv) < bestDiff) {
          bestDiff = Math.abs(ax - nv);
          best = i;
        }
      }
      return best;
    }
    return 0;
  };

  const r = Math.min(findIndex(tDef.rows, rowVal), tDef.cells.length - 1);
  const c = Math.min(findIndex(tDef.cols, colVal), (tDef.cells[r]?.length || 1) - 1);
  return tDef.cells[r]?.[c] ?? 0;
}

function resolveShardEntryName(tDef: TableDef, rollVal: number): string {
  if (Array.isArray(tDef.shardIndex) && tDef.shardIndex.length > 0) {
    const hit = tDef.shardIndex.find((s) => rollVal >= s.min && rollVal <= s.max);
    if (hit) return hit.entryName;
  }
  const size = Math.max(1, tDef.shardSize || 500);
  const start = Math.floor((rollVal - 1) / size) * size + 1;
  const end = Math.min(tDef.totalEntries || start + size - 1, start + size - 1);
  return `${tDef.shardPrefix || ''}${start}-${end}${tDef.shardSuffix ?? ']'}`;
}

export async function rollTable(
  compiled: CompiledRuleset,
  store: StoreState,
  tableId: string,
  opts: { fixedRoll?: number; choice?: Record<string, any>; actorId?: string; depth?: number } = {},
  deps: { rng?: Rng; readShard?: (entryName: string) => Promise<any>; shardReadsThisTurn?: { count: number } } = {}
): Promise<{ roll: number; label: string; effectExpr?: string; values?: Record<string, any>; tableId: string; subRoll?: number; subTotal?: number }> {
  const depth = opts.depth || 0;
  if (depth >= LIMITS.maxTableChainDepth) {
    throw new Error(`Table subtableRef chain exceeded maxTableChainDepth (${LIMITS.maxTableChainDepth}).`);
  }
  const tDef = compiled.manifest.tables?.[tableId];
  if (!tDef) throw new Error(`Table '${tableId}' not found.`);

  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  const rng = deps.rng ?? createRng();

  // Check memoization BEFORE rolling or reading any shard
  let memoKey: string | null = null;
  if (tDef.memoizeScope && tDef.memoizeScope !== 'none' && tDef.memoizeKeyExpr) {
    memoKey = `${tableId}:${String(evalExpr(tDef.memoizeKeyExpr, { actor, choice: opts.choice || {}, world: store.world }, { rng }).value ?? '')}`;
    const memoStore = tDef.memoizeScope === 'actor' ? actor?.memoizedRolls : store.memoizedRolls;
    if (memoStore && memoKey in memoStore) {
      return memoStore[memoKey];
    }
  }

  const rollVal =
    typeof opts.fixedRoll === 'number'
      ? opts.fixedRoll
      : Number(evalExpr(tDef.dice || '1d100', { actor, choice: opts.choice || {} }, { rng }).value ?? 1);

  let result: { roll: number; label: string; effectExpr?: string; tableId: string; subRoll?: number; subTotal?: number };

  if (tDef.kind === 'sharded_table') {
    const entryName = resolveShardEntryName(tDef, rollVal);
    const cacheKey = `${compiled.id}:${entryName}`;
    let rows = shardLru.get(cacheKey);
    if (!rows) {
      if (deps.shardReadsThisTurn) {
        if (deps.shardReadsThisTurn.count >= LIMITS.maxShardReadsPerTurn) {
          throw new Error(`Shard reads exceeded maxShardReadsPerTurn (${LIMITS.maxShardReadsPerTurn}).`);
        }
        deps.shardReadsThisTurn.count++;
      }
      const entry = deps.readShard ? await deps.readShard(entryName) : null;
      rows = entry?.text ? parseShardText(entry.text, tDef.shardFormat || 'compact_tsv') : [];
      touchShardCache(cacheKey, rows, store);
    } else {
      touchShardCache(cacheKey, rows, store);
    }
    const hit = rows.find((r) => rollVal >= r.min && rollVal <= r.max) || rows[0];
    result = { roll: rollVal, label: hit?.label || `Entry #${rollVal}`, effectExpr: hit?.effectExpr, tableId };
  } else {
    const parsed = (tDef.entries || []).map((e) => ({ entry: e, ...parseRangeBounds(e.range) }));
    const hit = parsed.find((p) => rollVal >= p.min && rollVal <= p.max)?.entry;
    const resolved = hit ? resolveTableEntrySubOption(hit, rng) : null;
    if (resolved?.subtableRef) {
      return rollTable(compiled, store, resolved.subtableRef, { ...opts, fixedRoll: undefined, depth: depth + 1 }, deps);
    }
    result = {
      roll: rollVal,
      label: resolved?.label || String(rollVal),
      tableId,
      ...(resolved?.values ? { values: resolved.values } : {}),
      ...(resolved?.subRoll !== undefined ? { subRoll: resolved.subRoll, subTotal: resolved.subTotal } : {}),
    };
  }

  if (memoKey) {
    const memoStore = tDef.memoizeScope === 'actor' ? actor?.memoizedRolls : store.memoizedRolls;
    if (memoStore) saveMemoizedRoll(memoStore, memoKey, result);
  }
  return result;
}

export function shuffleDeck(
  compiled: CompiledRuleset,
  store: StoreState,
  deckId: string,
  deps: { rng?: Rng } = {}
): void {
  const dDef = compiled.manifest.decks?.[deckId];
  if (!dDef) throw new Error(`Deck '${deckId}' not found.`);
  const rng = deps.rng ?? createRng();
  const pile = dDef.cards.map((c) => c.id);
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(rng.nextFloat() * (i + 1));
    const tmp = pile[i];
    pile[i] = pile[j];
    pile[j] = tmp;
  }
  store.decks[deckId] = { drawPile: pile, discardPile: [] };
  store.stateRev++;
}

export function drawCard(
  compiled: CompiledRuleset,
  store: StoreState,
  deckId: string,
  opts: { toHand?: string } = {},
  deps: { rng?: Rng } = {}
): any {
  const dDef = compiled.manifest.decks?.[deckId];
  if (!dDef) throw new Error(`Deck '${deckId}' not found.`);
  if (!store.decks[deckId]) {
    store.decks[deckId] = { drawPile: dDef.cards.map((c) => c.id), discardPile: [] };
  }
  const st = store.decks[deckId];
  if (st.drawPile.length === 0) {
    if (dDef.autoReshuffleOnEmpty) {
      shuffleDeck(compiled, store, deckId, deps);
    } else {
      return null;
    }
  }
  const cardId = store.decks[deckId].drawPile.shift()!;
  store.decks[deckId].discardPile.push(cardId);
  const card = dDef.cards.find((c) => c.id === cardId) || { id: cardId, label: cardId };

  if (opts.toHand && store.actors[opts.toHand]) {
    if (!store.actors[opts.toHand].hands[deckId]) store.actors[opts.toHand].hands[deckId] = [];
    store.actors[opts.toHand].hands[deckId].push(card);
  }
  if (Array.isArray(dDef.reshuffleOnCardTags) && Array.isArray(card.tags)) {
    if (card.tags.some((t) => dDef.reshuffleOnCardTags!.includes(t))) {
      shuffleDeck(compiled, store, deckId, deps);
    }
  }
  store.stateRev++;
  return card;
}
