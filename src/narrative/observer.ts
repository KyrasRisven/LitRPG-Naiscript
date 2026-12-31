import type { CompiledRuleset, GarmentState, Rng, StoreState, SuggestedHostileGroup } from '../core/types.ts';
import { getEligibleAchievements, unlockAchievement } from '../engine/achievements.ts';
import { planNarrativeHostiles, spawnNarrativeHostiles } from '../engine/actorGenerator.ts';
import { GARMENT_STATES, setSlotDamaged, setSlotGarmentState } from '../engine/bodyGear.ts';
import { executeHookActions } from '../engine/hooks.ts';
import { formatStageSummary, getActiveSceneMode, setSceneMode, setStageField, setStageName } from '../engine/stage.ts';
import { buildSettingsEvalContext, evalConditionFlag, resolveSettingsMap } from '../engine/settings.ts';
import { deltaRelationshipEdge, tickTrack } from '../engine/tracksSocial.ts';
import { applyResourceDelta } from '../engine/transactions.ts';
import { resolveAiPrompt } from './prompts.ts';

export interface EffectiveObserverConfig {
  enabled: boolean;
  trackedResources: string[];
  trackConditions: string[];
  trackSlotDamage: boolean;
  trackClothingState: boolean;
  trackAchievements: boolean;
  maxAchievementCandidates: number;
  requireAchievementEvidence: boolean;
  trackRelationships: string[];
  trackedTracks: string[];
  maxDeltaPerTurn: number;
  maxRelationshipDeltaPerTurn: number;
  maxTrackDeltaPerTurn: number;
  suggestSceneMode: boolean;
  autoSwitchMode: boolean;
  suggestNewNpcs: boolean;
  trackStage: boolean;
  autoApplyStage: boolean;
  trackStageFields: string[];
  dedupeDeterministicEvents: boolean;
  promptRules: string[];
}

export function resolveEffectiveObserverConfig(
  compiled: CompiledRuleset,
  store: StoreState
): EffectiveObserverConfig {
  const obs = compiled.manifest.observer;
  const activeMode = getActiveSceneMode(compiled, store);
  const modeObs = activeMode?.def.observer;
  const evalCtx = buildSettingsEvalContext(compiled, store);

  const baseResources = modeObs?.trackedResources ?? obs?.trackedResources ?? [];
  const suppressDmg = modeObs?.suppressDamagePoolDeltas !== undefined
    ? evalConditionFlag(modeObs.suppressDamagePoolDeltas, evalCtx, false)
    : false;
  const trackedResources = suppressDmg
    ? baseResources.filter((key) => {
        const rDef = (compiled.manifest.resources || []).find((r) => r.key === key);
        return !(rDef?.isDamagePool === true);
      })
    : [...baseResources];

  const maxDeltaRaw = modeObs?.maxDeltaPerTurn ?? obs?.maxDeltaPerTurn;
  const maxRelRaw = modeObs?.maxRelationshipDeltaPerTurn ?? obs?.maxRelationshipDeltaPerTurn;
  const maxTrackRaw = modeObs?.maxTrackDeltaPerTurn ?? obs?.maxTrackDeltaPerTurn;
  const maxAchRaw = modeObs?.maxAchievementCandidates ?? obs?.maxAchievementCandidates;
  const stageFieldDefs = compiled.manifest.stage?.fields || [];
  const configuredStageFields = modeObs?.trackStageFields ?? obs?.trackStageFields;
  const trackStageFields = Array.isArray(configuredStageFields)
    ? configuredStageFields.filter((k) => stageFieldDefs.some((f) => f.key === k))
    : stageFieldDefs
        .filter((f) => f.kind === 'enum' || f.kind === 'string' || f.kind === 'number')
        .map((f) => f.key);

  const enabledFlag = modeObs?.enabled;
  const slotDmgFlag = modeObs?.trackSlotDamage !== undefined ? modeObs.trackSlotDamage : obs?.trackSlotDamage;
  const clothFlag = modeObs?.trackClothingState !== undefined ? modeObs.trackClothingState : obs?.trackClothingState;
  const achFlag = modeObs?.trackAchievements !== undefined ? modeObs.trackAchievements : obs?.trackAchievements;
  const suggestModeFlag = modeObs?.suggestSceneMode !== undefined ? modeObs.suggestSceneMode : obs?.suggestSceneMode;
  const autoModeFlag = modeObs?.autoSwitchMode !== undefined ? modeObs.autoSwitchMode : obs?.autoSwitchMode;
  const newNpcFlag = modeObs?.suggestNewNpcs !== undefined ? modeObs.suggestNewNpcs : obs?.suggestNewNpcs;
  const trackStageFlag = modeObs?.trackStage !== undefined ? modeObs.trackStage : obs?.trackStage;
  const autoApplyStageFlag = modeObs?.autoApplyStage !== undefined ? modeObs.autoApplyStage : obs?.autoApplyStage;

  return {
    enabled: evalConditionFlag(enabledFlag, evalCtx, true),
    trackedResources,
    trackConditions: [...(modeObs?.trackConditions ?? obs?.trackConditions ?? [])],
    trackSlotDamage: evalConditionFlag(slotDmgFlag, evalCtx, false),
    trackClothingState: evalConditionFlag(clothFlag, evalCtx, false),
    trackAchievements:
      Boolean(compiled.featureFlags?.achievements) &&
      evalConditionFlag(achFlag, evalCtx, true),
    maxAchievementCandidates: typeof maxAchRaw === 'number' && maxAchRaw > 0 ? Math.floor(maxAchRaw) : 8,
    requireAchievementEvidence: modeObs?.requireAchievementEvidence ?? Boolean(obs?.requireAchievementEvidence),
    trackRelationships:
      compiled.featureFlags?.relationships !== false
        ? [...(modeObs?.trackRelationships ?? obs?.trackRelationships ?? [])]
        : [],
    trackedTracks:
      compiled.featureFlags?.tracks !== false
        ? [...(modeObs?.trackedTracks ?? obs?.trackedTracks ?? [])]
        : [],
    maxDeltaPerTurn: typeof maxDeltaRaw === 'number' && maxDeltaRaw > 0 ? maxDeltaRaw : 999,
    maxRelationshipDeltaPerTurn: typeof maxRelRaw === 'number' && maxRelRaw > 0 ? maxRelRaw : 2,
    maxTrackDeltaPerTurn: typeof maxTrackRaw === 'number' && maxTrackRaw > 0 ? maxTrackRaw : 2,
    suggestSceneMode:
      Boolean(compiled.featureFlags?.sceneModes) &&
      evalConditionFlag(suggestModeFlag, evalCtx, false),
    autoSwitchMode:
      Boolean(compiled.featureFlags?.sceneModes) &&
      evalConditionFlag(autoModeFlag, evalCtx, false),
    suggestNewNpcs: evalConditionFlag(newNpcFlag, evalCtx, false),
    trackStage: Boolean(compiled.manifest.stage) && evalConditionFlag(trackStageFlag, evalCtx, false),
    autoApplyStage: Boolean(compiled.manifest.stage) && (
      autoApplyStageFlag !== undefined
        ? evalConditionFlag(autoApplyStageFlag, evalCtx, false)
        : Boolean(evalCtx.settings.autoApplyStage)
    ),
    trackStageFields,
    dedupeDeterministicEvents: obs?.dedupeDeterministicEvents !== false,
    promptRules: [...(obs?.promptRules || []), ...(modeObs?.promptRules || [])],
  };
}

