import type { RulesetManifest, ValidationReport } from '../core/types.ts';
import { parseExpr } from '../expr/parser.ts';
import { topoSortFormulas } from '../expr/deps.ts';
import { resolveManifestExtends } from './merge.ts';

/**
 * Pre-Flight Validator executed before swapping the active manifest.
 * Checks inheritance, AST syntax/limits, cross-references, and formula cycles.
 */
export function validateManifest(
  rawManifest: RulesetManifest,
  registry: Record<string, RulesetManifest> = {}
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!rawManifest || typeof rawManifest !== 'object') {
    return { ok: false, errors: ['Manifest must be an object.'], warnings };
  }

  let m: RulesetManifest;
  try {
    m = resolveManifestExtends(rawManifest, registry);
  } catch (e: any) {
    return { ok: false, errors: [e?.message || String(e)], warnings };
  }

  if (m.schemaVersion !== 1) errors.push(`Unsupported schemaVersion: ${String(m.schemaVersion)}`);
  if (!m.id || typeof m.id !== 'string') errors.push('Manifest id is required.');

  const checkAst = (label: string, expr?: string | null) => {
    if (!expr || expr === 'max') return;
    try {
      parseExpr(expr);
    } catch (e: any) {
      errors.push(`AST error in ${label}: ${e?.message || String(e)}`);
    }
  };

  for (const attr of m.attributes || []) {
    checkAst(`attribute.${attr.key}.modExpr`, attr.modExpr);
  }
  for (const d of m.derivedStats || []) {
    checkAst(`derived.${d.key}.formulaExpr`, d.formulaExpr);
  }
  for (const r of m.resources || []) {
    checkAst(`resource.${r.key}.maxExpr`, r.maxExpr);
    checkAst(`resource.${r.key}.startExpr`, r.startExpr);
    for (const th of r.thresholds || []) {
      checkAst(`resource.${r.key}.threshold.${th.id}.when`, th.when);
    }
  }
  for (const h of m.hooks || []) {
    checkAst(`hook.${h.id}.when`, h.when);
  }
  for (const [pKey, pDef] of Object.entries(m.aiPrompts || {})) {
    if (!pDef || typeof pDef.systemPrompt !== 'string') {
      errors.push(`aiPrompts.${pKey}.systemPrompt must be a string.`);
    } else if (pDef.when) {
      checkAst(`aiPrompts.${pKey}.when`, pDef.when);
    }
  }
  for (const sb of m.ui?.statusBadges || []) {
    checkAst(`ui.statusBadges.${sb.id}.when`, sb.when);
    checkAst(`ui.statusBadges.${sb.id}.labelExpr`, sb.labelExpr);
  }
  for (const ag of m.ui?.actionGroups || []) {
    checkAst(`ui.actionGroups.${ag.id}.when`, ag.when);
    for (const btn of ag.buttons || []) checkAst(`ui.actionGroups.${ag.id}.${btn.label}.when`, btn.when);
  }
  for (let i = 0; i < (m.ui?.bottomBar?.summaryExprs || []).length; i++) {
    checkAst(`ui.bottomBar.summaryExprs[${i}]`, m.ui!.bottomBar!.summaryExprs![i]);
  }
  const sheetNameInput = m.ui?.sheet?.nameInput;
  if (sheetNameInput?.when) {
    checkAst('ui.sheet.nameInput.when', sheetNameInput.when);
  }
  if (
    sheetNameInput?.placement !== undefined &&
    !['top', 'header', 'after_stats', 'profile'].includes(sheetNameInput.placement)
  ) {
    errors.push(`Invalid ui.sheet.nameInput.placement: '${sheetNameInput.placement}'.`);
  }

  const checkIds = new Set(Object.keys(m.resolution?.checks || {}));
  if (m.resolution?.defaultCheckId && !checkIds.has(m.resolution.defaultCheckId)) {
    errors.push(`Missing defaultCheckId '${m.resolution.defaultCheckId}' in resolution.checks.`);
  }
  for (const chk of Object.values(m.resolution?.checks || {})) {
    if (chk.totalExpr) checkAst(`check.${chk.id}.totalExpr`, chk.totalExpr);
    for (const v of chk.variables || []) checkAst(`check.${chk.id}.var.${v.key}`, v.expr);
    for (const out of chk.outcomes || []) checkAst(`check.${chk.id}.outcome.${out.id}.when`, out.when);
    for (const st of chk.steps || []) {
      if (st.checkId && !checkIds.has(st.checkId)) {
        errors.push(`Check '${chk.id}' step '${st.id}' references unknown checkId '${st.checkId}'.`);
      }
    }
  }

  // Layer cross-refs for restraints
  const layerIds = new Set((m.equipment?.layers || []).map((l) => l.id));
  for (const [rKey, rDef] of Object.entries(m.restraints?.restraints || {})) {
    if (layerIds.size > 0 && !layerIds.has(rDef.layerId)) {
      errors.push(`Restraint '${rKey}' references unknown layerId '${rDef.layerId}'.`);
    }
    if (rDef.lock?.pickCheckId && !checkIds.has(rDef.lock.pickCheckId)) {
      errors.push(`Restraint '${rKey}' lock references unknown pickCheckId '${rDef.lock.pickCheckId}'.`);
    }
    for (const em of rDef.escapeMethods || []) {
      if (em.checkId && !checkIds.has(em.checkId)) {
        errors.push(`Restraint '${rKey}' escape '${em.method}' references unknown checkId '${em.checkId}'.`);
      }
    }
  }

  // Cycle checks on derivedStats & biometrics
  try {
    if (Array.isArray(m.derivedStats) && m.derivedStats.length > 0) {
      topoSortFormulas(
        m.derivedStats.map((d) => ({ key: d.key, expr: d.formulaExpr })),
        'derived'
      );
    }
  } catch (e: any) {
    errors.push(e?.message || String(e));
  }
  try {
    if (Array.isArray(m.anatomy?.biometrics) && m.anatomy!.biometrics.length > 0) {
      topoSortFormulas(
        m.anatomy!.biometrics.map((b) => ({ key: b.key, expr: b.rollOrFormulaExpr })),
        'biometrics'
      );
    }
  } catch (e: any) {
    errors.push(e?.message || String(e));
  }

  return { ok: errors.length === 0, errors, warnings };
}
