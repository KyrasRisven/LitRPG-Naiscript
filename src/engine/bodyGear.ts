import { APPEARANCE_SLOT_MAP } from '../core/appearanceSlots.ts';
import { createRng } from '../core/rng.ts';
import type { ActorRuntimeState, CompiledRuleset, GarmentState, ItemDef, RestraintDef, Rng, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { aggregateActorItemMods } from '../manifest/itemEffects.ts';
import { getActorComputed } from '../state/cache.ts';
import { executeHookActions } from './hooks.ts';
import { runCheck } from './resolution.ts';
import { applyResourceDelta } from './transactions.ts';

export const GARMENT_STATES: readonly GarmentState[] = ['intact', 'disheveled', 'shifted', 'removed'];

export function getItemGarmentState(item: Record<string, any> | undefined): GarmentState {
  if (!item || !item.equipped) return 'removed';
  if (item.garmentState === 'disheveled' || item.garmentState === 'shifted' || item.garmentState === 'removed') {
    return item.garmentState;
  }
  return 'intact';
}

function getLayerOrder(compiled: CompiledRuleset, layerId?: string): number {
  if (!layerId) return 0;
  const found = (compiled.manifest.equipment?.layers || []).find((l) => l.id === layerId);
  return found ? found.order : 0;
}

export interface ActiveRestraintView {
  key: string;
  label: string;
  source: 'restraint' | 'item';
  durability: number;
  tightness: number;
  progress: number;
  lockState?: { locked: boolean; lockType?: string; keyholder?: string; unlockAtMinutes?: number };
  def: RestraintDef;
  raw: Record<string, any>;
}

export function getLockingCoverItem(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState | undefined,
  targetSlotOrInv: string | Record<string, any>
): Record<string, any> | undefined {
  if (!actor) return undefined;
  const targetSlot = typeof targetSlotOrInv === 'string'
    ? targetSlotOrInv
    : String(targetSlotOrInv?.slot || '');
  if (!targetSlot) return undefined;
  for (const cover of actor.inventory || []) {
    if (!cover?.equipped || cover === targetSlotOrInv) continue;
    const isCoverLocked = Boolean(cover.locked || cover.lockState?.locked || cover.bound || cover.curse?.bindOnEquip);
    if (!isCoverLocked) continue;
    const coverDef = compiled.manifest.items?.[cover.key];
    const occludesExplicit = Array.isArray(coverDef?.appearance?.occludesSlots) && coverDef!.appearance!.occludesSlots!.includes(targetSlot as any);
    const occludesSlotDef = Boolean(APPEARANCE_SLOT_MAP[cover.slot as keyof typeof APPEARANCE_SLOT_MAP]?.occludes?.includes(targetSlot as any));
    if (occludesExplicit || occludesSlotDef) return cover;
  }
  return undefined;
}

export function initItemRestraintState(
  compiled: CompiledRuleset,
  store: StoreState,
  inv: Record<string, any>,
  def: ItemDef | undefined,
  opts: { lockType?: string; keyholder?: string; tighten?: boolean; engageLock?: boolean } = {}
): void {
  const rc = def?.restraint;
  if (!rc) return;
  const isCursed = Boolean(def?.cursed || inv.curse?.bindOnEquip);
  const hasLock = Boolean(rc.lock || opts.lockType);
  if (hasLock && !opts.engageLock && !isCursed) {
    // Lockable gear equips unlocked by default unless cursed or forcibly locked
    return;
  }
  if (rc.bindOnEquip !== false || opts.engageLock) {
    inv.bound = true;
    if (opts.tighten) {
      inv.tightness = Math.min(rc.maxTightness ?? 5, (inv.tightness ?? rc.tightness ?? 1) + 1);
    } else {
      inv.tightness = inv.tightness ?? rc.tightness ?? 1;
    }
    inv.progress = inv.progress ?? 0;
  }
  const lockType = opts.lockType || rc.lock?.lockType;
  if (hasLock) {
    if (!inv.lockState || !inv.lockState.locked) {
      inv.lockState = {
        locked: true,
        lockType,
        ...(opts.keyholder ? { keyholder: opts.keyholder } : {}),
        ...(typeof rc.lock?.unlockAtMinutes === 'number'
          ? { unlockAtMinutes: store.world.timeMinutes + rc.lock.unlockAtMinutes }
          : {}),
      };
    }
    inv.locked = true;
  }
  const defaultMaxWear = compiled.manifest.equipment?.defaultWearModel?.max ?? 100;
  if (inv.wear === undefined) inv.wear = defaultMaxWear;
}

export function lockInventoryItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrName: string
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const q = String(keyOrName || '').trim().toLowerCase();
  const inv = (actor.inventory || []).find(
    (i) => i?.equipped && (String(i.key || '').toLowerCase() === q || String(i.name || '').toLowerCase() === q)
  );
  if (!inv) return { ok: false, message: `Item '${keyOrName}' is not equipped.` };
  const def = compiled.manifest.items?.[inv.key];
  if (!def?.restraint) return { ok: false, message: `${def?.name || inv.name} cannot be locked.` };
  initItemRestraintState(compiled, store, inv, def, { engageLock: true });
  store.stateRev++;
  return { ok: true, message: `Locked ${def.name} on.` };
}

