import { APPEARANCE_SLOT_DEFS, isValidAppearanceSlot } from '../core/appearanceSlots.ts';
import type {
  AppearanceSlot,
  ContentCreatorTypeDef,
  HomebrewTargetSection,
  ImageRating,
  RulesetManifest,
  RulesetOverlay,
} from '../core/types.ts';
import { validateOverlayEntryAgainstBase } from '../manifest/validator.ts';

export const OVERLAY_SCHEMA_VERSION = 1;

const IMAGE_RATINGS: readonly ImageRating[] = ['general', 'sensitive', 'questionable', 'explicit'];
const COMMON_HB_SLOTS: readonly AppearanceSlot[] = [
  'full_outfit',
  'top',
  'bottom',
  'apron',
  'outerwear',
  'headwear',
  'eyewear',
  'neck_accessory',
  'held_main',
  'held_off',
  'legwear',
  'footwear',
  'underwear_top',
  'underwear_bottom',
  'restraints_arms',
  'restraints_waist',
  'restraints_legs',
  'torso_armor',
  'legs_armor',
  'hands',
  'waist',
  'back',
  'aura',
  'device',
  'other',
];

export function createEmptyOverlay(rulesetId: string): RulesetOverlay {
  return {
    overlaySchemaVersion: OVERLAY_SCHEMA_VERSION,
    targetRulesetId: rulesetId,
    updatedAt: new Date().toISOString(),
    items: {},
    facilities: {},
    powers: {},
    conditions: {},
    restraints: {},
    tableAdditions: {},
    meta: {},
  };
}

export function slugifyHomebrewKey(name: string, prefix = 'hb_'): string {
  const clean = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  const base = clean || 'custom';
  if (prefix && !base.startsWith(prefix)) return `${prefix}${base}`;
  return base;
}

export function getContentCreatorTypes(manifest: RulesetManifest): ContentCreatorTypeDef[] {
  const configured = manifest.contentCreator?.types;
  if (Array.isArray(configured) && configured.length > 0) {
    return configured;
  }
  const types: ContentCreatorTypeDef[] = [
    {
      id: 'item',
      label: 'Item',
      targetSection: 'items',
      description: 'Equipment, tool, weapon, or consumable.',
      defaults: { kind: 'equipment', slot: 'equipped_item' },
    },
    {
      id: 'power',
      label: 'Power / Feat',
      targetSection: 'powers',
      description: 'Passive or active character ability.',
      defaults: {},
    },
    {
      id: 'facility',
      label: 'Facility',
      targetSection: 'facilities',
      description: 'Location or stage facility.',
      defaults: { kind: 'facility', scope: 'stage' },
    },
    {
      id: 'condition',
      label: 'Condition',
      targetSection: 'conditions',
      description: 'Status effect with optional stat modifiers.',
      defaults: {},
    },
    {
      id: 'table_entry',
      label: 'Table Entry',
      targetSection: 'tableAdditions',
      description: 'Append a new entry to an existing rollable list table.',
      defaults: {},
    },
  ];
  if (manifest.restraints && Object.keys(manifest.restraints.restraints || {}).length > 0) {
    types.push({
      id: 'restraint',
      label: 'Restraint',
      targetSection: 'restraints',
      description: 'Bindable restraint with escape DC.',
      defaults: { layerId: 'restraints', tightness: 2, wear: 15, zones: ['hands'], blocksCapabilities: ['hands'] },
    });
  }
  return types;
}

export interface OverlayListEntry {
  section: HomebrewTargetSection;
  key: string;
  label: string;
  typeId: string;
  tableId?: string;
  entryId?: string;
  def: any;
}

export function listOverlayEntries(overlay?: RulesetOverlay | null): OverlayListEntry[] {
  if (!overlay) return [];
  const out: OverlayListEntry[] = [];
  for (const sec of ['items', 'facilities', 'powers', 'conditions', 'restraints'] as const) {
    const map = overlay[sec];
    if (!map || typeof map !== 'object') continue;
    for (const [k, def] of Object.entries(map)) {
      if (!def || typeof def !== 'object') continue;
      const meta = overlay.meta?.[`${sec}:${k}`];
      out.push({
        section: sec,
        key: k,
        label: String((def as any).name || (def as any).label || k),
        typeId: meta?.typeId || sec,
        def,
      });
    }
  }
  if (overlay.tableAdditions && typeof overlay.tableAdditions === 'object') {
    for (const [tableId, list] of Object.entries(overlay.tableAdditions)) {
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        if (!entry || !entry.id) continue;
        const meta = overlay.meta?.[`tableAdditions:${tableId}:${entry.id}`];
        out.push({
          section: 'tableAdditions',
          key: tableId,
          tableId,
          entryId: entry.id,
          label: `[${tableId}] ${entry.label}`,
          typeId: meta?.typeId || 'table_entry',
          def: entry,
        });
      }
    }
  }
  return out;
}

