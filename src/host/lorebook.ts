import type { CompiledRuleset, RulesetManifest, RulesetOverlay } from '../core/types.ts';
import { compileRuleset } from '../manifest/compiler.ts';
import { applyManifestOverlay, resolveManifestExtends } from '../manifest/merge.ts';
import { validateManifest } from '../manifest/validator.ts';
import { isCharacterEntry } from './characterLorebook.ts';

const MANIFEST_ENTRY_NAME = 'LitRPG: Ruleset Manifest';
const MANIFEST_MARKER = '##<!-- LITRPG_LB_RULESET_MANIFEST -->';
const OVERLAY_ENTRY_PREFIX = 'LitRPG: Custom Additions';
const OVERLAY_MARKER = '##<!-- LITRPG_LB_RULESET_OVERLAY -->';
const DATA_START = '<!-- LITRPG_DATA_START -->';
const DATA_END = '<!-- LITRPG_DATA_END -->';

export interface DiscoveredManifest {
  id: string;
  name: string;
  entryId: string;
  displayName: string;
  categoryId: string | null;
  categoryName: string;
  manifest: RulesetManifest;
}

export interface CategoryCatalogs {
  categoryIds: string[];
  entries: any[];
  byMarker: Record<string, any[]>;
}

function isManifestEntry(entry: any): boolean {
  if (!entry || typeof entry !== 'object') return false;
  if (typeof entry.text === 'string' && entry.text.includes(MANIFEST_MARKER)) return true;
  if (typeof entry.displayName === 'string' && entry.displayName.trim().startsWith(MANIFEST_ENTRY_NAME)) return true;
  return false;
}

export function isOverlayEntry(entry: any): boolean {
  if (!entry || typeof entry !== 'object') return false;
  if (typeof entry.text === 'string' && entry.text.includes(OVERLAY_MARKER)) return true;
  if (typeof entry.displayName === 'string' && entry.displayName.trim().startsWith(OVERLAY_ENTRY_PREFIX)) return true;
  return false;
}

export function formatOverlayEntryText(rulesetName: string, overlay: RulesetOverlay): string {
  return [
    OVERLAY_MARKER,
    `# Custom Additions Overlay (${rulesetName})`,
    DATA_START,
    JSON.stringify(overlay, null, 2),
    DATA_END,
  ].join('\n');
}

export async function discoverLorebookOverlays(
  api: any,
  categoryId: string | null,
  rulesetId: string
): Promise<{ overlay: RulesetOverlay | null; entryId: string | null; errors: string[] }> {
  const errors: string[] = [];
  if (!api?.v1?.lorebook?.entries) {
    return { overlay: null, entryId: null, errors };
  }
  const entries = (await api.v1.lorebook.entries()) || [];
  for (const entry of entries) {
    if (!isOverlayEntry(entry) || typeof entry.text !== 'string') continue;
    const entryCat = typeof entry.category === 'string' && entry.category.trim() ? entry.category.trim() : null;
    if (categoryId !== null && entryCat !== categoryId) continue;
    let parsed: any;
    try {
      parsed = JSON.parse(extractJsonPayload(entry.text));
    } catch (e: any) {
      errors.push(`Malformed overlay JSON in '${entry.displayName || entry.id}': ${e?.message || String(e)}`);
      continue;
    }
    if (parsed && typeof parsed === 'object' && parsed.targetRulesetId === rulesetId) {
      return {
        overlay: parsed as RulesetOverlay,
        entryId: String(entry.id || ''),
        errors,
      };
    }
  }
  return { overlay: null, entryId: null, errors };
}

