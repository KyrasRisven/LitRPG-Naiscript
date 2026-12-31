import { APPEARANCE_SLOT_DEFS, isValidAppearanceSlot } from '../core/appearanceSlots.ts';
import { createRng } from '../core/rng.ts';
import { evalExpr } from '../expr/evaluator.ts';
import type {
  ActorGeneratorAppearancePoolDef,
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
  SuggestedHostileGroup,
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
import { resolveSettingsMap } from './settings.ts';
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

// ---- Shared Utilities & Normalization ----

function slugifyKey(raw: string): string {
  return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function cleanAxisLabel(raw: string | undefined): string {
  return String(raw || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeImageRating(raw: unknown): ImageRating | undefined {
  if (raw === undefined || raw === null) return undefined;
  const r = String(raw).trim().toLowerCase().replace(/^rating:/, '');
  return ACTOR_GEN_IMAGE_RATINGS.includes(r as ImageRating) ? (r as ImageRating) : undefined;
}

function matchesRole(appliesToRoles: string[] | undefined, role: string): boolean {
  return !Array.isArray(appliesToRoles) || appliesToRoles.length === 0 || appliesToRoles.includes(role);
}

interface TableEntryOption {
  key: string;
  label: string;
  entry: any;
}

function getTableEntryOptions(
  compiled: CompiledRuleset,
  tableId: string,
  sentinel?: { key: string; label: string }
): TableEntryOption[] {
  const tDef = compiled.manifest.tables?.[tableId];
  const entries = Array.isArray(tDef?.entries) ? tDef!.entries! : [];
  const opts: TableEntryOption[] = entries.map((entry) => ({
    key: getAxisEntryKey(entry),
    label: String(entry.label || getAxisEntryKey(entry)),
    entry,
  }));
  return sentinel ? [{ key: sentinel.key, label: sentinel.label, entry: null }, ...opts] : opts;
}

function matchOptionByKeyOrLabel<T extends { key: string; label: string }>(
  opts: T[],
  rawQuery: string | undefined,
  allowPartial = false
): T | undefined {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return undefined;
  const exact = opts.find((o) => o.key.toLowerCase() === q || o.label.toLowerCase() === q);
  if (exact || !allowPartial) return exact;
  return opts.find((o) => o.key.toLowerCase().includes(q) || o.label.toLowerCase().includes(q));
}

function projectAxisFlags(
  compiled: CompiledRuleset,
  role: string,
  axisValues: Record<string, string | undefined>,
  extraFlags: Record<string, any> = {}
): Record<string, any> {
  const flags: Record<string, any> = {};
  const resolvedVals: Record<string, string | undefined> = { ...axisValues };
  const applicable = getApplicableAxes(compiled, role);
  const ordered = [
    ...applicable.filter((a) => !a.tableByAxis),
    ...applicable.filter((a) => Boolean(a.tableByAxis)),
  ];
  for (const axis of ordered) {
    const nonNone = getAxisOptions(compiled, axis, resolvedVals).filter((o) => o.key !== 'none');
    if (nonNone.length === 0) continue;
    const rawQ = String(resolvedVals[axis.key] ?? axis.defaultEntryKey ?? '').trim().toLowerCase();
    if (axis.optional && (!rawQ || rawQ === 'none' || rawQ === 'skip')) continue;
    const picked =
      (rawQ && rawQ !== 'random' ? matchOptionByKeyOrLabel(nonNone, rawQ, true) : undefined) ||
      (axis.optional ? undefined : matchOptionByKeyOrLabel(nonNone, axis.defaultEntryKey) || nonNone[0]);
    if (!picked || !picked.entry) continue;
    resolvedVals[axis.key] = picked.key;
    flags[axis.key] = picked.key;
    flags[`${axis.key}Label`] = picked.label;
    const vals = picked.entry.values || {};
    for (const fk of axis.effects?.flagKeys || []) {
      if (vals[fk] !== undefined) flags[fk] = vals[fk];
    }
  }
  return { ...flags, ...extraFlags };
}

function evaluateAdultAppearanceGate(
  compiled: CompiledRuleset,
  flags: Record<string, any>,
  ctx?: { actor?: any; attr?: any; res?: any; adultAge?: number }
): { isJuvenile: boolean; isMindless: boolean; allowAdult: boolean; adultOnlySlots: Set<string> } {
  const m = compiled.manifest;
  const ag = m.actorGenerator;
  const adultOnlySlots = Array.isArray(m.appearanceConfig?.adultOnlySlots)
    ? new Set<string>(m.appearanceConfig!.adultOnlySlots)
    : new Set<string>(ADULT_ONLY_ANATOMY_SLOTS);
  const actorObj = ctx?.actor ? { ...ctx.actor, flags } : { flags };
  const gateCtx = { actor: actorObj, self: actorObj, flags, attr: ctx?.attr || {}, res: ctx?.res || {} };
  const rawAge = flags[getExactAgeConfig(compiled).ageFlagKey];
  const numAge = rawAge !== undefined && rawAge !== null && String(rawAge).trim() !== '' ? Number(rawAge) : NaN;
  const adultFloor = typeof ctx?.adultAge === 'number' && Number.isFinite(ctx.adultAge) ? ctx.adultAge : 18;
  const isJuvenile = ag?.juvenileWhenExpr
    ? Boolean(evalExpr(ag.juvenileWhenExpr, gateCtx).value)
    : (flags.adult === false || (Number.isFinite(numAge) && numAge < adultFloor));
  const isMindless = ag?.suppressAdultAppearanceWhenExpr
    ? Boolean(evalExpr(ag.suppressAdultAppearanceWhenExpr, gateCtx).value)
    : false;
  return { isJuvenile, isMindless, allowAdult: !(isJuvenile || isMindless), adultOnlySlots };
}

function entryToAppearanceDef(
  entry: any,
  slot: AppearanceSlot,
  priority: number
): AppearanceDef | null {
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
  const imageRating = normalizeImageRating(vals.imageRating);
  if (!prose && !imageTags && !imageRating) return null;
  return {
    slot,
    priority,
    ...(prose ? { prose } : {}),
    ...(imageTags ? { imageTags } : {}),
    ...(imageRating ? { imageRating } : {}),
  };
}

function resolveAppearancePoolEntry(
  tDef: TableDef | undefined,
  slot: AppearanceSlot,
  priority: number,
  selectionKey: string | undefined,
  rng: Rng
): AppearanceDef | null {
  const entries = Array.isArray(tDef?.entries) ? tDef!.entries! : [];
  if (entries.length === 0) return null;
  const q = String(selectionKey || '').trim().toLowerCase();
  if (q && q !== 'random') {
    const hit = matchOptionByKeyOrLabel(
      entries.map((e) => ({ key: getAxisEntryKey(e), label: String(e?.label || ''), entry: e })),
      q
    );
    if (hit) return entryToAppearanceDef(hit.entry, slot, priority);
  }
  const entry = entries[rng.rollDie(entries.length) - 1];
  return entryToAppearanceDef(entry, slot, priority);
}

export interface ActorGenSpec {
  name?: string;
  role?: string;
  faction?: string;
  level?: number;
  age?: number;
  playerControlled?: boolean;
  archetype?: string;
  axisValues?: Record<string, string>;
  attrPriorities?: string[];
  grantItems?: string[];
  extraAppearance?: AppearanceDef[];
  appearanceSelections?: Record<string, string>;
  traits?: string[];
  aiBehaviorHint?: string;
  notes?: string;
  runChargen?: boolean;
  inScene?: boolean;
}

export interface ActorGenDraft {
  mode: 'pick_mode' | 'npc_builder' | 'ai' | 'preview';
  builderTab?: 'core' | 'appearance';
  name: string;
  role: string;
  level: number;
  age: string;
  playerControlled: boolean;
  archetype: string;
  axisValues: Record<string, string>;
  appearanceSelections: Record<string, string>;
  customAppearance?: string;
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
    traitsLine?: string;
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

export interface NormalizedExactAgeConfig {
  enabled: boolean;
  appliesToRoles: string[] | undefined;
  defaultAge: number;
  minAge: number;
  maxAge: number;
  ageFlagKey: string;
  ageAxisKey: string;
  speciesAxisKey: string;
  sizeAxisKey: string;
}

export function getExactAgeConfig(compiled: CompiledRuleset): NormalizedExactAgeConfig {
  const cfg = compiled.manifest.actorGenerator?.exactAge;
  const intOr = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback;
  return {
    enabled: cfg?.enabled === true,
    appliesToRoles: cfg?.appliesToRoles,
    defaultAge: intOr(cfg?.defaultAge, 24),
    minAge: intOr(cfg?.minAge, 6),
    maxAge: intOr(cfg?.maxAge, 999),
    ageFlagKey: cfg?.ageFlagKey || 'age',
    ageAxisKey: cfg?.ageAxisKey || 'ageCurve',
    speciesAxisKey: cfg?.speciesAxisKey || 'species',
    sizeAxisKey: cfg?.sizeAxisKey || 'size',
  };
}

export function parseDraftAge(draft: { age?: string | number }, fallback: number): number {
  const raw = String(draft.age ?? '').trim();
  return raw !== '' && Number.isFinite(Number(raw)) ? Math.trunc(Number(raw)) : fallback;
}

export function resolveRoleAndPcDefault(
  compiled: CompiledRuleset,
  requestedRole: string | undefined,
  opts: { fallbackRole?: string; preferNpc?: boolean; playerControlled?: boolean } = {}
): { role: string; playerControlled: boolean } {
  const m = compiled.manifest;
  const roles = getActorGeneratorRoles(compiled);
  const q = String(requestedRole || '').trim().toLowerCase();
  const matched = q
    ? roles.find((rk) => rk.toLowerCase() === q || getRoleLabel(compiled, rk).toLowerCase() === q)
    : undefined;
  const agDefault = m.actorGenerator?.defaultRole;
  const role =
    matched ||
    (opts.fallbackRole && roles.includes(opts.fallbackRole) ? opts.fallbackRole : undefined) ||
    (agDefault && roles.includes(agDefault) ? agDefault : undefined) ||
    (opts.preferNpc && roles.includes('npc') ? 'npc' : undefined) ||
    roles[0] ||
    'npc';
  const roleDefPc = m.roles?.[role]?.defaultPlayerControlled;
  const playerControlled =
    opts.playerControlled !== undefined
      ? Boolean(opts.playerControlled)
      : (typeof roleDefPc === 'boolean' ? roleDefPc : role === 'pc');
  return { role, playerControlled };
}

function buildEditableAxisDefaults(
  compiled: CompiledRuleset,
  role: string,
  existing?: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = {};
  const allAxes = getEditableAxes(compiled, role);
  const applyAxis = (ax: ActorGeneratorAxisDef) => {
    const opts = getAxisOptions(compiled, ax, out);
    if (opts.length === 0) return;
    const ex = existing?.[ax.key];
    if (ex && opts.some((o) => o.key === ex)) {
      out[ax.key] = ex;
      return;
    }
    if (ax.defaultEntryKey && opts.some((o) => o.key === ax.defaultEntryKey)) {
      out[ax.key] = ax.defaultEntryKey;
      return;
    }
    out[ax.key] = ax.optional ? 'none' : opts[0]?.key || '';
  };
  for (const ax of allAxes) {
    if (!ax.tableByAxis) applyAxis(ax);
  }
  for (const ax of allAxes) {
    if (ax.tableByAxis) applyAxis(ax);
  }
  return out;
}

export function syncDraftDependentAxes(compiled: CompiledRuleset, draft: ActorGenDraft): void {
  draft.axisValues = buildEditableAxisDefaults(compiled, draft.role, draft.axisValues);
}

export function resolveAxisTableId(
  axis: ActorGeneratorAxisDef,
  axisValues?: Record<string, string | undefined>
): string | undefined {
  const byAxis = axis.tableByAxis;
  if (byAxis?.axisKey && byAxis.tables) {
    const rawVal = String(axisValues?.[byAxis.axisKey] || '').trim();
    if (rawVal) {
      if (byAxis.tables[rawVal]) return byAxis.tables[rawVal];
      const low = rawVal.toLowerCase();
      for (const [k, tblId] of Object.entries(byAxis.tables)) {
        if (k.toLowerCase() === low && tblId) return tblId;
      }
    }
    return axis.tableId || undefined;
  }
  return axis.tableId || undefined;
}

export function getApplicableAxes(compiled: CompiledRuleset, role: string): ActorGeneratorAxisDef[] {
  return (compiled.manifest.actorGenerator?.axes || []).filter((ax) => matchesRole(ax.appliesToRoles, role));
}

export function isExactAgeEnabledForRole(compiled: CompiledRuleset, role: string): boolean {
  const cfg = getExactAgeConfig(compiled);
  return cfg.enabled && matchesRole(cfg.appliesToRoles, role);
}

export function getEditableAxes(
  compiled: CompiledRuleset,
  role: string,
  axisValues?: Record<string, string | undefined>
): ActorGeneratorAxisDef[] {
  let axes = getApplicableAxes(compiled, role);
  if (isExactAgeEnabledForRole(compiled, role)) {
    const { ageAxisKey, sizeAxisKey } = getExactAgeConfig(compiled);
    axes = axes.filter((ax) => ax.key !== ageAxisKey && ax.key !== sizeAxisKey);
  }
  if (axisValues) {
    axes = axes.filter((ax) => getAxisOptions(compiled, ax, axisValues).some((o) => o.key !== 'none'));
  }
  return axes;
}

export interface ResolvedAgeAndSize {
  age?: number;
  ageCurveKey?: string;
  ageCurveLabel?: string;
  sizeKey?: string;
  sizeLabel?: string;
  teenAge: number;
  adultAge: number;
  matureAge: number;
  elderAge: number;
}

export function resolveAgeAndSizeFromSpecies(
  compiled: CompiledRuleset,
  opts: {
    role: string;
    age?: number;
    speciesKey?: string;
    ageCurveKey?: string;
    explicitSizeKey?: string;
    applicableAxes?: ActorGeneratorAxisDef[];
    getOpts?: (axis: ActorGeneratorAxisDef) => TableEntryOption[];
  }
): ResolvedAgeAndSize {
  const cfg = getExactAgeConfig(compiled);
  const { ageAxisKey, speciesAxisKey, sizeAxisKey, minAge, maxAge } = cfg;

  const applicable = opts.applicableAxes || getApplicableAxes(compiled, opts.role);
  const fetchOpts = (ax: ActorGeneratorAxisDef | undefined): TableEntryOption[] =>
    ax ? (opts.getOpts ? opts.getOpts(ax) : getAxisOptions(compiled, ax)).filter((o) => o.key !== 'none') : [];

  const speciesAxis = applicable.find((ax) => ax.key === speciesAxisKey);
  const ageAxis = applicable.find((ax) => ax.key === ageAxisKey);
  const sizeAxis = applicable.find((ax) => ax.key === sizeAxisKey);

  const speciesOpts = fetchOpts(speciesAxis);
  const speciesOpt =
    matchOptionByKeyOrLabel(speciesOpts, opts.speciesKey ?? speciesAxis?.defaultEntryKey) ||
    matchOptionByKeyOrLabel(speciesOpts, speciesAxis?.defaultEntryKey) ||
    speciesOpts[0];
  const speciesVals = speciesOpt?.entry?.values || {};

  const numOr = (v: any, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const teenAge = numOr(speciesVals.teenAge, 13);
  const adultAge = numOr(speciesVals.adultAge, 18);
  const matureAge = numOr(speciesVals.matureAge, 46);
  const elderAge = numOr(speciesVals.elderAge, 65);

  const hasExactAge = typeof opts.age === 'number' && Number.isFinite(opts.age);
  const age = hasExactAge ? Math.max(minAge, Math.min(maxAge, Math.trunc(opts.age!))) : undefined;

  let ageCurveKey: string | undefined;
  if (age !== undefined) {
    if (age < teenAge) ageCurveKey = 'child';
    else if (age < adultAge) ageCurveKey = 'teen';
    else if (age < matureAge) ageCurveKey = 'adult';
    else if (age < elderAge) ageCurveKey = 'mature';
    else ageCurveKey = 'elder';
  } else {
    ageCurveKey = opts.ageCurveKey || ageAxis?.defaultEntryKey || 'adult';
  }

  const ageOpts = fetchOpts(ageAxis);
  const ageOpt =
    matchOptionByKeyOrLabel(ageOpts, ageCurveKey) ||
    matchOptionByKeyOrLabel(ageOpts, ageAxis?.defaultEntryKey) ||
    ageOpts[0];
  if (ageOpt) ageCurveKey = ageOpt.key;
  const ageEntryVals = ageOpt?.entry?.values || {};
  const ageCurveLabel = ageOpt ? cleanAxisLabel(ageOpt.label) : ageCurveKey;

  const sizeOpts = fetchOpts(sizeAxis);
  let sizeKey: string | undefined;
  let sizeLabel: string | undefined;

  if (sizeOpts.length > 0) {
    const explicitMatch = !hasExactAge ? matchOptionByKeyOrLabel(sizeOpts, opts.explicitSizeKey) : undefined;
    if (explicitMatch) {
      sizeKey = explicitMatch.key;
      sizeLabel = cleanAxisLabel(explicitMatch.label);
    } else {
      const stageSizeCol = ageCurveKey ? `${ageCurveKey}Size` : '';
      const stageSizeHit = stageSizeCol ? matchOptionByKeyOrLabel(sizeOpts, speciesVals[stageSizeCol]) : undefined;
      if (stageSizeHit) {
        sizeKey = stageSizeHit.key;
        sizeLabel = cleanAxisLabel(stageSizeHit.label);
      } else {
        const baseSizeOpt =
          matchOptionByKeyOrLabel(sizeOpts, speciesVals.defaultSize || 'medium') ||
          matchOptionByKeyOrLabel(sizeOpts, 'medium') ||
          sizeOpts[0];
        const baseStep = numOr(baseSizeOpt?.entry?.values?.sizeStep, 0);
        const rawDelta = Number(ageEntryVals.sizeStepDelta);
        const delta = Number.isFinite(rawDelta) ? rawDelta : (ageCurveKey === 'child' ? -1 : 0);
        const stepRows = sizeOpts.map((o) => ({ opt: o, step: numOr(o.entry?.values?.sizeStep, 0) }));
        const minStep = Math.min(...stepRows.map((r) => r.step));
        const maxStep = Math.max(...stepRows.map((r) => r.step));
        const targetStep = Math.max(minStep, Math.min(maxStep, baseStep + delta));
        const matched = stepRows.find((r) => r.step === targetStep)?.opt || baseSizeOpt;
        sizeKey = matched?.key;
        sizeLabel = matched ? cleanAxisLabel(matched.label) : sizeKey;
      }
    }
  }

  return {
    ...(age !== undefined ? { age } : {}),
    ...(ageCurveKey ? { ageCurveKey } : {}),
    ...(ageCurveLabel ? { ageCurveLabel } : {}),
    ...(sizeKey ? { sizeKey } : {}),
    ...(sizeLabel ? { sizeLabel } : {}),
    teenAge,
    adultAge,
    matureAge,
    elderAge,
  };
}

export function resolveAppearancePoolTableId(
  pool: ActorGeneratorAppearancePoolDef,
  axisValues?: Record<string, string | undefined>
): string {
  const byAxis = pool.tableByAxis;
  if (byAxis?.axisKey && byAxis.tables && axisValues) {
    const rawVal = String(axisValues[byAxis.axisKey] || '').trim();
    if (rawVal) {
      if (byAxis.tables[rawVal]) return byAxis.tables[rawVal];
      const low = rawVal.toLowerCase();
      for (const [k, tblId] of Object.entries(byAxis.tables)) {
        if (k.toLowerCase() === low && tblId) return tblId;
      }
    }
  }
  return pool.tableId;
}

export function resolveNameTableId(
  compiled: CompiledRuleset,
  role: string,
  axisValues?: Record<string, string | undefined>
): string | undefined {
  const ag = compiled.manifest.actorGenerator;
  const byKey = ag?.nameTablesByKey;
  if (byKey && typeof byKey === 'object') {
    const keyAxes = Array.isArray(ag?.nameKeyAxes) && ag!.nameKeyAxes!.length > 0
      ? ag!.nameKeyAxes!
      : [];
    const vals = keyAxes
      .map((ak) => String(axisValues?.[ak] || '').trim().toLowerCase())
      .filter((v) => v && v !== 'none' && v !== 'random');
    const lookupKey = (k: string): string | undefined => {
      if (byKey[k]) return byKey[k];
      const low = k.toLowerCase();
      for (const [bk, tblId] of Object.entries(byKey)) {
        if (bk.toLowerCase() === low && tblId) return tblId;
      }
      return undefined;
    };
    if (vals.length > 0) {
      const full = vals.join(':');
      const roleFull = lookupKey(`${role}:${full}`);
      if (roleFull) return roleFull;
      const exactFull = lookupKey(full);
      if (exactFull) return exactFull;
      for (let i = 1; i < vals.length; i++) {
        const suffixHit = lookupKey(vals.slice(i).join(':'));
        if (suffixHit) return suffixHit;
      }
      for (let i = vals.length - 1; i >= 1; i--) {
        const prefixHit = lookupKey(vals.slice(0, i).join(':'));
        if (prefixHit) return prefixHit;
      }
    }
  }
  return ag?.nameTablesByRole?.[role];
}

export function getAppearancePoolLabel(
  compiled: CompiledRuleset,
  pool: ActorGeneratorAppearancePoolDef,
  axisValues?: Record<string, string | undefined>
): string {
  const tableId = resolveAppearancePoolTableId(pool, axisValues);
  const raw = String(compiled.manifest.tables?.[tableId]?.label || compiled.manifest.tables?.[pool.tableId]?.label || '').trim();
  if (raw) {
    const cleaned = raw
      .replace(/^Appearance\s*[—–-]\s*/i, '')
      .replace(/^Base\s+/i, '')
      .replace(/\s*[—–-]\s*(?:Female|Male|Androgynous)\s*$/i, '')
      .replace(/\s*\((?:Female|Male|Androgynous)\)\s*$/i, '')
      .replace(/\s+Anatomy\s*\(Adult Only\)\s*$/i, '')
      .replace(/\s*\(Adult Only\)\s*$/i, '')
      .replace(/\s+Anatomy\s*$/i, '')
      .trim();
    if (cleaned) return cleaned;
  }
  return String(pool.slot || 'trait')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getAppearancePoolOptions(
  compiled: CompiledRuleset,
  pool: ActorGeneratorAppearancePoolDef,
  axisValues?: Record<string, string | undefined>
): Array<{ key: string; label: string; entry: any }> {
  return getTableEntryOptions(compiled, resolveAppearancePoolTableId(pool, axisValues), { key: 'random', label: 'Random' });
}

export function isDraftAdultAppearanceAllowed(
  compiled: CompiledRuleset,
  draft: Partial<ActorGenDraft>,
  resolvedAgeCurve?: string
): boolean {
  const ag = compiled.manifest.actorGenerator;
  const role = draft.role || ag?.defaultRole || 'npc';
  const cfg = getExactAgeConfig(compiled);
  let ageCurve = resolvedAgeCurve || draft.axisValues?.[cfg.ageAxisKey] || 'adult';
  let exactAge: number | undefined;
  let adultAge: number | undefined;
  if (isExactAgeEnabledForRole(compiled, role)) {
    const resolved = resolveAgeAndSizeFromSpecies(compiled, {
      role,
      age: parseDraftAge(draft, cfg.defaultAge),
      speciesKey: draft.axisValues?.[cfg.speciesAxisKey],
      ageCurveKey: ageCurve,
    });
    exactAge = resolved.age;
    adultAge = resolved.adultAge;
    if (!resolvedAgeCurve && resolved.ageCurveKey) ageCurve = resolved.ageCurveKey;
  } else {
    const rawAge = String(draft.age ?? '').trim();
    if (rawAge !== '' && Number.isFinite(Number(rawAge))) {
      exactAge = Math.trunc(Number(rawAge));
    }
  }
  const projectedFlags = projectAxisFlags(
    compiled,
    role,
    { ...(draft.axisValues || {}), [cfg.ageAxisKey]: ageCurve },
    exactAge !== undefined ? { [cfg.ageFlagKey]: exactAge } : {}
  );
  return evaluateAdultAppearanceGate(compiled, projectedFlags, { adultAge }).allowAdult;
}

export function pruneDraftAppearance(compiled: CompiledRuleset, draft: ActorGenDraft): void {
  const allowedPools = getApplicableAppearancePools(compiled, draft.role, {
    includeAdultOnly: isDraftAdultAppearanceAllowed(compiled, draft),
  });
  const poolBySlot = new Map(allowedPools.map((p) => [p.slot, p]));
  const nextSel: Record<string, string> = {};
  for (const [slot, val] of Object.entries(draft.appearanceSelections || {})) {
    const pool = poolBySlot.get(slot as AppearanceSlot);
    if (!pool || !val || val === 'random') continue;
    const validKeys = new Set(getAppearancePoolOptions(compiled, pool, draft.axisValues).map((o) => o.key));
    if (validKeys.has(val)) nextSel[slot] = val;
  }
  draft.appearanceSelections = nextSel;
  if (allowedPools.length === 0) draft.builderTab = 'core';
}

export function getApplicableAppearancePools(
  compiled: CompiledRuleset,
  role: string,
  opts: { includeAdultOnly?: boolean } = {}
): ActorGeneratorAppearancePoolDef[] {
  const includeAdultOnly = opts.includeAdultOnly !== false;
  return (compiled.manifest.actorGenerator?.appearancePools || []).filter((pool) => {
    if (!pool || !isValidAppearanceSlot(pool.slot)) return false;
    if (!matchesRole(pool.appliesToRoles, role)) return false;
    if (!includeAdultOnly && pool.adultOnly) return false;
    const entries = compiled.manifest.tables?.[pool.tableId]?.entries;
    return Array.isArray(entries) && entries.length > 0;
  });
}

export function getAxisEntryKey(entry: any): string {
  const vk = entry?.values?.key;
  if (vk !== undefined && vk !== null && String(vk).trim()) return String(vk).trim();
  return slugifyKey(String(entry?.label || ''));
}

export function getAxisOptions(
  compiled: CompiledRuleset,
  axis: ActorGeneratorAxisDef,
  axisValues?: Record<string, string | undefined>
): Array<{ key: string; label: string; entry: any }> {
  const tblId = resolveAxisTableId(axis, axisValues);
  if (!tblId) return [];
  return getTableEntryOptions(compiled, tblId, axis.optional ? { key: 'none', label: 'None' } : undefined);
}

function findAxisEntry(
  compiled: CompiledRuleset,
  axis: ActorGeneratorAxisDef,
  rawVal: string | undefined,
  rng: Rng,
  preloadedOpts?: TableEntryOption[],
  axisValues?: Record<string, string | undefined>
): TableEntryOption | null {
  const nonNone = (preloadedOpts || getAxisOptions(compiled, axis, axisValues)).filter((o) => o.key !== 'none');
  if (nonNone.length === 0) return null;

  const q = String(rawVal ?? axis.defaultEntryKey ?? '').trim().toLowerCase();
  if (axis.optional && (!q || q === 'none' || q === 'skip')) {
    return null;
  }
  if (q === 'random') {
    return nonNone[rng.rollDie(nonNone.length) - 1];
  }
  if (q) {
    const hit = matchOptionByKeyOrLabel(nonNone, q, true);
    if (hit) return hit;
  }
  if (axis.optional) return null;
  return matchOptionByKeyOrLabel(nonNone, axis.defaultEntryKey) || nonNone[0];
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
  const { role, playerControlled } = resolveRoleAndPcDefault(compiled, spec.role, {
    playerControlled: spec.playerControlled,
  });

  const maxLevel = Math.max(1, ag?.maxLevel ?? 20);
  const explicitLevel = typeof spec.level === 'number' && Number.isFinite(spec.level)
    ? Math.max(1, Math.min(maxLevel, Math.trunc(spec.level)))
    : undefined;
  let level = explicitLevel ?? Math.max(1, Math.min(maxLevel, ag?.defaultLevel ?? 1));

  // Pre-resolve exact age, species, size, and nameKeyAxes before rolling default name
  const exactAgeCfg = getExactAgeConfig(compiled);
  const applicableAxes = getApplicableAxes(compiled, role);
  const optsByAxisKey = new Map<string, TableEntryOption[]>();
  const getCachedOpts = (ax: ActorGeneratorAxisDef): TableEntryOption[] => {
    const cacheKey = `${ax.key}:${resolveAxisTableId(ax, effectiveAxisValues) || ''}`;
    let cached = optsByAxisKey.get(cacheKey);
    if (!cached) {
      cached = getAxisOptions(compiled, ax, effectiveAxisValues);
      optsByAxisKey.set(cacheKey, cached);
    }
    return cached;
  };
  const { ageFlagKey, ageAxisKey, speciesAxisKey, sizeAxisKey } = exactAgeCfg;
  const effectiveAxisValues: Record<string, string | undefined> = { ...(spec.axisValues || {}) };
  let resolvedAgeSize: ResolvedAgeAndSize | null = null;

  const preResolveKeys = new Set<string>(ag?.nameKeyAxes || []);
  for (const ax of applicableAxes) {
    if (ax.tableByAxis?.axisKey) preResolveKeys.add(ax.tableByAxis.axisKey);
  }
  for (const preKey of preResolveKeys) {
    const ax = applicableAxes.find((a) => a.key === preKey);
    if (!ax) continue;
    const picked = findAxisEntry(compiled, ax, effectiveAxisValues[preKey], rng, getCachedOpts(ax), effectiveAxisValues);
    if (picked?.key) effectiveAxisValues[preKey] = picked.key;
  }

  if (isExactAgeEnabledForRole(compiled, role)) {
    const speciesAxis = applicableAxes.find((ax) => ax.key === speciesAxisKey);
    const ageAxis = applicableAxes.find((ax) => ax.key === ageAxisKey);
    const pickedSpecies = speciesAxis
      ? findAxisEntry(compiled, speciesAxis, effectiveAxisValues[speciesAxisKey], rng, getCachedOpts(speciesAxis))
      : null;
    if (pickedSpecies?.key) {
      effectiveAxisValues[speciesAxisKey] = pickedSpecies.key;
    }
    let prePickedAgeCurve = spec.axisValues?.[ageAxisKey];
    if (spec.age === undefined && ageAxis && String(prePickedAgeCurve || '').trim().toLowerCase() === 'random') {
      const rolledAgeCurve = findAxisEntry(compiled, ageAxis, 'random', rng, getCachedOpts(ageAxis));
      prePickedAgeCurve = rolledAgeCurve?.key;
    }
    resolvedAgeSize = resolveAgeAndSizeFromSpecies(compiled, {
      role,
      age: spec.age,
      speciesKey: pickedSpecies?.key,
      ageCurveKey: prePickedAgeCurve,
      explicitSizeKey: spec.axisValues?.[sizeAxisKey],
      applicableAxes,
      getOpts: getCachedOpts,
    });
    if (resolvedAgeSize.ageCurveKey) {
      effectiveAxisValues[ageAxisKey] = resolvedAgeSize.ageCurveKey;
    }
    if (resolvedAgeSize.sizeKey) {
      effectiveAxisValues[sizeAxisKey] = resolvedAgeSize.sizeKey;
    }
  }

  const count = Object.keys(store.actors).length + 1;
  const nameTblId = resolveNameTableId(compiled, role, effectiveAxisValues);
  const rolledName = nameTblId ? pickTableLabel(m.tables?.[nameTblId], rng) : undefined;
  const name = (spec.name && spec.name.trim()) || rolledName || `${getRoleLabel(compiled, role)} ${count}`;
  const slug = slugifyKey(name).slice(0, 14) || 'actor';
  const id = `${role}_${slug}_${count}_${rng.rollDie(999)}`;

  const actor = createInitialActor(compiled, id, name, {
    role,
    faction: spec.faction ?? m.roles?.[role]?.defaultFaction ?? (role === 'pc' || role === 'companion' ? 'party' : role === 'creature' ? 'hostile' : 'neutral'),
    playerControlled,
    seed: rng.rollDie(100000),
  });
  actor.level = level;
  actor.inScene = spec.inScene !== false;
  if (resolvedAgeSize?.age !== undefined) {
    actor.flags[ageFlagKey] = resolvedAgeSize.age;
  }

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
  for (const axis of applicableAxes) {
    const picked = findAxisEntry(compiled, axis, effectiveAxisValues[axis.key], rng, getCachedOpts(axis));
    if (!picked || !picked.entry) continue;
    const vals = picked.entry.values || {};
    const isExactAgeAxis = Boolean(resolvedAgeSize?.age !== undefined && axis.key === ageAxisKey);
    actor.flags[axis.key] = picked.key;
    actor.flags[`${axis.key}Label`] = isExactAgeAxis
      ? (resolvedAgeSize!.ageCurveLabel || cleanAxisLabel(picked.label))
      : picked.label;
    axisSummaryParts.push(
      isExactAgeAxis
        ? `${axis.label}: ${resolvedAgeSize!.age} (${actor.flags[`${axis.key}Label`]})`
        : `${axis.label}: ${picked.label}`
    );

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
    const parseKeyList = (raw: unknown): string[] => {
      if (Array.isArray(raw)) return raw.map((x) => String(x || '').trim()).filter(Boolean);
      if (typeof raw === 'string') return raw.split(',').map((s) => s.trim()).filter(Boolean);
      return [];
    };
    if (eff.traitsKey && vals[eff.traitsKey] !== undefined) {
      const powerCatalog = m.powers || {};
      const traitCatalog: any = (m as any).traits;
      const findTraitDisplay = (rawKey: string): string => {
        const lower = rawKey.toLowerCase();
        const pDef = powerCatalog[rawKey] || Object.values(powerCatalog).find((p: any) => String(p?.key || '').toLowerCase() === lower || String(p?.name || '').toLowerCase() === lower);
        if (pDef?.name) return pDef.name;
        if (Array.isArray(traitCatalog)) {
          const td = traitCatalog.find((t: any) => String(t?.key || '').toLowerCase() === lower || String(t?.name || '').toLowerCase() === lower);
          if (td?.name) return td.name;
        } else if (traitCatalog && typeof traitCatalog === 'object') {
          const td = traitCatalog[rawKey] || Object.entries(traitCatalog).find(([k, v]: [string, any]) => k.toLowerCase() === lower || String(v?.name || '').toLowerCase() === lower)?.[1];
          if (td?.name) return td.name;
        }
        return rawKey.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      };
      for (const tk of parseKeyList(vals[eff.traitsKey])) {
        const display = findTraitDisplay(tk);
        if (display && !actor.traits.includes(display)) actor.traits.push(display);
      }
    }
    if (eff.powersKey && vals[eff.powersKey] !== undefined) {
      const powerCatalog = m.powers || {};
      const existingPowers: string[] = Array.isArray(actor.flags.powers) ? [...actor.flags.powers] : [];
      for (const pk of parseKeyList(vals[eff.powersKey])) {
        const lower = pk.toLowerCase();
        const canonKey = pk in powerCatalog
          ? pk
          : Object.keys(powerCatalog).find((k) => k.toLowerCase() === lower || String(powerCatalog[k]?.name || '').toLowerCase() === lower);
        if (canonKey && !existingPowers.includes(canonKey)) existingPowers.push(canonKey);
      }
      if (existingPowers.length > 0) actor.flags.powers = existingPowers;
    }
    if (eff.omitResourcesWhenKey) {
      const triggerVal = Number(vals[eff.omitResourcesWhenKey.flagKey]);
      if (Number.isFinite(triggerVal) && triggerVal > 0) {
        for (const rk of eff.omitResourcesWhenKey.resources) omittedSet.add(rk);
      }
    }
    if (eff.appearanceSlot) {
      if (isExactAgeAxis && eff.appearanceSlot === 'age') {
        const exactAgeNum = resolvedAgeSize!.age!;
        const stageProse = String(picked.entry.appearance?.prose || '').trim();
        const ageProse = /^(?:child|teenager|youth|boy|girl)$/i.test(stageProse)
          ? `${exactAgeNum}-year-old ${stageProse.toLowerCase()}`
          : `${exactAgeNum}-year-old`;
        const baseTags = picked.entry.appearance?.imageTags;
        profileMods.appearanceEntries!.push({
          slot: 'age',
          priority: picked.entry.appearance?.priority ?? axis.appearancePriority ?? 35,
          prose: ageProse,
          ...(baseTags ? { imageTags: baseTags } : {}),
        });
      } else if (picked.entry.appearance && typeof picked.entry.appearance === 'object') {
        profileMods.appearanceEntries!.push({
          ...picked.entry.appearance,
          slot: isValidAppearanceSlot(picked.entry.appearance.slot) ? picked.entry.appearance.slot : eff.appearanceSlot,
        });
      } else {
        const neutralSet = new Set(axis.neutralEntryKeys || ['medium', 'adult', 'standard']);
        const isNeutral = picked.key === axis.defaultEntryKey || neutralSet.has(picked.key);
        if (!isNeutral) {
          const cleanLabel = cleanAxisLabel(picked.label);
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

  // Build shared attribute priority list (spec.attrPriorities -> cls.primaryAttrs)
  const priorityAttrs: string[] = [];
  for (const k of spec.attrPriorities || []) {
    if (attrMap.has(k) && !priorityAttrs.includes(k)) priorityAttrs.push(k);
  }
  for (const k of chosenCls?.primaryAttrs || []) {
    if (attrMap.has(k) && !priorityAttrs.includes(k)) priorityAttrs.push(k);
  }

  // Assign attribute array prioritized by priorityAttrs -> remaining attrs
  if (!hasBaseline && pendingAttrArray.length > 0) {
    const sorted = pendingAttrArray.slice().sort((a, b) => b - a);
    const orderedKeys = [...priorityAttrs];
    for (const a of attrDefs) {
      if (!orderedKeys.includes(a.key)) orderedKeys.push(a.key);
    }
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
      const fk = slugifyKey(feat.label);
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
  const { isJuvenile, isMindless, adultOnlySlots } = evaluateAdultAppearanceGate(compiled, actor.flags || {}, {
    actor,
    attr: actor.attr,
    res: actor.res,
    adultAge: resolvedAgeSize?.adultAge,
  });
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
    if (!matchesRole(pool.appliesToRoles, role)) continue;
    if (pool.adultOnly && (isJuvenile || isMindless)) continue;
    const poolTableId = resolveAppearancePoolTableId(pool, effectiveAxisValues);
    const resolved = resolveAppearancePoolEntry(
      m.tables?.[poolTableId],
      pool.slot,
      pool.priority ?? 32,
      spec.appearanceSelections?.[pool.slot],
      rng
    );
    if (resolved && (resolved.prose || resolved.imageTags)) {
      profileMods.appearanceEntries!.push(resolved);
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
  const { role, playerControlled } = resolveRoleAndPcDefault(compiled, overrides.role, {
    preferNpc: true,
    playerControlled: overrides.playerControlled,
  });
  const exactAgeCfg = getExactAgeConfig(compiled);
  const axisValues = buildEditableAxisDefaults(compiled, role, overrides.axisValues);
  const defaultAgeStr = isExactAgeEnabledForRole(compiled, role) ? String(exactAgeCfg.defaultAge) : '';
  return {
    mode: overrides.mode || 'pick_mode',
    builderTab: overrides.builderTab || 'core',
    name: overrides.name || '',
    role,
    level: overrides.level ?? (compiled.manifest.actorGenerator?.defaultLevel ?? 1),
    age: overrides.age !== undefined ? String(overrides.age) : defaultAgeStr,
    playerControlled,
    archetype: overrides.archetype || 'none',
    axisValues,
    appearanceSelections: { ...(overrides.appearanceSelections || {}) },
    customAppearance: overrides.customAppearance || '',
    concept: overrides.concept || '',
    builtSpec: overrides.builtSpec || null,
    preview: overrides.preview || null,
    error: overrides.error || '',
  };
}

export function syncDraftAxesForRole(compiled: CompiledRuleset, draft: ActorGenDraft): void {
  draft.axisValues = buildEditableAxisDefaults(compiled, draft.role, draft.axisValues);
  if (isExactAgeEnabledForRole(compiled, draft.role)) {
    if (!String(draft.age || '').trim()) {
      draft.age = String(getExactAgeConfig(compiled).defaultAge);
    }
  } else {
    draft.age = '';
  }
  pruneDraftAppearance(compiled, draft);
  const allowed = getClassesForRole(compiled, draft.role);
  if (draft.archetype !== 'none' && draft.archetype !== 'random' && !allowed.some((c) => c.key === draft.archetype || c.label === draft.archetype)) {
    draft.archetype = 'none';
  }
}

export function buildSpecFromDraft(draft: ActorGenDraft): ActorGenSpec {
  const rawAge = String(draft.age ?? '').trim();
  const parsedAge = rawAge !== '' && Number.isFinite(Number(rawAge)) ? Math.trunc(Number(rawAge)) : undefined;
  const appearanceSelections: Record<string, string> = {};
  for (const [slot, val] of Object.entries(draft.appearanceSelections || {})) {
    if (val && val !== 'random') appearanceSelections[slot] = val;
  }
  const hasSelections = Object.keys(appearanceSelections).length > 0;
  const customLook = String(draft.customAppearance || '').trim();
  if (draft.builtSpec) {
    const mergedExtra = customLook
      ? [
          ...(draft.builtSpec.extraAppearance || []),
          { slot: 'other' as AppearanceSlot, priority: 42, prose: customLook },
        ]
      : draft.builtSpec.extraAppearance;
    return {
      ...draft.builtSpec,
      name: draft.name.trim() || draft.builtSpec.name,
      role: draft.role || draft.builtSpec.role,
      level: draft.level || draft.builtSpec.level,
      ...(parsedAge !== undefined ? { age: parsedAge } : {}),
      playerControlled: draft.playerControlled,
      ...(hasSelections ? { appearanceSelections } : {}),
      ...(mergedExtra && mergedExtra.length > 0 ? { extraAppearance: mergedExtra } : {}),
    };
  }
  return {
    name: draft.name.trim() || undefined,
    role: draft.role,
    level: draft.level,
    ...(parsedAge !== undefined ? { age: parsedAge } : {}),
    playerControlled: draft.playerControlled,
    archetype: draft.archetype && draft.archetype !== 'none' ? draft.archetype : undefined,
    axisValues: { ...draft.axisValues },
    ...(hasSelections ? { appearanceSelections } : {}),
    ...(customLook ? { extraAppearance: [{ slot: 'other' as AppearanceSlot, priority: 42, prose: customLook }] } : {}),
  };
}

export function applyPresetToSpec(preset: ActorGeneratorPresetDef, nameOverride?: string): ActorGenSpec {
  return {
    name: nameOverride?.trim() || undefined,
    role: preset.role,
    faction: preset.faction,
    level: preset.level,
    ...(preset.age !== undefined ? { age: preset.age } : {}),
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
  const { ageFlagKey, ageAxisKey } = getExactAgeConfig(compiled);
  const axisSummary = getApplicableAxes(compiled, actor.role)
    .map((ax) => {
      const lbl = actor.flags[`${ax.key}Label`];
      if (!lbl) return '';
      if (ax.key === ageAxisKey && typeof actor.flags[ageFlagKey] === 'number' && Number.isFinite(actor.flags[ageFlagKey])) {
        return `Age ${actor.flags[ageFlagKey]} (${lbl})`;
      }
      return lbl;
    })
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
    traitsLine: actor.traits.length > 0 ? actor.traits.join(', ') : '',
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
    if (ax.tableByAxis?.tables && Object.keys(ax.tableByAxis.tables).length > 0) {
      const grouped = Object.entries(ax.tableByAxis.tables)
        .map(([parentVal, tblId]) => {
          const keys = getTableEntryOptions(compiled, tblId).map((o) => o.key).join('|');
          return `${parentVal}: ${keys}`;
        })
        .join('; ');
      return `  - ${ax.key} (${ax.label}, depends on ${ax.tableByAxis.axisKey}): ${grouped}`;
    }
    const keys = getAxisOptions(compiled, ax).map((o) => o.key).join('|');
    return `  - ${ax.key} (${ax.label}): ${keys}`;
  });

  const systemPrompt = [
    `You are a JSON character & NPC designer for the TTRPG "${m.name}" (${m.id}).`,
    `Return ONLY valid JSON with NO markdown or commentary.`,
    `Output shape: { "name": "...", "role": "<role>", "level": 1${ag?.exactAge?.enabled ? ', "age": 24' : ''}, "archetype": "<classKey|null>", "axisValues": { "<axisKey>": "<rowKey>" }, "attrPriorities": ["<attrKey>", ...], "grantItems": ["<itemKey>", ...], "appearance": [{ "slot": "<slotId>", "priority": 40, "prose": "...", "imageTags": "comma-separated Danbooru tags", "imageRating": "general|sensitive|questionable|explicit" }], "aiBehaviorHint": "1 short behavioral sentence", "notes": "brief GM note" }`,
    `Valid roles: ${roles}`,
    `Valid classes/archetypes: ${classes || 'none'}`,
    `Valid attributes (case-sensitive): ${attrs}`,
    ...(axisLines.length > 0 ? [`Valid axisValues:\n${axisLines.join('\n')}`] : []),
    ...(ag?.exactAge?.enabled ? [`Exact age rule: for mortal roles (${(ag.exactAge.appliesToRoles || ['pc', 'companion', 'npc']).join(', ')}), provide an integer "age" and species (when applicable); ageCurve and size are derived automatically from age + species. Creatures still set size directly.`] : []),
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
  const { role, playerControlled } = resolveRoleAndPcDefault(compiled, parsed.role, {
    fallbackRole: fallback.role,
    playerControlled: fallback.playerControlled,
  });
  const maxLv = Math.max(1, m.actorGenerator?.maxLevel ?? 20);
  const rawLv = Number(parsed.level ?? fallback.level ?? m.actorGenerator?.defaultLevel ?? 1);
  const level = Number.isFinite(rawLv) ? Math.max(1, Math.min(maxLv, Math.trunc(rawLv))) : 1;

  let archetype: string | undefined;
  if (typeof parsed.archetype === 'string' && parsed.archetype.trim() && parsed.archetype !== 'none') {
    const cls = findClassDef(compiled, parsed.archetype.trim());
    if (cls) archetype = cls.key;
  }

  const axisValues: Record<string, string> = {};
  const applicableForParse = getApplicableAxes(compiled, role);
  const parseAxis = (ax: ActorGeneratorAxisDef) => {
    const rawVal = parsed.axisValues?.[ax.key];
    const validOpts = getAxisOptions(compiled, ax, axisValues);
    if (validOpts.length === 0) return;
    if (typeof rawVal === 'string' && rawVal.trim()) {
      const hit = matchOptionByKeyOrLabel(validOpts, rawVal);
      if (hit) axisValues[ax.key] = hit.key;
      else if (ax.defaultEntryKey && validOpts.some((o) => o.key === ax.defaultEntryKey)) axisValues[ax.key] = ax.defaultEntryKey;
    } else if (ax.defaultEntryKey && validOpts.some((o) => o.key === ax.defaultEntryKey)) {
      axisValues[ax.key] = ax.defaultEntryKey;
    }
  };
  for (const ax of applicableForParse) {
    if (!ax.tableByAxis) parseAxis(ax);
  }
  for (const ax of applicableForParse) {
    if (ax.tableByAxis) parseAxis(ax);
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

  const rawAge = parsed.age !== undefined && parsed.age !== null && String(parsed.age).trim() !== '' ? Number(parsed.age) : NaN;
  const { ageFlagKey, ageAxisKey, speciesAxisKey, sizeAxisKey } = getExactAgeConfig(compiled);
  let parsedAge: number | undefined;
  let parsedAdultAge: number | undefined;
  if (isExactAgeEnabledForRole(compiled, role)) {
    const resolved = resolveAgeAndSizeFromSpecies(compiled, {
      role,
      age: Number.isFinite(rawAge) ? rawAge : undefined,
      speciesKey: axisValues[speciesAxisKey],
      ageCurveKey: axisValues[ageAxisKey],
      explicitSizeKey: Number.isFinite(rawAge) ? undefined : axisValues[sizeAxisKey],
    });
    parsedAge = resolved.age;
    parsedAdultAge = resolved.adultAge;
    if (resolved.ageCurveKey) {
      axisValues[ageAxisKey] = resolved.ageCurveKey;
    }
    if (resolved.sizeKey) {
      axisValues[sizeAxisKey] = resolved.sizeKey;
    }
  }
  const juvFlags = projectAxisFlags(
    compiled,
    role,
    axisValues,
    parsedAge !== undefined ? { [ageFlagKey]: parsedAge } : {}
  );
  const { isJuvenile: parsedJuvenile, adultOnlySlots: parsedAdultOnlySlots } = evaluateAdultAppearanceGate(
    compiled,
    juvFlags,
    { adultAge: parsedAdultAge }
  );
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
      const imageRating = normalizeImageRating(raw.imageRating);
      if (imageRating) entry.imageRating = imageRating;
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
      ...(parsedAge !== undefined ? { age: parsedAge } : {}),
      playerControlled,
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
    const rawName = cleanAxisLabel(opts.baseName || opts.spawn?.namePrefix || opts.preset?.label);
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
    const tokenSources = [rawName, cleanAxisLabel(opts.preset?.label)];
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

export function getActivePartyMetrics(store: StoreState): { partySize: number; partyAvgLevel: number } {
  const partyActors = Object.values(store.actors).filter(
    (a) => a.inScene && (a.playerControlled || a.faction === 'party') && (a.res?.hp ?? 1) > 0
  );
  if (partyActors.length === 0) {
    const active = store.actors[store.activeActorId];
    return { partySize: 1, partyAvgLevel: Math.max(1, active?.level || 1) };
  }
  const avg = partyActors.reduce((sum, a) => sum + Math.max(1, a.level || 1), 0) / partyActors.length;
  return { partySize: partyActors.length, partyAvgLevel: Math.max(1, Math.round(avg)) };
}

const THREAT_WEIGHTS: Record<'minion' | 'standard' | 'elite' | 'boss', number> = {
  minion: 0.5,
  standard: 1.0,
  elite: 1.5,
  boss: 2.5,
};

function normalizeMonsterToken(raw: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (s.length <= 3) return s;
  if (s.endsWith('ies') && s.length > 4) return `${s.slice(0, -3)}y`;
  if (s.endsWith('ves') && s.length > 4) return `${s.slice(0, -3)}f`;
  if (s.endsWith('ses') || s.endsWith('xes') || s.endsWith('ches') || s.endsWith('shes')) return s.slice(0, -2);
  if (s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
  return s;
}

function tokenizeMonsterPhrase(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2)
    .map(normalizeMonsterToken);
}

export interface BestiaryMatchResult {
  key: string;
  label: string;
  type: string;
  baseLevel: number;
  minLevel: number;
  maxLevel: number;
  size: string;
  roleTemplate: 'minion' | 'standard' | 'elite' | 'boss';
  susceptibility: string;
  presetId?: string;
  score: number;
}

export function matchBestiaryEntry(
  compiled: CompiledRuleset,
  query: string,
  targetLevel: number
): BestiaryMatchResult | null {
  const qLow = String(query || '').trim().toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!qLow) return null;
  const qNorm = qLow.split(' ').map(normalizeMonsterToken).join(' ');
  const qTokens = new Set(tokenizeMonsterPhrase(qLow));
  if (qTokens.size === 0) return null;

  const presets = compiled.manifest.actorGenerator?.presets || [];
  const findPresetId = (key: string): string | undefined => {
    const low = key.toLowerCase();
    const hit = presets.find((p) => p.id.toLowerCase() === low || p.id.toLowerCase().startsWith(`${low}_`));
    return hit?.id;
  };

  const validThreat = (raw: any): 'minion' | 'standard' | 'elite' | 'boss' => {
    const s = String(raw || '').toLowerCase();
    if (s === 'minion' || s === 'standard' || s === 'elite' || s === 'boss') return s;
    return 'standard';
  };

  const scoreCandidate = (cand: {
    key: string;
    label: string;
    aliases: string[];
    baseLevel: number;
    minLevel: number;
    maxLevel: number;
  }): number => {
    const keyLow = cand.key.toLowerCase().replace(/_/g, ' ');
    const keyNorm = keyLow.split(' ').map(normalizeMonsterToken).join(' ');
    const labelLow = cand.label.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
    const labelNorm = labelLow.split(' ').map(normalizeMonsterToken).join(' ');
    const aliasNorms = cand.aliases.map((a) =>
      a.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').map(normalizeMonsterToken).join(' ')
    );

    let textScore = 0;
    if (
      qLow === keyLow ||
      qNorm === keyNorm ||
      qLow === labelLow ||
      qNorm === labelNorm ||
      aliasNorms.some((a) => a && (a === qLow || a === qNorm))
    ) {
      textScore = 100;
    } else {
      const labelTokens = new Set(tokenizeMonsterPhrase(labelLow));
      const keyTokens = new Set(tokenizeMonsterPhrase(keyLow));
      const aliasTokenSet = new Set<string>();
      for (const a of cand.aliases) {
        for (const tk of tokenizeMonsterPhrase(a)) aliasTokenSet.add(tk);
      }
      let hasAliasWord = false;
      let hasLabelWord = false;
      for (const qt of qTokens) {
        if (aliasTokenSet.has(qt) || keyTokens.has(qt)) hasAliasWord = true;
        if (labelTokens.has(qt)) hasLabelWord = true;
      }
      if (hasAliasWord || hasLabelWord) {
        textScore = 75 + (hasAliasWord && hasLabelWord ? 10 : 0);
      } else {
        const subHit =
          (labelNorm.length >= 4 && qNorm.length >= 4 && (labelNorm.includes(qNorm) || qNorm.includes(labelNorm))) ||
          aliasNorms.some((a) => a.length >= 4 && qNorm.length >= 4 && (a.includes(qNorm) || qNorm.includes(a)));
        if (subHit) textScore = 40;
      }
    }

    if (textScore <= 0) return -999;

    const inRange = targetLevel >= cand.minLevel && targetLevel <= cand.maxLevel;
    const levelScore = inRange
      ? 30 - Math.min(20, Math.abs(targetLevel - cand.baseLevel))
      : -Math.min(35, (targetLevel < cand.minLevel ? cand.minLevel - targetLevel : targetLevel - cand.maxLevel) * 4);
    return textScore + levelScore;
  };

  let best: BestiaryMatchResult | null = null;
  const maxLvCap = compiled.manifest.actorGenerator?.maxLevel ?? 20;

  for (const [tKey, tDef] of Object.entries(compiled.manifest.tables || {})) {
    const cols = tDef.columns || [];
    const isBestiary = tKey.toLowerCase().includes('bestiary') || (cols.includes('level') && (cols.includes('roleTemplate') || cols.includes('key')));
    if (!isBestiary || !Array.isArray(tDef.entries)) continue;
    for (const entry of tDef.entries) {
      const vals = entry.values || {};
      const key = String(vals.key || entry.label || '').trim();
      if (!key) continue;
      const baseLevel = Math.max(1, Math.min(maxLvCap, Math.round(Number(vals.level || 1))));
      const minLevel = Math.max(1, Math.round(Number(vals.minLevel ?? Math.max(1, baseLevel - 2))));
      const maxLevel = Math.min(maxLvCap, Math.max(minLevel, Math.round(Number(vals.maxLevel ?? Math.min(maxLvCap, baseLevel + 3)))));
      const aliases = typeof vals.aliases === 'string'
        ? vals.aliases.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      const score = scoreCandidate({ key, label: String(entry.label || key), aliases, baseLevel, minLevel, maxLevel });
      if (score <= 0) continue;
      if (!best || score > best.score) {
        best = {
          key,
          label: String(entry.label || key),
          type: String(vals.type || 'monster'),
          baseLevel,
          minLevel,
          maxLevel,
          size: String(vals.size || 'medium'),
          roleTemplate: validThreat(vals.roleTemplate),
          susceptibility: String(vals.susceptibility || 'standard'),
          presetId: findPresetId(key),
          score,
        };
      }
    }
  }

  if (!best) {
    for (const p of presets) {
      if (p.role !== 'creature' && p.faction !== 'hostile') continue;
      const baseLevel = Math.max(1, Math.min(maxLvCap, Math.round(p.level || 1)));
      const minLevel = Math.max(1, baseLevel - 2);
      const maxLevel = Math.min(maxLvCap, baseLevel + 3);
      const score = scoreCandidate({ key: p.id, label: p.label, aliases: [], baseLevel, minLevel, maxLevel });
      if (score <= 0) continue;
      if (!best || score > best.score) {
        best = {
          key: p.id,
          label: p.label.replace(/\s*\(Lv\.\s*\d+\)\s*$/i, '').trim(),
          type: p.role === 'npc' ? 'human' : 'monster',
          baseLevel,
          minLevel,
          maxLevel,
          size: String(p.axisValues?.size || 'medium'),
          roleTemplate: validThreat(p.axisValues?.roleTemplate),
          susceptibility: String(p.axisValues?.susceptibility || 'standard'),
          presetId: p.id,
          score,
        };
      }
    }
  }

  return best;
}

function getEffectivePartyContext(
  compiled: CompiledRuleset,
  store: StoreState
): { partySize: number; partyAvgLevel: number; partyScaling: boolean; effectivePartySize: number } {
  const { partySize, partyAvgLevel } = getActivePartyMetrics(store);
  const partyScaling = resolveSettingsMap(compiled, store).partyScaling !== false;
  return { partySize, partyAvgLevel, partyScaling, effectivePartySize: partyScaling ? partySize : 1 };
}

function pickUniqueSpawnName(
  baseName: string,
  index: number,
  count: number,
  epithetPool: string[],
  startOffset: number,
  usedNames: Set<string>
): string {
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
    name = picked || `${baseName} ${index + 1}`;
  }
  usedNames.add(name.toLowerCase());
  return name;
}

function applyPartyBossScaling(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  effectivePartySize: number,
  rng: Rng
): void {
  if (effectivePartySize < 3) return;
  const mult = 1 + 0.25 * (effectivePartySize - 2);
  actor.profileMods = actor.profileMods || {};
  actor.profileMods.resourceMults = actor.profileMods.resourceMults || {};
  actor.profileMods.resourceMults.hp = Number(((actor.profileMods.resourceMults.hp ?? 1) * mult).toFixed(4));
  recalcActorResources(compiled, actor, { resetToStart: true, rng });
  if (actor.shields?.ward && actor.shields.ward.max > 0) {
    const scaledMax = Math.max(1, Math.round(actor.shields.ward.max * mult));
    actor.shields.ward.max = scaledMax;
    actor.shields.ward.cur = scaledMax;
  }
}

export function planNarrativeHostiles(
  compiled: CompiledRuleset,
  store: StoreState,
  rawHostiles: Array<{ name: string; type?: string; count?: number; threat?: string; concept?: string }>,
  opts: { forceScaleToParty?: boolean } = {}
): SuggestedHostileGroup[] {
  const { partyAvgLevel, effectivePartySize } = getEffectivePartyContext(compiled, store);
  const maxLvCap = compiled.manifest.actorGenerator?.maxLevel ?? 20;
  const maxBudget = Math.max(1.5, Number((effectivePartySize * 1.5).toFixed(2)));
  const maxActors = Math.min(6, effectivePartySize + 2);
  let usedBudget = 0;
  let usedActors = 0;

  const out: SuggestedHostileGroup[] = [];
  for (const raw of (rawHostiles || []).slice(0, 3)) {
    const cleanName = String(raw?.name || '').trim();
    if (!cleanName) continue;
    const match = matchBestiaryEntry(compiled, `${raw.type || ''} ${cleanName}`.trim(), partyAvgLevel);

    const rawThreat = String(raw.threat || '').toLowerCase();
    let threat: 'minion' | 'standard' | 'elite' | 'boss' =
      rawThreat === 'minion' || rawThreat === 'standard' || rawThreat === 'elite' || rawThreat === 'boss'
        ? rawThreat
        : match?.roleTemplate || 'standard';
    if (match && match.maxLevel <= 9 && threat === 'boss') {
      threat = 'elite';
    }

    const band: [number, number] =
      threat === 'minion'
        ? [Math.max(1, partyAvgLevel - 1), partyAvgLevel]
        : threat === 'elite'
          ? [partyAvgLevel, Math.min(maxLvCap, partyAvgLevel + 2)]
          : threat === 'boss'
            ? [Math.min(maxLvCap, partyAvgLevel + 1), Math.min(maxLvCap, partyAvgLevel + 3)]
            : [Math.max(1, partyAvgLevel - 1), Math.min(maxLvCap, partyAvgLevel + 1)];

    const baseTarget = match ? match.baseLevel : partyAvgLevel;
    const idealLevel = Math.max(band[0], Math.min(band[1], baseTarget));
    let level = idealLevel;
    let outOfTier: 'above' | 'below' | null = null;
    if (match) {
      if (!opts.forceScaleToParty) {
        if (idealLevel < match.minLevel) {
          level = match.minLevel;
          outOfTier = 'above';
        } else if (idealLevel > match.maxLevel) {
          level = match.maxLevel;
          outOfTier = 'below';
        }
      } else {
        level = Math.min(match.maxLevel, Math.max(1, idealLevel));
        if (idealLevel > match.maxLevel) outOfTier = 'below';
      }
    }

    const weight = THREAT_WEIGHTS[threat];
    const requestedCount = Math.max(1, Math.min(12, Math.round(Number(raw.count || 1))));
    const remActors = Math.max(0, maxActors - usedActors);
    const remBudgetCount = Math.floor((maxBudget - usedBudget + 0.001) / weight);
    let count = Math.min(requestedCount, remActors, remBudgetCount);
    if (count <= 0 && usedActors === 0) count = 1;
    if (count <= 0) continue;

    usedBudget += count * weight;
    usedActors += count;

    out.push({
      name: cleanName,
      ...(raw.type ? { type: raw.type } : {}),
      ...(raw.concept ? { concept: raw.concept } : {}),
      requestedCount,
      count,
      ...(requestedCount > count ? { omittedCount: requestedCount - count } : {}),
      threat,
      level,
      idealLevel,
      ...(match ? { minLevel: match.minLevel, maxLevel: match.maxLevel, matchedKey: match.key, matchedLabel: match.label } : {}),
      outOfTier,
      ...(match?.presetId ? { presetId: match.presetId } : {}),
      role: match?.type === 'human' ? 'npc' : 'creature',
      size: match?.size || 'medium',
      susceptibility: match?.susceptibility || 'standard',
    });
  }
  return out;
}

export function spawnNarrativeHostiles(
  compiled: CompiledRuleset,
  store: StoreState,
  groups: SuggestedHostileGroup[],
  opts: { forceScaleToParty?: boolean; startCombat?: boolean; rng?: Rng } = {}
): { ok: boolean; spawned: ActorRuntimeState[]; summary: string } {
  const rng = opts.rng ?? createRng();
  const effectiveGroups = opts.forceScaleToParty
    ? planNarrativeHostiles(
        compiled,
        store,
        groups.map((g) => ({
          name: g.name,
          type: g.type,
          count: g.count,
          threat: g.threat,
          concept: g.concept,
        })),
        { forceScaleToParty: true }
      )
    : groups;

  const { partyScaling, effectivePartySize } = getEffectivePartyContext(compiled, store);
  const presets = compiled.manifest.actorGenerator?.presets || [];
  const usedNames = new Set(Object.values(store.actors).map((a) => a.name.toLowerCase()));
  const spawned: ActorRuntimeState[] = [];

  for (const g of effectiveGroups) {
    const preset = g.presetId ? presets.find((p) => p.id === g.presetId) : undefined;
    const baseSpec = preset ? applyPresetToSpec(preset) : {};
    const role = g.role || baseSpec.role || 'creature';
    const baseName = g.name.trim() || g.matchedLabel || 'Hostile';
    const mergedAxisValues: Record<string, string> = {
      ...(baseSpec.axisValues || {}),
      roleTemplate: g.threat,
      apexAge: 'none',
      size: g.size || baseSpec.axisValues?.size || 'medium',
      susceptibility: g.susceptibility || baseSpec.axisValues?.susceptibility || 'standard',
      ...(role === 'npc' ? { ageCurve: baseSpec.axisValues?.ageCurve || 'adult' } : {}),
    };
    const epithetPool = resolveSpawnEpithetPool(compiled, {
      preset,
      role,
      baseName,
      axisValues: mergedAxisValues,
      archetype: baseSpec.archetype,
    });
    const startOffset = Math.floor(rng.nextFloat() * epithetPool.length) % epithetPool.length;
    const count = Math.max(1, Math.min(6, Math.round(g.count || 1)));

    for (let i = 0; i < count; i++) {
      const name = pickUniqueSpawnName(baseName, i, count, epithetPool, startOffset, usedNames);
      const gen = generateActorFromSpec(
        compiled,
        store,
        {
          ...baseSpec,
          name,
          role,
          faction: 'hostile',
          level: g.level,
          playerControlled: false,
          axisValues: { ...mergedAxisValues },
          ...(g.concept ? { notes: g.concept } : {}),
        },
        { rng, commit: true, switchTo: false }
      );
      if (partyScaling && g.threat === 'boss') {
        applyPartyBossScaling(compiled, gen.actor, effectivePartySize, rng);
      }
      spawned.push(gen.actor);
    }
  }

  if (spawned.length === 0) {
    return { ok: false, spawned: [], summary: 'No hostiles spawned.' };
  }
  store.ui.actionTargetId = spawned[0].id;
  if (opts.startCombat !== false) {
    if (compiled.manifest.sceneModes?.combat && store.stage.mode !== 'combat') {
      setSceneMode(compiled, store, 'combat', { rng });
    }
    if (!store.turns?.active) {
      startTurnTracker(compiled, store, { rng });
    } else {
      for (const a of spawned) {
        if (!store.turns.order.some((e) => e.actorId === a.id)) {
          store.turns.order.push({ actorId: a.id, pass: 1, init: 1 });
        }
      }
    }
  }
  store.stateRev++;
  const summary = `Hostiles entered: ${spawned.map((a) => `${a.name} Lv.${a.level}`).join(', ')}`;
  return { ok: true, spawned, summary };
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
  const { partyAvgLevel, partyScaling, effectivePartySize } = getEffectivePartyContext(compiled, store);
  const baseLevel = Math.max(1, partyAvgLevel || activeActor?.level || 1);
  const presets = compiled.manifest.actorGenerator?.presets || [];
  const spawned: ActorRuntimeState[] = [];
  const usedNames = new Set(Object.values(store.actors).map((a) => a.name.toLowerCase()));

  for (const sp of template.spawns || []) {
    const preset = sp.presetId ? presets.find((p) => p.id === sp.presetId) : undefined;
    const rawCount = sp.countExpr
      ? Number(
          evalExpr(
            sp.countExpr,
            { actor: activeActor, stage: store.stage, world: store.world, partySize: effectivePartySize, partyAvgLevel: baseLevel },
            { rng }
          ).value ?? 1
        )
      : 1;
    const count = Math.max(0, Math.min(8, Math.round(rawCount)));
    if (count === 0) continue;
    const baseSpec = preset ? applyPresetToSpec(preset) : {};
    const role = sp.role || baseSpec.role || 'creature';
    const faction = sp.faction || baseSpec.faction || (role === 'npc' ? 'neutral' : 'hostile');
    const mergedAxisValues = { ...(baseSpec.axisValues || {}), ...(sp.axisValues || {}) };
    const baseName = sp.namePrefix || cleanAxisLabel(preset?.label) || getRoleLabel(compiled, role);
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
      const name = pickUniqueSpawnName(baseName, i, count, epithetPool, startOffset, usedNames);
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
      if (
        partyScaling &&
        faction === 'hostile' &&
        (mergedAxisValues.roleTemplate === 'boss' || gen.actor.flags.roleTemplate === 'boss')
      ) {
        applyPartyBossScaling(compiled, gen.actor, effectivePartySize, rng);
      }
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
