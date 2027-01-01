import type { RulesetManifest, RulesetOverlay } from '../core/types.ts';

function cloneValue<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => cloneValue(x)) as unknown as T;
  const out: Record<string, any> = {};
  for (const [k, val] of Object.entries(v as Record<string, any>)) {
    out[k] = cloneValue(val);
  }
  return out as T;
}

function mergeKeyedArray(baseArr: any[] = [], overArr: any[] = [], keyProp = 'key'): any[] {
  const out = baseArr.map((x) => cloneValue(x));
  const idxMap = new Map<string, number>();
  for (let i = 0; i < out.length; i++) {
    const k = out[i]?.[keyProp] ?? out[i]?.id;
    if (typeof k === 'string') idxMap.set(k, i);
  }
  for (const item of overArr) {
    const k = item?.[keyProp] ?? item?.id;
    if (typeof k === 'string' && idxMap.has(k)) {
      const idx = idxMap.get(k)!;
      out[idx] = { ...out[idx], ...cloneValue(item) };
    } else {
      if (typeof k === 'string') idxMap.set(k, out.length);
      out.push(cloneValue(item));
    }
  }
  return out;
}

function mergeManifestPair(base: RulesetManifest, overlay: Partial<RulesetManifest>): RulesetManifest {
  const out: any = cloneValue(base);
  for (const [k, v] of Object.entries(overlay)) {
    if (v === undefined) continue;
    if (k === 'extends') continue;
    if (k === 'attributes' || k === 'derivedStats' || k === 'resources' || k === 'tracks' || k === 'spendActions' || k === 'chargen' || k === 'hooks' || k === 'aiTurnActions' || k === 'settings') {
      out[k] = mergeKeyedArray(out[k] || [], v as any[], k === 'hooks' || k === 'spendActions' || k === 'chargen' || k === 'aiTurnActions' ? 'id' : 'key');
      continue;
    }
    if (k === 'traits') {
      const toTraitArr = (raw: any): any[] => {
        if (!raw) return [];
        if (Array.isArray(raw)) return raw;
        if (typeof raw === 'object') {
          return Object.entries(raw).map(([tk, td]: [string, any]) => ({ key: tk, ...(td || {}) }));
        }
        return [];
      };
      out[k] = mergeKeyedArray(toTraitArr(out[k]), toTraitArr(v), 'key');
      continue;
    }
    if (k === 'modules') {
      out[k] = { ...(out[k] || {}), ...cloneValue(v) };
      continue;
    }
    if (k === 'targeting') {
      const bt = out.targeting || {};
      const ot = v as any;
      out.targeting = {
        ...bt,
        ...cloneValue(ot),
        ...(Array.isArray(ot.lists) ? { lists: mergeKeyedArray(bt.lists || [], ot.lists, 'id') } : {}),
      };
      continue;
    }
    if (
      k === 'conditions' ||
      k === 'roles' ||
      k === 'classes' ||
      k === 'items' ||
      k === 'facilities' ||
      k === 'powers' ||
      k === 'tables' ||
      k === 'decks' ||
      k === 'compositeUnits' ||
      k === 'sceneModes' ||
      k === 'achievements' ||
      k === 'aiPrompts'
    ) {
      out[k] = { ...(out[k] || {}), ...cloneValue(v) };
      continue;
    }
    if (k === 'skills') {
      const bs = out.skills || { skills: {} };
      const os = v as any;
      out.skills = {
        ...bs,
        ...cloneValue(os),
        skills: { ...(bs.skills || {}), ...cloneValue(os.skills || {}) },
      };
      continue;
    }
    if (k === 'stage') {
      const bst = out.stage || { label: 'Stage', fields: [] };
      const ost = v as any;
      out.stage = {
        ...bst,
        ...cloneValue(ost),
        fields: ost.fields ? mergeKeyedArray(bst.fields || [], ost.fields, 'key') : bst.fields,
      };
      continue;
    }
    if (k === 'aiTurnPlanner') {
      const bp = out.aiTurnPlanner || {};
      const op = v as any;
      out.aiTurnPlanner = {
        ...bp,
        ...cloneValue(op),
        actionLocks: op.actionLocks ? mergeKeyedArray(bp.actionLocks || [], op.actionLocks, 'id') : bp.actionLocks,
      };
      continue;
    }
    if (k === 'actorGenerator') {
      const bg = out.actorGenerator || {};
      const og = v as any;
      out.actorGenerator = {
        ...bg,
        ...cloneValue(og),
        ...(og.axes ? { axes: mergeKeyedArray(bg.axes || [], og.axes, 'key') } : {}),
        ...(og.presets ? { presets: mergeKeyedArray(bg.presets || [], og.presets, 'id') } : {}),
        ...(og.encounterTemplates ? { encounterTemplates: mergeKeyedArray(bg.encounterTemplates || [], og.encounterTemplates, 'id') } : {}),
        ...(og.levelScaling ? { levelScaling: { ...(bg.levelScaling || {}), ...cloneValue(og.levelScaling) } } : {}),
        ...(og.exactAge ? { exactAge: { ...(bg.exactAge || {}), ...cloneValue(og.exactAge) } } : {}),
        ...(og.nameTablesByRole ? { nameTablesByRole: { ...(bg.nameTablesByRole || {}), ...cloneValue(og.nameTablesByRole) } } : {}),
        ...(og.nameTablesByKey ? { nameTablesByKey: { ...(bg.nameTablesByKey || {}), ...cloneValue(og.nameTablesByKey) } } : {}),
        ...(og.spawnEpithetsByRole ? { spawnEpithetsByRole: { ...(bg.spawnEpithetsByRole || {}), ...cloneValue(og.spawnEpithetsByRole) } } : {}),
        ...(og.spawnEpithetsByType ? { spawnEpithetsByType: { ...(bg.spawnEpithetsByType || {}), ...cloneValue(og.spawnEpithetsByType) } } : {}),
      };
      continue;
    }
    if (k === 'storyStart') {
      const bs = out.storyStart || {};
      const os = v as any;
      out.storyStart = {
        ...bs,
        ...cloneValue(os),
        ...(Array.isArray(os.scenarios)
          ? { scenarios: mergeKeyedArray(bs.scenarios || [], os.scenarios, 'id') }
          : {}),
      };
      continue;
    }
    if (k === 'observer') {
      const bo = out.observer || { trackedResources: [], extraJsonFields: {}, promptRules: [], doIntentCategories: [] };
      const oo = v as any;
      out.observer = {
        ...bo,
        ...cloneValue(oo),
        extraJsonFields: { ...(bo.extraJsonFields || {}), ...cloneValue(oo.extraJsonFields || {}) },
      };
      continue;
    }
    if (k === 'speechGag') {
      out.speechGag = { ...(out.speechGag || {}), ...cloneValue(v) };
      continue;
    }
    if (k === 'ui') {
      const bu = out.ui || {};
      const ou = v as any;
      out.ui = {
        ...bu,
        ...cloneValue(ou),
        ...(ou.sheet
          ? {
              sheet: {
                ...(bu.sheet || {}),
                ...cloneValue(ou.sheet),
                ...(ou.sheet.nameInput ? { nameInput: { ...(bu.sheet?.nameInput || {}), ...cloneValue(ou.sheet.nameInput) } } : {}),
                ...(ou.sheet.skills ? { skills: { ...(bu.sheet?.skills || {}), ...cloneValue(ou.sheet.skills) } } : {}),
              },
            }
          : {}),
      };
      continue;
    }
    if (k === 'resolution') {
      const br = out.resolution || { defaultCheckId: 'check', checks: {} };
      const or = v as any;
      out.resolution = {
        ...br,
        ...cloneValue(or),
        checks: { ...(br.checks || {}), ...cloneValue(or.checks || {}) },
        defeatConditions: or.defeatConditions
          ? mergeKeyedArray(br.defeatConditions || [], or.defeatConditions, 'id')
          : br.defeatConditions,
      };
      continue;
    }
    if (k === 'equipment') {
      const be = out.equipment || { slotGroups: [] };
      const oe = v as any;
      out.equipment = {
        ...be,
        ...cloneValue(oe),
        slotGroups: oe.slotGroups ? mergeKeyedArray(be.slotGroups || [], oe.slotGroups, 'id') : be.slotGroups,
        layers: oe.layers ? mergeKeyedArray(be.layers || [], oe.layers, 'id') : be.layers,
        ...(oe.costumeConfig ? { costumeConfig: { ...(be.costumeConfig || {}), ...cloneValue(oe.costumeConfig) } } : {}),
      };
      continue;
    }
    if (k === 'restraints') {
      const br = out.restraints || { enforceOuterLayerOcclusion: true, restraints: {} };
      const or = v as any;
      out.restraints = {
        ...br,
        ...cloneValue(or),
        restraints: { ...(br.restraints || {}), ...cloneValue(or.restraints || {}) },
      };
      continue;
    }
    if (k === 'relationships') {
      const br = out.relationships || { edgeTypes: [] };
      const or = v as any;
      out.relationships = {
        edgeTypes: mergeKeyedArray(br.edgeTypes || [], or.edgeTypes || [], 'key'),
      };
      continue;
    }
    if (k === 'anatomy') {
      const ba = out.anatomy || { biometrics: [], zones: {} };
      const oa = v as any;
      out.anatomy = {
        ...ba,
        ...cloneValue(oa),
        biometrics: mergeKeyedArray(ba.biometrics || [], oa.biometrics || [], 'key'),
        zones: { ...(ba.zones || {}), ...cloneValue(oa.zones || {}) },
      };
      continue;
    }
    if (k === 'contentCreator') {
      out[k] = cloneValue(v);
      continue;
    }
    if (k === 'context') {
      const bc = out.context || { boxPrefix: '[System:', anLines: [], memoryLines: [] };
      const oc = v as any;
      out.context = {
        ...bc,
        ...cloneValue(oc),
        anLines: oc.anLines ? cloneValue(oc.anLines) : bc.anLines,
        memoryLines: oc.memoryLines ? cloneValue(oc.memoryLines) : bc.memoryLines,
      };
      continue;
    }
    if (k === 'characterLorebook') {
      const bcl = out.characterLorebook || { enabled: false, categories: [] };
      const ocl = v as any;
      out.characterLorebook = {
        ...bcl,
        ...cloneValue(ocl),
        categories: Array.isArray(ocl.categories)
          ? mergeKeyedArray(bcl.categories || [], ocl.categories, 'id')
          : bcl.categories,
      };
      continue;
    }
    out[k] = cloneValue(v);
  }
  return out as RulesetManifest;
}