export function upsertOverlayEntry(
  overlay: RulesetOverlay | null | undefined,
  rulesetId: string,
  section: HomebrewTargetSection,
  key: string,
  def: any,
  typeId: string
): RulesetOverlay {
  const next: RulesetOverlay = overlay
    ? JSON.parse(JSON.stringify(overlay))
    : createEmptyOverlay(rulesetId);
  const now = new Date().toISOString();
  next.targetRulesetId = rulesetId;
  next.updatedAt = now;
  if (!next.meta) next.meta = {};

  if (section === 'tableAdditions') {
    if (!next.tableAdditions) next.tableAdditions = {};
    const list = Array.isArray(next.tableAdditions[key]) ? next.tableAdditions[key] : [];
    const entryId = String(def.id || slugifyHomebrewKey(def.label || 'entry', 'hb_'));
    const normalized = { ...def, id: entryId };
    const idx = list.findIndex((e) => e.id === entryId);
    if (idx >= 0) list[idx] = normalized;
    else list.push(normalized);
    next.tableAdditions[key] = list;
    const mk = `tableAdditions:${key}:${entryId}`;
    next.meta[mk] = {
      section,
      typeId,
      createdAt: next.meta[mk]?.createdAt || now,
      updatedAt: now,
    };
  } else {
    if (!(next as any)[section]) (next as any)[section] = {};
    (next as any)[section][key] = def;
    const mk = `${section}:${key}`;
    next.meta[mk] = {
      section,
      typeId,
      createdAt: next.meta[mk]?.createdAt || now,
      updatedAt: now,
    };
  }
  return next;
}

export function removeOverlayEntry(
  overlay: RulesetOverlay | null | undefined,
  section: HomebrewTargetSection,
  key: string,
  tableEntryId?: string
): RulesetOverlay | null {
  if (!overlay) return null;
  const next: RulesetOverlay = JSON.parse(JSON.stringify(overlay));
  next.updatedAt = new Date().toISOString();
  if (section === 'tableAdditions') {
    const list = next.tableAdditions?.[key];
    if (Array.isArray(list)) {
      const filtered = tableEntryId ? list.filter((e) => e.id !== tableEntryId) : [];
      if (filtered.length > 0) next.tableAdditions![key] = filtered;
      else delete next.tableAdditions![key];
    }
    if (next.meta && tableEntryId) delete next.meta[`tableAdditions:${key}:${tableEntryId}`];
  } else {
    if ((next as any)[section]) {
      delete (next as any)[section][key];
    }
    if (next.meta) delete next.meta[`${section}:${key}`];
  }
  return next;
}

export function getHomebrewSlotCycle(manifest?: RulesetManifest): AppearanceSlot[] {
  const custom = manifest?.contentCreator?.appearanceSlots;
  return Array.isArray(custom) && custom.length > 0 ? [...custom] : [...COMMON_HB_SLOTS];
}

export function getHomebrewRatingCycle(): ImageRating[] {
  return [...IMAGE_RATINGS];
}

