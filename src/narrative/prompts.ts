import type { ActorRuntimeState, CompiledRuleset, StoreState } from '../core/types.ts';
import { computeSlotGroupPenalties } from '../engine/bodyGear.ts';
import { formatStageSummary } from '../engine/stage.ts';
import { resolveSettingsMap } from '../engine/settings.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { formatProfileFieldVal, getEffectiveProfileFields } from '../manifest/rolesClasses.ts';
import { getActorComputed } from '../state/cache.ts';
import { buildCharacterAppearance } from './appearance.ts';

export interface ResolvedAiPrompt {
  found: boolean;
  callType: string;
  mode: 'replace' | 'append';
  systemPrompt: string;
  userPrompt?: string;
  priority: number;
}

export function clarifyNarrativeTerm(compiled: CompiledRuleset, raw: string): string {
  const hints = compiled.manifest.context?.narrativeTermHints;
  if (!hints || !raw) return raw;
  const clean = String(raw).trim();
  if (!clean) return raw;
  const isEnumKey = /^[a-z0-9_]+$/.test(clean);
  if (hints[clean]) return isEnumKey ? hints[clean] : `${clean} (${hints[clean]})`;
  const low = clean.toLowerCase();
  for (const [k, v] of Object.entries(hints)) {
    if (k.toLowerCase() === low && v) return isEnumKey ? v : `${clean} (${v})`;
  }
  return clean;
}

export function summarizeActor(
  actor: ActorRuntimeState,
  compiled?: CompiledRuleset,
  store?: StoreState,
  opts: { compact?: boolean } = {}
): string {
  const compact = Boolean(opts.compact);
  const details: string[] = [];
  const hasAge = actor.flags?.age !== undefined && actor.flags?.age !== null && actor.flags?.age !== '';
  if (actor.archetypes?.length) {
    const cleanArchs = actor.archetypes.map((a) => String(a).replace(/\s*\(Age\s+[^)]+\)$/i, '').trim());
    const archStr = cleanArchs.join('/');
    details.push(hasAge ? `${archStr}, Age ${actor.flags.age}` : archStr);
  } else if (hasAge) {
    details.push(`Age: ${actor.flags.age}`);
  }
  if (actor.traits?.length) {
    const traitSlice = compact ? actor.traits.slice(0, 2) : actor.traits;
    const traitList = compiled ? traitSlice.map((t) => clarifyNarrativeTerm(compiled, t)) : traitSlice;
    const traitsLabel = compiled?.manifest.collections?.traits?.label || 'Traits';
    details.push(`${traitsLabel}: ${traitList.join(', ')}`);
  }
  if (actor.playerControlled) {
    details.push('Player-Controlled');
  } else if (typeof actor.flags?.aiBehaviorHint === 'string' && actor.flags.aiBehaviorHint.trim()) {
    details.push(`Behavior: ${actor.flags.aiBehaviorHint.trim()}`);
  }
  if (compiled && store) {
    const effPfs = getEffectiveProfileFields(compiled, actor) || [];
    for (const pf of effPfs) {
      if (!pf.includeInSummary) continue;
      const val = actor.flags?.[pf.key];
      if (val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0)) continue;
      if (compact && Array.isArray(val)) continue;
      const formatted = formatProfileFieldVal(val, pf.itemLabels);
      const wrapped = `${pf.memoryPrefix || ''}${formatted}${pf.memorySuffix || ''}`;
      details.push(`${pf.label}: ${wrapped}`);
    }
    const summaryLines = compiled.manifest.context?.inSceneSummaryLines;
    if (Array.isArray(summaryLines) && summaryLines.length > 0) {
      const computed = getActorComputed(compiled, store, actor.id);
      const condMap: Record<string, boolean> = {};
      for (const c of actor.conditions || []) condMap[c.key] = true;
      const evalCtx = {
        actor,
        self: actor,
        attr: computed.attr,
        mod: computed.mod,
        derived: computed.derived,
        res: actor.res,
        resMax: actor.resMax,
        cond: condMap,
        world: store.world,
        stage: store.stage,
        uniformPenalty: computeSlotGroupPenalties(compiled, store, actor.id).dieMod,
        slotPenaltyDie: computeSlotGroupPenalties(compiled, store, actor.id).dieMod,
        slotPenaltyResult: computeSlotGroupPenalties(compiled, store, actor.id).resultMod,
      };
      for (const sl of summaryLines) {
        if (sl.when && !evalExpr(sl.when, evalCtx).value) continue;
        const val = evalExpr(sl.expr, evalCtx).value;
        const str = val === undefined || val === null ? '' : String(val).trim();
        if (!str) continue;
        details.push(sl.label ? `${sl.label}: ${str}` : str);
      }
    }
    if (!compact) {
      const appProse = buildCharacterAppearance(compiled, store, { actorId: actor.id }).prose;
      if (appProse) details.push(`Look: ${appProse}`);
    }
  }
  return details.length > 0 ? `${actor.name} (${details.join('; ')})` : actor.name;
}