export function getActiveRestraints(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState | undefined
): ActiveRestraintView[] {
  if (!actor) return [];
  const out: ActiveRestraintView[] = [];
  const defaultMaxWear = compiled.manifest.equipment?.defaultWearModel?.max ?? 100;

  for (const ar of actor.activeRestraints || []) {
    const rDef = compiled.manifest.restraints?.restraints?.[ar.key];
    if (!rDef) continue;
    out.push({
      key: ar.key,
      label: ar.key,
      source: 'restraint',
      durability: ar.durability ?? 100,
      tightness: ar.tightness ?? rDef.tightness ?? 1,
      progress: ar.progress ?? 0,
      lockState: ar.lockState,
      def: rDef,
      raw: ar,
    });
  }

  for (const inv of actor.inventory || []) {
    if (!inv?.equipped) continue;
    const iDef = compiled.manifest.items?.[inv.key];
    const rc = iDef?.restraint;
    if (!iDef || !rc || !inv.bound) continue;
    const normDef: RestraintDef = {
      zones: Array.isArray(rc.zones) ? rc.zones : (iDef.slot ? [iDef.slot] : []),
      layerId: iDef.layerId || 'gear_and_bonds',
      tightness: rc.tightness ?? 1,
      maxTightness: rc.maxTightness,
      wear: defaultMaxWear,
      cutResistant: rc.cutResistant,
      blocksCapabilities: Array.isArray(iDef.blocksCapabilities) ? iDef.blocksCapabilities : [],
      lock: rc.lock,
      narrative: iDef.narrative,
      appearance: iDef.appearance,
      escapeMethods: Array.isArray(rc.escapeMethods) && rc.escapeMethods.length > 0
        ? rc.escapeMethods
        : [{ method: 'struggle' }],
      onTurnTick: rc.onTurnTick,
    };
    out.push({
      key: iDef.key,
      label: String(inv.name || iDef.name || iDef.key),
      source: 'item',
      durability: typeof inv.wear === 'number' ? inv.wear : defaultMaxWear,
      tightness: typeof inv.tightness === 'number' ? inv.tightness : (rc.tightness ?? 1),
      progress: typeof inv.progress === 'number' ? inv.progress : 0,
      lockState: inv.lockState,
      def: normDef,
      raw: inv,
    });
  }

  return out;
}

export function equipItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  item: Record<string, any>
): { ok: boolean; revealedCurse?: boolean } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false };
  let existing = actor.inventory.find((i) => i.key === item.key);
  if (!existing) {
    existing = { ...item };
    actor.inventory.push(existing);
  } else {
    Object.assign(existing, item);
  }
  existing.equipped = true;
  existing.garmentState =
    existing.garmentState && existing.garmentState !== 'removed'
      ? existing.garmentState
      : 'intact';
  const iDef = compiled.manifest.items?.[existing.key];
  if (iDef?.restraint) {
    initItemRestraintState(compiled, store, existing, iDef);
  }

  let revealedCurse = false;
  if (existing.curse?.bindOnEquip && existing.curse?.hiddenUntilEquipped) {
    if (!actor.revealedCurses.includes(existing.key)) {
      actor.revealedCurses.push(existing.key);
    }
    revealedCurse = true;
  }
  store.stateRev++;
  return { ok: true, revealedCurse };
}

export function isSlotOccluded(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  slot: string
): boolean {
  const actor = store.actors[actorId];
  if (!actor) return false;
  if (!compiled.manifest.restraints?.enforceOuterLayerOcclusion) return false;
  const targetItem = actor.inventory.find((i) => i.equipped && (i.slot === slot || i.key === slot));
  const defaultLayerId =
    compiled.manifest.equipment?.defaultLayerId ||
    compiled.manifest.equipment?.layers?.[0]?.id ||
    'clothing';
  const targetOrder = getLayerOrder(compiled, targetItem?.layerId || defaultLayerId);

  for (const ar of actor.activeRestraints || []) {
    const rDef = compiled.manifest.restraints?.restraints?.[ar.key];
    if (!rDef) continue;
    const layer = (compiled.manifest.equipment?.layers || []).find((l) => l.id === rDef.layerId);
    if (layer?.occludesLower && layer.order > targetOrder) return true;
  }
  for (const other of actor.inventory || []) {
    if (!other.equipped || other === targetItem) continue;
    const layer = (compiled.manifest.equipment?.layers || []).find((l) => l.id === other.layerId);
    if (layer?.occludesLower && layer.order > targetOrder) return true;
  }
  return false;
}

export function unequipItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  slotOrKey: string
): { ok: boolean; reason?: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, reason: 'actor_not_found' };
  const item = actor.inventory.find((i) => i.equipped && (i.slot === slotOrKey || i.key === slotOrKey));
  if (!item) return { ok: false, reason: 'not_equipped' };
  if (isSlotOccluded(compiled, store, actorId, item.slot || item.key)) {
    return { ok: false, reason: 'occluded' };
  }
  if (item.curse && (item.curse.bindOnEquip || item.curse.preventsSlotReplace)) {
    return { ok: false, reason: 'cursed' };
  }
  if (item.locked === true || item.lockState?.locked) {
    return { ok: false, reason: 'locked' };
  }
  if (item.bound === true) {
    return { ok: false, reason: 'bound' };
  }
  if (getLockingCoverItem(compiled, actor, item)) {
    return { ok: false, reason: 'locked_by_cover' };
  }
  item.equipped = false;
  item.garmentState = 'removed';
  store.stateRev++;
  return { ok: true };
}