export function createHomebrewDraft(
  manifest: RulesetManifest,
  typeDef?: ContentCreatorTypeDef,
  existing?: { section: HomebrewTargetSection; key: string; entryId?: string; def: any }
): Record<string, any> {
  const td = typeDef || getContentCreatorTypes(manifest)[0];
  const defs = td?.defaults || {};
  const ex = existing?.def || {};
  const firstRes = manifest.resources?.[0]?.key || '';
  const cCfg = manifest.equipment?.costumeConfig;
  const defaultCostRes = defs.equipCostResource || cCfg?.defaultCostResource || firstRes;
  const firstCheck = Object.keys(manifest.resolution?.checks || {})[0] || '';
  const firstTable = Object.keys(manifest.tables || {}).find((tid) => manifest.tables![tid]?.kind === 'list_1d') || '';
  const isCostume = defs.kind === 'costume' || ex.kind === 'costume';

  const statMods: Record<string, number> = {};
  if (ex.statMods && typeof ex.statMods === 'object') {
    for (const [k, v] of Object.entries(ex.statMods)) {
      if (typeof v === 'number' && v !== 0) statMods[k] = v;
    }
  }

  return {
    mode: existing ? 'wizard' : 'pick_type',
    step: existing ? 1 : 0,
    typeId: td?.id || 'item',
    section: (existing?.section || td?.targetSection || 'items') as HomebrewTargetSection,
    isEdit: Boolean(existing),
    key: existing?.key || '',
    entryId: existing?.entryId || ex.id || '',
    name: String(ex.name || ex.label || ''),
    summary: String(ex.summary || ex.proseCue || ''),
    kind: String(ex.kind || defs.kind || (td?.targetSection === 'facilities' ? 'facility' : 'equipment')),
    costumeCategory: String(ex.costumeCategory || defs.costumeCategory || 'primary'),
    costResource: String(ex.equipCostResource || defaultCostRes),
    costExpr: String(ex.equipCostExpr ?? defs.equipCostExpr ?? (isCostume ? '10' : '')),
    slot: String(ex.appearance?.slot || defs.appearanceSlot || (isCostume ? 'full_outfit' : 'held_main')),
    prose: String(ex.appearance?.prose || ''),
    imageTags: String(ex.appearance?.imageTags || ''),
    imageRating: String(ex.appearance?.imageRating || 'general'),
    statMods,
    checkId: String(ex.combat?.checkIds?.[0] || firstCheck),
    dieMod: Number(ex.combat?.dieMod ?? ex.dieMod ?? 0),
    resultMod: Number(ex.combat?.resultMod ?? ex.resultMod ?? 0),
    hasActiveAction: Array.isArray(ex.activeActions) && ex.activeActions.length > 0,
    actionLabel: String(ex.activeActions?.[0]?.label || 'Use'),
    actionCostExpr: String(ex.activeActions?.[0]?.costExpr || '0'),
    actionTarget: ex.activeActions?.[0]?.targetRequired ? 'target' : 'self',
    actionEffectKind: 'prime_cue',
    actionEffectResource: defaultCostRes,
    actionEffectExpr: '1d6',
    actionConditionKey: Object.keys(manifest.conditions || {})[0] || '',
    targetTableId: existing?.section === 'tableAdditions' ? existing.key : firstTable,
    tableLabel: existing?.section === 'tableAdditions' ? String(ex.label || '') : '',
    tablePage: 0,
    managePage: 0,
    aiPromptText: '',
    rawJsonText: existing ? JSON.stringify(ex, null, 2) : '',
    builtKey: '',
    builtDef: null,
    validationErrors: [] as string[],
  };
}