export async function saveLorebookOverlay(
  api: any,
  opts: {
    categoryId: string | null;
    rulesetId: string;
    rulesetName: string;
    overlay: RulesetOverlay;
    existingEntryId?: string | null;
  }
): Promise<{ ok: boolean; persistedTo: 'lorebook' | 'storage_fallback'; entryId: string | null; message: string }> {
  const lb = api?.v1?.lorebook;
  const text = formatOverlayEntryText(opts.rulesetName, opts.overlay);
  if (!lb || (typeof lb.updateEntry !== 'function' && typeof lb.createEntry !== 'function')) {
    return {
      ok: true,
      persistedTo: 'storage_fallback',
      entryId: null,
      message: 'Saved to story storage (Lorebook write API unavailable).',
    };
  }
  try {
    let targetId = opts.existingEntryId || null;
    if (!targetId && typeof lb.entries === 'function') {
      const found = await discoverLorebookOverlays(api, opts.categoryId, opts.rulesetId);
      targetId = found.entryId;
    }
    if (targetId && typeof lb.updateEntry === 'function') {
      await lb.updateEntry(targetId, { text, enabled: false });
      return {
        ok: true,
        persistedTo: 'lorebook',
        entryId: targetId,
        message: `Updated Lorebook overlay (${OVERLAY_ENTRY_PREFIX} (${opts.rulesetName})).`,
      };
    }
    if (typeof lb.createEntry === 'function') {
      const newId = (typeof api?.v1?.uuid === 'function' ? api.v1.uuid() : '') || `overlay-${opts.rulesetId}`;
      const created = await lb.createEntry({
        id: newId,
        displayName: `${OVERLAY_ENTRY_PREFIX} (${opts.rulesetName})`,
        text,
        category: opts.categoryId || '',
        enabled: false,
        keys: [],
      });
      const createdId =
        typeof created === 'string' && created.trim()
          ? created
          : created && typeof created.id === 'string' && created.id.trim()
            ? created.id
            : newId;
      return {
        ok: true,
        persistedTo: 'lorebook',
        entryId: createdId,
        message: `Created Lorebook overlay (${OVERLAY_ENTRY_PREFIX} (${opts.rulesetName})).`,
      };
    }
    return {
      ok: true,
      persistedTo: 'storage_fallback',
      entryId: null,
      message: 'Saved to story storage (Lorebook createEntry unavailable).',
    };
  } catch (e: any) {
    return {
      ok: true,
      persistedTo: 'storage_fallback',
      entryId: null,
      message: `Saved to story storage (Lorebook write failed: ${e?.message || e}).`,
    };
  }
}

function extractJsonPayload(text: string): string {
  const sIdx = text.indexOf(DATA_START);
  const eIdx = text.indexOf(DATA_END);
  if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
    return text.slice(sIdx + DATA_START.length, eIdx).trim();
  }
  return text.trim();
}

function extractMarker(text: string): string | null {
  const m = /##<!--\s*(LITRPG_LB_[A-Z0-9_:]+)\s*-->/.exec(text || '');
  return m ? m[1] : null;
}

/**
 * Discovers ALL Ruleset Manifest entries across all Lorebook categories.
 * Malformed entries are recorded in `errors` without blocking discovery of valid ones.
 */
export async function discoverLorebookManifests(
  api: any
): Promise<{ manifests: DiscoveredManifest[]; errors: string[] }> {
  const manifests: DiscoveredManifest[] = [];
  const errors: string[] = [];
  if (!api?.v1?.lorebook?.entries) {
    return { manifests, errors: ['Lorebook API unavailable.'] };
  }

  const cats = typeof api.v1.lorebook.categories === 'function' ? ((await api.v1.lorebook.categories()) || []) : [];
  const catNames = new Map<string, string>();
  for (const c of cats) {
    if (c?.id && typeof c.name === 'string') catNames.set(c.id, c.name);
  }

  const entries = (await api.v1.lorebook.entries()) || [];
  for (const entry of entries) {
    if (!isManifestEntry(entry)) continue;
    if (typeof entry.text !== 'string') {
      errors.push(`Manifest entry '${entry.displayName || entry.id}' has no text.`);
      continue;
    }
    let parsed: any;
    try {
      parsed = JSON.parse(extractJsonPayload(entry.text));
    } catch (e: any) {
      errors.push(`Malformed manifest JSON in '${entry.displayName || entry.id}': ${e?.message || String(e)}`);
      continue;
    }
    if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string') {
      errors.push(`Manifest entry '${entry.displayName || entry.id}' is missing required string 'id'.`);
      continue;
    }
    const categoryId = typeof entry.category === 'string' && entry.category.trim() ? entry.category.trim() : null;
    const categoryName = categoryId ? catNames.get(categoryId) || categoryId : 'Uncategorized';
    manifests.push({
      id: parsed.id,
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : parsed.id,
      entryId: String(entry.id || entry.displayName || parsed.id),
      displayName: String(entry.displayName || MANIFEST_ENTRY_NAME),
      categoryId,
      categoryName,
      manifest: parsed as RulesetManifest,
    });
  }

  return { manifests, errors };
}