export function getActiveCapabilities(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): Set<string> {
  const actor = store.actors[actorId];
  const caps = new Set(getActorComputed(compiled, store, actorId).capabilities);
  const traitDefs = (compiled.manifest as any).traits;
  if (actor && Array.isArray(traitDefs)) {
    for (const tKey of actor.traits || []) {
      const td = traitDefs.find((t: any) => t.key === tKey);
      for (const cap of td?.bypassCapabilities || []) caps.add(cap);
    }
  }
  return caps;
}

export function damageItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  slotOrKey: string,
  amount: number,
  damageType?: string
): { curWear: number; maxWear: number; pct: number; bandLabel?: string; appliedCondition?: string } {
  const actor = store.actors[actorId];
  const item = actor?.inventory.find((i) => i.slot === slotOrKey || i.key === slotOrKey);
  if (!actor || !item) return { curWear: 0, maxWear: 0, pct: 0 };

  const wearDef = item.wearModel || compiled.manifest.equipment?.defaultWearModel;
  if (wearDef?.kind === 'by_damage_type' && damageType && wearDef.byDamageType && wearDef.byDamageType[damageType] === null) {
    const maxW = Number(item.maxWear ?? wearDef.max ?? 100);
    const curW = Number(item.wear ?? maxW);
    return { curWear: curW, maxWear: maxW, pct: maxW > 0 ? Math.round((curW / maxW) * 100) : 0 };
  }

  const maxWear = Number(item.maxWear ?? wearDef?.max ?? 100);
  const curWear = Math.max(0, Number(item.wear ?? maxWear) - Math.max(0, amount));
  item.maxWear = maxWear;
  item.wear = curWear;
  const pct = maxWear > 0 ? Math.round((curWear / maxWear) * 100) : 0;

  let bandLabel: string | undefined;
  let appliedCondition: string | undefined;
  const bands = [...(wearDef?.degradationBands || [])].sort((a, b) => a.maxPct - b.maxPct);
  for (const b of bands) {
    if (pct <= b.maxPct) {
      bandLabel = b.label;
      if (b.applyCondition) {
        appliedCondition = b.applyCondition;
        if (!actor.conditions.some((c) => c.key === b.applyCondition)) {
          actor.conditions.push({ key: b.applyCondition, unit: 'permanent' });
        }
      }
      break;
    }
  }
  store.stateRev++;
  return { curWear, maxWear, pct, bandLabel, appliedCondition };
}

export function applyRestraint(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  restraintKey: string
): { ok: boolean } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false };
  const rDef = compiled.manifest.restraints?.restraints?.[restraintKey];
  if (rDef) {
    const maxWear = typeof rDef.wear === 'number' ? rDef.wear : rDef.wear.max ?? 100;
    actor.activeRestraints.push({
      key: restraintKey,
      durability: maxWear,
      tightness: rDef.tightness,
      progress: 0,
      lockState: rDef.lock
        ? {
            locked: true,
            lockType: rDef.lock.lockType,
            unlockAtMinutes:
              typeof rDef.lock.unlockAtMinutes === 'number'
                ? store.world.timeMinutes + rDef.lock.unlockAtMinutes
                : undefined,
          }
        : undefined,
    });
    store.stateRev++;
    return { ok: true };
  }
  const iDef = compiled.manifest.items?.[restraintKey];
  if (iDef?.restraint) {
    let inv = actor.inventory.find((i) => i.key === iDef.key);
    const defaultMaxWear = compiled.manifest.equipment?.defaultWearModel?.max ?? 100;
    if (!inv) {
      inv = {
        key: iDef.key,
        name: iDef.name,
        slot: iDef.slot || 'equipped_item',
        layerId: iDef.layerId || 'gear_and_bonds',
        equipped: true,
        wear: defaultMaxWear,
        maxWear: defaultMaxWear,
      };
      actor.inventory.push(inv);
    } else {
      inv.equipped = true;
    }
    initItemRestraintState(compiled, store, inv, iDef, { engageLock: true, tighten: Boolean(inv.bound) });
    store.stateRev++;
    return { ok: true };
  }
  return { ok: false };
}

export function unlockItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  restraintKey: string,
  opts: { method?: string; keyTag?: string } = {}
): { ok: boolean; reason?: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, reason: 'not_locked' };
  const view = getActiveRestraints(compiled, actor).find((r) => r.key === restraintKey);
  if (!view || !view.def.lock) return { ok: false, reason: 'not_locked' };
  const ar = view.raw;
  const lock = view.def.lock;
  const finishUnlock = () => {
    if (ar.lockState) ar.lockState.locked = false;
    if (view.source === 'item') {
      ar.locked = false;
      ar.bound = false;
    }
    store.stateRev++;
    return { ok: true };
  };

  if (opts.keyTag && Array.isArray(lock.keyTags) && lock.keyTags.includes(opts.keyTag)) {
    return finishUnlock();
  }
  if (typeof ar.lockState?.unlockAtMinutes === 'number' && store.world.timeMinutes >= ar.lockState.unlockAtMinutes) {
    return finishUnlock();
  }
  if (opts.method === 'pick') {
    if (!lock.pickable) return { ok: false, reason: 'not_pickable' };
    if (lock.requiresExpr) {
      const computed = getActorComputed(compiled, store, actorId);
      const okReq = Boolean(evalExpr(lock.requiresExpr, { actor, res: actor.res, attr: computed.attr, mod: computed.mod, derived: computed.derived }).value);
      if (!okReq) return { ok: false, reason: 'requirements_not_met' };
    }
    return finishUnlock();
  }
  return { ok: false, reason: 'locked' };
}