export function buildDefFromHomebrewDraft(
  manifest: RulesetManifest,
  draft: Record<string, any>
): { key: string; section: HomebrewTargetSection; def: any } {
  const types = getContentCreatorTypes(manifest);
  const typeDef = types.find((t) => t.id === draft.typeId) || types[0];
  const section: HomebrewTargetSection = draft.section || typeDef?.targetSection || 'items';
  const defs = typeDef?.defaults || {};

  if (section === 'tableAdditions') {
    const tableId = String(draft.targetTableId || '').trim();
    const label = String(draft.tableLabel || draft.name || '').trim();
    const entryId = draft.isEdit && draft.entryId
      ? String(draft.entryId)
      : slugifyHomebrewKey(label, 'hb_');
    const entry: Record<string, any> = {
      id: entryId,
      label,
    };
    if (draft.summary && String(draft.summary).trim()) entry.proseCue = String(draft.summary).trim();
    if (draft.prose || draft.imageTags) {
      const slot = isValidAppearanceSlot(draft.slot) ? draft.slot : 'other';
      entry.appearance = {
        slot,
        priority: 50,
        ...(draft.prose ? { prose: String(draft.prose).trim() } : {}),
        ...(draft.imageTags ? { imageTags: String(draft.imageTags).trim() } : {}),
        ...(draft.imageRating && draft.imageRating !== 'general' ? { imageRating: draft.imageRating } : {}),
      };
    }
    return { key: tableId, section, def: entry };
  }

  const name = String(draft.name || '').trim() || 'Custom Entry';
  const key = draft.isEdit && draft.key
    ? String(draft.key).trim()
    : slugifyHomebrewKey(name, 'hb_');
  const summary = String(draft.summary || '').trim() || name;

  const statModsClean: Record<string, number> = {};
  for (const [ak, av] of Object.entries(draft.statMods || {})) {
    const n = Number(av);
    if (Number.isFinite(n) && n !== 0) statModsClean[ak] = Math.trunc(n);
  }

  const buildAppearance = () => {
    const prose = String(draft.prose || '').trim();
    const imageTags = String(draft.imageTags || '').trim();
    const rating = String(draft.imageRating || 'general').trim();
    if (!prose && !imageTags && rating === 'general') return undefined;
    const slot: AppearanceSlot = isValidAppearanceSlot(draft.slot) ? draft.slot : 'other';
    return {
      slot,
      priority: defs.kind === 'costume' ? (draft.costumeCategory === 'accessory' ? 79 : 82) : 65,
      ...(prose ? { prose } : {}),
      ...(imageTags ? { imageTags } : {}),
      ...(rating && rating !== 'general' && IMAGE_RATINGS.includes(rating as ImageRating) ? { imageRating: rating } : {}),
    };
  };

  if (section === 'conditions') {
    const def: Record<string, any> = {
      key,
      label: name,
      ...(Object.keys(statModsClean).length > 0 ? { statMods: statModsClean } : {}),
      ...(buildAppearance() ? { appearance: buildAppearance() } : {}),
      narrative: { exposeTo: 'an', proseCue: summary, priority: 60 },
    };
    return { key, section, def };
  }

  if (section === 'restraints') {
    const def: Record<string, any> = {
      zones: Array.isArray(defs.zones) ? [...defs.zones] : ['hands'],
      layerId: String(defs.layerId || 'restraints'),
      tightness: Number(defs.tightness ?? 2),
      wear: Number(defs.wear ?? manifest.equipment?.defaultWearModel?.max ?? 15),
      blocksCapabilities: Array.isArray(defs.blocksCapabilities) ? [...defs.blocksCapabilities] : ['hands'],
      escapeMethods: [{
        method: 'struggle',
        checkId: draft.checkId || manifest.restraints?.defaultStruggleCheckId || manifest.resolution?.defaultCheckId || '',
        dcExpr: String(manifest.restraints?.defaultEscapeDc ?? manifest.resolution?.defaultDc ?? 10),
      }],
      ...(buildAppearance() ? { appearance: buildAppearance() } : {}),
      narrative: { exposeTo: 'an', proseCue: summary, priority: 75 },
    };
    return { key, section, def };
  }

  const def: Record<string, any> = {
    ...JSON.parse(JSON.stringify(defs)),
    key,
    name,
    summary,
  };
  delete def.appearanceSlot;

  if (section === 'items') {
    const kind = String(draft.kind || defs.kind || 'equipment');
    const cCfg = manifest.equipment?.costumeConfig;
    const primarySlot = cCfg?.primarySlot || 'primary_costume';
    const accessorySlot = cCfg?.accessorySlot || 'accessory_costume';
    const costumeLayer = cCfg?.layerId || 'costume';
    const defaultRes = cCfg?.defaultCostResource || manifest.resources?.[0]?.key || '';
    def.kind = kind;
    if (kind === 'costume') {
      const isAcc = draft.costumeCategory === 'accessory';
      def.costumeCategory = isAcc ? 'accessory' : 'primary';
      def.slot = isAcc ? accessorySlot : primarySlot;
      def.layerId = def.layerId || costumeLayer;
      def.tags = Array.isArray(def.tags) ? (def.tags.includes('costume') ? def.tags : ['costume', ...def.tags]) : ['costume'];
      def.equipCostResource = draft.costResource || defs.equipCostResource || defaultRes;
      def.equipCostExpr = String(draft.costExpr || '10');
      def.equipRequiresSummary = def.equipRequiresSummary || 'Custom costume';
    } else if (draft.costExpr && String(draft.costExpr).trim()) {
      def.equipCostResource = draft.costResource || defs.equipCostResource || defaultRes;
      def.equipCostExpr = String(draft.costExpr).trim();
    }
  } else if (section === 'facilities') {
    def.kind = 'facility';
    def.scope = 'stage';
  }

  if (Object.keys(statModsClean).length > 0) {
    def.statMods = statModsClean;
  }

  const dMod = Number(draft.dieMod || 0);
  const rMod = Number(draft.resultMod || 0);
  if (dMod !== 0 || rMod !== 0) {
    if (draft.checkId) {
      def.combat = {
        checkIds: [String(draft.checkId)],
        ...(dMod !== 0 ? { dieMod: Math.trunc(dMod) } : {}),
        ...(rMod !== 0 ? { resultMod: Math.trunc(rMod) } : {}),
      };
    } else {
      if (dMod !== 0) def.dieMod = Math.trunc(dMod);
      if (rMod !== 0) def.resultMod = Math.trunc(rMod);
    }
  }

  if (draft.hasActiveAction) {
    const tgt = draft.actionTarget === 'target' ? 'target' : 'self';
    const actList: any[] = [];
    if (draft.actionEffectKind === 'delta_resource' && draft.actionEffectResource) {
      actList.push({
        op: 'delta_resource',
        target: tgt,
        resource: String(draft.actionEffectResource),
        expr: String(draft.actionEffectExpr || '1d6'),
        sourceTag: key,
      });
    } else if (draft.actionEffectKind === 'apply_condition' && draft.actionConditionKey) {
      actList.push({
        op: 'apply_condition',
        target: tgt,
        key: String(draft.actionConditionKey),
      });
    } else if (draft.actionEffectKind === 'arm_check_mod') {
      actList.push({
        op: 'arm_check_mod',
        target: tgt,
        dieModExpr: String(draft.actionEffectExpr || '1'),
      });
    }
    actList.push({
      op: 'prime_cue',
      textExpr: JSON.stringify(`${name}: ${summary}`),
    });

    const costExpr = String(draft.actionCostExpr || '0').trim();
    def.activeActions = [{
      id: 'use',
      label: String(draft.actionLabel || 'Use').trim() || 'Use',
      ...(costExpr && costExpr !== '0'
        ? { costResource: draft.costResource || manifest.resources?.[0]?.key || 'favor', costExpr }
        : {}),
      ...(tgt === 'target' ? { targetRequired: true } : {}),
      actions: actList,
    }];
  }

  const app = buildAppearance();
  if (app) def.appearance = app;

  def.narrative = {
    exposeTo: section === 'facilities' ? 'memory' : 'an',
    proseCue: `${name}: ${summary}`,
    priority: section === 'items' && def.kind === 'costume' ? 74 : 50,
  };

  return { key, section, def };
}

