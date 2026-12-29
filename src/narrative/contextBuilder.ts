import { LIMITS } from '../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { computeSlotGroupPenalties } from '../engine/bodyGear.ts';
import { evalExpr } from '../expr/evaluator.ts';
import {
  getActorClassFeatures,
  getEffectiveAttributes,
  getEffectiveProfileFields,
  getRoleLabel,
} from '../manifest/rolesClasses.ts';
import { getActorComputed } from '../state/cache.ts';
import { buildCharacterAppearance } from './appearance.ts';
import { resolveAiPrompt } from './prompts.ts';
import { projectStorytellerView } from './spoilerFirewall.ts';

function packLines(lines: Array<{ text: string; priority: number }>, maxChars: number): string {
  const sorted = [...lines].filter((l) => l.text && l.text.trim()).sort((a, b) => b.priority - a.priority);
  const kept: string[] = [];
  let len = 0;
  for (const l of sorted) {
    const addLen = (kept.length > 0 ? 1 : 0) + l.text.length;
    if (len + addLen <= maxChars) {
      kept.push(l.text);
      len += addLen;
    }
  }
  return kept.join('\n');
}

export const MEMORY_BLOCK_START = '<!-- LITRPG_MEMORY_START -->';
export const MEMORY_BLOCK_END = '<!-- LITRPG_MEMORY_END -->';
export const AN_BLOCK_START = '<!-- LITRPG_AN_START -->';
export const AN_BLOCK_END = '<!-- LITRPG_AN_END -->';

/**
 * Splices a managed LitRPG block into existing NovelAI Memory/AN text without
 * overwriting any user-written notes outside the delimiter markers.
 */
export function mergeManagedContextBlock(
  existingText: string,
  newBlock: string,
  startMarker: string,
  endMarker: string
): string {
  const existing = String(existingText ?? '');
  const trimmedNew = String(newBlock ?? '').trim();
  const wrapped = trimmedNew ? `${startMarker}\n${trimmedNew}\n${endMarker}` : '';

  const sIdx = existing.indexOf(startMarker);
  const eIdx = existing.indexOf(endMarker);
  if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
    const before = existing.slice(0, sIdx).trimEnd();
    const after = existing.slice(eIdx + endMarker.length).trimStart();
    return [before, wrapped, after].filter(Boolean).join('\n\n');
  }
  if (!wrapped) return existing;
  if (!existing.trim()) return wrapped;
  return `${existing.trimEnd()}\n\n${wrapped}`;
}

export function formatSystemBox(compiled: CompiledRuleset, text: string): string {
  const prefix = compiled.manifest.context?.boxPrefix || '[System:';
  return `${prefix} ${text}]`;
}

function formatStageVal(val: any): string {
  if (Array.isArray(val)) return val.join(', ');
  return String(val ?? '');
}

