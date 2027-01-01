import { LIMITS } from '../core/limits.ts';
import { createRng } from '../core/rng.ts';
import type { AstNode, EvalResult, Rng } from '../core/types.ts';
import { parseExpr } from './parser.ts';

export interface EvalOptions {
  rng?: Rng;
  maxSteps?: number;
  helpers?: Record<string, (...args: any[]) => any>;
}

function toNum(v: any, warnings: string[], label: string): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) {
    warnings.push(`Non-finite numeric value in ${label}; coerced to 0.`);
    return 0;
  }
  return n;
}

function flattenArgs(args: any[]): number[] {
  const out: number[] = [];
  for (const a of args) {
    if (Array.isArray(a)) {
      for (const x of a) out.push(Number(x));
    } else {
      out.push(Number(a));
    }
  }
  return out;
}

function rollStandardDice(
  count: number,
  sides: number,
  keepMode: string | null,
  keepCount: number | null,
  explode: boolean,
  explodeThreshold: number | null,
  rng: Rng,
  warnings: string[]
): { sum: number; rolls: number[]; rawRolls: number[] } {
  const n = Math.floor(count);
  const s = Math.floor(sides);
  if (n < 1 || n > LIMITS.maxDiceCount) {
    warnings.push(`Dice count ${n} out of range (1..${LIMITS.maxDiceCount}); clamped.`);
  }
  const clampedN = Math.max(1, Math.min(LIMITS.maxDiceCount, n));
  const clampedS = Math.max(2, Math.min(LIMITS.maxDiceSides, s));
  const rawRolls: number[] = [];
  let explosions = 0;

  if (explode && explodeThreshold !== null) {
    // Threshold-exploding chain (e.g. Sword World 2.5 2d6!>=10)
    let groupTotal = 0;
    do {
      groupTotal = 0;
      for (let i = 0; i < clampedN; i++) {
        const r = rng.rollDie(clampedS);
        rawRolls.push(r);
        groupTotal += r;
      }
      if (groupTotal >= explodeThreshold && explosions < LIMITS.maxExplosions) {
        explosions++;
      } else {
        break;
      }
    } while (true);
  } else {
    for (let i = 0; i < clampedN; i++) {
      let r = rng.rollDie(clampedS);
      rawRolls.push(r);
      if (explode) {
        while (r === clampedS && explosions < LIMITS.maxExplosions) {
          explosions++;
          r = rng.rollDie(clampedS);
          rawRolls.push(r);
        }
      }
    }
  }

  let kept = [...rawRolls];
  if (keepMode && keepCount !== null && keepCount >= 1 && keepCount < kept.length) {
    kept.sort((a, b) => (keepMode === 'kh' ? b - a : a - b));
    kept = kept.slice(0, keepCount);
  }
  const sum = kept.reduce((a, b) => a + b, 0);
  return { sum, rolls: kept, rawRolls };
}

function rollD100BonusPenalty(mode: 'bonus' | 'penalty', count: number, rng: Rng): number {
  const n = Math.max(0, Math.min(LIMITS.maxBonusPenaltyDice, Math.floor(count)));
  const tensRolls: number[] = [];
  for (let i = 0; i <= n; i++) {
    tensRolls.push((rng.rollDie(10) - 1) * 10);
  }
  const units = rng.rollDie(10) - 1;
  const tens = mode === 'bonus' ? Math.min(...tensRolls) : Math.max(...tensRolls);
  const total = tens + units;
  return total === 0 ? 100 : total;
}

/**
 * Step-counted zero-eval AST evaluator with safe math coercion.
 */