function buildSectionSchemaHint(section: HomebrewTargetSection): string[] {
  if (section === 'tableAdditions') {
    return [
      `Entry schema: { "tableId": "<existing_list_1d_table_id>", "entry": { "id": "hb_<slug>", "label": "...", "proseCue"?: "...", "appearance"?: { "slot": "<slot>", "priority": 50, "prose"?: "...", "imageTags"?: "...", "imageRating"?: "general|sensitive|questionable|explicit" } } }`,
    ];
  }
  if (section === 'conditions') {
    return [
      `Condition fields: key, label, statMods?: { <attrKey>: int }, dieMod?: int, resultMod?: int, blocksCapabilities?: string[], sidelined?: bool, appearance?: { slot, priority, prose?, imageTags?, imageRating? }, narrative?: { exposeTo: "an"|"memory"|"both", proseCue, priority }`,
    ];
  }
  if (section === 'restraints') {
    return [
      `Restraint fields: zones: string[], layerId, tightness: int, wear: int, blocksCapabilities: string[], escapeMethods: [{ method, checkId, dcExpr }], appearance?: { slot, priority, prose?, imageTags?, imageRating?, occludesSlots?: string[] }, narrative?: { exposeTo: "an"|"memory"|"both", proseCue, priority }`,
    ];
  }
  return [
    `Core fields: key, name, summary, kind ("equipment"|"costume"|"consumable"|"cursed"|"facility"), slot?, layerId?, tags?: string[], scope?: ("actor"|"stage").`,
    `Costume fields (when kind="costume"): costumeCategory ("primary"|"accessory"), slot ("primary_costume"|"accessory_costume"), layerId ("costume"), tags (["costume", ...]), equipCostResource, equipCostExpr, equipRequiresSummary, equipRequiresExpr?, allowedRoles?, allowedClasses?, revertsToUniform?, locked?.`,
    `Passive/power fields: statMods?: { <exactAttrKey>: int }, dieMod?: int, dieModWhen?: expr, resultMod?: int, combat?: { checkIds: [<checkId>], dieMod?: int, resultMod?: int, rollMode?: "normal"|"advantage"|"disadvantage" }, stressTakenMult?: number, disabledWhen?: expr (powers), powerCategory?: string (powers).`,
    `Active actions: activeActions?: [{ id, label, costResource?, costExpr?, charges?, chargeReset?: "session"|"rest"|"never", consumable?, targetRequired?, turnOnly?, actions: [...] }].`,
    `Action op shapes: delta_resource { op, target: "self"|"target", resource, expr } | apply_condition/remove_condition { op, target, key } | arm_check_mod { op, target, checkId?, dieModExpr?, resultModExpr? } | prime_cue { op, textExpr (MUST be a quoted string literal, e.g. "\\"Dazzling flourish\\"") } | set_flag { op, target, flag, valueExpr }.`,
    `Appearance: appearance?: { slot, priority (82 primary costume, 79 accessory, 65 gear), prose (brief third-person phrase), imageTags (comma-separated NovelAI V5 Danbooru tags), imageRating?, showBeneath?, coversSlots?: string[], occludesSlots?: string[], parts?: [{ slot, priority, prose?, imageTags?, showBeneath? }] }.`,
    `Narrative: narrative?: { exposeTo: "an"|"memory"|"both", proseCue, priority }.`,
  ];
}

