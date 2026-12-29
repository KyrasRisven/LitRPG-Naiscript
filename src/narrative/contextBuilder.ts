import { LIMITS } from '../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';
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
    lines.push({ text: `Character: ${actor.name} (Lv.${actor.level})`, priority: 950 });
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
