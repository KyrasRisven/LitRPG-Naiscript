import type {
  ActorRuntimeState,
  CompiledRuleset,
  SpeechGagStyle,
  StoreState,
} from '../core/types.ts';
import { getActorComputed } from '../state/cache.ts';
import { getActiveRestraints } from './bodyGear.ts';
import {
  buildSettingsEvalContext,
  evalConditionFlag,
  hasSpeechGagSupport,
  resolveSettingsMap,
} from './settings.ts';

export interface ResolvedGagState {
  state: 'none' | 'partial' | 'full';
  level: number;
  style: SpeechGagStyle;
  sources: string[];
  primarySource: string;
}

export interface GagTransformResult {
  changed: boolean;
  inputText?: string;
  originalSpoken?: string;
  garbledSpoken?: string;
  speaker?: ActorRuntimeState;
  gag?: ResolvedGagState;
  partialHint?: string;
}

export function resolveSpeakingPlayerActor(
  _compiled: CompiledRuleset,
  store: StoreState
): ActorRuntimeState | undefined {
  const active = store.actors[store.activeActorId];
  if (active?.playerControlled) return active;

  if (store.turns?.active && Array.isArray(store.turns.order)) {
    const entry = store.turns.order[store.turns.index];
    const turnActor = entry?.actorId ? store.actors[entry.actorId] : undefined;
    if (turnActor?.playerControlled) return turnActor;
  }

  const all = Object.values(store.actors);
  const inScenePc = all.find((a) => a.inScene && a.playerControlled);
  if (inScenePc) return inScenePc;
  const anyPc = all.find((a) => a.playerControlled);
  if (anyPc) return anyPc;
  return active;
}

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function humanizeSourceKey(key: string): string {
  return String(key || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export function resolveActorGagState(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): ResolvedGagState {
  const actor = store.actors[actorId];
  if (!actor) {
    return { state: 'none', level: 0, style: 'default', sources: [], primarySource: '' };
  }

  const cfg = compiled.manifest.speechGag;
  const fullCaps = cfg?.fullCapabilities?.length ? cfg.fullCapabilities : ['speech'];
  const partialCaps = cfg?.partialCapabilities?.length ? cfg.partialCapabilities : ['clear_speech'];
  const computed = getActorComputed(compiled, store, actorId);
  const baseCaps = new Set<string>(compiled.manifest.equipment?.capabilities || []);

  const hasAny = (list: string[] | undefined, targets: string[]) =>
    Array.isArray(list) && list.some((c) => targets.includes(c));

  let rawFullBlocked = false;
  let rawPartialBlocked = false;
  let maxTightness = 1;
  let explicitLevel = -1;
  let explicitStyle: SpeechGagStyle = 'default';
  const sources: string[] = [];
  const seenSources = new Set<string>();

  const registerSource = (
    label: string,
    gagLevel?: number,
    gagStyle?: SpeechGagStyle,
    tightness = 1,
    blocks?: string[]
  ) => {
    const blocksFull = hasAny(blocks, fullCaps);
    const blocksPartial = hasAny(blocks, partialCaps);
    const hasExplicit = typeof gagLevel === 'number' && Number.isFinite(gagLevel) && gagLevel > 0;
    const isGagSource = blocksFull || blocksPartial || hasExplicit || (gagStyle !== undefined && gagStyle !== 'default');
    if (!isGagSource) return;

    if (blocksFull) rawFullBlocked = true;
    if (blocksPartial) rawPartialBlocked = true;
    if (tightness > maxTightness) maxTightness = tightness;

    const cleanLabel = label.trim();
    if (cleanLabel && !seenSources.has(cleanLabel.toLowerCase())) {
      seenSources.add(cleanLabel.toLowerCase());
      sources.push(cleanLabel);
    }

    if (hasExplicit) {
      const withTightness = clampInt(
        gagLevel! + Math.max(0, tightness - 1) * (cfg?.tightnessStep ?? 2),
        0,
        20
      );
      if (withTightness > explicitLevel) {
        explicitLevel = withTightness;
        explicitStyle = gagStyle || 'default';
      }
    } else if (gagStyle && gagStyle !== 'default' && explicitStyle === 'default') {
      explicitStyle = gagStyle;
    }
  };

  for (const ar of getActiveRestraints(compiled, actor)) {
    const label = ar.source === 'item' ? ar.label : humanizeSourceKey(ar.key);
    registerSource(
      label,
      ar.def.gagLevel,
      ar.def.gagStyle,
      Math.max(1, ar.tightness || 1),
      ar.def.blocksCapabilities
    );
  }

  for (const inv of actor.inventory || []) {
    if (!inv?.equipped) continue;
    const iDef = compiled.manifest.items?.[inv.key];
    if (!iDef) continue;
    if (inv.bound && iDef.restraint) continue; // Already counted via getActiveRestraints
    const gagLevel = iDef.gagLevel ?? iDef.restraint?.gagLevel;
    const gagStyle = iDef.gagStyle ?? iDef.restraint?.gagStyle;
    const tightness = typeof inv.tightness === 'number' ? Math.max(1, inv.tightness) : 1;
    registerSource(
      String(inv.name || iDef.name || humanizeSourceKey(iDef.key)),
      gagLevel,
      gagStyle,
      tightness,
      iDef.blocksCapabilities
    );
  }

  for (const ac of actor.conditions || []) {
    const cDef = compiled.conditionMap.get(ac.key);
    if (!cDef) continue;
    registerSource(
      cDef.label || humanizeSourceKey(cDef.key),
      cDef.gagLevel,
      cDef.gagStyle,
      1,
      cDef.blocksCapabilities
    );
  }

  // Respect traits with bypassCapabilities restoring speech/clear_speech
  const fullBlocked = fullCaps.some((cap) => (rawFullBlocked || baseCaps.has(cap)) && !computed.capabilities.has(cap));
  const partialBlocked = partialCaps.some((cap) => (rawPartialBlocked || baseCaps.has(cap)) && !computed.capabilities.has(cap));

  // If a trait restored ALL speech capabilities that were blocked, don't force garbling
  const allRestoredByTrait =
    (rawFullBlocked || rawPartialBlocked) &&
    !fullBlocked &&
    !partialBlocked &&
    fullCaps.every((c) => computed.capabilities.has(c)) &&
    partialCaps.every((c) => computed.capabilities.has(c));

  if (allRestoredByTrait) {
    return { state: 'none', level: 0, style: 'default', sources: [], primarySource: '' };
  }

  let level = 0;
  if (explicitLevel > 0) {
    level = explicitLevel;
  } else if (fullBlocked) {
    level = (cfg?.fullBaseLevel ?? 12) + Math.max(0, maxTightness - 1) * (cfg?.tightnessStep ?? 3);
  } else if (partialBlocked) {
    level = (cfg?.partialBaseLevel ?? 4) + Math.max(0, maxTightness - 1) * (cfg?.tightnessStep ?? 2);
  }

  if (level <= 0) {
    return { state: 'none', level: 0, style: 'default', sources: [], primarySource: '' };
  }

  if (sources.length >= 2) {
    level += (sources.length - 1) * (cfg?.stackingBonus ?? 3);
  }
  level = clampInt(level, 1, 20);

  const state: 'partial' | 'full' = fullBlocked || level >= 10 ? 'full' : 'partial';
  const style: SpeechGagStyle =
    explicitStyle !== 'default'
      ? explicitStyle
      : level >= 15
        ? 'sealed'
        : state === 'full'
          ? 'muffled'
          : 'bit';

  return {
    state,
    level,
    style,
    sources,
    primarySource: sources[0] || '',
  };
}

function hashWord(word: string, seed = 0): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function pick(options: string[], hash: number): string {
  return options[hash % options.length];
}

function applyCasePattern(original: string, transformed: string): string {
  if (!original || !transformed) return transformed;
  const isAllUpper = original.length > 1 && original === original.toUpperCase() && original !== original.toLowerCase();
  if (isAllUpper) return transformed.toUpperCase();
  if (original[0] === original[0].toUpperCase() && original[0] !== original[0].toLowerCase()) {
    return transformed[0].toUpperCase() + transformed.slice(1);
  }
  return transformed;
}

function collapseExcessRuns(s: string, style: SpeechGagStyle): string {
  return s.replace(/([a-z])\1{2,}/gi, (match, ch) => {
    const lower = ch.toLowerCase();
    if (style === 'ring') {
      return lower === 'a' ? `${ch}${ch}h` : `${ch}${ch}g`;
    }
    if (lower === 'm') return match.length >= 4 ? 'mmph' : 'mmh';
    if (lower === 'n') return 'nnh';
    if (lower === 'h') return 'hhn';
    return `${ch}${ch}`;
  });
}

function garbleWord(word: string, gag: ResolvedGagState): string {
  const low = word.toLowerCase();
  const baseHash = hashWord(low, gag.level * 17);
  const { level, style } = gag;

  // Deep / sealed gag (15..20) unless open-jaw ring style
  if (level >= 15 && style !== 'ring') {
    const shortUnits = ['mm', 'hn', 'mh'];
    const medUnits = ['mmph', 'mngh', 'hnnm', 'mmhn'];
    const longUnits = ['mmph', 'mngh', 'hnnm', 'mmf', 'nhh'];
    let out = '';
    if (low.length <= 2) {
      out = pick(shortUnits, baseHash);
    } else if (low.length <= 5) {
      out = pick(medUnits, baseHash).slice(0, Math.max(3, low.length));
    } else {
      let idx = 0;
      while (out.length < low.length) {
        out += pick(longUnits, baseHash + idx * 31);
        idx++;
      }
      out = out.slice(0, low.length);
    }
    return applyCasePattern(word, collapseExcessRuns(out, style));
  }

  let out = '';
  for (let i = 0; i < low.length; i++) {
    const ch = low[i];
    const h = (baseHash + i * 31 + ch.charCodeAt(0) * 13) >>> 0;

    if (style === 'ring') {
      // Open-jaw O-ring gag: no closed-lip m/b/p sounds
      if ('bmp'.includes(ch)) {
        out += level >= 10 ? pick(['h', 'g', 'a'], h) : pick(['h', 'g', 'n'], h);
      } else if ('fv'.includes(ch)) {
        out += level >= 10 ? pick(['h', 'a'], h) : pick(['h', 'w'], h);
      } else if ('aeiouy'.includes(ch)) {
        out += level >= 10 ? pick(['a', 'o', 'e', 'h'], h) : ch;
      } else if ('ckqszx'.includes(ch)) {
        out += level >= 10 ? pick(['h', 'g', 'a'], h) : pick(['h', 'g', 'k'], h);
      } else if ('dtlrn'.includes(ch)) {
        out += level >= 10 ? pick(['n', 'h', 'g', 'a'], h) : pick(['n', 'r', 'h', 'g'], h);
      } else {
        out += ch;
      }
      continue;
    }

    if (level <= 4) {
      // Light partial (muzzle / loose bit): vowels & soft continuants mostly intact
      if ('bp'.includes(ch)) out += pick(['m', 'f', 'p'], h);
      else if ('fv'.includes(ch)) out += pick(['f', 'h', 'v'], h);
      else if ('ckq'.includes(ch)) out += pick(['h', 'g', 'k'], h);
      else if ('dt'.includes(ch)) out += pick(['d', 'n', 'h'], h);
      else if ('szx'.includes(ch)) out += pick(['s', 'h', 'f'], h);
      else out += ch;
    } else if (level <= 8) {
      // Moderate partial (bit gag / tightened muzzle): heavier consonant slurring
      if ('aeiouy'.includes(ch)) {
        out += h % 4 === 0 ? pick(['u', 'a', 'e'], h) : ch;
      } else if ('bpfvw'.includes(ch)) {
        out += pick(['m', 'f', 'h', 'p'], h);
      } else if ('cgkqx'.includes(ch)) {
        out += pick(['g', 'h', 'n'], h);
      } else if ('dlrstz'.includes(ch)) {
        out += pick(['n', 'h', 'r', 'm'], h);
      } else {
        out += ch;
      }
    } else {
      // Full gag (9..14): Bondage Club-style muffled phoneme collapse
      if ('aeiouy'.includes(ch)) out += pick(['m', 'h', 'a', 'u', 'n'], h);
      else if ('bpfvw'.includes(ch)) out += pick(['m', 'p', 'f', 'm'], h);
      else if ('cgkqx'.includes(ch)) out += pick(['g', 'h', 'n', 'm'], h);
      else if ('dlnrstz'.includes(ch)) out += pick(['n', 'm', 'h', 'f'], h);
      else out += pick(['h', 'm'], h);
    }
  }

  return applyCasePattern(word, collapseExcessRuns(out, style));
}

export function garbleSpeechText(
  text: string,
  gag: ResolvedGagState,
  opts: { preserveEmotes?: boolean; preserveOoc?: boolean } = {}
): string {
  if (!text || gag.state === 'none' || gag.level <= 0) return text;
  const preserveEmotes = opts.preserveEmotes !== false;
  const preserveOoc = opts.preserveOoc !== false;

  const patterns: string[] = [];
  if (preserveOoc) patterns.push('\\(\\([^)]*\\)\\)');
  if (preserveEmotes) patterns.push('\\*[^*]+\\*');

  const garbleSpan = (span: string) => span.replace(/[A-Za-z]+/g, (w) => garbleWord(w, gag));

  if (patterns.length === 0) return garbleSpan(text);
  const re = new RegExp(`(${patterns.join('|')})`, 'g');
  const parts = text.split(re);
  return parts
    .map((part) => {
      if (!part) return part;
      if (preserveOoc && part.startsWith('((') && part.endsWith('))')) return part;
      if (preserveEmotes && part.startsWith('*') && part.endsWith('*') && part.length >= 2) return part;
      return garbleSpan(part);
    })
    .join('');
}

export function buildPartialGagAnHint(
  speakerName: string,
  gag: ResolvedGagState,
  originalSpoken: string
): string {
  if (gag.state !== 'partial') return '';
  const cleaned = String(originalSpoken || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/["“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const clipped = cleaned.length > 160 ? `${cleaned.slice(0, 157)}...` : cleaned;
  return `Through a partial gag (${gag.primarySource || 'mouth restraint'}), ${speakerName} is trying to say: "${clipped}" — words emerge slurred and strained.`;
}

export function transformTextAdventureSayInput(
  compiled: CompiledRuleset,
  store: StoreState,
  params: { inputText?: string; rawInputText?: string; mode?: string }
): GagTransformResult {
  const inputText = String(params?.inputText ?? '');
  if (!inputText.trim()) return { changed: false };

  const cfg = compiled.manifest.speechGag;
  if (!hasSpeechGagSupport(compiled)) return { changed: false };

  const settingsMap = resolveSettingsMap(compiled, store);
  const flagCtx = buildSettingsEvalContext(compiled, store);
  const gagSetting = String(settingsMap.gagSpeech ?? 'say_only').toLowerCase();
  if (gagSetting === 'off') return { changed: false };
  if (!evalConditionFlag(cfg?.enabled, flagCtx, true)) return { changed: false };

  const mode = String(params?.mode || '').toLowerCase();
  const isDialogue = mode === 'dialogue' || (!mode && /^\s*>?\s*you\s+say\b/i.test(inputText));
  const isAction = mode === 'action';
  const garbleActionQuotes =
    gagSetting === 'say_and_do_quotes' || evalConditionFlag(cfg?.garbleActionQuotes, flagCtx, false);

  if (!isDialogue && !(isAction && garbleActionQuotes)) {
    return { changed: false };
  }

  const speaker = resolveSpeakingPlayerActor(compiled, store);
  if (!speaker) return { changed: false };
  const gag = resolveActorGagState(compiled, store, speaker.id);
  if (gag.state === 'none') return { changed: false };

  const gOpts = {
    preserveEmotes: cfg?.preserveEmotes !== false,
    preserveOoc: cfg?.preserveOoc !== false,
  };

  let nextText = inputText;
  const originalSegments: string[] = [];
  const garbledSegments: string[] = [];

  const quoteRe = /(["“])([^"”]+)(["”])/g;
  if (quoteRe.test(inputText)) {
    quoteRe.lastIndex = 0;
    nextText = inputText.replace(quoteRe, (_m, open, inner, close) => {
      const g = garbleSpeechText(inner, gag, gOpts);
      originalSegments.push(inner);
      garbledSegments.push(g);
      return `${open}${g}${close}`;
    });
  } else if (isDialogue) {
    const prefixMatch = /^(\s*>?\s*you\s+say[,:\s]+)(.+)$/i.exec(inputText);
    if (prefixMatch) {
      const prefix = prefixMatch[1];
      const body = prefixMatch[2];
      const g = garbleSpeechText(body, gag, gOpts);
      originalSegments.push(body);
      garbledSegments.push(g);
      nextText = `${prefix}${g}`;
    } else {
      const g = garbleSpeechText(inputText, gag, gOpts);
      originalSegments.push(inputText);
      garbledSegments.push(g);
      nextText = g;
    }
  } else {
    return { changed: false };
  }

  const originalSpoken = originalSegments.join(' ').trim();
  const garbledSpoken = garbledSegments.join(' ').trim();
  if (nextText === inputText) return { changed: false };

  const wantsPartialHint =
    gag.state === 'partial' && evalConditionFlag(cfg?.partialHintInAn, flagCtx, true);
  const partialHint = wantsPartialHint
    ? buildPartialGagAnHint(speaker.name, gag, originalSpoken)
    : '';

  return {
    changed: true,
    inputText: nextText,
    originalSpoken,
    garbledSpoken,
    speaker,
    gag,
    partialHint,
  };
}
