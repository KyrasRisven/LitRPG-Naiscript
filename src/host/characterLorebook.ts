import type {
  ActorRuntimeState,
  CharacterLorebookCategoryDef,
  CompiledRuleset,
  StoreState,
} from '../core/types.ts';
import { getActorUnlockedAchievements } from '../engine/achievements.ts';
import { getItemGarmentState } from '../engine/bodyGear.ts';
import { computeSkillMod } from '../engine/tracksSocial.ts';
import { evalExpr } from '../expr/evaluator.ts';
import {
  formatProfileFieldVal,
  getActorClassFeatures,
  getEffectiveAttributes,
  getEffectiveProfileFields,
  getEffectiveResources,
  getRoleLabel,
} from '../manifest/rolesClasses.ts';
import { buildCharacterAppearance } from '../narrative/appearance.ts';
import {
  CHAR_BLOCK_END,
  CHAR_BLOCK_START,
  mergeManagedContextBlock,
} from '../narrative/contextBuilder.ts';
import { clarifyNarrativeTerm, renderPromptTemplate } from '../narrative/prompts.ts';
import { projectStorytellerView } from '../narrative/spoilerFirewall.ts';
import { getActorComputed } from '../state/cache.ts';
import { normalizeActorState } from '../state/store.ts';

export const CHAR_DATA_START = '## <!-- LITRPG_CHAR_DATA_START -->';
export const CHAR_DATA_END = '## <!-- LITRPG_CHAR_DATA_END -->';

const CHAR_META_RE = /<!--\s*LITRPG_CHAR_META\s+([^>]*?)\s*-->/;

function commentLine(text: string): string {
  return `## ${String(text ?? '').replace(/\r?\n/g, ' ').trim()}`;
}

function extractEntityId(res: any, fallback: string): string {
  if (typeof res === 'string' && res.trim()) return res;
  if (res && typeof res.id === 'string' && res.id.trim()) return res.id;
  return fallback;
}

function escapeAttr(val: string): string {
  return String(val ?? '').replace(/["\r\n<>]/g, '').trim();
}

function parseMetaAttrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of raw.matchAll(/(\w+)="([^"]*)"/g)) {
    out[m[1]] = m[2];
  }
  return out;
}

export function isCharacterEntry(entry: any): boolean {
  if (!entry || typeof entry !== 'object' || typeof entry.text !== 'string') return false;
  return entry.text.includes('LITRPG_CHAR_START') || entry.text.includes('LITRPG_CHAR_META');
}

export function parseCharacterEntry(entry: any): {
  meta: { id: string; ruleset: string; role: string };
  updatedAt: number;
  actor: Record<string, any> | null;
} | null {
  if (!isCharacterEntry(entry)) return null;
  const text = String(entry.text || '');
  const metaMatch = CHAR_META_RE.exec(text);
  const attrs = metaMatch ? parseMetaAttrs(metaMatch[1]) : {};
  let actor: Record<string, any> | null = null;
  let updatedAt = 0;

  const sIdx = text.indexOf(CHAR_DATA_START);
  const eIdx = text.indexOf(CHAR_DATA_END);
  if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
    const rawBlock = text.slice(sIdx + CHAR_DATA_START.length, eIdx);
    const cleaned = rawBlock
      .split(/\r?\n/)
      .map((line) => line.replace(/^##\s?/, ''))
      .join('')
      .trim();
    if (cleaned) {
      try {
        const parsed = JSON.parse(cleaned);
        if (parsed && typeof parsed === 'object') {
          if (parsed.actor && typeof parsed.actor === 'object') actor = parsed.actor;
          if (typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)) {
            updatedAt = parsed.updatedAt;
          }
          if (!attrs.ruleset && typeof parsed.rulesetId === 'string') attrs.ruleset = parsed.rulesetId;
          if (!attrs.id && typeof parsed.actor?.id === 'string') attrs.id = parsed.actor.id;
          if (!attrs.role && typeof parsed.actor?.role === 'string') attrs.role = parsed.actor.role;
        }
      } catch {
        actor = null;
      }
    }
  }

  if (!attrs.id && !actor?.id) return null;
  return {
    meta: {
      id: attrs.id || String(actor?.id || ''),
      ruleset: attrs.ruleset || '',
      role: attrs.role || String(actor?.role || ''),
    },
    updatedAt,
    actor,
  };
}