/**
 * Resolves `extends` chains (max depth 5, cycle-safe) by deep-merging by key/id.
 */
export function resolveManifestExtends(
  manifest: RulesetManifest,
  registry: Record<string, RulesetManifest> = {},
  seen: Set<string> = new Set(),
  depth = 0
): RulesetManifest {
  if (!manifest.extends) return cloneValue(manifest);
  if (depth >= 5) throw new Error(`Manifest extends depth exceeded (5) at '${manifest.id}'.`);
  if (seen.has(manifest.id)) throw new Error(`Circular manifest extends detected at '${manifest.id}'.`);
  const base = registry[manifest.extends];
  if (!base) {
    throw new Error(`Base manifest '${manifest.extends}' not found for '${manifest.id}'.`);
  }
  seen.add(manifest.id);
  const resolvedBase = resolveManifestExtends(base, registry, seen, depth + 1);
  return mergeManifestPair(resolvedBase, manifest);
}

/**
 * Applies a RulesetOverlay (custom user additions) on top of a base manifest without mutating it.
 */
export function applyManifestOverlay(
  base: RulesetManifest,
  overlay?: RulesetOverlay | null
): RulesetManifest {
  const out: any = cloneValue(base);
  if (!overlay || typeof overlay !== 'object') return out as RulesetManifest;

  for (const sec of ['items', 'facilities', 'powers', 'conditions'] as const) {
    const map = overlay[sec];
    if (map && typeof map === 'object' && !Array.isArray(map)) {
      out[sec] = { ...(out[sec] || {}), ...cloneValue(map) };
    }
  }

  if (overlay.restraints && typeof overlay.restraints === 'object' && !Array.isArray(overlay.restraints)) {
    if (!out.restraints) {
      out.restraints = { enforceOuterLayerOcclusion: true, restraints: {} };
    }
    out.restraints.restraints = {
      ...(out.restraints.restraints || {}),
      ...cloneValue(overlay.restraints),
    };
  }

  if (overlay.tableAdditions && typeof overlay.tableAdditions === 'object' && out.tables) {
    for (const [tableId, addedList] of Object.entries(overlay.tableAdditions)) {
      if (!Array.isArray(addedList) || addedList.length === 0) continue;
      const tDef = out.tables[tableId];
      if (!tDef || tDef.kind !== 'list_1d' || !Array.isArray(tDef.entries)) continue;

      const origCount = tDef.entries.length;
      const nextEntries = tDef.entries.map((e: any) => cloneValue(e));
      let maxEnd = 0;
      for (const e of nextEntries) {
        const s = String(e?.range ?? '').trim();
        const dash = s.indexOf('-');
        const endNum = dash > 0 ? Number(s.slice(dash + 1).trim()) : Number(s);
        if (Number.isFinite(endNum) && endNum > maxEnd) maxEnd = endNum;
      }
      if (maxEnd < origCount) maxEnd = origCount;

      for (const add of addedList) {
        if (!add || !add.label) continue;
        const range = add.range && String(add.range).trim() ? String(add.range).trim() : String(++maxEnd);
        const numEnd = Number(range.includes('-') ? range.split('-')[1] : range);
        if (Number.isFinite(numEnd) && numEnd > maxEnd) maxEnd = numEnd;
        const entryObj: Record<string, any> = {
          range,
          label: String(add.label),
        };
        if (add.proseCue) entryObj.proseCue = String(add.proseCue);
        if (add.appearance) entryObj.appearance = cloneValue(add.appearance);
        if (add.values) entryObj.values = cloneValue(add.values);
        if (add.subtableRef) entryObj.subtableRef = String(add.subtableRef);
        nextEntries.push(entryObj);
      }
      tDef.entries = nextEntries;

      if (typeof tDef.dice === 'string') {
        const dm = /^1?d(\d+)$/i.exec(tDef.dice.trim());
        if (dm && Number(dm[1]) === origCount && maxEnd > origCount) {
          tDef.dice = `1d${maxEnd}`;
        }
      }
    }
  }

  return out as RulesetManifest;
}