export interface AllyRescueAssessment {
  canRescue: boolean;
  rescuerId?: string;
  rescuerName?: string;
  present: boolean;
  able: boolean;
  willing: boolean;
  reason: string;
  cue: string;
}

const FRIENDLY_EDGE_TYPES = new Set(['trust', 'affection', 'loyalty', 'ally', 'bond', 'friendship']);

export function getEligibleRescueAllies(
  _compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): ActorRuntimeState[] {
  const actor = store.actors[actorId];
  if (!actor) return [];
  const actorFac = String(actor.faction || '').trim().toLowerCase();
  const actorIsHostile = actorFac === 'hostile' || actorFac === 'enemy';
  const actorNeutral = !actorFac || actorFac === 'neutral';

  const friendlyIds = new Set<string>();
  for (const rel of store.relationships || []) {
    const et = String(rel.edgeType || '').trim().toLowerCase();
    if (!FRIENDLY_EDGE_TYPES.has(et)) continue;
    if (Number(rel.value ?? 0) < 1) continue;
    if (rel.from === actorId) friendlyIds.add(rel.to);
    if (rel.to === actorId) friendlyIds.add(rel.from);
  }

  const allies = Object.values(store.actors).filter((cand) => {
    if (!cand || cand.id === actorId || !cand.inScene) return false;
    const candFac = String(cand.faction || '').trim().toLowerCase();
    if (candFac === 'hostile' || candFac === 'enemy') return false;
    if (!actorNeutral && !actorIsHostile && candFac === actorFac) return true;
    if (!actorIsHostile && (candFac === 'party' || candFac === 'ally')) return true;
    if (String(cand.role || '').trim().toLowerCase() === 'companion') return true;
    if (actor.playerControlled && cand.playerControlled) return true;
    if (friendlyIds.has(cand.id)) return true;
    return false;
  });

  return allies.sort((a, b) => {
    const aDown = (a.res?.hp ?? 1) <= 0 ? 1 : 0;
    const bDown = (b.res?.hp ?? 1) <= 0 ? 1 : 0;
    if (aDown !== bDown) return aDown - bDown;
    const aBound = (a.activeRestraints?.length || 0) > 0 ? 1 : 0;
    const bBound = (b.activeRestraints?.length || 0) > 0 ? 1 : 0;
    return aBound - bBound;
  });
}

export function buildAllyRescuePrompt(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  restraintKey: string,
  recentStory: string
): { systemPrompt: string; userPrompt: string; allies: ActorRuntimeState[] } {
  const actor = store.actors[actorId];
  const view = getActiveRestraints(compiled, actor).find((r) => r.key === restraintKey);
  const allies = getEligibleRescueAllies(compiled, store, actorId);
  const coverLock = actor && view ? getLockingCoverItem(compiled, actor, view.raw) : undefined;
  const stageName = store.stage?.name || 'Current Scene';
  const stageMode = store.stage?.mode || '';

  const allyLines = allies.map((cand) => {
    const hp = cand.res?.hp;
    const hpMax = cand.resMax?.hp;
    const hpStr = typeof hp === 'number' ? (hpMax ? `HP ${hp}/${hpMax}` : `HP ${hp}`) : 'HP ?';
    const downed = typeof hp === 'number' && hp <= 0 ? ' [DOWNED]' : '';
    const candRestraints = getActiveRestraints(compiled, cand).map((r) => r.label);
    const conds = (cand.conditions || []).map((c) => c.key);
    let capsNote = '';
    try {
      const cc = getActorComputed(compiled, store, cand.id);
      const baseCaps = compiled.manifest.equipment?.capabilities || [];
      const blocked = baseCaps.filter((cap) => !cc.capabilities.has(cap));
      if (blocked.length > 0) capsNote = ` blocked:[${blocked.join(',')}]`;
    } catch {
      capsNote = '';
    }
    const rels = (store.relationships || [])
      .filter((r) => (r.from === cand.id && r.to === actorId) || (r.from === actorId && r.to === cand.id))
      .map((r) => `${r.edgeType}:${r.value}`);
    const hint = typeof cand.flags?.aiBehaviorHint === 'string' && cand.flags.aiBehaviorHint.trim()
      ? ` hint:"${cand.flags.aiBehaviorHint.trim()}"`
      : '';
    return `- id="${cand.id}" name="${cand.name}" role=${cand.role} faction=${cand.faction || 'none'} ${hpStr}${downed}`
      + (candRestraints.length ? ` restraints:[${candRestraints.join(', ')}]` : ' unrestrained')
      + (conds.length ? ` conds:[${conds.join(', ')}]` : '')
      + capsNote
      + (rels.length ? ` rels:[${rels.join(', ')}]` : '')
      + hint;
  });

  const lockBits: string[] = [];
  if (view?.lockState?.locked) lockBits.push(`locked (${view.lockState.lockType || 'simple'})`);
  if (view?.lockState?.keyholder) lockBits.push(`keyholder: ${view.lockState.keyholder}`);
  if (coverLock) lockBits.push(`covered by locked ${coverLock.name || coverLock.key}`);

  const storyExcerpt = String(recentStory || '').trim().slice(-1400);
  const systemPrompt = [
    'You are an impartial TTRPG referee judging an Ally Rescue attempt.',
    'Determine if ANY listed ally is currently: (1) present/nearby in the scene, (2) physically able to unlock or free the bound character (not downed, unconscious, pinned, or too heavily bound), and (3) willing right now given the recent story, relationships, and personality.',
    'Return STRICT JSON ONLY with no prose outside the JSON:',
    '{"canRescue":boolean,"rescuerId":"string","rescuerName":"string","present":boolean,"able":boolean,"willing":boolean,"reason":"short reason","cue":"1 concise narrative cue sentence"}',
  ].join(' ');

  const userPrompt = [
    `Scene: ${stageName}${stageMode ? ` (${stageMode})` : ''}`,
    `Bound character: ${actor?.name || actorId}`,
    `Restraint: ${view?.label || restraintKey}${lockBits.length ? ` [${lockBits.join('; ')}]` : ''}`,
    `Eligible allies:\n${allyLines.length ? allyLines.join('\n') : '(none)'}`,
    `Recent story:\n${storyExcerpt || '(No recent story text available; judge from live ally state and relationships.)'}`,
  ].join('\n\n');

  return { systemPrompt, userPrompt, allies };
}

