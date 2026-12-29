import type { CompiledRuleset, RulesetManifest } from '../core/types.ts';
import { compileRuleset } from '../manifest/compiler.ts';
import { validateManifest } from '../manifest/validator.ts';

const MANIFEST_ENTRY_NAME = 'LitRPG: Ruleset Manifest';
const MANIFEST_MARKER = '##<!-- LITRPG_LB_RULESET_MANIFEST -->';
const DATA_START = '<!-- LITRPG_DATA_START -->';
const DATA_END = '<!-- LITRPG_DATA_END -->';

export function createLorebookShardReader(api: any): (entryName: string) => Promise<any> {
  return async (entryName: string) => {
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

export async function loadManifestFromLorebook(
  api: any,
  registry: Record<string, RulesetManifest> = {}
): Promise<{ ok: boolean; fallback: boolean; errors: string[]; compiled: CompiledRuleset }> {
  const defaultManifest = registry.dnd55_srd || Object.values(registry)[0];
  const fallbackResult = (errors: string[]) => ({
    ok: false,
    fallback: true,
    errors,
    compiled: compileRuleset(defaultManifest, { registry }),
  });

  if (!api?.v1?.lorebook?.entries) {
    return fallbackResult(['Lorebook API unavailable.']);
  }

  const entries = (await api.v1.lorebook.entries()) || [];
  const entry =
    entries.find((e: any) => typeof e?.text === 'string' && e.text.includes(MANIFEST_MARKER)) ||
    entries.find((e: any) => typeof e?.displayName === 'string' && e.displayName.trim() === MANIFEST_ENTRY_NAME);

  if (!entry || typeof entry.text !== 'string') {
    return fallbackResult(['No Ruleset Manifest entry found in Lorebook; using default.']);
  }

  const sIdx = entry.text.indexOf(DATA_START);
  const eIdx = entry.text.indexOf(DATA_END);
  const jsonText =
    sIdx !== -1 && eIdx !== -1 && eIdx > sIdx
      ? entry.text.slice(sIdx + DATA_START.length, eIdx).trim()
      : entry.text.trim();

  let raw: any;
  try {
    raw = JSON.parse(jsonText);
  } catch (e: any) {
    return fallbackResult([`Malformed manifest JSON: ${e?.message || String(e)}`]);
  }

  const report = validateManifest(raw, registry);
  if (!report.ok) {
    return fallbackResult(report.errors);
  }

  return {
    ok: true,
    fallback: false,
    errors: [],
    compiled: compileRuleset(raw, { registry }),
  };
}
