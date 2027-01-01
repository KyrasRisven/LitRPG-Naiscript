import type {
  ActorRuntimeState,
  CompiledRuleset,
  FacilityDef,
  ItemCombatModDef,
  ItemDef,
  ModifierBundle,
  PowerDef,
  RuleHook,
  StoreState,
  TraitDef,
} from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';

export interface AggregatedItemMods {
  statMods: Record<string, number>;
  statMults: Record<string, number>;
  attrOverrides: Record<string, { min?: number; max?: number; set?: number; disable?: boolean; defaultValue?: number; modExpr?: string }>;
  disabledAttrs: Set<string>;
  blocksCapabilities: Set<string>;
  derivedOverrides: Record<string, { formulaExpr?: string; min?: number; max?: number }>;
  dieMod: number;
  resultMod: number;
  stressTakenMod: number;
  stressTakenMult: number;
  stressCapExpr: string | null;
  resourceCapExpr: Record<string, string>;
  damageTypeImmunities: Set<string>;
  resourceGainMod: Record<string, number>;
  resourceGainMult: Record<string, number>;
  blockResourceGain: Set<string>;
  blockResourceSpend: Set<string>;
  blockResourceLoss: Set<string>;
  blockSpendActions: Set<string>;
  decayRateMult: Record<string, number>;
  immuneUniformPenalty: boolean;
  actsAsUniform: boolean;
  immuneSlotGroupIds: Set<string>;
  actsAsSlotGroupIds: Set<string>;
  sidelined: boolean;
  combatMods: ItemCombatModDef[];
  spendDieRemap: Record<string, Record<string, number>>;
  splitResourceGains: Array<{
    itemKey: string;
    resource: string;
    ratio: number;
    counterKey: string;
    promoteAt?: number;
    promoteRole?: string;
    promoteName?: string;
    promoteTraits?: string[];
  }>;
  autoFailFaces: Set<number>;
  equipCostMods: Array<{ matchKeys?: string[]; matchTags?: string[]; mult?: number; set?: number; add?: number }>;
}

export function getItemDef(compiled: CompiledRuleset, keyOrNameOrRoll?: string | number): ItemDef | undefined {
  const items = compiled.manifest.items;
  if (!items || keyOrNameOrRoll === undefined || keyOrNameOrRoll === null) return undefined;
  const raw = String(keyOrNameOrRoll).trim();
  if (!raw) return undefined;
  if (items[raw]) return items[raw];
  if (items[`item_${raw}`]) return items[`item_${raw}`];
  const low = raw.toLowerCase();
  for (const def of Object.values(items)) {
    if (
      def.key.toLowerCase() === low ||
      def.name.toLowerCase() === low ||
      (def.rollCode && def.rollCode === raw)
    ) {
      return def;
    }
  }
  return undefined;
}

export function getFacilityDef(compiled: CompiledRuleset, keyOrNameOrRoll?: string | number): FacilityDef | undefined {
  if (keyOrNameOrRoll === undefined || keyOrNameOrRoll === null) return undefined;
  const raw = String(keyOrNameOrRoll).trim();
  if (!raw) return undefined;
  const facs = compiled.manifest.facilities;
  if (facs) {
    if (facs[raw]) return facs[raw];
    if (facs[`fac_${raw}`]) return facs[`fac_${raw}`];
    if (facs[`item_${raw}`]) return facs[`item_${raw}`];
    const low = raw.toLowerCase();
    for (const def of Object.values(facs)) {
      if (
        def.key.toLowerCase() === low ||
        def.name.toLowerCase() === low ||
        (def.rollCode && def.rollCode === raw)
      ) {
        return def;
      }
    }
  }
  const unified = getItemDef(compiled, raw);
  if (unified && (unified.kind === 'facility' || unified.scope === 'stage')) {
    return unified;
  }
  return undefined;
}

export function getPowerDef(compiled: CompiledRuleset, keyOrName?: string): PowerDef | undefined {
  const powers = compiled.manifest.powers;
  if (!powers || keyOrName === undefined || keyOrName === null) return undefined;
  const raw = String(keyOrName).trim();
  if (!raw) return undefined;
  if (powers[raw]) return powers[raw];
  if (powers[`power_${raw}`]) return powers[`power_${raw}`];
  const low = raw.toLowerCase();
  for (const def of Object.values(powers)) {
    if (def.key.toLowerCase() === low || def.name.toLowerCase() === low) {
      return def;
    }
  }
  return undefined;
}