export function resolveActorCategoryDef(
  compiled: CompiledRuleset,
  store: StoreState,
  actor: ActorRuntimeState
): CharacterLorebookCategoryDef {
  const cfg = compiled.manifest.characterLorebook;
  const cats = Array.isArray(cfg?.categories) ? cfg!.categories : [];
  for (const cat of cats) {
    if (!cat || !cat.id || !cat.name) continue;
    if (Array.isArray(cat.roles) && cat.roles.length > 0 && !cat.roles.includes(actor.role)) {
      continue;
    }
    if (cat.when) {
      const ok = Boolean(
        evalExpr(cat.when, {
          actor,
          self: actor,
          stage: store.stage,
          world: store.world,
        }).value
      );
      if (!ok) continue;
    }
    return cat;
  }
  const fallbackCat = cats.find((c) => c?.default && c.id && c.name);
  if (fallbackCat) return fallbackCat;
  return {
    id: 'cat-litrpg-characters',
    name: cfg?.defaultCategoryName || 'Characters',
    enabled: true,
  };
}

export function buildCharacterKeys(actor: ActorRuntimeState): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  const pushKey = (k: string) => {
    const clean = k.trim();
    if (!clean) return;
    const low = clean.toLowerCase();
    if (seen.has(low)) return;
    seen.add(low);
    keys.push(clean);
  };
  pushKey(actor.name);
  const parts = actor.name.trim().split(/\s+/);
  if (parts.length > 1 && parts[0].length >= 3) {
    pushKey(parts[0]);
  }
  return keys;
}

