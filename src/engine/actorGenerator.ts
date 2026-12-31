import { APPEARANCE_SLOT_DEFS, isValidAppearanceSlot } from '../core/appearanceSlots.ts';
import { createRng } from '../core/rng.ts';
import { evalExpr } from '../expr/evaluator.ts';
import type {
  ActorGeneratorAxisDef,
  ActorGeneratorPresetDef,
  ActorProfileMods,
  ActorRuntimeState,
  AppearanceDef,
  AppearanceSlot,
  CompiledRuleset,
  EncounterTemplateDef,
  ImageRating,
  Rng,
  StoreState,
  TableDef,
} from '../core/types.ts';
import { getItemDef } from '../manifest/itemEffects.ts';
import {
  findClassDef,
  getActorClassFeatures,
  getClassesForRole,
  getRoleLabel,
  recalcActorResources,
  rollActorBehaviorHint,
} from '../manifest/rolesClasses.ts';
import { createInitialActor } from '../state/store.ts';
import { buildEncounterTable, setSceneMode } from './stage.ts';
import { endTurnTracker, startTurnTracker } from './turns.ts';

const ACTOR_GEN_IMAGE_RATINGS: readonly ImageRating[] = ['general', 'sensitive', 'questionable', 'explicit'];

const ADULT_ONLY_ANATOMY_SLOTS: ReadonlySet<AppearanceSlot> = new Set([
  'anatomy_chest',
  'anatomy_front',
  'anatomy_rear',
  'chest_under',
  'intimate_front',
  'intimate_rear',
]);

function rollAppearancePoolEntry(
  tDef: TableDef | undefined,
  slot: AppearanceSlot,
  priority: number,
  rng: Rng
): AppearanceDef | null {
  const entries = Array.isArray(tDef?.entries) ? tDef!.entries! : [];
  if (entries.length === 0) return null;
  const entry = entries[rng.rollDie(entries.length) - 1];
  if (!entry) return null;
  if (entry.appearance && typeof entry.appearance === 'object') {
    return {
      ...entry.appearance,
      slot,
      priority: typeof entry.appearance.priority === 'number' && Number.isFinite(entry.appearance.priority)
        ? entry.appearance.priority
        : priority,
    };
  }
  const vals = entry.values || {};
  const prose = String(vals.prose ?? entry.label ?? '').trim();
  const imageTags = vals.imageTags !== undefined && String(vals.imageTags).trim()
    ? String(vals.imageTags).trim()
    : undefined;
  let imageRating: ImageRating | undefined;
  if (vals.imageRating !== undefined) {
    const r = String(vals.imageRating).trim().toLowerCase().replace(/^rating:/, '');
    if (ACTOR_GEN_IMAGE_RATINGS.includes(r as ImageRating)) imageRating = r as ImageRating;
  }
  if (!prose && !imageTags && !imageRating) return null;
  return {
    slot,
    priority,
    ...(prose ? { prose } : {}),
    ...(imageTags ? { imageTags } : {}),
    ...(imageRating ? { imageRating } : {}),
  };
}

export interface ActorGenSpec {
  name?: string;
  role?: string;
  faction?: string;
  level?: number;
  playerControlled?: boolean;
  archetype?: string;
  axisValues?: Record<string, string>;
  attrPriorities?: string[];
  grantItems?: string[];
  extraAppearance?: AppearanceDef[];
  traits?: string[];
  aiBehaviorHint?: string;
  notes?: string;
  runChargen?: boolean;
  inScene?: boolean;
}

export interface ActorGenDraft {
  mode: 'pick_mode' | 'npc_builder' | 'ai' | 'preview';
  name: string;
  role: string;
  level: number;
  playerControlled: boolean;
  archetype: string;
  axisValues: Record<string, string>;
  concept: string;
  builtSpec: ActorGenSpec | null;
  preview: {
    name: string;
    roleLabel: string;
    level: number;
    archetype?: string;
    axisSummary: string[];
    attrLine: string;
    poolLine: string;
    derivedLine: string;
    skillLine: string;
    gearLine: string;
    prose: string;
    imageTags: string;
    behaviorHint: string;
  } | null;
  error: string;
}

export function getActorGeneratorRoles(compiled: CompiledRuleset): string[] {
  const m = compiled.manifest;
  if (m.roles && Object.keys(m.roles).length > 0) return Object.keys(m.roles);
  if (Array.isArray(m.ui?.actorCreateRoles) && m.ui!.actorCreateRoles!.length > 0) {
    return [...m.ui!.actorCreateRoles!];
  }
  return ['pc', 'npc'];
}

export function getApplicableAxes(compiled: CompiledRuleset, role: string): ActorGeneratorAxisDef[] {
  const axes = compiled.manifest.actorGenerator?.axes || [];
  return axes.filter(
    (ax) => !Array.isArray(ax.appliesToRoles) || ax.appliesToRoles.length === 0 || ax.appliesToRoles.includes(role)
  );
}