export function buildAiHomebrewDraftPrompt(
  manifest: RulesetManifest,
  typeDef: ContentCreatorTypeDef,
  userDescription: string
): { systemPrompt: string; userPrompt: string } {
  const attrs = (manifest.attributes || []).map((a) => a.key).join(', ');
  const resKeys = (manifest.resources || []).map((r) => r.key).join(', ');
  const checks = Object.keys(manifest.resolution?.checks || {}).join(', ');
  const conds = Object.keys(manifest.conditions || {}).slice(0, 16).join(', ');
  const roles = Object.keys(manifest.roles || {}).join(', ');
  const classes = Object.keys(manifest.classes || {}).slice(0, 18).join(', ');
  const listTables = Object.keys(manifest.tables || {})
    .filter((tid) => manifest.tables![tid]?.kind === 'list_1d')
    .slice(0, 20)
    .join(', ');
  const allSlots = APPEARANCE_SLOT_DEFS.map((d) => d.id).join(', ');
  const isTable = typeDef.targetSection === 'tableAdditions';

  const systemPrompt = [
    `You are a JSON ruleset designer for the TTRPG "${manifest.name}" (${manifest.id}).`,
    `Create ONE brand-new custom "${typeDef.label}" for targetSection "${typeDef.targetSection}".`,
    `Output ONLY valid JSON with NO markdown or commentary.`,
    isTable
      ? `Output shape: { "tableId": "<existing_list_1d_table_id>", "entry": { "id": "hb_<slug>", "label": "...", "proseCue": "..." } }`
      : `Output shape: { "key": "hb_<slug>", "def": { "key": "hb_<slug>", "name": "...", "summary": "...", ... } }`,
    ...buildSectionSchemaHint(typeDef.targetSection),
    `Valid attributes (case-sensitive for statMods): ${attrs || 'none'}`,
    `Valid resources: ${resKeys || 'none'}`,
    `Valid checks: ${checks || 'none'}`,
    `Valid conditions: ${conds || 'none'}`,
    `Valid roles: ${roles || 'none'}`,
    `Valid classes: ${classes || 'none'}`,
    ...(isTable ? [`Valid list_1d tables: ${listTables || 'none'}`] : []),
    `Valid appearance slots (all ${APPEARANCE_SLOT_DEFS.length}): ${allSlots}`,
    `Valid imageRating: general | sensitive | questionable | explicit`,
    `Allowed activeActions[].actions[].op: delta_resource, apply_condition, remove_condition, arm_check_mod, prime_cue, set_flag`,
    `Apply these type defaults where appropriate: ${JSON.stringify(typeDef.defaults || {})}`,
    ...(typeDef.aiPromptHint ? [`Ruleset guidance: ${typeDef.aiPromptHint}`] : []),
    ...(typeDef.aiExample ? [`Example valid JSON: ${JSON.stringify(typeDef.aiExample)}`] : []),
    `Never reuse an existing stock key. Always prefix key with "hb_".`,
  ].join('\n');

  const userPrompt = `Design this ${typeDef.label} for ${manifest.name}:\n${String(userDescription || '').trim()}`;
  return { systemPrompt, userPrompt };
}

