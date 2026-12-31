import type {
  AppearanceDef,
  AppearancePartDef,
  AppearanceSlot,
  CompiledRuleset,
  ImageRating,
  StoreState,
} from '../core/types.ts';
import { APPEARANCE_SLOT_DEFS, APPEARANCE_SLOT_MAP, isValidAppearanceSlot } from '../core/appearanceSlots.ts';
import { getItemGarmentState } from '../engine/bodyGear.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getItemDef } from '../manifest/itemEffects.ts';
import { findClassDef, getRoleDef } from '../manifest/rolesClasses.ts';

const IMAGE_RATING_RANK: Record<ImageRating, number> = {
  general: 0,
  sensitive: 1,
  questionable: 2,
  explicit: 3,
};

const OCCLUSION_ORDER = APPEARANCE_SLOT_DEFS
  .filter((d) => d.exclusive)
  .slice()
  .sort((a, b) => b.occlusionDepth - a.occlusionDepth || a.order - b.order);

function normalizeImageRating(raw?: string): ImageRating | undefined {
  if (!raw) return undefined;
  const clean = String(raw).trim().toLowerCase().replace(/^rating:/, '');
  if (clean === 'general' || clean === 'sensitive' || clean === 'questionable' || clean === 'explicit') {
    return clean;
  }
  return undefined;
}

export interface AppearanceEntry {
  source: string;
  sourceRank: number;
  seq: number;
  slot: AppearanceSlot;
  priority: number;
  prose?: string;
  imageTags?: string;
  throughProse?: string;
  throughImageTags?: string;
  colorValue?: string;
  imageRating?: ImageRating;
  showBeneath?: boolean;
  clear?: boolean;
  coversSlots?: AppearanceSlot[];
  occludesSlots?: AppearanceSlot[];
}

export interface CharacterAppearanceResult {
  prose: string;
  imageTags: string;
  imageRating?: ImageRating;
  entries: AppearanceEntry[];
}

const DEFERRED_TEMPLATE_KEYS = new Set([
  'outfit_color',
  'outfit_color_prefix',
  'outfit_color_1',
  'outfit_color_2',
  'outfit_color_1_prefix',
  'outfit_color_2_prefix',
]);

const PRIMARY_OUTFIT_COLOR_TOKEN_RE = /\{\{\s*(?:outfit_color|outfit_color_prefix|outfit_color_1|outfit_color_1_prefix)\s*\}\}/;

function formatOutfitColorForTags(c1: string, c2: string): string {
  const t1 = c1.trim();
  const t2 = c2.trim();
  const l1 = t1.toLowerCase();
  const l2 = t2.toLowerCase();
  if (l1 === 'transparent') {
    return t2 && l2 !== 'transparent' ? `see-through ${t2}` : 'see-through';
  }
  if (t1 && t2 && l1 !== l2) {
    return l2 === 'transparent' ? `${t1} and see-through` : `${t1} and ${t2}`;
  }
  return l2 === 'transparent' ? 'see-through' : t1 || t2 || '';
}

function entryUsesPrimaryOutfitColor(entry: AppearanceEntry): boolean {
  return Boolean(
    (entry.imageTags && PRIMARY_OUTFIT_COLOR_TOKEN_RE.test(entry.imageTags)) ||
    (entry.prose && PRIMARY_OUTFIT_COLOR_TOKEN_RE.test(entry.prose))
  );
}

function renderAppearanceTemplate(
  str: string | undefined,
  vars: Record<string, string>,
  preserveDeferred = true
): string | undefined {
  if (!str) return undefined;
  const replaced = str.replace(/\{\{([^}]+)\}\}/g, (_, rawKey) => {
    const k = String(rawKey).trim();
    if (preserveDeferred && DEFERRED_TEMPLATE_KEYS.has(k)) {
      return `{{${k}}}`;
    }
    return k in vars ? vars[k] : '';
  });
  return (preserveDeferred ? replaced : replaced.replace(/\s{2,}/g, ' ')).trim() || undefined;
}

function normalizeStrList(val: any): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v || '').trim()).filter(Boolean);
  if (typeof val === 'string' && val.trim()) return [val.trim()];
  return [];
}

function checkWhen(
  whenExpr: string | undefined,
  evalCtx: Record<string, any>,
  helpers: Record<string, (...args: any[]) => any>
): boolean {
  if (!whenExpr) return true;
  return Boolean(evalExpr(whenExpr, evalCtx, { helpers }).value);
}

function collectCoversSlots(def: AppearanceDef | AppearancePartDef): AppearanceSlot[] | undefined {
  if (!Array.isArray(def.coversSlots)) return undefined;
  const out: AppearanceSlot[] = [];
  for (const s of def.coversSlots) {
    if (isValidAppearanceSlot(s) && !out.includes(s)) out.push(s);
  }
  return out.length > 0 ? out : undefined;
}