export function evalExpr(
  sourceOrAst: string | AstNode,
  ctx: Record<string, any> = {},
  opts: EvalOptions = {}
): EvalResult {
  const ast = typeof sourceOrAst === 'string' ? parseExpr(sourceOrAst) : sourceOrAst;
  const rng = opts.rng ?? createRng();
  const maxSteps = opts.maxSteps ?? LIMITS.maxEvalStepsPerTurn;
  const warnings: string[] = [];
  let steps = 0;

  function step(): void {
    steps++;
    if (steps > maxSteps) {
      throw new Error(`Evaluation exceeded maxEvalStepsPerTurn (${maxSteps}).`);
    }
  }

  function safeNum(v: any, label: string): number {
    return toNum(v, warnings, label);
  }

  const builtins: Record<string, (...args: any[]) => any> = {
    floor: (x) => Math.floor(safeNum(x, 'floor')),
    ceil: (x) => Math.ceil(safeNum(x, 'ceil')),
    round: (x) => Math.round(safeNum(x, 'round')),
    trunc: (x) => Math.trunc(safeNum(x, 'trunc')),
    abs: (x) => Math.abs(safeNum(x, 'abs')),
    sqrt: (x) => {
      const n = safeNum(x, 'sqrt');
      if (n < 0) {
        warnings.push(`sqrt domain error (${n}); coerced to 0.`);
        return 0;
      }
      return Math.sqrt(n);
    },
    sin: (x) => Math.sin(safeNum(x, 'sin')),
    cos: (x) => Math.cos(safeNum(x, 'cos')),
    tan: (x) => Math.tan(safeNum(x, 'tan')),
    log: (x) => {
      const n = safeNum(x, 'log');
      if (n <= 0) {
        warnings.push(`log domain error (${n}); coerced to 0.`);
        return 0;
      }
      return Math.log(n);
    },
    min: (...args) => {
      const vals = flattenArgs(args).filter((n) => Number.isFinite(n));
      return vals.length ? Math.min(...vals) : 0;
    },
    max: (...args) => {
      const vals = flattenArgs(args).filter((n) => Number.isFinite(n));
      return vals.length ? Math.max(...vals) : 0;
    },
    clamp: (x, lo, hi) => Math.min(safeNum(hi, 'clamp'), Math.max(safeNum(lo, 'clamp'), safeNum(x, 'clamp'))),
    shiftToward: (val, target, delta) => {
      const v = safeNum(val, 'shiftToward');
      const t = safeNum(target, 'shiftToward');
      const d = Math.abs(safeNum(delta, 'shiftToward'));
      if (v < t) return Math.min(t, v + d);
      if (v > t) return Math.max(t, v - d);
      return v;
    },
    roll: (exprStr) => {
      if (typeof exprStr !== 'string') return safeNum(exprStr, 'roll');
      const sub = evalExpr(exprStr, ctx, { rng, maxSteps: maxSteps - steps, helpers: opts.helpers });
      steps += sub.steps;
      warnings.push(...sub.warnings);
      return sub.value;
    },
    mod: (key) => {
      if (ctx.mod && typeof ctx.mod === 'object' && key in ctx.mod) return ctx.mod[key];
      return 0;
    },
    setting: (key, fallback = undefined) => {
      if (ctx.settings && typeof ctx.settings === 'object' && key in ctx.settings) {
        return ctx.settings[key];
      }
      return fallback;
    },
    attrDie: (key) => {
      const raw = ctx.attrDieSizes?.[key] ?? ctx.attr?.[key] ?? 6;
      const sides = Math.max(2, Math.min(LIMITS.maxDiceSides, Math.floor(Number(raw))));
      return rng.rollDie(sides);
    },
    hasTrait: (key) => Array.isArray(ctx.actor?.traits) && ctx.actor.traits.includes(key),
    hasCondition: (key) =>
      Array.isArray(ctx.actor?.conditions) && ctx.actor.conditions.some((c: any) => (typeof c === 'string' ? c : c.key) === key),
    hasRestraint: (key) => {
      const hasActive = Array.isArray(ctx.actor?.activeRestraints) && (
        key ? ctx.actor.activeRestraints.some((r: any) => r?.key === key) : ctx.actor.activeRestraints.length > 0
      );
      if (hasActive) return true;
      return Array.isArray(ctx.actor?.inventory) && ctx.actor.inventory.some((i: any) =>
        Boolean(i?.equipped && i?.bound && (!key || i.key === key))
      );
    },
    hasCapability: (cap) => {
      if (ctx.capabilities instanceof Set) return ctx.capabilities.has(cap);
      if (Array.isArray(ctx.capabilities)) return ctx.capabilities.includes(cap);
      return true;
    },
    biometric: (key) => ctx.biometrics?.[key] ?? ctx.actor?.biometrics?.[key] ?? 0,
    ...(opts.helpers || {}),
  };

  function run(node: AstNode): any {
    step();
    switch (node.type) {
      case 'num':
      case 'str':
      case 'bool':
      case 'null':
        return node.value;
      case 'id':
        return node.name in ctx ? ctx[node.name] : undefined;
      case 'member': {
        const obj = run(node.object);
        if (
          node.property === 'max' &&
          typeof obj === 'number' &&
          node.object?.type === 'member' &&
          node.object.object?.type === 'id' &&
          node.object.object.name === 'res'
        ) {
          const rKey = node.object.property;
          return ctx.resMax?.[rKey] ?? ctx.actor?.resMax?.[rKey] ?? obj;
        }
        if (obj == null) return undefined;
        return obj[node.property];
      }
      case 'index': {
        const obj = run(node.object);
        const key = run(node.index);
        if (obj == null) return undefined;
        return obj[key];
      }
      case 'unary': {
        const v = run(node.arg);
        if (node.op === '!') return !v;
        if (node.op === '-') return -safeNum(v, 'unary -');
        if (node.op === '+') return +safeNum(v, 'unary +');
        return 0;
      }
      case 'bin': {
        if (node.op === '&&') return run(node.left) ? run(node.right) : false;
        if (node.op === '||') return run(node.left) ? true : Boolean(run(node.right));
        const l = run(node.left);
        const r = run(node.right);
        switch (node.op) {
          case '+':
            if (typeof l === 'string' || typeof r === 'string') return String(l ?? '') + String(r ?? '');
            return safeNum(l + r, '+');
          case '-': return safeNum(safeNum(l, '-') - safeNum(r, '-'), '-');
          case '*': return safeNum(safeNum(l, '*') * safeNum(r, '*'), '*');
          case '/': {
            const denom = safeNum(r, '/');
            if (denom === 0) {
              warnings.push('Division by zero; coerced to 0.');
              return 0;
            }
            return safeNum(safeNum(l, '/') / denom, '/');
          }
          case '%': {
            const denom = safeNum(r, '%');
            if (denom === 0) {
              warnings.push('Modulo by zero; coerced to 0.');
              return 0;
            }
            return safeNum(safeNum(l, '%') % denom, '%');
          }
          case '^': return safeNum(Math.pow(safeNum(l, '^'), safeNum(r, '^')), '^');
          case '==': return l === r || l == r; // eslint-disable-line eqeqeq
          case '!=': return !(l === r || l == r); // eslint-disable-line eqeqeq
          case '<': return l < r;
          case '<=': return l <= r;
          case '>': return l > r;
          case '>=': return l >= r;
          default: return 0;
        }
      }
      case 'ternary':
        return run(node.cond) ? run(node.cons) : run(node.alt);
      case 'dice_special':
        if (node.kind === 'd66') return rng.rollDie(6) * 10 + rng.rollDie(6);
        if (node.kind === 'd666') return rng.rollDie(6) * 100 + rng.rollDie(6) * 10 + rng.rollDie(6);
        return 0;
      case 'd100bp':
        return rollD100BonusPenalty(node.mode, safeNum(run(node.arg), 'd100bp'), rng);
      case 'dice': {
        const count = safeNum(run(node.count), 'dice count');
        const sides = safeNum(run(node.sides), 'dice sides');
        return rollStandardDice(count, sides, node.keepMode, node.keepCount, node.explode, node.explodeThreshold, rng, warnings).sum;
      }
      case 'explode_wrap': {
        if (
          node.expr?.type === 'call' &&
          node.expr.callee?.type === 'id' &&
          node.expr.callee.name === 'attrDie' &&
          node.expr.args?.length >= 1
        ) {
          const key = String(run(node.expr.args[0]) ?? '');
          const raw = ctx.attrDieSizes?.[key] ?? ctx.attr?.[key] ?? 6;
          const sides = Math.max(2, Math.min(LIMITS.maxDiceSides, Math.floor(Number(raw))));
          return rollStandardDice(1, sides, undefined, undefined, true, node.threshold, rng, warnings).sum;
        }
        if (node.expr?.type === 'dice') {
          const count = safeNum(run(node.expr.count), 'dice count');
          const sides = safeNum(run(node.expr.sides), 'dice sides');
          return rollStandardDice(count, sides, node.expr.keepMode, node.expr.keepCount, true, node.threshold ?? node.expr.explodeThreshold, rng, warnings).sum;
        }
        const base = safeNum(run(node.expr), 'explode');
        return base;
      }
      case 'call': {
        const args = node.args.map((a: AstNode) => run(a));
        if (node.callee.type === 'member') {
          const obj = run(node.callee.object);
          const fn = obj?.[node.callee.property];
          if (typeof fn === 'function') return fn.apply(obj, args);
          return undefined;
        }
        if (node.callee.type === 'id') {
          const fn = opts.helpers?.[node.callee.name] ?? builtins[node.callee.name];
          if (typeof fn === 'function') return fn(...args);
        }
        warnings.push(`Unknown function call ignored.`);
        return undefined;
      }
      default:
        return undefined;
    }
  }

  const value = run(ast);
  return { value, warnings, steps };
}

