import type { CompiledRuleset, Rng, StoreState } from '../core/types.ts';
import { setSlotDamaged } from '../engine/bodyGear.ts';
import { applyResourceDelta } from '../engine/transactions.ts';
import { resolveAiPrompt } from './prompts.ts';

function getValidObserverSlots(compiled: CompiledRuleset): Set<string> {
  const slots = new Set<string>();
  for (const g of compiled.manifest.equipment?.slotGroups || []) {
    for (const s of g.slots || []) {
      if (s.key) slots.add(s.key);
    }
  }
  return slots;
}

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
  const extraEntries = Object.entries(obs?.extraJsonFields || {}).slice(0, maxExtras);
  const extraPromptBlock = extraEntries.length
    ? `Optional extra fields (return inside "extras"):\n${extraEntries
        .map(([k, def]) => {
          const defStr = def.default !== undefined ? `, default ${JSON.stringify(def.default)}` : '';
          return `- ${k} (${def.type}${defStr}): ${def.instruction}`;
        })
        .join('\n')}`
    : '';
  const rules = (obs?.promptRules || []).map((r) => `- ${r}`).join('\n');
  const intents = (obs?.doIntentCategories || [])
    .map((c) => `- ${c.key}: ${c.description}`)
    .join('\n');

  const condKeys = (obs?.trackConditions || []).filter((k) => compiled.conditionMap.has(k));
  const slotKeys = obs?.trackSlotDamage ? Array.from(getValidObserverSlots(compiled)) : [];
  let systemPrompt = [
    `You are a strict JSON state-delta observer for ruleset '${compiled.manifest.name}'.`,
    `Tracked resources: ${(obs?.trackedResources || []).join(', ')}.`,
    condKeys.length ? `Allowed conditions (addConditions / removeConditions): ${condKeys.join(', ')}.` : '',
    slotKeys.length ? `Allowed equipment slots (damageSlots / repairSlots): ${slotKeys.join(', ')}.` : '',
    extraPromptBlock,
    intents ? `Intent categories:\n${intents}` : '',
    rules ? `Rules:\n${rules}` : '',
    'Return ONLY valid JSON: { "actorDeltas": { "<ActorName>": { "<resource>": 0, "sourceTag": "", "addConditions": [], "removeConditions": [], "damageSlots": [], "repairSlots": [] } }, "deltas": { ... }, "intent": null, "extras": {} }.',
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

export interface ParsedActorDeltaEntry {
  deltas: Record<string, number>;
  sourceTag?: string;
  addConditions?: string[];
  removeConditions?: string[];
  damageSlots?: string[];
  repairSlots?: string[];
}

export function parseAndClampObserverJson(
  compiled: CompiledRuleset,
  _store: StoreState,
  rawJson: string
): {
  deltas: Record<string, number>;
  actorDeltas: Record<string, ParsedActorDeltaEntry>;
  extras: Record<string, any>;
  intentCheckId: string | null;
} {
  const obs = compiled.manifest.observer;
  const tracked = new Set(obs?.trackedResources || []);
  const allowedConds = new Set((obs?.trackConditions || []).filter((k) => compiled.conditionMap.has(k)));
  const allowedSlots = obs?.trackSlotDamage ? getValidObserverSlots(compiled) : new Set<string>();
  const maxDelta = typeof obs?.maxDeltaPerTurn === 'number' && obs.maxDeltaPerTurn > 0 ? obs.maxDeltaPerTurn : 999;
  const clamp = (n: number) => Math.max(-maxDelta, Math.min(maxDelta, Math.round(n)));
  const deltas: Record<string, number> = {};
  const actorDeltas: Record<string, ParsedActorDeltaEntry> = {};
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

  const filterList = (raw: any, allowed: Set<string>): string[] => {
    if (!Array.isArray(raw) || allowed.size === 0) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
      const k = String(item || '').trim();
      if (allowed.has(k) && !seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
    return out;
  };

  if (parsed.actorDeltas && typeof parsed.actorDeltas === 'object') {
    for (const [actorKey, rawEntry] of Object.entries(parsed.actorDeltas)) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const entry = rawEntry as Record<string, any>;
      const aDeltas: Record<string, number> = {};
      for (const [rk, rv] of Object.entries(entry)) {
        if (
          rk === 'sourceTag' ||
          rk === 'addConditions' ||
          rk === 'removeConditions' ||
          rk === 'damageSlots' ||
          rk === 'repairSlots' ||
          !tracked.has(rk)
        ) continue;
        const n = Number(rv);
        if (Number.isFinite(n) && Math.round(n) !== 0) {
          aDeltas[rk] = clamp(n);
        }
      }
      const addConditions = filterList(entry.addConditions, allowedConds);
      const removeConditions = filterList(entry.removeConditions, allowedConds);
      const damageSlots = filterList(entry.damageSlots, allowedSlots);
      const repairSlots = filterList(entry.repairSlots, allowedSlots);
      if (
        Object.keys(aDeltas).length > 0 ||
        addConditions.length > 0 ||
        removeConditions.length > 0 ||
        damageSlots.length > 0 ||
        repairSlots.length > 0
      ) {
        actorDeltas[actorKey] = {
          deltas: aDeltas,
          ...(typeof entry.sourceTag === 'string' && entry.sourceTag.trim()
            ? { sourceTag: entry.sourceTag.trim() }
            : {}),
          ...(addConditions.length > 0 ? { addConditions } : {}),
          ...(removeConditions.length > 0 ? { removeConditions } : {}),
          ...(damageSlots.length > 0 ? { damageSlots } : {}),
          ...(repairSlots.length > 0 ? { repairSlots } : {}),
        };
      }
    }
  }

  const maxExtras = obs?.maxExtraJsonFields ?? 8;
  const extraDefs = Object.entries(obs?.extraJsonFields || {}).slice(0, maxExtras);
  const rawExtras = parsed.extras && typeof parsed.extras === 'object' ? parsed.extras : null;
  for (const [k, def] of extraDefs) {
    const hasKey = Boolean(rawExtras && k in rawExtras);
    const rawVal = hasKey ? rawExtras![k] : undefined;
    let coerced: any = def.default;
    if (hasKey) {
      if (def.type === 'number') {
        const n = Number(rawVal);
        coerced = Number.isFinite(n) ? n : def.default;
      } else if (def.type === 'string') {
        coerced = typeof rawVal === 'string' ? rawVal : rawVal != null ? String(rawVal) : def.default;
      } else if (def.type === 'boolean') {
        if (typeof rawVal === 'boolean') coerced = rawVal;
        else if (rawVal === 'true') coerced = true;
        else if (rawVal === 'false') coerced = false;
        else coerced = def.default;
      } else if (def.type === 'string[]') {
        coerced = Array.isArray(rawVal) ? rawVal.map((x) => String(x)) : def.default;
      } else if (def.type === 'object[]') {
        coerced = Array.isArray(rawVal) ? rawVal.filter((x) => x && typeof x === 'object') : def.default;
      } else {
        coerced = rawVal;
      }
    }
    if (coerced !== undefined) {
      extras[k] = coerced;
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
  changes: string[];
  cues: string[];
  suggestedCheckId: string | null;
  summary: string;
} {
  const applied: Array<{ actorId: string; actorName: string; resource: string; delta: number }> = [];
  const changes: string[] = [];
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
        changes.push(`${target.name} ${resource} ${tx.appliedDelta >= 0 ? `+${tx.appliedDelta}` : tx.appliedDelta}`);
        cues.push(...tx.cues);
      }
      for (const ck of entry.addConditions || []) {
        if (!(target.conditions || []).some((c) => c.key === ck)) {
          if (!Array.isArray(target.conditions)) target.conditions = [];
          target.conditions.push({ key: ck });
          changes.push(`${target.name} +${ck}`);
        }
      }
      for (const ck of entry.removeConditions || []) {
        const before = (target.conditions || []).length;
        target.conditions = (target.conditions || []).filter((c) => c.key !== ck);
        if (target.conditions.length < before) {
          changes.push(`${target.name} -${ck}`);
        }
      }
      for (const sk of entry.damageSlots || []) {
        const res = setSlotDamaged(compiled, store, target.id, sk, true);
        if (res.ok) changes.push(`${target.name} damaged ${sk}`);
      }
      for (const sk of entry.repairSlots || []) {
        const res = setSlotDamaged(compiled, store, target.id, sk, false);
        if (res.ok) changes.push(`${target.name} repaired ${sk}`);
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
        changes.push(`${target.name} ${resource} ${tx.appliedDelta >= 0 ? `+${tx.appliedDelta}` : tx.appliedDelta}`);
        cues.push(...tx.cues);
      }
    }
  }

  const extraKeys = Object.keys(parsed.extras || {});
  if (extraKeys.length > 0) {
    if (!store.world.vars || typeof store.world.vars !== 'object') store.world.vars = {};
    const prevExtras =
      store.world.vars.observerExtras && typeof store.world.vars.observerExtras === 'object'
        ? store.world.vars.observerExtras
        : {};
    store.world.vars.observerExtras = { ...prevExtras, ...parsed.extras };
    const extraDefs = compiled.manifest.observer?.extraJsonFields || {};
    for (const k of extraKeys) {
      const val = parsed.extras[k];
      const defVal = extraDefs[k]?.default;
      if (JSON.stringify(val) !== JSON.stringify(defVal)) {
        changes.push(`extra ${k}=${typeof val === 'object' ? JSON.stringify(val) : String(val)}`);
      }
    }
  }

  const suggestedCheckId = parsed.intentCheckId || null;
  if (suggestedCheckId) {
    cues.push(`Suggested roll: /roll ${suggestedCheckId}`);
  }
  if (changes.length > 0) {
    store.stateRev++;
  }

  const summary = changes.length > 0
    ? `Observer: ${changes.join(', ')}${suggestedCheckId ? ` (intent: /roll ${suggestedCheckId})` : ''}`
    : suggestedCheckId
      ? `Observer: suggested roll /roll ${suggestedCheckId}`
      : 'Observer: no state changes detected.';
  return { applied, changes, cues, suggestedCheckId, summary };
}

export function createAutoStopGuard(compiled: CompiledRuleset): { inspect: (text: string) => boolean } {
  const prefix = compiled.manifest.context?.boxPrefix || '[System:';
  const configured = compiled.manifest.observer?.autoStopMarkers;
  const defaults = Array.isArray(configured) && configured.length > 0
    ? configured
    : ['\n[System:', '\n[Ding!', '\n[Level Up', '\n[Status:'];
  const markers = Array.from(new Set([`\n${prefix}`, ...defaults]));
  return {
    inspect(text: string): boolean {
      const s = String(text || '');
      return markers.some((m) => s.includes(m));
    },
  };
}