/**
 * Returns non-manifest Lorebook entries belonging strictly to `categoryIds`,
 * ordered by `categoryIds` ancestry (base first, overlay last).
 */
export async function getCategoryScopedEntries(
  api: any,
  categoryIds: string[]
): Promise<any[]> {
  if (!api?.v1?.lorebook?.entries || categoryIds.length === 0) return [];
  const all = (await api.v1.lorebook.entries()) || [];
  const orderMap = new Map<string, number>();
  categoryIds.forEach((cid, idx) => orderMap.set(cid, idx));

  const scoped = all.filter(
    (e: any) =>
      !isManifestEntry(e) &&
      !isOverlayEntry(e) &&
      !isCharacterEntry(e) &&
      typeof e?.category === 'string' &&
      orderMap.has(e.category)
  );
  scoped.sort((a: any, b: any) => (orderMap.get(a.category) ?? 0) - (orderMap.get(b.category) ?? 0));
  return scoped;
}

/**
 * Loads catalog entries strictly scoped to the provided category ancestry chain.
 */
export async function loadCategoryCatalogs(
  api: any,
  _compiled: CompiledRuleset,
  categoryChain: string[]
): Promise<CategoryCatalogs> {
  const entries = await getCategoryScopedEntries(api, categoryChain);
  const byMarker: Record<string, any[]> = {};
  for (const e of entries) {
    const marker = typeof e?.text === 'string' ? extractMarker(e.text) : null;
    if (!marker) continue;
    if (!byMarker[marker]) byMarker[marker] = [];
    byMarker[marker].push(e);
  }
  return { categoryIds: [...categoryChain], entries, byMarker };
}

/**
 * Reads a sharded table entry, preferring the active manifest's category first
 * so multiple rulesets can share identical shard names without colliding.
 */
export function createLorebookShardReader(api: any, categoryId?: string | null): (entryName: string) => Promise<any> {
  return async (entryName: string) => {
    if (categoryId && typeof api?.v1?.lorebook?.entries === 'function') {
      const list = (await api.v1.lorebook.entries()) || [];
      const scoped = list.find((e: any) => e?.displayName === entryName && e?.category === categoryId);
      if (scoped) return scoped;
    }
    if (typeof api?.v1?.lorebook?.readEntry === 'function') {
      return api.v1.lorebook.readEntry(entryName);
    }
    if (typeof api?.v1?.lorebook?.entries === 'function') {
      const list = (await api.v1.lorebook.entries()) || [];
      return list.find((e: any) => e?.displayName === entryName) || null;
    }
    return null;
  };
}

function buildCategoryChain(
  selected: DiscoveredManifest,
  byId: Map<string, DiscoveredManifest>
): string[] {
  if (!selected.categoryId) return [];
  if (selected.manifest.lorebookModeDefault === 'overwrite' || !selected.manifest.extends) {
    return [selected.categoryId];
  }
  const chain: string[] = [];
  const seen = new Set<string>();
  let cur: DiscoveredManifest | undefined = selected;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.categoryId && !chain.includes(cur.categoryId)) {
      chain.unshift(cur.categoryId);
    }
    cur = cur.manifest.extends ? byId.get(cur.manifest.extends) : undefined;
  }
  return chain;
}

function resolveLeafExpansion(
  start: DiscoveredManifest,
  discovered: DiscoveredManifest[]
): DiscoveredManifest {
  let cur = start;
  const seen = new Set<string>([cur.id]);
  for (let depth = 0; depth < 5; depth++) {
    const child = discovered.find(
      (d) => d.manifest.extends === cur.id && !seen.has(d.id)
    );
    if (!child) break;
    seen.add(child.id);
    cur = child;
  }
  return cur;
}

