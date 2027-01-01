import { createRng } from '../core/rng.ts';
import type { ActorRuntimeState, CompiledRuleset, HookAction, ItemChoiceDef, ItemChoiceOptionDef, ItemDef, Rng, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { aggregateActorItemMods, getActiveActorPowerDefs, getFacilityDef, getItemDef, getPowerDef } from '../manifest/itemEffects.ts';
import { getClassesForRole, getEffectiveAttributes, recalcActorResources } from '../manifest/rolesClasses.ts';
import { getActorComputed } from '../state/cache.ts';
import { getLockingCoverItem, initItemRestraintState } from './bodyGear.ts';
import { executeHookActions } from './hooks.ts';
import { isTargetAllowedForAction, resolveActionTargeting } from './targeting.ts';
import { rollTable } from './tablesDecks.ts';
import { applyResourceDelta } from './transactions.ts';

function buildItemEvalHelpers(store: StoreState) {
  return {
    hasArchetype: (targetObj: any, name: string) => {
      const low = String(name || '').trim().toLowerCase();
      if (!low || !Array.isArray(targetObj?.archetypes)) return false;
      return targetObj.archetypes.some((a: any) => String(a || '').trim().toLowerCase() === low);
    },
    hasItem: (targetObj: any, keyOrCode: string) => {
      const q = String(keyOrCode || '').trim().toLowerCase();
      if (!q || !Array.isArray(targetObj?.inventory)) return false;
      return targetObj.inventory.some((i: any) => {
        const k = String(i?.key || '').toLowerCase();
        const n = String(i?.name || '').toLowerCase();
        return k === q || k === `item_${q}` || n === q;
      });
    },
    hasWeapon: (targetObj: any, substr: string) => {
      const q = String(substr || '').trim().toLowerCase();
      const ws = targetObj?.flags?.weapons;
      if (!q || !Array.isArray(ws)) return false;
      return ws.some((w: any) => String(w || '').toLowerCase().includes(q));
    },
    includesText: (str: any, substr: string) =>
      String(str ?? '').toLowerCase().includes(String(substr ?? '').toLowerCase()),
  };
}

function isActorTurnBlocked(store: StoreState, actorId: string): { blocked: boolean; currentName: string } {
  if (!store.turns?.active) return { blocked: false, currentName: '' };
  const curEntry = store.turns.order?.[store.turns.index];
  if (!curEntry || curEntry.actorId === actorId) return { blocked: false, currentName: '' };
  const curActor = store.actors[curEntry.actorId];
  return { blocked: true, currentName: curActor?.name || curEntry.actorId };
}

function getCostumeCfg(compiled: CompiledRuleset) {
  const c = compiled.manifest.equipment?.costumeConfig;
  return {
    primarySlot: c?.primarySlot || 'primary_costume',
    accessorySlot: c?.accessorySlot || 'accessory_costume',
    layerId: c?.layerId || 'costume',
    conditionKey: c?.conditionKey || 'costume_changed',
    defaultCostResource: c?.defaultCostResource || compiled.manifest.resources?.[0]?.key || '',
    revertMessage: c?.revertMessage || 'reverted outfit',
  };
}

function syncCostumeChangedFlag(compiled: CompiledRuleset, actor: ActorRuntimeState): void {
  const cfg = getCostumeCfg(compiled);
  const activePrimary = (actor.inventory || []).find((i) => i?.equipped && i.slot === cfg.primarySlot);
  if (activePrimary) {
    actor.flags.costumeChanged = true;
    actor.flags.activeCostume = activePrimary.key;
    actor.flags.activeCostumeName = activePrimary.name || activePrimary.key;
    if (!actor.conditions.some((c) => c.key === cfg.conditionKey)) {
      actor.conditions.push({ key: cfg.conditionKey, unit: 'permanent' });
    }
  } else {
    actor.flags.costumeChanged = false;
    delete actor.flags.activeCostume;
    delete actor.flags.activeCostumeName;
    actor.conditions = (actor.conditions || []).filter((c) => c.key !== cfg.conditionKey);
  }
}

export function getCatalogCostumes(
  compiled: CompiledRuleset,
  opts: { category?: 'all' | 'primary' | 'accessory'; tags?: string[] } = {}
): ItemDef[] {
  const cat = opts.category || 'all';
  const tags = Array.isArray(opts.tags) && opts.tags.length > 0 ? opts.tags.map((t) => t.toLowerCase()) : null;
  return Object.values(compiled.manifest.items || {}).filter((def) => {
    if (def.kind !== 'costume') return false;
    if (cat !== 'all' && def.costumeCategory !== cat) return false;
    if (tags) {
      const defTags = (def.tags || []).map((t) => t.toLowerCase());
      if (!tags.some((t) => defTags.includes(t))) return false;
    }
    return true;
  });
}

export interface CostumeEligibilityResult {
  ok: boolean;
  def?: ItemDef;
  cost: number;
  costResource: string;
  canAfford: boolean;
  meetsRequirements: boolean;
  requirementsText: string;
  reason?: string;
}

export function evaluateCostumeEligibility(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  costumeKeyOrDef: string | ItemDef,
  opts: { freeCost?: boolean } = {}
): CostumeEligibilityResult {
  const actor = store.actors[actorId];
  const def = typeof costumeKeyOrDef === 'string' ? getItemDef(compiled, costumeKeyOrDef) : costumeKeyOrDef;
  if (!actor || !def || def.kind !== 'costume') {
    return {
      ok: false,
      def,
      cost: 0,
      costResource: getCostumeCfg(compiled).defaultCostResource,
      canAfford: false,
      meetsRequirements: false,
      requirementsText: '',
      reason: 'Unknown costume.',
    };
  }
  const computed = getActorComputed(compiled, store, actor.id);
  const helpers = buildItemEvalHelpers(store);
  const evalCtx = {
    self: actor,
    actor,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    res: actor.res,
    resMax: actor.resMax,
    flags: actor.flags || {},
    world: store.world,
    stage: store.stage,
  };

  const reqParts: string[] = [];
  if (def.equipRequiresSummary) reqParts.push(def.equipRequiresSummary);
  else {
    if (def.allowedRoles?.length) reqParts.push(`Role: ${def.allowedRoles.join('/')}`);
    if (def.allowedClasses?.length) reqParts.push(`Type: ${def.allowedClasses.join('/')}`);
  }
  const requirementsText = reqParts.join('; ') || 'None';

  let meetsRequirements = true;
  let reqFailReason = '';
  if (Array.isArray(def.allowedRoles) && def.allowedRoles.length > 0 && !def.allowedRoles.includes(actor.role)) {
    meetsRequirements = false;
    reqFailReason = `Requires role: ${def.allowedRoles.join(' / ')}`;
  }
  if (meetsRequirements && Array.isArray(def.allowedClasses) && def.allowedClasses.length > 0) {
    const hasMatch = actor.archetypes.some((a) => def.allowedClasses!.some((ac) => ac.toLowerCase() === a.toLowerCase()));
    if (!hasMatch) {
      meetsRequirements = false;
      reqFailReason = `Requires type: ${def.allowedClasses.join(' / ')}`;
    }
  }
  if (meetsRequirements && def.equipRequiresExpr) {
    const exprOk = Boolean(evalExpr(def.equipRequiresExpr, evalCtx, { helpers }).value);
    if (!exprOk) {
      meetsRequirements = false;
      reqFailReason = def.equipRequiresSummary || 'Requirements not met.';
    }
  }

  const costResource = def.equipCostResource || getCostumeCfg(compiled).defaultCostResource;
  let rawCost = opts.freeCost || !def.equipCostExpr
    ? 0
    : Math.max(0, Math.floor(Number(evalExpr(def.equipCostExpr, evalCtx, { helpers }).value ?? 0)));
  if (!opts.freeCost && rawCost > 0) {
    const aggMods = aggregateActorItemMods(compiled, store, actor);
    const defTags = (def.tags || []).map((t) => String(t).toLowerCase());
    for (const cm of aggMods.equipCostMods) {
      const keyHit = Array.isArray(cm.matchKeys) && cm.matchKeys.some((k) => k === def.key || (def.rollCode && k === def.rollCode));
      const tagHit = Array.isArray(cm.matchTags) && cm.matchTags.some((t) => defTags.includes(String(t).toLowerCase()));
      if (!keyHit && !tagHit) continue;
      if (typeof cm.set === 'number') rawCost = Math.min(rawCost, Math.max(0, Math.floor(cm.set)));
      if (typeof cm.mult === 'number') rawCost = Math.max(0, Math.floor(rawCost * cm.mult));
      if (typeof cm.add === 'number') rawCost = Math.max(0, rawCost + Math.floor(cm.add));
    }
  }
  const available = actor.res[costResource] ?? 0;
  const canAfford = rawCost <= 0 || available >= rawCost;
  const ok = meetsRequirements && canAfford;
  const reason = !meetsRequirements
    ? reqFailReason
    : !canAfford
      ? `Need ${rawCost} ${costResource} (have ${available}).`
      : undefined;

  return {
    ok,
    def,
    cost: rawCost,
    costResource,
    canAfford,
    meetsRequirements,
    requirementsText,
    reason,
  };
}

export function equipCostume(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  costumeKeyOrNameOrCode: string | number,
  opts: { freeCost?: boolean; consumeItemKey?: string; enforceTurn?: boolean; rng?: Rng } = {}
): { ok: boolean; message: string; cost?: number; def?: ItemDef } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const rng = opts.rng ?? createRng();

  if (opts.enforceTurn) {
    const gate = isActorTurnBlocked(store, actor.id);
    if (gate.blocked) {
      return { ok: false, message: `You can only change costumes on your turn (currently ${gate.currentName}'s turn).` };
    }
  }

  const rawQ = String(costumeKeyOrNameOrCode ?? '').trim().toLowerCase();
  const costumes = getCatalogCostumes(compiled);
  const def =
    costumes.find((c) => c.key.toLowerCase() === rawQ) ||
    costumes.find((c) => c.rollCode && c.rollCode.toLowerCase() === rawQ) ||
    costumes.find((c) => c.name.toLowerCase() === rawQ) ||
    costumes.find((c) => c.name.toLowerCase().includes(rawQ));
  if (!def) return { ok: false, message: `Unknown costume '${costumeKeyOrNameOrCode}'.` };

  const cCfg = getCostumeCfg(compiled);
  if (def.costumeCategory !== 'accessory') {
    const lockedPrimary = (actor.inventory || []).find((i) => {
      if (!i?.equipped || i.slot !== cCfg.primarySlot || i.key === def.key) return false;
      const d = getItemDef(compiled, i.key);
      return Boolean(i.locked || d?.locked);
    });
    if (lockedPrimary) {
      return { ok: false, message: `Cannot replace ${lockedPrimary.name || lockedPrimary.key}: locked for this session.` };
    }
  }

  const elig = evaluateCostumeEligibility(compiled, store, actor.id, def, { freeCost: opts.freeCost });
  if (!elig.ok) {
    return { ok: false, message: `Cannot wear ${def.name}: ${elig.reason}`, cost: elig.cost, def };
  }

  if (elig.cost > 0) {
    applyResourceDelta(
      compiled,
      store,
      { targetId: actor.id, resource: elig.costResource, delta: -elig.cost, sourceTag: 'costume_change' },
      { rng }
    );
  }

  if (def.revertsToUniform) {
    for (const inv of actor.inventory || []) {
      if (inv?.equipped && inv.slot === cCfg.primarySlot) inv.equipped = false;
    }
    syncCostumeChangedFlag(compiled, actor);
  } else if (def.costumeCategory === 'accessory') {
    let inv = actor.inventory.find((i) => i.key === def.key);
    if (!inv) {
      inv = {
        key: def.key,
        name: def.name,
        slot: cCfg.accessorySlot,
        layerId: def.layerId || cCfg.layerId,
        equipped: true,
        locked: Boolean(def.locked),
      };
      actor.inventory.push(inv);
    } else {
      inv.slot = cCfg.accessorySlot;
      inv.layerId = def.layerId || cCfg.layerId;
      inv.equipped = true;
    }
  } else {
    for (const inv of actor.inventory || []) {
      if (inv?.equipped && inv.slot === cCfg.primarySlot && inv.key !== def.key) {
        inv.equipped = false;
      }
    }
    let inv = actor.inventory.find((i) => i.key === def.key);
    if (!inv) {
      inv = {
        key: def.key,
        name: def.name,
        slot: cCfg.primarySlot,
        layerId: def.layerId || cCfg.layerId,
        equipped: true,
        locked: Boolean(def.locked),
      };
      actor.inventory.push(inv);
    } else {
      inv.slot = cCfg.primarySlot;
      inv.layerId = def.layerId || cCfg.layerId;
      inv.equipped = true;
    }
    syncCostumeChangedFlag(compiled, actor);
  }

  if (Array.isArray(def.onEquip) && def.onEquip.length > 0) {
    const computed = getActorComputed(compiled, store, actor.id);
    const helpers = buildItemEvalHelpers(store);
    executeHookActions(
      compiled,
      store,
      def.onEquip,
      { self: actor, actor, target: actor, attr: computed.attr, mod: computed.mod, derived: computed.derived, res: actor.res, world: store.world, stage: store.stage },
      { rng, applyResourceDelta, helpers }
    );
  }

  if (opts.consumeItemKey) {
    const kit = actor.inventory.find((i) => i.key === opts.consumeItemKey);
    if (kit) {
      const q = typeof kit.qty === 'number' ? kit.qty : 1;
      if (q > 1) kit.qty = q - 1;
      else actor.inventory = actor.inventory.filter((i) => i !== kit);
    }
  }

  recalcActorResources(compiled, actor, { resetToStart: false, rng });
  const costText = elig.cost > 0 ? ` (-${elig.cost} ${elig.costResource})` : ' (Free)';
  const cfg = getCostumeCfg(compiled);
  const msg = def.revertsToUniform
    ? `${actor.name} ${cfg.revertMessage}${costText}.`
    : `${actor.name} changed into ${def.name}${costText}!`;
  store.ui.primedCue = `${msg} ${def.summary}`;
  store.stateRev++;
  return { ok: true, message: msg, cost: elig.cost, def };
}

