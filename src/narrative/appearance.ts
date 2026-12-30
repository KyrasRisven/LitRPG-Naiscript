import type { AppearanceDef, CompiledRuleset, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getItemDef } from '../manifest/itemEffects.ts';
import { findClassDef, getRoleDef } from '../manifest/rolesClasses.ts';

export interface AppearanceEntry {
  source: string;
  slot?: string;
  priority: number;
  prose?: string;
  imageTags?: string;
  replacesSlot?: boolean;
}

export interface CharacterAppearanceResult {
  prose: string;
  imageTags: string;
  entries: AppearanceEntry[];
}

function renderAppearanceTemplate(str: string | undefined, vars: Record<string, string>): string | undefined {
  if (!str) return undefined;
  return str.replace(/\{\{([^}]+)\}\}/g, (_, rawKey) => {
    const k = String(rawKey).trim();
    return k in vars ? vars[k] : '';
  }).trim() || undefined;
}

function normalizeStrList(val: any): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v || '').trim()).filter(Boolean);
  if (typeof val === 'string' && val.trim()) return [val.trim()];
  return [];
}

function checkAppearanceWhen(app: AppearanceDef, evalCtx: Record<string, any>): boolean {
  if (!app.when) return true;
  return Boolean(evalExpr(app.when, evalCtx).value);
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

  const rawEntries: AppearanceEntry[] = [];
  const pushApp = (
    source: string,
    app: AppearanceDef | undefined,
    defaultSlot: string,
    defaultPriority: number,
    templateVars?: Record<string, string>
  ) => {
    if (!app || (!app.prose && !app.imageTags)) return;
    if (!checkAppearanceWhen(app, evalCtx)) return;
    const vars = templateVars || { 'actor.name': actor.name };
    const prose = renderAppearanceTemplate(app.prose, vars);
    const imageTags = renderAppearanceTemplate(app.imageTags, vars);
    if (!prose && !imageTags) return;
    rawEntries.push({
      source,
      slot: app.slot || defaultSlot,
      priority: app.priority ?? defaultPriority,
      prose,
      imageTags,
      replacesSlot: Boolean(app.replacesSlot),
    });
  };

  // 1. Role appearance
  const roleDef = getRoleDef(compiled, actor.role);
  pushApp(`role:${actor.role}`, roleDef?.appearance, 'role', 100);

  // 2. Active Class / Archetype appearance
  for (const archName of actor.archetypes || []) {
    const cls = findClassDef(compiled, archName);
    pushApp(`class:${archName}`, cls?.appearance, 'class', 90);
  }

  // 3. User-custom appearance overrides
  if (actor.flags?.customAppearanceProse || actor.flags?.customAppearanceTags) {
    pushApp(
      'custom',
      {
        prose: typeof actor.flags.customAppearanceProse === 'string' ? actor.flags.customAppearanceProse : undefined,
        imageTags: typeof actor.flags.customAppearanceTags === 'string' ? actor.flags.customAppearanceTags : undefined,
        priority: 95,
      },
      'custom',
      95
    );
  }

  // 4. Traits + Table entries / matrix appearanceTemplate
  const lookupValues = new Map<string, string>();
  for (const t of actor.traits || []) {
    const clean = String(t).trim();
    if (clean) lookupValues.set(clean.toLowerCase(), clean);
  }
  const f = actor.flags || {};
  for (const flagKey of ['species', 'background', 'colors', 'weapons', 'rolledWeapon']) {
    for (const v of normalizeStrList(f[flagKey])) {
      lookupValues.set(v.toLowerCase(), v);
    }
  }

  const traitDefs = (compiled.manifest as any).traits;
  if (Array.isArray(traitDefs)) {
    for (const td of traitDefs) {
      if (td?.appearance && (actor.traits || []).includes(td.key || td.name)) {
        pushApp(`trait:${td.key}`, td.appearance, 'trait', 78);
      }
    }
  }

  const matchedTableValues = new Set<string>();
  for (const tDef of Object.values(compiled.manifest.tables || {})) {
    const posTemplates = tDef.positionalAppearanceTemplates;
    if (Array.isArray(posTemplates) && posTemplates.length > 0) {
      let handledPositional = false;
      for (const flagKey of ['species', 'background', 'colors', 'weapons', 'rolledWeapon']) {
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
          pushApp(`${tDef.kind === 'matrix_2d' ? 'matrix' : 'table'}:${tDef.id}:${i}:${val}`, tmpl, tmpl.slot || `${tDef.id}_${i}`, 75 - i, vars);
          matchedTableValues.add(`${tDef.id}:${val.toLowerCase()}`);
        }
        handledPositional = true;
        break;
      }
      if (handledPositional) continue;
    }

    if (tDef.kind === 'list_1d' && Array.isArray(tDef.entries)) {
      for (const e of collectTableOptionEntries(tDef.entries)) {
        const labelLow = String(e.label || '').trim().toLowerCase();
        if (!labelLow || !lookupValues.has(labelLow)) continue;
        const val = lookupValues.get(labelLow)!;
        const vars = { value: val, value_lower: val.toLowerCase(), label: e.label, 'actor.name': actor.name };
        if (e.appearance) {
          pushApp(`table:${tDef.id}:${e.label}`, e.appearance, e.appearance.slot || `table:${tDef.id}`, 72, vars);
          matchedTableValues.add(`${tDef.id}:${labelLow}`);
        } else if (tDef.appearanceTemplate) {
          pushApp(`table:${tDef.id}:${e.label}`, tDef.appearanceTemplate, tDef.appearanceTemplate.slot || `table:${tDef.id}`, 72, vars);
          matchedTableValues.add(`${tDef.id}:${labelLow}`);
        }
      }
    } else if (tDef.kind === 'matrix_2d' && tDef.appearanceTemplate) {
      for (const [low, orig] of lookupValues.entries()) {
        if (matchedTableValues.has(`${tDef.id}:${low}`)) continue;
        if (matrixContainsValue(tDef.cells, low, tDef.cellSubOptions)) {
          const vars = { value: orig, value_lower: orig.toLowerCase(), label: orig, 'actor.name': actor.name };
          pushApp(`matrix:${tDef.id}:${orig}`, tDef.appearanceTemplate, tDef.appearanceTemplate.slot || `table:${tDef.id}`, 75, vars);
          matchedTableValues.add(`${tDef.id}:${low}`);
        }
      }
    }
  }

  // 5. Equipped Gear / Items (respects damaged state & hidden curses)
  const slotDefMap = new Map<string, AppearanceDef>();
  for (const group of compiled.manifest.equipment?.slotGroups || []) {
    for (const s of group.slots || []) {
      if (s.appearance) slotDefMap.set(s.key, s.appearance);
    }
  }
  for (const inv of actor.inventory || []) {
    if (!inv?.equipped) continue;
    if (inv.curse?.hiddenUntilEquipped && !(actor.revealedCurses || []).includes(inv.key)) continue;
    const isDamaged = inv.damaged === true || (typeof inv.wear === 'number' && inv.wear <= 0);
    const itemDef = getItemDef(compiled, inv.key || inv.name);
    if (actor.flags?.costumeChanged && inv.layerId === 'uniform' && !itemDef?.actsAsUniform) continue;
    let app: AppearanceDef | undefined;
    if (isDamaged && inv.damagedAppearance) app = inv.damagedAppearance;
    else if (inv.appearance) app = inv.appearance;
    else if (isDamaged && itemDef?.damagedAppearance) app = itemDef.damagedAppearance;
    else if (itemDef?.appearance) app = itemDef.appearance;
    else if (inv.slot && slotDefMap.has(inv.slot)) app = slotDefMap.get(inv.slot);
    pushApp(`item:${inv.key || inv.name}`, app, inv.slot || 'gear', 65);
  }

  // 6. Active Restraints
  for (const ar of actor.activeRestraints || []) {
    const rDef = compiled.manifest.restraints?.restraints?.[ar.key];
    pushApp(`restraint:${ar.key}`, rDef?.appearance, 'restraint', 80);
  }

  // 7. Active Conditions
  for (const ac of actor.conditions || []) {
    const cDef = compiled.conditionMap.get(ac.key);
    pushApp(`condition:${ac.key}`, cDef?.appearance, 'condition', 70);
  }

  // 8. Active Timed Effects
  for (const te of actor.timedEffects || []) {
    pushApp(`effect:${te.id}`, te.appearance, 'effect', 85);
  }

  // Slot replacement: if any entry in a slot has replacesSlot: true, keep highest-priority replacer and entries above it
  const slotMaxReplacer = new Map<string, number>();
  for (const e of rawEntries) {
    if (e.slot && e.replacesSlot) {
      const cur = slotMaxReplacer.get(e.slot);
      if (cur === undefined || e.priority > cur) slotMaxReplacer.set(e.slot, e.priority);
    }
  }
  const surviving = rawEntries.filter((e) => {
    if (!e.slot || !slotMaxReplacer.has(e.slot)) return true;
    const minPri = slotMaxReplacer.get(e.slot)!;
    if (e.priority > minPri) return true;
    return e.priority === minPri && Boolean(e.replacesSlot);
  });

  surviving.sort((a, b) => b.priority - a.priority);

  const proseSeen = new Set<string>();
  const proseParts: string[] = [];
  const tagSeen = new Set<string>();
  const tags: string[] = [];

  for (const e of surviving) {
    if (e.prose) {
      const pClean = e.prose.trim();
      const pLow = pClean.toLowerCase();
      if (pClean && !proseSeen.has(pLow)) {
        proseSeen.add(pLow);
        proseParts.push(pClean);
      }
    }
    if (e.imageTags) {
      for (const rawTag of e.imageTags.split(',')) {
        const t = rawTag.trim();
        const tLow = t.toLowerCase();
        if (t && !tagSeen.has(tLow)) {
          tagSeen.add(tLow);
          tags.push(t);
        }
      }
    }
  }

  return {
    prose: proseParts.join(', '),
    imageTags: tags.join(', '),
    entries: surviving,
  };
}