export function parseAllyRescueJson(
  rawText: string,
  allies: ActorRuntimeState[]
): AllyRescueAssessment {
  const fallback: AllyRescueAssessment = {
    canRescue: false,
    present: false,
    able: false,
    willing: false,
    reason: 'Could not verify ally rescue response.',
    cue: '',
  };
  const stripped = String(rawText || '')
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start < 0 || end <= start) return fallback;
  let obj: any;
  try {
    obj = JSON.parse(stripped.slice(start, end + 1));
  } catch {
    return fallback;
  }
  const present = obj.present !== false;
  const able = obj.able !== false;
  const willing = obj.willing !== false;
  const canRescue = Boolean(obj.canRescue) && present && able && willing;

  let matched: ActorRuntimeState | undefined;
  const rawId = typeof obj.rescuerId === 'string' ? obj.rescuerId.trim().toLowerCase() : '';
  const rawName = typeof obj.rescuerName === 'string' ? obj.rescuerName.trim().toLowerCase() : '';
  if (rawId) matched = allies.find((a) => a.id.toLowerCase() === rawId);
  if (!matched && rawName) {
    matched = allies.find((a) => a.name.toLowerCase() === rawName)
      || allies.find((a) => a.name.toLowerCase().includes(rawName) || rawName.includes(a.name.toLowerCase()));
  }
  if (!matched && canRescue && allies.length > 0) matched = allies[0];

  const reason = String(obj.reason || (canRescue ? 'An ally is able and willing to help.' : 'No ally is able and willing to help right now.'))
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 200);
  const cue = String(obj.cue || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 240);

  return {
    canRescue,
    ...(matched ? { rescuerId: matched.id, rescuerName: matched.name } : {}),
    present,
    able,
    willing,
    reason,
    cue,
  };
}

export function attemptEscape(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  restraintKey: string,
  method: string,
  opts: { fixedRoll?: number; rescueApproved?: boolean; rescuerId?: string } = {},
  deps: { rng?: Rng } = {}
): { escaped: boolean; roll: number; dc: number; reason?: string } {
  const rng = deps.rng ?? createRng();
  const actor = store.actors[actorId];
  const view = getActiveRestraints(compiled, actor).find((r) => r.key === restraintKey);
  const ar = view?.raw;
  const rDef = view?.def;
  const em = rDef?.escapeMethods.find((m) => m.method === method);
  if (!actor || !view || !ar || !rDef || !em) return { escaped: false, roll: 0, dc: 0 };

  if (method === 'ally_rescue' && getEligibleRescueAllies(compiled, store, actorId).length === 0) {
    return { escaped: false, roll: 0, dc: 0, reason: 'no_allies' };
  }

  const computed = getActorComputed(compiled, store, actorId);
  const ctx = {
    actor,
    self: actor,
    item: ar,
    res: actor.res,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    capabilities: computed.capabilities,
  };

  if (em.costResource && em.costExpr) {
    const cost = Math.abs(Number(evalExpr(em.costExpr, ctx, { rng }).value ?? 0));
    applyResourceDelta(compiled, store, { targetId: actorId, resource: em.costResource, delta: -cost, sourceTag: method }, { rng });
  }

  const rs = compiled.manifest.restraints;
  const hasExplicitDcOrCheck = Boolean(
    em.dcExpr || em.checkId || (method === 'ally_rescue' && rs?.defaultAllyRescueCheckId)
  );
  const dc = Number(em.dcExpr ? evalExpr(em.dcExpr, ctx, { rng }).value : (rs?.defaultEscapeDc ?? 12));
  const tightnessPen = rs?.tightnessPenaltyPerStep
    ? -Math.max(0, (ar.tightness || 1) - 1) * rs.tightnessPenaltyPerStep
    : 0;
  const checkId =
    em.checkId ||
    (method === 'struggle'
      ? rs?.defaultStruggleCheckId
      : method === 'pick'
        ? rs?.defaultPickCheckId
        : method === 'cut'
          ? rs?.defaultCutCheckId
          : method === 'ally_rescue'
            ? rs?.defaultAllyRescueCheckId
            : undefined) ||
    compiled.manifest.resolution?.defaultCheckId;
  let roll: number;
  let succeeded: boolean;
  if (method === 'ally_rescue' && opts.rescueApproved && !hasExplicitDcOrCheck && typeof opts.fixedRoll !== 'number') {
    roll = dc;
    succeeded = true;
  } else if (typeof opts.fixedRoll === 'number') {
    roll = opts.fixedRoll + tightnessPen;
    succeeded = roll >= dc;
  } else if (checkId && compiled.manifest.resolution?.checks?.[checkId]) {
    const checkerId = method === 'ally_rescue' && opts.rescuerId && store.actors[opts.rescuerId]
      ? opts.rescuerId
      : actorId;
    const chk = runCheck(
      compiled,
      store,
      checkId,
      { actorId: checkerId, dc, resultMod: tightnessPen, silent: true },
      { rng }
    );
    roll = chk.total;
    succeeded = typeof chk.isFailure === 'boolean' ? !chk.isFailure : roll >= dc;
  } else {
    roll = rng.rollDie(20) + tightnessPen;
    succeeded = roll >= dc;
  }
  if (succeeded) {
    const mult = ar.lockState?.locked && rDef.lock?.escapeRateMult ? rDef.lock.escapeRateMult : 1;
    const prog = Number(em.progressExpr ? evalExpr(em.progressExpr, ctx, { rng }).value : 100) * mult;
    ar.progress = (ar.progress || 0) + prog;
    if (ar.progress >= 100 || !em.progressExpr) {
      if (view.source === 'restraint') {
        actor.activeRestraints = actor.activeRestraints.filter((r) => r.key !== restraintKey);
      } else {
        ar.bound = false;
        ar.locked = false;
        if (ar.lockState) ar.lockState.locked = false;
        ar.progress = 0;
        ar.equipped = false;
        ar.garmentState = 'removed';
        const iDef = compiled.manifest.items?.[restraintKey];
        if (iDef?.restraint?.destroyOnEscape) {
          actor.inventory = actor.inventory.filter((i) => i !== ar);
        }
      }
      store.stateRev++;
      return { escaped: true, roll, dc };
    }
    store.stateRev++;
    return { escaped: false, roll, dc };
  }

  if (em.onFail) {
    executeHookActions(compiled, store, em.onFail, ctx, { rng, applyResourceDelta });
  }
  return { escaped: false, roll, dc };
}

