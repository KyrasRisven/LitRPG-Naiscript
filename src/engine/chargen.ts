import { LIMITS } from '../core/limits.ts';
import { createRng } from '../core/rng.ts';
import type {
  ActorRuntimeState,
  ChargenManualFieldPrompt,
  ChargenStepDef,
  CompiledRuleset,
  Rng,
  StoreState,
  TableDef,
} from '../core/types.ts';
import { evalExpr, evalExprBounds } from '../expr/evaluator.ts';
import {
  findClassDef,
  getClassesForRole,
  getEffectiveAttributes,
  getEffectiveDerivedStats,
  getEffectiveResources,
  recalcActorResources,
  rollActorBehaviorHint,
} from '../manifest/rolesClasses.ts';
import { executeHookActions } from './hooks.ts';
import { resolveMatrixCellSubOption, resolveTableEntrySubOption, rollTable } from './tablesDecks.ts';

export interface ChargenStepResult {
  stepId: string;
  label: string;
  summary: string;
  skipped?: boolean;
}

export interface ChargenOpts {
  role?: string;
  choices?: Record<string, any>;
  ageYears?: number;
  rng?: Rng;
  readShard?: (entryName: string) => Promise<any>;
}

export interface ChargenWizardOption {
  label: string;
  value: any;
  hasSubtable?: boolean;
  subtableRef?: string;
}