export function startCostumePicker(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  opts: {
    sourceItemKey?: string;
    sourceActionId?: string;
    freeCost?: boolean;
    categoryFilter?: 'all' | 'primary' | 'accessory';
    tagFilter?: string[];
    enforceTurn?: boolean;
  } = {}
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  if (opts.enforceTurn !== false) {
    const gate = isActorTurnBlocked(store, actor.id);
    if (gate.blocked) {
      return { ok: false, message: `You can only change costumes on your turn (currently ${gate.currentName}'s turn).` };
    }
  }
  const list = getCatalogCostumes(compiled, { category: opts.categoryFilter || 'all', tags: opts.tagFilter });
  if (list.length === 0) {
    return { ok: false, message: 'No costumes available in this ruleset.' };
  }
  store.ui.pendingDecision = {
    kind: 'costume_picker',
    actorId: actor.id,
    sourceItemKey: opts.sourceItemKey,
    sourceActionId: opts.sourceActionId,
    freeCost: Boolean(opts.freeCost),
    categoryFilter: opts.categoryFilter || 'all',
    tagFilter: opts.tagFilter,
    page: 0,
    selectedKey: list[0].key,
  };
  store.stateRev++;
  return { ok: true, message: 'Choose a costume to wear.' };
}

export interface SimpleInventoryEntry {
  inv: Record<string, any>;
  def?: ItemDef;
  key: string;
  name: string;
  qty: number;
  equipped: boolean;
  usable: boolean;
  isCostume: boolean;
  canToggleEquip: boolean;
  canDrop: boolean;
  canLock: boolean;
  lockedBy?: string;
}