export function getAxisEntryKey(entry: any): string {
  const vk = entry?.values?.key;
  if (vk !== undefined && vk !== null && String(vk).trim()) return String(vk).trim();
  return String(entry?.label || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function getAxisOptions(compiled: CompiledRuleset, axis: ActorGeneratorAxisDef): Array<{ key: string; label: string; entry: any }> {
  const tDef = compiled.manifest.tables?.[axis.tableId];
  const entries = Array.isArray(tDef?.entries) ? tDef!.entries! : [];
  const opts = entries.map((entry) => ({
    key: getAxisEntryKey(entry),
    label: String(entry.label || getAxisEntryKey(entry)),
    entry,
  }));
  if (axis.optional) {
    return [{ key: 'none', label: 'None', entry: null }, ...opts];
  }
  return opts;
}

function findAxisEntry(
  compiled: CompiledRuleset,
  axis: ActorGeneratorAxisDef,
  rawVal: string | undefined,
  rng: Rng
): { key: string; label: string; entry: any } | null {
  const opts = getAxisOptions(compiled, axis);
  const nonNone = opts.filter((o) => o.key !== 'none');
  if (nonNone.length === 0) return null;

  const q = String(rawVal ?? axis.defaultEntryKey ?? '').trim().toLowerCase();
  if (axis.optional && (!q || q === 'none' || q === 'skip')) {
    return null;
  }
  if (q === 'random') {
    return nonNone[rng.rollDie(nonNone.length) - 1];
  }
  if (q) {
    const exact = nonNone.find(
      (o) => o.key.toLowerCase() === q || o.label.toLowerCase() === q
    );
    if (exact) return exact;
    const partial = nonNone.find(
      (o) => o.key.toLowerCase().includes(q) || o.label.toLowerCase().includes(q)
    );
    if (partial) return partial;
  }
  if (axis.optional) return null;
  const defKey = String(axis.defaultEntryKey || '').trim().toLowerCase();
  if (defKey) {
    const defHit = nonNone.find((o) => o.key.toLowerCase() === defKey);
    if (defHit) return defHit;
  }
  return nonNone[0];
}

function pickTableLabel(tDef: TableDef | undefined, rng: Rng): string | undefined {
  if (!tDef || !Array.isArray(tDef.entries) || tDef.entries.length === 0) return undefined;
  const e = tDef.entries[rng.rollDie(tDef.entries.length) - 1];
  return e?.label ? String(e.label).trim() : undefined;
}

function parseAttrArray(raw: any): number[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => Number(x)).filter((n) => Number.isFinite(n));
  }
  if (typeof raw === 'string') {
    return raw
      .split(/[,\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
  }
  return [];
}

function findTierRow(tDef: TableDef | undefined, level: number): any | null {
  if (!tDef || !Array.isArray(tDef.entries) || tDef.entries.length === 0) return null;
  let match: any | null = null;
  for (const e of tDef.entries) {
    const minL = Number(e?.values?.minLevel);
    const maxL = Number(e?.values?.maxLevel);
    if (Number.isFinite(minL) && Number.isFinite(maxL) && level >= minL && level <= maxL) {
      match = e;
    }
  }
  return match || tDef.entries[tDef.entries.length - 1];
}

export function generateActorFromSpec(
  compiled: CompiledRuleset,
  store: StoreState,
  spec: ActorGenSpec = {},
  opts: { rng?: Rng; commit?: boolean; switchTo?: boolean } = {}
): { ok: boolean; actor: ActorRuntimeState; summary: string } {
  const m = compiled.manifest;
  const ag = m.actorGenerator;
  const rng = opts.rng ?? createRng();
  const roles = getActorGeneratorRoles(compiled);
  const roleReq = String(spec.role || '').trim().toLowerCase();
  const role =
    roles.find((rk) => rk.toLowerCase() === roleReq || getRoleLabel(compiled, rk).toLowerCase() === roleReq) ||
    (ag?.defaultRole && roles.includes(ag.defaultRole) ? ag.defaultRole : undefined) ||
    roles[0] ||
    'npc';

  const maxLevel = Math.max(1, ag?.maxLevel ?? 20);
  const explicitLevel = typeof spec.level === 'number' && Number.isFinite(spec.level)
    ? Math.max(1, Math.min(maxLevel, Math.trunc(spec.level)))
    : undefined;
  let level = explicitLevel ?? Math.max(1, Math.min(maxLevel, ag?.defaultLevel ?? 1));
  const roleDefPc = m.roles?.[role]?.defaultPlayerControlled;
  const playerControlled =
    spec.playerControlled !== undefined
      ? Boolean(spec.playerControlled)
      : (typeof roleDefPc === 'boolean' ? roleDefPc : role === 'pc');

  const count = Object.keys(store.actors).length + 1;
  const nameTblId = ag?.nameTablesByRole?.[role];
  const rolledName = nameTblId ? pickTableLabel(m.tables?.[nameTblId], rng) : undefined;
  const name = (spec.name && spec.name.trim()) || rolledName || `${getRoleLabel(compiled, role)} ${count}`;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 14) || 'actor';
  const id = `${role}_${slug}_${count}_${rng.rollDie(999)}`;

  const actor = createInitialActor(compiled, id, name, {
    role,
    faction: spec.faction ?? m.roles?.[role]?.defaultFaction ?? (role === 'pc' || role === 'companion' ? 'party' : role === 'creature' ? 'hostile' : 'neutral'),
    playerControlled,
    seed: rng.rollDie(100000),
  });
  actor.level = level;
  actor.inScene = spec.inScene !== false;

  // Class / archetype
  const allowedClasses = getClassesForRole(compiled, role);
  let chosenCls =
    spec.archetype === 'random'
      ? allowedClasses.length > 0
        ? allowedClasses[rng.rollDie(allowedClasses.length) - 1]
        : undefined
      : spec.archetype && spec.archetype !== 'none'
        ? findClassDef(compiled, spec.archetype)
        : undefined;
  if (chosenCls && allowedClasses.length > 0 && !allowedClasses.some((c) => c.key === chosenCls!.key)) {
    chosenCls = undefined;
  }
  if (chosenCls) {
    actor.archetypes = [chosenCls.label];
    actor.archetypeLevels = { [chosenCls.label]: level };
    if (chosenCls.primaryAttrs?.length) actor.flags.primaryAttr = chosenCls.primaryAttrs[0];
    if (typeof chosenCls.hitDie === 'number') actor.flags.hitDie = chosenCls.hitDie;
  }

  const profileMods: ActorProfileMods = {
    derivedMods: {},
    skillMods: {},
    resourceMults: {},
    omittedResources: [],
    appearanceEntries: [],
  };

  const attrDefs = m.attributes || [];
  const attrMap = new Map(attrDefs.map((a) => [a.key, a]));
  const attrDeltas: Record<string, number> = {};
  let hasBaseline = false;
  let pendingAttrArray: number[] = [];
  let targetTrainedSkills = 0;
  let shieldSpec: { key?: string; resource: string; ratio: number; label?: string } | null = null;
  const omittedSet = new Set<string>();
  const axisSummaryParts: string[] = [];

  // Process compositional scaling axes
  for (const axis of getApplicableAxes(compiled, role)) {
    const picked = findAxisEntry(compiled, axis, spec.axisValues?.[axis.key], rng);
    if (!picked || !picked.entry) continue;
    const vals = picked.entry.values || {};
    actor.flags[axis.key] = picked.key;
    actor.flags[`${axis.key}Label`] = picked.label;
    axisSummaryParts.push(`${axis.label}: ${picked.label}`);

    const eff = axis.effects || {};
    if (eff.levelFromKey && explicitLevel === undefined) {
      const lvVal = Number(vals[eff.levelFromKey]);
      if (Number.isFinite(lvVal) && lvVal >= 1) {
        level = Math.max(1, Math.min(maxLevel, Math.trunc(lvVal)));
        actor.level = level;
        if (chosenCls) actor.archetypeLevels[chosenCls.label] = level;
      }
    }
    if (Array.isArray(eff.attrBaselines) && eff.attrBaselines.length > 0) {
      for (const ak of eff.attrBaselines) {
        const bv = Number(vals[ak]);
        if (Number.isFinite(bv)) {
          actor.attr[ak] = bv;
          hasBaseline = true;
        }
      }
    }
    if (eff.attrArrayKey && vals[eff.attrArrayKey] !== undefined) {
      const arr = parseAttrArray(vals[eff.attrArrayKey]);
      if (arr.length > 0) pendingAttrArray = arr;
    }
    if (Array.isArray(eff.attrDeltas)) {
      for (const ak of eff.attrDeltas) {
        const dv = Number(vals[ak]);
        if (Number.isFinite(dv) && dv !== 0) {
          attrDeltas[ak] = (attrDeltas[ak] ?? 0) + Math.trunc(dv);
        }
      }
    }
    if (eff.resourceMults) {
      for (const [resKey, valKey] of Object.entries(eff.resourceMults)) {
        const mult = Number(vals[valKey]);
        if (Number.isFinite(mult) && mult > 0 && mult !== 1) {
          profileMods.resourceMults![resKey] = Number(((profileMods.resourceMults![resKey] ?? 1) * mult).toFixed(4));
        }
      }
    }
    if (eff.derivedMods) {
      for (const [dKey, valKey] of Object.entries(eff.derivedMods)) {
        const dm = Number(vals[valKey]);
        if (Number.isFinite(dm) && dm !== 0) {
          profileMods.derivedMods![dKey] = (profileMods.derivedMods![dKey] ?? 0) + Math.trunc(dm);
        }
      }
    }
    if (eff.skillMods) {
      for (const [sKey, valKey] of Object.entries(eff.skillMods)) {
        const sm = Number(vals[valKey]);
        if (Number.isFinite(sm) && sm !== 0) {
          profileMods.skillMods![sKey] = (profileMods.skillMods![sKey] ?? 0) + Math.trunc(sm);
        }
      }
    }
    if (eff.trainedSkillCountKey) {
      const tc = Number(vals[eff.trainedSkillCountKey]);
      if (Number.isFinite(tc) && tc > targetTrainedSkills) targetTrainedSkills = Math.trunc(tc);
    }
    if (eff.shieldPool) {
      const ratio = Number(vals[eff.shieldPool.ratioKey]);
      if (Number.isFinite(ratio) && ratio > 0) {
        shieldSpec = { key: eff.shieldPool.key, resource: eff.shieldPool.resource, ratio, label: eff.shieldPool.label };
      }
    }
    if (Array.isArray(eff.flagKeys)) {
      for (const fk of eff.flagKeys) {
        if (vals[fk] !== undefined) actor.flags[fk] = vals[fk];
      }
    }
    if (eff.omitResourcesWhenKey) {
      const triggerVal = Number(vals[eff.omitResourcesWhenKey.flagKey]);
      if (Number.isFinite(triggerVal) && triggerVal > 0) {
        for (const rk of eff.omitResourcesWhenKey.resources) omittedSet.add(rk);
      }
    }
    if (eff.appearanceSlot) {
      if (picked.entry.appearance && typeof picked.entry.appearance === 'object') {
        profileMods.appearanceEntries!.push({
          ...picked.entry.appearance,
          slot: isValidAppearanceSlot(picked.entry.appearance.slot) ? picked.entry.appearance.slot : eff.appearanceSlot,
        });
      } else {
        const neutralSet = new Set(axis.neutralEntryKeys || ['medium', 'adult', 'standard']);
        const isNeutral = picked.key === axis.defaultEntryKey || neutralSet.has(picked.key);
        if (!isNeutral) {
          const cleanLabel = picked.label.replace(/\s*\([^)]*\)\s*/g, '').trim();
          profileMods.appearanceEntries!.push({
            slot: eff.appearanceSlot,
            priority: axis.appearancePriority ?? 35,
            prose: cleanLabel.toLowerCase(),
            imageTags: cleanLabel.toLowerCase(),
          });
        }
      }
    }
  }

  // Assign attribute array prioritized by spec.attrPriorities -> cls.primaryAttrs -> remaining attrs
  if (!hasBaseline && pendingAttrArray.length > 0) {
    const sorted = pendingAttrArray.slice().sort((a, b) => b - a);
    const orderedKeys: string[] = [];
    const pushKey = (k: string) => {
      if (attrMap.has(k) && !orderedKeys.includes(k)) orderedKeys.push(k);
    };
    for (const k of spec.attrPriorities || []) pushKey(k);
    for (const k of chosenCls?.primaryAttrs || []) pushKey(k);
    for (const a of attrDefs) pushKey(a.key);
    for (let i = 0; i < orderedKeys.length && i < sorted.length; i++) {
      actor.attr[orderedKeys[i]] = sorted[i];
    }
  }

  // Apply accumulated attr deltas (clamped)
  for (const [ak, delta] of Object.entries(attrDeltas)) {
    const def = attrMap.get(ak);
    if (!def) continue;
    actor.attr[ak] = Math.max(def.min, Math.min(def.max, (actor.attr[ak] ?? def.defaultValue) + delta));
  }

  // Level scaling (even-level bumps, ASIs, class features, tier budget)
  const ls = ag?.levelScaling;
  const attrCap = ls?.attrCap ?? 20;
  const priorityAttrs: string[] = [];
  for (const k of spec.attrPriorities || []) {
    if (attrMap.has(k) && !priorityAttrs.includes(k)) priorityAttrs.push(k);
  }
  for (const k of chosenCls?.primaryAttrs || []) {
    if (attrMap.has(k) && !priorityAttrs.includes(k)) priorityAttrs.push(k);
  }
  if (priorityAttrs.length === 0 && attrDefs.length > 0) {
    const sortedAttrs = attrDefs.slice().sort((a, b) => (actor.attr[b.key] ?? 0) - (actor.attr[a.key] ?? 0));
    priorityAttrs.push(sortedAttrs[0].key, ...(sortedAttrs[1] ? [sortedAttrs[1].key] : []));
  }

  if (ls?.evenLevelAttrStep && ls.evenLevelAttrStep > 0 && priorityAttrs.length > 0) {
    let idx = 0;
    for (let lv = 2; lv <= actor.level; lv += 2) {
      for (let attempt = 0; attempt < priorityAttrs.length; attempt++) {
        const ak = priorityAttrs[(idx + attempt) % priorityAttrs.length];
        const def = attrMap.get(ak);
        const cap = def ? Math.min(def.max, attrCap) : attrCap;
        if ((actor.attr[ak] ?? 0) < cap) {
          actor.attr[ak] = Math.min(cap, (actor.attr[ak] ?? 0) + ls.evenLevelAttrStep);
          idx = (idx + attempt + 1) % priorityAttrs.length;
          break;
        }
      }
    }
  }
  const asiStep = ls?.asiStep ?? 2;
  if (Array.isArray(ls?.asiLevels) && priorityAttrs.length > 0) {
    for (const mile of ls!.asiLevels!) {
      if (actor.level >= mile) {
        const ak = priorityAttrs[0];
        const def = attrMap.get(ak);
        const cap = def ? Math.min(def.max, attrCap) : attrCap;
        if ((actor.attr[ak] ?? 0) < cap) {
          actor.attr[ak] = Math.min(cap, (actor.attr[ak] ?? 0) + asiStep);
        }
      }
    }
  }
  if (ls?.grantClassFeaturesToLevel && chosenCls) {
    const feats = getActorClassFeatures(compiled, actor);
    const powerCatalog = m.powers || {};
    const existingPowers: string[] = Array.isArray(actor.flags.powers) ? [...actor.flags.powers] : [];
    for (const feat of feats) {
      const fk = feat.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      const matchKey = fk in powerCatalog ? fk : Object.keys(powerCatalog).find((pk) => powerCatalog[pk].name?.toLowerCase() === feat.label.toLowerCase());
      if (matchKey && !existingPowers.includes(matchKey)) existingPowers.push(matchKey);
    }
    if (existingPowers.length > 0) actor.flags.powers = existingPowers;
  }

  let startingCoin: number | undefined;
  const tierFlagKey = ls?.tierFlagKey || 'gearTier';
  const currencyColKey = ls?.currencyColumnKey || 'priceMinSp';
  const currencyResKey = ls?.currencyResourceKey || 'coin';
  if (ls?.tierTableId && m.tables?.[ls.tierTableId]) {
    const tierRow = findTierRow(m.tables[ls.tierTableId], actor.level);
    if (tierRow?.values) {
      if (tierRow.values.tier) actor.flags[tierFlagKey] = String(tierRow.values.tier);
      if (typeof tierRow.values[currencyColKey] === 'number') startingCoin = tierRow.values[currencyColKey];
    }
  }

  // Trained skills
  const skillDefs = m.skills?.skills || {};
  const trainedPts = ag?.trainedSkillPts ?? m.skills?.defaultStartingPts ?? 1;
  const grantedSkills: string[] = [];
  for (const sk of chosenCls?.startingSkills || []) {
    if (sk in skillDefs && !grantedSkills.includes(sk)) {
      actor.skillState[sk] = { pts: Math.max(actor.skillState[sk]?.pts ?? 0, trainedPts) };
      grantedSkills.push(sk);
    }
  }
  if (targetTrainedSkills > grantedSkills.length) {
    const candidates = Object.entries(skillDefs)
      .filter(([sk]) => !grantedSkills.includes(sk))
      .sort((a, b) => {
        const score = (def: any) =>
          Math.max(...(def.relatedAttrs || []).map((ra: any) => actor.attr[ra.attr] ?? 0), 0);
        return score(b[1]) - score(a[1]);
      });
    for (const [sk] of candidates) {
      if (grantedSkills.length >= targetTrainedSkills) break;
      actor.skillState[sk] = { pts: trainedPts };
      grantedSkills.push(sk);
    }
  }

  // Starter items (class + spec)
  for (const itm of chosenCls?.startingItems || []) {
    const key = String(itm.key || itm.name || 'item');
    if (!actor.inventory.some((x) => x.key === key)) {
      actor.inventory.push({ ...itm });
    }
  }
  for (const ik of spec.grantItems || []) {
    const def = getItemDef(compiled, ik);
    if (!def) continue;
    if (actor.inventory.some((x) => x.key === def.key)) continue;
    const isEq = def.kind === 'equipment' || def.kind === 'costume';
    const slotOccupied = Boolean(def.slot && actor.inventory.some((x) => x.equipped && x.slot === def.slot));
    const defaultMaxWear = compiled.manifest.equipment?.defaultWearModel?.max ?? 100;
    actor.inventory.push({
      key: def.key,
      name: def.name,
      slot: def.slot,
      layerId: def.layerId,
      equipped: isEq && !slotOccupied,
      wear: defaultMaxWear,
    });
  }

  // Traits & extra appearance & deterministic appearancePools & AI behavior
  for (const t of spec.traits || []) {
    if (t && !actor.traits.includes(t)) actor.traits.push(t);
  }
  const adultOnlySlots = Array.isArray(m.appearanceConfig?.adultOnlySlots)
    ? new Set<string>(m.appearanceConfig!.adultOnlySlots)
    : ADULT_ONLY_ANATOMY_SLOTS;
  const gateCtx = { actor, self: actor, flags: actor.flags || {}, attr: actor.attr, res: actor.res };
  const isJuvenile = ag?.juvenileWhenExpr
    ? Boolean(evalExpr(ag.juvenileWhenExpr, gateCtx).value)
    : (
        actor.flags.allowIntimate === 0 ||
        actor.flags.adult === false ||
        actor.flags.ageCurve === 'child' ||
        actor.flags.ageCurve === 'teen'
      );
  const isMindless = ag?.suppressAdultAppearanceWhenExpr
    ? Boolean(evalExpr(ag.suppressAdultAppearanceWhenExpr, gateCtx).value)
    : (Number(actor.flags.mindless) > 0 || actor.flags.susceptibility === 'immune');
  if (isJuvenile) {
    profileMods.appearanceEntries = profileMods.appearanceEntries!.filter(
      (e) => !e.slot || !adultOnlySlots.has(e.slot)
    );
  }
  for (const app of spec.extraAppearance || []) {
    if (!app || typeof app !== 'object') continue;
    const slot: AppearanceSlot = isValidAppearanceSlot(app.slot) ? app.slot : 'other';
    if (isJuvenile && adultOnlySlots.has(slot)) continue;
    profileMods.appearanceEntries!.push({
      ...app,
      slot,
      priority: typeof app.priority === 'number' && Number.isFinite(app.priority) ? app.priority : 40,
    });
  }
  const coveredSlots = new Set<AppearanceSlot>(
    profileMods.appearanceEntries!
      .map((e) => e.slot)
      .filter((s): s is AppearanceSlot => isValidAppearanceSlot(s))
  );
  for (const pool of ag?.appearancePools || []) {
    if (!pool || !isValidAppearanceSlot(pool.slot)) continue;
    if (coveredSlots.has(pool.slot)) continue;
    if (Array.isArray(pool.appliesToRoles) && pool.appliesToRoles.length > 0 && !pool.appliesToRoles.includes(role)) {
      continue;
    }
    if (pool.adultOnly && (isJuvenile || isMindless)) continue;
    const rolled = rollAppearancePoolEntry(m.tables?.[pool.tableId], pool.slot, pool.priority ?? 32, rng);
    if (rolled && (rolled.prose || rolled.imageTags)) {
      profileMods.appearanceEntries!.push(rolled);
      coveredSlots.add(pool.slot);
    }
  }
  if (spec.notes && spec.notes.trim()) {
    actor.flags.notes = spec.notes.trim();
  }
  if (playerControlled) {
    actor.flags.aiBehaviorHint = '';
  } else if (spec.aiBehaviorHint && spec.aiBehaviorHint.trim()) {
    actor.flags.aiBehaviorHint = spec.aiBehaviorHint.trim();
  } else {
    rollActorBehaviorHint(compiled, actor, { rng });
  }

  // Attach cleaned profileMods
  const cleanMods: ActorProfileMods = {};
  if (Object.keys(profileMods.derivedMods!).length > 0) cleanMods.derivedMods = profileMods.derivedMods;
  if (Object.keys(profileMods.skillMods!).length > 0) cleanMods.skillMods = profileMods.skillMods;
  if (Object.keys(profileMods.resourceMults!).length > 0) cleanMods.resourceMults = profileMods.resourceMults;
  if (omittedSet.size > 0) cleanMods.omittedResources = Array.from(omittedSet);
  if (profileMods.appearanceEntries!.length > 0) cleanMods.appearanceEntries = profileMods.appearanceEntries;
  if (Object.keys(cleanMods).length > 0) {
    actor.profileMods = cleanMods;
  }

  recalcActorResources(compiled, actor, { resetToStart: true, rng });
  if (startingCoin !== undefined && currencyResKey in actor.res && actor.res[currencyResKey] < startingCoin) {
    actor.res[currencyResKey] = startingCoin;
  }

  if (shieldSpec && actor.resMax[shieldSpec.resource] > 0) {
    const maxShield = Math.max(1, Math.round(actor.resMax[shieldSpec.resource] * shieldSpec.ratio));
    const sKey = shieldSpec.key || 'ward';
    actor.shields = {
      ...(actor.shields || {}),
      [sKey]: { cur: maxShield, max: maxShield, sourceKey: `actor_generator_${sKey}` },
    };
  }

  if (opts.commit) {
    store.actors[actor.id] = actor;
    if (opts.switchTo !== false) store.activeActorId = actor.id;
    if (m.stage?.encounterTableSize) {
      buildEncounterTable(compiled, store);
    }
    store.stateRev++;
  }

  const clsPart = chosenCls ? ` · ${chosenCls.label}` : '';
  const summary = `Created ${actor.name} (${getRoleLabel(compiled, role)}${clsPart} · Lv.${actor.level}${axisSummaryParts.length ? ` · ${axisSummaryParts.join(', ')}` : ''})`;
  return { ok: true, actor, summary };
}