export interface ChargenStepPrompt {
  stepId: string;
  label: string;
  kind: ChargenStepDef['kind'];
  options: ChargenWizardOption[];
  manualFields: ChargenManualFieldPrompt[];
  pickCount: number;
  pickIndex: number;
  pickLabel?: string;
  picks: any[];
  pickLabels: string[];
  activeSubtable?: { parentLabel: string; tableId: string; tableLabel: string };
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

function findSubOptionMatch(
  subOptions: any[] | undefined,
  norm: string,
  parentValues?: Record<string, number | string>,
  parentSubtableRef?: string
): { label: string; values?: Record<string, number | string>; subtableRef?: string; subOptions?: any[] } | null {
  if (!Array.isArray(subOptions)) return null;
  for (const sub of subOptions) {
    const lbl = String(sub?.label || '');
    const mergedValues = sub.values ? { ...(parentValues || {}), ...sub.values } : parentValues;
    const subRef = sub.subtableRef ?? parentSubtableRef;
    if (lbl.toLowerCase() === norm || lbl.toLowerCase().startsWith(norm)) {
      return { label: lbl, values: mergedValues, subtableRef: subRef, subOptions: sub.subOptions };
    }
    const nested = findSubOptionMatch(sub.subOptions, norm, mergedValues, subRef);
    if (nested) return nested;
  }
  return null;
}

function findOptionSubtableRef(
  tDef: TableDef | undefined,
  choiceStr: string
): { label: string; subtableRef: string } | null {
  if (!tDef || !Array.isArray(tDef.entries)) return null;
  const norm = choiceStr.trim().toLowerCase();
  if (!norm) return null;
  for (const e of tDef.entries) {
    const subHit = findSubOptionMatch(e.subOptions, norm, e.values, e.subtableRef);
    if (subHit) {
      if (subHit.subtableRef) return { label: subHit.label, subtableRef: subHit.subtableRef };
      return null;
    }
    const lblLow = String(e.label || '').trim().toLowerCase();
    if (lblLow === norm) {
      if (e.subtableRef) return { label: e.label, subtableRef: e.subtableRef };
      return null;
    }
  }
  return null;
}

function resolveTableChoiceChain(
  compiled: CompiledRuleset,
  tDef: TableDef,
  rawChoice: string | undefined,
  rng: Rng,
  depth = 0
): { label: string; values?: Record<string, number | string> } | null {
  if (depth >= LIMITS.maxTableChainDepth) return null;
  const tables = compiled.manifest.tables || {};
  const choiceStr = typeof rawChoice === 'string' ? rawChoice.trim() : '';
  const sepIdx = choiceStr.indexOf(': ');
  const parentChoice = sepIdx > 0 ? choiceStr.slice(0, sepIdx).trim() : (choiceStr || undefined);
  const subChoice = sepIdx > 0 ? choiceStr.slice(sepIdx + 2).trim() : undefined;

  const entry = pickInlineTableEntry(tDef, rng, parentChoice);
  if (!entry) return null;

  if (entry.subtableRef && tables[entry.subtableRef]) {
    const subDef = tables[entry.subtableRef];
    if (subDef.kind === 'matrix_2d') {
      const cell = subChoice && subChoice.trim() ? subChoice.trim() : rollMatrixCell(subDef, rng);
      if (cell) {
        return {
          label: entry.values?.replaceParentLabel ? cell : `${entry.label}: ${cell}`,
          values: entry.values,
        };
      }
    } else {
      const subRes = resolveTableChoiceChain(compiled, subDef, subChoice, rng, depth + 1);
      if (subRes) {
        return {
          label: entry.values?.replaceParentLabel ? subRes.label : `${entry.label}: ${subRes.label}`,
          values: { ...(entry.values || {}), ...(subRes.values || {}) },
        };
      }
    }
  }
  return { label: entry.label, values: entry.values };
}

function pickInlineTableEntry(
  tDef: TableDef,
  rng: Rng,
  choiceLabel?: string
): { label: string; values?: Record<string, number | string>; subtableRef?: string } | null {
  const entries = tDef.entries || [];
  if (entries.length === 0) return null;

  if (typeof choiceLabel === 'string' && choiceLabel.trim()) {
    const norm = choiceLabel.trim().toLowerCase();
    for (const e of entries) {
      const subHit = findSubOptionMatch(e.subOptions, norm, e.values, e.subtableRef);
      if (subHit) {
        const res = resolveTableEntrySubOption(subHit, rng);
        return { label: res.label, values: res.values, subtableRef: res.subtableRef };
      }
    }
    const hit = entries.find(
      (e) =>
        e.label.toLowerCase() === norm ||
        e.label.toLowerCase().startsWith(norm)
    );
    if (hit) {
      const res = resolveTableEntrySubOption(hit, rng);
      return { label: res.label, values: res.values, subtableRef: res.subtableRef };
    }
  }

  let rollVal = 1;
  if (tDef.dice) {
    rollVal = Number(evalExpr(tDef.dice, {}, { rng }).value ?? 1);
  } else {
    rollVal = rng.rollDie(entries.length);
  }

  const parsed = entries.map((e) => ({ entry: e, ...parseRangeBounds(e.range) }));
  parsed.sort((a, b) => a.min - b.min);
  const hit =
    parsed.find((p) => rollVal >= p.min && rollVal <= p.max) ||
    (rollVal < parsed[0].min ? parsed[0] : parsed[parsed.length - 1]);
  const res = resolveTableEntrySubOption(hit.entry, rng);
  return {
    label: res.label,
    values: res.values,
    subtableRef: res.subtableRef,
  };
}

function rollMatrixCell(tDef: TableDef, rng: Rng): string {
  const rows = tDef.rows || [];
  const cols = tDef.cols || [];
  const cells = tDef.cells || [];
  if (!rows.length || !cols.length || !cells.length) return '';
  const r = rng.rollDie(rows.length) - 1;
  const c = rng.rollDie(cols.length) - 1;
  const raw = String(cells[Math.min(r, cells.length - 1)]?.[Math.min(c, (cells[r]?.length || 1) - 1)] ?? '');
  return resolveMatrixCellSubOption(tDef, raw, rng);
}

function getHighestAttrKey(compiled: CompiledRuleset, actor: ActorRuntimeState): string {
  const attrs = compiled.manifest.attributes || [];
  let bestKey = attrs[0]?.key || '';
  let bestVal = -Infinity;
  for (const a of attrs) {
    const v = actor.attr[a.key] ?? a.defaultValue;
    if (v > bestVal) {
      bestVal = v;
      bestKey = a.key;
    }
  }
  return bestKey;
}

function applyPointBuy(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  cfg: Record<string, any>,
  choice?: any
): string {
  const attrs = compiled.manifest.attributes || [];
  const base = Number(cfg.base ?? 8);
  const maxBuy = Number(cfg.maxBuy ?? 15);
  let budget = Number(cfg.points ?? 27);
  const costTable: Record<string, number> | undefined = cfg.costTable;

  const costOf = (val: number): number => {
    if (costTable && String(val) in costTable) return Number(costTable[String(val)]);
    return Math.max(0, val - base);
  };

  for (const a of attrs) actor.attr[a.key] = Math.max(a.min, Math.min(a.max, base));

  if (choice && typeof choice === 'object' && !Array.isArray(choice)) {
    let spent = 0;
    for (const a of attrs) {
      const target = Number(choice[a.key] ?? base);
      const clamped = Math.max(base, Math.min(maxBuy, Math.min(a.max, Math.floor(target))));
      const c = costOf(clamped);
      if (spent + c <= budget) {
        actor.attr[a.key] = clamped;
        spent += c;
      }
    }
    return `point_buy (${spent}/${budget} pts)`;
  }

  // Auto-distribute prioritizing primaryAttr
  const primary = String(actor.flags?.primaryAttr || '');
  const order = [...attrs].sort((a, b) => (a.key === primary ? -1 : b.key === primary ? 1 : 0));
  let spent = 0;
  let progressed = true;
  while (progressed && spent < budget) {
    progressed = false;
    for (const a of order) {
      const cur = actor.attr[a.key];
      if (cur >= maxBuy || cur >= a.max) continue;
      const stepCost = costOf(cur + 1) - costOf(cur);
      if (spent + stepCost <= budget) {
        actor.attr[a.key] = cur + 1;
        spent += stepCost;
        progressed = true;
      }
    }
  }
  return `point_buy (${spent}/${budget} pts)`;
}

function applyStandardArray(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  arr: number[]
): string {
  const attrs = compiled.manifest.attributes || [];
  const sorted = [...arr].map(Number).sort((a, b) => b - a);
  const primary = String(actor.flags?.primaryAttr || '');
  const order = [...attrs].sort((a, b) => (a.key === primary ? -1 : b.key === primary ? 1 : 0));
  for (let i = 0; i < order.length; i++) {
    const a = order[i];
    const val = sorted[i] ?? a.defaultValue;
    actor.attr[a.key] = Math.max(a.min, Math.min(a.max, val));
  }
  return `standard_array (${order.map((a) => `${a.shortLabel || a.key}=${actor.attr[a.key]}`).join(', ')})`;
}

function pushTraitWithPolicy(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  trait: string,
  rng: Rng
): void {
  if (!trait) return;
  const maxCount = compiled.manifest.collections?.traits?.maxCount;
  const policy = compiled.manifest.collections?.traits?.overflowPolicy || 'reject';
  if (typeof maxCount === 'number' && maxCount > 0 && actor.traits.length >= maxCount) {
    if (policy === 'evict_random') {
      const idx = rng.rollDie(actor.traits.length) - 1;
      actor.traits.splice(idx, 1);
    } else {
      return;
    }
  }
  if (!actor.traits.includes(trait)) {
    actor.traits.push(trait);
  }
}

function finalizeActor(compiled: CompiledRuleset, actor: ActorRuntimeState, rng: Rng): string {
  recalcActorResources(compiled, actor, { resetToStart: true, rng });
  actor.flags.chargenComplete = true;
  return `finalized (${Object.entries(actor.res).map(([k, v]) => `${k}=${v}`).join(', ')})`;
}

function pickInlineTableEntryByRoll(
  tDef: TableDef,
  rollVal: number,
  rng: Rng
): { label: string; values?: Record<string, number | string>; subtableRef?: string } | null {
  const entries = tDef.entries || [];
  if (entries.length === 0) return null;
  const parsed = entries.map((e) => ({ entry: e, ...parseRangeBounds(e.range) }));
  parsed.sort((a, b) => a.min - b.min);
  const hit =
    parsed.find((p) => rollVal >= p.min && rollVal <= p.max) ||
    (rollVal < parsed[0].min ? parsed[0] : parsed[parsed.length - 1]);
  const res = resolveTableEntrySubOption(hit.entry, rng);
  return {
    label: res.label,
    values: res.values,
    subtableRef: res.subtableRef,
  };
}

function resolveChargenRollFlagExpr(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  step: ChargenStepDef
): string | undefined {
  const cfg = step.config || {};
  const flagKey = String(cfg.flagKey || step.id);
  const exprFromFlag =
    cfg.exprFromFlag && typeof actor.flags[cfg.exprFromFlag] === 'string'
      ? String(actor.flags[cfg.exprFromFlag])
      : undefined;
  let classExpr: string | undefined;
  for (const name of actor.archetypes || []) {
    const cls = findClassDef(compiled, name);
    if (cls?.flagRolls?.[flagKey]) {
      classExpr = cls.flagRolls[flagKey];
      break;
    }
  }
  return (
    exprFromFlag ||
    classExpr ||
    cfg.roleExprMap?.[actor.role] ||
    (typeof cfg.expr === 'string' ? cfg.expr : undefined)
  );
}

function resolveChargenTableId(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  step: ChargenStepDef,
  pickIndex = 0
): string | undefined {
  const cfg = step.config || {};
  const multi = cfg.roleMultiTableMap?.[actor.role];
  if (Array.isArray(multi) && multi.length > 0) {
    const slot = multi[Math.min(Math.max(0, pickIndex), multi.length - 1)];
    if (slot?.tableId) return slot.tableId;
  }
  if (cfg.perArchetype && cfg.archetypeTableMap && Array.isArray(actor.archetypes) && actor.archetypes.length > 0) {
    const archName = String(actor.archetypes[Math.min(Math.max(0, pickIndex), actor.archetypes.length - 1)] || '');
    const matchKey = Object.keys(cfg.archetypeTableMap).find((k) => k.toLowerCase() === archName.toLowerCase());
    if (matchKey) return cfg.archetypeTableMap[matchKey];
  }
  let tableId: string | undefined = cfg.roleTableMap?.[actor.role];
  if (!tableId && cfg.highestAttrTableMap) {
    const bestAttr = getHighestAttrKey(compiled, actor);
    tableId = cfg.highestAttrTableMap[bestAttr];
  }
  if (!tableId) tableId = cfg.tableId;
  return tableId;
}

function resolveChargenStepCount(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  step: ChargenStepDef,
  rng?: Rng
): number {
  const cfg = step.config || {};
  const m = compiled.manifest;
  if (step.kind === 'pick_or_roll_archetypes') {
    return Math.max(
      0,
      Number(
        cfg.roleCountMap?.[actor.role] ??
          m.roles?.[actor.role]?.classCount ??
          cfg.count ??
          m.collections?.archetypes?.count ??
          1
      )
    );
  }
  if (step.kind === 'roll_table') {
    const multi = cfg.roleMultiTableMap?.[actor.role];
    if (Array.isArray(multi) && multi.length > 0) return multi.length;
    let count = Math.max(0, Number(cfg.roleCountMap?.[actor.role] ?? cfg.count ?? 1));
    if (cfg.bonusCountWhenExpr) {
      const bonusOk = Boolean(
        evalExpr(cfg.bonusCountWhenExpr, { actor, attr: actor.attr, res: actor.res }, { rng }).value
      );
      if (bonusOk) count += Number(cfg.bonusCount ?? 1);
    }
    return count;
  }
  if (step.kind === 'pick_skills') return Math.max(0, Number(cfg.count ?? 2));
  if (step.kind === 'pick_spells') return Math.max(0, Number(cfg.count ?? 3));
  return 1;
}

function resolveChargenAttrExpr(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  step: ChargenStepDef,
  attrKey: string
): string | undefined {
  const cfg = step.config || {};
  const roleDef = compiled.manifest.roles?.[actor.role];
  let expr: string | undefined;
  if (roleDef?.statRollExpr) {
    expr =
      typeof roleDef.statRollExpr === 'string'
        ? roleDef.statRollExpr
        : roleDef.statRollExpr[attrKey];
  }
  if (!expr) expr = cfg.attrExprs?.[attrKey] || cfg.expr;
  return expr;
}

function getMatrixRollCell(tDef: TableDef, rollVal: number, rng: Rng): string {
  const rows = tDef.rows || [];
  const cols = tDef.cols || [];
  const cells = tDef.cells || [];
  if (!rows.length || !cols.length || !cells.length) return '';
  const rDigit = Math.floor(rollVal / 10);
  const cDigit = rollVal % 10;
  const rIdx = Math.max(0, Math.min(rows.length - 1, rDigit - 1));
  const cIdx = Math.max(0, Math.min(cols.length - 1, cDigit - 1));
  const raw = String(cells[Math.min(rIdx, cells.length - 1)]?.[Math.min(cIdx, (cells[rIdx]?.length || 1) - 1)] ?? '');
  return resolveMatrixCellSubOption(tDef, raw, rng);
}

/**
 * Returns manual numeric input fields bounded strictly to each step's min/max possible dice roll.
 */
export function getChargenManualFields(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState | undefined,
  step: ChargenStepDef
): ChargenManualFieldPrompt[] {
  if (!actor) return [];
  const cfg = step.config || {};
  const m = compiled.manifest;
  if (cfg.allowManualInput === false) return [];

  if (step.kind === 'roll_attributes') {
    const roleDef = m.roles?.[actor.role];
    const hasRoleObj = Boolean(roleDef?.statRollExpr && typeof roleDef.statRollExpr === 'object');
    const allowOverflow = Boolean(cfg.allowRoleOverflow || hasRoleObj);
    const out: ChargenManualFieldPrompt[] = [];
    for (const a of m.attributes || []) {
      const expr = resolveChargenAttrExpr(compiled, actor, step, a.key);
      if (!expr) continue;
      const b = evalExprBounds(expr, { actor, attr: actor.attr, res: actor.res });
      let min = Math.max(a.min, Math.floor(b.min));
      let max = Math.floor(b.max);
      if (!allowOverflow) max = Math.min(a.max, max);
      if (typeof cfg.manualMin === 'number') min = Math.max(min, Math.floor(cfg.manualMin));
      if (typeof cfg.manualMax === 'number') max = Math.min(max, Math.floor(cfg.manualMax));
      if (min > max) max = min;
      out.push({
        key: a.key,
        label: a.shortLabel || a.label,
        expr,
        min,
        max,
        fixed: min === max,
        placeholder: `${min}-${max}`,
      });
    }
    return out;
  }

  if (step.kind === 'point_buy') {
    const base = Number(cfg.base ?? 8);
    const maxBuy = Number(cfg.maxBuy ?? 15);
    return (m.attributes || []).map((a) => {
      const min = Math.max(a.min, Math.floor(base));
      const max = Math.min(a.max, Math.floor(maxBuy));
      return {
        key: a.key,
        label: a.shortLabel || a.label,
        min,
        max: Math.max(min, max),
        fixed: min === max,
        placeholder: `${min}-${max}`,
      };
    });
  }

  if (step.kind === 'roll_flag') {
    const flagKey = String(cfg.flagKey || step.id);
    const expr = resolveChargenRollFlagExpr(compiled, actor, step);
    if (!expr) return [];
    const b = evalExprBounds(expr, { actor, attr: actor.attr, res: actor.res });
    let min = Math.floor(b.min);
    let max = Math.floor(b.max);
    if (typeof cfg.min === 'number') min = Math.max(min, Math.floor(cfg.min));
    if (typeof cfg.max === 'number') max = Math.min(max, Math.floor(cfg.max));
    if (typeof cfg.manualMin === 'number') min = Math.max(min, Math.floor(cfg.manualMin));
    if (typeof cfg.manualMax === 'number') max = Math.min(max, Math.floor(cfg.manualMax));
    if (min > max) max = min;
    const label = flagKey.charAt(0).toUpperCase() + flagKey.slice(1);
    return [{
      key: flagKey,
      label,
      expr,
      min,
      max,
      fixed: min === max,
      placeholder: `${min}-${max}`,
    }];
  }

  if (step.kind === 'roll_biometrics') {
    const out: ChargenManualFieldPrompt[] = [];
    for (const bio of m.anatomy?.biometrics || []) {
      if (!bio.rollOrFormulaExpr) continue;
      const b = evalExprBounds(bio.rollOrFormulaExpr, { actor, attr: actor.attr, biometrics: actor.biometrics });
      if (!b.hasDice) continue;
      const min = Math.floor(b.min);
      const max = Math.max(min, Math.floor(b.max));
      out.push({
        key: bio.key,
        label: bio.label || bio.key,
        expr: bio.rollOrFormulaExpr,
        min,
        max,
        fixed: min === max,
        placeholder: `${min}-${max}`,
      });
    }
    return out;
  }

  if (step.kind === 'loop_age_years') {
    const min = typeof cfg.min === 'number' ? Math.max(0, Math.floor(cfg.min)) : 0;
    const max = Math.min(
      LIMITS.maxChargenLoopIterations,
      typeof cfg.max === 'number' ? Math.floor(cfg.max) : LIMITS.maxChargenLoopIterations
    );
    return [{
      key: 'years',
      label: 'Years',
      min,
      max: Math.max(min, max),
      fixed: min === max,
      placeholder: `${min}-${Math.max(min, max)}`,
    }];
  }

  if (step.kind === 'roll_table' && cfg.allowManualRoll === true) {
    const tableId = resolveChargenTableId(compiled, actor, step);
    const tDef = tableId ? m.tables?.[tableId] : undefined;
    if (tDef?.dice) {
      const b = evalExprBounds(tDef.dice, { actor, attr: actor.attr, res: actor.res });
      const min = Math.floor(b.min);
      const max = Math.max(min, Math.floor(b.max));
      return [{
        key: 'roll',
        label: `Roll (${tDef.dice})`,
        expr: tDef.dice,
        min,
        max,
        fixed: min === max,
        placeholder: `${min}-${max}`,
      }];
    }
  }

  return [];
}

export function validateChargenManualValues(
  fields: ChargenManualFieldPrompt[],
  rawDraft: Record<string, any> | undefined,
  step?: ChargenStepDef
): { ok: boolean; values: Record<string, number>; providedCount: number; error?: string } {
  const draft = rawDraft || {};
  const values: Record<string, number> = {};
  let providedCount = 0;

  for (const f of fields) {
    const raw = draft[f.key];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    const s = String(raw).trim();
    const n = Number(s);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      return {
        ok: false,
        values,
        providedCount,
        error: `${f.label} must be a whole number (${f.min}–${f.max}).`,
      };
    }
    if (n < f.min || n > f.max) {
      return {
        ok: false,
        values,
        providedCount,
        error: `${f.label} must be between ${f.min} and ${f.max} (got ${n}).`,
      };
    }
    values[f.key] = n;
    providedCount++;
  }