function collectOccludesSlots(def: AppearanceDef | AppearancePartDef): AppearanceSlot[] | undefined {
  const out: AppearanceSlot[] = [];
  if (Array.isArray(def.occludesSlots)) {
    for (const s of def.occludesSlots) {
      if (isValidAppearanceSlot(s)) out.push(s);
    }
  }
  return out.length > 0 ? out : undefined;
}

function collectTableOptionEntries(
  entries: Array<{ label: string; appearance?: AppearanceDef; subOptions?: any[] }>
): Array<{ label: string; appearance?: AppearanceDef }> {
  const out: Array<{ label: string; appearance?: AppearanceDef }> = [];
  const visit = (item: { label: string; appearance?: AppearanceDef; subOptions?: any[] }, inherited?: AppearanceDef) => {
    const app = item.appearance ?? inherited;
    out.push({ label: item.label, appearance: app });
    if (Array.isArray(item.subOptions)) {
      for (const sub of item.subOptions) visit(sub, app);
    }
  };
  for (const e of entries) visit(e);
  return out;
}

function matrixContainsValue(
  cells: any[][] | undefined,
  valueLow: string,
  cellSubOptions?: Record<string, any[]>
): boolean {
  if (!Array.isArray(cells)) return false;
  for (const row of cells) {
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      const raw = String(cell ?? '').trim();
      if (raw.toLowerCase() === valueLow) return true;
      const subs = cellSubOptions?.[raw];
      if (Array.isArray(subs)) {
        const flat = collectTableOptionEntries(subs);
        if (flat.some((s) => String(s.label || '').trim().toLowerCase() === valueLow)) return true;
      }
    }
  }
  return false;
}

function markOccludedTransitive(startSlot: AppearanceSlot, occluded: Set<AppearanceSlot>): void {
  const stack: AppearanceSlot[] = [startSlot];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (occluded.has(cur)) continue;
    occluded.add(cur);
    const def = APPEARANCE_SLOT_MAP[cur];
    if (def?.occludes) {
      for (const child of def.occludes) {
        if (!occluded.has(child)) stack.push(child);
      }
    }
  }
}

function entryBeats(a: AppearanceEntry, b: AppearanceEntry): boolean {
  if (a.priority !== b.priority) return a.priority > b.priority;
  if (a.sourceRank !== b.sourceRank) return a.sourceRank > b.sourceRank;
  return a.seq > b.seq;
}