function sanitizeAppearanceBlock(app: any, fallbackSlot: AppearanceSlot, fallbackPriority: number): void {
  if (!app || typeof app !== 'object') return;
  if (!app.slot || !isValidAppearanceSlot(app.slot)) {
    app.slot = fallbackSlot;
  }
  if (typeof app.priority !== 'number' || !Number.isFinite(app.priority)) {
    app.priority = fallbackPriority;
  }
  if (app.imageRating) {
    const r = String(app.imageRating).trim().toLowerCase().replace(/^rating:/, '');
    if (IMAGE_RATINGS.includes(r as ImageRating)) app.imageRating = r;
    else delete app.imageRating;
  }
  for (const listKey of ['coversSlots', 'occludesSlots'] as const) {
    if (Array.isArray(app[listKey])) {
      const cleaned = app[listKey].filter((s: any) => isValidAppearanceSlot(s));
      if (cleaned.length > 0) app[listKey] = cleaned;
      else delete app[listKey];
    }
  }
  if (Array.isArray(app.parts)) {
    const cleanedParts = app.parts
      .filter((p: any) => p && typeof p === 'object')
      .map((p: any) => {
        const part: Record<string, any> = {};
        part.slot = isValidAppearanceSlot(p.slot) ? p.slot : 'other';
        part.priority = typeof p.priority === 'number' && Number.isFinite(p.priority) ? p.priority : app.priority;
        if (typeof p.prose === 'string' && p.prose.trim()) part.prose = p.prose.trim();
        if (typeof p.imageTags === 'string' && p.imageTags.trim()) part.imageTags = p.imageTags.trim();
        if (typeof p.showBeneath === 'boolean') part.showBeneath = p.showBeneath;
        return part;
      });
    if (cleanedParts.length > 0) app.parts = cleanedParts;
    else delete app.parts;
  }
}

function extractOuterJson(rawText: string): string {
  const s = String(rawText || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) return s.slice(start, end + 1);
  return s;
}