  if (providedCount === 0) {
    return {
      ok: false,
      values,
      providedCount,
      error: 'Enter at least one number or click Roll / Next.',
    };
  }

  if (step?.kind === 'point_buy') {
    const cfg = step.config || {};
    const base = Number(cfg.base ?? 8);
    const budget = Number(cfg.points ?? 27);
    const costTable: Record<string, number> | undefined = cfg.costTable;
    const costOf = (val: number): number => {
      if (costTable && String(val) in costTable) return Number(costTable[String(val)]);
      return Math.max(0, val - base);
    };
    let spent = 0;
    for (const val of Object.values(values)) spent += costOf(val);
    if (spent > budget) {
      return {
        ok: false,
        values,
        providedCount,
        error: `Point Buy exceeded budget (${spent}/${budget} pts).`,
      };
    }
  }

  return { ok: true, values, providedCount };
}

function shouldSkipStep(step: ChargenStepDef, actor: ActorRuntimeState): boolean {
  const cfg = step.config || {};
  if (Array.isArray(cfg.onlyRoles) && !cfg.onlyRoles.includes(actor.role)) return true;
  if (Array.isArray(cfg.skipRoles) && cfg.skipRoles.includes(actor.role)) return true;
  if (typeof cfg.when === 'string' && cfg.when.trim()) {
    const ok = Boolean(
      evalExpr(
        cfg.when,
        { actor, self: actor, attr: actor.attr, res: actor.res, flags: actor.flags || {} },
        {
          helpers: {
            hasArchetype: (targetObj: any, name: string) =>
              Array.isArray(targetObj?.archetypes) &&
              targetObj.archetypes.some((a: any) => String(a || '').trim().toLowerCase() === String(name || '').trim().toLowerCase()),
          },
        }
      ).value
    );
    if (!ok) return true;
  }
  return false;
}