export function buildMemoryBlock(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { actorId?: string } = {}
): string {
  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  const ctxCfg = compiled.manifest.context;
  const maxChars = ctxCfg?.maxMemoryChars ?? LIMITS.maxMemoryCharsDefault;
  const view = projectStorytellerView(compiled, store, { actorId });
  const computed = actor ? getActorComputed(compiled, store, actorId) : null;

  const lines: Array<{ text: string; priority: number }> = [];
  if (ctxCfg?.genreCue) {
    lines.push({ text: `Tone: ${ctxCfg.genreCue}`, priority: 1000 });
  }
  const storytellerPrompt = resolveAiPrompt(compiled, store, 'storyteller', opts);
  if (storytellerPrompt.found) {
    lines.push({ text: storytellerPrompt.systemPrompt, priority: storytellerPrompt.priority });
  }
  if (actor) {
    const roleLabel = actor.role ? `${getRoleLabel(compiled, actor.role)} · ` : '';
    const archPart = actor.archetypes?.length ? `${actor.archetypes.join(' / ')} · ` : '';
    lines.push({ text: `Character: ${actor.name} (${roleLabel}${archPart}Lv.${actor.level})`, priority: 950 });

    const f = actor.flags || {};
    const profileParts: string[] = [];
    const effProfileFields = getEffectiveProfileFields(compiled, actor);
    if (Array.isArray(effProfileFields) && effProfileFields.length > 0) {
      if (actor.traits?.length) profileParts.push(`Traits: ${actor.traits.join(', ')}`);
      for (const pf of effProfileFields) {
        const val = f[pf.key];
        if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
        profileParts.push(`${pf.label}: ${Array.isArray(val) ? val.join(', ') : String(val)}`);
      }
    } else {
      if (f.species) profileParts.push(`Species: ${f.species}`);
      if (f.background) profileParts.push(`Background: ${f.background}`);
      if (f.age !== undefined && f.age !== '') profileParts.push(`Age: ${f.age}`);
      if (actor.traits?.length) profileParts.push(`Traits: ${actor.traits.join(', ')}`);
      if (f.roots) profileParts.push(`Roots: ${f.roots}`);
      if (Array.isArray(f.colors) && f.colors.length) profileParts.push(`Colors: ${f.colors.join(', ')}`);
      if (f.stressExplosion) profileParts.push(`Explosion: ${f.stressExplosion}`);
    }
    if (profileParts.length > 0) {
      lines.push({ text: profileParts.join(' · '), priority: 900 });
    }

    const effAttrs = getEffectiveAttributes(compiled, actor);
    if (computed && effAttrs.length > 0) {
      const statParts = effAttrs.map((a) => {
        const val = computed.attr[a.key] ?? a.defaultValue;
        const m = computed.mod[a.key] ?? val;
        const lbl = a.shortLabel || a.label;
        return m !== val ? `${lbl} ${val} (${m >= 0 ? `+${m}` : m})` : `${lbl} ${val}`;
      });
      lines.push({ text: `Stats: ${statParts.join(', ')}`, priority: 890 });
    }

    const appearance = buildCharacterAppearance(compiled, store, { actorId });
    if (appearance.prose && ctxCfg?.includeAppearanceInMemory !== false) {
      lines.push({ text: `Appearance: ${appearance.prose}`, priority: 885 });
    }
    if (appearance.imageTags && ctxCfg?.includeImageTagsInMemory === true) {
      lines.push({ text: `Image Tags (NAI V5): ${appearance.imageTags}`, priority: 860 });
    }

    const loadoutParts: string[] = [];
    const clsFeatures = getActorClassFeatures(compiled, actor);
    if (clsFeatures.length > 0) {
      loadoutParts.push(`Features: ${clsFeatures.map((cf) => cf.label).join(', ')}`);
    }
    if (Array.isArray(f.powers) && f.powers.length) loadoutParts.push(`Powers: ${f.powers.join(', ')}`);
    if (Array.isArray(f.spells) && f.spells.length) loadoutParts.push(`Spells: ${f.spells.join(', ')}`);
    if (Array.isArray(f.weapons) && f.weapons.length) loadoutParts.push(`Weapons: ${f.weapons.join(', ')}`);
    const skillDefs = compiled.manifest.skills?.skills || {};
    const skillKeys = Object.keys(actor.skillState || {});
    if (skillKeys.length > 0) {
      const labels = skillKeys.map((k) => skillDefs[k]?.label || k);
      loadoutParts.push(`Skills: ${labels.join(', ')}`);
    }
    const equipped = (actor.inventory || [])
      .filter((i) => i?.equipped)
      .map((i) => String(i.name || i.key || '').trim())
      .filter(Boolean);
    if (equipped.length > 0) {
      loadoutParts.push(`Gear: ${equipped.join(', ')}`);
    }
    if (loadoutParts.length > 0) {
      lines.push({ text: loadoutParts.join(' · '), priority: 870 });
    }
  }

  // Stage -> Memory (macro theater metadata; excludes 'none' and 'an')
  const stageDef = compiled.manifest.stage;
  if (stageDef) {
    const stageParts: string[] = [];
    for (const f of stageDef.fields || []) {
      const expose = f.narrative?.exposeTo;
      if (expose === 'none' || expose === 'an') continue;
      const val = store.stage.fields[f.key];
      if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
      stageParts.push(`${f.label}=${formatStageVal(val)}`);
    }
    if (stageParts.length > 0 || store.stage.name) {
      const head = store.stage.name ? `${stageDef.label} (${store.stage.name})` : stageDef.label;
      const body = stageParts.length > 0 ? `: ${stageParts.join(' · ')}` : '';
      lines.push({ text: `${head}${body}`, priority: 850 });
    }
  }

  // World -> Memory (macro time/weather when enabled)
  if (compiled.manifest.companionSync?.exposeWthWeatherAndDate && (store.world.weather || store.world.timeMinutes > 0)) {
    lines.push({
      text: `World: Day ${store.world.day}, ${store.world.period}, Weather: ${store.world.weather}`,
      priority: 820,
    });
  }

  for (const bm of view.benchmarks) {
    lines.push({ text: bm, priority: 70 });
  }
  for (const rel of view.inSceneRelations) {
    lines.push({ text: rel.text, priority: rel.priority });
  }
  if (actor && computed) {
    const evalCtx = {
      actor,
      self: actor,
      attr: computed.attr,
      mod: computed.mod,
      derived: computed.derived,
      res: actor.res,
      resMax: actor.resMax,
      world: store.world,
      stage: store.stage,
    };
    for (const ml of ctxCfg?.memoryLines || []) {
      if (ml.when && !evalExpr(ml.when, evalCtx).value) continue;
      const val = evalExpr(ml.expr, evalCtx).value;
      lines.push({ text: `${ml.label}: ${String(val ?? '')}`, priority: ml.priority ?? 50 });
    }
  }
  return packLines(lines, maxChars);
}

