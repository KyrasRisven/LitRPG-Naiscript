import { LIMITS } from '../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { getActorUnlockedAchievements } from '../engine/achievements.ts';
import { computeSlotGroupPenalties, getItemGarmentState } from '../engine/bodyGear.ts';
import { getActiveSceneMode, matchesSceneMode } from '../engine/stage.ts';
import { getCurrentTurnInfo } from '../engine/turns.ts';
import { evalExpr } from '../expr/evaluator.ts';
import {
  formatProfileFieldVal,
  getActorClassFeatures,
  getEffectiveAttributes,
  getEffectiveProfileFields,
  getEffectiveSlotGroups,
  getRoleLabel,
} from '../manifest/rolesClasses.ts';
import { getActorComputed } from '../state/cache.ts';
import { buildCharacterAppearance } from './appearance.ts';
import { clarifyNarrativeTerm, renderPromptTemplate, resolveAiPrompt, summarizeActor } from './prompts.ts';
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
  const activeMode = getActiveSceneMode(compiled, store);
  const modeKey = activeMode?.key || '';
  const modeCtx = activeMode?.def.context;
  const prioOv = modeCtx?.priorityOverrides;
  const maxChars = modeCtx?.maxMemoryChars ?? ctxCfg?.maxMemoryChars ?? LIMITS.maxMemoryCharsDefault;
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
    const showLevel = compiled.manifest.progression?.mode === 'xp_levels';
    const lvlLabel = `${compiled.manifest.progression?.levelLabel || 'Lv.'}${actor.level}`;
    const charDetails: string[] = [];
    if (actor.role) charDetails.push(getRoleLabel(compiled, actor.role));
    if (actor.archetypes?.length) charDetails.push(actor.archetypes.join(' / '));
    if (actor.playerControlled) charDetails.push('Player');
    if (showLevel) charDetails.push(lvlLabel);
    const meta = charDetails.length > 0 ? ` (${charDetails.join(' · ')})` : '';
    lines.push({ text: `Character: ${actor.name}${meta}`, priority: 950 });

    const f = actor.flags || {};
    const profileParts: string[] = [];
    const emittedProfileKeys = new Set<string>();
    const effProfileFields = getEffectiveProfileFields(compiled, actor);
    if (Array.isArray(effProfileFields) && effProfileFields.length > 0) {
      if (actor.traits?.length) {
        profileParts.push(`Traits: ${actor.traits.map((t) => clarifyNarrativeTerm(compiled, t)).join(', ')}`);
      }
      for (const pf of effProfileFields) {
        const val = f[pf.key];
        if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
        const formatted = formatProfileFieldVal(val, pf.itemLabels);
        const wrapped = `${pf.memoryPrefix || ''}${formatted}${pf.memorySuffix || ''}`;
        profileParts.push(`${pf.label}: ${wrapped}`);
        emittedProfileKeys.add(pf.key);
      }
    } else {
      if (f.species) { profileParts.push(`Species: ${f.species}`); emittedProfileKeys.add('species'); }
      if (f.background) { profileParts.push(`Background: ${f.background}`); emittedProfileKeys.add('background'); }
      if (f.age !== undefined && f.age !== '') { profileParts.push(`Age: ${f.age}`); emittedProfileKeys.add('age'); }
      if (actor.traits?.length) {
        profileParts.push(`Traits: ${actor.traits.map((t) => clarifyNarrativeTerm(compiled, t)).join(', ')}`);
      }
      if (f.roots) { profileParts.push(`Roots: ${f.roots}`); emittedProfileKeys.add('roots'); }
      if (Array.isArray(f.colors) && f.colors.length) { profileParts.push(`Colors: ${f.colors.join(', ')}`); emittedProfileKeys.add('colors'); }
      if (f.stressExplosion) { profileParts.push(`Explosion: ${f.stressExplosion}`); emittedProfileKeys.add('stressExplosion'); }
    }
    if (profileParts.length > 0) {
      lines.push({ text: profileParts.join(' · '), priority: 900 });
    }

    const effAttrs = getEffectiveAttributes(compiled, actor);
    const includeNumericStats = modeCtx?.includeNumericStatsInMemory ?? (ctxCfg?.includeNumericStatsInMemory !== false);
    if (computed && effAttrs.length > 0 && includeNumericStats) {
      const statParts = effAttrs.map((a) => {
        const val = computed.attr[a.key] ?? a.defaultValue;
        const m = computed.mod[a.key] ?? val;
        const lbl = a.shortLabel || a.label;
        return m !== val ? `${lbl} ${val} (${m >= 0 ? `+${m}` : m})` : `${lbl} ${val}`;
      });
      const scaleNote = ctxCfg?.statScaleNote ? ` (${ctxCfg.statScaleNote})` : '';
      lines.push({ text: `Stats: ${statParts.join(', ')}${scaleNote}`, priority: prioOv?.stats ?? 890 });
    }

    const appearance = buildCharacterAppearance(compiled, store, { actorId });
    const includeAppearance = modeCtx?.includeAppearanceInMemory ?? (ctxCfg?.includeAppearanceInMemory !== false);
    if (appearance.prose && includeAppearance) {
      lines.push({ text: `Appearance: ${appearance.prose}`, priority: prioOv?.appearance ?? 885 });
    }
    const includeImageTags = modeCtx?.includeImageTagsInMemory ?? (ctxCfg?.includeImageTagsInMemory === true);
    if (appearance.imageTags && includeImageTags) {
      const imgLabel = compiled.manifest.appearanceConfig?.imageTagsLabel || 'NAI V5';
      lines.push({ text: `Image Tags (${imgLabel}): ${appearance.imageTags}`, priority: prioOv?.imageTags ?? 860 });
    }
    if (compiled.featureFlags?.achievements) {
      const achCatalog = compiled.manifest.achievements || {};
      const exposedTitles = getActorUnlockedAchievements(store, actorId)
        .filter((u) => achCatalog[u.key]?.exposeTitleInMemory === true)
        .sort((a, b) => (b.unlockedAtMinutes || 0) - (a.unlockedAtMinutes || 0))
        .slice(0, 3)
        .map((u) => u.title);
      if (exposedTitles.length > 0) {
        lines.push({ text: `Titles: ${exposedTitles.join(', ')}`, priority: 862 });
      }
    }
    if (!actor.playerControlled && typeof f.aiBehaviorHint === 'string' && f.aiBehaviorHint.trim()) {
      lines.push({ text: `AI Behavior: ${f.aiBehaviorHint.trim()}`, priority: prioOv?.behavior ?? 878 });
    }

    const includeLoadout = modeCtx?.includeLoadoutInMemory !== false;
    if (includeLoadout) {
      const loadoutParts: string[] = [];
      const clsFeatures = getActorClassFeatures(compiled, actor);
      if (clsFeatures.length > 0) {
        loadoutParts.push(`Features: ${clsFeatures.map((cf) => cf.label).join(', ')}`);
      }
      if (!emittedProfileKeys.has('powers') && Array.isArray(f.powers) && f.powers.length) {
        loadoutParts.push(`Powers: ${f.powers.join(', ')}`);
      }
      if (!emittedProfileKeys.has('spells') && Array.isArray(f.spells) && f.spells.length) {
        loadoutParts.push(`Spells: ${f.spells.join(', ')}`);
      }
      if (!emittedProfileKeys.has('weapons') && Array.isArray(f.weapons) && f.weapons.length) {
        loadoutParts.push(`Weapons: ${f.weapons.join(', ')}`);
      }
      const skillDefs = compiled.manifest.skills?.skills || {};
      const skillKeys = Object.keys(actor.skillState || {});
      if (skillKeys.length > 0) {
        const labels = skillKeys.map((k) => skillDefs[k]?.label || k);
        loadoutParts.push(`Skills: ${labels.join(', ')}`);
      }
      const suppressedSlots = new Set<string>();
      const intactSummaries: string[] = [];
      for (const group of getEffectiveSlotGroups(compiled, actor)) {
        if (!group.memorySummaryWhenIntact || !Array.isArray(group.slots) || group.slots.length === 0) continue;
        if (actor.flags?.costumeChanged && (group.isUniformGroup ?? group.id === 'uniform')) {
          for (const s of group.slots) suppressedSlots.add(s.key);
          continue;
        }
        const allIntact = group.slots.every((s) => {
          const found = (actor.inventory || []).find((i) => i?.equipped && i.slot === s.key);
          if (!found) return false;
          return (
            !(found.damaged === true || (typeof found.wear === 'number' && found.wear <= 0)) &&
            getItemGarmentState(found) === 'intact'
          );
        });
        if (allIntact) {
          intactSummaries.push(group.memorySummaryWhenIntact);
          for (const s of group.slots) suppressedSlots.add(s.key);
        }
      }
      const equipped = [
        ...intactSummaries,
        ...(actor.inventory || [])
          .filter((i) => i?.equipped && (!i.slot || !suppressedSlots.has(i.slot)))
          .map((i) => {
            const name = String(i.name || i.key || '').trim();
            if (!name) return '';
            const gs = getItemGarmentState(i);
            return gs === 'disheveled' || gs === 'shifted' ? `${name} (${gs})` : name;
          })
          .filter(Boolean),
      ];
      if (equipped.length > 0) {
        loadoutParts.push(`Gear: ${equipped.join(', ')}`);
      }
      if (loadoutParts.length > 0) {
        lines.push({ text: loadoutParts.join(' · '), priority: prioOv?.loadout ?? 870 });
      }
    }
  }

  // Stage -> Memory (macro theater metadata; excludes 'none' and 'an')
  const stageDef = compiled.manifest.stage;
  if (stageDef) {
    const stageParts: string[] = [];
    const clarifiedFields: Record<string, string> = {};
    for (const f of stageDef.fields || []) {
      const expose = f.narrative?.exposeTo;
      if (expose === 'none' || expose === 'an') continue;
      if (!matchesSceneMode(f.narrative?.modes, modeKey)) continue;
      const val = store.stage.fields[f.key];
      if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
      const formattedVal = Array.isArray(val)
        ? val.map((item) => clarifyNarrativeTerm(compiled, String(item ?? ''))).join(', ')
        : clarifyNarrativeTerm(compiled, String(val ?? ''));
      clarifiedFields[f.key] = formattedVal;
      stageParts.push(`${f.label}: ${formattedVal}`);
    }
    if (stageParts.length > 0 || store.stage.name) {
      const sName = String(store.stage.name || '').trim();
      const sLabel = String(stageDef.label || '').trim();
      const sNameLow = sName.toLowerCase();
      const sLabelLow = sLabel.toLowerCase();
      const head = !sName
        ? sLabel
        : sNameLow === sLabelLow || sNameLow === `the ${sLabelLow}`
          ? sName
          : `${sLabel} (${sName})`;
      if (stageDef.memoryTemplate) {
        const rendered = renderPromptTemplate(stageDef.memoryTemplate, {
          stage: {
            label: stageDef.label,
            name: sName || stageDef.defaultName || stageDef.label,
            head,
            mode: store.stage.mode || '',
            modeLabel: activeMode?.def.label || store.stage.mode || '',
            fields: clarifiedFields,
          },
        }).trim();
        if (rendered) lines.push({ text: rendered, priority: 850 });
      } else {
        const body = stageParts.length > 0 ? `: ${stageParts.join(' · ')}` : '';
        lines.push({ text: `${head}${body}`, priority: 850 });
      }
    }
  }

  // World -> Memory (macro time/weather when enabled)
  if (compiled.manifest.companionSync?.exposeWthWeatherAndDate && (store.world.weather || store.world.timeMinutes > 0)) {
    const periodLabel = store.world.period === 'day' ? 'daytime' : store.world.period;
    let weatherClause = `, Weather: ${store.world.weather}`;
    if (ctxCfg?.weatherLabelExpr) {
      const wLbl = String(evalExpr(ctxCfg.weatherLabelExpr, { actor, stage: store.stage, world: store.world }).value ?? '').trim();
      weatherClause = wLbl && store.world.weather ? `, ${wLbl}: ${store.world.weather}` : '';
    }
    lines.push({
      text: `World: Day ${store.world.day} (${periodLabel})${weatherClause}`,
      priority: 820,
    });
  }

  if (view.benchmarks.length > 0) {
    lines.push({ text: `Aptitudes: ${view.benchmarks.join(' · ')}`, priority: prioOv?.benchmarks ?? 70 });
  }

  // Other in-scene cast (rivals, allies, NPCs) not already summarized inside storytellerPrompt
  const turnInfoForMem = getCurrentTurnInfo(compiled, store);
  const nextTurnId = turnInfoForMem.active ? turnInfoForMem.nextActor?.id : undefined;
  const maxOther = ctxCfg?.maxInSceneActors ?? 6;
  const otherCast = Object.values(store.actors)
    .filter((a) => a.id !== actorId && a.inScene)
    .filter((a) => !storytellerPrompt.found || !a.name || !storytellerPrompt.systemPrompt.includes(a.name))
    .sort((a, b) => {
      const pa = a.playerControlled ? 0 : 1;
      const pb = b.playerControlled ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const na = a.id === nextTurnId ? 0 : 1;
      const nb = b.id === nextTurnId ? 0 : 1;
      return na - nb;
    })
    .slice(0, maxOther);
  const compactOther = otherCast.length >= 3;
  for (const a of otherCast) {
    lines.push({
      text: `In Scene (${getRoleLabel(compiled, a.role)}): ${summarizeActor(a, compiled, store, { compact: compactOther })}`,
      priority: 840,
    });
  }
  if (compiled.featureFlags?.relationships !== false && modeCtx?.includeRelationsInMemory !== false) {
    for (const rel of view.inSceneRelations) {
      lines.push({ text: rel.text, priority: rel.priority });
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
  const activeMode = getActiveSceneMode(compiled, store);
  const modeKey = activeMode?.key || '';
  const modeCtx = activeMode?.def.context;
  const prioOv = modeCtx?.priorityOverrides;
  const maxChars = modeCtx?.maxAnChars ?? ctxCfg?.maxAnChars ?? LIMITS.maxAnCharsDefault;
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
  const turnInfo = getCurrentTurnInfo(compiled, store);
  if (turnInfo.active && turnInfo.currentActor) {
    const cur = turnInfo.currentActor;
    const roleLabel = getRoleLabel(compiled, cur.role);
    const nextPart = turnInfo.nextActor && turnInfo.nextActor.id !== cur.id ? ` Next: ${turnInfo.nextActor.name}.` : '';
    if (cur.playerControlled) {
      lines.push({
        text: `Current Turn (Round ${turnInfo.round}): ${cur.name} (Player-Controlled ${roleLabel}) — describe the immediate situation and NPC reactions, leaving ${cur.name}'s actions and dialogue to the player.${nextPart}`,
        priority: 945,
      });
    } else {
      const hint = typeof cur.flags?.aiBehaviorHint === 'string' && cur.flags.aiBehaviorHint.trim()
        ? ` (${cur.flags.aiBehaviorHint.trim()})`
        : '';
      lines.push({
        text: `Current Turn (Round ${turnInfo.round}): ${cur.name} (AI-Controlled ${roleLabel}) — act in-character for ${cur.name}${hint}.${nextPart}`,
        priority: 945,
      });
    }
  }
  const guardedPlayers = Object.values(store.actors).filter(
    (a) => a.inScene && a.playerControlled && !(turnInfo.active && turnInfo.currentActor?.id === a.id)
  );
  if (guardedPlayers.length > 0) {
    lines.push({
      text: `Player-Controlled (do NOT write actions, decisions, or dialogue for): ${guardedPlayers.map((a) => a.name).join(', ')}.`,
      priority: 940,
    });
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
      if (!matchesSceneMode(f.narrative?.modes, modeKey)) continue;
      const val = store.stage.fields[f.key];
      if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
      lines.push({ text: `${f.label}: ${formatStageVal(val)}`, priority: f.narrative.priority ?? 75 });
    }
  }

  for (const c of view.activeConstraints) lines.push(c);
  for (const s of view.stateCues) lines.push(s);
  for (const z of view.damagedZones) lines.push(z);

  if (actor && modeCtx?.includeUniformPenaltiesInAn !== false) {
    const slotPen = computeSlotGroupPenalties(compiled, store, actorId);
    if (slotPen.missingSlots.length > 0) {
      const penTag = slotPen.dieMod !== 0 ? `${slotPen.dieMod} die` : `${slotPen.resultMod} result`;
      lines.push({
        text: `Uniform/Gear Penalty (${penTag}): ${slotPen.missingSlots.map((s) => `${s.label} (${s.reason})`).join(', ')}`,
        priority: prioOv?.uniformPenalties ?? 82,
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