export function createActorGenDraft(
  compiled: CompiledRuleset,
  overrides: Partial<ActorGenDraft> = {}
): ActorGenDraft {
  const roles = getActorGeneratorRoles(compiled);
  const agDefaultRole = compiled.manifest.actorGenerator?.defaultRole;
  const role =
    overrides.role && roles.includes(overrides.role)
      ? overrides.role
      : agDefaultRole && roles.includes(agDefaultRole)
        ? agDefaultRole
        : roles.includes('npc')
          ? 'npc'
          : roles[0] || 'pc';
  const draftRolePc = compiled.manifest.roles?.[role]?.defaultPlayerControlled;
  const axisValues: Record<string, string> = {};
  for (const ax of getApplicableAxes(compiled, role)) {
    axisValues[ax.key] = overrides.axisValues?.[ax.key] ?? ax.defaultEntryKey ?? (ax.optional ? 'none' : getAxisOptions(compiled, ax)[0]?.key || '');
  }
  return {
    mode: overrides.mode || 'pick_mode',
    name: overrides.name || '',
    role,
    level: overrides.level ?? (compiled.manifest.actorGenerator?.defaultLevel ?? 1),
    playerControlled: overrides.playerControlled ?? (typeof draftRolePc === 'boolean' ? draftRolePc : role === 'pc'),
    archetype: overrides.archetype || 'none',
    axisValues,
    concept: overrides.concept || '',
    builtSpec: overrides.builtSpec || null,
    preview: overrides.preview || null,
    error: overrides.error || '',
  };
}