export function parseAiHomebrewDraftJson(
  rawText: string,
  baseManifest: RulesetManifest,
  currentOverlay: RulesetOverlay | null,
  typeDef: ContentCreatorTypeDef
): { ok: boolean; key?: string; section?: HomebrewTargetSection; def?: any; error?: string } {
  const jsonText = extractOuterJson(rawText);
  let parsed: any;
  try {
    parsed = JSON.parse(jsonText);
  } catch (e: any) {
    return { ok: false, error: `AI returned invalid JSON: ${e?.message || e}` };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'AI response must be a JSON object.' };
  }

  const section = typeDef.targetSection;
  if (section === 'tableAdditions') {
    const tableId = String(parsed.tableId || parsed.key || '').trim();
    const entry = parsed.entry || parsed.def || parsed;
    if (!tableId || !entry || typeof entry !== 'object') {
      return { ok: false, error: 'AI table entry must include tableId and entry object.' };
    }
    const cleanEntry: Record<string, any> = {
      ...entry,
      id: slugifyHomebrewKey(entry.id || entry.label || 'entry', 'hb_'),
    };
    if (cleanEntry.appearance && typeof cleanEntry.appearance === 'object') {
      sanitizeAppearanceBlock(cleanEntry.appearance, 'other', 50);
    }
    const rep = validateOverlayEntryAgainstBase(baseManifest, currentOverlay, section, tableId, cleanEntry);
    if (!rep.ok) return { ok: false, error: rep.errors.join(' ') };
    return { ok: true, key: tableId, section, def: cleanEntry };
  }

  const rawDef = parsed.def && typeof parsed.def === 'object' ? parsed.def : parsed;
  const rawName = String(rawDef.name || rawDef.label || 'Custom Entry').trim();
  const stockMap: Record<string, any> | undefined =
    section === 'restraints'
      ? baseManifest.restraints?.restraints
      : (baseManifest as any)[section];
  let key = slugifyHomebrewKey(parsed.key || rawDef.key || rawName, 'hb_');
  if (stockMap && Object.prototype.hasOwnProperty.call(stockMap, key)) {
    key = slugifyHomebrewKey(`custom_${rawName}`, 'hb_');
  }

  const mergedDef: Record<string, any> = {
    ...JSON.parse(JSON.stringify(typeDef.defaults || {})),
    ...rawDef,
  };
  delete mergedDef.appearanceSlot;
  if (section === 'conditions') {
    mergedDef.key = key;
    mergedDef.label = String(mergedDef.label || mergedDef.name || rawName);
  } else if (section === 'restraints') {
    delete mergedDef.key;
  } else {
    mergedDef.key = key;
    mergedDef.name = String(mergedDef.name || rawName);
    if (!mergedDef.summary) mergedDef.summary = mergedDef.name;
  }

  // Costume invariants
  const isCostume = section === 'items' && mergedDef.kind === 'costume';
  if (isCostume) {
    const cCfg = baseManifest.equipment?.costumeConfig;
    const primarySlot = cCfg?.primarySlot || 'primary_costume';
    const accessorySlot = cCfg?.accessorySlot || 'accessory_costume';
    const costumeLayer = cCfg?.layerId || 'costume';
    const isAcc = mergedDef.costumeCategory === 'accessory';
    mergedDef.costumeCategory = isAcc ? 'accessory' : 'primary';
    const expectedSlot = isAcc ? accessorySlot : primarySlot;
    if (!mergedDef.slot || (mergedDef.slot !== primarySlot && mergedDef.slot !== accessorySlot) || mergedDef.slot !== expectedSlot) {
      mergedDef.slot = expectedSlot;
    }
    if (!mergedDef.layerId) mergedDef.layerId = costumeLayer;
    mergedDef.tags = Array.isArray(mergedDef.tags)
      ? (mergedDef.tags.includes('costume') ? mergedDef.tags : ['costume', ...mergedDef.tags])
      : ['costume'];
    mergedDef.equipCostResource = mergedDef.equipCostResource || typeDef.defaults?.equipCostResource || cCfg?.defaultCostResource || baseManifest.resources?.[0]?.key || '';
    mergedDef.equipCostExpr = String(mergedDef.equipCostExpr ?? typeDef.defaults?.equipCostExpr ?? '10');
    mergedDef.equipRequiresSummary = mergedDef.equipRequiresSummary || typeDef.defaults?.equipRequiresSummary || 'Custom costume';
  }

  // Case-repair statMods keys against baseManifest.attributes
  if (mergedDef.statMods && typeof mergedDef.statMods === 'object') {
    const attrByLower: Record<string, string> = {};
    for (const a of baseManifest.attributes || []) {
      attrByLower[a.key.toLowerCase()] = a.key;
    }
    const fixedStatMods: Record<string, number> = {};
    for (const [k, v] of Object.entries(mergedDef.statMods)) {
      const n = Number(v);
      if (!Number.isFinite(n) || Math.trunc(n) === 0) continue;
      const canonical = attrByLower[k.toLowerCase()] || k;
      fixedStatMods[canonical] = Math.trunc(n);
    }
    if (Object.keys(fixedStatMods).length > 0) mergedDef.statMods = fixedStatMods;
    else delete mergedDef.statMods;
  }

  // Sanitize appearance thoroughly
  if (mergedDef.appearance && typeof mergedDef.appearance === 'object') {
    const fallbackSlot: AppearanceSlot = isValidAppearanceSlot(typeDef.defaults?.appearanceSlot)
      ? typeDef.defaults!.appearanceSlot
      : 'other';
    const fallbackPriority = isCostume ? (mergedDef.costumeCategory === 'accessory' ? 79 : 82) : 65;
    sanitizeAppearanceBlock(mergedDef.appearance, fallbackSlot, fallbackPriority);
  }

  // Default / sanitize narrative
  const defaultExpose = section === 'facilities' ? 'memory' : 'an';
  const defaultCue = `${mergedDef.name || mergedDef.label || rawName}: ${mergedDef.summary || mergedDef.label || rawName}`;
  const defaultNarPriority = isCostume ? (mergedDef.costumeCategory === 'accessory' ? 68 : 74) : 50;
  if (!mergedDef.narrative || typeof mergedDef.narrative !== 'object') {
    mergedDef.narrative = { exposeTo: defaultExpose, proseCue: defaultCue, priority: defaultNarPriority };
  } else {
    const validExpose = ['an', 'memory', 'both'];
    if (!validExpose.includes(mergedDef.narrative.exposeTo)) {
      mergedDef.narrative.exposeTo = defaultExpose;
    }
    if (typeof mergedDef.narrative.proseCue !== 'string' || !mergedDef.narrative.proseCue.trim()) {
      mergedDef.narrative.proseCue = defaultCue;
    }
    if (typeof mergedDef.narrative.priority !== 'number' || !Number.isFinite(mergedDef.narrative.priority)) {
      mergedDef.narrative.priority = defaultNarPriority;
    }
  }

  // Auto-quote bare prime_cue.textExpr strings so AST compiles cleanly
  if (Array.isArray(mergedDef.activeActions)) {
    for (const act of mergedDef.activeActions) {
      if (!act || !Array.isArray(act.actions)) continue;
      for (const step of act.actions) {
        if (!step || step.op !== 'prime_cue' || typeof step.textExpr !== 'string') continue;
        const t = step.textExpr.trim();
        if (
          t &&
          !t.startsWith('"') &&
          !t.startsWith("'") &&
          !/\b(actor|target|stage|state|world)\./.test(t)
        ) {
          step.textExpr = JSON.stringify(t);
        }
      }
    }
  }

  const rep = validateOverlayEntryAgainstBase(baseManifest, currentOverlay, section, key, mergedDef);
  if (!rep.ok) return { ok: false, error: rep.errors.join(' ') };
  return { ok: true, key, section, def: mergedDef };
}
