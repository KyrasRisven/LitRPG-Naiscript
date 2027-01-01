import type { AstNode, BodyZoneDef, CompiledRuleset, ConditionDef, RulesetManifest } from '../core/types.ts';
import { parseExpr } from '../expr/parser.ts';
import { topoSortFormulas } from '../expr/deps.ts';
import { isFeatureEnabled, resolveManifestExtends } from './merge.ts';
import { validateManifest } from './validator.ts';

function fnv1aHash(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function precompile(cache: Map<string, AstNode>, expr?: string | null): void {
  if (!expr || expr === 'max' || cache.has(expr)) return;
  try {
    cache.set(expr, parseExpr(expr));
  } catch {
    // Validation handles reporting; skip safely here.
  }
}

/**
 * Compiles a RulesetManifest into an ephemeral CompiledRuleset.
 * Never persisted in store or undo snapshots.
 */
export function compileRuleset(
  rawManifest: RulesetManifest,
  opts: { registry?: Record<string, RulesetManifest> } = {}
): CompiledRuleset {
  const registry = opts.registry || {};
  const manifest = resolveManifestExtends(rawManifest, registry);
  const report = validateManifest(manifest, registry);
  if (!report.ok) {
    throw new Error(`Invalid manifest '${manifest.id}': ${report.errors.join('; ')}`);
  }

  const astCache = new Map<string, AstNode>();
  for (const attr of manifest.attributes || []) precompile(astCache, attr.modExpr);
  for (const d of manifest.derivedStats || []) precompile(astCache, d.formulaExpr);
  for (const r of manifest.resources || []) {
    precompile(astCache, r.maxExpr);
    precompile(astCache, r.startExpr);
    for (const th of r.thresholds || []) precompile(astCache, th.when);
  }
  for (const b of manifest.anatomy?.biometrics || []) precompile(astCache, b.rollOrFormulaExpr);
  for (const tl of manifest.targeting?.lists || []) {
    precompile(astCache, tl.when);
  }
  for (const chk of Object.values(manifest.resolution?.checks || {})) {
    precompile(astCache, chk.totalExpr);
    precompile(astCache, chk.targeting?.targetWhen);
    for (const v of chk.variables || []) precompile(astCache, v.expr);
    for (const o of chk.outcomes || []) precompile(astCache, o.when);
    for (const so of chk.secondaryOutcomes || []) precompile(astCache, so.when);
    for (const ch of Object.values(chk.channels || {})) precompile(astCache, ch.diceExpr);
  }
  for (const h of manifest.hooks || []) precompile(astCache, h.when);
  for (const aDef of Object.values(manifest.achievements || {})) precompile(astCache, aDef?.when);
  for (const rDef of Object.values(manifest.roles || {})) {
    for (const ov of Object.values(rDef.attributeOverrides || {})) precompile(astCache, ov?.modExpr);
    for (const ov of Object.values(rDef.derivedStatOverrides || {})) precompile(astCache, ov?.formulaExpr);
    for (const ov of Object.values(rDef.resourceOverrides || {})) {
      precompile(astCache, ov?.maxExpr);
      precompile(astCache, ov?.startExpr);
    }
    for (const h of rDef.hooks || []) precompile(astCache, h.when);
  }
  for (const cDef of Object.values(manifest.classes || {})) {
    for (const ov of Object.values(cDef.attributeOverrides || {})) precompile(astCache, ov?.modExpr);
    for (const ov of Object.values(cDef.derivedStatOverrides || {})) precompile(astCache, ov?.formulaExpr);
    for (const ov of Object.values(cDef.resourceOverrides || {})) {
      precompile(astCache, ov?.maxExpr);
      precompile(astCache, ov?.startExpr);
    }
    for (const h of cDef.hooks || []) precompile(astCache, h.when);
    for (const f of cDef.features || []) {
      for (const h of f.hooks || []) precompile(astCache, h.when);
    }
  }
  for (const iDef of Object.values(manifest.items || {})) {
    precompile(astCache, iDef.dieModWhen);
    precompile(astCache, iDef.stressCapExpr);
    for (const expr of Object.values(iDef.resourceCapExpr || {})) precompile(astCache, expr);
    for (const ov of Object.values(iDef.derivedStatOverrides || {})) precompile(astCache, ov?.formulaExpr);
    if (iDef.combat) {
      precompile(astCache, iDef.combat.when);
      precompile(astCache, iDef.combat.autoWinWhen);
      precompile(astCache, iDef.combat.autoFailWhen);
      precompile(astCache, iDef.combat.overrideTotalExpr);
      precompile(astCache, iDef.combat.bonusResultExpr);
    }
    precompile(astCache, iDef.targeting?.targetWhen);
    for (const aa of iDef.activeActions || []) {
      precompile(astCache, aa.requiresExpr);
      precompile(astCache, aa.costExpr);
      precompile(astCache, aa.targeting?.targetWhen);
    }
    for (const tm of iDef.timers || []) {
      precompile(astCache, tm.when);
      precompile(astCache, tm.intervalExpr);
    }
    for (const md of iDef.modes || []) {
      precompile(astCache, md.dotResource?.when);
      precompile(astCache, md.dotResource?.perMinuteExpr);
      for (const mh of md.hooks || []) precompile(astCache, mh.when);
    }
    for (const h of iDef.hooks || []) precompile(astCache, h.when);
  }
  for (const fDef of Object.values(manifest.facilities || {})) {
    precompile(astCache, fDef.dieModWhen);
    precompile(astCache, fDef.targeting?.targetWhen);
    for (const aa of fDef.activeActions || []) {
      precompile(astCache, aa.targeting?.targetWhen);
    }
    for (const h of fDef.hooks || []) precompile(astCache, h.when);
  }
  for (const pDef of Object.values(manifest.powers || {})) {
    precompile(astCache, pDef.targeting?.targetWhen);
    for (const aa of pDef.activeActions || []) {
      precompile(astCache, aa.targeting?.targetWhen);
    }
  }
  for (const aiAct of manifest.aiTurnActions || []) {
    precompile(astCache, aiAct.targeting?.targetWhen);
  }
  for (const line of manifest.context?.anLines || []) {
    precompile(astCache, line.expr);
    precompile(astCache, line.when);
  }
  for (const line of manifest.context?.memoryLines || []) {
    precompile(astCache, line.expr);
    precompile(astCache, line.when);
  }

  const derivedOrder =
    manifest.derivedStats?.length > 0
      ? topoSortFormulas(manifest.derivedStats.map((d) => ({ key: d.key, expr: d.formulaExpr })), 'derived')
      : [];
  const biometricOrder =
    manifest.anatomy?.biometrics?.length
      ? topoSortFormulas(manifest.anatomy.biometrics.map((b) => ({ key: b.key, expr: b.rollOrFormulaExpr })), 'biometrics')
      : [];

  const layerOrder = [...(manifest.equipment?.layers || [])].sort((a, b) => b.order - a.order);

  const zoneMap = new Map<string, BodyZoneDef>();
  for (const [k, z] of Object.entries(manifest.anatomy?.zones || {})) zoneMap.set(k, z);
  for (const hl of manifest.resolution?.hitLocations || []) {
    if (typeof hl === 'object' && hl && hl.key) zoneMap.set(hl.key, hl);
  }

  const conditionMap = new Map<string, ConditionDef>();
  const opposesMap = new Map<string, string[]>();
  for (const [k, c] of Object.entries(manifest.conditions || {})) {
    conditionMap.set(k, c);
    if (Array.isArray(c.opposes) && c.opposes.length > 0) {
      opposesMap.set(k, [...c.opposes]);
    }
  }

  for (const g of manifest.equipment?.slotGroups || []) {
    precompile(astCache, g.penaltiesActiveWhen);
    for (const s of g.slots || []) precompile(astCache, s.skipPenaltyWhen);
  }
  const featureFlags: Record<string, boolean> = {};
  const flagKeys = new Set([
    'restraints', 'anatomy', 'skills', 'conditions', 'tables', 'decks', 'tracks', 'relationships',
    'compositeUnits', 'safetyOverride', 'sceneModes', 'achievements', 'hitLocations', 'deathSaves',
    ...Object.keys(manifest.modules || {}),
  ]);
  for (const cDef of Object.values(manifest.resolution?.checks || {})) {
    if (cDef.moduleFlag) flagKeys.add(cDef.moduleFlag);
  }
  for (const fk of flagKeys) {
    featureFlags[fk] = isFeatureEnabled(manifest, fk);
  }

  return {
    id: manifest.id,
    manifest,
    contentHash: fnv1aHash(JSON.stringify(manifest)),
    astCache,
    derivedOrder,
    biometricOrder,
    layerOrder,
    zoneMap,
    conditionMap,
    opposesMap,
    featureFlags,
  };
}