export function getTraitDef(compiled: CompiledRuleset, keyOrName?: string): TraitDef | undefined {
  const traitDefs = (compiled.manifest as any).traits;
  if (!traitDefs || keyOrName === undefined || keyOrName === null) return undefined;
  const raw = String(keyOrName).trim();
  if (!raw) return undefined;
  const needle = raw.toLowerCase();
  if (Array.isArray(traitDefs)) {
    for (const td of traitDefs) {
      if (!td) continue;
      if (String(td.key || '').trim().toLowerCase() === needle || String(td.name || '').trim().toLowerCase() === needle) {
        return td as TraitDef;
      }
    }
    return undefined;
  }
  if (typeof traitDefs === 'object') {
    if (traitDefs[raw]) return { key: raw, ...traitDefs[raw] } as TraitDef;
    for (const [k, td] of Object.entries(traitDefs as Record<string, any>)) {
      if (!td) continue;
      if (k.trim().toLowerCase() === needle || String(td.key || '').trim().toLowerCase() === needle || String(td.name || '').trim().toLowerCase() === needle) {
        return { key: td.key || k, ...td } as TraitDef;
      }
    }
  }
  return undefined;
}

export function formatEffectSummary(
  compiled: CompiledRuleset,
  powerDef?: PowerDef,
  traitDef?: TraitDef,
  fallbackSummary?: string
): string {
  const summary = String(fallbackSummary || powerDef?.summary || traitDef?.summary || '').trim();
  const labelForKey = (k: string): string => {
    const low = k.toLowerCase();
    const attr = (compiled.manifest.attributes || []).find((a) => a.key.toLowerCase() === low);
    if (attr?.label) return attr.label;
    const derived = (compiled.manifest.derivedStats || []).find((d) => d.key.toLowerCase() === low);
    if (derived?.label) return derived.label;
    const res = (compiled.manifest.resources || []).find((r) => r.key.toLowerCase() === low);
    if (res?.label) return res.label;
    return k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  };

  const statModParts: string[] = [];
  if (powerDef?.statMods && typeof powerDef.statMods === 'object') {
    for (const [k, v] of Object.entries(powerDef.statMods)) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
        statModParts.push(`${v > 0 ? `+${v}` : v} ${labelForKey(k)}`);
      }
    }
  }
  const extraTags: string[] = [];
  if (powerDef?.statMults && typeof powerDef.statMults === 'object') {
    for (const [k, v] of Object.entries(powerDef.statMults)) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 1) {
        extraTags.push(`${labelForKey(k)} ×${v}`);
      }
    }
  }
  if (typeof powerDef?.dieMod === 'number' && Number.isFinite(powerDef.dieMod) && powerDef.dieMod !== 0) {
    extraTags.push(`${powerDef.dieMod > 0 ? `+${powerDef.dieMod}` : powerDef.dieMod} die`);
  }
  if (typeof powerDef?.resultMod === 'number' && Number.isFinite(powerDef.resultMod) && powerDef.resultMod !== 0) {
    extraTags.push(`${powerDef.resultMod > 0 ? `+${powerDef.resultMod}` : powerDef.resultMod} roll`);
  }
  if (powerDef?.decayRateMult && typeof powerDef.decayRateMult === 'object') {
    for (const [k, v] of Object.entries(powerDef.decayRateMult)) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 1) {
        extraTags.push(`${labelForKey(k).toLowerCase()} decay ×${v}`);
      }
    }
  }
  if (powerDef?.resourceGainMult && typeof powerDef.resourceGainMult === 'object') {
    for (const [k, v] of Object.entries(powerDef.resourceGainMult)) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 1) {
        extraTags.push(`${labelForKey(k).toLowerCase()} gain ×${v}`);
      }
    }
  }
  const bypassCaps = new Set<string>();
  for (const c of traitDef?.bypassCapabilities || []) {
    if (c) bypassCaps.add(String(c).replace(/_/g, ' '));
  }
  for (const c of (powerDef as any)?.bypassCapabilities || []) {
    if (c) bypassCaps.add(String(c).replace(/_/g, ' '));
  }
  const blockCaps = new Set<string>();
  for (const c of powerDef?.blocksCapabilities || []) {
    if (c) blockCaps.add(String(c).replace(/_/g, ' '));
  }

  if (summary) {
    let out = summary;
    const summaryLow = summary.toLowerCase();
    const missingStatMods = statModParts.filter((p) => {
      const lbl = p.replace(/^[+-]\d+\s+/, '').trim().toLowerCase();
      return lbl && !summaryLow.includes(lbl);
    });
    if (missingStatMods.length > 0) {
      out += ` (${missingStatMods.join(', ')})`;
    }
    if (bypassCaps.size > 0 && !/\bbypasses\b/i.test(summary)) {
      out += ` [bypasses ${Array.from(bypassCaps).join(', ')}]`;
    }
    if (blockCaps.size > 0 && !/\bblocks\b/i.test(summary)) {
      out += ` [blocks ${Array.from(blockCaps).join(', ')}]`;
    }
    return out;
  }

  const allParts = [...statModParts, ...extraTags];
  if (bypassCaps.size > 0) allParts.push(`bypasses ${Array.from(bypassCaps).join(', ')}`);
  if (blockCaps.size > 0) allParts.push(`blocks ${Array.from(blockCaps).join(', ')}`);
  return allParts.join(', ');
}