export function getSimpleInventory(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState | undefined
): SimpleInventoryEntry[] {
  if (!actor) return [];
  const hiddenSlots = new Set<string>();
  const hiddenGroupIds = new Set<string>();
  for (const g of compiled.manifest.equipment?.slotGroups || []) {
    if (g.hideFromSimpleInventory || g.isUniformGroup) {
      hiddenGroupIds.add(g.id);
      for (const s of g.slots || []) hiddenSlots.add(s.key);
    }
  }
  const out: SimpleInventoryEntry[] = [];
  for (const inv of actor.inventory || []) {
    if (!inv) continue;
    if (hiddenSlots.has(String(inv.slot || '')) || (inv.layerId && hiddenGroupIds.has(String(inv.layerId)))) continue;
    const def = getItemDef(compiled, inv.key || inv.name);
    const key = String(inv.key || def?.key || inv.name || 'item');
    const name = String(def?.name || inv.name || key);
    const qty = typeof inv.qty === 'number' ? Math.max(1, Math.floor(inv.qty)) : 1;
    const equipped = Boolean(inv.equipped);
    const usable = Boolean(def?.activeActions?.length);
    const isCostume = def?.kind === 'costume';
    const cover = equipped ? getLockingCoverItem(compiled, actor, inv) : undefined;
    const isSelfLocked = Boolean(inv.locked || inv.bound || inv.lockState?.locked || inv.curse?.bindOnEquip || def?.locked || def?.cursed);
    const lockedOrCursed = Boolean(isSelfLocked || cover);
    const canToggleEquip = Boolean(
      !lockedOrCursed &&
      (typeof def?.equippable === 'boolean'
        ? def.equippable
        : (def?.kind !== 'technique' && def?.kind !== 'consumable' && (def ? true : Boolean(inv.slot))))
    );
    const canLock = Boolean(equipped && !isSelfLocked && def?.restraint?.lock);
    const lockedBy = cover ? String(cover.name || cover.key) : undefined;
    out.push({
      inv,
      def,
      key,
      name,
      qty,
      equipped,
      usable,
      isCostume,
      canToggleEquip,
      canDrop: !lockedOrCursed,
      canLock,
      ...(lockedBy ? { lockedBy } : {}),
    });
  }
  return out;
}

export function removeInventoryItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrName: string,
  qty = 1
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const q = String(keyOrName || '').trim().toLowerCase();
  const idx = (actor.inventory || []).findIndex(
    (i) => String(i?.key || '').toLowerCase() === q || String(i?.name || '').toLowerCase() === q
  );
  if (idx < 0) return { ok: false, message: `Item '${keyOrName}' not found in inventory.` };
  const inv = actor.inventory[idx];
  const def = getItemDef(compiled, inv.key || inv.name);
  if (inv.locked || inv.bound || inv.lockState?.locked || inv.curse?.bindOnEquip || def?.locked || def?.cursed) {
    return { ok: false, message: `Cannot drop ${def?.name || inv.name}: cursed or locked.` };
  }
  const cover = inv.equipped ? getLockingCoverItem(compiled, actor, inv) : undefined;
  if (cover) {
    return { ok: false, message: `Cannot drop ${def?.name || inv.name}: locked under ${cover.name || cover.key}.` };
  }
  const curQty = typeof inv.qty === 'number' ? inv.qty : 1;
  const dropCount = Math.max(1, Math.floor(qty));
  if (curQty > dropCount) {
    inv.qty = curQty - dropCount;
    store.stateRev++;
    return { ok: true, message: `Dropped ${dropCount}x ${def?.name || inv.name} (${inv.qty} left).` };
  }
  const wasPrimaryCostume = inv.equipped && inv.slot === getCostumeCfg(compiled).primarySlot;
  actor.inventory.splice(idx, 1);
  if (wasPrimaryCostume) syncCostumeChangedFlag(compiled, actor);
  store.stateRev++;
  return { ok: true, message: `Dropped ${def?.name || inv.name}.` };
}