export function syncDraftAxesForRole(compiled: CompiledRuleset, draft: ActorGenDraft): void {
  const nextAxes: Record<string, string> = {};
  for (const ax of getApplicableAxes(compiled, draft.role)) {
    nextAxes[ax.key] = draft.axisValues[ax.key] ?? ax.defaultEntryKey ?? (ax.optional ? 'none' : getAxisOptions(compiled, ax)[0]?.key || '');
  }
  draft.axisValues = nextAxes;
  const allowed = getClassesForRole(compiled, draft.role);
  if (draft.archetype !== 'none' && draft.archetype !== 'random' && !allowed.some((c) => c.key === draft.archetype || c.label === draft.archetype)) {
    draft.archetype = 'none';
  }
}

export function buildSpecFromDraft(draft: ActorGenDraft): ActorGenSpec {
  if (draft.builtSpec) {
    return {
      ...draft.builtSpec,
      name: draft.name.trim() || draft.builtSpec.name,
      role: draft.role || draft.builtSpec.role,
      level: draft.level || draft.builtSpec.level,
      playerControlled: draft.playerControlled,
    };
  }
  return {
    name: draft.name.trim() || undefined,
    role: draft.role,
    level: draft.level,
    playerControlled: draft.playerControlled,
    archetype: draft.archetype && draft.archetype !== 'none' ? draft.archetype : undefined,
    axisValues: { ...draft.axisValues },
  };
}