/**
 * Helper used by resolution/dice engines that need individual die rolls alongside the sum.
 */
export function rollDiceChannel(
  diceExpr: string,
  ctx: Record<string, any>,
  rng: Rng
): { sum: number; rolls: number[]; rawRolls: number[] } {
  const ast = parseExpr(diceExpr);
  if (ast.type === 'dice') {
    const cRes = evalExpr(ast.count, ctx, { rng });
    const sRes = evalExpr(ast.sides, ctx, { rng });
    return rollStandardDice(
      Number(cRes.value),
      Number(sRes.value),
      ast.keepMode,
      ast.keepCount,
      ast.explode,
      ast.explodeThreshold,
      rng,
      []
    );
  }
  if (ast.type === 'explode_wrap') {
    if (
      ast.expr?.type === 'call' &&
      ast.expr.callee?.type === 'id' &&
      ast.expr.callee.name === 'attrDie' &&
      ast.expr.args?.length >= 1
    ) {
      const kRes = evalExpr(ast.expr.args[0], ctx, { rng });
      const key = String(kRes.value ?? '');
      const raw = ctx.attrDieSizes?.[key] ?? ctx.attr?.[key] ?? 6;
      const sides = Math.max(2, Math.min(LIMITS.maxDiceSides, Math.floor(Number(raw))));
      return rollStandardDice(1, sides, undefined, undefined, true, ast.threshold, rng, []);
    }
    if (ast.expr?.type === 'dice') {
      const cRes = evalExpr(ast.expr.count, ctx, { rng });
      const sRes = evalExpr(ast.expr.sides, ctx, { rng });
      return rollStandardDice(
        Number(cRes.value),
        Number(sRes.value),
        ast.expr.keepMode,
        ast.expr.keepCount,
        true,
        ast.threshold ?? ast.expr.explodeThreshold,
        rng,
        []
      );
    }
  }
  const v = Number(evalExpr(ast, ctx, { rng }).value ?? 0);
  return { sum: v, rolls: [v], rawRolls: [v] };
}

