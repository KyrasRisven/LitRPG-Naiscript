import type { AstNode } from '../core/types.ts';
import { parseExpr } from './parser.ts';

function walk(node: AstNode | undefined, out: Set<string>): void {
  if (!node || typeof node !== 'object') return;
  switch (node.type) {
    case 'id':
      out.add(node.name);
      return;
    case 'member': {
      const parts: string[] = [node.property];
      let cur = node.object;
      while (cur && cur.type === 'member') {
        parts.unshift(cur.property);
        cur = cur.object;
      }
      if (cur && cur.type === 'id') {
        parts.unshift(cur.name);
        out.add(parts.join('.'));
        out.add(cur.name);
      } else {
        walk(node.object, out);
      }
      return;
    }
    case 'call':
      if (
        node.callee?.type === 'id' &&
        node.callee.name === 'biometric' &&
        node.args?.[0]?.type === 'str'
      ) {
        out.add(`biometrics.${node.args[0].value}`);
      }
      walk(node.callee, out);
      for (const a of node.args || []) walk(a, out);
      return;
    case 'bin':
      walk(node.left, out);
      walk(node.right, out);
      return;
    case 'unary':
      walk(node.arg, out);
      return;
    case 'ternary':
      walk(node.cond, out);
      walk(node.cons, out);
      walk(node.alt, out);
      return;
    case 'index':
      walk(node.object, out);
      walk(node.index, out);
      return;
    case 'dice':
      walk(node.count, out);
      walk(node.sides, out);
      return;
    case 'd100bp':
      walk(node.arg, out);
      return;
    case 'explode_wrap':
      walk(node.expr, out);
      return;
    default:
      return;
  }
}

export function extractIdentifiers(ast: AstNode): string[] {
  const out = new Set<string>();
  walk(ast, out);
  return Array.from(out);
}

/**
 * Topologically sorts formula definitions (derivedStats or biometrics).
 * Throws an Error when a circular dependency is detected.
 */
export function topoSortFormulas(
  entries: Array<{ key: string; expr: string }>,
  prefix = 'derived'
): string[] {
  const keys = new Set(entries.map((e) => e.key));
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const e of entries) {
    indeg.set(e.key, 0);
    adj.set(e.key, []);
  }

  for (const e of entries) {
    if (!e.expr || !e.expr.trim()) continue;
    const refs = extractIdentifiers(parseExpr(e.expr));
    const seenDeps = new Set<string>();
    for (const ref of refs) {
      let depKey: string | null = null;
      if (ref.startsWith(`${prefix}.`)) {
        depKey = ref.slice(prefix.length + 1).split('.')[0];
      } else if (ref.startsWith('biometrics.')) {
        depKey = ref.slice('biometrics.'.length).split('.')[0];
      }
      if (depKey && keys.has(depKey) && depKey !== e.key && !seenDeps.has(depKey)) {
        seenDeps.add(depKey);
        adj.get(depKey)!.push(e.key);
        indeg.set(e.key, (indeg.get(e.key) || 0) + 1);
      }
    }
  }

  const queue: string[] = [];
  for (const e of entries) {
    if ((indeg.get(e.key) || 0) === 0) queue.push(e.key);
  }
  const order: string[] = [];
  while (queue.length > 0) {
    const k = queue.shift()!;
    order.push(k);
    for (const nxt of adj.get(k) || []) {
      const nextDeg = (indeg.get(nxt) || 0) - 1;
      indeg.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }

  if (order.length !== entries.length) {
    const cycleKeys = entries.map((e) => e.key).filter((k) => !order.includes(k));
    throw new Error(`Circular dependency detected among formulas: ${cycleKeys.join(', ')}`);
  }
  return order;
}
