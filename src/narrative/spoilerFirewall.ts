import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { getActiveSceneMode, matchesSceneMode } from '../engine/stage.ts';
import { getEffectiveConditions } from '../engine/timeAndSafety.ts';
import { getActiveActorItemDefs } from '../manifest/itemEffects.ts';
import { getActorComputed } from '../state/cache.ts';

export interface StorytellerLine {
  text: string;
  priority: number;
}

export interface StorytellerView {
  hiddenCursesBlocked: number;
  activeConstraints: StorytellerLine[];
  stateCues: StorytellerLine[];
  benchmarks: string[];
  inSceneRelations: StorytellerLine[];
  safetyLines: string[];
  safetyVeils: string[];
  damagedZones: StorytellerLine[];
}

function interp(template: string, vars: Record<string, any>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}|\{\s*(\w+)\s*\}/g, (_m, k1, k2) => String(vars[k1 || k2] ?? ''));
}

/**
 * Central Spoiler Firewall projecting only Storyteller-safe cues from state.
 */
export function projectStorytellerView(
  compiled: CompiledRuleset,
  store: StoreState,
  opts: { actorId?: string } = {}
): StorytellerView {
  const actorId = opts.actorId || store.activeActorId;
  const actor = store.actors[actorId];
  const view: StorytellerView = {
    hiddenCursesBlocked: 0,
    activeConstraints: [],
    stateCues: [],
    benchmarks: [],
    inSceneRelations: [],
    safetyLines: [...(compiled.manifest.safetyOverride?.lines || [])],
    safetyVeils: [...(compiled.manifest.safetyOverride?.veils || [])],
    damagedZones: [],
  };
  if (!actor) return view;

  const computed = getActorComputed(compiled, store, actorId);
  const activeMode = getActiveSceneMode(compiled, store);
  const modeKey = activeMode?.key || '';
  const prioOv = activeMode?.def.context?.priorityOverrides;

  // Rule 1: CurseDef Spoiler Firewall (revealed + removalKnown)
  for (const item of actor.inventory || []) {
    const curse = item.curse;
    if (!curse) continue;
    const isHidden = Boolean(curse.hiddenUntilEquipped || curse.narrative?.secretUntilRevealed);
    const isRevealed = !isHidden || actor.revealedCurses.includes(item.key);
    if (!isRevealed) {
      view.hiddenCursesBlocked++;
      continue;
    }
    if (curse.narrative?.proseCue && curse.narrative.exposeTo !== 'none' && matchesSceneMode(curse.narrative.modes, modeKey)) {
      view.activeConstraints.push({
        text: curse.narrative.proseCue,
        priority: prioOv?.constraints ?? curse.narrative.priority ?? 85,
      });
    }
    // Never emit removalRules unless explicitly discovered (removalKnown)
    if (actor.knownCurseRemovals.includes(item.key) && Array.isArray(curse.removalRules) && curse.removalRules.length > 0 && matchesSceneMode(curse.narrative?.modes, modeKey)) {
      view.activeConstraints.push({
        text: `Known removal: ${curse.removalRules.map((r: any) => r.proseCue || r.kind).join(', ')}.`,
        priority: prioOv?.constraints ?? 40,
      });
    }
  }

  // Rule 2: Active restraints & LockDef observable surface only (NEVER DCs/timers/escapeRateMult)
  for (const ar of actor.activeRestraints || []) {
    const rDef = compiled.manifest.restraints?.restraints?.[ar.key];
    if (!rDef) continue;
    if (rDef.narrative?.proseCue && rDef.narrative.exposeTo !== 'none' && matchesSceneMode(rDef.narrative.modes, modeKey)) {
      view.activeConstraints.push({
        text: rDef.narrative.proseCue,
        priority: prioOv?.constraints ?? rDef.narrative.priority ?? 95,
      });
    }
    if (ar.lockState?.locked && rDef.lock?.narrative?.proseCue && rDef.lock.narrative.exposeTo !== 'none' && matchesSceneMode(rDef.lock.narrative.modes, modeKey)) {
      view.activeConstraints.push({
        text: rDef.lock.narrative.proseCue,
        priority: prioOv?.constraints ?? rDef.lock.narrative.priority ?? 80,
      });
    }
  }

  // Rule 3: Effective conditions only (mutually suspended opposed conditions omitted)
  const effective = getEffectiveConditions(compiled, store, actorId);
  for (const c of effective) {
    const cDef = compiled.conditionMap.get(c.key);
    if (cDef?.narrative?.proseCue && cDef.narrative.exposeTo !== 'none' && matchesSceneMode(cDef.narrative.modes, modeKey)) {
      view.activeConstraints.push({
        text: cDef.narrative.proseCue,
        priority: prioOv?.constraints ?? cDef.narrative.priority ?? 80,
      });
    }
  }

  // Active item & item mode narrative cues (+ locked restraint-item lock cues)
  for (const iDef of getActiveActorItemDefs(compiled, store, actor)) {
    const inv = (actor.inventory || []).find((i) => i.key === iDef.key && i.equipped);
    if (inv?.lockState?.locked && iDef.restraint?.lock?.narrative?.proseCue && iDef.restraint.lock.narrative.exposeTo !== 'none' && matchesSceneMode(iDef.restraint.lock.narrative.modes, modeKey)) {
      view.activeConstraints.push({
        text: iDef.restraint.lock.narrative.proseCue,
        priority: prioOv?.constraints ?? iDef.restraint.lock.narrative.priority ?? 80,
      });
    }
    if (iDef.narrative?.proseCue && iDef.narrative.exposeTo !== 'none' && matchesSceneMode(iDef.narrative.modes, modeKey)) {
      const blocked = Boolean(iDef.narrative.secretUntilRevealed) && !actor.revealedCurses.includes(iDef.key);
      if (!blocked) {
        view.activeConstraints.push({
          text: iDef.narrative.proseCue,
          priority: prioOv?.constraints ?? iDef.narrative.priority ?? 76,
        });
      }
    }
    if (!iDef.modes?.length) continue;
    const modeId = actor.itemModes?.[iDef.key] || iDef.modes[0].id;
    const mode = iDef.modes.find((m) => m.id === modeId);
    if (mode?.narrative?.proseCue && mode.narrative.exposeTo !== 'none' && matchesSceneMode(mode.narrative.modes, modeKey)) {
      view.activeConstraints.push({
        text: mode.narrative.proseCue,
        priority: prioOv?.constraints ?? mode.narrative.priority ?? 78,
      });
    }
  }

  // Resource stateBands
  for (const rDef of compiled.manifest.resources || []) {
    if (!Array.isArray(rDef.stateBands) || rDef.stateBands.length === 0) continue;
    const val = actor.res[rDef.key] ?? 0;
    const max = actor.resMax[rDef.key] ?? 0;
    const pct = max > 0 ? (val / max) * 100 : 0;
    for (const band of rDef.stateBands) {
      if (!matchesSceneMode(band.modes, modeKey)) continue;
      const okMin = band.min === undefined || val >= band.min;
      const okMax = band.max === undefined || val <= band.max;
      const okPct = band.maxPct === undefined || pct <= band.maxPct;
      if (okMin && okMax && okPct) {
        view.stateCues.push({ text: band.anCue, priority: prioOv?.stateCues ?? band.priority ?? 70 });
        break;
      }
    }
  }

  // Track stateBands (clocks, progress tracks, discrete boxes)
  if (compiled.featureFlags?.tracks !== false) {
    for (const tDef of compiled.manifest.tracks || []) {
      if (!Array.isArray(tDef.stateBands) || tDef.stateBands.length === 0) continue;
      const val = store.tracks[tDef.key] ?? 0;
      const max =
        tDef.style === 'clock' && typeof tDef.segments === 'number'
          ? tDef.segments
          : tDef.style === 'progress' && typeof tDef.boxes === 'number'
            ? tDef.boxes * (tDef.ticksPerBox || 4)
            : tDef.style === 'discrete_boxes' && Array.isArray(tDef.boxValues)
              ? tDef.boxValues.length
              : (tDef.segments ?? tDef.boxes ?? 0);
      const pct = max > 0 ? (val / max) * 100 : 0;
      for (const band of tDef.stateBands) {
        if (!matchesSceneMode(band.modes, modeKey)) continue;
        const okMin = band.min === undefined || val >= band.min;
        const okMax = band.max === undefined || val <= band.max;
        const okPct = band.maxPct === undefined || pct <= band.maxPct;
        if (okMin && okMax && okPct) {
          view.stateCues.push({ text: band.anCue, priority: prioOv?.stateCues ?? band.priority ?? 70 });
          break;
        }
      }
    }
  }

  // Attribute benchmarks
  for (const aDef of compiled.manifest.attributes || []) {
    if (!Array.isArray(aDef.benchmarks) || aDef.benchmarks.length === 0) continue;
    const val = computed.attr[aDef.key] ?? aDef.defaultValue;
    const sorted = [...aDef.benchmarks].sort((a, b) => a.max - b.max);
    const hit = sorted.find((b) => val <= b.max) || sorted[sorted.length - 1];
    if (hit) view.benchmarks.push(`${aDef.label}: ${hit.prose}`);
  }

  // Damaged body zones only
  for (const [zKey, hp] of Object.entries(actor.bodyPartHp || {})) {
    const zDef = compiled.zoneMap.get(zKey);
    if (zDef?.crippledCue && hp <= 0 && matchesSceneMode(zDef.narrative?.modes, modeKey)) {
      view.damagedZones.push({ text: zDef.crippledCue, priority: prioOv?.damagedZones ?? zDef.narrative?.priority ?? 85 });
    }
  }

  // Rule 5: Relationships filtered to inScene actors only
  for (const edge of store.relationships || []) {
    const fromActor = store.actors[edge.from];
    const toActor = store.actors[edge.to];
    if (!fromActor || !toActor || fromActor.id === toActor.id || !fromActor.inScene || !toActor.inScene) continue;
    const eDef = compiled.manifest.relationships?.edgeTypes.find((e) => e.key === edge.edgeType);
    if (eDef?.proseTemplate && matchesSceneMode(eDef.modes, modeKey)) {
      view.inSceneRelations.push({
        text: interp(eDef.proseTemplate, { from: fromActor.name, to: toActor.name, value: edge.value }),
        priority: prioOv?.relations ?? eDef.priority ?? 865,
      });
    }
  }

  return view;
}
