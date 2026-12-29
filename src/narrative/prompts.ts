import type { ActorRuntimeState, CompiledRuleset, StoreState } from '../core/types.ts';
import { formatStageSummary } from '../engine/stage.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';

export interface ResolvedAiPrompt {
  found: boolean;
  callType: string;
  mode: 'replace' | 'append';
  systemPrompt: string;
  userPrompt?: string;
  priority: number;
}

function summarizeActor(actor: ActorRuntimeState): string {
  const details: string[] = [];
  if (actor.archetypes?.length) details.push(actor.archetypes.join('/'));
  if (actor.traits?.length) details.push(`Traits: ${actor.traits.join(', ')}`);
  if (Array.isArray(actor.flags?.powers) && actor.flags.powers.length) {
    details.push(`Powers: ${actor.flags.powers.join(', ')}`);
  }
  if (actor.flags?.stressExplosion) {
    details.push(`Explosion: ${actor.flags.stressExplosion}`);
  }
  if (actor.flags?.background) {
    details.push(`Background: ${actor.flags.background}`);
  }
  if (actor.flags?.species) {
    details.push(`Species: ${actor.flags.species}`);
  }
  return details.length > 0 ? `${actor.name} (${details.join('; ')})` : actor.name;
}

function actorView(
  actor: ActorRuntimeState,
  computed?: { attr: Record<string, number>; mod: Record<string, number>; derived: Record<string, number> }
): Record<string, any> {
  return {
    name: actor.name,
    role: actor.role,
    level: actor.level,
    archetypes: actor.archetypes || [],
    traits: actor.traits || [],
    conditions: (actor.conditions || []).map((c) => c.key),
    flags: actor.flags || {},
    attr: computed?.attr || actor.attr || {},
    res: actor.res || {},
    resMax: actor.resMax || {},
    derived: computed?.derived || {},
    summary: summarizeActor(actor),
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
    roles[rKey] = { name: '', role: rKey, archetypes: [], traits: [], conditions: [], flags: {}, attr: {}, res: {}, summary: '' };
  }
  for (const a of Object.values(store.actors)) {
    if (a.role && (!roles[a.role] || !roles[a.role].name)) {
      roles[a.role] = actorView(a);
    }
  }

  const allActors = Object.values(store.actors);
  return {
    ruleset: {
      id: compiled.id,
      name: compiled.manifest.name,
      version: compiled.manifest.version,
    },
    actor: activeActor
      ? actorView(activeActor, computed)
      : { name: '', role: '', level: 1, archetypes: [], traits: [], conditions: [], flags: {}, attr: {}, res: {}, resMax: {}, derived: {}, summary: '' },
    roles,
    stage: {
      label: compiled.manifest.stage?.label || 'Stage',
      name: store.stage.name || '',
      ownerFaction: store.stage.ownerFaction || '',
      roundScale: store.stage.roundScale || '',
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
    party: allActors.map((a) => `${a.name} (${a.role})`).join(', '),
    inScene: allActors.filter((a) => a.inScene).map((a) => a.name).join(', '),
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
  const pDef = compiled.manifest.aiPrompts?.[callType];
  if (!pDef || typeof pDef.systemPrompt !== 'string') {
    return { found: false, callType, mode: 'append', systemPrompt: '', priority: 0 };
  }

  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  const computed = actor ? getActorComputed(compiled, store, actorId) : undefined;
  if (pDef.when) {
    const evalCtx = {
      actor,
      self: actor,
      attr: computed?.attr || {},
      mod: computed?.mod || {},
      derived: computed?.derived || {},
      res: actor?.res || {},
      resMax: actor?.resMax || {},
      world: store.world,
      stage: store.stage,
    };
    if (!evalExpr(pDef.when, evalCtx).value) {
      return { found: false, callType, mode: pDef.mode || 'append', systemPrompt: '', priority: 0 };
    }
  }

  const tplCtx = buildPromptTemplateContext(compiled, store, opts);
  let systemPrompt = renderPromptTemplate(pDef.systemPrompt, tplCtx).trim();
  if (!systemPrompt && pDef.fallback) systemPrompt = pDef.fallback.trim();
  if (typeof pDef.maxChars === 'number' && pDef.maxChars > 0 && systemPrompt.length > pDef.maxChars) {
    systemPrompt = systemPrompt.slice(0, pDef.maxChars);
  }
  const userPrompt = pDef.userPromptTemplate
    ? renderPromptTemplate(pDef.userPromptTemplate, tplCtx).trim()
    : undefined;

  return {
    found: Boolean(systemPrompt),
    callType,
    mode: pDef.mode || (callType === 'observer' ? 'append' : 'replace'),
    systemPrompt,
    ...(userPrompt ? { userPrompt } : {}),
    priority: pDef.priority ?? (callType === 'storyteller' ? 980 : 940),
  };
}
