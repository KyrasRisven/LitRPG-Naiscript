import type { CompiledRuleset, RulesetManifest } from '../core/types.ts';
import { compileRuleset } from '../manifest/compiler.ts';
import { validateManifest } from '../manifest/validator.ts';

const MANIFEST_ENTRY_NAME = 'LitRPG: Ruleset Manifest';
const MANIFEST_MARKER = '##<!-- LITRPG_LB_RULESET_MANIFEST -->';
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
    (e: any) => !isManifestEntry(e) && typeof e?.category === 'string' && orderMap.has(e.category)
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

export async function loadManifestFromLorebook(
  api: any,
  registry: Record<string, RulesetManifest> = {},
  opts: { selectedManifestId?: string; selectedCategoryId?: string | null } = {}
): Promise<{
  ok: boolean;
  fallback: boolean;
  errors: string[];
  compiled: CompiledRuleset;
  activeCategoryId: string | null;
  activeCategoryName: string;
  categoryChain: string[];
  discovered: DiscoveredManifest[];
  catalogs: CategoryCatalogs;
}> {
  const defaultManifest = registry.dnd55_srd || Object.values(registry)[0];
  const emptyCatalogs: CategoryCatalogs = { categoryIds: [], entries: [], byMarker: {} };
  const fallbackResult = (errors: string[], discovered: DiscoveredManifest[] = []) => ({
    ok: false,
    fallback: true,
    errors,
    compiled: compileRuleset(defaultManifest, { registry }),
    activeCategoryId: null,
    activeCategoryName: 'Built-in',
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
  if (!selected) selected = discovered[0];

  const report = validateManifest(selected.manifest, combinedRegistry);
  if (!report.ok) {
    return fallbackResult([...errors, ...report.errors], discovered);
  }

  const compiled = compileRuleset(selected.manifest, { registry: combinedRegistry });
  const categoryChain = buildCategoryChain(selected, byId);
  const catalogs = await loadCategoryCatalogs(api, compiled, categoryChain);

  return {
    ok: true,
    fallback: false,
    errors,
    compiled,
    activeCategoryId: selected.categoryId,
    activeCategoryName: selected.categoryName,
    categoryChain,
    discovered,
    catalogs,
  };
}