export async function loadManifestFromLorebook(
  api: any,
  registry: Record<string, RulesetManifest> = {},
  opts: {
    selectedManifestId?: string;
    selectedCategoryId?: string | null;
    fallbackOverlay?: RulesetOverlay | null;
    defaultManifestId?: string;
    upgradeExtendedBase?: boolean;
  } = {}
): Promise<{
  ok: boolean;
  fallback: boolean;
  errors: string[];
  compiled: CompiledRuleset;
  baseManifest: RulesetManifest;
  extendsId?: string;
  activeOverlay: RulesetOverlay | null;
  overlayEntryId: string | null;
  activeCategoryId: string | null;
  activeCategoryName: string;
  categoryChain: string[];
  discovered: DiscoveredManifest[];
  catalogs: CategoryCatalogs;
}> {
  const defaultManifest =
    (opts.defaultManifestId && registry[opts.defaultManifestId]) ||
    Object.values(registry)[0];
  const emptyCatalogs: CategoryCatalogs = { categoryIds: [], entries: [], byMarker: {} };
  const fallbackResult = (errors: string[], discovered: DiscoveredManifest[] = []) => ({
    ok: false,
    fallback: true,
    errors,
    compiled: compileRuleset(defaultManifest, { registry }),
    baseManifest: defaultManifest,
    activeOverlay: null,
    overlayEntryId: null,
    activeCategoryId: null,
    activeCategoryName: defaultManifest?.id === 'unloaded' ? 'None' : 'Built-in',
    categoryChain: [],
    discovered,
    catalogs: emptyCatalogs,
  });

  if (!api?.v1?.lorebook?.entries) {
    return fallbackResult(['Lorebook API unavailable.']);
  }

  const { manifests: discovered, errors } = await discoverLorebookManifests(api);
  if (discovered.length === 0) {
    return fallbackResult(errors.length > 0 ? errors : ['No Ruleset Manifest entry found in Lorebook; using default.'], discovered);
  }

  // Merge discovered Lorebook manifests into the extends registry so overlays can extend bases across categories.
  const combinedRegistry: Record<string, RulesetManifest> = { ...registry };
  const byId = new Map<string, DiscoveredManifest>();
  for (const d of discovered) {
    combinedRegistry[d.id] = d.manifest;
    if (!byId.has(d.id)) byId.set(d.id, d);
  }

  let selected: DiscoveredManifest | undefined;
  if (opts.selectedManifestId || opts.selectedCategoryId) {
    selected = discovered.find(
      (d) =>
        (!opts.selectedManifestId || d.id === opts.selectedManifestId) &&
        (!opts.selectedCategoryId || d.categoryId === opts.selectedCategoryId)
    );
  }
  if (selected && opts.upgradeExtendedBase) {
    selected = resolveLeafExpansion(selected, discovered);
  }
  if (!selected) {
    selected = resolveLeafExpansion(discovered[0], discovered);
  }

  const report = validateManifest(selected.manifest, combinedRegistry);
  if (!report.ok) {
    return fallbackResult([...errors, ...report.errors], discovered);
  }

  const baseManifest = resolveManifestExtends(selected.manifest, combinedRegistry);
  const ovRes = await discoverLorebookOverlays(api, selected.categoryId, baseManifest.id);
  const activeOverlay = ovRes.overlay || opts.fallbackOverlay || null;
  const mergedManifest = activeOverlay ? applyManifestOverlay(baseManifest, activeOverlay) : baseManifest;
  const mergedReport = activeOverlay ? validateManifest(mergedManifest, combinedRegistry) : report;
  const finalManifest = mergedReport.ok ? mergedManifest : baseManifest;
  const compiled = compileRuleset(finalManifest, { registry: combinedRegistry });
  const categoryChain = buildCategoryChain(selected, byId);
  const catalogs = await loadCategoryCatalogs(api, compiled, categoryChain);

  return {
    ok: true,
    fallback: false,
    errors: [...errors, ...ovRes.errors, ...(mergedReport.ok ? [] : mergedReport.errors)],
    compiled,
    baseManifest,
    ...(selected.manifest.extends ? { extendsId: selected.manifest.extends } : {}),
    activeOverlay: mergedReport.ok ? activeOverlay : null,
    overlayEntryId: ovRes.entryId,
    activeCategoryId: selected.categoryId,
    activeCategoryName: selected.categoryName,
    categoryChain,
    discovered,
    catalogs,
  };
}