export function addStageFacility(
  compiled: CompiledRuleset,
  store: StoreState,
  keyOrNameOrRoll: string | number
): { ok: boolean; message: string; key?: string } {
  const def = getFacilityDef(compiled, keyOrNameOrRoll);
  if (!def) return { ok: false, message: `Unknown facility '${keyOrNameOrRoll}'.` };
  if (!Array.isArray(store.stage.facilities)) store.stage.facilities = [];
  if (!store.stage.facilities.includes(def.key)) {
    store.stage.facilities.push(def.key);
  }
  store.stateRev++;
  return { ok: true, message: `Installed facility: ${def.name}.`, key: def.key };
}

export function removeStageFacility(
  compiled: CompiledRuleset,
  store: StoreState,
  keyOrNameOrRoll: string | number
): { ok: boolean; message: string } {
  const def = getFacilityDef(compiled, keyOrNameOrRoll);
  const targetKey = def?.key || String(keyOrNameOrRoll);
  if (!Array.isArray(store.stage.facilities) || !store.stage.facilities.includes(targetKey)) {
    return { ok: false, message: `Facility '${keyOrNameOrRoll}' is not installed.` };
  }
  store.stage.facilities = store.stage.facilities.filter((k) => k !== targetKey);
  store.stateRev++;
  return { ok: true, message: `Removed facility: ${def?.name || targetKey}.` };
}

