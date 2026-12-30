import { LIMITS } from '../core/limits.ts';
import { createRng } from '../core/rng.ts';
import type {
  ActorRuntimeState,
  ChargenStepDef,
  CompiledRuleset,
  Rng,
  StoreState,
  TableDef,
} from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import {
  findClassDef,
  getClassesForRole,
  getEffectiveAttributes,
  getEffectiveDerivedStats,
  getEffectiveResources,
  recalcActorResources,
  rollActorBehaviorHint,
} from '../manifest/rolesClasses.ts';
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
}

export interface ChargenStepPrompt {
  stepId: string;
  label: string;
  kind: ChargenStepDef['kind'];
  options: ChargenWizardOption[];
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

function shouldSkipStep(step: ChargenStepDef, actor: ActorRuntimeState): boolean {
  const cfg = step.config || {};
  if (Array.isArray(cfg.onlyRoles) && !cfg.onlyRoles.includes(actor.role)) return true;
  if (Array.isArray(cfg.skipRoles) && cfg.skipRoles.includes(actor.role)) return true;
  if (Array.isArray(cfg.onlyRoles) && !cfg.onlyRoles.includes(actor.role)) return true;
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

      const roleDef = m.roles?.[actor.role];
      const hasRoleObj = Boolean(roleDef?.statRollExpr && typeof roleDef.statRollExpr === 'object');
      const allowOverflow = Boolean(cfg.allowRoleOverflow || hasRoleObj);
      for (const a of m.attributes || []) {
        let expr: string | undefined;
        if (roleDef?.statRollExpr) {
          expr =
            typeof roleDef.statRollExpr === 'string'
              ? roleDef.statRollExpr
              : roleDef.statRollExpr[a.key];
        }
        if (!expr) expr = cfg.attrExprs?.[a.key] || cfg.expr;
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
          for (const sk of cls.startingSkills || []) {
            if (!actor.skillState[sk]) actor.skillState[sk] = { pts: 2 };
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
          for (const sk of matchedCls.startingSkills || []) {
            if (!actor.skillState[sk]) actor.skillState[sk] = { pts: 2 };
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
      let tableId: string | undefined = cfg.roleTableMap?.[actor.role];
      if (!tableId && cfg.highestAttrTableMap) {
        const bestAttr = getHighestAttrKey(compiled, actor);
        tableId = cfg.highestAttrTableMap[bestAttr];
      }
      if (!tableId) tableId = cfg.tableId;
      if (!tableId || !m.tables?.[tableId]) {
        return { stepId: step.id, label: step.label, summary: 'No table', skipped: true };
      }

      let count = Number(cfg.roleCountMap?.[actor.role] ?? cfg.count ?? 1);
      if (cfg.bonusCountWhenExpr) {
        const bonusOk = Boolean(
          evalExpr(cfg.bonusCountWhenExpr, { actor, attr: actor.attr, res: actor.res }, { rng }).value
        );
        if (bonusOk) count += Number(cfg.bonusCount ?? 1);
      }

      const tDef = m.tables[tableId];
      const choices: string[] = Array.isArray(opts.choice)
        ? opts.choice.map(String)
        : typeof opts.choice === 'string'
          ? [opts.choice]
          : [];
      const attrKeys = new Set((m.attributes || []).map((a) => a.key));
      const attrMin = new Map((m.attributes || []).map((a) => [a.key, a.min]));
      const results: string[] = [];

      for (let i = 0; i < count; i++) {
        let label = '';
        if (tDef.kind === 'matrix_2d') {
          label = choices[i] || rollMatrixCell(tDef, rng);
        } else if (tDef.kind === 'sharded_table') {
          const rolled = await rollTable(compiled, store, tableId, { actorId }, { rng, readShard: opts.readShard });
          label = rolled.label;
        } else {
          const entry = pickInlineTableEntry(tDef, rng, choices[i]);
          if (!entry) break;
          label = entry.label;
          if (entry.subtableRef && m.tables?.[entry.subtableRef]) {
            const sub = pickInlineTableEntry(m.tables[entry.subtableRef], rng);
            if (sub) label = `${label}: ${sub.label}`;
          }
          if (entry.values) {
            for (const [k, v] of Object.entries(entry.values)) {
              if (cfg.applyAttrMods && attrKeys.has(k) && typeof v === 'number') {
                const min = attrMin.get(k) ?? 0;
                actor.attr[k] = Math.max(min, (actor.attr[k] ?? 0) + v);
              } else if (k === 'trait' && typeof v === 'string') {
                pushTraitWithPolicy(compiled, actor, v, rng);
              } else if (!attrKeys.has(k)) {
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
      const min = typeof cfg.min === 'number' ? cfg.min : undefined;
      const max = typeof cfg.max === 'number' ? cfg.max : undefined;
      const explicitChoice = opts.choice !== undefined && opts.choice !== null && String(opts.choice).trim() !== '' ? Number(opts.choice) : NaN;
      if (Number.isFinite(explicitChoice)) {
        let val = Math.floor(explicitChoice);
        if (min !== undefined) val = Math.max(min, val);
        if (max !== undefined) val = Math.min(max, val);
        actor.flags[flagKey] = val;
        store.stateRev++;
        return { stepId: step.id, label: step.label, summary: `${flagKey} = ${val}` };
      }

      const exprFromFlag = cfg.exprFromFlag && typeof actor.flags[cfg.exprFromFlag] === 'string'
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
      const expr =
        exprFromFlag ||
        classExpr ||
        cfg.roleExprMap?.[actor.role] ||
        (typeof cfg.expr === 'string' ? cfg.expr : undefined);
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
      const years = Math.min(
        LIMITS.maxChargenLoopIterations,
        Math.max(0, Math.floor(opts.ageYears ?? Number(cfg.years ?? 0)))
      );
      let events = 0;
      for (let y = 0; y < years; y++) {
        if (cfg.yearlyTableId && m.tables?.[cfg.yearlyTableId]) {
          const hit = !step.chanceExpr || Boolean(evalExpr(step.chanceExpr, { actor, attr: actor.attr, year: y }, { rng }).value);
          if (hit) {
            pickInlineTableEntry(m.tables[cfg.yearlyTableId], rng);
            events++;
          }
        }
      }
      store.stateRev++;
      return { stepId: step.id, label: step.label, summary: `${years} years (${events} events)` };
    }

    case 'roll_biometrics': {
      if (m.anatomy?.biometrics) {
        const bioMap = new Map(m.anatomy.biometrics.map((b) => [b.key, b]));
        for (const k of compiled.biometricOrder) {
          const b = bioMap.get(k);
          if (!b) continue;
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
  seen?: Set<string>
): void {
  const visit = (item: any) => {
    if (Array.isArray(item?.subOptions) && item.subOptions.length > 0) {
      for (const sub of item.subOptions) visit(sub);
      return;
    }
    const lbl = String(item?.label || '').trim();
    if (!lbl) return;
    if (seen) {
      const low = lbl.toLowerCase();
      if (seen.has(low)) return;
      seen.add(low);
    }
    options.push({ label: lbl, value: lbl });
  };
  for (const e of entries) visit(e);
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
      point_buy: 'Point Buy (27)',
      roll: 'Roll Dice',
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
    let tableId: string | undefined = cfg.roleTableMap?.[actor.role];
    if (!tableId && cfg.highestAttrTableMap) {
      const bestAttr = getHighestAttrKey(compiled, actor);
      tableId = cfg.highestAttrTableMap[bestAttr];
    }
    if (!tableId) tableId = cfg.tableId;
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

  return { stepId: step.id, label: step.label, kind: step.kind, options };
}

export function setChargenOptionPage(store: StoreState, page: number): void {
  const pd = store.ui.pendingDecision;
  if (!pd || pd.kind !== 'chargen') return;
  pd.optionPage = Math.max(0, Math.floor(Number(page) || 0));
  store.stateRev++;
}

export function startChargenWizard(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): ChargenStepPrompt | null {
  const steps = compiled.manifest.chargen || [];
  if (steps.length === 0 || !store.actors[actorId]) return null;
  store.ui.pendingDecision = { kind: 'chargen', actorId, stepIndex: 0, optionPage: 0, log: [] };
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

  const res = await applyChargenStep(compiled, store, pd.actorId, steps[pd.stepIndex], {
    choice,
    rng: deps.rng,
    readShard: deps.readShard,
  });
  pd.log.push(`${res.label}: ${res.summary}`);
  pd.stepIndex++;
  pd.optionPage = 0;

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