export async function applyChargenStep(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  step: ChargenStepDef,
  opts: {
    choice?: any;
    role?: string;
    ageYears?: number;
    rng?: Rng;
    readShard?: (entryName: string) => Promise<any>;
  } = {}
): Promise<ChargenStepResult> {
  const rng = opts.rng ?? createRng();
  const actor = store.actors[actorId];
  if (!actor) return { stepId: step.id, label: step.label, summary: 'No actor', skipped: true };
  if (shouldSkipStep(step, actor)) {
    return { stepId: step.id, label: step.label, summary: 'Skipped for role', skipped: true };
  }

  const cfg = step.config || {};
  const m = compiled.manifest;

  switch (step.kind) {
    case 'pick_role': {
      const roles = Array.isArray(cfg.roles) ? cfg.roles : Object.keys(m.roles || {});
      const chosen = String(opts.choice || opts.role || cfg.default || roles[0] || 'pc');
      actor.role = chosen;
      if (cfg.resetActor !== false) {
        actor.archetypes = [];
        actor.archetypeLevels = {};
        actor.archetypeXp = {};
        actor.traits = [];
        actor.skillState = {};
        actor.inventory = (m.roles?.[chosen]?.defaultInventory || []).map((item) => ({ ...item }));
        actor.conditions = [];
        actor.activeRestraints = [];
        actor.flags = {};
      }
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: `Role: ${chosen}` };
    }

    case 'roll_attributes': {
      const mode = typeof opts.choice === 'string' ? opts.choice : cfg.mode || 'roll';
      if (mode === 'standard_array' && Array.isArray(cfg.standardArray)) {
        const s = applyStandardArray(compiled, actor, cfg.standardArray);
        store.stateRev++;
        return { stepId: step.id, label: step.label, summary: s };
      }
      if (mode === 'point_buy') {
        const s = applyPointBuy(compiled, actor, cfg);
        store.stateRev++;
        return { stepId: step.id, label: step.label, summary: s };
      }

      const manualMap =
        opts.choice && typeof opts.choice === 'object' && !Array.isArray(opts.choice)
          ? (opts.choice as Record<string, any>)
          : null;
      const roleDef = m.roles?.[actor.role];
      const hasRoleObj = Boolean(roleDef?.statRollExpr && typeof roleDef.statRollExpr === 'object');
      const allowOverflow = Boolean(cfg.allowRoleOverflow || hasRoleObj);
      const fieldBounds = new Map(
        getChargenManualFields(compiled, actor, step).map((f) => [f.key, f])
      );

      for (const a of m.attributes || []) {
        const rawManual = manualMap?.[a.key];
        const hasManual =
          rawManual !== undefined && rawManual !== null && String(rawManual).trim() !== '';
        const manualNum = hasManual ? Number(rawManual) : NaN;
        if (Number.isFinite(manualNum)) {
          const fb = fieldBounds.get(a.key);
          let val = Math.floor(manualNum);
          if (fb) {
            val = Math.max(fb.min, Math.min(fb.max, val));
          } else {
            val = Math.max(a.min, val);
            if (!allowOverflow) val = Math.min(a.max, val);
          }
          actor.attr[a.key] = val;
          continue;
        }

        const expr = resolveChargenAttrExpr(compiled, actor, step, a.key);
        let val = expr
          ? Number(evalExpr(expr, { actor, attr: actor.attr }, { rng }).value ?? a.defaultValue)
          : a.defaultValue;
        val = Math.max(a.min, Math.floor(val));
        if (!allowOverflow) val = Math.min(a.max, val);
        actor.attr[a.key] = val;
      }
      store.stateRev++;
      return {
        stepId: step.id,
        label: step.label,
        summary: (m.attributes || []).map((a) => `${a.shortLabel || a.key}=${actor.attr[a.key]}`).join(', '),
      };
    }

    case 'point_buy': {
      const s = applyPointBuy(compiled, actor, cfg, opts.choice);
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: s };
    }

    case 'pick_or_roll_archetypes': {
      const tableId = cfg.roleTableMap?.[actor.role] || cfg.tableId;
      const count = Number(
        cfg.roleCountMap?.[actor.role] ?? m.roles?.[actor.role]?.classCount ?? cfg.count ?? m.collections?.archetypes?.count ?? 1
      );
      const roleClasses = getClassesForRole(compiled, actor.role);
      const useDirectClasses = Boolean(cfg.useClasses) || (!tableId && roleClasses.length > 0);
      if (count <= 0) {
        return { stepId: step.id, label: step.label, summary: 'No classes for role', skipped: true };
      }

      const allowDup = m.collections?.archetypes?.allowDuplicates !== false;
      const choices: string[] = Array.isArray(opts.choice)
        ? opts.choice.map(String)
        : typeof opts.choice === 'string'
          ? [opts.choice]
          : [];
      const attrKeys = new Set((m.attributes || []).map((a) => a.key));
      const attrMin = new Map((m.attributes || []).map((a) => [a.key, a.min]));
      const picked: string[] = [];

      if (useDirectClasses && roleClasses.length > 0) {
        for (let i = 0; i < count; i++) {
          let cls = choices[i] ? roleClasses.find((c) => c.key.toLowerCase() === choices[i].toLowerCase() || c.label.toLowerCase() === choices[i].toLowerCase()) : undefined;
          if (!cls) {
            const pool = allowDup ? roleClasses : roleClasses.filter((c) => !picked.includes(c.label));
            const srcPool = pool.length > 0 ? pool : roleClasses;
            cls = srcPool[rng.rollDie(srcPool.length) - 1];
          }
          picked.push(cls.label);
          actor.archetypes.push(cls.label);
          actor.archetypeLevels[cls.label] = 1;
          if (cls.statMods) {
            for (const [k, v] of Object.entries(cls.statMods)) {
              if (attrKeys.has(k) && typeof v === 'number') {
                actor.attr[k] = Math.max(attrMin.get(k) ?? 0, (actor.attr[k] ?? 0) + v);
              }
            }
          }
          if (cls.primaryAttrs?.length) actor.flags.primaryAttr = cls.primaryAttrs[0];
          if (typeof cls.hitDie === 'number') actor.flags.hitDie = cls.hitDie;
          if (cls.flagRolls) {
            for (const [fk, fExpr] of Object.entries(cls.flagRolls)) {
              if (typeof fExpr === 'string' && fExpr.trim()) {
                actor.flags[`${fk}Expr`] = fExpr;
              }
            }
          }
          for (const itm of cls.startingItems || []) {
            const k = String(itm.key || itm.name || 'item');
            if (!actor.inventory.some((x) => x.key === k)) actor.inventory.push({ ...itm });
          }
          const clsSkillPts = cls.startingSkillPts ?? m.skills?.defaultStartingPts ?? 2;
          for (const sk of cls.startingSkills || []) {
            if (!actor.skillState[sk]) actor.skillState[sk] = { pts: clsSkillPts };
          }
        }
        store.stateRev++;
        return { stepId: step.id, label: step.label, summary: picked.join(' / ') };
      }

      if (!tableId || !m.tables?.[tableId]) {
        return { stepId: step.id, label: step.label, summary: 'No archetype table', skipped: true };
      }
      const tDef = m.tables[tableId];

      for (let i = 0; i < count; i++) {
        let entry = pickInlineTableEntry(tDef, rng, choices[i]);
        if (!entry) break;
        if (!allowDup && picked.includes(entry.label) && (tDef.entries?.length || 0) > picked.length) {
          const fallback = (tDef.entries || []).find((e) => !picked.includes(e.label));
          if (fallback) entry = { label: fallback.label, values: fallback.values, subtableRef: fallback.subtableRef };
        }
        picked.push(entry.label);
        actor.archetypes.push(entry.label);
        actor.archetypeLevels[entry.label] = 1;
        if (entry.values) {
          for (const [k, v] of Object.entries(entry.values)) {
            if (attrKeys.has(k) && typeof v === 'number') {
              const min = attrMin.get(k) ?? 0;
              actor.attr[k] = Math.max(min, (actor.attr[k] ?? 0) + v);
            } else {
              actor.flags[k] = v;
            }
          }
        }
        const matchedCls = findClassDef(compiled, entry.label);
        if (matchedCls) {
          if (matchedCls.primaryAttrs?.length && !actor.flags.primaryAttr) actor.flags.primaryAttr = matchedCls.primaryAttrs[0];
          if (typeof matchedCls.hitDie === 'number' && !actor.flags.hitDie) actor.flags.hitDie = matchedCls.hitDie;
          if (matchedCls.flagRolls) {
            for (const [fk, fExpr] of Object.entries(matchedCls.flagRolls)) {
              if (typeof fExpr === 'string' && fExpr.trim() && !actor.flags[`${fk}Expr`]) {
                actor.flags[`${fk}Expr`] = fExpr;
              }
            }
          }
          for (const itm of matchedCls.startingItems || []) {
            const k = String(itm.key || itm.name || 'item');
            if (!actor.inventory.some((x) => x.key === k)) actor.inventory.push({ ...itm });
          }
          const matchedSkillPts = matchedCls.startingSkillPts ?? m.skills?.defaultStartingPts ?? 2;
          for (const sk of matchedCls.startingSkills || []) {
            if (!actor.skillState[sk]) actor.skillState[sk] = { pts: matchedSkillPts };
          }
        }
      }
      if (
        actor.flags.aiBehaviorHint === undefined ||
        picked.some((lbl) => (findClassDef(compiled, lbl)?.aiBehaviorHints?.length || 0) > 0)
      ) {
        rollActorBehaviorHint(compiled, actor, { rng });
      }
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: picked.join(' / ') };
    }

    case 'roll_table': {
      const baseTableId = resolveChargenTableId(compiled, actor, step, 0);
      if (!baseTableId || !m.tables?.[baseTableId]) {
        return { stepId: step.id, label: step.label, summary: 'No table', skipped: true };
      }

      const count = resolveChargenStepCount(compiled, actor, step, rng);
      const manualRollObj =
        opts.choice && typeof opts.choice === 'object' && !Array.isArray(opts.choice) && 'roll' in opts.choice
          ? (opts.choice as { roll?: any })
          : null;
      const choices: string[] = Array.isArray(opts.choice)
        ? opts.choice.map(String)
        : typeof opts.choice === 'string'
          ? [opts.choice]
          : [];
      const attrKeys = new Set((m.attributes || []).map((a) => a.key));
      const attrMin = new Map((m.attributes || []).map((a) => [a.key, a.min]));
      const results: string[] = [];

      for (let i = 0; i < count; i++) {
        const tableId = resolveChargenTableId(compiled, actor, step, i) || baseTableId;
        const tDef = m.tables?.[tableId];
        if (!tDef) continue;
        let label = '';
        const useManualRoll =
          i === 0 &&
          manualRollObj &&
          manualRollObj.roll !== undefined &&
          manualRollObj.roll !== null &&
          String(manualRollObj.roll).trim() !== '' &&
          Number.isFinite(Number(manualRollObj.roll));
        if (tDef.kind === 'matrix_2d') {
          if (useManualRoll) {
            const b = tDef.dice ? evalExprBounds(tDef.dice, { actor, attr: actor.attr, res: actor.res }) : { min: 11, max: 66 };
            const clampedRoll = Math.max(Math.floor(b.min), Math.min(Math.floor(b.max), Math.floor(Number(manualRollObj!.roll))));
            label = getMatrixRollCell(tDef, clampedRoll, rng);
          } else {
            label = choices[i] || rollMatrixCell(tDef, rng);
          }
        } else if (tDef.kind === 'sharded_table') {
          const rolled = await rollTable(compiled, store, tableId, { actorId }, { rng, readShard: opts.readShard });
          label = rolled.label;
        } else {
          let entry: { label: string; values?: Record<string, number | string> } | null = null;
          if (useManualRoll) {
            const b = tDef.dice ? evalExprBounds(tDef.dice, { actor, attr: actor.attr, res: actor.res }) : { min: 1, max: Math.max(1, tDef.entries?.length || 1) };
            const clampedRoll = Math.max(Math.floor(b.min), Math.min(Math.floor(b.max), Math.floor(Number(manualRollObj!.roll))));
            const byRoll = pickInlineTableEntryByRoll(tDef, clampedRoll, rng);
            if (byRoll) {
              if (byRoll.subtableRef && m.tables?.[byRoll.subtableRef]) {
                const subDef = m.tables[byRoll.subtableRef];
                if (subDef.kind === 'matrix_2d') {
                  const cell = rollMatrixCell(subDef, rng);
                  entry = { label: byRoll.values?.replaceParentLabel ? cell : `${byRoll.label}: ${cell}`, values: byRoll.values };
                } else {
                  const sub = resolveTableChoiceChain(compiled, subDef, undefined, rng, 1);
                  entry = sub
                    ? { label: byRoll.values?.replaceParentLabel ? sub.label : `${byRoll.label}: ${sub.label}`, values: { ...(byRoll.values || {}), ...(sub.values || {}) } }
                    : { label: byRoll.label, values: byRoll.values };
                }
              } else {
                entry = { label: byRoll.label, values: byRoll.values };
              }
            }
          } else {
            let tries = 0;
            do {
              entry = resolveTableChoiceChain(compiled, tDef, choices[i], rng, 0);
              tries++;
            } while (cfg.dedupe && !choices[i] && entry && results.includes(entry.label) && tries < 10);
          }
          if (!entry) break;
          label = entry.label;
          if (entry.values) {
            for (const [k, v] of Object.entries(entry.values)) {
              if (cfg.applyAttrMods && attrKeys.has(k) && typeof v === 'number') {
                const min = attrMin.get(k) ?? 0;
                actor.attr[k] = Math.max(min, (actor.attr[k] ?? 0) + v);
              } else if (k === 'trait' && typeof v === 'string') {
                pushTraitWithPolicy(compiled, actor, v, rng);
              } else if (k !== 'replaceParentLabel' && !attrKeys.has(k)) {
                actor.flags[k] = v;
              }
            }
          }
        }
        if (label) results.push(label);
      }

      if (cfg.target === 'traits') {
        for (const r of results) pushTraitWithPolicy(compiled, actor, r, rng);
      } else {
        const key = String(cfg.flagKey || step.id);
        actor.flags[key] = count > 1 || cfg.asArray ? results : results[0] || '';
      }
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: results.join(', ') };
    }

    case 'roll_flag': {
      const flagKey = String(cfg.flagKey || step.id);
      const expr = resolveChargenRollFlagExpr(compiled, actor, step);
      const fields = getChargenManualFields(compiled, actor, step);
      const fb = fields[0];
      const min = fb ? fb.min : (typeof cfg.min === 'number' ? cfg.min : undefined);
      const max = fb ? fb.max : (typeof cfg.max === 'number' ? cfg.max : undefined);
      const rawChoice =
        opts.choice && typeof opts.choice === 'object' && !Array.isArray(opts.choice)
          ? (opts.choice as Record<string, any>)[flagKey]
          : opts.choice;
      const explicitChoice =
        rawChoice !== undefined && rawChoice !== null && String(rawChoice).trim() !== ''
          ? Number(rawChoice)
          : NaN;
      if (Number.isFinite(explicitChoice)) {
        let val = Math.floor(explicitChoice);
        if (min !== undefined) val = Math.max(min, val);
        if (max !== undefined) val = Math.min(max, val);
        actor.flags[flagKey] = val;
        if (expr) actor.flags[`${flagKey}Expr`] = expr;
        store.stateRev++;
        return { stepId: step.id, label: step.label, summary: `${flagKey} = ${val}` };
      }

      if (!expr) {
        return { stepId: step.id, label: step.label, summary: `No expression for ${flagKey}`, skipped: true };
      }
      let val = Math.floor(Number(evalExpr(expr, { actor, attr: actor.attr, res: actor.res }, { rng }).value ?? 0));
      if (min !== undefined) val = Math.max(min, val);
      if (max !== undefined) val = Math.min(max, val);
      actor.flags[flagKey] = val;
      actor.flags[`${flagKey}Expr`] = expr;
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: `${flagKey} = ${val} (${expr})` };
    }

    case 'pick_skills': {
      const skillDefs = m.skills?.skills || {};
      const pool: string[] = Array.isArray(cfg.pool) ? cfg.pool : Object.keys(skillDefs);
      const count = Number(cfg.count ?? 2);
      if (pool.length === 0 || count <= 0) {
        return { stepId: step.id, label: step.label, summary: 'No skills', skipped: true };
      }

      let picked: string[] = [];
      if (Array.isArray(opts.choice)) {
        picked = opts.choice.map(String).slice(0, count);
      } else if (typeof opts.choice === 'string' && opts.choice.trim()) {
        picked = [opts.choice.trim()];
      }
      if (picked.length < count) {
        const ranked = [...pool]
          .filter((k) => !picked.includes(k))
          .sort((a, b) => {
            const attrA = skillDefs[a]?.relatedAttrs?.[0]?.attr || '';
            const attrB = skillDefs[b]?.relatedAttrs?.[0]?.attr || '';
            return (actor.attr[attrB] ?? 0) - (actor.attr[attrA] ?? 0);
          });
        while (picked.length < count && ranked.length > 0) {
          picked.push(ranked.shift()!);
        }
      }
      const pts = Number(cfg.initialPts ?? 2);
      for (const sk of picked) {
        if (!actor.skillState[sk]) actor.skillState[sk] = { pts };
      }
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: picked.join(', ') };
    }

    case 'pick_spells': {
      const firstArch = actor.archetypes[0] || '';
      const pool: string[] =
        cfg.archetypePools?.[firstArch] || (Array.isArray(cfg.pool) ? cfg.pool : []);
      if (pool.length === 0) {
        return { stepId: step.id, label: step.label, summary: 'Non-caster', skipped: true };
      }
      const count = Number(cfg.count ?? 3);
      let picked: string[] = Array.isArray(opts.choice)
        ? opts.choice.map(String).slice(0, count)
        : typeof opts.choice === 'string'
          ? [opts.choice]
          : pool.slice(0, count);
      actor.flags.spells = picked;
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: picked.join(', ') };
    }

    case 'grant_items': {
      const firstArch = actor.archetypes[0] || '';
      const items: Array<Record<string, any>> =
        cfg.roleItems?.[actor.role] ||
        cfg.archetypeItems?.[firstArch] ||
        (Array.isArray(cfg.items) ? cfg.items : []);
      const added: string[] = [];
      for (const itm of items) {
        const clone = { ...itm };
        const key = String(clone.key || clone.name || 'item');
        if (!actor.inventory.some((x) => x.key === key)) {
          actor.inventory.push(clone);
          added.push(String(clone.name || key));
        }
      }
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: added.join(', ') || 'None' };
    }

    case 'loop_age_years': {
      const rawYears =
        opts.choice && typeof opts.choice === 'object' && !Array.isArray(opts.choice) && 'years' in opts.choice
          ? Number((opts.choice as Record<string, any>).years)
          : opts.choice !== undefined && opts.choice !== null && String(opts.choice).trim() !== ''
            ? Number(opts.choice)
            : NaN;
      const chosenYears = Number.isFinite(rawYears) ? rawYears : opts.ageYears;
      const years = Math.min(
        LIMITS.maxChargenLoopIterations,
        Math.max(0, Math.floor(chosenYears ?? Number(cfg.years ?? 0)))
      );
      let events = 0;
      const rolledLabels: string[] = [];
      for (let y = 0; y < years; y++) {
        if (cfg.yearlyTableId && m.tables?.[cfg.yearlyTableId]) {
          const hit = !step.chanceExpr || Boolean(evalExpr(step.chanceExpr, { actor, attr: actor.attr, year: y }, { rng }).value);
          if (hit) {
            const picked = pickInlineTableEntry(m.tables[cfg.yearlyTableId], rng);
            events++;
            if (picked?.label) rolledLabels.push(picked.label);
            const matchedEntry = picked
              ? (m.tables[cfg.yearlyTableId].entries || []).find(
                  (e) => e.label === picked.label || (Array.isArray(e.subOptions) && e.subOptions.some((so) => `${e.label}: ${so.label}` === picked.label || so.label === picked.label))
                )
              : undefined;
            if (matchedEntry && Array.isArray((matchedEntry as any).effects) && (matchedEntry as any).effects.length > 0) {
              executeHookActions(
                compiled,
                store,
                (matchedEntry as any).effects,
                { actor, self: actor, attr: actor.attr, year: y },
                { rng }
              );
            }
          }
        }
      }
      if (rolledLabels.length > 0) {
        const existing = Array.isArray(actor.flags.ageEvents) ? actor.flags.ageEvents : [];
        actor.flags.ageEvents = [...existing, ...rolledLabels];
      }
      store.stateRev++;
      const labelBit = rolledLabels.length
        ? `: ${rolledLabels.slice(0, 4).join(', ')}${rolledLabels.length > 4 ? ', ...' : ''}`
        : '';
      return { stepId: step.id, label: step.label, summary: `${years} years (${events} events${labelBit})` };
    }

    case 'roll_biometrics': {
      if (m.anatomy?.biometrics) {
        const manualBio =
          opts.choice && typeof opts.choice === 'object' && !Array.isArray(opts.choice)
            ? (opts.choice as Record<string, any>)
            : null;
        const fieldBounds = new Map(
          getChargenManualFields(compiled, actor, step).map((f) => [f.key, f])
        );
        const bioMap = new Map(m.anatomy.biometrics.map((b) => [b.key, b]));
        for (const k of compiled.biometricOrder) {
          const b = bioMap.get(k);
          if (!b) continue;
          const rawManual = manualBio?.[b.key];
          if (rawManual !== undefined && rawManual !== null && String(rawManual).trim() !== '' && Number.isFinite(Number(rawManual))) {
            const fb = fieldBounds.get(b.key);
            let val = Math.floor(Number(rawManual));
            if (fb) val = Math.max(fb.min, Math.min(fb.max, val));
            actor.biometrics[b.key] = val;
            continue;
          }
          actor.biometrics[b.key] = Number(
            evalExpr(b.rollOrFormulaExpr, { actor, attr: actor.attr, biometrics: actor.biometrics }, { rng }).value ?? 0
          );
        }
      }
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: 'Biometrics rolled' };
    }

    case 'finalize': {
      const s = finalizeActor(compiled, actor, rng);
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: s };
    }

    default:
      return { stepId: step.id, label: step.label, summary: 'Unknown step', skipped: true };
  }
}

