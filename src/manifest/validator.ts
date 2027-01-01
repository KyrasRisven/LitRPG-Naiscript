import type { HomebrewTargetSection, RulesetManifest, RulesetOverlay, ValidationReport } from '../core/types.ts';
import { MANIFEST_SCHEMA_VERSION } from '../core/limits.ts';
import { parseExpr } from '../expr/parser.ts';
import { topoSortFormulas } from '../expr/deps.ts';
import { applyManifestOverlay, resolveManifestExtends } from './merge.ts';
import { APPEARANCE_SLOT_DEFS, isValidAppearanceSlot } from '../core/appearanceSlots.ts';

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

  if (!Number.isInteger(m.schemaVersion) || m.schemaVersion < 1 || m.schemaVersion > MANIFEST_SCHEMA_VERSION) {
    errors.push(`Unsupported schemaVersion: ${String(m.schemaVersion)} (supported: 1..${MANIFEST_SCHEMA_VERSION})`);
  } else if (m.schemaVersion < MANIFEST_SCHEMA_VERSION) {
    warnings.push(`Manifest uses older schemaVersion ${m.schemaVersion} (current is ${MANIFEST_SCHEMA_VERSION}); loading in compatibility mode.`);
  }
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
  if (m.progression?.raiseAttribute?.costExpr) {
    checkAst('progression.raiseAttribute.costExpr', m.progression.raiseAttribute.costExpr);
  }
  if (m.appearanceConfig?.underlayerThroughSlots) {
    for (const s of m.appearanceConfig.underlayerThroughSlots) {
      if (!isValidAppearanceSlot(s)) {
        errors.push(`appearanceConfig.underlayerThroughSlots contains unknown slot '${String(s)}'.`);
      }
    }
  }
  const classKeys = new Set(Object.keys(m.classes || {}));
  const roleKeys = new Set(Object.keys(m.roles || {}));
  for (const [rKey, rDef] of Object.entries(m.roles || {})) {
    if (typeof rDef.statRollExpr === 'string') {
      checkAst(`role.${rKey}.statRollExpr`, rDef.statRollExpr);
    } else if (rDef.statRollExpr && typeof rDef.statRollExpr === 'object') {
      for (const [ak, expr] of Object.entries(rDef.statRollExpr)) {
        checkAst(`role.${rKey}.statRollExpr.${ak}`, expr);
      }
    }
    for (const [ak, ov] of Object.entries(rDef.attributeOverrides || {})) {
      checkAst(`role.${rKey}.attributeOverrides.${ak}.modExpr`, ov?.modExpr);
    }
    for (const [dk, ov] of Object.entries(rDef.derivedStatOverrides || {})) {
      checkAst(`role.${rKey}.derivedStatOverrides.${dk}.formulaExpr`, ov?.formulaExpr);
    }
    for (const [rk, ov] of Object.entries(rDef.resourceOverrides || {})) {
      checkAst(`role.${rKey}.resourceOverrides.${rk}.maxExpr`, ov?.maxExpr);
      checkAst(`role.${rKey}.resourceOverrides.${rk}.startExpr`, ov?.startExpr);
    }
    for (const h of rDef.hooks || []) {
      checkAst(`role.${rKey}.hook.${h.id}.when`, h.when);
    }
    if (classKeys.size > 0 && Array.isArray(rDef.allowedClasses)) {
      for (const ck of rDef.allowedClasses) {
        if (!classKeys.has(ck)) {
          errors.push(`Role '${rKey}' allowedClasses references unknown class '${ck}'.`);
        }
      }
    }
    if (rDef.aiBehaviorHints !== undefined) {
      if (!Array.isArray(rDef.aiBehaviorHints) || rDef.aiBehaviorHints.some((h) => typeof h !== 'string' || !h.trim())) {
        errors.push(`Role '${rKey}' aiBehaviorHints must be an array of non-empty strings.`);
      }
    }
  }
  for (const [cKey, cDef] of Object.entries(m.classes || {})) {
    for (const [ak, ov] of Object.entries(cDef.attributeOverrides || {})) {
      checkAst(`class.${cKey}.attributeOverrides.${ak}.modExpr`, ov?.modExpr);
    }
    for (const [dk, ov] of Object.entries(cDef.derivedStatOverrides || {})) {
      checkAst(`class.${cKey}.derivedStatOverrides.${dk}.formulaExpr`, ov?.formulaExpr);
    }
    for (const [rk, ov] of Object.entries(cDef.resourceOverrides || {})) {
      checkAst(`class.${cKey}.resourceOverrides.${rk}.maxExpr`, ov?.maxExpr);
      checkAst(`class.${cKey}.resourceOverrides.${rk}.startExpr`, ov?.startExpr);
    }
    for (const [fk, fExpr] of Object.entries(cDef.flagRolls || {})) {
      checkAst(`class.${cKey}.flagRolls.${fk}`, fExpr);
    }
    for (const h of cDef.hooks || []) {
      checkAst(`class.${cKey}.hook.${h.id}.when`, h.when);
    }
    for (const f of cDef.features || []) {
      for (const h of f.hooks || []) {
        checkAst(`class.${cKey}.feature.${f.key}.hook.${h.id}.when`, h.when);
      }
    }
    if (roleKeys.size > 0 && Array.isArray(cDef.allowedRoles)) {
      for (const rk of cDef.allowedRoles) {
        if (!roleKeys.has(rk)) {
          errors.push(`Class '${cKey}' allowedRoles references unknown role '${rk}'.`);
        }
      }
    }
    if (cDef.aiBehaviorHints !== undefined) {
      if (!Array.isArray(cDef.aiBehaviorHints) || cDef.aiBehaviorHints.some((h) => typeof h !== 'string' || !h.trim())) {
        errors.push(`Class '${cKey}' aiBehaviorHints must be an array of non-empty strings.`);
      }
    }
  }
  const validChoiceKinds = new Set(['options', 'attribute', 'class', 'table', 'stage_field_options', 'actor']);
  const tableIds = new Set(Object.keys(m.tables || {}));
  const stageFieldKeys = new Set((m.stage?.fields || []).map((f) => f.key));
  const validateChoices = (owner: string, choices?: any[]) => {
    for (const ch of choices || []) {
      if (!validChoiceKinds.has(ch.kind)) {
        errors.push(`${owner}.choice.${ch.key} has invalid kind '${ch.kind}'.`);
        continue;
      }
      if (ch.kind === 'options' && (!Array.isArray(ch.options) || ch.options.length === 0)) {
        errors.push(`${owner}.choice.${ch.key} (options) requires a non-empty options array.`);
      }
      if (ch.kind === 'table') {
        if (!ch.tableId) errors.push(`${owner}.choice.${ch.key} (table) requires tableId.`);
        else if (tableIds.size > 0 && !tableIds.has(ch.tableId)) {
          errors.push(`${owner}.choice.${ch.key} references unknown tableId '${ch.tableId}'.`);
        }
      }
      if (ch.kind === 'stage_field_options') {
        if (!ch.stageField) errors.push(`${owner}.choice.${ch.key} (stage_field_options) requires stageField.`);
        else if (stageFieldKeys.size > 0 && !stageFieldKeys.has(ch.stageField)) {
          errors.push(`${owner}.choice.${ch.key} references unknown stageField '${ch.stageField}'.`);
        }
      }
    }
  };
  const validTargetModes = new Set(['self', 'single', 'any', 'none']);
  const validFactionRels = new Set(['self', 'ally', 'enemy', 'neutral', 'any']);
  const targetingListIds = new Set<string>();
  if (m.targeting !== undefined) {
    if (!m.targeting || typeof m.targeting !== 'object' || Array.isArray(m.targeting)) {
      errors.push('targeting must be an object.');
    } else {
      for (let i = 0; i < (m.targeting.lists || []).length; i++) {
        const tl = m.targeting.lists![i];
        if (!tl || typeof tl.id !== 'string' || !tl.id.trim()) {
          errors.push(`targeting.lists[${i}].id must be a non-empty string.`);
          continue;
        }
        if (typeof tl.label !== 'string' || !tl.label.trim()) {
          errors.push(`targeting.lists[${i}].label must be a non-empty string.`);
        }
        if (tl.factionRelation !== undefined && !validFactionRels.has(tl.factionRelation)) {
          errors.push(`targeting.lists.${tl.id}.factionRelation '${tl.factionRelation}' is invalid.`);
        }
        checkAst(`targeting.lists.${tl.id}.when`, tl.when);
        targetingListIds.add(tl.id);
      }
      if (m.targeting.defaultListId && targetingListIds.size > 0 && !targetingListIds.has(m.targeting.defaultListId)) {
        errors.push(`targeting.defaultListId '${m.targeting.defaultListId}' does not match any targeting.lists id.`);
      }
    }
  }
  const validateActionTargeting = (owner: string, t: any) => {
    if (t === undefined) return;
    if (!t || typeof t !== 'object' || Array.isArray(t)) {
      errors.push(`${owner}.targeting must be an object.`);
      return;
    }
    if (!validTargetModes.has(t.mode)) {
      errors.push(`${owner}.targeting.mode '${t.mode}' must be 'self', 'single', 'any', or 'none'.`);
    }
    if (t.preferredFaction !== undefined && !validFactionRels.has(t.preferredFaction)) {
      errors.push(`${owner}.targeting.preferredFaction '${t.preferredFaction}' is invalid.`);
    }
    if (t.onlyPreferredTargets !== undefined && typeof t.onlyPreferredTargets !== 'boolean') {
      errors.push(`${owner}.targeting.onlyPreferredTargets must be a boolean.`);
    }
    if (t.includeSelf !== undefined && typeof t.includeSelf !== 'boolean') {
      errors.push(`${owner}.targeting.includeSelf must be a boolean.`);
    }
    checkAst(`${owner}.targeting.targetWhen`, t.targetWhen);
    if (targetingListIds.size > 0) {
      if (t.preferredList && !targetingListIds.has(t.preferredList)) {
        errors.push(`${owner}.targeting.preferredList '${t.preferredList}' does not match any targeting.lists id.`);
      }
      if (Array.isArray(t.blockedLists)) {
        for (const bl of t.blockedLists) {
          if (!targetingListIds.has(bl)) {
            errors.push(`${owner}.targeting.blockedLists references unknown list '${bl}'.`);
          }
        }
      }
    }
  };
  const validateItemOrFacilityDef = (owner: string, def: any) => {
    checkAst(`${owner}.dieModWhen`, def.dieModWhen);
    checkAst(`${owner}.stressCapExpr`, def.stressCapExpr);
    for (const [rk, expr] of Object.entries(def.resourceCapExpr || {})) {
      checkAst(`${owner}.resourceCapExpr.${rk}`, String(expr));
    }
    checkAst(`${owner}.equipCostExpr`, def.equipCostExpr);
    checkAst(`${owner}.equipRequiresExpr`, def.equipRequiresExpr);
    for (const [dk, ov] of Object.entries(def.derivedStatOverrides || {})) {
      checkAst(`${owner}.derivedStatOverrides.${dk}.formulaExpr`, (ov as any)?.formulaExpr);
    }
    if (def.combat) {
      checkAst(`${owner}.combat.when`, def.combat.when);
      checkAst(`${owner}.combat.dieModExpr`, def.combat.dieModExpr);
      checkAst(`${owner}.combat.resultModExpr`, def.combat.resultModExpr);
      checkAst(`${owner}.combat.autoWinWhen`, def.combat.autoWinWhen);
      checkAst(`${owner}.combat.autoFailWhen`, def.combat.autoFailWhen);
      checkAst(`${owner}.combat.overrideTotalExpr`, def.combat.overrideTotalExpr);
      checkAst(`${owner}.combat.bonusResultExpr`, def.combat.bonusResultExpr);
    }
    validateActionTargeting(owner, def.targeting);
    if (def.restraint !== undefined) {
      if (!def.restraint || typeof def.restraint !== 'object' || Array.isArray(def.restraint)) {
        errors.push(`${owner}.restraint must be an object.`);
      } else {
        checkAst(`${owner}.restraint.lock.requiresExpr`, def.restraint.lock?.requiresExpr);
        const validEscMethods = new Set(['struggle', 'slip', 'pick', 'cut', 'unlock', 'magic', 'ally_rescue']);
        for (let i = 0; i < (def.restraint.escapeMethods || []).length; i++) {
          const em = def.restraint.escapeMethods[i];
          if (!em || !validEscMethods.has(em.method)) {
            errors.push(`${owner}.restraint.escapeMethods[${i}].method '${em?.method}' is invalid.`);
            continue;
          }
          checkAst(`${owner}.restraint.escapeMethods.${em.method}.dcExpr`, em.dcExpr);
          checkAst(`${owner}.restraint.escapeMethods.${em.method}.costExpr`, em.costExpr);
          checkAst(`${owner}.restraint.escapeMethods.${em.method}.progressExpr`, em.progressExpr);
        }
        for (const bk of ['destroyOnEscape', 'bindOnEquip', 'cutResistant'] as const) {
          if (def.restraint[bk] !== undefined && typeof def.restraint[bk] !== 'boolean') {
            errors.push(`${owner}.restraint.${bk} must be a boolean.`);
          }
        }
      }
    }
    for (const aa of def.activeActions || []) {
      checkAst(`${owner}.action.${aa.id}.requiresExpr`, aa.requiresExpr);
      checkAst(`${owner}.action.${aa.id}.costExpr`, aa.costExpr);
      validateActionTargeting(`${owner}.action.${aa.id}`, aa.targeting);
      validateChoices(`${owner}.action.${aa.id}`, aa.choices);
    }
    const modeIds = new Set<string>();
    if (def.modes !== undefined) {
      if (!Array.isArray(def.modes)) {
        errors.push(`${owner}.modes must be an array.`);
      } else {
        for (let i = 0; i < def.modes.length; i++) {
          const md = def.modes[i];
          if (!md || typeof md.id !== 'string' || !md.id.trim()) {
            errors.push(`${owner}.modes[${i}].id must be a non-empty string.`);
            continue;
          }
          modeIds.add(md.id);
          if (md.dotResource !== undefined) {
            if (!md.dotResource || typeof md.dotResource.resource !== 'string' || !md.dotResource.resource.trim()) {
              errors.push(`${owner}.mode.${md.id}.dotResource.resource must be a non-empty string.`);
            }
            const hasRateNum = typeof md.dotResource?.perMinute === 'number' && Number.isFinite(md.dotResource.perMinute);
            const hasRateExpr = typeof md.dotResource?.perMinuteExpr === 'string' && md.dotResource.perMinuteExpr.trim().length > 0;
            if (!hasRateNum && !hasRateExpr) {
              errors.push(`${owner}.mode.${md.id}.dotResource.perMinute (or perMinuteExpr) must be provided.`);
            }
            if (md.dotResource?.perMinuteExpr !== undefined) {
              checkAst(`${owner}.mode.${md.id}.dotResource.perMinuteExpr`, md.dotResource.perMinuteExpr);
            }
            if (md.dotResource?.when !== undefined) {
              checkAst(`${owner}.mode.${md.id}.dotResource.when`, md.dotResource.when);
            }
            for (const bKey of ['maxTarget', 'minTarget'] as const) {
              const val = (md.dotResource as any)?.[bKey];
              if (val !== undefined && (typeof val !== 'number' || !Number.isFinite(val))) {
                errors.push(`${owner}.mode.${md.id}.dotResource.${bKey} must be a finite number.`);
              }
            }
          }
          if (md.hooks !== undefined) {
            if (!Array.isArray(md.hooks)) {
              errors.push(`${owner}.mode.${md.id}.hooks must be an array.`);
            } else {
              for (let j = 0; j < md.hooks.length; j++) {
                const mh = md.hooks[j];
                if (!mh || typeof mh.id !== 'string' || !mh.id.trim()) {
                  errors.push(`${owner}.mode.${md.id}.hooks[${j}].id must be a non-empty string.`);
                }
                if (!mh || typeof mh.trigger !== 'string' || !mh.trigger.trim()) {
                  errors.push(`${owner}.mode.${md.id}.hooks[${j}].trigger must be a non-empty string.`);
                }
                if (mh?.when !== undefined) checkAst(`${owner}.mode.${md.id}.hooks[${j}].when`, mh.when);
                if (!Array.isArray(mh?.actions)) {
                  errors.push(`${owner}.mode.${md.id}.hooks[${j}].actions must be an array.`);
                }
              }
            }
          }
          if (md.narrative?.modes !== undefined) {
            if (!Array.isArray(md.narrative.modes) || md.narrative.modes.some((mk: any) => typeof mk !== 'string' || !mk.trim())) {
              errors.push(`${owner}.mode.${md.id}.narrative.modes must be an array of non-empty strings.`);
            }
          }
          for (const hProp of ['onEnter', 'onExit'] as const) {
            const list = md[hProp];
            if (list === undefined) continue;
            if (!Array.isArray(list)) {
              errors.push(`${owner}.mode.${md.id}.${hProp} must be an array.`);
            } else {
              for (let j = 0; j < list.length; j++) {
                if (!list[j] || typeof list[j].op !== 'string' || !list[j].op.trim()) {
                  errors.push(`${owner}.mode.${md.id}.${hProp}[${j}].op must be a non-empty string.`);
                }
              }
            }
          }
        }
      }
    }
    if (def.timers !== undefined) {
      if (!Array.isArray(def.timers)) {
        errors.push(`${owner}.timers must be an array.`);
      } else {
        for (let i = 0; i < def.timers.length; i++) {
          const tm = def.timers[i];
          if (!tm || typeof tm.id !== 'string' || !tm.id.trim()) {
            errors.push(`${owner}.timers[${i}].id must be a non-empty string.`);
            continue;
          }
          const hasIntervalNum = typeof tm.intervalMinutes === 'number' && Number.isFinite(tm.intervalMinutes) && tm.intervalMinutes > 0;
          const hasIntervalExpr = typeof tm.intervalExpr === 'string' && tm.intervalExpr.trim().length > 0;
          const hasDelay = typeof tm.delayMinutes === 'number' && Number.isFinite(tm.delayMinutes) && tm.delayMinutes > 0;
          if (!hasIntervalNum && !hasIntervalExpr && !hasDelay) {
            errors.push(`${owner}.timer.${tm.id} must define positive intervalMinutes, intervalExpr, or delayMinutes.`);
          }
          if (tm.delayMinutes !== undefined && !hasDelay) {
            errors.push(`${owner}.timer.${tm.id}.delayMinutes must be a positive finite number.`);
          }
          if (tm.repeating !== undefined && typeof tm.repeating !== 'boolean') {
            errors.push(`${owner}.timer.${tm.id}.repeating must be a boolean.`);
          }
          checkAst(`${owner}.timer.${tm.id}.intervalExpr`, tm.intervalExpr);
          checkAst(`${owner}.timer.${tm.id}.when`, tm.when);
          if (tm.activeModes !== undefined) {
            if (!Array.isArray(tm.activeModes) || tm.activeModes.some((mk: any) => typeof mk !== 'string' || !mk.trim())) {
              errors.push(`${owner}.timer.${tm.id}.activeModes must be an array of non-empty strings.`);
            } else if (modeIds.size > 0) {
              for (const mk of tm.activeModes) {
                if (!modeIds.has(mk)) {
                  errors.push(`${owner}.timer.${tm.id}.activeModes references unknown mode '${mk}'.`);
                }
              }
            }
          }
          if (!Array.isArray(tm.actions) || tm.actions.length === 0) {
            errors.push(`${owner}.timer.${tm.id}.actions must be a non-empty array.`);
          } else {
            for (let j = 0; j < tm.actions.length; j++) {
              if (!tm.actions[j] || typeof tm.actions[j].op !== 'string' || !tm.actions[j].op.trim()) {
                errors.push(`${owner}.timer.${tm.id}.actions[${j}].op must be a non-empty string.`);
              }
            }
          }
        }
      }
    }
    for (const h of def.hooks || []) {
      checkAst(`${owner}.hook.${h.id}.when`, h.when);
    }
  };
  for (const [iKey, iDef] of Object.entries(m.items || {})) {
    validateItemOrFacilityDef(`item.${iKey}`, iDef);
  }
  for (const [fKey, fDef] of Object.entries(m.facilities || {})) {
    validateItemOrFacilityDef(`facility.${fKey}`, fDef);
  }
  for (const [pKey, pDef] of Object.entries(m.powers || {})) {
    validateItemOrFacilityDef(`power.${pKey}`, pDef);
    checkAst(`power.${pKey}.disabledWhen`, pDef.disabledWhen);
  }
  const validImageRatings = new Set(['general', 'sensitive', 'questionable', 'explicit']);
  const customSlotIds = new Set<string>(
    Array.isArray(m.appearanceConfig?.slots) ? m.appearanceConfig!.slots.map((s) => String(s.id)).filter(Boolean) : []
  );
  const isAllowedSlot = (slot: unknown): boolean =>
    typeof slot === 'string' && (isValidAppearanceSlot(slot) || customSlotIds.has(slot));
  const validSlotList = [...APPEARANCE_SLOT_DEFS.map((d) => d.id), ...customSlotIds].join(', ');
  const validateAppearancePart = (owner: string, part: any, requireSlot: boolean) => {
    if (!part || typeof part !== 'object') {
      errors.push(`${owner} must be an object.`);
      return;
    }
    checkAst(`${owner}.when`, part.when);
    if (part.colorValue !== undefined && typeof part.colorValue !== 'string') {
      errors.push(`${owner}.colorValue must be a string.`);
    }
    if (part.throughProse !== undefined && typeof part.throughProse !== 'string') {
      errors.push(`${owner}.throughProse must be a string.`);
    }
    if (part.throughImageTags !== undefined && typeof part.throughImageTags !== 'string') {
      errors.push(`${owner}.throughImageTags must be a string.`);
    }
    if (part.imageRating !== undefined) {
      const norm = String(part.imageRating ?? '').trim().toLowerCase().replace(/^rating:/, '');
      if (!validImageRatings.has(norm)) {
        errors.push(`${owner}.imageRating must be one of: general, sensitive, questionable, explicit (got '${String(part.imageRating)}').`);
      }
    }
    if (requireSlot) {
      if (!isAllowedSlot(part.slot)) {
        errors.push(`${owner}.slot '${String(part.slot)}' is not a valid canonical appearance slot. Valid slots: ${validSlotList}`);
      }
    } else if (part.slot !== undefined && !isAllowedSlot(part.slot)) {
      errors.push(`${owner}.slot '${String(part.slot)}' is not a valid canonical appearance slot. Valid slots: ${validSlotList}`);
    }
    if (part.priority !== undefined && (typeof part.priority !== 'number' || !Number.isFinite(part.priority))) {
      errors.push(`${owner}.priority must be a finite number (got '${String(part.priority)}').`);
    }
    if (part.showBeneath !== undefined && typeof part.showBeneath !== 'boolean') {
      errors.push(`${owner}.showBeneath must be a boolean.`);
    }
    if (part.clear !== undefined && typeof part.clear !== 'boolean') {
      errors.push(`${owner}.clear must be a boolean.`);
    }
    if (part.coversSlots !== undefined) {
      if (!Array.isArray(part.coversSlots)) {
        errors.push(`${owner}.coversSlots must be an array of canonical appearance slot ids.`);
      } else {
        for (const s of part.coversSlots) {
          if (!isAllowedSlot(s)) {
            errors.push(`${owner}.coversSlots contains unknown slot '${String(s)}'. Valid slots: ${validSlotList}`);
          }
        }
      }
    }
    if (part.occludesSlots !== undefined) {
      if (!Array.isArray(part.occludesSlots)) {
        errors.push(`${owner}.occludesSlots must be an array of canonical appearance slot ids.`);
      } else {
        for (const s of part.occludesSlots) {
          if (!isAllowedSlot(s)) {
            errors.push(`${owner}.occludesSlots contains unknown slot '${String(s)}'. Valid slots: ${validSlotList}`);
          }
        }
      }
    }
  };
  const validateAppearanceDef = (owner: string, app?: any) => {
    if (!app) return;
    validateAppearancePart(owner, app, false);
    if (app.parts !== undefined) {
      if (!Array.isArray(app.parts)) {
        errors.push(`${owner}.parts must be an array.`);
      } else {
        for (let i = 0; i < app.parts.length; i++) {
          validateAppearancePart(`${owner}.parts[${i}]`, app.parts[i], true);
        }
      }
    }
  };
  for (const [rKey, rDef] of Object.entries(m.roles || {})) {
    validateAppearanceDef(`role.${rKey}.appearance`, rDef.appearance);
  }
  for (const [cKey, cDef] of Object.entries(m.classes || {})) {
    validateAppearanceDef(`class.${cKey}.appearance`, cDef.appearance);
  }
  for (const [iKey, iDef] of Object.entries(m.items || {})) {
    validateAppearanceDef(`item.${iKey}.appearance`, iDef.appearance);
    validateAppearanceDef(`item.${iKey}.damagedAppearance`, iDef.damagedAppearance);
    validateAppearanceDef(`item.${iKey}.disheveledAppearance`, iDef.disheveledAppearance);
    validateAppearanceDef(`item.${iKey}.shiftedAppearance`, iDef.shiftedAppearance);
    if (Array.isArray(iDef.modes)) {
      for (const md of iDef.modes) {
        if (md?.appearance) validateAppearanceDef(`item.${iKey}.mode.${md.id}.appearance`, md.appearance);
      }
    }
    for (const aa of iDef.activeActions || []) {
      for (const act of aa.actions || []) {
        if ((act as any)?.appearance) {
          validateAppearanceDef(`item.${iKey}.activeAction.${aa.id}.appearance`, (act as any).appearance);
        }
      }
    }
  }
  for (const [k, condDef] of Object.entries(m.conditions || {})) {
    validateAppearanceDef(`condition.${k}.appearance`, condDef.appearance);
  }
  for (const [k, restDef] of Object.entries(m.restraints?.restraints || {})) {
    validateAppearanceDef(`restraint.${k}.appearance`, restDef.appearance);
  }
  for (const [pKey, pDef] of Object.entries(m.powers || {})) {
    validateAppearanceDef(`power.${pKey}.appearance`, pDef.appearance);
  }
  for (const [ck, cDef] of Object.entries(m.resolution?.checks || {})) {
    validateActionTargeting(`check.${ck}`, (cDef as any).targeting);
    for (const cm of cDef.modifiers || []) {
      checkAst(`check.${ck}.modifier.${cm.id}.when`, cm.when);
      checkAst(`check.${ck}.modifier.${cm.id}.dieModExpr`, cm.dieModExpr);
      checkAst(`check.${ck}.modifier.${cm.id}.resultModExpr`, cm.resultModExpr);
    }
  }
  for (const sf of m.stage?.fields || []) {
    checkAst(`stage.field.${sf.key}.rollExpr`, sf.rollExpr);
  }
  if (m.sceneModes !== undefined) {
    if (!m.sceneModes || typeof m.sceneModes !== 'object' || Array.isArray(m.sceneModes)) {
      errors.push('sceneModes must be a plain object keyed by mode id.');
    } else {
      const roundScales = m.resolution?.roundScales;
      for (const [mKey, mDef] of Object.entries(m.sceneModes)) {
        if (!mDef || typeof mDef !== 'object' || Array.isArray(mDef)) {
          errors.push(`sceneModes.${mKey} must be an object.`);
          continue;
        }
        if (typeof mDef.label !== 'string' || !mDef.label.trim()) {
          errors.push(`sceneModes.${mKey}.label must be a non-empty string.`);
        }
        if (mDef.turnsMode !== undefined && !['active', 'paused', 'unchanged'].includes(mDef.turnsMode)) {
          errors.push(`sceneModes.${mKey}.turnsMode must be 'active', 'paused', or 'unchanged' (got '${String(mDef.turnsMode)}').`);
        }
        if (mDef.aiPlanner !== undefined && !['enabled', 'disabled', 'unchanged'].includes(mDef.aiPlanner)) {
          errors.push(`sceneModes.${mKey}.aiPlanner must be 'enabled', 'disabled', or 'unchanged' (got '${String(mDef.aiPlanner)}').`);
        }
        if (mDef.roundScale !== undefined && roundScales && !(mDef.roundScale in roundScales)) {
          errors.push(`sceneModes.${mKey}.roundScale references unknown roundScale '${mDef.roundScale}'.`);
        }
        if (mDef.context !== undefined) {
          const mc = mDef.context;
          if (!mc || typeof mc !== 'object' || Array.isArray(mc)) {
            errors.push(`sceneModes.${mKey}.context must be a plain object.`);
          } else {
            for (const bKey of [
              'includeNumericStatsInMemory',
              'includeAppearanceInMemory',
              'includeImageTagsInMemory',
              'includeLoadoutInMemory',
              'includeRelationsInMemory',
              'includeUniformPenaltiesInAn',
              'includeNextTurnInAn',
            ] as const) {
              if (mc[bKey] !== undefined && typeof mc[bKey] !== 'boolean' && typeof mc[bKey] !== 'string') {
                errors.push(`sceneModes.${mKey}.context.${bKey} must be a boolean or expression string.`);
              }
            }
            for (const nKey of ['maxMemoryChars', 'maxAnChars'] as const) {
              if (mc[nKey] !== undefined && (typeof mc[nKey] !== 'number' || !Number.isFinite(mc[nKey]) || mc[nKey]! <= 0)) {
                errors.push(`sceneModes.${mKey}.context.${nKey} must be a positive finite number.`);
              }
            }
            if (mc.priorityOverrides !== undefined) {
              if (!mc.priorityOverrides || typeof mc.priorityOverrides !== 'object' || Array.isArray(mc.priorityOverrides)) {
                errors.push(`sceneModes.${mKey}.context.priorityOverrides must be a plain object.`);
              } else {
                for (const [pk, pv] of Object.entries(mc.priorityOverrides)) {
                  if (pv !== undefined && (typeof pv !== 'number' || !Number.isFinite(pv))) {
                    errors.push(`sceneModes.${mKey}.context.priorityOverrides.${pk} must be a finite number.`);
                  }
                }
              }
            }
          }
        }
        for (const hookProp of ['onEnter', 'onExit'] as const) {
          const list = mDef[hookProp];
          if (list === undefined) continue;
          if (!Array.isArray(list)) {
            errors.push(`sceneModes.${mKey}.${hookProp} must be an array.`);
            continue;
          }
          for (let j = 0; j < list.length; j++) {
            if (!list[j] || typeof list[j].op !== 'string' || !list[j].op.trim()) {
              errors.push(`sceneModes.${mKey}.${hookProp}[${j}].op must be a non-empty string.`);
            }
          }
        }
      }
    }
  }
  if (m.defaultSceneMode !== undefined) {
    const modeKeys = m.sceneModes && typeof m.sceneModes === 'object' && !Array.isArray(m.sceneModes)
      ? Object.keys(m.sceneModes)
      : [];
    if (modeKeys.length > 0 && !(m.defaultSceneMode in m.sceneModes!)) {
      errors.push(`defaultSceneMode '${m.defaultSceneMode}' references unknown sceneMode.`);
    }
  }
  const declaredSceneModes = m.sceneModes && typeof m.sceneModes === 'object' && !Array.isArray(m.sceneModes)
    ? new Set(Object.keys(m.sceneModes))
    : new Set<string>();
  const validateModeList = (owner: string, modes?: any) => {
    if (modes === undefined) return;
    if (!Array.isArray(modes)) {
      errors.push(`${owner}.modes must be an array of mode ids.`);
      return;
    }
    for (const mid of modes) {
      if (typeof mid !== 'string' || !mid.trim()) {
        errors.push(`${owner}.modes must contain non-empty strings.`);
      } else if (declaredSceneModes.size > 0 && !declaredSceneModes.has(mid)) {
        errors.push(`${owner}.modes references unknown sceneMode '${mid}'.`);
      }
    }
  };
  for (const r of m.resources || []) {
    for (let i = 0; i < (r.stateBands || []).length; i++) {
      validateModeList(`resource.${r.key}.stateBands[${i}]`, r.stateBands![i].modes);
    }
  }
  for (const t of m.tracks || []) {
    for (let i = 0; i < (t.stateBands || []).length; i++) {
      validateModeList(`track.${t.key}.stateBands[${i}]`, t.stateBands![i].modes);
    }
  }
  for (const e of m.relationships?.edgeTypes || []) {
    validateModeList(`relationship.${e.key}`, e.modes);
  }
  for (const [ck, cDef] of Object.entries(m.conditions || {})) {
    validateModeList(`condition.${ck}.narrative`, cDef.narrative?.modes);
  }
  for (const [rk, rDef] of Object.entries(m.restraints?.restraints || {})) {
    validateModeList(`restraint.${rk}.narrative`, rDef.narrative?.modes);
    validateModeList(`restraint.${rk}.lock.narrative`, rDef.lock?.narrative?.modes);
  }
  const relEdgeKeys = new Set((m.relationships?.edgeTypes || []).map((e) => e.key));
  const trackDefKeys = new Set((m.tracks || []).map((t) => t.key));
  const validateObserverBlock = (owner: string, cfg: any) => {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      errors.push(`${owner} must be a plain object.`);
      return;
    }
    for (const bKey of [
      'enabled',
      'trackSlotDamage',
      'trackClothingState',
      'trackAchievements',
      'suggestSceneMode',
      'autoSwitchMode',
      'suggestNewNpcs',
      'suppressDamagePoolDeltas',
      'trackStage',
      'autoApplyStage',
    ]) {
      if (cfg[bKey] !== undefined && typeof cfg[bKey] !== 'boolean' && typeof cfg[bKey] !== 'string') {
        errors.push(`${owner}.${bKey} must be a boolean or expression string.`);
      }
    }
    for (const bKey of ['requireAchievementEvidence', 'dedupeDeterministicEvents']) {
      if (cfg[bKey] !== undefined && typeof cfg[bKey] !== 'boolean') {
        errors.push(`${owner}.${bKey} must be a boolean.`);
      }
    }
    for (const nKey of ['maxDeltaPerTurn', 'maxRelationshipDeltaPerTurn', 'maxTrackDeltaPerTurn', 'maxAchievementCandidates']) {
      if (cfg[nKey] !== undefined && (typeof cfg[nKey] !== 'number' || !Number.isFinite(cfg[nKey]) || cfg[nKey] <= 0)) {
        errors.push(`${owner}.${nKey} must be a positive finite number.`);
      }
    }
    for (const aKey of ['trackedResources', 'trackConditions', 'trackRelationships', 'trackedTracks', 'promptRules']) {
      if (cfg[aKey] !== undefined) {
        if (!Array.isArray(cfg[aKey]) || cfg[aKey].some((v: any) => typeof v !== 'string' || !v.trim())) {
          errors.push(`${owner}.${aKey} must be an array of non-empty strings.`);
        }
      }
    }
    if (Array.isArray(cfg.trackRelationships) && relEdgeKeys.size > 0) {
      for (const ek of cfg.trackRelationships) {
        if (typeof ek === 'string' && !relEdgeKeys.has(ek)) {
          errors.push(`${owner}.trackRelationships references unknown edgeType '${ek}'.`);
        }
      }
    }
    if (Array.isArray(cfg.trackedTracks) && trackDefKeys.size > 0) {
      for (const tk of cfg.trackedTracks) {
        if (typeof tk === 'string' && !trackDefKeys.has(tk)) {
          errors.push(`${owner}.trackedTracks references unknown track '${tk}'.`);
        }
      }
    }
  };
  if (m.observer) {
    validateObserverBlock('observer', m.observer);
  }
  for (const [mKey, mDef] of Object.entries(m.sceneModes || {})) {
    if (mDef && mDef.observer !== undefined) {
      validateObserverBlock(`sceneModes.${mKey}.observer`, mDef.observer);
    }
  }
  if (m.achievements !== undefined) {
    if (!m.achievements || typeof m.achievements !== 'object' || Array.isArray(m.achievements)) {
      errors.push('achievements must be a plain object keyed by achievement id.');
    } else {
      for (const [aKey, aDef] of Object.entries(m.achievements)) {
        if (!aDef || typeof aDef !== 'object' || Array.isArray(aDef)) {
          errors.push(`achievements.${aKey} must be an object.`);
          continue;
        }
        if (typeof aDef.title !== 'string' || !aDef.title.trim()) {
          errors.push(`achievements.${aKey}.title must be a non-empty string.`);
        }
        if (aDef.aiEvaluated !== false && (typeof aDef.criteria !== 'string' || !aDef.criteria.trim())) {
          errors.push(`achievements.${aKey}.criteria must be a non-empty string when aiEvaluated is not false.`);
        }
        if (aDef.aiEvaluated === false && (typeof aDef.when !== 'string' || !aDef.when.trim())) {
          errors.push(`achievements.${aKey} with aiEvaluated=false requires a 'when' expression.`);
        }
        if (aDef.when !== undefined) {
          checkAst(`achievements.${aKey}.when`, aDef.when);
        }
        for (const bKey of ['aiEvaluated', 'repeatable', 'hidden', 'exposeTitleInMemory'] as const) {
          if (aDef[bKey] !== undefined && typeof aDef[bKey] !== 'boolean') {
            errors.push(`achievements.${aKey}.${bKey} must be a boolean.`);
          }
        }
        if (aDef.priority !== undefined && (typeof aDef.priority !== 'number' || !Number.isFinite(aDef.priority))) {
          errors.push(`achievements.${aKey}.priority must be a finite number.`);
        }
        if (aDef.scope !== undefined && aDef.scope !== 'actor' && aDef.scope !== 'world') {
          errors.push(`achievements.${aKey}.scope must be 'actor' or 'world' (got '${String(aDef.scope)}').`);
        }
        validateModeList(`achievements.${aKey}`, aDef.modes);
        if (aDef.roles !== undefined) {
          if (!Array.isArray(aDef.roles) || aDef.roles.some((rk) => typeof rk !== 'string' || !rk.trim())) {
            errors.push(`achievements.${aKey}.roles must be an array of non-empty strings.`);
          } else if (roleKeys.size > 0) {
            for (const rk of aDef.roles) {
              if (!roleKeys.has(rk)) {
                errors.push(`achievements.${aKey}.roles references unknown role '${rk}'.`);
              }
            }
          }
        }
        if (aDef.onUnlock !== undefined) {
          if (!Array.isArray(aDef.onUnlock)) {
            errors.push(`achievements.${aKey}.onUnlock must be an array.`);
          } else {
            for (let j = 0; j < aDef.onUnlock.length; j++) {
              if (!aDef.onUnlock[j] || typeof aDef.onUnlock[j].op !== 'string' || !aDef.onUnlock[j].op.trim()) {
                errors.push(`achievements.${aKey}.onUnlock[${j}].op must be a non-empty string.`);
              }
            }
          }
        }
      }
    }
  }
  for (const sf of m.stage?.fields || []) {
    validateModeList(`stage.field.${sf.key}.narrative`, sf.narrative?.modes);
  }
  const validateSubOptions = (owner: string, subOptions: any) => {
    if (subOptions === undefined) return;
    if (!Array.isArray(subOptions) || subOptions.length === 0) {
      errors.push(`${owner}.subOptions must be a non-empty array.`);
      return;
    }
    for (let i = 0; i < subOptions.length; i++) {
      const sub = subOptions[i];
      if (!sub || typeof sub.label !== 'string' || !sub.label.trim()) {
        errors.push(`${owner}.subOptions[${i}].label must be a non-empty string.`);
        continue;
      }
      validateAppearanceDef(`${owner}.subOptions[${i}].appearance`, sub.appearance);
      if (sub.subtableRef && tableIds.size > 0 && !tableIds.has(sub.subtableRef)) {
        errors.push(`${owner}.subOptions[${i}].subtableRef references unknown table '${sub.subtableRef}'.`);
      }
      if (sub.subOptions !== undefined) {
        validateSubOptions(`${owner}.subOptions[${i}]`, sub.subOptions);
      }
    }
  };
  for (const [tKey, tDef] of Object.entries(m.tables || {})) {
    validateAppearanceDef(`table.${tKey}.appearanceTemplate`, tDef.appearanceTemplate);
    for (let i = 0; i < (tDef.positionalAppearanceTemplates || []).length; i++) {
      validateAppearanceDef(`table.${tKey}.positionalAppearanceTemplates[${i}]`, tDef.positionalAppearanceTemplates![i]);
    }
    for (const e of tDef.entries || []) {
      validateAppearanceDef(`table.${tKey}.entry.${e.range}.appearance`, e.appearance);
      validateSubOptions(`table.${tKey}.entry.${e.range}`, e.subOptions);
    }
    if (tDef.cellSubOptions) {
      for (const [cellKey, subList] of Object.entries(tDef.cellSubOptions)) {
        validateSubOptions(`table.${tKey}.cellSubOptions.${cellKey}`, subList);
      }
    }
  }
  checkAst('context.weatherLabelExpr', m.context?.weatherLabelExpr);
  for (let i = 0; i < (m.context?.inSceneSummaryLines || []).length; i++) {
    const sl = m.context!.inSceneSummaryLines![i];
    checkAst(`context.inSceneSummaryLines[${i}].when`, sl.when);
    checkAst(`context.inSceneSummaryLines[${i}].expr`, sl.expr);
  }
  for (const [pKey, pDef] of Object.entries(m.aiPrompts || {})) {
    if (Array.isArray(pDef)) {
      if (pDef.length === 0) {
        errors.push(`aiPrompts.${pKey} array must not be empty.`);
        continue;
      }
      for (let i = 0; i < pDef.length; i++) {
        const variant = pDef[i];
        if (!variant || typeof variant.systemPrompt !== 'string') {
          errors.push(`aiPrompts.${pKey}[${i}].systemPrompt must be a string.`);
        } else if (variant.when) {
          checkAst(`aiPrompts.${pKey}[${i}].when`, variant.when);
        }
      }
    } else if (!pDef || typeof pDef.systemPrompt !== 'string') {
      errors.push(`aiPrompts.${pKey}.systemPrompt must be a string.`);
    } else if (pDef.when) {
      checkAst(`aiPrompts.${pKey}.when`, pDef.when);
    }
  }
  const aiCheckIds = new Set(Object.keys(m.resolution?.checks || {}));
  const aiSpendIds = new Set((m.spendActions || []).map((s) => s.id));
  const aiItemKeys = new Set(Object.keys(m.items || {}));
  const aiActionIds = new Set((m.aiTurnActions || []).map((a) => a.id));
  checkAst('resolution.initiativeSource.skipTurnWhen', m.resolution?.initiativeSource?.skipTurnWhen);
  for (let i = 0; i < (m.aiTurnPlanner?.actionLocks || []).length; i++) {
    const lk = m.aiTurnPlanner!.actionLocks![i];
    if (!lk || typeof lk.id !== 'string' || !lk.id.trim()) {
      errors.push(`aiTurnPlanner.actionLocks[${i}].id is required.`);
    }
    if (!lk || typeof lk.when !== 'string' || !lk.when.trim()) {
      errors.push(`aiTurnPlanner.actionLocks[${i}].when is required.`);
    } else {
      checkAst(`aiTurnPlanner.actionLocks.${lk.id || i}.when`, lk.when);
    }
    if (!lk || typeof lk.cueTemplate !== 'string' || !lk.cueTemplate.trim()) {
      errors.push(`aiTurnPlanner.actionLocks[${i}].cueTemplate is required.`);
    }
    if (lk?.forceActionId && !aiActionIds.has(lk.forceActionId)) {
      errors.push(`aiTurnPlanner.actionLocks.${lk.id || i}.forceActionId references unknown aiTurnAction '${lk.forceActionId}'.`);
    }
  }
  for (let i = 0; i < (m.aiTurnActions || []).length; i++) {
    const act = m.aiTurnActions![i];
    if (!act || !act.id || typeof act.id !== 'string') {
      errors.push(`aiTurnActions[${i}].id is required.`);
      continue;
    }
    if (!['check', 'spend', 'table', 'item', 'power', 'narrative'].includes(act.kind)) {
      errors.push(`aiTurnActions.${act.id}.kind must be 'check', 'spend', 'table', 'item', 'power', or 'narrative'.`);
    }
    checkAst(`aiTurnActions.${act.id}.when`, act.when);
    checkAst(`aiTurnActions.${act.id}.weightExpr`, act.weightExpr);
    checkAst(`aiTurnActions.${act.id}.dcExpr`, act.dcExpr);
    checkAst(`aiTurnActions.${act.id}.targetWhen`, act.targetWhen);
    validateActionTargeting(`aiTurnActions.${act.id}`, act.targeting);
    if (act.kind === 'check' && act.checkId && aiCheckIds.size > 0 && !aiCheckIds.has(act.checkId)) {
      errors.push(`aiTurnActions.${act.id}.checkId references unknown check '${act.checkId}'.`);
    }
    if (act.kind === 'spend' && act.spendId && !aiSpendIds.has(act.spendId)) {
      errors.push(`aiTurnActions.${act.id}.spendId references unknown spendAction '${act.spendId}'.`);
    }
    if (act.kind === 'table' && act.tableId && tableIds.size > 0 && !tableIds.has(act.tableId)) {
      errors.push(`aiTurnActions.${act.id}.tableId references unknown table '${act.tableId}'.`);
    }
    if (act.kind === 'item' && act.itemKey && aiItemKeys.size > 0 && !aiItemKeys.has(act.itemKey)) {
      errors.push(`aiTurnActions.${act.id}.itemKey references unknown item '${act.itemKey}'.`);
    }
    if (act.kind === 'power' && (!act.powerKey || typeof act.powerKey !== 'string' || !act.powerKey.trim())) {
      errors.push(`aiTurnActions.${act.id}.powerKey is required when kind is 'power'.`);
    }
    if (act.onOutcomeActions && typeof act.onOutcomeActions === 'object') {
      for (const [outKey, outActs] of Object.entries(act.onOutcomeActions)) {
        if (!Array.isArray(outActs)) {
          errors.push(`aiTurnActions.${act.id}.onOutcomeActions.${outKey} must be an array.`);
          continue;
        }
        for (let j = 0; j < outActs.length; j++) {
          if (!outActs[j] || typeof outActs[j].op !== 'string' || !outActs[j].op.trim()) {
            errors.push(`aiTurnActions.${act.id}.onOutcomeActions.${outKey}[${j}].op must be a non-empty string.`);
          }
        }
      }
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
  const sheetSkills = m.ui?.sheet?.skills;
  if (sheetSkills !== undefined) {
    if (
      sheetSkills.topCount !== undefined &&
      (!Number.isInteger(sheetSkills.topCount) || sheetSkills.topCount < 1)
    ) {
      errors.push(`ui.sheet.skills.topCount must be an integer >= 1 (got '${sheetSkills.topCount}').`);
    }
    if (sheetSkills.sortByMod !== undefined && typeof sheetSkills.sortByMod !== 'boolean') {
      errors.push('ui.sheet.skills.sortByMod must be a boolean.');
    }
    if (sheetSkills.allowExpandAll !== undefined && typeof sheetSkills.allowExpandAll !== 'boolean') {
      errors.push('ui.sheet.skills.allowExpandAll must be a boolean.');
    }
  }

  for (const st of m.chargen || []) {
    if (st.chanceExpr) checkAst(`chargen.${st.id}.chanceExpr`, st.chanceExpr);
    if (st.kind === 'roll_flag' && st.config) {
      checkAst(`chargen.${st.id}.config.expr`, st.config.expr);
      for (const [rk, rExpr] of Object.entries(st.config.roleExprMap || {})) {
        checkAst(`chargen.${st.id}.config.roleExprMap.${rk}`, rExpr as string);
      }
    }
  }

  const checkIds = new Set(Object.keys(m.resolution?.checks || {}));
  if (m.resolution?.defaultCheckId && !checkIds.has(m.resolution.defaultCheckId)) {
    errors.push(`Missing defaultCheckId '${m.resolution.defaultCheckId}' in resolution.checks.`);
  }
  for (const chk of Object.values(m.resolution?.checks || {})) {
    if (chk.totalExpr) checkAst(`check.${chk.id}.totalExpr`, chk.totalExpr);
    if (chk.dcExpr) checkAst(`check.${chk.id}.dcExpr`, chk.dcExpr);
    if (chk.opposedDefendExpr) checkAst(`check.${chk.id}.opposedDefendExpr`, chk.opposedDefendExpr);
    for (const v of chk.variables || []) checkAst(`check.${chk.id}.var.${v.key}`, v.expr);
    for (const out of chk.outcomes || []) checkAst(`check.${chk.id}.outcome.${out.id}.when`, out.when);
    for (const mod of chk.modifiers || []) checkAst(`check.${chk.id}.modifier.${mod.id}.when`, mod.when);
    for (const st of chk.steps || []) {
      if (st.checkId && !checkIds.has(st.checkId)) {
        errors.push(`Check '${chk.id}' step '${st.id}' references unknown checkId '${st.checkId}'.`);
      }
    }
  }
  if (m.resolution?.unarmedWeapon) {
    checkAst('resolution.unarmedWeapon.damageExpr', m.resolution.unarmedWeapon.damageExpr);
    checkAst('resolution.unarmedWeapon.critDamageExpr', m.resolution.unarmedWeapon.critDamageExpr);
  }
  for (const [iKey, iDef] of Object.entries(m.items || {})) {
    if (iDef?.weapon) {
      checkAst(`item.${iKey}.weapon.damageExpr`, iDef.weapon.damageExpr);
      checkAst(`item.${iKey}.weapon.critDamageExpr`, iDef.weapon.critDamageExpr);
    }
  }
  for (const sa of m.spendActions || []) {
    checkAst(`spendAction.${sa.id}.requiresExpr`, sa.requiresExpr);
    checkAst(`spendAction.${sa.id}.payoutExpr`, sa.payoutExpr);
  }

  // Layer cross-refs for restraints
  const VALID_GAG_STYLES = new Set(['default', 'muffled', 'ring', 'bit', 'muzzle', 'heavy', 'sealed']);
  const checkGagMeta = (label: string, obj: any) => {
    if (!obj || typeof obj !== 'object') return;
    if (obj.gagLevel !== undefined && (typeof obj.gagLevel !== 'number' || !Number.isFinite(obj.gagLevel) || obj.gagLevel < 0 || obj.gagLevel > 20)) {
      errors.push(`${label}.gagLevel must be a finite number between 0 and 20.`);
    }
    if (obj.gagStyle !== undefined && !VALID_GAG_STYLES.has(obj.gagStyle)) {
      errors.push(`${label}.gagStyle '${String(obj.gagStyle)}' must be one of: ${Array.from(VALID_GAG_STYLES).join(', ')}.`);
    }
  };
  for (const [iKey, iDef] of Object.entries(m.items || {})) {
    checkGagMeta(`items.${iKey}`, iDef);
    if (iDef?.restraint) checkGagMeta(`items.${iKey}.restraint`, iDef.restraint);
  }
  for (const [cKey, cDef] of Object.entries(m.conditions || {})) {
    checkGagMeta(`conditions.${cKey}`, cDef);
  }
  const layerIds = new Set((m.equipment?.layers || []).map((l) => l.id));
  for (const [rKey, rDef] of Object.entries(m.restraints?.restraints || {})) {
    checkGagMeta(`restraints.${rKey}`, rDef);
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

  // actorGenerator cross-refs
  if (m.actorGenerator) {
    const tables = m.tables || {};
    const roles = m.roles || {};
    const hasRoles = Object.keys(roles).length > 0;
    for (const ax of m.actorGenerator.axes || []) {
      const hasStaticTable = typeof ax?.tableId === 'string' && ax.tableId.trim().length > 0;
      const byAxisTables = ax?.tableByAxis?.tables && typeof ax.tableByAxis.tables === 'object' ? ax.tableByAxis.tables : null;
      const hasByAxisTables = !!byAxisTables && Object.keys(byAxisTables).length > 0;
      if (!hasStaticTable && !hasByAxisTables) {
        errors.push(`actorGenerator axis '${ax?.key}' must specify tableId or non-empty tableByAxis.tables.`);
      }
      if (hasStaticTable && !(ax.tableId! in tables)) {
        errors.push(`actorGenerator axis '${ax?.key}' references unknown tableId '${ax.tableId}'.`);
      }
      if (ax?.tableByAxis !== undefined) {
        if (!ax.tableByAxis || typeof ax.tableByAxis.axisKey !== 'string' || !ax.tableByAxis.axisKey.trim()) {
          errors.push(`actorGenerator axis '${ax?.key}' tableByAxis.axisKey must be a non-empty string.`);
        }
        if (byAxisTables) {
          for (const [ak, tblId] of Object.entries(byAxisTables)) {
            if (!tblId || !(tblId in tables)) {
              errors.push(`actorGenerator axis '${ax?.key}' tableByAxis['${ak}'] references unknown tableId '${tblId}'.`);
            }
          }
        }
      }
    }
    const tierTbl = m.actorGenerator.levelScaling?.tierTableId;
    if (tierTbl && !(tierTbl in tables)) {
      errors.push(`actorGenerator.levelScaling references unknown tierTableId '${tierTbl}'.`);
    }
    const checkEpithetList = (label: string, val: any) => {
      if (val === undefined) return;
      if (!Array.isArray(val) || val.some((s: any) => typeof s !== 'string' || !s.trim())) {
        errors.push(`${label} must be an array of non-empty strings.`);
      }
    };
    const checkEpithetMap = (label: string, val: any) => {
      if (val === undefined) return;
      if (!val || typeof val !== 'object' || Array.isArray(val)) {
        errors.push(`${label} must be an object mapping keys to arrays of non-empty strings.`);
        return;
      }
      for (const [k, list] of Object.entries(val)) {
        if (!k.trim()) {
          errors.push(`${label} contains an empty key.`);
          continue;
        }
        checkEpithetList(`${label}.${k}`, list);
      }
    };
    for (const preset of m.actorGenerator.presets || []) {
      if (hasRoles && preset?.role && !(preset.role in roles)) {
        errors.push(`actorGenerator preset '${preset.id}' references unknown role '${preset.role}'.`);
      }
      checkEpithetList(`actorGenerator.presets.${preset?.id || '?'}.spawnEpithets`, preset?.spawnEpithets);
    }
    const presetIds = new Set((m.actorGenerator.presets || []).map((p) => p.id));
    for (const enc of m.actorGenerator.encounterTemplates || []) {
      for (const sp of enc.spawns || []) {
        if (sp.presetId && presetIds.size > 0 && !presetIds.has(sp.presetId)) {
          errors.push(`actorGenerator encounterTemplate '${enc.id}' references unknown presetId '${sp.presetId}'.`);
        }
        if (sp.countExpr) checkAst(`actorGenerator.encounterTemplate.${enc.id}.countExpr`, sp.countExpr);
        checkEpithetList(`actorGenerator.encounterTemplate.${enc.id}.spawns.spawnEpithets`, sp?.spawnEpithets);
      }
    }
    checkEpithetList('actorGenerator.spawnEpithets', m.actorGenerator.spawnEpithets);
    checkEpithetMap('actorGenerator.spawnEpithetsByRole', m.actorGenerator.spawnEpithetsByRole);
    checkEpithetMap('actorGenerator.spawnEpithetsByType', m.actorGenerator.spawnEpithetsByType);
    checkAst('actorGenerator.juvenileWhenExpr', m.actorGenerator.juvenileWhenExpr);
    checkAst('actorGenerator.suppressAdultAppearanceWhenExpr', m.actorGenerator.suppressAdultAppearanceWhenExpr);
    if (m.actorGenerator.exactAge) {
      const ea = m.actorGenerator.exactAge;
      for (const k of ['minAge', 'maxAge', 'defaultAge'] as const) {
        if (ea[k] !== undefined && (typeof ea[k] !== 'number' || !Number.isFinite(ea[k]))) {
          errors.push(`actorGenerator.exactAge.${k} must be a finite number.`);
        }
      }
      if (
        typeof ea.minAge === 'number' &&
        Number.isFinite(ea.minAge) &&
        typeof ea.maxAge === 'number' &&
        Number.isFinite(ea.maxAge) &&
        ea.minAge > ea.maxAge
      ) {
        errors.push(`actorGenerator.exactAge.minAge (${ea.minAge}) must be <= maxAge (${ea.maxAge}).`);
      }
    }
    for (const pool of m.actorGenerator.appearancePools || []) {
      if (!isAllowedSlot(pool?.slot)) {
        errors.push(`actorGenerator.appearancePools references invalid appearance slot '${pool?.slot}'.`);
      }
      if (!pool?.tableId || !(pool.tableId in tables)) {
        errors.push(`actorGenerator.appearancePools slot '${pool?.slot}' references unknown tableId '${pool?.tableId}'.`);
      }
      if (pool?.tableByAxis?.tables && typeof pool.tableByAxis.tables === 'object') {
        for (const [ak, tblId] of Object.entries(pool.tableByAxis.tables)) {
          if (!tblId || !(tblId in tables)) {
            errors.push(`actorGenerator.appearancePools slot '${pool?.slot}' tableByAxis['${ak}'] references unknown tableId '${tblId}'.`);
          }
        }
      }
    }
    if (m.actorGenerator.nameTablesByKey && typeof m.actorGenerator.nameTablesByKey === 'object') {
      for (const [nk, tblId] of Object.entries(m.actorGenerator.nameTablesByKey)) {
        if (!tblId || !(tblId in tables)) {
          errors.push(`actorGenerator.nameTablesByKey['${nk}'] references unknown tableId '${tblId}'.`);
        }
      }
    }
  }
  if (m.stage?.weatherTables) {
    const stageTables = m.tables || {};
    for (const [wm, tid] of Object.entries(m.stage.weatherTables)) {
      if (tid && !(tid in stageTables)) {
        errors.push(`stage.weatherTables.${wm} references unknown tableId '${tid}'.`);
      }
    }
  }
  for (const g of m.equipment?.slotGroups || []) {
    for (const s of g.slots || []) {
      checkAst(`equipment.slotGroups.${g.id}.${s.key}.skipPenaltyWhen`, s.skipPenaltyWhen);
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

  const checkConditionalFlag = (label: string, val: any) => {
    if (val === undefined) return;
    if (typeof val === 'boolean') return;
    if (typeof val === 'string') {
      checkAst(label, val);
      return;
    }
    errors.push(`${label} must be a boolean or expression string.`);
  };

  if (m.settings !== undefined) {
    if (!Array.isArray(m.settings)) {
      errors.push('settings must be an array.');
    } else {
      const seenKeys = new Set<string>();
      for (let i = 0; i < m.settings.length; i++) {
        const s = m.settings[i] as any;
        if (!s || typeof s !== 'object' || Array.isArray(s)) {
          errors.push(`settings[${i}] must be an object.`);
          continue;
        }
        if (typeof s.key !== 'string' || !s.key.trim()) {
          errors.push(`settings[${i}].key must be a non-empty string.`);
          continue;
        }
        if (seenKeys.has(s.key)) {
          errors.push(`Duplicate setting key '${s.key}'.`);
        }
        seenKeys.add(s.key);
        if (typeof s.label !== 'string' || !s.label.trim()) {
          errors.push(`settings.${s.key}.label must be a non-empty string.`);
        }
        if (s.type === 'boolean') {
          if (typeof s.default !== 'boolean') {
            errors.push(`settings.${s.key}.default must be a boolean.`);
          }
        } else if (s.type === 'enum') {
          if (!Array.isArray(s.options) || s.options.length === 0) {
            errors.push(`settings.${s.key}.options must be a non-empty array for enum settings.`);
          } else {
            const optVals = s.options.map((o: any) => (typeof o === 'string' ? o : String(o?.value ?? '')));
            if (typeof s.default !== 'string' || !optVals.includes(s.default)) {
              errors.push(`settings.${s.key}.default '${String(s.default)}' must match one of options.`);
            }
          }
        } else if (s.type === 'number') {
          if (typeof s.default !== 'number' || !Number.isFinite(s.default)) {
            errors.push(`settings.${s.key}.default must be a finite number.`);
          }
          if (s.min !== undefined && (typeof s.min !== 'number' || !Number.isFinite(s.min))) {
            errors.push(`settings.${s.key}.min must be a finite number.`);
          }
          if (s.max !== undefined && (typeof s.max !== 'number' || !Number.isFinite(s.max))) {
            errors.push(`settings.${s.key}.max must be a finite number.`);
          }
          if (typeof s.min === 'number' && typeof s.max === 'number' && s.min > s.max) {
            errors.push(`settings.${s.key}.min (${s.min}) cannot exceed max (${s.max}).`);
          }
          if (s.step !== undefined && (typeof s.step !== 'number' || !Number.isFinite(s.step) || s.step <= 0)) {
            errors.push(`settings.${s.key}.step must be a positive finite number.`);
          }
        } else {
          errors.push(`settings.${s.key}.type '${String(s.type)}' must be boolean, enum, or number.`);
        }
        if (s.when !== undefined) checkAst(`settings.${s.key}.when`, s.when);
      }
    }
  }

  if (m.speechGag !== undefined) {
    const sg = m.speechGag as any;
    if (!sg || typeof sg !== 'object' || Array.isArray(sg)) {
      errors.push('speechGag must be an object.');
    } else {
      for (const k of ['enabled', 'garbleActionQuotes', 'partialHintInAn'] as const) {
        checkConditionalFlag(`speechGag.${k}`, sg[k]);
      }
      for (const k of ['fullCapabilities', 'partialCapabilities'] as const) {
        if (sg[k] !== undefined && (!Array.isArray(sg[k]) || sg[k].some((s: any) => typeof s !== 'string' || !s.trim()))) {
          errors.push(`speechGag.${k} must be an array of non-empty strings.`);
        }
      }
      for (const [k, min, max] of [
        ['partialBaseLevel', 0, 20],
        ['fullBaseLevel', 0, 20],
        ['tightnessStep', 0, 10],
        ['stackingBonus', 0, 10],
      ] as const) {
        if (sg[k] !== undefined && (typeof sg[k] !== 'number' || !Number.isFinite(sg[k]) || sg[k] < min || sg[k] > max)) {
          errors.push(`speechGag.${k} must be a finite number between ${min} and ${max}.`);
        }
      }
      for (const k of ['preserveEmotes', 'preserveOoc'] as const) {
        if (sg[k] !== undefined && typeof sg[k] !== 'boolean') {
          errors.push(`speechGag.${k} must be a boolean.`);
        }
      }
    }
  }

  const obsStageFieldKeys = new Set((m.stage?.fields || []).map((f) => f.key));
  for (const sf of m.stage?.fields || []) {
    if (sf?.when !== undefined) checkAst(`stage.fields.${sf.key}.when`, sf.when);
  }
  for (const sa of m.spendActions || []) {
    if (sa?.when !== undefined) checkAst(`spendActions.${sa.id}.when`, sa.when);
  }
  if (m.observer) {
    for (const k of ['trackSlotDamage', 'trackClothingState', 'trackAchievements', 'suggestSceneMode', 'autoSwitchMode', 'suggestNewNpcs', 'trackStage', 'autoApplyStage'] as const) {
      checkConditionalFlag(`observer.${k}`, (m.observer as any)[k]);
    }
    if (Array.isArray(m.observer.trackStageFields) && obsStageFieldKeys.size > 0) {
      for (const fk of m.observer.trackStageFields) {
        if (!obsStageFieldKeys.has(fk)) errors.push(`observer.trackStageFields references unknown stage field '${fk}'.`);
      }
    }
  }
  if (m.context) {
    for (const k of ['includeAppearanceInMemory', 'includeImageTagsInMemory', 'includeNumericStatsInMemory', 'includeNextTurnInAn'] as const) {
      checkConditionalFlag(`context.${k}`, (m.context as any)[k]);
    }
  }
  for (const [mk, mv] of Object.entries(m.sceneModes || {})) {
    if (mv?.observer) {
      for (const k of ['enabled', 'trackSlotDamage', 'trackClothingState', 'trackAchievements', 'suggestSceneMode', 'autoSwitchMode', 'suggestNewNpcs', 'suppressDamagePoolDeltas', 'trackStage', 'autoApplyStage'] as const) {
        checkConditionalFlag(`sceneModes.${mk}.observer.${k}`, (mv.observer as any)[k]);
      }
      if (Array.isArray(mv.observer.trackStageFields) && obsStageFieldKeys.size > 0) {
        for (const fk of mv.observer.trackStageFields) {
          if (!obsStageFieldKeys.has(fk)) errors.push(`sceneModes.${mk}.observer.trackStageFields references unknown stage field '${fk}'.`);
        }
      }
    }
    if (mv?.context) {
      for (const k of ['includeNumericStatsInMemory', 'includeAppearanceInMemory', 'includeImageTagsInMemory', 'includeLoadoutInMemory', 'includeRelationsInMemory', 'includeUniformPenaltiesInAn', 'includeNextTurnInAn'] as const) {
        checkConditionalFlag(`sceneModes.${mk}.context.${k}`, (mv.context as any)[k]);
      }
    }
  }
  for (const h of m.hooks || []) {
    for (let i = 0; i < (h.actions || []).length; i++) {
      if (h.actions[i]?.when !== undefined) checkAst(`hooks.${h.id}.actions[${i}].when`, h.actions[i].when);
    }
  }

  if (m.storyStart !== undefined) {
    const ss = m.storyStart as any;
    if (!ss || typeof ss !== 'object' || Array.isArray(ss)) {
      errors.push('storyStart must be a plain object.');
    } else {
      checkConditionalFlag('storyStart.autoRollStage', ss.autoRollStage);
      checkConditionalFlag('storyStart.autoRollWeather', ss.autoRollWeather);
      const validModes = new Set(['ai_scene', 'editor_generate', 'manual']);
      if (ss.defaultLaunchMode !== undefined && !validModes.has(ss.defaultLaunchMode)) {
        errors.push(`storyStart.defaultLaunchMode '${ss.defaultLaunchMode}' must be one of ai_scene, editor_generate, manual.`);
      }
      const presetIds = new Set((m.actorGenerator?.presets || []).map((p) => p.id));
      const encIds = new Set((m.actorGenerator?.encounterTemplates || []).map((e) => e.id));
      const scenarios = Array.isArray(ss.scenarios) ? ss.scenarios : [];
      const scenarioIds = new Set<string>();
      for (const sc of scenarios) {
        if (!sc || typeof sc !== 'object' || !sc.id || typeof sc.id !== 'string' || !sc.id.trim()) {
          errors.push('storyStart scenario must have a non-empty string id.');
          continue;
        }
        if (!sc.label || typeof sc.label !== 'string' || !sc.label.trim()) {
          errors.push(`storyStart scenario '${sc.id}' must have a non-empty string label.`);
        }
        scenarioIds.add(sc.id);
        if (sc.sceneMode && m.sceneModes && Object.keys(m.sceneModes).length > 0 && !(sc.sceneMode in m.sceneModes)) {
          errors.push(`storyStart scenario '${sc.id}' references unknown sceneMode '${sc.sceneMode}'.`);
        }
        if (Array.isArray(sc.spawnPresetIds) && presetIds.size > 0) {
          for (const pid of sc.spawnPresetIds) {
            if (!presetIds.has(pid)) {
              errors.push(`storyStart scenario '${sc.id}' references unknown spawnPresetId '${pid}'.`);
            }
          }
        }
        if (sc.encounterTemplateId && encIds.size > 0 && !encIds.has(sc.encounterTemplateId)) {
          errors.push(`storyStart scenario '${sc.id}' references unknown encounterTemplateId '${sc.encounterTemplateId}'.`);
        }
      }
      if (ss.defaultScenarioId && scenarios.length > 0 && !scenarioIds.has(ss.defaultScenarioId)) {
        errors.push(`storyStart.defaultScenarioId '${ss.defaultScenarioId}' not found in storyStart.scenarios.`);
      }
    }
  }
  if (m.context && typeof m.context === 'object') {
    for (const bKey of ['omitMetaLabelsInMemory', 'useFullStatLabelsInMemory'] as const) {
      if ((m.context as any)[bKey] !== undefined && typeof (m.context as any)[bKey] !== 'boolean') {
        errors.push(`context.${bKey} must be a boolean.`);
      }
    }
  }
  if (m.characterLorebook !== undefined) {
    const cl = m.characterLorebook as any;
    if (!cl || typeof cl !== 'object' || Array.isArray(cl)) {
      errors.push('characterLorebook must be a plain object.');
    } else {
      if (typeof cl.enabled !== 'boolean') {
        errors.push('characterLorebook.enabled must be a boolean.');
      }
      for (const bKey of [
        'forceActivateInScene',
        'keywordActivateOffstage',
        'dedupeFromMemory',
        'includeReadableSystemLines',
      ] as const) {
        if (cl[bKey] !== undefined && typeof cl[bKey] !== 'boolean') {
          errors.push(`characterLorebook.${bKey} must be a boolean.`);
        }
      }
      for (const sKey of ['defaultCategoryName', 'entryNameTemplate'] as const) {
        if (cl[sKey] !== undefined && (typeof cl[sKey] !== 'string' || !cl[sKey].trim())) {
          errors.push(`characterLorebook.${sKey} must be a non-empty string.`);
        }
      }
      if (!Array.isArray(cl.categories)) {
        errors.push('characterLorebook.categories must be an array.');
      } else {
        for (let i = 0; i < cl.categories.length; i++) {
          const cat = cl.categories[i];
          if (!cat || typeof cat !== 'object' || Array.isArray(cat)) {
            errors.push(`characterLorebook.categories[${i}] must be an object.`);
            continue;
          }
          if (typeof cat.id !== 'string' || !cat.id.trim()) {
            errors.push(`characterLorebook.categories[${i}].id must be a non-empty string.`);
          }
          if (typeof cat.name !== 'string' || !cat.name.trim()) {
            errors.push(`characterLorebook.categories[${i}].name must be a non-empty string.`);
          }
          if (cat.roles !== undefined && (!Array.isArray(cat.roles) || cat.roles.some((r: any) => typeof r !== 'string' || !r.trim()))) {
            errors.push(`characterLorebook.categories[${i}].roles must be an array of non-empty strings.`);
          }
          if (cat.when !== undefined) {
            checkAst(`characterLorebook.categories[${i}].when`, cat.when);
          }
          for (const bKey of ['default', 'enabled'] as const) {
            if (cat[bKey] !== undefined && typeof cat[bKey] !== 'boolean') {
              errors.push(`characterLorebook.categories[${i}].${bKey} must be a boolean.`);
            }
          }
        }
      }
    }
  }
  const checkProfileFields = (owner: string, pfs: any) => {
    if (!Array.isArray(pfs)) return;
    for (let i = 0; i < pfs.length; i++) {
      if (pfs[i]?.exposeToMemory !== undefined && typeof pfs[i].exposeToMemory !== 'boolean') {
        errors.push(`${owner}[${i}].exposeToMemory must be a boolean.`);
      }
    }
  };
  checkProfileFields('ui.profileFields', m.ui?.profileFields);
  for (const [rKey, rDef] of Object.entries(m.roles || {})) {
    checkProfileFields(`roles.${rKey}.profileFields`, rDef?.profileFields);
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Validates a single custom overlay entry against the stock base manifest.
 * Strictly forbids overriding or colliding with stock base manifest keys.
 */
export function validateOverlayEntryAgainstBase(
  baseManifest: RulesetManifest,
  currentOverlay: RulesetOverlay | null | undefined,
  section: HomebrewTargetSection,
  key: string,
  entry: any,
  opts: { isEdit?: boolean; registry?: Record<string, RulesetManifest> } = {}
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const cleanKey = String(key || '').trim();

  if (!cleanKey) {
    return { ok: false, errors: ['Entry key / tableId is required.'], warnings };
  }
  if (!entry || typeof entry !== 'object') {
    return { ok: false, errors: ['Entry definition must be an object.'], warnings };
  }

  if (section === 'tableAdditions') {
    const tDef = baseManifest.tables?.[cleanKey];
    if (!tDef) {
      errors.push(`Target table '${cleanKey}' does not exist in '${baseManifest.id}'.`);
    } else if (tDef.kind !== 'list_1d') {
      errors.push(`Target table '${cleanKey}' must be a list_1d table (got '${tDef.kind}').`);
    }
    if (typeof entry.label !== 'string' || !entry.label.trim()) {
      errors.push('Table entry requires a non-empty string label.');
    }
    if (errors.length > 0) return { ok: false, errors, warnings };
  } else {
    const stockMap: Record<string, any> | undefined =
      section === 'restraints'
        ? baseManifest.restraints?.restraints
        : (baseManifest as any)[section];
    if (stockMap && Object.prototype.hasOwnProperty.call(stockMap, cleanKey)) {
      return {
        ok: false,
        errors: [`Key '${cleanKey}' belongs to a stock base entry; editing or overriding stock entries is disabled. Choose a unique key.`],
        warnings,
      };
    }
    const overlayMap: Record<string, any> | undefined = (currentOverlay as any)?.[section];
    if (!opts.isEdit && overlayMap && Object.prototype.hasOwnProperty.call(overlayMap, cleanKey)) {
      return {
        ok: false,
        errors: [`Custom entry '${cleanKey}' already exists; edit it or pick a new key.`],
        warnings,
      };
    }
  }

  const nextOverlay: RulesetOverlay = currentOverlay
    ? JSON.parse(JSON.stringify(currentOverlay))
    : {
        overlaySchemaVersion: 1,
        targetRulesetId: baseManifest.id,
        updatedAt: new Date().toISOString(),
      };

  if (section === 'tableAdditions') {
    if (!nextOverlay.tableAdditions) nextOverlay.tableAdditions = {};
    const list = Array.isArray(nextOverlay.tableAdditions[cleanKey])
      ? nextOverlay.tableAdditions[cleanKey]
      : [];
    const entryId = String(entry.id || `hb_${Date.now()}`);
    const normalized = { ...entry, id: entryId };
    const idx = list.findIndex((x) => x.id === entryId);
    if (idx >= 0) list[idx] = normalized;
    else list.push(normalized);
    nextOverlay.tableAdditions[cleanKey] = list;
  } else {
    if (!(nextOverlay as any)[section]) (nextOverlay as any)[section] = {};
    (nextOverlay as any)[section][cleanKey] = {
      ...entry,
      ...(section !== 'conditions' && section !== 'restraints' ? { key: cleanKey } : {}),
      ...(section === 'conditions' ? { key: cleanKey } : {}),
    };
  }

  const merged = applyManifestOverlay(baseManifest, nextOverlay);
  const rep = validateManifest(merged, opts.registry || {});
  return {
    ok: rep.ok && errors.length === 0,
    errors: [...errors, ...rep.errors],
    warnings: [...warnings, ...rep.warnings],
  };
}