function actorView(
  actor: ActorRuntimeState,
  computed?: { attr: Record<string, number>; mod: Record<string, number>; derived: Record<string, number> },
  compiled?: CompiledRuleset,
  store?: StoreState
): Record<string, any> {
  return {
    name: actor.name,
    role: actor.role,
    playerControlled: Boolean(actor.playerControlled),
    level: actor.level,
    archetypes: actor.archetypes || [],
    traits: actor.traits || [],
    conditions: (actor.conditions || []).map((c) => c.key),
    flags: actor.flags || {},
    attr: computed?.attr || actor.attr || {},
    res: actor.res || {},
    resMax: actor.resMax || {},
    derived: computed?.derived || {},
    summary: summarizeActor(actor, compiled, store),
  };
}

function lookupPath(obj: Record<string, any>, rawPath: string): any {
  const parts = rawPath.split('.').map((p) => p.trim()).filter(Boolean);
  let cur: any = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

/**
 * Pure regex template renderer (no eval / new Function).
 * Supports `{{dot.path}}` and `{{dot.path | fallback text}}`.
 */
export function renderPromptTemplate(template: string, ctx: Record<string, any>): string {
  return String(template || '').replace(/\{\{\s*([^|}]+?)(?:\s*\|\s*([^}]*?))?\s*\}\}/g, (_m, pathExpr, fallback) => {
    const val = lookupPath(ctx, pathExpr);
    if (Array.isArray(val)) {
      return val.length > 0 ? val.join(', ') : (fallback ?? '');
    }
    if (val === undefined || val === null || val === '') {
      return fallback ?? '';
    }
    return String(val);
  });
}