export async function runChargen(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  opts: ChargenOpts = {}
): Promise<{ stepsRun: string[]; summary: string[] }> {
  const rng = opts.rng ?? createRng();
  const stepsRun: string[] = [];
  const summary: string[] = [];
  const actor = store.actors[actorId];
  if (!actor) return { stepsRun, summary };

  if (opts.role) {
    actor.role = opts.role;
  }

  for (const step of compiled.manifest.chargen || []) {
    const choice = opts.choices ? opts.choices[step.id] : undefined;
    const res = await applyChargenStep(compiled, store, actorId, step, {
      choice,
      role: opts.role,
      ageYears: opts.ageYears,
      rng,
      readShard: opts.readShard,
    });
    stepsRun.push(res.stepId);
    if (!res.skipped) summary.push(`${res.label}: ${res.summary}`);
  }
  store.stateRev++;
  return { stepsRun, summary };
}

function pushExpandedTableEntries(
  entries: any[],
  options: ChargenWizardOption[],
  seen?: Set<string>,
  parentSubtableRef?: string
): void {
  const visit = (item: any, inheritedSubRef?: string) => {
    const subRef = item?.subtableRef ?? inheritedSubRef;
    if (Array.isArray(item?.subOptions) && item.subOptions.length > 0) {
      for (const sub of item.subOptions) visit(sub, subRef);
      return;
    }
    const lbl = String(item?.label || '').trim();
    if (!lbl) return;
    if (seen) {
      const low = lbl.toLowerCase();
      if (seen.has(low)) return;
      seen.add(low);
    }
    options.push({
      label: lbl,
      value: lbl,
      ...(subRef ? { hasSubtable: true, subtableRef: subRef } : {}),
    });
  };
  for (const e of entries) visit(e, parentSubtableRef);
}