export function liftCurse(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  slotOrKey: string,
  attempt: { kind: string; tag?: string }
): { ok: boolean } {
  const actor = store.actors[actorId];
  const item = actor?.inventory.find((i) => i.slot === slotOrKey || i.key === slotOrKey);
  if (!actor || !item?.curse) return { ok: false };
  const rules = item.curse.removalRules || [];
  const matches = (r: any) => r.kind === attempt.kind && (!r.tagOrExpr || r.tagOrExpr === attempt.tag);
  const ok = item.curse.removalMode === 'all' ? rules.every(matches) : rules.some(matches);
  if (!ok) return { ok: false };
  delete item.curse;
  store.stateRev++;
  return { ok: true };
}

export function applyZoneDamage(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  zoneKey: string,
  damage: number
): { zoneHpAfter: number; mainLoss: number; vitalKill: boolean; disabledDistal: string[] } {
  const actor = store.actors[actorId];
  const zDef = compiled.zoneMap.get(zoneKey);
  if (!actor || !zDef) return { zoneHpAfter: 0, mainLoss: 0, vitalKill: false, disabledDistal: [] };

  const computed = getActorComputed(compiled, store, actorId);
  const mainKey = compiled.manifest.anatomy?.mainHpResourceKey || (actor.res.lp !== undefined ? 'lp' : 'hp');
  const maxZoneHp = zDef.hpExpr
    ? Math.max(1, Number(evalExpr(zDef.hpExpr, { actor, res: actor.res, resMax: actor.resMax, attr: computed.attr, mod: computed.mod, derived: computed.derived, biometrics: computed.biometrics }).value ?? 10))
    : 10;
  const curZoneHp = actor.bodyPartHp[zoneKey] ?? maxZoneHp;
  const zoneHpAfter = Math.max(0, curZoneHp - Math.max(0, damage));
  actor.bodyPartHp[zoneKey] = zoneHpAfter;

  const mainLoss = zDef.capMainHpLossToLocation ? Math.min(Math.max(0, damage), curZoneHp) : Math.max(0, damage);
  if (mainLoss > 0) {
    actor.res[mainKey] = Math.max(0, (actor.res[mainKey] ?? 0) - mainLoss);
  }

  const disabledDistal: string[] = [];
  if (zoneHpAfter <= 0 && Array.isArray(zDef.distalChildren)) {
    for (const child of zDef.distalChildren) {
      disabledDistal.push(child);
      if (!actor.disabledZones.includes(child)) actor.disabledZones.push(child);
    }
  }
  store.stateRev++;
  return {
    zoneHpAfter,
    mainLoss,
    vitalKill: Boolean(zDef.vital && zoneHpAfter <= 0),
    disabledDistal,
  };
}

export function computeFitSimilarity(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  garmentMeasurements: Record<string, number>
): number {
  const actor = store.actors[actorId];
  if (!actor) return 0;
  const computed = getActorComputed(compiled, store, actorId);
  const keys = Object.keys(garmentMeasurements);
  if (keys.length === 0) return 1;
  let sum = 0;
  for (const k of keys) {
    const a = Number(computed.biometrics[k] ?? 0);
    const g = Number(garmentMeasurements[k] ?? 0);
    const denom = Math.max(Math.abs(a), Math.abs(g), 1);
    sum += Math.max(0, 1 - Math.abs(a - g) / denom);
  }
  return Math.round((sum / keys.length) * 10000) / 10000;
}