export function buildCharacterAppearance(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { actorId?: string } = {}
): CharacterAppearanceResult {
  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  if (!actor) return { prose: '', imageTags: '', entries: [] };

  const evalCtx: Record<string, any> = {
    actor,
    self: actor,
    attr: actor.attr,
    res: actor.res,
    resMax: actor.resMax,
    flags: actor.flags || {},
    world: store.world,
    stage: store.stage,
  };

  const evalHelpers: Record<string, (...args: any[]) => any> = {
    hasEquippedSlot: (slotKey: string) =>
      (actor.inventory || []).some((i) => Boolean(i?.equipped && i.slot === slotKey)),
    hasIntactSlot: (slotKey: string) =>
      (actor.inventory || []).some(
        (i) =>
          i?.equipped &&
          i.slot === slotKey &&
          i.damaged !== true &&
          !(typeof i.wear === 'number' && i.wear <= 0) &&
          getItemGarmentState(i) === 'intact'
      ),
    isSlotDamaged: (slotKey: string) =>
      (actor.inventory || []).some(
        (i) =>
          i?.equipped &&
          i.slot === slotKey &&
          (i.damaged === true || (typeof i.wear === 'number' && i.wear <= 0))
      ),
    slotGarmentState: (slotKey: string) => {
      const found = (actor.inventory || []).find((i) => i?.slot === slotKey);
      return getItemGarmentState(found);
    },
    isSlotDisheveled: (slotKey: string) =>
      (actor.inventory || []).some((i) => i?.equipped && i.slot === slotKey && getItemGarmentState(i) === 'disheveled'),
    isSlotShifted: (slotKey: string) =>
      (actor.inventory || []).some((i) => i?.equipped && i.slot === slotKey && getItemGarmentState(i) === 'shifted'),
  };

  const rawEntries: AppearanceEntry[] = [];
  let nextSeq = 1;

  const customSlots = compiled.manifest.appearanceConfig?.slots;
  const mergedSlotDefs = Array.isArray(customSlots) && customSlots.length > 0
    ? (() => {
        const byId = new Map<string, any>();
        for (const d of APPEARANCE_SLOT_DEFS) byId.set(d.id, d);
        for (const c of customSlots) byId.set(c.id, c);
        return [...byId.values()].sort((a, b) => a.order - b.order);
      })()
    : [...APPEARANCE_SLOT_DEFS];
  const mergedSlotMap = new Map<string, any>(mergedSlotDefs.map((d) => [d.id, d]));
  const mergedOcclusionOrder = [...mergedSlotDefs].sort((a, b) =>
    b.occlusionDepth !== a.occlusionDepth ? b.occlusionDepth - a.occlusionDepth : b.order - a.order
  );
  const isKnownSlot = (slot: unknown): slot is AppearanceSlot =>
    typeof slot === 'string' && mergedSlotMap.has(slot);
  const resolveSlot = (def: any, fallback: AppearanceSlot): AppearanceSlot =>
    isKnownSlot(def?.slot) ? def.slot : fallback;
  const stateFallbacks = compiled.manifest.appearanceConfig?.garmentStateFallbacks;

  const pushEntry = (
    source: string,
    sourceRank: number,
    def: AppearanceDef | AppearancePartDef,
    defaultSlot: AppearanceSlot,
    defaultPriority: number,
    vars: Record<string, string>
  ) => {
    const hasContent = Boolean(def.prose || def.imageTags || def.throughProse || def.throughImageTags || def.imageRating || def.clear || def.colorValue);
    if (!hasContent) return;
    const prose = renderAppearanceTemplate(def.prose, vars, true);
    const imageTags = renderAppearanceTemplate(def.imageTags, vars, true);
    const throughProse = renderAppearanceTemplate(def.throughProse, vars, true);
    const throughImageTags = renderAppearanceTemplate(def.throughImageTags, vars, true);
    const colorValue = renderAppearanceTemplate(def.colorValue, vars, true);
    const imageRating = normalizeImageRating(def.imageRating);
    if (!prose && !imageTags && !throughProse && !throughImageTags && !imageRating && !def.clear && !colorValue) return;
    const slot: AppearanceSlot = isKnownSlot(def.slot) ? def.slot : defaultSlot;
    const coversSlots = collectCoversSlots(def);
    const occludesSlots = collectOccludesSlots(def);
    rawEntries.push({
      source,
      sourceRank,
      seq: nextSeq++,
      slot,
      priority: def.priority ?? defaultPriority,
      prose,
      imageTags,
      ...(throughProse ? { throughProse } : {}),
      ...(throughImageTags ? { throughImageTags } : {}),
      ...(colorValue ? { colorValue } : {}),
      ...(imageRating ? { imageRating } : {}),
      ...(def.showBeneath ? { showBeneath: true } : {}),
      ...(def.clear ? { clear: true } : {}),
      ...(coversSlots ? { coversSlots } : {}),
      ...(occludesSlots ? { occludesSlots } : {}),
    });
  };

  const pushApp = (
    source: string,
    sourceRank: number,
    app: AppearanceDef | undefined,
    defaultSlot: AppearanceSlot,
    defaultPriority: number,
    templateVars?: Record<string, string>
  ) => {
    if (!app) return;
    if (!checkWhen(app.when, evalCtx, evalHelpers)) return;
    const vars = templateVars || { 'actor.name': actor.name };
    pushEntry(source, sourceRank, app, defaultSlot, defaultPriority, vars);
    if (Array.isArray(app.parts)) {
      for (const part of app.parts) {
        if (!part || !checkWhen(part.when, evalCtx, evalHelpers)) continue;
        const partSlot: AppearanceSlot = isKnownSlot(part.slot) ? part.slot : 'other';
        pushEntry(`${source}#${partSlot}`, sourceRank, part, partSlot, app.priority ?? defaultPriority, vars);
      }
    }
  };

  // 1. Role appearance (sourceRank 1)
  const roleDef = getRoleDef(compiled, actor.role);
  pushApp(`role:${actor.role}`, 1, roleDef?.appearance, 'subject', 20);

  // 2. Active Class / Archetype appearance (sourceRank 2)
  for (const archName of actor.archetypes || []) {
    const cls = findClassDef(compiled, archName);
    pushApp(`class:${archName}`, 2, cls?.appearance, 'other', 45);
  }

  // 2b. Generator / profile appearance entries (sourceRank 2)
  if (Array.isArray(actor.profileMods?.appearanceEntries)) {
    actor.profileMods!.appearanceEntries!.forEach((entry, idx) => {
      if (!entry) return;
      pushApp(`profile:${idx}`, 2, entry, entry.slot || 'other', entry.priority ?? 35);
    });
  }

  // 3. Traits + Table entries / matrix appearanceTemplate (sourceRank 3)
  const parentToSubtables = new Map<string, Set<string>>();
  const registerParentSubtable = (parentLabel: string | undefined, tableId: string | undefined) => {
    const pLow = String(parentLabel || '').trim().toLowerCase();
    if (!pLow || !tableId) return;
    let set = parentToSubtables.get(pLow);
    if (!set) {
      set = new Set<string>();
      parentToSubtables.set(pLow, set);
    }
    set.add(tableId);
  };
  const visitSubRefs = (items: any[] | undefined) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (item?.subtableRef) registerParentSubtable(item.label, item.subtableRef);
      if (Array.isArray(item?.subOptions)) visitSubRefs(item.subOptions);
    }
  };
  for (const tDef of Object.values(compiled.manifest.tables || {})) {
    registerParentSubtable(tDef.label, tDef.id);
    visitSubRefs(tDef.entries);
  }

  const lookupValues = new Map<string, string>();
  const scopedSubLookup = new Map<string, Map<string, string>>();
  for (const t of actor.traits || []) {
    const clean = String(t).trim();
    if (!clean) continue;
    const sepIdx = clean.indexOf(': ');
    if (sepIdx > 0) {
      const parentLow = clean.slice(0, sepIdx).trim().toLowerCase();
      const subOrig = clean.slice(sepIdx + 2).trim();
      const subLow = subOrig.toLowerCase();
      const targetTableIds = parentToSubtables.get(parentLow);
      if (targetTableIds && subOrig) {
        for (const tid of targetTableIds) {
          let subMap = scopedSubLookup.get(tid);
          if (!subMap) {
            subMap = new Map<string, string>();
            scopedSubLookup.set(tid, subMap);
          }
          subMap.set(subLow, subOrig);
        }
        continue;
      }
    }
    lookupValues.set(clean.toLowerCase(), clean);
  }
  const appCfg = compiled.manifest.appearanceConfig;
  const flagLookupKeys = Array.isArray(appCfg?.flagLookupKeys) ? appCfg!.flagLookupKeys : [];
  const transparentColors = new Set(
    (Array.isArray(appCfg?.transparentColorValues) ? appCfg!.transparentColorValues : [])
      .map((c) => c.trim().toLowerCase())
  );
  const underlayerThroughSlots = new Set<AppearanceSlot>(
    Array.isArray(appCfg?.underlayerThroughSlots) ? appCfg!.underlayerThroughSlots : []
  );
  const throughTagSuffix = appCfg?.throughTagSuffix || '';
  const uniformLayerIds = new Set<string>();
  for (const g of compiled.manifest.equipment?.slotGroups || []) {
    if (g.isUniformGroup) uniformLayerIds.add(g.id);
  }
  const f = actor.flags || {};
  for (const flagKey of flagLookupKeys) {
    for (const v of normalizeStrList(f[flagKey])) {
      lookupValues.set(v.toLowerCase(), v);
    }
  }

  const traitDefs = (compiled.manifest as any).traits;
  if (Array.isArray(traitDefs)) {
    for (const td of traitDefs) {
      if (td?.appearance && (actor.traits || []).includes(td.key || td.name)) {
        pushApp(`trait:${td.key}`, 3, td.appearance, 'other', 72);
      }
    }
  }

  const matchedTableValues = new Set<string>();
  for (const tDef of Object.values(compiled.manifest.tables || {})) {
    const posTemplates = tDef.positionalAppearanceTemplates;
    if (Array.isArray(posTemplates) && posTemplates.length > 0) {
      let handledPositional = false;
      for (const flagKey of flagLookupKeys) {
        const arr = f[flagKey];
        const minPos = typeof tDef.positionalMinCount === 'number' ? tDef.positionalMinCount : posTemplates.length;
        if (!Array.isArray(arr) || arr.length < minPos) continue;
        const allMatch =
          tDef.kind === 'matrix_2d'
            ? arr.every((v) => matrixContainsValue(tDef.cells, String(v ?? '').trim().toLowerCase(), tDef.cellSubOptions))
            : Array.isArray(tDef.entries) &&
              arr.every((v) => {
                const low = String(v ?? '').trim().toLowerCase();
                return collectTableOptionEntries(tDef.entries!).some((e) => String(e.label || '').trim().toLowerCase() === low);
              });
        if (!allMatch) continue;
        for (let i = 0; i < Math.min(arr.length, posTemplates.length); i++) {
          const val = String(arr[i] ?? '').trim();
          if (!val) continue;
          const tmpl = posTemplates[i];
          const vars = { value: val, value_lower: val.toLowerCase(), label: val, 'actor.name': actor.name };
          pushApp(`${tDef.kind === 'matrix_2d' ? 'matrix' : 'table'}:${tDef.id}:${i}:${val}`, 3, tmpl, 'other', 77 - i, vars);
          matchedTableValues.add(`${tDef.id}:${val.toLowerCase()}`);
        }
        handledPositional = true;
        break;
      }
      if (handledPositional) continue;
    }

    if (tDef.kind === 'list_1d' && Array.isArray(tDef.entries)) {
      const scopedMap = scopedSubLookup.get(tDef.id);
      for (const e of collectTableOptionEntries(tDef.entries)) {
        const labelLow = String(e.label || '').trim().toLowerCase();
        if (!labelLow) continue;
        const val = scopedMap?.get(labelLow) ?? lookupValues.get(labelLow);
        if (!val) continue;
        const vars = { value: val, value_lower: val.toLowerCase(), label: e.label, 'actor.name': actor.name };
        if (e.appearance) {
          pushApp(`table:${tDef.id}:${e.label}`, 3, e.appearance, 'other', 72, vars);
          matchedTableValues.add(`${tDef.id}:${labelLow}`);
        } else if (tDef.appearanceTemplate) {
          pushApp(`table:${tDef.id}:${e.label}`, 3, tDef.appearanceTemplate, 'other', 72, vars);
          matchedTableValues.add(`${tDef.id}:${labelLow}`);
        }
      }
    } else if (tDef.kind === 'matrix_2d' && tDef.appearanceTemplate) {
      let matrixMatchIdx = 0;
      for (const [low, orig] of lookupValues.entries()) {
        if (matchedTableValues.has(`${tDef.id}:${low}`)) continue;
        if (matrixContainsValue(tDef.cells, low, tDef.cellSubOptions)) {
          const vars = { value: orig, value_lower: orig.toLowerCase(), label: orig, 'actor.name': actor.name };
          let tmpl: AppearanceDef = tDef.appearanceTemplate;
          if (tmpl.slot === 'outfit_color' && matrixMatchIdx === 1) {
            tmpl = { ...tmpl, slot: 'outfit_color_2', priority: (tmpl.priority ?? 75) - 1 };
          }
          pushApp(`matrix:${tDef.id}:${orig}`, 3, tmpl, 'outfit_color', 75, vars);
          matchedTableValues.add(`${tDef.id}:${low}`);
          matrixMatchIdx++;
        }
      }
    }
  }

  // 4. User-custom appearance overrides (sourceRank 4)
  if (actor.flags?.customAppearanceProse || actor.flags?.customAppearanceTags) {
    pushApp(
      'custom',
      4,
      {
        prose: typeof actor.flags.customAppearanceProse === 'string' ? actor.flags.customAppearanceProse : undefined,
        imageTags: typeof actor.flags.customAppearanceTags === 'string' ? actor.flags.customAppearanceTags : undefined,
        slot: 'other',
        priority: 95,
      },
      'other',
      95
    );
  }

  // 5. Equipped Gear / Items (sourceRank 5)
  // Check if any equipped full-outfit item (costume / uniform / actsAsUniform) replaces the base uniform pieces.
  const slotDefMap = new Map<string, AppearanceDef>();
  for (const group of compiled.manifest.equipment?.slotGroups || []) {
    for (const s of group.slots || []) {
      if (s.appearance) slotDefMap.set(s.key, s.appearance);
    }
  }
  const resolveItemApp = (inv: any, itemDef: any): AppearanceDef | undefined => {
    const isDamaged = inv.damaged === true || (typeof inv.wear === 'number' && inv.wear <= 0);
    if (isDamaged && inv.damagedAppearance) return inv.damagedAppearance;
    const gState = getItemGarmentState(inv);
    if (!isDamaged && gState === 'shifted') {
      const shiftedApp = inv.shiftedAppearance || itemDef?.shiftedAppearance;
      if (shiftedApp) {
        return {
          ...shiftedApp,
          showBeneath: true,
          ...(Array.isArray(shiftedApp.parts)
            ? { parts: shiftedApp.parts.map((p: any) => ({ ...p, showBeneath: true })) }
            : {}),
        };
      }
      const baseApp = inv.appearance || (itemDef?.appearance) || (inv.slot && slotDefMap.has(inv.slot) ? slotDefMap.get(inv.slot) : undefined);
      if (!baseApp) return undefined;
      const shFb = stateFallbacks?.shifted;
      const shProse = shFb?.proseSuffix !== undefined ? shFb.proseSuffix : ' (shifted aside)';
      const shTags = shFb?.imageTagsSuffix !== undefined ? shFb.imageTagsSuffix : ', clothes pull';
      return {
        ...baseApp,
        showBeneath: true,
        ...(baseApp.prose ? { prose: `${baseApp.prose}${shProse}` } : {}),
        ...(baseApp.imageTags ? { imageTags: `${baseApp.imageTags}${shTags}` } : {}),
        ...(Array.isArray(baseApp.parts)
          ? { parts: baseApp.parts.map((p: any) => ({ ...p, showBeneath: true })) }
          : {}),
      };
    }
    if (!isDamaged && gState === 'disheveled') {
      const dishApp = inv.disheveledAppearance || itemDef?.disheveledAppearance;
      if (dishApp) return dishApp;
      const baseApp = inv.appearance || (itemDef?.appearance) || (inv.slot && slotDefMap.has(inv.slot) ? slotDefMap.get(inv.slot) : undefined);
      if (!baseApp) return undefined;
      const dFb = stateFallbacks?.disheveled;
      const dProse = dFb?.proseSuffix !== undefined ? dFb.proseSuffix : ' (disheveled)';
      const dTags = dFb?.imageTagsSuffix !== undefined ? dFb.imageTagsSuffix : ', disheveled';
      return {
        ...baseApp,
        ...(baseApp.prose ? { prose: `${baseApp.prose}${dProse}` } : {}),
        ...(baseApp.imageTags ? { imageTags: `${baseApp.imageTags}${dTags}` } : {}),
      };
    }
    if (inv.appearance) return inv.appearance;
    if (isDamaged && itemDef?.damagedAppearance) return itemDef.damagedAppearance;
    if (itemDef?.appearance) return itemDef.appearance;
    if (inv.slot && slotDefMap.has(inv.slot)) return slotDefMap.get(inv.slot);
    return undefined;
  };
  let hasFullOutfitUniformOverride = false;
  for (const inv of actor.inventory || []) {
    if (!inv?.equipped) continue;
    if (inv.curse?.hiddenUntilEquipped && !(actor.revealedCurses || []).includes(inv.key)) continue;
    const itemDef = getItemDef(compiled, inv.key || inv.name);
    if (!itemDef?.actsAsUniform && itemDef?.kind !== 'uniform' && itemDef?.kind !== 'costume') continue;
    const app = resolveItemApp(inv, itemDef);
    if (!app || !checkWhen(app.when, evalCtx, evalHelpers)) continue;
    if ((app.slot === 'full_outfit' || app.slot === 'full_enclosure' || app.slot === 'device') && !app.showBeneath) {
      hasFullOutfitUniformOverride = true;
      break;
    }
  }
  const hideBaseUniform = Boolean(actor.flags?.costumeChanged) || hasFullOutfitUniformOverride;
  for (const inv of actor.inventory || []) {
    if (!inv?.equipped) continue;
    if (inv.curse?.hiddenUntilEquipped && !(actor.revealedCurses || []).includes(inv.key)) continue;
    const itemDef = getItemDef(compiled, inv.key || inv.name);
    if (hideBaseUniform && uniformLayerIds.has(String(inv.layerId || '')) && !itemDef?.actsAsUniform) continue;
    const app = resolveItemApp(inv, itemDef);
    pushApp(`item:${inv.key || inv.name}`, 5, app, 'other', 65);
    if (itemDef?.modes?.length) {
      const modeId = actor.itemModes?.[itemDef.key] || itemDef.modes[0].id;
      const activeMode = itemDef.modes.find((m) => m.id === modeId);
      if (activeMode?.appearance) {
        pushApp(`item:${inv.key || inv.name}#mode:${activeMode.id}`, 5, activeMode.appearance, 'other', 68);
      }
    }
  }

  // 6. Active Restraints (sourceRank 6)
  for (const ar of actor.activeRestraints || []) {
    const rDef = compiled.manifest.restraints?.restraints?.[ar.key];
    pushApp(`restraint:${ar.key}`, 6, rDef?.appearance, 'restraints_arms', 85);
  }

  // 7. Active Conditions (sourceRank 7)
  for (const ac of actor.conditions || []) {
    const cDef = compiled.conditionMap.get(ac.key);
    pushApp(`condition:${ac.key}`, 7, cDef?.appearance, 'other', 75);
  }

  // 8. Active Timed Effects (sourceRank 8)
  for (const te of actor.timedEffects || []) {
    pushApp(`effect:${te.id}`, 8, te.appearance, 'other', 85);
  }

  // Stage 2: Exclusive slot winner selection + 'other' retention
  const winners = new Map<AppearanceSlot, AppearanceEntry>();
  const otherEntries: AppearanceEntry[] = [];
  for (const e of rawEntries) {
    const slotDef = APPEARANCE_SLOT_MAP[e.slot];
    if (!slotDef || !slotDef.exclusive) {
      otherEntries.push(e);
      continue;
    }
    const cur = winners.get(e.slot);
    if (!cur || entryBeats(e, cur)) {
      winners.set(e.slot, e);
    }
  }

  // Stage 3: Outer-to-inner transitive occlusion pass (with coversSlots priority checks & seenThrough tracking)
  const occluded = new Set<AppearanceSlot>();
  const seenThrough = new Set<AppearanceSlot>();
  for (let pass = 0; pass < 4; pass++) {
    const prevSize = occluded.size;
    const prevThroughSize = seenThrough.size;
    const primaryOutfitColorWinner = winners.get('outfit_color');
    const isTransparentColor = (raw?: string) =>
      Boolean(raw && transparentColors.has(raw.trim().toLowerCase()));
    const primaryOutfitIsTransparent = Boolean(
      primaryOutfitColorWinner &&
      !primaryOutfitColorWinner.clear &&
      !occluded.has('outfit_color') &&
      isTransparentColor(primaryOutfitColorWinner.colorValue)
    );
    for (const slotDef of mergedOcclusionOrder) {
      if (occluded.has(slotDef.id)) continue;
      const winner = winners.get(slotDef.id);
      if (!winner || winner.clear) continue;
      if (winner.showBeneath) continue;
      const isTransparentWinner =
        isTransparentColor(winner.colorValue) ||
        (primaryOutfitIsTransparent &&
          !winner.occludesSlots?.includes('outfit_color') &&
          !slotDef.occludes?.includes('outfit_color') &&
          entryUsesPrimaryOutfitColor(winner));
      const targetSet = isTransparentWinner ? seenThrough : occluded;
      if (slotDef.occludes) {
        for (const target of slotDef.occludes) markOccludedTransitive(target, targetSet);
      }
      if (winner.coversSlots) {
        for (const cSlot of winner.coversSlots) {
          if (cSlot === winner.slot) continue;
          const existing = winners.get(cSlot);
          if (!existing || existing.clear || !entryBeats(existing, winner)) {
            markOccludedTransitive(cSlot, targetSet);
          }
        }
      }
      if (winner.occludesSlots) {
        for (const target of winner.occludesSlots) markOccludedTransitive(target, targetSet);
      }
    }
    if (occluded.size === prevSize && seenThrough.size === prevThroughSize) break;
  }

  // Stage 4: Collect survivors in canonical order & resolve single highest rating
  const surviving: AppearanceEntry[] = [];
  for (const slotDef of mergedSlotDefs) {
    if (!slotDef.exclusive) continue;
    const w = winners.get(slotDef.id);
    if (!w || w.clear || occluded.has(slotDef.id)) continue;
    surviving.push(w);
  }
  otherEntries.sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.seq - b.seq));
  for (const oe of otherEntries) {
    if (!oe.clear) surviving.push(oe);
  }

  // Post-occlusion deferred outfit color resolution (prose vs see-through tags) & visible-through-clothes swap
  const oc1Raw = winners.get('outfit_color');
  const oc1 = oc1Raw && !oc1Raw.clear && !occluded.has('outfit_color') ? oc1Raw : undefined;
  const oc2Raw = winners.get('outfit_color_2');
  const oc2 = oc2Raw && !oc2Raw.clear && !occluded.has('outfit_color_2') ? oc2Raw : undefined;
  const c1 = (oc1?.colorValue || '').trim();
  const c2 = (oc2?.colorValue || '').trim();
  const outfitColorPhrase =
    c1 && c2 && c1.toLowerCase() !== c2.toLowerCase() ? `${c1} and ${c2}` : c1 || c2 || '';
  const stage4ProseVars: Record<string, string> = {
    outfit_color: outfitColorPhrase,
    outfit_color_prefix: outfitColorPhrase ? `${outfitColorPhrase} ` : '',
    outfit_color_1: c1,
    outfit_color_2: c2,
    outfit_color_1_prefix: c1 ? `${c1} ` : '',
    outfit_color_2_prefix: c2 ? `${c2} ` : '',
  };
  const tagC1 = c1.toLowerCase() === 'transparent' ? 'see-through' : c1;
  const tagC2 = c2.toLowerCase() === 'transparent' ? 'see-through' : c2;
  const tagOutfitColorPhrase = formatOutfitColorForTags(c1, c2);
  const stage4TagVars: Record<string, string> = {
    outfit_color: tagOutfitColorPhrase,
    outfit_color_prefix: tagOutfitColorPhrase ? `${tagOutfitColorPhrase} ` : '',
    outfit_color_1: tagC1,
    outfit_color_2: tagC2,
    outfit_color_1_prefix: tagC1 ? `${tagC1} ` : '',
    outfit_color_2_prefix: tagC2 ? `${tagC2} ` : '',
  };
  for (const e of surviving) {
    const isSeenThrough = seenThrough.has(e.slot);
    const proseSrc = isSeenThrough && e.throughProse ? e.throughProse : e.prose;
    if (proseSrc) e.prose = renderAppearanceTemplate(proseSrc, stage4ProseVars, false);
    if (isSeenThrough && e.throughImageTags) {
      e.imageTags = renderAppearanceTemplate(e.throughImageTags, stage4TagVars, false);
    } else if (e.imageTags) {
      let resolvedTags = renderAppearanceTemplate(e.imageTags, stage4TagVars, false);
      if (
        resolvedTags &&
        isSeenThrough &&
        throughTagSuffix &&
        underlayerThroughSlots.has(e.slot) &&
        !resolvedTags.toLowerCase().includes(throughTagSuffix.toLowerCase())
      ) {
        const parts = resolvedTags.split(',');
        const first = parts[0].trim();
        if (first) {
          parts[0] = `${first} ${throughTagSuffix}`;
          resolvedTags = parts.map((p) => p.trim()).filter(Boolean).join(', ');
        }
      }
      e.imageTags = resolvedTags;
    }
  }

  const proseSeen = new Set<string>();
  const proseItems: Array<{ slot: AppearanceSlot; text: string }> = [];
  const tagSeen = new Set<string>();
  const tags: string[] = [];
  let bestRating: ImageRating | undefined;
  const considerRating = (raw?: string) => {
    const r = normalizeImageRating(raw);
    if (!r) return;
    if (!bestRating || IMAGE_RATING_RANK[r] > IMAGE_RATING_RANK[bestRating]) {
      bestRating = r;
    }
  };

  for (const e of surviving) {
    considerRating(e.imageRating);
    if (e.prose) {
      const pClean = e.prose.trim();
      const pLow = pClean.toLowerCase();
      if (pClean && !proseSeen.has(pLow)) {
        proseSeen.add(pLow);
        proseItems.push({ slot: e.slot, text: pClean });
      }
    }
    if (e.imageTags) {
      for (const rawTag of e.imageTags.split(',')) {
        const t = rawTag.trim();
        const tLow = t.toLowerCase();
        if (!t) continue;
        if (tLow.startsWith('rating:')) {
          considerRating(tLow);
          continue;
        }
        if (!tagSeen.has(tLow)) {
          tagSeen.add(tLow);
          tags.push(t);
        }
      }
    }
  }

  // Smooth exact age + species and hair color + style combinations without altering imageTags
  const mergedAgeSpecies: Array<{ slot: AppearanceSlot; text: string }> = [];
  for (let i = 0; i < proseItems.length; i++) {
    const cur = proseItems[i];
    const next = proseItems[i + 1];
    if (cur.slot === 'age' && /^\d+-year-old$/i.test(cur.text) && next?.slot === 'species') {
      mergedAgeSpecies.push({ slot: 'species', text: `${cur.text} ${next.text}` });
      i++;
      continue;
    }
    mergedAgeSpecies.push(cur);
  }

  const mergedHair: string[] = [];
  const hairParticipleRe = /^(?:worn|woven|gathered|tied|cropped|cut|falling|in|styled|pulled)\s+/i;
  for (let i = 0; i < mergedAgeSpecies.length; i++) {
    const cur = mergedAgeSpecies[i];
    const next = mergedAgeSpecies[i + 1];
    if (cur.slot === 'hair_color' && next?.slot === 'hair_style') {
      const styleText = next.text;
      if (/\s+hair$/i.test(styleText)) {
        mergedHair.push(`${styleText.replace(/\s+hair$/i, '').trim()} ${cur.text}`);
        i++;
        continue;
      }
      if (hairParticipleRe.test(styleText)) {
        mergedHair.push(`${cur.text} ${styleText}`);
        i++;
        continue;
      }
    }
    mergedHair.push(cur.text);
  }

  // Collapse consecutive "wearing X", "wearing Y", "wearing Z" clauses
  const proseParts: string[] = [];
  for (let i = 0; i < mergedHair.length; i++) {
    if (/^wearing\s+/i.test(mergedHair[i])) {
      const worn: string[] = [];
      let j = i;
      while (j < mergedHair.length && /^wearing\s+/i.test(mergedHair[j])) {
        worn.push(mergedHair[j].replace(/^wearing\s+/i, '').trim());
        j++;
      }
      if (worn.length === 1) {
        proseParts.push(`wearing ${worn[0]}`);
      } else if (worn.length === 2) {
        proseParts.push(`wearing ${worn[0]} and ${worn[1]}`);
      } else {
        proseParts.push(`wearing ${worn.slice(0, -1).join(', ')}, and ${worn[worn.length - 1]}`);
      }
      i = j - 1;
      continue;
    }
    proseParts.push(mergedHair[i]);
  }

  if (bestRating) {
    tags.unshift(`rating:${bestRating}`);
  }

  return {
    prose: proseParts.join(', '),
    imageTags: tags.join(', '),
    ...(bestRating ? { imageRating: bestRating } : {}),
    entries: surviving,
  };
}