export function getChargenStepOptions(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  step: ChargenStepDef
): ChargenStepPrompt {
  const actor = store.actors[actorId];
  const cfg = step.config || {};
  const m = compiled.manifest;
  const options: ChargenWizardOption[] = [];

  if (step.kind === 'pick_role') {
    const roles: string[] = Array.isArray(cfg.roles) ? cfg.roles : Object.keys(m.roles || {});
    for (const rk of roles) {
      options.push({ label: m.roles?.[rk]?.label || rk, value: rk });
    }
  } else if (step.kind === 'roll_attributes') {
    const methods: string[] = Array.isArray(cfg.methods) ? cfg.methods : ['roll'];
    const labels: Record<string, string> = {
      standard_array: 'Standard Array',
      roll_4d6kh3: 'Roll 4d6kh3',
      point_buy: `Point Buy (${cfg.points ?? 27})`,
      roll: 'Roll Dice',
      ...(cfg.methodLabels || {}),
    };
    for (const meth of methods) {
      options.push({ label: labels[meth] || meth, value: meth });
    }
  } else if (step.kind === 'pick_or_roll_archetypes') {
    const tableId = (actor && cfg.roleTableMap?.[actor.role]) || cfg.tableId;
    const tDef = tableId ? m.tables?.[tableId] : undefined;
    if (tDef?.entries?.length) {
      pushExpandedTableEntries(tDef.entries, options);
    } else if (actor) {
      for (const c of getClassesForRole(compiled, actor.role)) {
        options.push({ label: c.label, value: c.key });
      }
    }
  } else if (step.kind === 'roll_table' && actor) {
    const pdCur = store.ui.pendingDecision;
    const curPickIdx =
      pdCur?.kind === 'chargen' && pdCur.actorId === actorId && Array.isArray(pdCur.picks)
        ? pdCur.picks.length
        : 0;
    const tableId = resolveChargenTableId(compiled, actor, step, curPickIdx);
    const tDef = tableId ? m.tables?.[tableId] : undefined;
    if (tDef?.kind === 'list_1d' && Array.isArray(tDef.entries)) {
      pushExpandedTableEntries(tDef.entries, options);
    } else if (tDef?.kind === 'matrix_2d' && Array.isArray(tDef.cells)) {
      const seen = new Set<string>();
      for (const row of tDef.cells) {
        if (!Array.isArray(row)) continue;
        for (const cell of row) {
          const raw = String(cell ?? '').trim();
          if (!raw) continue;
          const subs = tDef.cellSubOptions?.[raw];
          if (Array.isArray(subs) && subs.length > 0) {
            pushExpandedTableEntries(subs, options, seen);
          } else {
            const low = raw.toLowerCase();
            if (!seen.has(low)) {
              seen.add(low);
              options.push({ label: raw, value: raw });
            }
          }
        }
      }
    }
  } else if (step.kind === 'pick_skills') {
    const skillDefs = m.skills?.skills || {};
    const pool: string[] = Array.isArray(cfg.pool) ? cfg.pool : Object.keys(skillDefs);
    for (const sk of pool) {
      options.push({ label: skillDefs[sk]?.label || sk, value: sk });
    }
  } else if (step.kind === 'pick_spells' && actor) {
    const firstArch = actor.archetypes[0] || '';
    const pool: string[] = cfg.archetypePools?.[firstArch] || (Array.isArray(cfg.pool) ? cfg.pool : []);
    for (const sp of pool) {
      options.push({ label: sp, value: sp });
    }
  }

  const manualFields = getChargenManualFields(compiled, actor, step);
  const pickCount = actor ? resolveChargenStepCount(compiled, actor, step) : 1;
  const pd = store.ui.pendingDecision;
  let activeSubtable: { parentLabel: string; tableId: string; tableLabel: string } | undefined;
  const subStack: Array<{ parentLabel: string; tableId: string }> =
    pd?.kind === 'chargen' && pd.actorId === actorId && Array.isArray(pd.subtableStack)
      ? pd.subtableStack
      : [];
  if (subStack.length > 0) {
    const top = subStack[subStack.length - 1];
    const subTDef = m.tables?.[top.tableId];
    if (subTDef) {
      options.length = 0;
      if (subTDef.kind === 'list_1d' && Array.isArray(subTDef.entries)) {
        pushExpandedTableEntries(subTDef.entries, options);
      } else if (subTDef.kind === 'matrix_2d' && Array.isArray(subTDef.cells)) {
        const seenSub = new Set<string>();
        for (const row of subTDef.cells) {
          if (!Array.isArray(row)) continue;
          for (const cell of row) {
            const raw = String(cell ?? '').trim();
            if (!raw) continue;
            const subs = subTDef.cellSubOptions?.[raw];
            if (Array.isArray(subs) && subs.length > 0) {
              pushExpandedTableEntries(subs, options, seenSub);
            } else {
              const low = raw.toLowerCase();
              if (!seenSub.has(low)) {
                seenSub.add(low);
                options.push({ label: raw, value: raw });
              }
            }
          }
        }
      }
      activeSubtable = {
        parentLabel: top.parentLabel,
        tableId: top.tableId,
        tableLabel: subTDef.label || top.parentLabel,
      };
    }
  }
  const picks: any[] =
    pd?.kind === 'chargen' && pd.actorId === actorId && Array.isArray(pd.picks)
      ? [...pd.picks]
      : [];
  const multiCfg = actor && step.kind === 'roll_table' ? cfg.roleMultiTableMap?.[actor.role] : undefined;
  const pickLabels: string[] = Array.isArray(multiCfg) && multiCfg.length > 0
    ? multiCfg.map((mc: any, idx: number) => String(mc.label || `Pick ${idx + 1}`))
    : Array.isArray(cfg.pickLabels) ? cfg.pickLabels.map(String) : [];
  const pickIndex = Math.min(picks.length, Math.max(0, pickCount - 1));
  const pickLabel =
    pickCount > 1
      ? pickLabels[pickIndex] || `Pick ${pickIndex + 1} of ${pickCount}`
      : undefined;

  return {
    stepId: step.id,
    label: step.label,
    kind: step.kind,
    options,
    manualFields,
    pickCount,
    pickIndex,
    pickLabel,
    picks,
    pickLabels,
    ...(activeSubtable ? { activeSubtable } : {}),
  };
}