export function applyPresetToSpec(preset: ActorGeneratorPresetDef, nameOverride?: string): ActorGenSpec {
  return {
    name: nameOverride?.trim() || undefined,
    role: preset.role,
    faction: preset.faction,
    level: preset.level,
    playerControlled: preset.playerControlled,
    archetype: preset.archetype,
    axisValues: preset.axisValues ? { ...preset.axisValues } : undefined,
    grantItems: preset.grantItems ? [...preset.grantItems] : undefined,
    runChargen: preset.runChargen,
  };
}

export function buildActorPreview(
  compiled: CompiledRuleset,
  store: StoreState,
  spec: ActorGenSpec,
  appearanceBuilder: (c: CompiledRuleset, s: StoreState, opts: { actorId: string }) => { prose: string; imageTags: string },
  opts: { rng?: Rng } = {}
): ActorGenDraft['preview'] {
  const { actor } = generateActorFromSpec(compiled, store, spec, { rng: opts.rng, commit: false });
  const tempStore: StoreState = {
    ...store,
    actors: { ...store.actors, [actor.id]: actor },
    stateRev: store.stateRev + 1,
  };
  const app = appearanceBuilder(compiled, tempStore, { actorId: actor.id });
  const attrs = (compiled.manifest.attributes || [])
    .slice(0, 6)
    .map((a) => `${a.shortLabel || a.label} ${actor.attr[a.key] ?? a.defaultValue}`)
    .join(' · ');
  const resLabelMap = new Map((compiled.manifest.resources || []).map((r) => [r.key, r.label]));
  const pools = Object.entries(actor.resMax)
    .filter(([, max]) => max > 0)
    .slice(0, 4)
    .map(([k, max]) => `${resLabelMap.get(k) || k.toUpperCase()} ${actor.res[k] ?? 0}/${max}`);
  for (const [sKey, shield] of Object.entries(actor.shields || {})) {
    if (shield && shield.max > 0) {
      pools.push(`${sKey.toUpperCase()} ${shield.cur}/${shield.max}`);
    }
  }
  const dMods = actor.profileMods?.derivedMods || {};
  const dModParts = Object.entries(dMods).map(([k, v]) => `${k} ${v >= 0 ? `+${v}` : v}`);
  const skills = Object.keys(actor.skillState || {}).filter((sk) => (actor.skillState[sk]?.pts ?? 0) > 0);
  const gear = (actor.inventory || []).map((i) => i.name || i.key).slice(0, 6);
  const axisSummary = getApplicableAxes(compiled, actor.role)
    .map((ax) => actor.flags[`${ax.key}Label`])
    .filter(Boolean);

  return {
    name: actor.name,
    roleLabel: getRoleLabel(compiled, actor.role),
    level: actor.level,
    archetype: actor.archetypes[0],
    axisSummary,
    attrLine: attrs,
    poolLine: pools.join(' · '),
    derivedLine: dModParts.join(' · '),
    skillLine: skills.join(', '),
    gearLine: gear.join(', '),
    prose: app.prose,
    imageTags: app.imageTags,
    behaviorHint: String(actor.flags.aiBehaviorHint || ''),
  };
}