export function grantCatalogItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number,
  opts: { autoEquip?: boolean; qty?: number; rng?: Rng } = {}
): { ok: boolean; message: string; isFacility?: boolean; key?: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const rng = opts.rng ?? createRng();

  const facDef = getFacilityDef(compiled, keyOrNameOrRoll);
  if (facDef) {
    const r = addStageFacility(compiled, store, facDef.key);
    return { ...r, isFacility: true };
  }

  const def = getItemDef(compiled, keyOrNameOrRoll);
  if (!def) return { ok: false, message: `Unknown item '${keyOrNameOrRoll}'.` };

  if (Array.isArray(def.allowedRoles) && def.allowedRoles.length > 0 && !def.allowedRoles.includes(actor.role)) {
    return { ok: false, message: `${def.name} cannot be used by role '${actor.role}'.` };
  }
  if (Array.isArray(def.allowedClasses) && def.allowedClasses.length > 0) {
    const hasMatch = actor.archetypes.some((a) => def.allowedClasses!.some((ac) => ac.toLowerCase() === a.toLowerCase()));
    if (!hasMatch) {
      return { ok: false, message: `${def.name} requires class: ${def.allowedClasses.join(' / ')}.` };
    }
  }

  const shouldEquip =
    opts.autoEquip !== undefined
      ? opts.autoEquip
      : def.kind === 'costume'
        ? false
        : Boolean(def.autoEquip || def.cursed || def.kind === 'technique' || def.kind === 'uniform' || def.kind === 'equipment');
  const addQty = Math.max(1, Math.floor(opts.qty ?? 1));

  let inv = actor.inventory.find((i) => i.key === def.key);
  if (!inv) {
    const cCfg = getCostumeCfg(compiled);
    inv = {
      key: def.key,
      name: def.name,
      slot: def.slot || (def.kind === 'uniform' || def.kind === 'costume' ? cCfg.primarySlot : 'equipped_item'),
      layerId: def.layerId || (def.kind === 'uniform' ? 'uniform' : undefined),
      equipped: shouldEquip,
      ...(def.kind === 'consumable' || addQty > 1 ? { qty: addQty } : {}),
      curse: def.cursed ? { bindOnEquip: true } : undefined,
      locked: Boolean(def.locked),
    };
    actor.inventory.push(inv);
  } else {
    if (def.kind === 'consumable' || typeof opts.qty === 'number') {
      inv.qty = (typeof inv.qty === 'number' ? inv.qty : 1) + addQty;
    }
    if (shouldEquip) inv.equipped = true;
  }

  if (shouldEquip && def.restraint) {
    initItemRestraintState(compiled, store, inv, def);
  }

  if (def.shieldPool) {
    if (!actor.shields) actor.shields = {};
    actor.shields[def.shieldPool.key] = {
      cur: def.shieldPool.max,
      max: def.shieldPool.max,
      sourceKey: def.key,
    };
  }

  if (def.petTemplate) {
    const petName = def.petTemplate.name || def.name;
    const exists = Object.values(store.actors).some((a) => a.flags?.spawnedBy === actor.id && a.name === petName);
    if (!exists) {
      const pId = `pet_${Object.keys(store.actors).length + 1}_${petName.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      const pAttr: Record<string, number> = {};
      for (const a of compiled.manifest.attributes || []) {
        pAttr[a.key] = def.petTemplate.attrs?.[a.key] ?? a.defaultValue;
      }
      const sp = def.petTemplate.spirit ?? 10;
      const defaultRole =
        compiled.manifest.companionSync?.castDefaultRole && compiled.manifest.roles?.[compiled.manifest.companionSync.castDefaultRole]
          ? compiled.manifest.companionSync.castDefaultRole
          : (Object.keys(compiled.manifest.roles || {})[0] || '');
      const petRole = def.petTemplate.role || defaultRole;
      const pRes: Record<string, number> = {};
      const pResMax: Record<string, number> = {};
      for (const r of compiled.manifest.resources || []) {
        const maxVal = r.maxExpr
          ? Math.max(0, Number(evalExpr(r.maxExpr, { actor: { level: 1, role: petRole, attr: pAttr }, attr: pAttr, mod: {}, derived: { spirit: sp }, res: pRes }, { rng }).value ?? 0))
          : 0;
        const tplVal = def.petTemplate.resources?.[r.key];
        pResMax[r.key] = typeof tplVal === 'number' ? Math.max(maxVal, tplVal) : (maxVal || (r.isDamagePool ? sp : 0));
        pRes[r.key] = typeof tplVal === 'number' ? tplVal : (r.startExpr === 'max' ? pResMax[r.key] : (r.min ?? 0));
      }
      store.actors[pId] = {
        id: pId,
        name: petName,
        role: petRole,
        inScene: true,
        level: 1,
        archetypes: [],
        archetypeLevels: {},
        archetypeXp: {},
        traits: Array.isArray(def.petTemplate.traits) ? [...def.petTemplate.traits] : [],
        attr: pAttr,
        res: pRes,
        resMax: pResMax,
        bodyPartHp: {},
        disabledZones: [],
        skillState: {},
        conditions: [],
        activeRestraints: [],
        revealedCurses: [],
        knownCurseRemovals: [],
        inventory: [],
        flags: { spawnedBy: actor.id, petItemKey: def.key },
        memoizedRolls: {},
        biometrics: {},
        hands: {},
      };
    }
  }

  if (shouldEquip && Array.isArray(def.onEquip) && def.onEquip.length > 0) {
    const computed = getActorComputed(compiled, store, actor.id);
    executeHookActions(
      compiled,
      store,
      def.onEquip,
      { self: actor, actor, target: actor, attr: computed.attr, mod: computed.mod, derived: computed.derived, res: actor.res, world: store.world, stage: store.stage },
      { rng, applyResourceDelta }
    );
  }

  recalcActorResources(compiled, actor, { resetToStart: false, rng });
  store.stateRev++;
  return { ok: true, message: `Granted ${def.name}${shouldEquip ? ' (equipped)' : ''}.`, key: def.key };
}

export function equipCatalogItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number,
  opts: { rng?: Rng } = {}
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const def = getItemDef(compiled, keyOrNameOrRoll);
  if (!def) return { ok: false, message: `Unknown item '${keyOrNameOrRoll}'.` };
  const inv = actor.inventory.find((i) => i.key === def.key);
  if (!inv) return grantCatalogItem(compiled, store, actorId, def.key, { autoEquip: true, rng: opts.rng });
  if (inv.equipped) return { ok: true, message: `${def.name} is already equipped.` };
  const cover = getLockingCoverItem(compiled, actor, def.slot || inv.slot || '');
  if (cover) {
    return { ok: false, message: `Cannot equip ${def.name}: blocked by locked ${cover.name || cover.key}.` };
  }
  inv.equipped = true;
  if (def.restraint) {
    initItemRestraintState(compiled, store, inv, def);
  }
  if (Array.isArray(def.onEquip) && def.onEquip.length > 0) {
    const computed = getActorComputed(compiled, store, actor.id);
    executeHookActions(
      compiled,
      store,
      def.onEquip,
      { self: actor, actor, target: actor, attr: computed.attr, mod: computed.mod, derived: computed.derived, res: actor.res, world: store.world, stage: store.stage },
      { rng: opts.rng, applyResourceDelta }
    );
  }
  store.stateRev++;
  return { ok: true, message: `Equipped ${def.name}.` };
}

export function unequipCatalogItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number,
  opts: { force?: boolean; rng?: Rng } = {}
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const def = getItemDef(compiled, keyOrNameOrRoll);
  const inv = actor.inventory.find((i) => i.key === (def?.key || keyOrNameOrRoll) && i.equipped);
  if (!inv) return { ok: false, message: `${def?.name || keyOrNameOrRoll} is not equipped.` };
  if (!opts.force && (def?.cursed || def?.locked || inv.curse?.bindOnEquip || inv.locked || inv.bound || inv.lockState?.locked)) {
    return { ok: false, message: `Cannot remove ${def?.name || inv.name}: cursed or locked.` };
  }
  if (!opts.force) {
    const cover = getLockingCoverItem(compiled, actor, inv);
    if (cover) {
      return { ok: false, message: `Cannot remove ${def?.name || inv.name}: locked under ${cover.name || cover.key}.` };
    }
  }
  inv.equipped = false;
  if (inv.slot === getCostumeCfg(compiled).primarySlot) {
    syncCostumeChangedFlag(compiled, actor);
  }
  if (def && Array.isArray(def.onUnequip) && def.onUnequip.length > 0) {
    const computed = getActorComputed(compiled, store, actor.id);
    executeHookActions(
      compiled,
      store,
      def.onUnequip,
      { self: actor, actor, target: actor, attr: computed.attr, mod: computed.mod, derived: computed.derived, res: actor.res, world: store.world, stage: store.stage },
      { rng: opts.rng, applyResourceDelta }
    );
  }
  store.stateRev++;
  return { ok: true, message: `Unequipped ${def?.name || inv.name}.` };
}

export function setItemMode(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number,
  modeId: string,
  opts: { rng?: Rng } = {}
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const def = getItemDef(compiled, keyOrNameOrRoll);
  if (!def || !def.modes?.length) return { ok: false, message: `${def?.name || keyOrNameOrRoll} has no modes.` };
  const mode = def.modes.find((m) => m.id.toLowerCase() === modeId.toLowerCase() || m.label.toLowerCase() === modeId.toLowerCase());
  if (!mode) return { ok: false, message: `Unknown mode '${modeId}' for ${def.name}. Available: ${def.modes.map((m) => m.id).join(', ')}` };
  const prevModeId = actor.itemModes?.[def.key] || def.modes[0].id;
  const prevMode = def.modes.find((m) => m.id === prevModeId);
  if (prevModeId !== mode.id) {
    const rng = opts.rng ?? createRng();
    const computed = getActorComputed(compiled, store, actor.id);
    const mCtx = {
      self: actor,
      actor,
      target: actor,
      item: def,
      attr: computed.attr,
      mod: computed.mod,
      derived: computed.derived,
      res: actor.res,
      resMax: actor.resMax,
      flags: actor.flags || {},
      world: store.world,
      stage: store.stage,
      prevMode: prevModeId,
      nextMode: mode.id,
    };
    if (Array.isArray(prevMode?.onExit) && prevMode.onExit.length > 0) {
      executeHookActions(compiled, store, prevMode.onExit, mCtx, { rng, applyResourceDelta });
    }
    if (!actor.itemModes) actor.itemModes = {};
    actor.itemModes[def.key] = mode.id;
    if (actor.itemTimers) {
      const prefix = `${def.key}:`;
      for (const tk of Object.keys(actor.itemTimers)) {
        if (tk.startsWith(prefix)) delete actor.itemTimers[tk];
      }
    }
    if (Array.isArray(mode.onEnter) && mode.onEnter.length > 0) {
      executeHookActions(compiled, store, mode.onEnter, mCtx, { rng, applyResourceDelta });
    }
  } else {
    if (!actor.itemModes) actor.itemModes = {};
    actor.itemModes[def.key] = mode.id;
  }
  store.stateRev++;
  return { ok: true, message: `${def.name} switched to ${mode.label} mode.` };
}

export function cycleItemMode(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const def = getItemDef(compiled, keyOrNameOrRoll);
  if (!def || !def.modes?.length) return { ok: false, message: `${def?.name || keyOrNameOrRoll} has no modes.` };
  const curId = actor.itemModes?.[def.key] || def.modes[0].id;
  const idx = def.modes.findIndex((m) => m.id === curId);
  const next = def.modes[(idx + 1) % def.modes.length];
  return setItemMode(compiled, store, actorId, def.key, next.id);
}

export function resolveItemChoiceOptions(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  choiceDef: ItemChoiceDef
): ItemChoiceOptionDef[] {
  const actor = store.actors[actorId];
  if (!actor) return [];
  switch (choiceDef.kind) {
    case 'options':
      return (choiceDef.options || []).map((o) =>
        typeof o === 'string' ? { value: o, label: o } : { value: o.value, label: o.label, actions: o.actions }
      );
    case 'attribute':
      return getEffectiveAttributes(compiled, actor).map((a) => ({ value: a.key, label: a.label }));
    case 'class': {
      const allowed = getClassesForRole(compiled, actor.role);
      const filterSet =
        Array.isArray(choiceDef.options) && choiceDef.options.length > 0
          ? new Set(choiceDef.options.map((o) => (typeof o === 'string' ? o : o.value).toLowerCase()))
          : null;
      return allowed
        .filter((c) => !filterSet || filterSet.has(c.key.toLowerCase()) || filterSet.has(c.label.toLowerCase()))
        .map((c) => ({ value: c.label, label: c.label }));
    }
    case 'stage_field_options': {
      const field = (compiled.manifest.stage?.fields || []).find((f) => f.key === choiceDef.stageField);
      return (field?.options || []).map((opt) => ({ value: opt, label: opt }));
    }
    case 'table': {
      const tDef = choiceDef.tableId ? compiled.manifest.tables?.[choiceDef.tableId] : undefined;
      const expanded: Array<{ value: string; label: string }> = [];
      const pushOpt = (entry: { label: string; subOptions?: any[] }) => {
        if (Array.isArray(entry.subOptions) && entry.subOptions.length > 0) {
          for (const sub of entry.subOptions) pushOpt(sub);
        } else {
          expanded.push({ value: entry.label, label: entry.label });
        }
      };
      for (const e of tDef?.entries || []) pushOpt(e);
      return expanded;
    }
    case 'actor':
      return Object.values(store.actors).map((a) => ({ value: a.id, label: a.name }));
    default:
      return [];
  }
}

function buildChoiceMapAndBranchActions(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  choices: ItemChoiceDef[] | undefined,
  rawChoice: string | Record<string, string> | undefined,
  rng: Rng
): { ok: true; choiceMap: Record<string, string>; branchActions: HookAction[] } | { ok: false; message: string } {
  const choiceMap: Record<string, string> = {};
  const branchActions: HookAction[] = [];
  if (!Array.isArray(choices) || choices.length === 0) {
    return { ok: true, choiceMap, branchActions };
  }
  for (const cDef of choices) {
    const optsList = resolveItemChoiceOptions(compiled, store, actorId, cDef);
    if (optsList.length === 0) continue;
    let supplied: string | undefined;
    if (typeof rawChoice === 'string' && choices.length === 1) {
      supplied = rawChoice;
    } else if (rawChoice && typeof rawChoice === 'object' && cDef.key in rawChoice) {
      supplied = String(rawChoice[cDef.key]);
    }
    let picked: ItemChoiceOptionDef | undefined;
    if (supplied !== undefined && supplied.trim() !== '') {
      const low = supplied.trim().toLowerCase();
      picked = optsList.find((o) => o.value.toLowerCase() === low || o.label.toLowerCase() === low);
      if (!picked) {
        return {
          ok: false,
          message: `Invalid choice '${supplied}' for ${cDef.label}. Options: ${optsList.map((o) => o.value).join(', ')}`,
        };
      }
    } else if (cDef.random || !cDef.defaultValue) {
      picked = optsList[rng.rollDie(optsList.length) - 1];
    } else {
      const low = cDef.defaultValue.toLowerCase();
      picked = optsList.find((o) => o.value.toLowerCase() === low || o.label.toLowerCase() === low) || optsList[0];
    }
    choiceMap[cDef.key] = picked.value;
    if (Array.isArray(picked.actions) && picked.actions.length > 0) {
      branchActions.push(...picked.actions);
    }
  }
  return { ok: true, choiceMap, branchActions };
}

export function startItemChoicePicker(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number,
  opts: { isFacility?: boolean; isPower?: boolean; actionId?: string; targetId?: string; rng?: Rng } = {}
): { needsChoice: boolean; result?: { ok: boolean; message: string; cues: string[] } } {
  const def = opts.isPower
    ? getPowerDef(compiled, String(keyOrNameOrRoll))
    : opts.isFacility
      ? getFacilityDef(compiled, keyOrNameOrRoll)
      : getItemDef(compiled, keyOrNameOrRoll);
  const aa = def?.activeActions?.find((a) => !opts.actionId || a.id === opts.actionId);
  const checkUsability = (): { ok: true } | { ok: false; message: string } => {
    const actor = store.actors[actorId];
    if (!actor) return { ok: false, message: 'No active actor.' };
    if (!def || !aa) return { ok: true };
    if (opts.isPower) {
      const active = getActiveActorPowerDefs(compiled, store, actor);
      if (!active.some((p) => p.key === def.key)) {
        return { ok: false, message: `Power '${def.name}' is not currently active for ${actor.name}.` };
      }
    }
    if (aa.turnOnly) {
      const gate = isActorTurnBlocked(store, actor.id);
      if (gate.blocked) {
        return { ok: false, message: `${def.name} can only be used on your turn (currently ${gate.currentName}'s turn).` };
      }
    }
    const chargeKey = `${def.key}:${aa.id}`;
    const maxCharges = aa.charges ?? (aa as any).usesPerSession;
    if (typeof maxCharges === 'number' && (actor.itemCharges?.[chargeKey] ?? 0) >= maxCharges) {
      return { ok: false, message: `${def.name} (${aa.label}) has no charges left.` };
    }
    const readyAt = actor.itemCooldowns?.[chargeKey] ?? 0;
    if (aa.cooldownMinutes && store.world.timeMinutes < readyAt) {
      return { ok: false, message: `${def.name} on cooldown (${readyAt - store.world.timeMinutes}m remaining).` };
    }
    if (aa.requiresExpr) {
      const computed = getActorComputed(compiled, store, actor.id);
      const okReq = Boolean(evalExpr(aa.requiresExpr, { self: actor, actor, attr: computed.attr, mod: computed.mod, derived: computed.derived, res: actor.res, world: store.world, stage: store.stage }, { rng: opts.rng }).value);
      if (!okReq) {
        return { ok: false, message: `Cannot use ${def.name} (${aa.label}) right now.` };
      }
    }
    return { ok: true };
  };
  const targeting = resolveActionTargeting(compiled, def, aa);
  if (def && aa && !opts.targetId && targeting && (targeting.mode === 'single' || targeting.mode === 'any')) {
    const usable = checkUsability();
    if (!usable.ok) {
      return { needsChoice: false, result: { ok: false, message: usable.message, cues: [] } };
    }
    const preferredList = targeting.preferredList;
    store.ui.pendingDecision = {
      kind: 'target_picker',
      isFacility: Boolean(opts.isFacility),
      isPower: Boolean(opts.isPower),
      actorId,
      key: def.key,
      actionId: aa.id,
      actionLabel: aa.label,
      defName: def.name,
      activeListId: preferredList,
      targeting,
    };
    store.stateRev++;
    return { needsChoice: true };
  }
  if (!opts.isFacility && def && aa?.opensCostumePicker) {
    const actor = store.actors[actorId];
    if (!actor) return { needsChoice: false, result: { ok: false, message: 'No active actor.', cues: [] } };
    if (aa.turnOnly) {
      const gate = isActorTurnBlocked(store, actor.id);
      if (gate.blocked) {
        return {
          needsChoice: false,
          result: { ok: false, message: `${def.name} can only be used on your turn (currently ${gate.currentName}'s turn).`, cues: [] },
        };
      }
    }
    const chargeKey = `${def.key}:${aa.id}`;
    const maxCharges = aa.charges ?? (aa as any).usesPerSession;
    if (typeof maxCharges === 'number' && (actor.itemCharges?.[chargeKey] ?? 0) >= maxCharges) {
      return {
        needsChoice: false,
        result: { ok: false, message: `${def.name} (${aa.label}) has no charges left.`, cues: [] },
      };
    }
    const readyAt = actor.itemCooldowns?.[chargeKey] ?? 0;
    if (aa.cooldownMinutes && store.world.timeMinutes < readyAt) {
      return {
        needsChoice: false,
        result: { ok: false, message: `${def.name} on cooldown (${readyAt - store.world.timeMinutes}m remaining).`, cues: [] },
      };
    }
    if (aa.requiresExpr) {
      const computed = getActorComputed(compiled, store, actor.id);
      const okReq = Boolean(evalExpr(aa.requiresExpr, { self: actor, actor, attr: computed.attr, mod: computed.mod, derived: computed.derived, res: actor.res, world: store.world, stage: store.stage }, { rng: opts.rng }).value);
      if (!okReq) {
        return { needsChoice: false, result: { ok: false, message: `Cannot use ${def.name} (${aa.label}) right now.`, cues: [] } };
      }
    }
    const opened = startCostumePicker(compiled, store, actor.id, {
      sourceItemKey: aa.consumable ? def.key : undefined,
      sourceActionId: aa.id,
      freeCost: Boolean(aa.opensCostumePicker.freeCost),
      categoryFilter: aa.opensCostumePicker.category || 'all',
      tagFilter: aa.opensCostumePicker.tags,
      enforceTurn: Boolean(aa.turnOnly),
    });
    if (!opened.ok) {
      return { needsChoice: false, result: { ok: false, message: opened.message, cues: [] } };
    }
    return { needsChoice: true };
  }
  const c0 = aa?.choices?.[0];
  if (def && aa && c0 && !c0.random) {
    const optsList = resolveItemChoiceOptions(compiled, store, actorId, c0);
    if (optsList.length > 1) {
      store.ui.pendingDecision = {
        kind: 'item_choice',
        isFacility: Boolean(opts.isFacility),
        isPower: Boolean(opts.isPower),
        actorId,
        key: def.key,
        actionId: aa.id,
        targetId: opts.targetId,
        choiceKey: c0.key,
        prompt: `${def.name}: ${c0.label}`,
        options: optsList.slice(0, 8).map((o) => ({ value: o.value, label: o.label })),
      };
      store.stateRev++;
      return { needsChoice: true };
    }
  }
  const result = opts.isPower
    ? usePowerAction(compiled, store, actorId, String(keyOrNameOrRoll), opts.actionId, { targetId: opts.targetId, rng: opts.rng })
    : opts.isFacility
      ? useFacilityAction(compiled, store, actorId, keyOrNameOrRoll, { targetId: opts.targetId, rng: opts.rng })
      : useItemAction(compiled, store, actorId, keyOrNameOrRoll, opts.actionId, { targetId: opts.targetId, rng: opts.rng });
  return { needsChoice: false, result };
}

