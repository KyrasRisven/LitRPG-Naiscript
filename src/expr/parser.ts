import { LIMITS } from '../core/limits.ts';
import type { AstNode } from '../core/types.ts';

type TokKind = 'num' | 'str' | 'id' | 'op' | 'punc' | 'eof';

interface Tok {
  kind: TokKind;
  val: string;
  pos: number;
}

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    // String literals
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let s = '';
      i++;
      let closed = false;
      while (i < n) {
        const c = src[i++];
        if (c === '\\') {
          if (i >= n) throw new Error(`Unterminated escape at ${i}`);
          const esc = src[i++];
          if (esc === 'n') s += '\n';
          else if (esc === 't') s += '\t';
          else if (esc === 'r') s += '\r';
          else s += esc;
        } else if (c === quote) {
          closed = true;
          break;
        } else {
          s += c;
        }
      }
      if (!closed) throw new Error(`Unterminated string literal at ${i}`);
      toks.push({ kind: 'str', val: s, pos: i });
      continue;
    }
    // Numbers
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < n && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      const start = i;
      while (i < n && src[i] >= '0' && src[i] <= '9') i++;
      if (i < n && src[i] === '.') {
        i++;
        while (i < n && src[i] >= '0' && src[i] <= '9') i++;
      }
      toks.push({ kind: 'num', val: src.slice(start, i), pos: start });
      continue;
    }
    // Identifiers
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$') {
      const start = i;
      i++;
      while (
        i < n &&
        ((src[i] >= 'a' && src[i] <= 'z') ||
          (src[i] >= 'A' && src[i] <= 'Z') ||
          (src[i] >= '0' && src[i] <= '9') ||
          src[i] === '_' ||
          src[i] === '$')
      ) {
        i++;
      }
      toks.push({ kind: 'id', val: src.slice(start, i), pos: start });
      continue;
    }
    // Two-char operators
    const two = src.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '<=' || two === '>=' || two === '&&' || two === '||') {
      toks.push({ kind: 'op', val: two, pos: i });
      i += 2;
      continue;
    }
    if ('+-*/%^<>!='.includes(ch)) {
      toks.push({ kind: 'op', val: ch, pos: i });
      i++;
      continue;
    }
    if ('()[].,?:'.includes(ch)) {
      toks.push({ kind: 'punc', val: ch, pos: i });
      i++;
      continue;
    }
    throw new Error(`Unexpected character '${ch}' at position ${i}`);
  }
  toks.push({ kind: 'eof', val: '', pos: n });
  return toks;
}

function tryParseDiceWord(word: string): AstNode | null {
  // Matches d66, d666, d100, 2d6, 2d20kh1, 4d6kl1, 1d6!, 2d6!>=10
  const low = word.toLowerCase();
  if (low === 'd66') return { type: 'dice_special', kind: 'd66' };
  if (low === 'd666') return { type: 'dice_special', kind: 'd666' };
  const m = /^(\d*)d(\d+)(?:(kh|kl)(\d+))?$/i.exec(word);
  if (!m) return null;
  const count = m[1] ? parseInt(m[1], 10) : 1;
  const sides = parseInt(m[2], 10);
  const keepMode = m[3] || null;
  const keepCount = m[4] ? parseInt(m[4], 10) : null;
  return {
    type: 'dice',
    count: { type: 'num', value: count },
    sides: { type: 'num', value: sides },
    keepMode,
    keepCount,
    explode: false,
    explodeThreshold: null,
  };
}

/**
 * Zero-eval recursive-descent expression & extended dice parser.
 * Enforces LIMITS.maxAstNodes (256).
 */