function joinNaturalList(items: string[]): string {
  const clean = items.map((s) => s.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')}, and ${clean[clean.length - 1]}`;
}

function ensurePeriod(text: string): string {
  const t = text.trim();
  if (!t) return '';
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/**
 * Natural AI-visible character prose (strictly zero `## ` comments, zero HTML tags,
 * zero hidden curses or lock DCs, and zero aiBehaviorHint for playerControlled actors).
 */
export function buildCharacterProse(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): string {
  const actor = store.actors[actorId];
  if (!actor) return '';

  const sentences: string[] = [];
  const app = buildCharacterAppearance(compiled, store, { actorId });
  const appProse = String(app.prose || '').trim();

  if (appProse) {
    const exactAgeStart = appProse.match(/^(\d+)-year-old\b/i);
    const startsWithArticle = /^(?:a|an|the)\s+/i.test(appProse);
    const startsWithDesc = /^(?:wearing|dressed|clad|draped|small|tall|tiny|slender|lean|broad|sturdy|wiry|curvy|average|fair|pale|golden|olive|bronze|umber)\b/i.test(appProse);
    const startsWithAgeOrNoun = /^(?:child|teenager|teen|middle-aged|elderly|human|elf|half-elf|dwarf|fiend-blooded|beastkin|fae-touched|dragon-blooded|graceful|agile|luminous|man|woman|boy|girl)\b/i.test(appProse);
    if (exactAgeStart) {
      const ageNum = Number(exactAgeStart[1]);
      const firstComma = appProse.indexOf(',');
      const firstPart = firstComma > 0 ? appProse.slice(0, firstComma).trim() : appProse;
      const rest = firstComma > 0 ? appProse.slice(firstComma + 1).trim() : '';
      if (/^(\d+)-year-old$/i.test(firstPart)) {
        sentences.push(ensurePeriod(rest ? `${actor.name} is ${ageNum} years old, ${rest}` : `${actor.name} is ${ageNum} years old`));
      } else {
        const useAn =
          ageNum === 8 ||
          ageNum === 11 ||
          ageNum === 18 ||
          (ageNum >= 80 && ageNum <= 89) ||
          (ageNum >= 800 && ageNum <= 899);
        const article = useAn ? 'an' : 'a';
        sentences.push(ensurePeriod(`${actor.name} is ${article} ${appProse}`));
      }
    } else if (startsWithArticle) {
      sentences.push(ensurePeriod(`${actor.name} is ${appProse}`));
    } else if (startsWithAgeOrNoun) {
      const article = /^[aeiou]/i.test(appProse) ? 'an' : 'a';
      sentences.push(ensurePeriod(`${actor.name} is ${article} ${appProse}`));
    } else if (startsWithDesc && /^wearing\b/i.test(appProse)) {
      sentences.push(ensurePeriod(`${actor.name} is ${appProse}`));
    } else if (startsWithDesc) {
      const firstComma = appProse.indexOf(',');
      const firstPart = firstComma > 0 ? appProse.slice(0, firstComma).trim() : appProse;
      const rest = firstComma > 0 ? appProse.slice(firstComma + 1).trim() : '';
      const article = /^[aeiou]/i.test(firstPart) ? 'an' : 'a';
      sentences.push(ensurePeriod(rest ? `${actor.name} is ${article} ${firstPart} figure, ${rest}` : `${actor.name} is ${article} ${firstPart} figure`));
    } else {
      sentences.push(ensurePeriod(`${actor.name}: ${appProse}`));
    }
  } else {
    const roleLabel = actor.role ? getRoleLabel(compiled, actor.role) : '';
    const rLow = String(actor.role || '').toLowerCase();
    if (roleLabel && rLow !== 'npc' && rLow !== 'pc') {
      const article = /^[aeiou]/i.test(roleLabel) ? 'an' : 'a';
      sentences.push(ensurePeriod(`${actor.name} is ${article} ${roleLabel.toLowerCase()}`));
    } else {
      sentences.push(ensurePeriod(actor.name));
    }
  }

  if (actor.archetypes?.length) {
    const archLabel = compiled.manifest.collections?.archetypes?.label || 'Path';
    sentences.push(ensurePeriod(`${archLabel}: ${actor.archetypes.join(', ')}`));
  }

  if (compiled.featureFlags?.achievements) {
    const achCatalog = compiled.manifest.achievements || {};
    const titles = getActorUnlockedAchievements(store, actorId)
      .filter((u) => achCatalog[u.key]?.exposeTitleInMemory === true)
      .sort((a, b) => (b.unlockedAtMinutes || 0) - (a.unlockedAtMinutes || 0))
      .slice(0, 3)
      .map((u) => u.title);
    if (titles.length > 0) {
      sentences.push(ensurePeriod(`Known as ${joinNaturalList(titles)}`));
    }
  }

  const skillDefs = compiled.manifest.skills?.skills || {};
  const trainedSkillLabels = Object.entries(actor.skillState || {})
    .filter(([, st]) => (st?.pts ?? 0) > 0)
    .map(([k]) => skillDefs[k]?.label || k);
  if (trainedSkillLabels.length > 0) {
    sentences.push(ensurePeriod(`Skilled in ${joinNaturalList(trainedSkillLabels)}`));
  }

  const clsFeatures = getActorClassFeatures(compiled, actor);
  if (clsFeatures.length > 0) {
    sentences.push(ensurePeriod(`Abilities: ${joinNaturalList(clsFeatures.map((cf) => cf.label))}`));
  }

  const view = projectStorytellerView(compiled, store, { actorId });
  if (view.benchmarks.length > 0) {
    sentences.push(ensurePeriod(`Aptitudes: ${view.benchmarks.join('; ')}`));
  }

  if (actor.traits?.length) {
    const clarified = actor.traits.map((t) => clarifyNarrativeTerm(compiled, t));
    sentences.push(ensurePeriod(`Notable traits: ${joinNaturalList(clarified)}`));
  }

  const behavior = typeof actor.flags?.aiBehaviorHint === 'string' ? actor.flags.aiBehaviorHint.trim() : '';
  if (!actor.playerControlled && behavior) {
    sentences.push(ensurePeriod(behavior));
  }

  // Safety guarantee: strip any accidental comment prefix or HTML comments from AI-visible prose
  return sentences
    .filter(Boolean)
    .join(' ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^##\s*/gm, '')
    .trim();
}

/**
 * Generates strictly `## `-prefixed system lines + single-line JSON snapshot
 * so NovelAI strips every mechanical/JSON line before sending context to the AI.
 */
export function buildCharacterSystemLines(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  updatedAt = Date.now()
): string[] {
  const actor = store.actors[actorId];
  if (!actor) return [];

  const cfg = compiled.manifest.characterLorebook;
  const computed = getActorComputed(compiled, store, actorId);
  const lines: string[] = [];

  lines.push(
    commentLine(
      `<!-- LITRPG_CHAR_META id="${escapeAttr(actor.id)}" ruleset="${escapeAttr(compiled.id)}" role="${escapeAttr(actor.role)}" -->`
    )
  );

  if (cfg?.includeReadableSystemLines !== false) {
    const roleLabel = actor.role ? getRoleLabel(compiled, actor.role) : 'Character';
    const metaParts = [`Name: ${actor.name}`, `Role: ${roleLabel}`];
    if (actor.archetypes?.length) metaParts.push(`Path: ${actor.archetypes.join(' / ')}`);
    if (actor.playerControlled) metaParts.push('Player-Controlled');
    if (compiled.manifest.progression?.mode === 'xp_levels') {
      metaParts.push(`${compiled.manifest.progression?.levelLabel || 'Lv.'}${actor.level}`);
    }
    lines.push(commentLine(metaParts.join(' | ')));

    const f = actor.flags || {};
    const effProfileFields = getEffectiveProfileFields(compiled, actor);
    if (Array.isArray(effProfileFields) && effProfileFields.length > 0) {
      const profileParts: string[] = [];
      for (const pf of effProfileFields) {
        const val = f[pf.key];
        if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
        const formatted = formatProfileFieldVal(val, pf.itemLabels);
        profileParts.push(`${pf.label}: ${pf.memoryPrefix || ''}${formatted}${pf.memorySuffix || ''}`);
      }
      if (profileParts.length > 0) {
        lines.push(commentLine(`Profile: ${profileParts.join(' · ')}`));
      }
    }

    const effAttrs = getEffectiveAttributes(compiled, actor);
    if (effAttrs.length > 0) {
      const statParts = effAttrs.map((a) => {
        const val = computed.attr[a.key] ?? a.defaultValue;
        const m = computed.mod[a.key] ?? val;
        const lbl = a.shortLabel || a.label;
        return m !== val ? `${lbl} ${val} (${m >= 0 ? `+${m}` : m})` : `${lbl} ${val}`;
      });
      lines.push(commentLine(`Stats: ${statParts.join(', ')}`));
    }

    const effRes = getEffectiveResources(compiled, actor).filter((r) => r.showInHud !== false || r.kind === 'pool');
    const poolParts = effRes
      .filter((r) => actor.res[r.key] !== undefined)
      .map((r) => {
        const cur = actor.res[r.key] ?? 0;
        const max = actor.resMax[r.key] ?? 0;
        return max > 0 ? `${r.label} ${cur}/${max}` : `${r.label} ${cur}`;
      });
    if (poolParts.length > 0) {
      lines.push(commentLine(`Pools: ${poolParts.join(' · ')}`));
    }

    const skillDefs = compiled.manifest.skills?.skills || {};
    const skillParts = Object.entries(actor.skillState || {})
      .filter(([, st]) => (st?.pts ?? 0) > 0)
      .map(([k]) => {
        const modVal = computeSkillMod(compiled, store, actorId, k);
        return `${skillDefs[k]?.label || k} (${modVal >= 0 ? `+${modVal}` : modVal})`;
      });
    if (skillParts.length > 0) {
      lines.push(commentLine(`Skills: ${skillParts.join(', ')}`));
    }

    const gearParts = (actor.inventory || [])
      .filter((i) => i?.equipped)
      .map((i) => {
        const name = String(i.name || i.key || '').trim();
        if (!name) return '';
        const gs = getItemGarmentState(i);
        return gs && gs !== 'intact' ? `${name} (${gs})` : name;
      })
      .filter(Boolean);
    if (gearParts.length > 0) {
      lines.push(commentLine(`Gear: ${gearParts.join(', ')}`));
    }
  }

  lines.push(CHAR_DATA_START);
  const payload = JSON.stringify({
    schema: 1,
    rulesetId: compiled.id,
    updatedAt,
    actor,
  });
  lines.push(commentLine(payload));
  lines.push(CHAR_DATA_END);

  return lines;
}

export function buildCharacterEntryBlock(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  updatedAt = Date.now()
): string {
  const sysLines = buildCharacterSystemLines(compiled, store, actorId, updatedAt);
  const prose = buildCharacterProse(compiled, store, actorId);
  return prose ? [...sysLines, prose].join('\n') : sysLines.join('\n');
}

function buildStableSignature(
  displayName: string,
  category: string,
  keys: string[],
  enabled: boolean,
  forceActivation: boolean,
  blockWithoutTimestamp: string
): string {
  return JSON.stringify([displayName, category, keys, enabled, forceActivation, blockWithoutTimestamp]);
}

function stripTimestampFromBlock(block: string): string {
  return block.replace(/"updatedAt":\d+/, '"updatedAt":0');
}

function resolveEntryName(compiled: CompiledRuleset, actor: ActorRuntimeState): string {
  const tpl = compiled.manifest.characterLorebook?.entryNameTemplate;
  if (!tpl) return actor.name;
  const rendered = renderPromptTemplate(tpl, {
    actor: {
      name: actor.name,
      role: actor.role,
      roleLabel: getRoleLabel(compiled, actor.role),
      level: actor.level,
    },
  }).trim();
  return rendered || actor.name;
}

async function ensureCategory(
  api: any,
  catDef: CharacterLorebookCategoryDef,
  existingCats: any[]
): Promise<string> {
  const match = existingCats.find(
    (c) =>
      c?.id === catDef.id ||
      (typeof c?.name === 'string' && c.name.trim().toLowerCase() === catDef.name.trim().toLowerCase())
  );
  if (match?.id) return String(match.id);
  if (typeof api?.v1?.lorebook?.createCategory === 'function') {
    const created = await api.v1.lorebook.createCategory({
      id: catDef.id,
      name: catDef.name,
      enabled: catDef.enabled !== false,
    });
    const finalId = extractEntityId(created, catDef.id);
    existingCats.push({ id: finalId, name: catDef.name, enabled: catDef.enabled !== false });
    return finalId;
  }
  return catDef.id;
}

async function cleanupOrphanEntry(api: any, entry: any): Promise<void> {
  const lb = api?.v1?.lorebook;
  const cleaned = mergeManagedContextBlock(String(entry.text || ''), '', CHAR_BLOCK_START, CHAR_BLOCK_END).trim();
  if (!cleaned && typeof lb?.deleteEntry === 'function') {
    await lb.deleteEntry(entry.id);
    return;
  }
  if (!cleaned && typeof lb?.removeEntry === 'function') {
    await lb.removeEntry(entry.id);
    return;
  }
  if (typeof lb?.updateEntry === 'function') {
    await lb.updateEntry(entry.id, {
      text: cleaned,
      enabled: false,
      forceActivation: false,
    });
  }
}

export async function syncCharacterLorebookEntries(
  api: any,
  compiled: CompiledRuleset,
  store: StoreState,
  cacheMap: Map<string, string> = new Map()
): Promise<{ ok: boolean; syncedCount: number; fallbackToMemory: boolean }> {
  const cfg = compiled.manifest.characterLorebook;
  if (!cfg?.enabled) {
    return { ok: true, syncedCount: 0, fallbackToMemory: true };
  }
  const lb = api?.v1?.lorebook;
  if (!lb || typeof lb.entries !== 'function' || (typeof lb.createEntry !== 'function' && typeof lb.updateEntry !== 'function')) {
    return { ok: false, syncedCount: 0, fallbackToMemory: true };
  }

  try {
    const existingCats = typeof lb.categories === 'function' ? [...((await lb.categories()) || [])] : [];
    const existingEntries = [...((await lb.entries()) || [])];
    const entriesById = new Map<string, any>();
    const entriesByActorId = new Map<string, any>();

    for (const e of existingEntries) {
      if (!e || !e.id) continue;
      entriesById.set(String(e.id), e);
      const parsed = parseCharacterEntry(e);
      if (parsed && (!parsed.meta.ruleset || parsed.meta.ruleset === compiled.id)) {
        entriesByActorId.set(parsed.meta.id, e);
      }
    }

    if (!store.actorLorebookIds) store.actorLorebookIds = {};
    const liveIds = new Set<string>();
    let syncedCount = 0;

    for (const actor of Object.values(store.actors)) {
      liveIds.add(actor.id);
      const catDef = resolveActorCategoryDef(compiled, store, actor);
      const catId = await ensureCategory(api, catDef, existingCats);
      const displayName = resolveEntryName(compiled, actor);
      const keys = buildCharacterKeys(actor);
      const forceActivation = actor.inScene ? cfg.forceActivateInScene !== false : false;
      const enabled = actor.inScene ? true : cfg.keywordActivateOffstage !== false;

      const mappedId = store.actorLorebookIds[actor.id];
      const existing = (mappedId && entriesById.get(mappedId)) || entriesByActorId.get(actor.id) || null;
      const now = Date.now();
      const rawBlock = buildCharacterEntryBlock(compiled, store, actor.id, now);
      const stableSig = buildStableSignature(
        displayName,
        catId,
        keys,
        enabled,
        forceActivation,
        stripTimestampFromBlock(rawBlock)
      );

      if (existing && cacheMap.get(actor.id) === stableSig) {
        store.actorLorebookIds[actor.id] = String(existing.id);
        syncedCount++;
        continue;
      }

      const nextText = mergeManagedContextBlock(
        existing?.text || '',
        rawBlock,
        CHAR_BLOCK_START,
        CHAR_BLOCK_END
      );

      if (existing && typeof lb.updateEntry === 'function') {
        await lb.updateEntry(existing.id, {
          displayName,
          category: catId,
          keys,
          enabled,
          forceActivation,
          text: nextText,
        });
        store.actorLorebookIds[actor.id] = String(existing.id);
        cacheMap.set(actor.id, stableSig);
        syncedCount++;
      } else if (typeof lb.createEntry === 'function') {
        const newId = (typeof api?.v1?.uuid === 'function' ? api.v1.uuid() : '') || `char-${compiled.id}-${actor.id}`;
        const created = await lb.createEntry({
          id: newId,
          displayName,
          keys,
          comment: `Managed character entry for ${actor.name} (${compiled.id}).`,
          text: nextText,
          caseSensitive: false,
          searchRange: 1000,
          enabled,
          forceActivation,
          nonStoryActivatable: false,
          keyRelative: false,
          category: catId,
          loreBiasGroups: [],
        });
        const finalId = extractEntityId(created, newId);
        store.actorLorebookIds[actor.id] = finalId;
        cacheMap.set(actor.id, stableSig);
        syncedCount++;
      }
    }

    // Clean up orphaned character entries for this ruleset whose actors were removed
    for (const [actorId, entry] of entriesByActorId.entries()) {
      if (!liveIds.has(actorId)) {
        await cleanupOrphanEntry(api, entry);
        delete store.actorLorebookIds[actorId];
        cacheMap.delete(actorId);
      }
    }

    return { ok: true, syncedCount, fallbackToMemory: false };
  } catch (e: any) {
    api?.v1?.error?.('[LitRPG-Naiscript] Character Lorebook sync failed:', e?.message || e);
    return { ok: false, syncedCount: 0, fallbackToMemory: true };
  }
}

export async function hydrateActorsFromLorebook(
  api: any,
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { extendsId?: string } = {}
): Promise<{ imported: number; updated: number }> {
  if (!compiled.manifest.characterLorebook?.enabled) {
    return { imported: 0, updated: 0 };
  }
  const lb = api?.v1?.lorebook;
  if (!lb || typeof lb.entries !== 'function') {
    return { imported: 0, updated: 0 };
  }

  let imported = 0;
  let updated = 0;
  const entries = (await lb.entries()) || [];
  if (!store.actorLorebookIds) store.actorLorebookIds = {};

  for (const entry of entries) {
    const parsed = parseCharacterEntry(entry);
    if (!parsed || !parsed.actor) continue;
    const entryRuleset = parsed.meta.ruleset;
    const parentId = opts.extendsId || compiled.manifest.extends;
    if (entryRuleset && entryRuleset !== compiled.id && !(parentId && entryRuleset === parentId)) {
      continue;
    }

    const actorId = parsed.meta.id || String(parsed.actor.id || '');
    if (!actorId) continue;

    const normalized = normalizeActorState(actorId, parsed.actor);
    const existing = store.actors[actorId];
    store.actorLorebookIds[actorId] = String(entry.id || '');

    if (!existing) {
      store.actors[actorId] = normalized;
      imported++;
    } else {
      const existingTs = Number(existing.flags?._updatedAt || 0);
      if (parsed.updatedAt > existingTs) {
        store.actors[actorId] = normalized;
        updated++;
      }
    }
  }

  if (imported > 0 || updated > 0) {
    if (!store.actors[store.activeActorId]) {
      store.activeActorId = Object.keys(store.actors)[0] || '';
    }
    store.stateRev++;
  }
  return { imported, updated };
}

export async function clearManagedCharacterEntries(
  api: any,
  compiled: CompiledRuleset,
  store: StoreState
): Promise<number> {
  const lb = api?.v1?.lorebook;
  if (!lb || typeof lb.entries !== 'function') return 0;
  let count = 0;
  try {
    const entries = (await lb.entries()) || [];
    for (const entry of entries) {
      const parsed = parseCharacterEntry(entry);
      if (!parsed) continue;
      if (parsed.meta.ruleset && parsed.meta.ruleset !== compiled.id) continue;
      await cleanupOrphanEntry(api, entry);
      count++;
    }
    store.actorLorebookIds = {};
  } catch (e: any) {
    api?.v1?.error?.('[LitRPG-Naiscript] Failed to clear character Lorebook entries:', e?.message || e);
  }
  return count;
}