export function getActiveActorPowerDefs(
  compiled: CompiledRuleset,
  store: StoreState,
  actor?: ActorRuntimeState
): PowerDef[] {
  if (!actor || !compiled.manifest.powers) return [];
  const rawPowers = actor.flags?.powers;
  const candidates: string[] = [];
  if (Array.isArray(rawPowers)) {
    for (const p of rawPowers) {
      if (typeof p === 'string' && p.trim()) candidates.push(p.trim());
    }
  } else if (typeof rawPowers === 'string' && rawPowers.trim()) {
    candidates.push(rawPowers.trim());
  }
  for (const t of actor.traits || []) {
    if (typeof t === 'string' && t.trim()) candidates.push(t.trim());
  }
  const out: PowerDef[] = [];
  const seen = new Set<string>();
  const ctx = {
    actor,
    self: actor,
    attr: actor.attr,
    res: actor.res,
    flags: actor.flags || {},
    world: store.world,
    stage: store.stage,
  };
  for (const name of candidates) {
    const def = getPowerDef(compiled, name);
    if (!def || seen.has(def.key)) continue;
    if (Array.isArray(def.allowedRoles) && def.allowedRoles.length > 0 && !def.allowedRoles.includes(actor.role)) {
      continue;
    }
    if (def.disabledWhen && Boolean(evalExpr(def.disabledWhen, ctx).value)) {
      continue;
    }
    seen.add(def.key);
    out.push(def);
  }
  return out;
}

export function getActiveStageFacilities(compiled: CompiledRuleset, store: StoreState): FacilityDef[] {
  const keys = store.stage?.facilities || [];
  const out: FacilityDef[] = [];
  for (const k of keys) {
    const def = getFacilityDef(compiled, k);
    if (def && !out.some((x) => x.key === def.key)) out.push(def);
  }
  return out;
}

export function getActiveActorItemDefs(
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState
): ItemDef[] {
  const facs = getActiveStageFacilities(compiled, store);
  const blockedTags = new Set<string>();
  for (const f of facs) {
    if (Array.isArray(f.blocksItemTags)) {
      for (const bt of f.blocksItemTags) blockedTags.add(bt);
    }
    if (Array.isArray(f.tags) && f.tags.includes('no_pets')) blockedTags.add('pet');
  }
  const out: ItemDef[] = [];
  for (const inv of actor.inventory || []) {
    const def = getItemDef(compiled, inv.key || inv.name);
    if (!def) continue;
    const isAlwaysActive = def.alwaysActive === true || def.kind === 'technique' || def.kind === 'curse' || def.kind === 'pet';
    if (!inv.equipped && !isAlwaysActive) continue;
    if (blockedTags.has('pet') && def.kind === 'pet') continue;
    if (Array.isArray(def.tags) && def.tags.some((t) => blockedTags.has(t))) continue;
    out.push(def);
  }
  return out;
}