/**
 * Infers active features from populated manifest sections, respecting `modules`.
 */
export function isFeatureEnabled(manifest: RulesetManifest, featureKey: string): boolean {
  if (manifest.modules && typeof manifest.modules[featureKey] === 'boolean') {
    return Boolean(manifest.modules[featureKey]);
  }
  switch (featureKey) {
    case 'restraints':
    case 'restraintsAndEscape':
      return Boolean(manifest.restraints && Object.keys(manifest.restraints.restraints || {}).length > 0);
    case 'anatomy':
    case 'anatomicalModels':
      return Boolean(manifest.anatomy);
    case 'skills':
    case 'skillSubsystems':
      return Boolean(manifest.skills && Object.keys(manifest.skills.skills || {}).length > 0);
    case 'conditions':
      return Boolean(manifest.conditions && Object.keys(manifest.conditions).length > 0);
    case 'tables':
    case 'randomTables':
      return Boolean(manifest.tables && Object.keys(manifest.tables).length > 0);
    case 'decks':
    case 'cardDecks':
      return Boolean(manifest.decks && Object.keys(manifest.decks).length > 0);
    case 'tracks':
    case 'tracksAndClocks':
      return Boolean(manifest.tracks && manifest.tracks.length > 0);
    case 'relationships':
      return Boolean(manifest.relationships && manifest.relationships.edgeTypes.length > 0);
    case 'compositeUnits':
      return Boolean(manifest.compositeUnits && Object.keys(manifest.compositeUnits).length > 0);
    case 'safetyOverride':
      return Boolean(manifest.safetyOverride);
    case 'sceneModes':
      return Boolean(manifest.sceneModes && Object.keys(manifest.sceneModes).length > 0);
    case 'achievements':
      return Boolean(manifest.achievements && Object.keys(manifest.achievements).length > 0);
    case 'hitLocations':
      return Boolean(manifest.resolution?.hitLocations?.length || manifest.anatomy?.zones);
    case 'deathSaves':
      return Boolean(manifest.resolution?.checks?.death_save);
    default: {
      const hasFlaggedCheck = Object.values(manifest.resolution?.checks || {}).some((c) => c.moduleFlag === featureKey);
      return hasFlaggedCheck ? true : true;
    }
  }
}