export function buildAuthorNoteBlock(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { actorId?: string } = {}
): string {
  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  const ctxCfg = compiled.manifest.context;
  const maxChars = ctxCfg?.maxAnChars ?? LIMITS.maxAnCharsDefault;
  const view = projectStorytellerView(compiled, store, { actorId });
  const computed = actor ? getActorComputed(compiled, store, actorId) : null;

  const lines: Array<{ text: string; priority: number }> = [];
  // Rule 4: Safety lines/veils at maximum priority
  if (view.safetyLines.length > 0) {
    lines.push({ text: `Hard Lines (NEVER depict): ${view.safetyLines.join('; ')}`, priority: 1000 });
  }
  if (view.safetyVeils.length > 0) {
    lines.push({ text: `Veils (fade-to-black): ${view.safetyVeils.join('; ')}`, priority: 990 });
  }
  if (store.ui.primedCue?.trim()) {
    lines.push({ text: `Event: ${store.ui.primedCue.trim()}`, priority: 950 });
  }
  const anPrompt = resolveAiPrompt(compiled, store, 'author_note', opts);
  if (anPrompt.found) {
    lines.push({ text: anPrompt.systemPrompt, priority: anPrompt.priority });
  }

  // Stage fields explicitly marked exposeTo: 'an' (e.g. D&D lighting/terrain constraints)
  const stageDef = compiled.manifest.stage;
  if (stageDef) {
    for (const f of stageDef.fields || []) {
      if (f.narrative?.exposeTo !== 'an') continue;
      const val = store.stage.fields[f.key];
      if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
      lines.push({ text: `${f.label}: ${formatStageVal(val)}`, priority: f.narrative.priority ?? 75 });
    }
  }

  for (const c of view.activeConstraints) lines.push(c);
  for (const s of view.stateCues) lines.push(s);
  for (const z of view.damagedZones) lines.push(z);

  if (actor) {
    const slotPen = computeSlotGroupPenalties(compiled, store, actorId);
    if (slotPen.missingSlots.length > 0) {
      const penTag = slotPen.dieMod !== 0 ? `${slotPen.dieMod} die` : `${slotPen.resultMod} result`;
      lines.push({
        text: `Uniform/Gear Penalty (${penTag}): ${slotPen.missingSlots.map((s) => `${s.label} (${s.reason})`).join(', ')}`,
        priority: 82,
      });
    }
  }

  if (actor && computed) {
    const evalCtx = {
      actor,
      self: actor,
      attr: computed.attr,
      mod: computed.mod,
      derived: computed.derived,
      res: actor.res,
      resMax: actor.resMax,
      world: store.world,
      stage: store.stage,
    };
    for (const al of ctxCfg?.anLines || []) {
      if (al.when && !evalExpr(al.when, evalCtx).value) continue;
      const val = evalExpr(al.expr, evalCtx).value;
      lines.push({ text: `${al.label}: ${String(val ?? '')}`, priority: al.priority ?? 50 });
    }
  }
  return packLines(lines, maxChars);
}