export function getActorItemAndFacilityHooks(
  compiled: CompiledRuleset,
  store: StoreState,
  actor?: ActorRuntimeState
): RuleHook[] {
  const out: RuleHook[] = [];
  if (actor) {
    for (const def of getActiveActorItemDefs(compiled, store, actor)) {
      if (Array.isArray(def.hooks)) out.push(...def.hooks);
      if (def.modes?.length) {
        const modeId = actor.itemModes?.[def.key] || def.modes[0].id;
        const activeMode = def.modes.find((m) => m.id === modeId);
        if (Array.isArray(activeMode?.hooks)) out.push(...activeMode.hooks);
      }
    }
    for (const pDef of getActiveActorPowerDefs(compiled, store, actor)) {
      if (Array.isArray(pDef.hooks)) out.push(...pDef.hooks);
    }
  }
  for (const fac of getActiveStageFacilities(compiled, store)) {
    if (Array.isArray(fac.hooks)) out.push(...fac.hooks);
  }
  return out;
}

function mergeNumberMap(target: Record<string, number>, src?: Record<string, number>, mode: 'add' | 'mult' = 'add'): void {
  if (!src) return;
  for (const [k, v] of Object.entries(src)) {
    if (typeof v !== 'number') continue;
    if (mode === 'mult') target[k] = (target[k] ?? 1) * v;
    else target[k] = (target[k] ?? 0) + v;
  }
}

function applyModifierBundle(
  agg: AggregatedItemMods,
  bundle: ModifierBundle,
  baseCtx: Record<string, any>
): void {
  if (bundle.sidelined) agg.sidelined = true;
  mergeNumberMap(agg.statMods, bundle.statMods, 'add');
  mergeNumberMap(agg.statMults, bundle.statMults, 'mult');
  if (bundle.attributeOverrides) {
    for (const [ak, ov] of Object.entries(bundle.attributeOverrides)) {
      agg.attrOverrides[ak] = { ...(agg.attrOverrides[ak] || {}), ...ov };
      if (ov.disable) agg.disabledAttrs.add(ak);
    }
  }
  if (bundle.derivedStatOverrides) {
    for (const [dk, ov] of Object.entries(bundle.derivedStatOverrides)) {
      agg.derivedOverrides[dk] = { ...(agg.derivedOverrides[dk] || {}), ...ov };
    }
  }
  if (typeof bundle.dieMod === 'number') {
    const ok = !bundle.dieModWhen || Boolean(evalExpr(bundle.dieModWhen, baseCtx).value);
    if (ok) agg.dieMod += bundle.dieMod;
  }
  if (typeof bundle.resultMod === 'number') agg.resultMod += bundle.resultMod;
  for (const cap of bundle.blocksCapabilities || []) agg.blocksCapabilities.add(cap);
}

