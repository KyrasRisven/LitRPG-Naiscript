import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { resolveAiPrompt } from './prompts.ts';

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
    'Return ONLY valid JSON: { "deltas": { ... }, "intent": null, "extras": {} }.',
  ]
    .filter(Boolean)
    .join('\n');

  const actor = store.actors[store.activeActorId];
  let userPrompt = [
    actor ? `Active character: ${actor.name}` : '',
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
): { deltas: Record<string, number>; extras: Record<string, any>; intentCheckId: string | null } {
  const obs = compiled.manifest.observer;
  const tracked = new Set(obs?.trackedResources || []);
  const deltas: Record<string, number> = {};
  const extras: Record<string, any> = {};
  let intentCheckId: string | null = null;

  let parsed: any = null;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { deltas, extras, intentCheckId };
  }
  if (!parsed || typeof parsed !== 'object') return { deltas, extras, intentCheckId };

  if (parsed.deltas && typeof parsed.deltas === 'object') {
    for (const [k, v] of Object.entries(parsed.deltas)) {
      if (!tracked.has(k)) continue;
      const n = Number(v);
      if (Number.isFinite(n)) {
        deltas[k] = Math.max(-999, Math.min(999, Math.round(n)));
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

  return { deltas, extras, intentCheckId };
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