export interface ParsedStageChange {
  name?: string;
  fields?: Record<string, any>;
}

function buildStageFieldSchemaLines(compiled: CompiledRuleset, allowedKeys: string[]): string[] {
  const allowed = new Set(allowedKeys);
  const out: string[] = [];
  for (const f of compiled.manifest.stage?.fields || []) {
    if (!allowed.has(f.key)) continue;
    if (f.kind === 'enum' && Array.isArray(f.options) && f.options.length > 0) {
      out.push(`  - ${f.key}: ${f.options.join('|')}`);
    } else if (f.kind === 'number') {
      out.push(`  - ${f.key}: number`);
    } else if (f.kind === 'string') {
      out.push(`  - ${f.key}: short string`);
    }
  }
  return out;
}

export function sanitizeStageChange(
  compiled: CompiledRuleset,
  store: StoreState,
  rawStageChange: any,
  allowedFieldKeys?: string[]
): ParsedStageChange | null {
  if (!compiled.manifest.stage || !rawStageChange || typeof rawStageChange !== 'object' || Array.isArray(rawStageChange)) {
    return null;
  }
  const fieldDefs = compiled.manifest.stage.fields || [];
  const allowed = allowedFieldKeys
    ? new Set(allowedFieldKeys)
    : new Set(fieldDefs.filter((f) => f.kind === 'enum' || f.kind === 'string' || f.kind === 'number').map((f) => f.key));
  const out: ParsedStageChange = {};

  if (typeof rawStageChange.name === 'string') {
    const cleanName = rawStageChange.name.trim().replace(/[\r\n]+/g, ' ').slice(0, 60);
    if (
      cleanName.length >= 2 &&
      cleanName.toLowerCase() !== String(store.stage.name || '').trim().toLowerCase()
    ) {
      out.name = cleanName;
    }
  }

  if (rawStageChange.fields && typeof rawStageChange.fields === 'object' && !Array.isArray(rawStageChange.fields)) {
    const cleanedFields: Record<string, any> = {};
    for (const [k, rawVal] of Object.entries(rawStageChange.fields)) {
      if (!allowed.has(k)) continue;
      const fDef = fieldDefs.find((f) => f.key === k);
      if (!fDef) continue;
      if (fDef.kind === 'enum' && Array.isArray(fDef.options)) {
        const q = String(rawVal ?? '').trim().toLowerCase();
        const match = fDef.options.find((o) => o.toLowerCase() === q);
        if (match && match !== store.stage.fields?.[k]) {
          cleanedFields[k] = match;
        }
      } else if (fDef.kind === 'string') {
        const s = String(rawVal ?? '').trim().replace(/[\r\n]+/g, ' ').slice(0, 80);
        if (s && s !== String(store.stage.fields?.[k] ?? '')) {
          cleanedFields[k] = s;
        }
      } else if (fDef.kind === 'number') {
        const n = Number(rawVal);
        if (Number.isFinite(n) && n !== store.stage.fields?.[k]) {
          cleanedFields[k] = n;
        }
      }
    }
    if (Object.keys(cleanedFields).length > 0) {
      out.fields = cleanedFields;
    }
  }

  return out.name || out.fields ? out : null;
}