export function setChargenOptionPage(store: StoreState, page: number): void {
  const pd = store.ui.pendingDecision;
  if (!pd || pd.kind !== 'chargen') return;
  pd.optionPage = Math.max(0, Math.floor(Number(page) || 0));
  store.stateRev++;
}

export function popChargenSubtable(store: StoreState): boolean {
  const pd = store.ui.pendingDecision;
  if (!pd || pd.kind !== 'chargen' || !Array.isArray(pd.subtableStack) || pd.subtableStack.length === 0) {
    return false;
  }
  pd.subtableStack.pop();
  pd.optionPage = 0;
  store.stateRev++;
  return true;
}

export function undoChargenPick(store: StoreState): boolean {
  const pd = store.ui.pendingDecision;
  if (!pd || pd.kind !== 'chargen') return false;
  if (Array.isArray(pd.subtableStack) && pd.subtableStack.length > 0) {
    return popChargenSubtable(store);
  }
  if (!Array.isArray(pd.picks) || pd.picks.length === 0) {
    return false;
  }
  pd.picks.pop();
  pd.optionPage = 0;
  store.stateRev++;
  return true;
}

export function startChargenWizard(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): ChargenStepPrompt | null {
  const steps = compiled.manifest.chargen || [];
  if (steps.length === 0 || !store.actors[actorId]) return null;
  store.ui.pendingDecision = { kind: 'chargen', actorId, stepIndex: 0, optionPage: 0, picks: [], subtableStack: [], log: [] };
  store.ui.activeTab = 'sheet';
  store.stateRev++;
  return getChargenStepOptions(compiled, store, actorId, steps[0]);
}