export function parseExpr(source: string): AstNode {
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('Expression must be a non-empty string.');
  }
  const toks = tokenize(source);
  let idx = 0;
  let nodes = 0;

  function make(node: AstNode): AstNode {
    nodes++;
    if (nodes > LIMITS.maxAstNodes) {
      throw new Error(`Expression exceeds maxAstNodes (${LIMITS.maxAstNodes}).`);
    }
    return node;
  }

  function peek(offset = 0): Tok {
    return toks[Math.min(idx + offset, toks.length - 1)];
  }
  function next(): Tok {
    return toks[idx++];
  }
  function match(kind: TokKind, val?: string): boolean {
    const t = peek();
    if (t.kind === kind && (val === undefined || t.val === val)) {
      idx++;
      return true;
    }
    return false;
  }
  function expect(kind: TokKind, val?: string): Tok {
    const t = peek();
    if (t.kind === kind && (val === undefined || t.val === val)) return next();
    throw new Error(`Expected ${val ?? kind} at ${t.pos}, got '${t.val}'`);
  }

  function maybeAttachDiceSuffix(node: AstNode): AstNode {
    // Handles postfix ! and !>=T on dice or attrDie(...)
    if (peek().kind === 'op' && peek().val === '!' && (node.type === 'dice' || (node.type === 'call' && node.callee.type === 'id' && node.callee.name === 'attrDie'))) {
      next();
      let threshold: number | null = null;
      if (peek().kind === 'op' && peek().val === '>=') {
        next();
        const numTok = expect('num');
        threshold = Number(numTok.val);
      }
      if (node.type === 'dice') {
        node.explode = true;
        node.explodeThreshold = threshold;
        return node;
      }
      return make({ type: 'explode_wrap', expr: node, threshold });
    }
    return node;
  }

  function parseTernary(): AstNode {
    const cond = parseOr();
    if (match('punc', '?')) {
      const cons = parseTernary();
      expect('punc', ':');
      const alt = parseTernary();
      return make({ type: 'ternary', cond, cons, alt });
    }
    return cond;
  }

  function parseOr(): AstNode {
    let left = parseAnd();
    while (match('op', '||')) {
      left = make({ type: 'bin', op: '||', left, right: parseAnd() });
    }
    return left;
  }

  function parseAnd(): AstNode {
    let left = parseEq();
    while (match('op', '&&')) {
      left = make({ type: 'bin', op: '&&', left, right: parseEq() });
    }
    return left;
  }

  function parseEq(): AstNode {
    let left = parseCmp();
    while (peek().kind === 'op' && (peek().val === '==' || peek().val === '!=')) {
      const op = next().val;
      left = make({ type: 'bin', op, left, right: parseCmp() });
    }
    return left;
  }

  function parseCmp(): AstNode {
    let left = parseAdd();
    while (peek().kind === 'op' && ['<', '<=', '>', '>='].includes(peek().val)) {
      const op = next().val;
      left = make({ type: 'bin', op, left, right: parseAdd() });
    }
    return left;
  }

  function parseAdd(): AstNode {
    let left = parseMul();
    while (peek().kind === 'op' && (peek().val === '+' || peek().val === '-')) {
      const op = next().val;
      left = make({ type: 'bin', op, left, right: parseMul() });
    }
    return left;
  }

  function parseMul(): AstNode {
    let left = parseUnary();
    while (peek().kind === 'op' && (peek().val === '*' || peek().val === '/' || peek().val === '%')) {
      const op = next().val;
      left = make({ type: 'bin', op, left, right: parseUnary() });
    }
    return left;
  }

  function parseUnary(): AstNode {
    if (peek().kind === 'op' && (peek().val === '!' || peek().val === '-' || peek().val === '+')) {
      const op = next().val;
      return make({ type: 'unary', op, arg: parseUnary() });
    }
    return parsePow();
  }

  function parsePow(): AstNode {
    const base = parsePostfix();
    if (match('op', '^')) {
      return make({ type: 'bin', op: '^', left: base, right: parseUnary() });
    }
    return base;
  }

  function parsePostfix(): AstNode {
    let node = parsePrimary();
    while (true) {
      if (match('punc', '.')) {
        const idTok = expect('id');
        node = make({ type: 'member', object: node, property: idTok.val });
      } else if (match('punc', '[')) {
        const index = parseTernary();
        expect('punc', ']');
        node = make({ type: 'index', object: node, index });
      } else if (match('punc', '(')) {
        const args: AstNode[] = [];
        if (!match('punc', ')')) {
          do {
            args.push(parseTernary());
          } while (match('punc', ','));
          expect('punc', ')');
        }
        node = make({ type: 'call', callee: node, args });
      } else {
        break;
      }
    }
    return maybeAttachDiceSuffix(node);
  }

  function parsePrimary(): AstNode {
    const t = peek();
    if (t.kind === 'num') {
      // Check for 1d66 / 1d666 or NdS / NdSkhK / NdSklK glued right after number token
      const n2 = peek(1);
      if (t.val === '1' && n2.kind === 'id' && /^(d66|d666)$/i.test(n2.val) && t.pos + t.val.length === n2.pos) {
        next();
        next();
        return make({ type: 'dice_special', kind: n2.val.toLowerCase() });
      }
      if (n2.kind === 'id' && /^d(\d+)(?:(kh|kl)(\d+))?$/i.test(n2.val) && t.pos + t.val.length === n2.pos) {
        next();
        next();
        const dm = /^d(\d+)(?:(kh|kl)(\d+))?$/i.exec(n2.val)!;
        return maybeAttachDiceSuffix(
          make({
            type: 'dice',
            count: { type: 'num', value: Number(t.val) },
            sides: { type: 'num', value: Number(dm[1]) },
            keepMode: dm[2] ? dm[2].toLowerCase() : null,
            keepCount: dm[3] ? Number(dm[3]) : null,
            explode: false,
            explodeThreshold: null,
          })
        );
      }
      next();
      return make({ type: 'num', value: Number(t.val) });
    }
    if (t.kind === 'str') {
      next();
      return make({ type: 'str', value: t.val });
    }
    if (t.kind === 'id') {
      if (t.val === 'true') { next(); return make({ type: 'bool', value: true }); }
      if (t.val === 'false') { next(); return make({ type: 'bool', value: false }); }
      if (t.val === 'null') { next(); return make({ type: 'null', value: null }); }
      if ((t.val === 'd100b' || t.val === 'd100p') && peek(1).kind === 'punc' && peek(1).val === '(') {
        const mode = t.val === 'd100b' ? 'bonus' : 'penalty';
        next();
        next();
        const nExpr = parseTernary();
        expect('punc', ')');
        return make({ type: 'd100bp', mode, arg: nExpr });
      }
      const dNode = tryParseDiceWord(t.val);
      if (dNode) {
        next();
        return maybeAttachDiceSuffix(make(dNode));
      }
      next();
      return make({ type: 'id', name: t.val });
    }
    if (match('punc', '(')) {
      const inner = parseTernary();
      expect('punc', ')');
      // Dynamic dice: (expr)dS or (expr)d(expr)
      const n2 = peek();
      if (n2.kind === 'id' && /^d(\d+)(?:(kh|kl)(\d+))?$/.test(n2.val)) {
        const dm = /^d(\d+)(?:(kh|kl)(\d+))?$/.exec(next().val)!;
        return maybeAttachDiceSuffix(
          make({
            type: 'dice',
            count: inner,
            sides: { type: 'num', value: Number(dm[1]) },
            keepMode: dm[2] || null,
            keepCount: dm[3] ? Number(dm[3]) : null,
            explode: false,
            explodeThreshold: null,
          })
        );
      }
      if (n2.kind === 'id' && n2.val === 'd' && peek(1).kind === 'punc' && peek(1).val === '(') {
        next();
        next();
        const sidesExpr = parseTernary();
        expect('punc', ')');
        return maybeAttachDiceSuffix(
          make({
            type: 'dice',
            count: inner,
            sides: sidesExpr,
            keepMode: null,
            keepCount: null,
            explode: false,
            explodeThreshold: null,
          })
        );
      }
      return inner;
    }
    throw new Error(`Unexpected token '${t.val}' at position ${t.pos}`);
  }

  const ast = parseTernary();
  if (peek().kind !== 'eof') {
    throw new Error(`Unexpected trailing token '${peek().val}' at position ${peek().pos}`);
  }
  return ast;
}