function nodeHasDice(node: AstNode | undefined): boolean {
  if (!node || typeof node !== 'object') return false;
  switch (node.type) {
    case 'dice':
    case 'dice_special':
    case 'd100bp':
    case 'explode_wrap':
      return true;
    case 'unary':
      return nodeHasDice(node.arg);
    case 'bin':
      return nodeHasDice(node.left) || nodeHasDice(node.right);
    case 'ternary':
      return nodeHasDice(node.cond) || nodeHasDice(node.cons) || nodeHasDice(node.alt);
    case 'member':
      return nodeHasDice(node.object);
    case 'index':
      return nodeHasDice(node.object) || nodeHasDice(node.index);
    case 'call':
      if (node.callee?.type === 'id' && (node.callee.name === 'attrDie' || node.callee.name === 'roll')) {
        return true;
      }
      return nodeHasDice(node.callee) || (Array.isArray(node.args) && node.args.some((a: AstNode) => nodeHasDice(a)));
    default:
      return false;
  }
}

/**
 * Computes exact numeric interval bounds [min, max] for an expression / dice AST.
 */
export function evalExprBounds(
  sourceOrAst: string | AstNode,
  ctx: Record<string, any> = {}
): { min: number; max: number; hasDice: boolean } {
  const ast = typeof sourceOrAst === 'string' ? parseExpr(sourceOrAst) : sourceOrAst;

  function toBound(v: any): { min: number; max: number; hasDice: boolean } {
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) return { min: 0, max: 0, hasDice: false };
    return { min: n, max: n, hasDice: false };
  }

  function normRange(min: number, max: number, hasDice: boolean): { min: number; max: number; hasDice: boolean } {
    const lo = Number.isFinite(min) ? min : 0;
    const hi = Number.isFinite(max) ? max : 0;
    return lo <= hi ? { min: lo, max: hi, hasDice } : { min: hi, max: lo, hasDice };
  }

  function walk(node: AstNode): { min: number; max: number; hasDice: boolean } {
    switch (node.type) {
      case 'num':
        return toBound(node.value);
      case 'bool':
        return toBound(node.value ? 1 : 0);
      case 'null':
      case 'str':
        return { min: 0, max: 0, hasDice: false };
      case 'id':
      case 'member':
      case 'index': {
        if (!nodeHasDice(node)) {
          return toBound(evalExpr(node, ctx).value);
        }
        return { min: 0, max: 0, hasDice: true };
      }
      case 'dice_special': {
        if (node.kind === 'd66') return { min: 11, max: 66, hasDice: true };
        if (node.kind === 'd666') return { min: 111, max: 666, hasDice: true };
        return { min: 1, max: 6, hasDice: true };
      }
      case 'd100bp':
        return { min: 1, max: 100, hasDice: true };
      case 'explode_wrap': {
        const inner = walk(node.expr);
        return normRange(inner.min, inner.max * (LIMITS.maxExplosions + 1), true);
      }
      case 'dice': {
        const cb = walk(node.count);
        const sb = walk(node.sides);
        const cMin = Math.max(1, Math.min(LIMITS.maxDiceCount, Math.floor(cb.min)));
        const cMax = Math.max(1, Math.min(LIMITS.maxDiceCount, Math.floor(cb.max)));
        const sMin = Math.max(2, Math.min(LIMITS.maxDiceSides, Math.floor(sb.min)));
        const sMax = Math.max(2, Math.min(LIMITS.maxDiceSides, Math.floor(sb.max)));
        const hasKeep = Boolean(node.keepMode && node.keepCount !== null && node.keepCount >= 1);
        const kMin = hasKeep ? Math.min(cMin, node.keepCount) : cMin;
        const kMax = hasKeep ? Math.min(cMax, node.keepCount) : cMax;
        if (node.explode) {
          const maxRolls = node.explodeThreshold !== null
            ? cMax * (LIMITS.maxExplosions + 1)
            : cMax + LIMITS.maxExplosions;
          const keptMax = hasKeep ? Math.min(maxRolls, node.keepCount) : maxRolls;
          return normRange(kMin, keptMax * sMax, true);
        }
        return normRange(kMin, kMax * sMax, true);
      }
      case 'unary': {
        const a = walk(node.arg);
        if (node.op === '-') return normRange(-a.max, -a.min, a.hasDice);
        if (node.op === '+') return a;
        if (node.op === '!') return { min: 0, max: 1, hasDice: a.hasDice };
        return a;
      }
      case 'bin': {
        const l = walk(node.left);
        const r = walk(node.right);
        const hd = l.hasDice || r.hasDice;
        switch (node.op) {
          case '+':
            return normRange(l.min + r.min, l.max + r.max, hd);
          case '-':
            return normRange(l.min - r.max, l.max - r.min, hd);
          case '*': {
            const p = [l.min * r.min, l.min * r.max, l.max * r.min, l.max * r.max];
            return normRange(Math.min(...p), Math.max(...p), hd);
          }
          case '/': {
            if (r.min <= 0 && r.max >= 0) {
              const vals: number[] = [];
              if (r.min < 0) vals.push(l.min / r.min, l.max / r.min);
              if (r.max > 0) vals.push(l.min / r.max, l.max / r.max);
              if (vals.length === 0) return { min: 0, max: 0, hasDice: hd };
              return normRange(Math.min(...vals), Math.max(...vals), hd);
            }
            const q = [l.min / r.min, l.min / r.max, l.max / r.min, l.max / r.max].filter(Number.isFinite);
            if (q.length === 0) return { min: 0, max: 0, hasDice: hd };
            return normRange(Math.min(...q), Math.max(...q), hd);
          }
          case '%': {
            if (r.min === r.max && r.min > 0) {
              const d = r.min;
              if (l.min >= 0 && l.max - l.min < d && Math.floor(l.min / d) === Math.floor(l.max / d)) {
                return normRange(l.min % d, l.max % d, hd);
              }
              return normRange(l.min >= 0 ? 0 : -(d - 1), d - 1, hd);
            }
            return normRange(0, Math.max(0, Math.abs(r.max) - 1), hd);
          }
          case '^': {
            const pw = [Math.pow(l.min, r.min), Math.pow(l.min, r.max), Math.pow(l.max, r.min), Math.pow(l.max, r.max)].filter(Number.isFinite);
            if (pw.length === 0) return { min: 0, max: 0, hasDice: hd };
            return normRange(Math.min(...pw), Math.max(...pw), hd);
          }
          case '==':
          case '!=':
          case '<':
          case '<=':
          case '>':
          case '>=':
          case '&&':
          case '||':
            return { min: 0, max: 1, hasDice: hd };
          default:
            return { min: 0, max: 0, hasDice: hd };
        }
      }
      case 'ternary': {
        if (!nodeHasDice(node.cond)) {
          const condVal = Boolean(evalExpr(node.cond, ctx).value);
          return walk(condVal ? node.cons : node.alt);
        }
        const a = walk(node.cons);
        const b = walk(node.alt);
        return normRange(Math.min(a.min, b.min), Math.max(a.max, b.max), true);
      }
      case 'call': {
        const name = node.callee?.type === 'id' ? node.callee.name : '';
        if (name === 'roll' && node.args?.length === 1 && node.args[0].type === 'str') {
          const sub = evalExprBounds(node.args[0].value, ctx);
          return normRange(sub.min, sub.max, true);
        }
        if (name === 'attrDie' && node.args?.length === 1 && node.args[0].type === 'str') {
          const key = node.args[0].value;
          const raw = ctx.attrDieSizes?.[key] ?? ctx.attr?.[key] ?? 6;
          const sides = Math.max(2, Math.min(LIMITS.maxDiceSides, Math.floor(Number(raw))));
          return { min: 1, max: sides, hasDice: true };
        }
        if (name === 'mod' && node.args?.length === 1 && node.args[0].type === 'str') {
          const key = node.args[0].value;
          return toBound(ctx.mod && typeof ctx.mod === 'object' && key in ctx.mod ? ctx.mod[key] : 0);
        }
        const argBounds = (node.args || []).map((a: AstNode) => walk(a));
        const hd = argBounds.some((b: { hasDice: boolean }) => b.hasDice);
        if (name === 'floor' && argBounds.length === 1) return normRange(Math.floor(argBounds[0].min), Math.floor(argBounds[0].max), hd);
        if (name === 'ceil' && argBounds.length === 1) return normRange(Math.ceil(argBounds[0].min), Math.ceil(argBounds[0].max), hd);
        if (name === 'round' && argBounds.length === 1) return normRange(Math.round(argBounds[0].min), Math.round(argBounds[0].max), hd);
        if (name === 'trunc' && argBounds.length === 1) return normRange(Math.trunc(argBounds[0].min), Math.trunc(argBounds[0].max), hd);
        if (name === 'abs' && argBounds.length === 1) {
          const b = argBounds[0];
          const lo = b.min <= 0 && b.max >= 0 ? 0 : Math.min(Math.abs(b.min), Math.abs(b.max));
          const hi = Math.max(Math.abs(b.min), Math.abs(b.max));
          return normRange(lo, hi, hd);
        }
        if (name === 'sqrt' && argBounds.length === 1) {
          const b = argBounds[0];
          return normRange(b.min < 0 ? 0 : Math.sqrt(b.min), b.max < 0 ? 0 : Math.sqrt(b.max), hd);
        }
        if (name === 'min' && argBounds.length > 0) {
          return normRange(
            Math.min(...argBounds.map((b: { min: number }) => b.min)),
            Math.min(...argBounds.map((b: { max: number }) => b.max)),
            hd
          );
        }
        if (name === 'max' && argBounds.length > 0) {
          return normRange(
            Math.max(...argBounds.map((b: { min: number }) => b.min)),
            Math.max(...argBounds.map((b: { max: number }) => b.max)),
            hd
          );
        }
        if (name === 'clamp' && argBounds.length === 3) {
          const [x, lo, hi] = argBounds;
          return normRange(
            Math.min(hi.min, Math.max(lo.min, x.min)),
            Math.min(hi.max, Math.max(lo.max, x.max)),
            hd
          );
        }
        if (!hd) {
          return toBound(evalExpr(node, ctx).value);
        }
        return { min: 0, max: 0, hasDice: true };
      }
      default:
        return { min: 0, max: 0, hasDice: false };
    }
  }

  return walk(ast);
}