export function getEncumbranceState(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  carriedWeight: number
): { tierKey: string; label: string; statMods: Record<string, number>; statMults: Record<string, number>; rollMods: Record<string, number> } {
  const tiers = compiled.manifest.inventoryBudget?.tiers || [];
  const actor = store.actors[actorId];
  const computed = getActorComputed(compiled, store, actorId);
  const ctx = { actor, attr: computed.attr, mod: computed.mod, derived: computed.derived, res: actor.res };
  for (const t of tiers) {
    const maxLoad = Number(evalExpr(t.maxLoadExpr, ctx).value ?? Infinity);
    if (carriedWeight <= maxLoad) {
      return {
        tierKey: t.key,
        label: t.label,
        statMods: { ...(t.statMods || {}) },
        statMults: { ...(t.statMults || {}) },
        rollMods: { ...(t.rollMods || {}) },
      };
    }
  }
  const last = tiers[tiers.length - 1];
  return last
    ? { tierKey: last.key, label: last.label, statMods: { ...(last.statMods || {}) }, statMults: { ...(last.statMults || {}) }, rollMods: { ...(last.rollMods || {}) } }
    : { tierKey: 'none', label: 'Unencumbered', statMods: {}, statMults: {}, rollMods: {} };
}

export interface SlotGroupPenaltyResult {
  dieMod: number;
  resultMod: number;
  missingSlots: Array<{
    groupId: string;
    slotKey: string;
    label: string;
    penalty: number;
    reason: 'missing' | 'damaged';
  }>;
  activeGroups: Array<{
    id: string;
    label: string;
    active: boolean;
    penalty: number;
    applyTo: string;
  }>;
}

/**
 * Evaluates all equipment slotGroups for missing or damaged slots (e.g., Maid RPG Uniform penalties).
 */
export function computeSlotGroupPenalties(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string
): SlotGroupPenaltyResult {
  const out: SlotGroupPenaltyResult = { dieMod: 0, resultMod: 0, missingSlots: [], activeGroups: [] };
  const actor = store.actors[actorId];
  if (!actor) return out;
  const computed = getActorComputed(compiled, store, actorId);
  const itemMods = aggregateActorItemMods(compiled, store, actor);
  const ctx = {
    actor,
    self: actor,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    res: actor.res,
    flags: actor.flags || {},
    world: store.world,
    stage: store.stage,
  };

  for (const group of compiled.manifest.equipment?.slotGroups || []) {
    const applyTo = group.penaltiesApplyTo || 'none';
    const hasPenaltySlots = (group.slots || []).some((s) => typeof s.missingPenalty === 'number' && s.missingPenalty !== 0);
    if (!hasPenaltySlots && applyTo === 'none') continue;

    const isGroupImmune =
      itemMods.immuneSlotGroupIds.has(group.id) ||
      itemMods.actsAsSlotGroupIds.has(group.id) ||
      ((group.isUniformGroup ?? group.id === 'uniform') && (itemMods.immuneUniformPenalty || itemMods.actsAsUniform));
    if (isGroupImmune) {
      out.activeGroups.push({ id: group.id, label: group.label, active: false, penalty: 0, applyTo });
      continue;
    }

    const active = group.penaltiesActiveWhen
      ? Boolean(evalExpr(group.penaltiesActiveWhen, ctx).value)
      : true;
    let groupPenalty = 0;

    if (active && (applyTo === 'dieMod' || applyTo === 'resultMod')) {
      for (const slot of group.slots || []) {
        const pen = slot.missingPenalty;
        if (typeof pen !== 'number' || pen === 0) continue;
        if (slot.skipPenaltyWhen && Boolean(evalExpr(slot.skipPenaltyWhen, ctx).value)) continue;
        if (!slot.skipPenaltyWhen && slot.key === 'underwear' && actor.flags?.noUnderwearDefault === true) continue;
        const equipped = (actor.inventory || []).find((i) => i.slot === slot.key && i.equipped);
        if (!equipped) {
          out.missingSlots.push({ groupId: group.id, slotKey: slot.key, label: slot.label, penalty: pen, reason: 'missing' });
          groupPenalty += pen;
        } else if (equipped.damaged === true || (typeof equipped.wear === 'number' && equipped.wear <= 0)) {
          out.missingSlots.push({ groupId: group.id, slotKey: slot.key, label: slot.label, penalty: pen, reason: 'damaged' });
          groupPenalty += pen;
        }
      }
      if (applyTo === 'dieMod') out.dieMod += groupPenalty;
      else out.resultMod += groupPenalty;
    }

    out.activeGroups.push({ id: group.id, label: group.label, active, penalty: groupPenalty, applyTo });
  }
  return out;
}

export function toggleEquipSlot(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  slotKey: string
): { ok: boolean; equipped: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, equipped: false, message: 'No active actor.' };
  const equippedItem = (actor.inventory || []).find((i) => i.slot === slotKey && i.equipped);
  if (equippedItem) {
    const res = unequipItem(compiled, store, actorId, slotKey);
    return res.ok
      ? { ok: true, equipped: false, message: `Removed ${equippedItem.name || slotKey}.` }
      : { ok: false, equipped: true, message: `Cannot remove ${slotKey}: ${res.reason}.` };
  }
  const existing = (actor.inventory || []).find((i) => i.slot === slotKey);
  if (existing) {
    existing.equipped = true;
    existing.garmentState = 'intact';
    store.stateRev++;
    return { ok: true, equipped: true, message: `Equipped ${existing.name || slotKey}.` };
  }
  const defItem = (compiled.manifest.roles?.[actor.role]?.defaultInventory || []).find((i) => i.slot === slotKey);
  if (defItem) {
    actor.inventory.push({ ...defItem, equipped: true, garmentState: 'intact' });
    store.stateRev++;
    return { ok: true, equipped: true, message: `Equipped ${defItem.name || slotKey}.` };
  }
  return { ok: false, equipped: false, message: `No item found for slot '${slotKey}'.` };
}