export function buildStageExtractPrompt(
  compiled: CompiledRuleset,
  store: StoreState,
  storyExcerpt: string
): { systemPrompt: string; userPrompt: string } {
  const eff = resolveEffectiveObserverConfig(compiled, store);
  const fieldLines = buildStageFieldSchemaLines(compiled, eff.trackStageFields);
  const systemPrompt = [
    `Extract the protagonist's current location/setting for ruleset '${compiled.manifest.name}'.`,
    `Return ONLY valid JSON: { "stageChange": { "name": "<Location Name>", "fields": { ... } } } (or { "stageChange": null } if unclear).`,
    fieldLines.length ? `Allowed fields:\n${fieldLines.join('\n')}` : '',
    'Only include enum values listed above. Never invent unrelated locations.',
  ]
    .filter(Boolean)
    .join('\n');
  const userPrompt = [
    `Current stage: ${formatStageSummary(compiled, store)}`,
    `Recent story:\n${storyExcerpt}`,
  ].join('\n\n');
  return { systemPrompt, userPrompt };
}

function getValidObserverSlots(compiled: CompiledRuleset): Set<string> {
  const slots = new Set<string>();
  for (const g of compiled.manifest.equipment?.slotGroups || []) {
    for (const s of g.slots || []) {
      if (s.key) slots.add(s.key);
    }
  }
  return slots;
}