function executeActiveAction(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  def: any,
  sourceKind: 'item' | 'facility' | 'power',
  actionId: string | undefined,
  opts: { targetId?: string; choice?: string | Record<string, string>; rng?: Rng } = {}
): { ok: boolean; message: string; cues: string[]; chosen?: Record<string, string> } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.', cues: [] };
  const rng = opts.rng ?? createRng();
  const itemMods = aggregateActorItemMods(compiled, store, actor);
  if (sourceKind === 'item' && itemMods.sidelined) {
    return { ok: false, message: `${actor.name} is sidelined.`, cues: [] };
  }

  if (!def || !def.activeActions?.length) {
    return { ok: false, message: `${def?.name || 'Target'} has no active uses.`, cues: [] };
  }
  const aa = actionId
    ? def.activeActions.find((a: any) => a.id.toLowerCase() === actionId.toLowerCase())
    : def.activeActions[0];
  if (!aa) return { ok: false, message: `Unknown action '${actionId}' on ${def.name}.`, cues: [] };

  if (aa.turnOnly) {
    const gate = isActorTurnBlocked(store, actor.id);
    if (gate.blocked) {
      return { ok: false, message: `${def.name} can only be used on your turn (currently ${gate.currentName}'s turn).`, cues: [] };
    }
  }

  const chargeKey = `${def.key}:${aa.id}`;
  if (!actor.itemCharges) actor.itemCharges = {};
  const maxCharges = aa.charges ?? (aa as any).usesPerSession;
  if (typeof maxCharges === 'number') {
    const used = actor.itemCharges[chargeKey] ?? 0;
    if (used >= maxCharges) {
      return { ok: false, message: `${def.name} (${aa.label}) has no charges left (${used}/${maxCharges}).`, cues: [] };
    }
  }

  if (!actor.itemCooldowns) actor.itemCooldowns = {};
  const readyAt = actor.itemCooldowns[chargeKey] ?? 0;
  if (aa.cooldownMinutes && store.world.timeMinutes < readyAt) {
    return { ok: false, message: `${def.name} on cooldown (${readyAt - store.world.timeMinutes}m remaining).`, cues: [] };
  }

  const choiceRes = buildChoiceMapAndBranchActions(compiled, store, actor.id, aa.choices, opts.choice, rng);
  if (!choiceRes.ok) {
    return { ok: false, message: choiceRes.message, cues: [] };
  }

  const targeting = resolveActionTargeting(compiled, def, aa);
  if (targeting && opts.targetId) {
    const allowed = isTargetAllowedForAction(compiled, store, actor.id, opts.targetId, targeting, rng);
    if (!allowed.ok) {
      return { ok: false, message: allowed.reason || 'Invalid target for this action.', cues: [] };
    }
  }

  const target = opts.targetId && store.actors[opts.targetId] ? store.actors[opts.targetId] : actor;
  const computed = getActorComputed(compiled, store, actor.id);
  const ctx = {
    self: actor,
    actor,
    target,
    choice: choiceRes.choiceMap,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    res: actor.res,
    world: store.world,
    stage: store.stage,
  };

  if (aa.requiresExpr && !evalExpr(aa.requiresExpr, ctx, { rng }).value) {
    return { ok: false, message: `Cannot use ${def.name} (${aa.label}) right now.`, cues: [] };
  }

  const dieRemap = aa.costResource ? itemMods.spendDieRemap[aa.costResource] || null : null;
  let cost = 0;
  if (aa.costResource && aa.costExpr) {
    if (dieRemap && /^\d*d\d+$/i.test(aa.costExpr.trim())) {
      const parts = aa.costExpr.trim().toLowerCase().split('d');
      const cnt = Math.max(1, Number(parts[0] || 1));
      const sides = Math.max(2, Number(parts[1] || 6));
      for (let i = 0; i < cnt; i++) {
        const r = rng.rollDie(sides);
        cost += dieRemap[String(r)] ?? r;
      }
    } else {
      cost = Math.max(0, Math.floor(Number(evalExpr(aa.costExpr, ctx, { rng }).value ?? 0)));
    }
    if (cost > 0) {
      applyResourceDelta(compiled, store, { targetId: actor.id, resource: aa.costResource, delta: -cost, sourceTag: `${sourceKind}:${def.key}` }, { rng });
    }
  }

  if (typeof maxCharges === 'number') {
    actor.itemCharges[chargeKey] = (actor.itemCharges[chargeKey] ?? 0) + 1;
  }
  if (aa.cooldownMinutes) {
    actor.itemCooldowns[chargeKey] = store.world.timeMinutes + aa.cooldownMinutes;
  }

  const allActions = [...aa.actions, ...choiceRes.branchActions];
  const hRes = executeHookActions(compiled, store, allActions, ctx, { rng, applyResourceDelta });
  if (sourceKind === 'item' && aa.consumable) {
    const curInv = actor.inventory.find((i) => i.key === def.key);
    if (curInv && typeof curInv.qty === 'number' && curInv.qty > 1) {
      curInv.qty--;
    } else {
      actor.inventory = actor.inventory.filter((i) => i.key !== def.key);
    }
  }
  store.stateRev++;
  const defaultMsg =
    sourceKind === 'facility'
      ? `Activated ${def.name}: ${aa.label}.`
      : `Used ${def.name}: ${aa.label}${cost > 0 ? ` (-${cost} ${aa.costResource})` : ''}.`;
  return {
    ok: true,
    message: hRes.cues[0] || defaultMsg,
    cues: hRes.cues,
    chosen: choiceRes.choiceMap,
  };
}