export function buildPromptTemplateContext(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { actorId?: string; vars?: Record<string, any> } = {}
): Record<string, any> {
  const actorId = opts.actorId || store.activeActorId;
  const activeActor = store.actors[actorId];
  const computed = activeActor ? getActorComputed(compiled, store, actorId) : undefined;

  const roles: Record<string, Record<string, any>> = {};
  for (const rKey of Object.keys(compiled.manifest.roles || {})) {
    roles[rKey] = { exists: false, playerControlled: false, name: '', role: rKey, archetypes: [], traits: [], conditions: [], flags: {}, attr: {}, res: {}, summary: '' };
  }
  for (const a of Object.values(store.actors)) {
    if (a.role && (!roles[a.role] || !roles[a.role].exists)) {
      roles[a.role] = { exists: true, ...actorView(a, undefined, compiled, store) };
    }
  }

  const allActors = Object.values(store.actors);
  const inSceneActors = allActors.filter((a) => a.inScene);
  const playerActors = inSceneActors.filter((a) => a.playerControlled);
  const aiActors = inSceneActors.filter((a) => !a.playerControlled);
  return {
    ruleset: {
      id: compiled.id,
      name: compiled.manifest.name,
      version: compiled.manifest.version,
    },
    actor: activeActor
      ? actorView(activeActor, computed, compiled, store)
      : { name: '', role: '', playerControlled: false, level: 1, archetypes: [], traits: [], conditions: [], flags: {}, attr: {}, res: {}, resMax: {}, derived: {}, summary: '' },
    roles,
    cast: {
      playerNames: playerActors.map((a) => a.name).join(', '),
      aiNames: aiActors.map((a) => a.name).join(', '),
      otherPlayerNames: playerActors.filter((a) => a.id !== actorId).map((a) => a.name).join(', '),
      otherAiNames: aiActors.filter((a) => a.id !== actorId).map((a) => a.name).join(', '),
      playerCount: playerActors.length,
      aiCount: aiActors.length,
    },
    turns: {
      active: Boolean(store.turns?.active),
      round: store.turns?.round || 0,
    },
    stage: {
      label: compiled.manifest.stage?.label || 'Stage',
      name: store.stage.name || '',
      ownerFaction: store.stage.ownerFaction || '',
      roundScale: store.stage.roundScale || '',
      mode: store.stage.mode || '',
      modeLabel:
        (store.stage.mode && compiled.manifest.sceneModes?.[store.stage.mode]?.label) ||
        store.stage.mode ||
        '',
      fields: store.stage.fields || {},
      summary: formatStageSummary(compiled, store),
    },
    world: {
      day: store.world.day,
      month: store.world.month,
      period: store.world.period,
      isNight: store.world.isNight,
      weather: store.world.weather,
      timeMinutes: store.world.timeMinutes,
      vars: store.world.vars || {},
    },
    settings: resolveSettingsMap(compiled, store),
    party: allActors.map((a) => `${a.name} (${a.role})`).join(', '),
    inScene: inSceneActors.map((a) => a.name).join(', '),
    ...(opts.vars || {}),
  };
}

export function listAiPromptTypes(compiled: CompiledRuleset): string[] {
  return Object.keys(compiled.manifest.aiPrompts || {});
}

export function resolveAiPrompt(
  compiled: CompiledRuleset,
  store: StoreState,
  callType: string,
  opts: { actorId?: string; vars?: Record<string, any> } = {}
): ResolvedAiPrompt {
  const rawDef = compiled.manifest.aiPrompts?.[callType];
  if (!rawDef) {
    return { found: false, callType, mode: 'append', systemPrompt: '', priority: 0 };
  }
  const variants = Array.isArray(rawDef) ? rawDef : [rawDef];
  if (variants.length === 0) {
    return { found: false, callType, mode: 'append', systemPrompt: '', priority: 0 };
  }

  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  const computed = actor ? getActorComputed(compiled, store, actorId) : undefined;
  const tplCtx = buildPromptTemplateContext(compiled, store, opts);
  const evalCtx = {
    actor,
    self: actor,
    attr: computed?.attr || {},
    mod: computed?.mod || {},
    derived: computed?.derived || {},
    res: actor?.res || {},
    resMax: actor?.resMax || {},
    roles: tplCtx.roles,
    cast: tplCtx.cast,
    turns: tplCtx.turns,
    world: store.world,
    stage: store.stage,
    settings: tplCtx.settings,
  };

  for (const pDef of variants) {
    if (!pDef || typeof pDef.systemPrompt !== 'string') continue;
    if (pDef.when && !evalExpr(pDef.when, evalCtx).value) continue;

    let systemPrompt = renderPromptTemplate(pDef.systemPrompt, tplCtx).trim();
    if (!systemPrompt && pDef.fallback) systemPrompt = pDef.fallback.trim();
    if (!systemPrompt) continue;
    if (typeof pDef.maxChars === 'number' && pDef.maxChars > 0 && systemPrompt.length > pDef.maxChars) {
      systemPrompt = systemPrompt.slice(0, pDef.maxChars);
    }
    const userPrompt = pDef.userPromptTemplate
      ? renderPromptTemplate(pDef.userPromptTemplate, tplCtx).trim()
      : undefined;

    return {
      found: true,
      callType,
      mode: pDef.mode || (callType === 'observer' ? 'append' : 'replace'),
      systemPrompt,
      ...(userPrompt ? { userPrompt } : {}),
      priority: pDef.priority ?? (callType === 'storyteller' ? 980 : 940),
    };
  }

  return { found: false, callType, mode: 'append', systemPrompt: '', priority: 0 };
}