export function buildAiActorPrompt(
  compiled: CompiledRuleset,
  _store: StoreState,
  opts: { concept?: string; storyExcerpt?: string; roleHint?: string; levelHint?: number; nameHint?: string }
): { systemPrompt: string; userPrompt: string } {
  const m = compiled.manifest;
  const ag = m.actorGenerator;
  const roles = getActorGeneratorRoles(compiled).join(', ');
  const classes = Object.keys(m.classes || {}).join(', ');
  const attrs = (m.attributes || []).map((a) => a.key).join(', ');
  const items = Object.keys(m.items || {}).slice(0, 30).join(', ');
  const slots = APPEARANCE_SLOT_DEFS.map((d) => d.id).join(', ');
  const axisLines = (ag?.axes || []).map((ax) => {
    const keys = getAxisOptions(compiled, ax).map((o) => o.key).join('|');
    return `  - ${ax.key} (${ax.label}): ${keys}`;
  });

  const systemPrompt = [
    `You are a JSON character & NPC designer for the TTRPG "${m.name}" (${m.id}).`,
    `Return ONLY valid JSON with NO markdown or commentary.`,
    `Output shape: { "name": "...", "role": "<role>", "level": 1, "archetype": "<classKey|null>", "axisValues": { "<axisKey>": "<rowKey>" }, "attrPriorities": ["<attrKey>", ...], "grantItems": ["<itemKey>", ...], "appearance": [{ "slot": "<slotId>", "priority": 40, "prose": "...", "imageTags": "comma-separated Danbooru tags", "imageRating": "general|sensitive|questionable|explicit" }], "aiBehaviorHint": "1 short behavioral sentence", "notes": "brief GM note" }`,
    `Valid roles: ${roles}`,
    `Valid classes/archetypes: ${classes || 'none'}`,
    `Valid attributes (case-sensitive): ${attrs}`,
    ...(axisLines.length > 0 ? [`Valid axisValues:\n${axisLines.join('\n')}`] : []),
    `Valid items (optional starter gear): ${items || 'none'}`,
    `Valid appearance slots (all ${APPEARANCE_SLOT_DEFS.length}): ${slots}`,
    `Appearance guidance: keep each slot's prose to 3-6 words (noun/modifier phrase). Prefer visible identity slots (subject, build, skin, hair_color, hair_style, eye_color). For consenting adult characters only (never child/teen), you may optionally include auto-occluded base anatomy slots (anatomy_chest, anatomy_front, anatomy_rear with imageRating); omitted base slots are filled deterministically and stay hidden while clothed.`,
    `The deterministic engine computes final stats, HP, shields, and skill bonuses from role, level, archetype, and axisValues.`,
    ...(ag?.aiPromptHint ? [`Ruleset guidance: ${ag.aiPromptHint}`] : []),
    ...(ag?.aiExample ? [`Example valid JSON: ${JSON.stringify(ag.aiExample)}`] : []),
  ].join('\n');

  const userParts: string[] = [];
  if (opts.nameHint) userParts.push(`Name hint: ${opts.nameHint}`);
  if (opts.roleHint) userParts.push(`Preferred role: ${opts.roleHint}`);
  if (opts.levelHint) userParts.push(`Preferred level: ${opts.levelHint}`);
  if (opts.concept) userParts.push(`Character concept:\n${opts.concept.trim()}`);
  if (opts.storyExcerpt) userParts.push(`Extract and stat the newly introduced named NPC/creature from this story excerpt:\n${opts.storyExcerpt.trim()}`);
  return { systemPrompt, userPrompt: userParts.join('\n\n') || 'Design a memorable NPC.' };
}

function extractOuterJson(rawText: string): string {
  const s = String(rawText || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) return s.slice(start, end + 1);
  return s;
}