export function useItemAction(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number,
  actionId?: string,
  opts: { targetId?: string; choice?: string | Record<string, string>; rng?: Rng } = {}
): { ok: boolean; message: string; cues: string[]; chosen?: Record<string, string> } {
  const def = getItemDef(compiled, keyOrNameOrRoll);
  if (!def || !def.activeActions?.length) {
    return { ok: false, message: `${def?.name || keyOrNameOrRoll} has no active uses.`, cues: [] };
  }
  return executeActiveAction(compiled, store, actorId, def, 'item', actionId, opts);
}

export function useFacilityAction(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number,
  opts: { targetId?: string; choice?: string | Record<string, string>; rng?: Rng } = {}
): { ok: boolean; message: string; cues: string[]; chosen?: Record<string, string> } {
  const def = getFacilityDef(compiled, keyOrNameOrRoll);
  if (!def || !def.activeActions?.length) {
    return { ok: false, message: `${def?.name || keyOrNameOrRoll} has no active uses.`, cues: [] };
  }
  return executeActiveAction(compiled, store, actorId, def, 'facility', undefined, opts);
}

export function usePowerAction(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrName: string,
  actionId?: string,
  opts: { targetId?: string; choice?: string | Record<string, string>; rng?: Rng } = {}
): { ok: boolean; message: string; cues: string[]; chosen?: Record<string, string> } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.', cues: [] };
  const def = getPowerDef(compiled, keyOrName);
  if (!def) {
    return { ok: false, message: `Unknown power '${keyOrName}'.`, cues: [] };
  }
  const active = getActiveActorPowerDefs(compiled, store, actor);
  if (!active.some((p) => p.key === def.key)) {
    return { ok: false, message: `Power '${def.name}' is not currently active for ${actor.name}.`, cues: [] };
  }
  if (!def.activeActions?.length) {
    return { ok: false, message: `${def.name} is a passive power (${def.summary}).`, cues: [] };
  }
  return executeActiveAction(compiled, store, actorId, def, 'power', actionId, opts);
}

export async function rollAndGrantItem(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  tableId: string,
  deps: { rng?: Rng; readShard?: (entryName: string) => Promise<any>; fixedRoll?: number } = {}
): Promise<{ ok: boolean; message: string; roll: number; label: string }> {
  const rolled = await rollTable(compiled, store, tableId, { actorId, fixedRoll: deps.fixedRoll }, deps);
  const granted = grantCatalogItem(compiled, store, actorId, rolled.roll, { rng: deps.rng });
  return {
    ok: granted.ok,
    message: granted.ok ? `[${rolled.roll}] ${granted.message}` : `[${rolled.roll}] ${rolled.label}`,
    roll: rolled.roll,
    label: rolled.label,
  };
}