function applyItemOrFacilityMods(
  agg: AggregatedItemMods,
  def: ItemDef,
  baseCtx: Record<string, any>,
  actor?: ActorRuntimeState,
  includeActorOnly = true
): void {
  applyModifierBundle(agg, def, baseCtx);
  for (const f of def.autoFailFaces || []) agg.autoFailFaces.add(f);
  mergeNumberMap(agg.resourceGainMod, def.resourceGainMod, 'add');
  mergeNumberMap(agg.resourceGainMult, def.resourceGainMult, 'mult');
  for (const r of def.blockResourceLoss || []) agg.blockResourceLoss.add(r);
  for (const sa of def.blockSpendActions || []) agg.blockSpendActions.add(sa);
  if (Array.isArray(def.equipCostMods) && def.equipCostMods.length > 0) {
    agg.equipCostMods.push(...def.equipCostMods);
  }

  if (def.combat) {
    agg.combatMods.push(def.combat);
    if (includeActorOnly && def.combat.spendDieRemap) {
      for (const [rk, map] of Object.entries(def.combat.spendDieRemap)) {
        agg.spendDieRemap[rk] = map;
      }
    }
    for (const f of def.combat.autoFailFaces || []) agg.autoFailFaces.add(f);
  }

  if (!includeActorOnly) return;

  if (def.immuneUniformPenalty) agg.immuneUniformPenalty = true;
  if (def.actsAsUniform) agg.actsAsUniform = true;
  for (const gid of def.immuneSlotGroupIds || []) agg.immuneSlotGroupIds.add(gid);
  for (const gid of def.actsAsSlotGroupIds || []) agg.actsAsSlotGroupIds.add(gid);
  if (typeof def.stressTakenMod === 'number') agg.stressTakenMod += def.stressTakenMod;
  if (typeof def.damagePoolGainMod === 'number') agg.stressTakenMod += def.damagePoolGainMod;
  if (typeof def.stressTakenMult === 'number') agg.stressTakenMult *= def.stressTakenMult;
  if (typeof def.damagePoolGainMult === 'number') agg.stressTakenMult *= def.damagePoolGainMult;
  if (def.stressCapExpr) agg.stressCapExpr = def.stressCapExpr;
  if (def.resourceCapExpr) {
    for (const [rk, expr] of Object.entries(def.resourceCapExpr)) {
      if (typeof expr === 'string' && expr.trim()) agg.resourceCapExpr[rk] = expr;
    }
  }
  for (const dt of def.damageTypeImmunities || []) agg.damageTypeImmunities.add(dt);
  for (const r of def.blockResourceGain || []) agg.blockResourceGain.add(r);
  for (const r of def.blockResourceSpend || []) agg.blockResourceSpend.add(r);
  mergeNumberMap(agg.decayRateMult, def.decayRateMult, 'mult');

  if (actor && def.modes?.length) {
    const modeId = actor.itemModes?.[def.key] || def.modes[0].id;
    const mode = def.modes.find((m) => m.id === modeId);
    if (mode) applyModifierBundle(agg, mode, baseCtx);
  }

  if (def.splitResourceGain) {
    agg.splitResourceGains.push({ itemKey: def.key, ...def.splitResourceGain });
  }
}

export function aggregateActorItemMods(
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState
): AggregatedItemMods {
  const agg: AggregatedItemMods = {
    statMods: {},
    statMults: {},
    attrOverrides: {},
    disabledAttrs: new Set<string>(),
    blocksCapabilities: new Set<string>(),
    derivedOverrides: {},
    dieMod: 0,
    resultMod: 0,
    stressTakenMod: 0,
    stressTakenMult: 1,
    stressCapExpr: null,
    resourceCapExpr: {},
    damageTypeImmunities: new Set<string>(),
    resourceGainMod: {},
    resourceGainMult: {},
    blockResourceGain: new Set<string>(),
    blockResourceSpend: new Set<string>(),
    blockResourceLoss: new Set<string>(),
    blockSpendActions: new Set<string>(),
    decayRateMult: {},
    immuneUniformPenalty: false,
    actsAsUniform: false,
    immuneSlotGroupIds: new Set<string>(),
    actsAsSlotGroupIds: new Set<string>(),
    sidelined: false,
    combatMods: [],
    spendDieRemap: {},
    splitResourceGains: [],
    autoFailFaces: new Set<number>(),
    equipCostMods: [],
  };

  const baseCtx = {
    actor,
    self: actor,
    attr: actor.attr,
    res: actor.res,
    world: store.world,
    stage: store.stage,
  };

  for (const def of getActiveActorItemDefs(compiled, store, actor)) {
    applyItemOrFacilityMods(agg, def, baseCtx, actor, true);
  }

  for (const pDef of getActiveActorPowerDefs(compiled, store, actor)) {
    applyItemOrFacilityMods(agg, pDef, baseCtx, actor, true);
  }

  const activeCondKeys = new Set((actor.conditions || []).map((c) => c.key));
  for (const ac of actor.conditions || []) {
    const opposed = compiled.opposesMap.get(ac.key) || [];
    if (opposed.some((oppKey) => activeCondKeys.has(oppKey))) continue;
    const cDef = compiled.conditionMap.get(ac.key);
    if (cDef) applyModifierBundle(agg, cDef, baseCtx);
  }

  for (const te of actor.timedEffects || []) {
    applyModifierBundle(agg, te, baseCtx);
    // Legacy save compatibility for pre-consolidation disabledAttrs
    for (const da of (te as any).disabledAttrs || []) agg.disabledAttrs.add(da);
  }

  for (const fac of getActiveStageFacilities(compiled, store)) {
    applyItemOrFacilityMods(agg, fac, baseCtx, actor, false);
  }

  return agg;
}