export function parseAiActorJson(
  rawText: string,
  compiled: CompiledRuleset,
  fallback: { name?: string; role?: string; level?: number; playerControlled?: boolean } = {}
): { ok: boolean; spec?: ActorGenSpec; error?: string } {
  let parsed: any;
  try {
    parsed = JSON.parse(extractOuterJson(rawText));
  } catch (e: any) {
    return { ok: false, error: `AI returned invalid JSON: ${e?.message || e}` };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'AI response must be a JSON object.' };
  }
  const m = compiled.manifest;
  const roles = getActorGeneratorRoles(compiled);
  const roleQ = String(parsed.role || fallback.role || '').trim().toLowerCase();
  const role =
    roles.find((rk) => rk.toLowerCase() === roleQ || getRoleLabel(compiled, rk).toLowerCase() === roleQ) ||
    fallback.role ||
    roles[0] ||
    'npc';
  const maxLv = Math.max(1, m.actorGenerator?.maxLevel ?? 20);
  const rawLv = Number(parsed.level ?? fallback.level ?? m.actorGenerator?.defaultLevel ?? 1);
  const level = Number.isFinite(rawLv) ? Math.max(1, Math.min(maxLv, Math.trunc(rawLv))) : 1;

  let archetype: string | undefined;
  if (typeof parsed.archetype === 'string' && parsed.archetype.trim() && parsed.archetype !== 'none') {
    const cls = findClassDef(compiled, parsed.archetype.trim());
    if (cls) archetype = cls.key;
  }

  const axisValues: Record<string, string> = {};
  for (const ax of getApplicableAxes(compiled, role)) {
    const rawVal = parsed.axisValues?.[ax.key];
    const validOpts = getAxisOptions(compiled, ax);
    if (typeof rawVal === 'string' && rawVal.trim()) {
      const q = rawVal.trim().toLowerCase();
      const hit = validOpts.find((o) => o.key.toLowerCase() === q || o.label.toLowerCase() === q);
      if (hit) axisValues[ax.key] = hit.key;
      else if (ax.defaultEntryKey) axisValues[ax.key] = ax.defaultEntryKey;
    } else if (ax.defaultEntryKey) {
      axisValues[ax.key] = ax.defaultEntryKey;
    }
  }

  const attrByLower: Record<string, string> = {};
  for (const a of m.attributes || []) attrByLower[a.key.toLowerCase()] = a.key;
  const attrPriorities: string[] = [];
  if (Array.isArray(parsed.attrPriorities)) {
    for (const k of parsed.attrPriorities) {
      const canon = attrByLower[String(k || '').trim().toLowerCase()];
      if (canon && !attrPriorities.includes(canon)) attrPriorities.push(canon);
    }
  }

  const grantItems: string[] = [];
  if (Array.isArray(parsed.grantItems)) {
    for (const ik of parsed.grantItems) {
      const clean = String(ik || '').trim();
      if (clean && m.items?.[clean] && !grantItems.includes(clean)) grantItems.push(clean);
    }
  }

  const parsedAdultOnlySlots = Array.isArray(m.appearanceConfig?.adultOnlySlots)
    ? new Set<string>(m.appearanceConfig!.adultOnlySlots)
    : ADULT_ONLY_ANATOMY_SLOTS;
  const parsedJuvenile = m.actorGenerator?.juvenileWhenExpr
    ? Boolean(evalExpr(m.actorGenerator.juvenileWhenExpr, { flags: axisValues, actor: { flags: axisValues } }).value)
    : (axisValues.ageCurve === 'child' || axisValues.ageCurve === 'teen');
  const extraAppearance: AppearanceDef[] = [];
  if (Array.isArray(parsed.appearance)) {
    for (const raw of parsed.appearance) {
      if (!raw || typeof raw !== 'object') continue;
      const slot: AppearanceSlot = isValidAppearanceSlot(raw.slot) ? raw.slot : 'other';
      if (parsedJuvenile && parsedAdultOnlySlots.has(slot)) continue;
      const entry: AppearanceDef = {
        slot,
        priority: typeof raw.priority === 'number' && Number.isFinite(raw.priority) ? raw.priority : 40,
      };
      if (typeof raw.prose === 'string' && raw.prose.trim()) entry.prose = raw.prose.trim();
      if (typeof raw.imageTags === 'string' && raw.imageTags.trim()) entry.imageTags = raw.imageTags.trim();
      if (raw.imageRating) {
        const r = String(raw.imageRating).trim().toLowerCase().replace(/^rating:/, '');
        if (ACTOR_GEN_IMAGE_RATINGS.includes(r as ImageRating)) entry.imageRating = r as ImageRating;
      }
      if (entry.prose || entry.imageTags || entry.imageRating) extraAppearance.push(entry);
    }
  }

  const name = String(parsed.name || fallback.name || '').trim().slice(0, 48) || undefined;
  const aiBehaviorHint = typeof parsed.aiBehaviorHint === 'string' ? parsed.aiBehaviorHint.trim().slice(0, 200) : undefined;
  const notes = typeof parsed.notes === 'string' ? parsed.notes.trim().slice(0, 200) : undefined;

  return {
    ok: true,
    spec: {
      name,
      role,
      level,
      playerControlled: fallback.playerControlled ?? (typeof m.roles?.[role]?.defaultPlayerControlled === 'boolean' ? m.roles[role].defaultPlayerControlled : role === 'pc'),
      archetype,
      axisValues,
      attrPriorities: attrPriorities.length > 0 ? attrPriorities : undefined,
      grantItems: grantItems.length > 0 ? grantItems : undefined,
      extraAppearance: extraAppearance.length > 0 ? extraAppearance : undefined,
      aiBehaviorHint,
      notes,
    },
  };
}

export const DEFAULT_SPAWN_EPITHETS = ['Scarred', 'Lanky', 'Broad', 'Wiry', 'Grim', 'Quick', 'Heavy', 'Sly'];

function cleanEpithetList(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed) out.push(trimmed);
    }
  }
  return out;
}

function lookupEpithetMapCaseInsensitive(map: Record<string, string[]> | undefined, key: string | undefined): string[] {
  if (!map || !key) return [];
  const target = key.trim().toLowerCase();
  if (!target) return [];
  for (const [k, v] of Object.entries(map)) {
    if (k.trim().toLowerCase() === target) {
      const cleaned = cleanEpithetList(v);
      if (cleaned.length > 0) return cleaned;
    }
  }
  return [];
}

