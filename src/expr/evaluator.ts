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
    attrDie: (key) => {
      const raw = ctx.attrDieSizes?.[key] ?? ctx.attr?.[key] ?? 6;
      const sides = Math.max(2, Math.min(LIMITS.maxDiceSides, Math.floor(Number(raw))));
      return rng.rollDie(sides);
    },
    hasTrait: (key) => Array.isArray(ctx.actor?.traits) && ctx.actor.traits.includes(key),
    hasCondition: (key) =>
      Array.isArray(ctx.actor?.conditions) && ctx.actor.conditions.some((c: any) => (typeof c === 'string' ? c : c.key) === key),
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
  const v = Number(evalExpr(ast, ctx, { rng }).value ?? 0);
  return { sum: v, rolls: [v], rawRolls: [v] };
}
