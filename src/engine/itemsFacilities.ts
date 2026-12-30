import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, HookAction, ItemChoiceDef, ItemChoiceOptionDef, Rng, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { aggregateActorItemMods, getFacilityDef, getItemDef } from '../manifest/itemEffects.ts';
import { getClassesForRole, getEffectiveAttributes, recalcActorResources } from '../manifest/rolesClasses.ts';
import { getActorComputed } from '../state/cache.ts';
import { executeHookActions } from './hooks.ts';
import { rollTable } from './tablesDecks.ts';
import { applyResourceDelta } from './transactions.ts';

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
  opts: { autoEquip?: boolean; rng?: Rng } = {}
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
      : Boolean(def.autoEquip || def.cursed || def.kind === 'technique' || def.kind === 'uniform' || def.kind === 'equipment');

  let inv = actor.inventory.find((i) => i.key === def.key);
  if (!inv) {
    inv = {
      key: def.key,
      name: def.name,
      slot: def.slot || (def.kind === 'uniform' ? 'primary_costume' : 'equipped_item'),
      layerId: def.layerId || (def.kind === 'uniform' ? 'uniform' : undefined),
      equipped: shouldEquip,
      curse: def.cursed ? { bindOnEquip: true } : undefined,
      locked: Boolean(def.locked),
    };
    actor.inventory.push(inv);
  } else if (shouldEquip) {
    inv.equipped = true;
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
      store.actors[pId] = {
        id: pId,
        name: petName,
        role: def.petTemplate.role || 'npc',
        inScene: true,
        level: 1,
        archetypes: [],
        archetypeLevels: {},
        archetypeXp: {},
        traits: Array.isArray(def.petTemplate.traits) ? [...def.petTemplate.traits] : [],
        attr: pAttr,
        res: { stress: 0, hp: sp },
        resMax: { stress: sp, hp: sp },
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
  inv.equipped = true;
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
  if (!opts.force && (def?.cursed || def?.locked || inv.curse?.bindOnEquip || inv.locked)) {
    return { ok: false, message: `Cannot remove ${def?.name || inv.name}: cursed or locked.` };
  }
  inv.equipped = false;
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
  modeId: string
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const def = getItemDef(compiled, keyOrNameOrRoll);
  if (!def || !def.modes?.length) return { ok: false, message: `${def?.name || keyOrNameOrRoll} has no modes.` };
  const mode = def.modes.find((m) => m.id.toLowerCase() === modeId.toLowerCase() || m.label.toLowerCase() === modeId.toLowerCase());
  if (!mode) return { ok: false, message: `Unknown mode '${modeId}' for ${def.name}. Available: ${def.modes.map((m) => m.id).join(', ')}` };
  if (!actor.itemModes) actor.itemModes = {};
  actor.itemModes[def.key] = mode.id;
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
  opts: { isFacility?: boolean; actionId?: string; rng?: Rng } = {}
): { needsChoice: boolean; result?: { ok: boolean; message: string; cues: string[] } } {
  const def = opts.isFacility
    ? getFacilityDef(compiled, keyOrNameOrRoll)
    : getItemDef(compiled, keyOrNameOrRoll);
  const aa = def?.activeActions?.find((a) => !opts.actionId || a.id === opts.actionId);
  const c0 = aa?.choices?.[0];
  if (def && aa && c0 && !c0.random) {
    const optsList = resolveItemChoiceOptions(compiled, store, actorId, c0);
    if (optsList.length > 1) {
      store.ui.pendingDecision = {
        kind: 'item_choice',
        isFacility: Boolean(opts.isFacility),
        actorId,
        key: def.key,
        actionId: aa.id,
        choiceKey: c0.key,
        prompt: `${def.name}: ${c0.label}`,
        options: optsList.slice(0, 8).map((o) => ({ value: o.value, label: o.label })),
      };
      store.stateRev++;
      return { needsChoice: true };
    }
  }
  const result = opts.isFacility
    ? useFacilityAction(compiled, store, actorId, keyOrNameOrRoll, { rng: opts.rng })
    : useItemAction(compiled, store, actorId, keyOrNameOrRoll, opts.actionId, { rng: opts.rng });
  return { needsChoice: false, result };
}

export function useItemAction(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number,
  actionId?: string,
  opts: { targetId?: string; choice?: string | Record<string, string>; rng?: Rng } = {}
): { ok: boolean; message: string; cues: string[]; chosen?: Record<string, string> } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.', cues: [] };
  const rng = opts.rng ?? createRng();
  const itemMods = aggregateActorItemMods(compiled, store, actor);
  if (itemMods.sidelined) return { ok: false, message: `${actor.name} is sidelined.`, cues: [] };

  const def = getItemDef(compiled, keyOrNameOrRoll);
  if (!def || !def.activeActions?.length) {
    return { ok: false, message: `${def?.name || keyOrNameOrRoll} has no active uses.`, cues: [] };
  }
  const aa = actionId
    ? def.activeActions.find((a) => a.id.toLowerCase() === actionId.toLowerCase())
    : def.activeActions[0];
  if (!aa) return { ok: false, message: `Unknown action '${actionId}' on ${def.name}.`, cues: [] };

  const chargeKey = `${def.key}:${aa.id}`;
  if (!actor.itemCharges) actor.itemCharges = {};
  const maxCharges = aa.charges ?? aa.usesPerSession;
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

  let cost = 0;
  if (aa.costResource && aa.costExpr) {
    if (aa.costResource === 'favor' && itemMods.favorSpendDieRemap && /^\d*d\d+$/i.test(aa.costExpr.trim())) {
      const parts = aa.costExpr.trim().toLowerCase().split('d');
      const cnt = Math.max(1, Number(parts[0] || 1));
      const sides = Math.max(2, Number(parts[1] || 6));
      for (let i = 0; i < cnt; i++) {
        const r = rng.rollDie(sides);
        cost += itemMods.favorSpendDieRemap[String(r)] ?? r;
      }
    } else {
      cost = Math.max(0, Math.floor(Number(evalExpr(aa.costExpr, ctx, { rng }).value ?? 0)));
    }
    if (cost > 0) {
      applyResourceDelta(compiled, store, { targetId: actor.id, resource: aa.costResource, delta: -cost, sourceTag: `item:${def.key}` }, { rng });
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
  if (aa.consumable) {
    actor.inventory = actor.inventory.filter((i) => i.key !== def.key);
  }
  store.stateRev++;
  return {
    ok: true,
    message: hRes.cues[0] || `Used ${def.name}: ${aa.label}${cost > 0 ? ` (-${cost} ${aa.costResource})` : ''}.`,
    cues: hRes.cues,
    chosen: choiceRes.choiceMap,
  };
}

export function useFacilityAction(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  keyOrNameOrRoll: string | number,
  opts: { targetId?: string; choice?: string | Record<string, string>; rng?: Rng } = {}
): { ok: boolean; message: string; cues: string[]; chosen?: Record<string, string> } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.', cues: [] };
  const def = getFacilityDef(compiled, keyOrNameOrRoll);
  if (!def || !def.activeActions?.length) {
    return { ok: false, message: `${def?.name || keyOrNameOrRoll} has no active uses.`, cues: [] };
  }
  const aa = def.activeActions[0];
  const rng = opts.rng ?? createRng();
  const choiceRes = buildChoiceMapAndBranchActions(compiled, store, actor.id, aa.choices, opts.choice, rng);
  if (!choiceRes.ok) {
    return { ok: false, message: choiceRes.message, cues: [] };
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
  if (aa.costResource && aa.costExpr) {
    const cost = Math.max(0, Math.floor(Number(evalExpr(aa.costExpr, ctx, { rng }).value ?? 0)));
    if (cost > 0) {
      applyResourceDelta(compiled, store, { targetId: actor.id, resource: aa.costResource, delta: -cost, sourceTag: `facility:${def.key}` }, { rng });
    }
  }
  const allActions = [...aa.actions, ...choiceRes.branchActions];
  const hRes = executeHookActions(compiled, store, allActions, ctx, { rng, applyResourceDelta });
  store.stateRev++;
  return {
    ok: true,
    message: hRes.cues[0] || `Activated ${def.name}: ${aa.label}.`,
    cues: hRes.cues,
    chosen: choiceRes.choiceMap,
  };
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