function getValidClothingSlots(compiled: CompiledRuleset, store: StoreState): Set<string> {
  const slots = getValidObserverSlots(compiled);
  for (const a of Object.values(store.actors)) {
    if (!a.inScene) continue;
    for (const item of a.inventory || []) {
      if (typeof item?.slot === 'string' && item.slot.trim()) slots.add(item.slot.trim());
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
  const eff = resolveEffectiveObserverConfig(compiled, store);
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
  const rules = eff.promptRules.map((r) => `- ${r}`).join('\n');
  const intents = (obs?.doIntentCategories || [])
    .map((c) => `- ${c.key}: ${c.description}`)
    .join('\n');

  const condKeys = eff.trackConditions.filter((k) => compiled.conditionMap.has(k));
  const slotKeys = eff.trackSlotDamage ? Array.from(getValidObserverSlots(compiled)) : [];
  const clothingSlots = eff.trackClothingState ? Array.from(getValidClothingSlots(compiled, store)) : [];
  const validRelEdges = new Set((compiled.manifest.relationships?.edgeTypes || []).map((e) => e.key));
  const relKeys = eff.trackRelationships.filter((k) => validRelEdges.has(k));
  const validTracks = new Set((compiled.manifest.tracks || []).map((t) => t.key));
  const trackKeys = eff.trackedTracks.filter((k) => validTracks.has(k));
  const modeKeys = eff.suggestSceneMode ? Object.keys(compiled.manifest.sceneModes || {}) : [];
  const curModeKey = store.stage.mode || '';
  const achCandidates = eff.trackAchievements
    ? getEligibleAchievements(compiled, store, {
        aiOnly: true,
        maxCandidates: eff.maxAchievementCandidates,
      })
    : [];

  const schemaFields = [
    '"actorDeltas": { "<ActorName>": { "<resource>": 0, "sourceTag": "", "addConditions": [], "removeConditions": [], "damageSlots": [], "repairSlots": [] } }',
    '"deltas": { ... }',
    '"intent": null',
    '"extras": {}',
  ];
  if (relKeys.length > 0) {
    schemaFields.push('"relationshipDeltas": [{ "from": "<ActorName>", "to": "<ActorName>", "edgeType": "<edgeKey>", "delta": 0 }]');
  }
  if (trackKeys.length > 0) {
    schemaFields.push('"trackDeltas": { "<trackKey>": 0 }');
  }
  if (modeKeys.length > 0) {
    schemaFields.push('"suggestedMode": null');
  }
  if (clothingSlots.length > 0) {
    schemaFields.push('"clothingChanges": [{ "actor": "<ActorName>", "slot": "<slotKey>", "state": "intact|disheveled|shifted|removed" }]');
  }
  if (achCandidates.length > 0) {
    schemaFields.push('"unlockAchievements": [{ "key": "<achievementKey>", "evidence": "<short passage justification>" }]');
  }
  if (eff.suggestNewNpcs) {
    schemaFields.push('"newNpc": null');
    schemaFields.push('"newHostiles": []');
  }
  const stageFieldLines = eff.trackStage ? buildStageFieldSchemaLines(compiled, eff.trackStageFields) : [];
  if (eff.trackStage) {
    schemaFields.push('"stageChange": null');
  }
  const roleKeysForNpc = Object.keys(compiled.manifest.roles || {});

  let systemPrompt = [
    `You are a strict JSON state-delta observer for ruleset '${compiled.manifest.name}'.`,
    `Tracked resources: ${eff.trackedResources.join(', ')}.`,
    condKeys.length ? `Allowed conditions (addConditions / removeConditions): ${condKeys.join(', ')}.` : '',
    slotKeys.length ? `Allowed equipment slots (damageSlots / repairSlots): ${slotKeys.join(', ')}.` : '',
    clothingSlots.length ? `Allowed clothing slots (clothingChanges; states: ${GARMENT_STATES.join(', ')}): ${clothingSlots.join(', ')}.` : '',
    relKeys.length ? `Allowed relationship edge types (relationshipDeltas, max ±${eff.maxRelationshipDeltaPerTurn}): ${relKeys.join(', ')}.` : '',
    trackKeys.length ? `Allowed tracks (trackDeltas, max ±${eff.maxTrackDeltaPerTurn}): ${trackKeys.join(', ')}.` : '',
    modeKeys.length ? `Allowed scene modes (suggestedMode, current '${curModeKey}'): ${modeKeys.join(', ')}.` : '',
    eff.trackStage
      ? `Stage/location detection (stageChange): If the active character clearly enters a DIFFERENT named/distinct location or the ambient setting materially changes, return { "name": "<Location Name>", "fields": { ... } }; otherwise null.${stageFieldLines.length ? `\nAllowed stage fields:\n${stageFieldLines.join('\n')}` : ''}`
      : '',
    eff.suggestNewNpcs
      ? `New NPC detection (newNpc): If a brand-new peaceful/neutral named character actively interacts in the new passage and is NOT already in Cast in scene, return { "name": "<Name>", "role": "<roleKey>", "concept": "<brief 1-sentence description>" }; otherwise null (report active attackers in newHostiles instead).${roleKeysForNpc.length ? ` Allowed roles: ${roleKeysForNpc.join(', ')}.` : ''}`
      : '',
    eff.suggestNewNpcs
      ? `Hostile encounter detection (newHostiles): ONLY if brand-new hostile creatures or attackers physically confront, threaten, or attack the party in the new passage (NOT already in Cast in scene; ignore rumors, distant sightings, memories, or peaceful crowds), return [{ "name": "<singular name>", "type": "<creature/archetype keyword>", "count": 1, "threat": "minion|standard|elite|boss", "concept": "<brief 1-sentence note>" }]; otherwise []. Never invent hostiles not explicitly confronting the party.`
      : '',
    achCandidates.length
      ? `Eligible achievements (unlock ONLY if clearly achieved in the new passage; return key and brief evidence):\n${achCandidates
          .map(({ def }) => `- ${def.key} ("${def.title}"): ${def.criteria}`)
          .join('\n')}`
      : '',
    extraPromptBlock,
    intents ? `Intent categories:\n${intents}` : '',
    rules ? `Rules:\n${rules}` : '',
    `Return ONLY valid JSON: { ${schemaFields.join(', ')} }.`,
  ]
    .filter(Boolean)
    .join('\n');

  const actor = store.actors[store.activeActorId];
  const castList = Object.values(store.actors)
    .filter((a) => a.inScene)
    .map((a) => `${a.name} (${a.role})`)
    .join(', ');
  const recentDet = eff.dedupeDeterministicEvents ? (store.ui.recentDeterministicEvents || []) : [];
  const dedupeLine = recentDet.length > 0
    ? `Already applied by engine this turn (do NOT re-apply these deltas): ${recentDet.map((e) => e.summary).join('; ')}.`
    : '';
  let userPrompt = [
    actor ? `Active character: ${actor.name}` : '',
    eff.trackStage && compiled.manifest.stage ? `Current stage: ${formatStageSummary(compiled, store)}` : '',
    castList ? `Cast in scene: ${castList}` : '',
    dedupeLine,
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

export interface ParsedRelationshipDelta {
  from: string;
  to: string;
  edgeType: string;
  delta: number;
}

export interface ParsedClothingChange {
  actor: string;
  slot: string;
  state: GarmentState;
}

export interface ParsedAchievementUnlock {
  key: string;
  evidence?: string;
}

export function parseAndClampObserverJson(
  compiled: CompiledRuleset,
  store: StoreState,
  rawJson: string
): {
  deltas: Record<string, number>;
  actorDeltas: Record<string, ParsedActorDeltaEntry>;
  relationshipDeltas: ParsedRelationshipDelta[];
  trackDeltas: Record<string, number>;
  clothingChanges: ParsedClothingChange[];
  unlockAchievements: ParsedAchievementUnlock[];
  suggestedMode: string | null;
  suggestedNpc: { name: string; role?: string; concept?: string } | null;
  newHostiles: Array<{ name: string; type?: string; count: number; threat?: string; concept?: string }>;
  stageChange: ParsedStageChange | null;
  extras: Record<string, any>;
  intentCheckId: string | null;
} {
  const obs = compiled.manifest.observer;
  const eff = resolveEffectiveObserverConfig(compiled, store);
  const tracked = new Set(eff.trackedResources);
  const allowedConds = new Set(eff.trackConditions.filter((k) => compiled.conditionMap.has(k)));
  const allowedSlots = eff.trackSlotDamage ? getValidObserverSlots(compiled) : new Set<string>();
  const allowedClothingSlots = eff.trackClothingState ? getValidClothingSlots(compiled, store) : new Set<string>();
  const validRelEdges = new Set((compiled.manifest.relationships?.edgeTypes || []).map((e) => e.key));
  const allowedRelEdges = new Set(eff.trackRelationships.filter((k) => validRelEdges.has(k)));
  const validTracks = new Set((compiled.manifest.tracks || []).map((t) => t.key));
  const allowedTracks = new Set(eff.trackedTracks.filter((k) => validTracks.has(k)));
  const maxDelta = eff.maxDeltaPerTurn;
  const maxRelDelta = eff.maxRelationshipDeltaPerTurn;
  const maxTrackDelta = eff.maxTrackDeltaPerTurn;
  const clamp = (n: number) => Math.max(-maxDelta, Math.min(maxDelta, Math.round(n)));
  const clampRel = (n: number) => Math.max(-maxRelDelta, Math.min(maxRelDelta, Math.round(n)));
  const clampTrack = (n: number) => Math.max(-maxTrackDelta, Math.min(maxTrackDelta, Math.round(n)));
  const deltas: Record<string, number> = {};
  const actorDeltas: Record<string, ParsedActorDeltaEntry> = {};
  const relationshipDeltas: ParsedRelationshipDelta[] = [];
  const trackDeltas: Record<string, number> = {};
  const clothingChanges: ParsedClothingChange[] = [];
  const unlockAchievements: ParsedAchievementUnlock[] = [];
  let suggestedMode: string | null = null;
  let suggestedNpc: { name: string; role?: string; concept?: string } | null = null;
  const newHostiles: Array<{ name: string; type?: string; count: number; threat?: string; concept?: string }> = [];
  let stageChange: ParsedStageChange | null = null;
  const extras: Record<string, any> = {};
  let intentCheckId: string | null = null;

  let parsed: any = null;
  try {
    const jsonText = extractBalancedJson(rawJson) ?? rawJson;
    parsed = JSON.parse(jsonText);
  } catch {
    return { deltas, actorDeltas, relationshipDeltas, trackDeltas, clothingChanges, unlockAchievements, suggestedMode, suggestedNpc, newHostiles, stageChange, extras, intentCheckId };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { deltas, actorDeltas, relationshipDeltas, trackDeltas, clothingChanges, unlockAchievements, suggestedMode, suggestedNpc, newHostiles, stageChange, extras, intentCheckId };
  }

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

  if (Array.isArray(parsed.relationshipDeltas) && allowedRelEdges.size > 0) {
    for (const rawEntry of parsed.relationshipDeltas) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const from = String(rawEntry.from || '').trim();
      const to = String(rawEntry.to || '').trim();
      const edgeType = String(rawEntry.edgeType || '').trim();
      const deltaNum = Number(rawEntry.delta);
      if (!from || !to || from.toLowerCase() === to.toLowerCase()) continue;
      if (!allowedRelEdges.has(edgeType)) continue;
      if (!Number.isFinite(deltaNum)) continue;
      const d = clampRel(deltaNum);
      if (d === 0) continue;
      relationshipDeltas.push({ from, to, edgeType, delta: d });
    }
  }

  if (parsed.trackDeltas && typeof parsed.trackDeltas === 'object' && allowedTracks.size > 0) {
    for (const [tk, rv] of Object.entries(parsed.trackDeltas)) {
      if (!allowedTracks.has(tk)) continue;
      const n = Number(rv);
      if (!Number.isFinite(n)) continue;
      const d = clampTrack(n);
      if (d !== 0) trackDeltas[tk] = d;
    }
  }

  if (Array.isArray(parsed.clothingChanges) && allowedClothingSlots.size > 0) {
    for (const rawEntry of parsed.clothingChanges) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const actorRef = String(rawEntry.actor || '').trim();
      const slot = String(rawEntry.slot || '').trim();
      const state = String(rawEntry.state || '').trim().toLowerCase() as GarmentState;
      if (!actorRef || !allowedClothingSlots.has(slot)) continue;
      if (!GARMENT_STATES.includes(state)) continue;
      clothingChanges.push({ actor: actorRef, slot, state });
    }
  }

  if (eff.trackAchievements && Array.isArray(parsed.unlockAchievements)) {
    const allowedAchKeys = new Set(
      getEligibleAchievements(compiled, store, { aiOnly: true }).map((x) => x.def.key)
    );
    const seenAch = new Set<string>();
    for (const rawItem of parsed.unlockAchievements) {
      const key =
        typeof rawItem === 'string'
          ? rawItem.trim()
          : rawItem && typeof rawItem === 'object'
            ? String(rawItem.key || '').trim()
            : '';
      if (!key || seenAch.has(key) || !allowedAchKeys.has(key)) continue;
      const evidence =
        rawItem && typeof rawItem === 'object' && typeof rawItem.evidence === 'string'
          ? rawItem.evidence.trim().slice(0, 200)
          : '';
      if (eff.requireAchievementEvidence && !evidence) continue;
      seenAch.add(key);
      unlockAchievements.push(evidence ? { key, evidence } : { key });
    }
  }

  if (eff.suggestSceneMode && typeof parsed.suggestedMode === 'string') {
    const q = parsed.suggestedMode.trim().toLowerCase();
    const modes = compiled.manifest.sceneModes || {};
    const hit = Object.entries(modes).find(
      ([k, d]) => k.toLowerCase() === q || String(d?.label || '').trim().toLowerCase() === q
    );
    if (hit && hit[0] !== (store.stage.mode || '')) {
      suggestedMode = hit[0];
    }
  }

  if (eff.suggestNewNpcs && parsed.newNpc && typeof parsed.newNpc === 'object') {
    const rawName = String(parsed.newNpc.name || '').trim();
    if (rawName.length >= 2 && rawName.length <= 40) {
      const nameLow = rawName.toLowerCase();
      const exists = Object.values(store.actors).some(
        (a) => a.name.toLowerCase() === nameLow || a.id.toLowerCase() === nameLow
      );
      if (!exists) {
        const roles = compiled.manifest.roles || {};
        const roleKeys = Object.keys(roles);
        const roleReq = String(parsed.newNpc.role || '').trim().toLowerCase();
        const role =
          roleKeys.find((rk) => rk.toLowerCase() === roleReq || String(roles[rk]?.label || '').toLowerCase() === roleReq) ||
          (roleKeys.includes('npc') ? 'npc' : roleKeys[0]);
        const concept = typeof parsed.newNpc.concept === 'string'
          ? parsed.newNpc.concept.trim().slice(0, 180)
          : undefined;
        suggestedNpc = {
          name: rawName,
          ...(role ? { role } : {}),
          ...(concept ? { concept } : {}),
        };
      }
    }
  }

  if (eff.suggestNewNpcs && Array.isArray(parsed.newHostiles)) {
    const existingHostiles = Object.values(store.actors).filter(
      (a) => a.inScene && (a.faction === 'hostile' || a.faction === 'enemy' || a.faction === 'monsters')
    );
    for (const rawH of parsed.newHostiles.slice(0, 3)) {
      if (!rawH || typeof rawH !== 'object') continue;
      const rawName = String(rawH.name || '').trim().replace(/[\r\n]+/g, ' ').slice(0, 40);
      if (rawName.length < 2) continue;
      const hLow = rawName.toLowerCase();
      if (existingHostiles.some((a) => a.name.toLowerCase() === hLow || a.id.toLowerCase() === hLow)) continue;
      const rawType = typeof rawH.type === 'string' ? rawH.type.trim().slice(0, 30) : undefined;
      const rawCount = Math.max(1, Math.min(12, Math.round(Number(rawH.count || 1))));
      const rawThreat = String(rawH.threat || '').trim().toLowerCase();
      const threat = rawThreat === 'minion' || rawThreat === 'standard' || rawThreat === 'elite' || rawThreat === 'boss'
        ? rawThreat
        : undefined;
      const concept = typeof rawH.concept === 'string' ? rawH.concept.trim().slice(0, 160) : undefined;
      newHostiles.push({
        name: rawName,
        ...(rawType ? { type: rawType } : {}),
        count: rawCount,
        ...(threat ? { threat } : {}),
        ...(concept ? { concept } : {}),
      });
    }
    if (suggestedNpc && newHostiles.some((h) => h.name.toLowerCase() === suggestedNpc!.name.toLowerCase())) {
      suggestedNpc = null;
    }
  }

  if (eff.trackStage && parsed.stageChange) {
    stageChange = sanitizeStageChange(compiled, store, parsed.stageChange, eff.trackStageFields);
  }

  if (typeof parsed.intent === 'string') {
    const cat = (obs?.doIntentCategories || []).find((c) => c.key === parsed.intent);
    if (cat?.routeToCheckId) intentCheckId = cat.routeToCheckId;
  }

  return { deltas, actorDeltas, relationshipDeltas, trackDeltas, clothingChanges, unlockAchievements, suggestedMode, suggestedNpc, newHostiles, stageChange, extras, intentCheckId };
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
  skippedDuplicates: string[];
  suggestedCheckId: string | null;
  suggestedMode: string | null;
  suggestedNpc: { name: string; role?: string; concept?: string } | null;
  suggestedHostiles: SuggestedHostileGroup[] | null;
  stageChange: ParsedStageChange | null;
  summary: string;
} {
  const eff = resolveEffectiveObserverConfig(compiled, store);
  const recent = eff.dedupeDeterministicEvents ? (store.ui.recentDeterministicEvents || []) : [];
  const applied: Array<{ actorId: string; actorName: string; resource: string; delta: number }> = [];
  const changes: string[] = [];
  const cues: string[] = [];
  const skippedDuplicates: string[] = [];

  const isDuplicateResourceDelta = (actorId: string, resource: string, delta: number): boolean => {
    if (recent.length === 0 || delta === 0) return false;
    const sign = Math.sign(delta);
    return recent.some(
      (e) =>
        e.kind === 'resource' &&
        e.actorId === actorId &&
        e.key === resource &&
        typeof e.delta === 'number' &&
        Math.sign(e.delta) === sign
    );
  };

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
        if (isDuplicateResourceDelta(target.id, resource, delta)) {
          skippedDuplicates.push(`${target.name} ${resource} ${delta >= 0 ? `+${delta}` : delta}`);
          continue;
        }
        const tx = applyResourceDelta(
          compiled,
          store,
          { targetId: target.id, resource, delta, sourceTag: entry.sourceTag || 'observer' },
          { rng: opts.rng, fromObserver: true }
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
        if (isDuplicateResourceDelta(target.id, resource, delta)) {
          skippedDuplicates.push(`${target.name} ${resource} ${delta >= 0 ? `+${delta}` : delta}`);
          continue;
        }
        const tx = applyResourceDelta(
          compiled,
          store,
          { targetId: target.id, resource, delta, sourceTag: 'observer' },
          { rng: opts.rng, fromObserver: true }
        );
        applied.push({ actorId: target.id, actorName: target.name, resource, delta: tx.appliedDelta });
        changes.push(`${target.name} ${resource} ${tx.appliedDelta >= 0 ? `+${tx.appliedDelta}` : tx.appliedDelta}`);
        cues.push(...tx.cues);
      }
    }
  }

  if (Array.isArray(parsed.relationshipDeltas) && parsed.relationshipDeltas.length > 0) {
    const inSceneActors = Object.values(store.actors).filter((a) => a.inScene);
    for (const entry of parsed.relationshipDeltas) {
      const fLow = entry.from.toLowerCase();
      const tLow = entry.to.toLowerCase();
      const fromActor = inSceneActors.find((a) => a.id.toLowerCase() === fLow || a.name.toLowerCase() === fLow);
      const toActor = inSceneActors.find((a) => a.id.toLowerCase() === tLow || a.name.toLowerCase() === tLow);
      if (!fromActor || !toActor || fromActor.id === toActor.id) continue;
      deltaRelationshipEdge(compiled, store, entry.edgeType, fromActor.id, toActor.id, entry.delta);
      changes.push(`${fromActor.name}→${toActor.name} ${entry.edgeType} ${entry.delta >= 0 ? `+${entry.delta}` : entry.delta}`);
    }
  }

  if (parsed.trackDeltas && Object.keys(parsed.trackDeltas).length > 0) {
    for (const [trackKey, delta] of Object.entries(parsed.trackDeltas)) {
      if (!delta) continue;
      const tDef = (compiled.manifest.tracks || []).find((t) => t.key === trackKey);
      const prevVal = store.tracks[trackKey] ?? 0;
      const nextVal = tickTrack(compiled, store, trackKey, delta);
      if (nextVal !== prevVal) {
        const diff = nextVal - prevVal;
        changes.push(`track ${trackKey} ${diff >= 0 ? `+${diff}` : diff} (${nextVal})`);
      }
      const maxVal =
        tDef?.style === 'clock' && typeof tDef.segments === 'number'
          ? tDef.segments
          : tDef?.style === 'progress' && typeof tDef.boxes === 'number'
            ? tDef.boxes * (tDef.ticksPerBox || 4)
            : tDef?.style === 'discrete_boxes' && Array.isArray(tDef.boxValues)
              ? tDef.boxValues.length
              : (tDef?.segments ?? tDef?.boxes ?? 0);
      if (maxVal > 0 && prevVal < maxVal && nextVal >= maxVal && Array.isArray(tDef?.onFull) && tDef.onFull.length > 0) {
        const activeActor = store.actors[store.activeActorId];
        const hookRes = executeHookActions(
          compiled,
          store,
          tDef.onFull,
          { actor: activeActor, self: activeActor, world: store.world, stage: store.stage },
          { rng: opts.rng, applyResourceDelta }
        );
        cues.push(...hookRes.cues);
      }
    }
  }

  if (Array.isArray(parsed.clothingChanges) && parsed.clothingChanges.length > 0) {
    const inSceneActors = Object.values(store.actors).filter((a) => a.inScene);
    for (const cc of parsed.clothingChanges) {
      const aLow = cc.actor.toLowerCase();
      const target = inSceneActors.find((a) => a.id.toLowerCase() === aLow || a.name.toLowerCase() === aLow);
      if (!target) continue;
      const res = setSlotGarmentState(compiled, store, target.id, cc.slot, cc.state);
      if (res.ok) changes.push(`${target.name} ${cc.slot} → ${cc.state}`);
    }
  }

  if (Array.isArray(parsed.unlockAchievements) && parsed.unlockAchievements.length > 0) {
    for (const ach of parsed.unlockAchievements) {
      const res = unlockAchievement(compiled, store, ach.key, {
        evidence: ach.evidence,
        rng: opts.rng,
      });
      if (res.unlocked) {
        changes.push(`🏆 ${res.title}`);
        cues.push(...res.cues);
      }
    }
  }

  const suggestedMode = parsed.suggestedMode || null;
  if (suggestedMode && compiled.manifest.sceneModes?.[suggestedMode] && suggestedMode !== (store.stage.mode || '')) {
    if (eff.autoSwitchMode) {
      const mRes = setSceneMode(compiled, store, suggestedMode, { rng: opts.rng });
      if (mRes.ok && mRes.changed) changes.push(`mode → ${mRes.label}`);
    } else {
      store.ui.suggestedSceneMode = suggestedMode;
      cues.push(`Suggested mode: /mode ${suggestedMode}`);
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

  const suggestedNpc = parsed.suggestedNpc || null;
  if (suggestedNpc) {
    store.ui.suggestedNpc = suggestedNpc;
    cues.push(`New NPC spotted: ${suggestedNpc.name}`);
  }

  let suggestedHostiles: SuggestedHostileGroup[] | null = null;
  if (Array.isArray(parsed.newHostiles) && parsed.newHostiles.length > 0) {
    const planned = planNarrativeHostiles(compiled, store, parsed.newHostiles);
    if (planned.length > 0) {
      const autoTrack = Boolean(resolveSettingsMap(compiled, store).autoTrackHostiles);
      const hasAboveTier = planned.some((g) => g.outOfTier === 'above');
      if (autoTrack && !hasAboveTier) {
        const sp = spawnNarrativeHostiles(compiled, store, planned, { startCombat: true, rng: opts.rng });
        store.ui.suggestedHostiles = null;
        if (sp.ok) changes.push(sp.summary);
      } else {
        suggestedHostiles = planned;
        store.ui.suggestedHostiles = planned;
        cues.push(`Hostiles spotted: ${planned.map((g) => `${g.count > 1 ? `${g.count}× ` : ''}${g.name} (Lv.${g.level})`).join(', ')}`);
      }
    }
  }

  const stageChange = parsed.stageChange || null;
  if (stageChange && compiled.manifest.stage) {
    const fieldBits = stageChange.fields
      ? Object.entries(stageChange.fields).map(([k, v]) => `${k}=${String(v)}`).join(', ')
      : '';
    const desc = [stageChange.name, fieldBits].filter(Boolean).join(' · ');
    if (eff.autoApplyStage) {
      if (stageChange.name) setStageName(store, stageChange.name);
      if (stageChange.fields) {
        for (const [k, v] of Object.entries(stageChange.fields)) {
          setStageField(compiled, store, k, v);
        }
      }
      store.ui.suggestedStage = null;
      changes.push(`stage → ${desc}`);
    } else {
      store.ui.suggestedStage = stageChange;
      cues.push(`Suggested stage: ${desc}`);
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
      : suggestedMode && !eff.autoSwitchMode
        ? `Observer: suggested mode /mode ${suggestedMode}`
        : suggestedNpc
          ? `Observer: new NPC spotted (${suggestedNpc.name})`
          : suggestedHostiles && suggestedHostiles.length > 0
            ? `Observer: hostiles spotted (${suggestedHostiles.map((g) => `${g.count > 1 ? `${g.count}× ` : ''}${g.name} Lv.${g.level}`).join(', ')})`
            : stageChange && !eff.autoApplyStage
              ? `Observer: suggested stage ${stageChange.name || 'update'}`
              : skippedDuplicates.length > 0
                ? `Observer: skipped duplicate delta (${skippedDuplicates.join(', ')})`
                : 'Observer: no state changes detected.';
  return { applied, changes, cues, skippedDuplicates, suggestedCheckId, suggestedMode, suggestedNpc, suggestedHostiles, stageChange, summary };
}

export function createAutoStopGuard(compiled: CompiledRuleset): { inspect: (text: string) => boolean } {
  const prefix = compiled.manifest.context?.boxPrefix || '[System:';
  const configured = compiled.manifest.observer?.autoStopMarkers;
  const markers = Array.from(
    new Set([
      `\n${prefix}`,
      ...(Array.isArray(configured) && configured.length > 0 ? configured : []),
    ])
  );
  return {
    inspect(text: string): boolean {
      const s = String(text || '');
      return markers.some((m) => s.includes(m));
    },
  };
}