function stripLevelSuffix(label: string | undefined): string {
  return String(label || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

export function resolveSpawnEpithetPool(
  compiled: CompiledRuleset,
  opts: {
    spawn?: EncounterSpawnDef;
    preset?: ActorGeneratorPresetDef;
    role?: string;
    baseName?: string;
    axisValues?: Record<string, string>;
    archetype?: string;
  } = {}
): string[] {
  // 1. Per-encounter-spawn override
  const spawnPool = cleanEpithetList(opts.spawn?.spawnEpithets);
  if (spawnPool.length > 0) return spawnPool;

  // 2. Per-preset override
  const presetPool = cleanEpithetList(opts.preset?.spawnEpithets);
  if (presetPool.length > 0) return presetPool;

  const ag = compiled.manifest.actorGenerator;
  const byType = ag?.spawnEpithetsByType;
  if (byType && typeof byType === 'object') {
    const rawName = stripLevelSuffix(opts.baseName || opts.spawn?.namePrefix || opts.preset?.label);
    const mergedAxes: Record<string, string> = {
      ...(opts.preset?.axisValues || {}),
      ...(opts.axisValues || {}),
    };
    const exactCandidates: Array<string | undefined> = [
      opts.preset?.id,
      rawName,
      rawName ? rawName.toLowerCase().replace(/\s+/g, '_') : undefined,
      mergedAxes.enemyType,
      mergedAxes.creatureType,
      mergedAxes.monsterType,
      mergedAxes.species,
      mergedAxes.race,
      mergedAxes.ancestry,
      mergedAxes.kind,
      mergedAxes.type,
      opts.archetype,
      opts.preset?.archetype,
    ];
    for (const candidate of exactCandidates) {
      const matched = lookupEpithetMapCaseInsensitive(byType, candidate);
      if (matched.length > 0) return matched;
    }

    // Fallback token match from rightmost noun to leftmost (e.g. "Abyssal Dragon" -> "dragon")
    const tokenSources = [rawName, stripLevelSuffix(opts.preset?.label)];
    for (const src of tokenSources) {
      if (!src) continue;
      const tokens = src.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
      for (let t = tokens.length - 1; t >= 0; t--) {
        const matched = lookupEpithetMapCaseInsensitive(byType, tokens[t]);
        if (matched.length > 0) return matched;
      }
    }
  }

  // 4. Per-role map
  const rolePool = lookupEpithetMapCaseInsensitive(ag?.spawnEpithetsByRole, opts.role);
  if (rolePool.length > 0) return rolePool;

  // 5. Ruleset-wide flat fallback
  const flatPool = cleanEpithetList(ag?.spawnEpithets);
  if (flatPool.length > 0) return flatPool;

  // 6. Default engine fallback
  return DEFAULT_SPAWN_EPITHETS;
}

export function spawnEncounter(
  compiled: CompiledRuleset,
  store: StoreState,
  templateIdOrRandom = 'random',
  opts: { rng?: Rng } = {}
): { ok: boolean; template?: EncounterTemplateDef; spawned: ActorRuntimeState[]; message: string } {
  const rng = opts.rng ?? createRng();
  const templates = compiled.manifest.actorGenerator?.encounterTemplates || [];
  if (templates.length === 0) {
    return { ok: false, spawned: [], message: 'No encounterTemplates defined for this ruleset.' };
  }
  const q = String(templateIdOrRandom || 'random').trim().toLowerCase();
  let template: EncounterTemplateDef | undefined;
  if (!q || q === 'random') {
    const venue = store.stage.fields?.venueType;
    const matching = venue
      ? templates.filter((t) => !t.venueTypes?.length || t.venueTypes.includes(venue))
      : templates;
    const pool = matching.length > 0 ? matching : templates;
    template = pool[rng.rollDie(pool.length) - 1];
  } else {
    template = templates.find((t) => t.id.toLowerCase() === q || t.label.toLowerCase() === q)
      || templates.find((t) => t.id.toLowerCase().includes(q) || t.label.toLowerCase().includes(q));
  }
  if (!template) {
    return { ok: false, spawned: [], message: `Unknown encounter '${templateIdOrRandom}'. Available: ${templates.map((t) => t.id).join(', ')}` };
  }

  const activeActor = store.actors[store.activeActorId];
  const baseLevel = Math.max(1, activeActor?.level || 1);
  const presets = compiled.manifest.actorGenerator?.presets || [];
  const spawned: ActorRuntimeState[] = [];
  const usedNames = new Set(Object.values(store.actors).map((a) => a.name.toLowerCase()));

  for (const sp of template.spawns || []) {
    const preset = sp.presetId ? presets.find((p) => p.id === sp.presetId) : undefined;
    const rawCount = sp.countExpr ? Number(evalExpr(sp.countExpr, { actor: activeActor, stage: store.stage, world: store.world }, { rng }).value ?? 1) : 1;
    const count = Math.max(1, Math.min(6, Math.round(rawCount)));
    const baseSpec = preset ? applyPresetToSpec(preset) : {};
    const role = sp.role || baseSpec.role || 'creature';
    const faction = sp.faction || baseSpec.faction || (role === 'npc' ? 'neutral' : 'hostile');
    const mergedAxisValues = { ...(baseSpec.axisValues || {}), ...(sp.axisValues || {}) };
    const baseName =
      sp.namePrefix
      || (preset?.label ? preset.label.replace(/\s*\(Lv\.\s*\d+\)\s*$/i, '').trim() : '')
      || getRoleLabel(compiled, role);
    const epithetPool = resolveSpawnEpithetPool(compiled, {
      spawn: sp,
      preset,
      role,
      baseName,
      axisValues: mergedAxisValues,
      archetype: baseSpec.archetype,
    });
    const startOffset = Math.floor(rng.nextFloat() * epithetPool.length) % epithetPool.length;
    for (let i = 0; i < count; i++) {
      const lv = Math.max(1, baseLevel + (sp.levelOffset ?? 0));
      let name = baseName;
      if (count > 1 || usedNames.has(baseName.toLowerCase())) {
        let picked = '';
        for (let k = 0; k < epithetPool.length; k++) {
          const candidate = `${epithetPool[(startOffset + k) % epithetPool.length]} ${baseName}`;
          if (!usedNames.has(candidate.toLowerCase())) {
            picked = candidate;
            break;
          }
        }
        name = picked || `${baseName} ${i + 1}`;
      }
      usedNames.add(name.toLowerCase());
      const gen = generateActorFromSpec(
        compiled,
        store,
        {
          ...baseSpec,
          name,
          role,
          faction,
          level: lv,
          playerControlled: false,
          axisValues: { ...mergedAxisValues },
        },
        { rng, commit: true, switchTo: false }
      );
      spawned.push(gen.actor);
    }
  }

  const firstHostile = spawned.find((a) => a.faction === 'hostile') || spawned[0];
  if (firstHostile) store.ui.actionTargetId = firstHostile.id;
  if (template.mode && compiled.manifest.sceneModes?.[template.mode]) {
    setSceneMode(compiled, store, template.mode, { rng });
  }
  if (template.startTurns) {
    startTurnTracker(compiled, store, { rng });
  }
  store.stateRev++;
  const summary = `Encounter: ${template.label} (${spawned.map((a) => `${a.name} Lv.${a.level}`).join(', ')})`;
  return { ok: true, template, spawned, message: summary };
}

export function endEncounter(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { removeDefeated?: boolean; rng?: Rng } = {}
): { ok: boolean; removedCount: number; message: string } {
  const removeDefeated = opts.removeDefeated !== false;
  if (store.turns?.active) {
    endTurnTracker(store);
  }
  let removedCount = 0;
  for (const [id, actor] of Object.entries(store.actors)) {
    if (actor.playerControlled || actor.faction === 'party') continue;
    const isHostile = actor.faction === 'hostile';
    const defeated = (actor.res?.hp ?? 1) <= 0 || (actor.conditions || []).some((c) => c.key === 'swayed');
    if (isHostile && defeated) {
      if (removeDefeated) {
        delete store.actors[id];
        removedCount++;
      } else {
        actor.inScene = false;
      }
    }
  }
  if (store.ui.actionTargetId && (!store.actors[store.ui.actionTargetId] || !store.actors[store.ui.actionTargetId].inScene)) {
    store.ui.actionTargetId = undefined;
  }
  if (store.activeActorId && !store.actors[store.activeActorId]) {
    store.activeActorId = Object.keys(store.actors)[0] || '';
  }
  const defMode = compiled.manifest.defaultSceneMode || 'social';
  if (store.stage.mode === 'combat' && compiled.manifest.sceneModes?.[defMode]) {
    setSceneMode(compiled, store, defMode, { rng: opts.rng });
  }
  store.stateRev++;
  return {
    ok: true,
    removedCount,
    message: `Encounter ended${removedCount > 0 ? ` (${removedCount} defeated hostile${removedCount === 1 ? '' : 's'} cleared)` : ''}.`,
  };
}