export async function advanceChargenStep(
  compiled: CompiledRuleset,
  store: StoreState,
  choice?: any,
  deps: { rng?: Rng; readShard?: (entryName: string) => Promise<any> } = {}
): Promise<{ done: boolean; result: ChargenStepResult | null; nextPrompt: ChargenStepPrompt | null }> {
  const pd = store.ui.pendingDecision;
  const steps = compiled.manifest.chargen || [];
  if (!pd || pd.kind !== 'chargen') {
    return { done: true, result: null, nextPrompt: null };
  }
  const actor = store.actors[pd.actorId];
  if (!actor || pd.stepIndex >= steps.length) {
    store.ui.pendingDecision = null;
    store.stateRev++;
    return { done: true, result: null, nextPrompt: null };
  }

  const rng = deps.rng ?? createRng();
  const step = steps[pd.stepIndex];
  const pickCount = resolveChargenStepCount(compiled, actor, step, rng);
  const existingPicks: any[] = Array.isArray(pd.picks) ? pd.picks : [];
  pd.picks = existingPicks;
  const subStack: Array<{ parentLabel: string; tableId: string }> = Array.isArray(pd.subtableStack) ? pd.subtableStack : [];
  pd.subtableStack = subStack;

  // Case A: currently inside a linked subtable
  if (subStack.length > 0 && step.kind === 'roll_table') {
    const top = subStack[subStack.length - 1];
    const subTable = compiled.manifest.tables?.[top.tableId];
    if (choice === undefined && subTable) {
      const rolledSub = resolveTableChoiceChain(compiled, subTable, undefined, rng, subStack.length);
      if (rolledSub) {
        choice = `${top.parentLabel}: ${rolledSub.label}`;
      }
      pd.subtableStack = [];
    } else if (typeof choice === 'string' && subTable) {
      const nested = !choice.includes(': ') && subStack.length < LIMITS.maxTableChainDepth
        ? findOptionSubtableRef(subTable, choice)
        : null;
      if (nested && compiled.manifest.tables?.[nested.subtableRef]) {
        subStack.push({ parentLabel: `${top.parentLabel}: ${nested.label}`, tableId: nested.subtableRef });
        pd.optionPage = 0;
        store.stateRev++;
        return {
          done: false,
          result: null,
          nextPrompt: getChargenStepOptions(compiled, store, pd.actorId, step),
        };
      }
      choice = `${top.parentLabel}: ${choice}`;
      pd.subtableStack = [];
    } else {
      pd.subtableStack = [];
    }
  } else if (
    subStack.length === 0 &&
    step.kind === 'roll_table' &&
    typeof choice === 'string' &&
    !choice.includes(': ')
  ) {
    // Case B: main table option links to a subtableRef -> drill into it before consuming pick
    const tableId = resolveChargenTableId(compiled, actor, step);
    const tDef = tableId ? compiled.manifest.tables?.[tableId] : undefined;
    const hit = findOptionSubtableRef(tDef, choice);
    if (hit && compiled.manifest.tables?.[hit.subtableRef]) {
      subStack.push({ parentLabel: hit.label, tableId: hit.subtableRef });
      pd.optionPage = 0;
      store.stateRev++;
      return {
        done: false,
        result: null,
        nextPrompt: getChargenStepOptions(compiled, store, pd.actorId, step),
      };
    }
  }

  if (
    pickCount > 1 &&
    choice !== undefined &&
    !Array.isArray(choice) &&
    typeof choice !== 'object'
  ) {
    existingPicks.push(choice);
    if (existingPicks.length < pickCount) {
      pd.optionPage = 0;
      store.stateRev++;
      return {
        done: false,
        result: null,
        nextPrompt: getChargenStepOptions(compiled, store, pd.actorId, step),
      };
    }
    choice = [...existingPicks];
  } else if (choice === undefined && existingPicks.length > 0) {
    choice = [...existingPicks];
  }

  const res = await applyChargenStep(compiled, store, pd.actorId, step, {
    choice,
    rng,
    readShard: deps.readShard,
  });
  pd.log.push(`${res.label}: ${res.summary}`);
  pd.stepIndex++;
  pd.optionPage = 0;
  pd.picks = [];
  pd.subtableStack = [];

  // Auto-skip subsequent role-guarded steps
  while (pd.stepIndex < steps.length && shouldSkipStep(steps[pd.stepIndex], actor)) {
    pd.stepIndex++;
  }

  if (pd.stepIndex >= steps.length) {
    store.ui.pendingDecision = null;
    store.stateRev++;
    return { done: true, result: res, nextPrompt: null };
  }

  store.stateRev++;
  return {
    done: false,
    result: res,
    nextPrompt: getChargenStepOptions(compiled, store, pd.actorId, steps[pd.stepIndex]),
  };
}

export async function rollSingleChargenPick(
  compiled: CompiledRuleset,
  store: StoreState,
  deps: { rng?: Rng; readShard?: (entryName: string) => Promise<any> } = {}
): Promise<{ done: boolean; result: ChargenStepResult | null; nextPrompt: ChargenStepPrompt | null; rolledValue?: any }> {
  const pd = store.ui.pendingDecision;
  const steps = compiled.manifest.chargen || [];
  if (!pd || pd.kind !== 'chargen' || pd.stepIndex >= steps.length) {
    return { done: true, result: null, nextPrompt: null };
  }
  const actor = store.actors[pd.actorId];
  if (!actor) return { done: true, result: null, nextPrompt: null };
  const rng = deps.rng ?? createRng();
  const step = steps[pd.stepIndex];
  const prompt = getChargenStepOptions(compiled, store, pd.actorId, step);
  let rolledValue: any = undefined;

  const subStack: Array<{ parentLabel: string; tableId: string }> = Array.isArray(pd.subtableStack) ? pd.subtableStack : [];
  if (subStack.length > 0) {
    const top = subStack[subStack.length - 1];
    const subTDef = compiled.manifest.tables?.[top.tableId];
    if (subTDef?.kind === 'list_1d') {
      const resolvedSub = resolveTableChoiceChain(compiled, subTDef, undefined, rng, subStack.length);
      if (resolvedSub) rolledValue = resolvedSub.label;
    } else if (subTDef?.kind === 'matrix_2d') {
      rolledValue = rollMatrixCell(subTDef, rng);
    }
  } else if (step.kind === 'roll_table' || step.kind === 'pick_or_roll_archetypes') {
    const tableId = resolveChargenTableId(compiled, actor, step);
    const tDef = tableId ? compiled.manifest.tables?.[tableId] : undefined;
    if (tDef?.kind === 'matrix_2d') {
      rolledValue = rollMatrixCell(tDef, rng);
    } else if (tDef?.kind === 'list_1d') {
      const resolved = resolveTableChoiceChain(compiled, tDef, undefined, rng, 0);
      if (resolved) rolledValue = resolved.label;
    }
  }
  if (rolledValue === undefined && prompt.options.length > 0) {
    const idx = rng.rollDie(prompt.options.length) - 1;
    rolledValue = prompt.options[idx]?.value;
  }

  const out = await advanceChargenStep(compiled, store, rolledValue, { rng, readShard: deps.readShard });
  return { ...out, rolledValue };
}

export async function finishChargenWizard(
  compiled: CompiledRuleset,
  store: StoreState,
  deps: { rng?: Rng; readShard?: (entryName: string) => Promise<any> } = {}
): Promise<{ summary: string[] }> {
  const summary: string[] = [];
  let guard = 0;
  while (store.ui.pendingDecision?.kind === 'chargen' && guard < 100) {
    guard++;
    const step = await advanceChargenStep(compiled, store, undefined, deps);
    if (step.result && !step.result.skipped) {
      summary.push(`${step.result.label}: ${step.result.summary}`);
    }
    if (step.done) break;
  }
  return { summary };
}

export function cancelChargenWizard(store: StoreState): void {
  if (store.ui.pendingDecision?.kind === 'chargen') {
    store.ui.pendingDecision = null;
    store.stateRev++;
  }
}