export function setSlotDamaged(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  slotKey: string,
  damaged: boolean
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const defaultMaxWear = compiled.manifest.equipment?.defaultWearModel?.max ?? 100;
  if (slotKey === 'all') {
    for (const item of actor.inventory || []) {
      item.damaged = damaged;
      item.wear = damaged ? 0 : (item.maxWear ?? defaultMaxWear);
    }
    store.stateRev++;
    return { ok: true, message: damaged ? 'Damaged all gear.' : 'Repaired all gear.' };
  }
  const item = (actor.inventory || []).find((i) => i.slot === slotKey);
  if (!item) return { ok: false, message: `No item in slot '${slotKey}'.` };
  item.damaged = damaged;
  item.wear = damaged ? 0 : (item.maxWear ?? 100);
  store.stateRev++;
  return { ok: true, message: `${item.name || slotKey} ${damaged ? 'damaged' : 'repaired'}.` };
}

export function setSlotGarmentState(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  slotOrKey: string,
  state: GarmentState
): { ok: boolean; state: GarmentState; reason?: string; message: string } {
  if (!GARMENT_STATES.includes(state)) {
    return {
      ok: false,
      state: 'intact',
      reason: 'invalid_state',
      message: `Invalid garment state '${String(state)}'. Valid: ${GARMENT_STATES.join(', ')}.`,
    };
  }
  const actor = store.actors[actorId];
  if (!actor) {
    return { ok: false, state: 'intact', reason: 'actor_not_found', message: 'No active actor.' };
  }
  const qLow = String(slotOrKey || '').trim().toLowerCase();
  let item = (actor.inventory || []).find(
    (i) => String(i.slot || '').toLowerCase() === qLow || String(i.key || '').toLowerCase() === qLow
  );
  if (!item && state !== 'removed') {
    const defItem = (compiled.manifest.roles?.[actor.role]?.defaultInventory || []).find(
      (i) => String(i.slot || '').toLowerCase() === qLow || String(i.key || '').toLowerCase() === qLow
    );
    if (defItem) {
      item = { ...defItem };
      actor.inventory.push(item);
    }
  }
  if (!item) {
    return { ok: false, state: 'removed', reason: 'not_found', message: `No item found for '${slotOrKey}'.` };
  }

  const slotId = item.slot || item.key || slotOrKey;
  if (state === 'shifted' || state === 'removed') {
    if (isSlotOccluded(compiled, store, actorId, slotId)) {
      return { ok: false, state: getItemGarmentState(item), reason: 'occluded', message: `Cannot set ${item.name || slotId} to ${state}: occluded.` };
    }
    if (item.locked === true) {
      return { ok: false, state: getItemGarmentState(item), reason: 'locked', message: `Cannot set ${item.name || slotId} to ${state}: locked.` };
    }
  }
  if (state === 'removed' && item.curse && (item.curse.bindOnEquip || item.curse.preventsSlotReplace)) {
    return { ok: false, state: getItemGarmentState(item), reason: 'cursed', message: `Cannot remove ${item.name || slotId}: cursed.` };
  }

  if (state === 'removed') {
    item.equipped = false;
    item.garmentState = 'removed';
  } else {
    item.equipped = true;
    item.garmentState = state;
  }
  store.stateRev++;
  return { ok: true, state, message: `${item.name || slotId}: ${state}.` };
}

export function tidyActorClothing(
  _compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  opts: { includeRemoved?: boolean } = {}
): { ok: boolean; tidied: string[]; skipped: string[]; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, tidied: [], skipped: [], message: 'No active actor.' };

  const tidied: string[] = [];
  const skipped: string[] = [];
  for (const item of actor.inventory || []) {
    const label = String(item.name || item.slot || item.key || 'item');
    const isDamaged = item.damaged === true || (typeof item.wear === 'number' && item.wear <= 0);
    if (isDamaged) {
      if (item.garmentState === 'disheveled' || item.garmentState === 'shifted') {
        skipped.push(label);
      }
      continue;
    }
    if (item.equipped && (item.garmentState === 'disheveled' || item.garmentState === 'shifted')) {
      item.garmentState = 'intact';
      tidied.push(label);
    } else if (opts.includeRemoved && !item.equipped && item.garmentState === 'removed' && item.slot) {
      item.equipped = true;
      item.garmentState = 'intact';
      tidied.push(label);
    }
  }

  if (tidied.length > 0) store.stateRev++;
  const skipNote = skipped.length > 0 ? ` (needs repair: ${skipped.join(', ')})` : '';
  const message =
    tidied.length > 0
      ? `Tidied: ${tidied.join(', ')}${skipNote}.`
      : skipped.length > 0
        ? `Nothing tidied${skipNote}.`
        : 'Clothing is already neat.';
  return { ok: true, tidied, skipped, message };
}
