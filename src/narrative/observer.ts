import type { CompiledRuleset, Rng, StoreState } from '../core/types.ts';
import { applyResourceDelta } from '../engine/transactions.ts';
import { resolveAiPrompt } from './prompts.ts';

function extractBalancedJson(raw: string): string | null {
  const s = String(raw || '').trim();
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

export function extractGenerateText(resp: any): string {
  if (typeof resp === 'string') return resp;
  if (!resp || typeof resp !== 'object') return '';
  if (typeof resp.output === 'string') return resp.output;
  const c0 = resp.choices?.[0];
  if (typeof c0?.text === 'string') return c0.text;
  if (typeof c0?.message?.content === 'string') return c0.message.content;
  if (typeof resp.text === 'string') return resp.text;
  return '';
}

export function buildObserverPrompt(
  compiled: CompiledRuleset,
  store: StoreState,
  prevContext: string,
  newPassage: string
): { systemPrompt: string; userPrompt: string } {
  const obs = compiled.manifest.observer;
  const maxExtras = obs?.maxExtraJsonFields ?? 8;
  const extraKeys = Object.keys(obs?.extraJsonFields || {}).slice(0, maxExtras);
  const rules = (obs?.promptRules || []).map((r) => `- ${r}`).join('\n');
  const intents = (obs?.doIntentCategories || [])
    .map((c) => `- ${c.key}: ${c.description}`)
    .join('\n');

  let systemPrompt = [
    `You are a strict JSON state-delta observer for ruleset '${compiled.manifest.name}'.`,
    `Tracked resources: ${(obs?.trackedResources || []).join(', ')}.`,
    extraKeys.length ? `Optional extra fields: ${extraKeys.join(', ')}.` : '',
    intents ? `Intent categories:\n${intents}` : '',
    rules ? `Rules:\n${rules}` : '',
    'Return ONLY valid JSON: { "actorDeltas": { "<ActorName>": { "<resource>": 0, "sourceTag": "" } }, "deltas": { ... }, "intent": null, "extras": {} }.',
  ]
    .filter(Boolean)
    .join('\n');

  const actor = store.actors[store.activeActorId];
  const castList = Object.values(store.actors)
    .filter((a) => a.inScene)
    .map((a) => `${a.name} (${a.role})`)
    .join(', ');
  let userPrompt = [
    actor ? `Active character: ${actor.name}` : '',
    castList ? `Cast in scene: ${castList}` : '',
    prevContext ? `Previous context:\n${prevContext}` : '',
    `New passage:\n${newPassage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const customObs = resolveAiPrompt(compiled, store, 'observer', {
    vars: { prevContext, newPassage },
  });
  if (customObs.found) {
    systemPrompt =
      customObs.mode === 'replace'
        ? customObs.systemPrompt
        : `${systemPrompt}\n\n${customObs.systemPrompt}`;
  }
  if (customObs.userPrompt) {
    userPrompt = `${customObs.userPrompt}\n\n${userPrompt}`;
  }

  return { systemPrompt, userPrompt };
}

export function parseAndClampObserverJson(
  compiled: CompiledRuleset,
  _store: StoreState,
  rawJson: string
): {
  deltas: Record<string, number>;
  actorDeltas: Record<string, { deltas: Record<string, number>; sourceTag?: string }>;
  extras: Record<string, any>;
  intentCheckId: string | null;
} {
  const obs = compiled.manifest.observer;
  const tracked = new Set(obs?.trackedResources || []);
  const maxDelta = typeof obs?.maxDeltaPerTurn === 'number' && obs.maxDeltaPerTurn > 0 ? obs.maxDeltaPerTurn : 999;
  const clamp = (n: number) => Math.max(-maxDelta, Math.min(maxDelta, Math.round(n)));
  const deltas: Record<string, number> = {};
  const actorDeltas: Record<string, { deltas: Record<string, number>; sourceTag?: string }> = {};
  const extras: Record<string, any> = {};
  let intentCheckId: string | null = null;

  let parsed: any = null;
  try {
    const jsonText = extractBalancedJson(rawJson) ?? rawJson;
    parsed = JSON.parse(jsonText);
  } catch {
    return { deltas, actorDeltas, extras, intentCheckId };
  }
  if (!parsed || typeof parsed !== 'object') return { deltas, actorDeltas, extras, intentCheckId };

  if (parsed.deltas && typeof parsed.deltas === 'object') {
    for (const [k, v] of Object.entries(parsed.deltas)) {
      if (!tracked.has(k)) continue;
      const n = Number(v);
      if (Number.isFinite(n)) {
        deltas[k] = clamp(n);
      }
    }
  }

  if (parsed.actorDeltas && typeof parsed.actorDeltas === 'object') {
    for (const [actorKey, rawEntry] of Object.entries(parsed.actorDeltas)) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const entry = rawEntry as Record<string, any>;
      const aDeltas: Record<string, number> = {};
      for (const [rk, rv] of Object.entries(entry)) {
        if (rk === 'sourceTag' || !tracked.has(rk)) continue;
        const n = Number(rv);
        if (Number.isFinite(n) && Math.round(n) !== 0) {
          aDeltas[rk] = clamp(n);
        }
      }
      if (Object.keys(aDeltas).length > 0) {
        actorDeltas[actorKey] = {
          deltas: aDeltas,
          ...(typeof entry.sourceTag === 'string' && entry.sourceTag.trim()
            ? { sourceTag: entry.sourceTag.trim() }
            : {}),
        };
      }
    }
  }

  const maxExtras = obs?.maxExtraJsonFields ?? 8;
  const allowedExtras = Object.keys(obs?.extraJsonFields || {}).slice(0, maxExtras);
  if (parsed.extras && typeof parsed.extras === 'object') {
    for (const k of allowedExtras) {
      if (k in parsed.extras) extras[k] = parsed.extras[k];
    }
  }

  if (typeof parsed.intent === 'string') {
    const cat = (obs?.doIntentCategories || []).find((c) => c.key === parsed.intent);
    if (cat?.routeToCheckId) intentCheckId = cat.routeToCheckId;
  }

  return { deltas, actorDeltas, extras, intentCheckId };
}

export function applyObserverResult(
  compiled: CompiledRuleset,
  store: StoreState,
  parsed: ReturnType<typeof parseAndClampObserverJson>,
  opts: { rng?: Rng } = {}
): {
  applied: Array<{ actorId: string; actorName: string; resource: string; delta: number }>;
  cues: string[];
  summary: string;
} {
  const applied: Array<{ actorId: string; actorName: string; resource: string; delta: number }> = [];
  const cues: string[] = [];

  const actorKeys = Object.keys(parsed.actorDeltas || {});
  if (actorKeys.length > 0) {
    const actorsList = Object.values(store.actors);
    for (const aKey of actorKeys) {
      const low = aKey.trim().toLowerCase();
      const target = actorsList.find((a) => a.id.toLowerCase() === low || a.name.toLowerCase() === low);
      if (!target) continue;
      const entry = parsed.actorDeltas[aKey];
      for (const [resource, delta] of Object.entries(entry.deltas)) {
        if (!delta) continue;
        const tx = applyResourceDelta(
          compiled,
          store,
          { targetId: target.id, resource, delta, sourceTag: entry.sourceTag || 'observer' },
          { rng: opts.rng }
        );
        applied.push({ actorId: target.id, actorName: target.name, resource, delta: tx.appliedDelta });
        cues.push(...tx.cues);
      }
    }
  } else {
    const target = store.actors[store.activeActorId];
    if (target) {
      for (const [resource, delta] of Object.entries(parsed.deltas || {})) {
        if (!delta) continue;
        const tx = applyResourceDelta(
          compiled,
          store,
          { targetId: target.id, resource, delta, sourceTag: 'observer' },
          { rng: opts.rng }
        );
        applied.push({ actorId: target.id, actorName: target.name, resource, delta: tx.appliedDelta });
        cues.push(...tx.cues);
      }
    }
  }

  const summary = applied.length > 0
    ? `Observer: ${applied.map((x) => `${x.actorName} ${x.resource} ${x.delta >= 0 ? `+${x.delta}` : x.delta}`).join(', ')}`
    : 'Observer: no state changes detected.';
  return { applied, cues, summary };
}

export function createAutoStopGuard(compiled: CompiledRuleset): { inspect: (text: string) => boolean } {
  const prefix = compiled.manifest.context?.boxPrefix || '[System:';
  const markers = Array.from(
    new Set([
      `\n${prefix}`,
      '\n[System:',
      '\n[Ding!',
      '\n[Level Up',
      '\n[Status:',
    ])
  );
  return {
    inspect(text: string): boolean {
      const s = String(text || '');
      return markers.some((m) => s.includes(m));
    },
  };
}
