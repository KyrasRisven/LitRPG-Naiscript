import { LIMITS } from '../core/limits.ts';
import { resolveTableEntrySubOption } from './tablesDecks.ts';
import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, HookAction, Rng, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorRoleAndClassHooks } from '../manifest/rolesClasses.ts';
import { getActorItemAndFacilityHooks, getItemDef } from '../manifest/itemEffects.ts';
import { drawCard, shuffleDeck } from './tablesDecks.ts';
import { resolveSettingsMap } from './settings.ts';

export interface HookDispatchResult {
  cancelledPartnerHooks: boolean;
  cues: string[];
  txDelta: number | null;
  interrupted: boolean;
  log: string[];
}

export interface HookDeps {
  rng?: Rng;
  depth?: number;
  seenHookIds?: Set<string>;
  onLog?: (msg: string) => void;
  applyResourceDelta?: (compiled: CompiledRuleset, store: StoreState, tx: any, deps: any) => any;
  helpers?: Record<string, (...args: any[]) => any>;
}

function resolveChoiceToken(val: any, ctx: Record<string, any>): any {
  if (typeof val !== 'string') return val;
  const choice = ctx.choice;
  if (!choice || typeof choice !== 'object') return val;
  if (val.startsWith('$choice.')) {
    const k = val.slice('$choice.'.length);
    return k in choice ? choice[k] : val;
  }
  if (val.includes('{{choice.')) {
    return val.replace(/\{\{choice\.([^}]+)\}\}/g, (_, k) => {
      const key = String(k).trim();
      return key in choice ? String(choice[key] ?? '') : '';
    });
  }
  return val;
}

function rollInlineTableForHook(
  compiled: CompiledRuleset,
  tableId: string,
  rng: Rng
): { roll: number; label: string; values?: Record<string, any> } | null {
  const tDef = compiled.manifest.tables?.[tableId];
  if (!tDef || !Array.isArray(tDef.entries) || tDef.entries.length === 0) return null;
  const rollVal = tDef.dice
    ? Number(evalExpr(tDef.dice, {}, { rng }).value ?? 1)
    : rng.rollDie(tDef.entries.length);
  const parsed = tDef.entries.map((e) => {
    const s = String(e.range ?? '').trim();
    const dash = s.indexOf('-');
    if (dash > 0) {
      const a = Number(s.slice(0, dash).trim());
      const b = Number(s.slice(dash + 1).trim());
      return { entry: e, min: Math.min(a, b), max: Math.max(a, b) };
    }
    const n = Number(s);
    return { entry: e, min: n, max: n };
  });
  parsed.sort((a, b) => a.min - b.min);
  const hit =
    parsed.find((p) => rollVal >= p.min && rollVal <= p.max) ||
    (rollVal < parsed[0].min ? parsed[0] : parsed[parsed.length - 1]);
  const resolved = resolveTableEntrySubOption(hit.entry, rng);
  if (resolved.subtableRef && compiled.manifest.tables?.[resolved.subtableRef]) {
    const sub = rollInlineTableForHook(compiled, resolved.subtableRef, rng);
    if (sub) {
      return {
        roll: rollVal,
        label: `${resolved.label}: ${sub.label}`,
        values: { ...(resolved.values || {}), ...(sub.values || {}) },
      };
    }
  }
  return { roll: rollVal, label: resolved.label, values: resolved.values };
}

function resolveTargetActorId(store: StoreState, ref: string | undefined, ctx: Record<string, any>): string {
  if (!ref || ref === 'self') return ctx.self?.id || ctx.actor?.id || store.activeActorId;
  if (ref === 'target') return ctx.target?.id || ctx.defender?.id || ctx.self?.id || store.activeActorId;
  if (ref === 'source') return ctx.source?.id || ctx.attacker?.id || store.activeActorId;
  if (ref === 'partner') return ctx.partner?.id || store.activeActorId;
  return store.actors[ref] ? ref : store.activeActorId;
}

export function resolveRollTableId(store: StoreState, act: Record<string, any>): string | undefined {
  if (act?.stageFieldTableMap) {
    const val = store.stage?.fields?.[act.stageFieldTableMap.field];
    return act.stageFieldTableMap.map?.[val] || act.stageFieldTableMap.defaultTableId;
  }
  return act?.tableId;
}

function buildDefaultEngineHelpers(
  compiled: CompiledRuleset,
  store: StoreState,
  ctx: Record<string, any> = {}
): Record<string, (...args: any[]) => any> {
  const selfActor = ctx.self || ctx.actor || store.actors[store.activeActorId];
  const defActor = ctx.defender || ctx.target;
  const resolveRef = (ref: string) =>
    ref === 'self' ? (selfActor?.id || '') : ref === 'target' ? (defActor?.id || '') : ref;
  return {
    hasCondition: (key: string, targetRef?: string) => {
      const a = targetRef ? store.actors[resolveRef(targetRef)] : selfActor;
      return Boolean(a && Array.isArray(a.conditions) && a.conditions.some((c: any) => c.key === key));
    },
    hasPower: (name: string, targetRef?: string) => {
      const a = targetRef ? store.actors[resolveRef(targetRef)] : selfActor;
      if (!a) return false;
      const q = String(name || '').trim().toLowerCase();
      const ps = a.flags?.powers;
      if (Array.isArray(ps) && ps.some((p: any) => String(p || '').toLowerCase() === q)) return true;
      if (typeof ps === 'string' && ps.toLowerCase() === q) return true;
      return Array.isArray(a.traits) && a.traits.some((t: any) => String(t || '').toLowerCase() === q);
    },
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
    hasEdge: (edgeType: string, fromRef: string, toRef: string) => {
      const fromId = resolveRef(fromRef);
      const toId = resolveRef(toRef);
      if (!fromId || !toId) return false;
      return (store.relationships || []).some(
        (e) => e.edgeType === edgeType && e.from === fromId && e.to === toId && e.value > 0
      );
    },
    edgeValue: (edgeType: string, fromRef: string, toRef: string) => {
      const fromId = resolveRef(fromRef);
      const toId = resolveRef(toRef);
      if (!fromId || !toId) return 0;
      const found = (store.relationships || []).find(
        (e) => e.edgeType === edgeType && e.from === fromId && e.to === toId
      );
      return found ? Number(found.value || 0) : 0;
    },
    includesText: (str: any, substr: string) =>
      String(str ?? '').toLowerCase().includes(String(substr ?? '').toLowerCase()),
  };
}

export function executeHookActions(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: HookAction[] = [],
  ctx: Record<string, any> = {},
  deps: HookDeps = {}
): HookDispatchResult {
  const rng = deps.rng ?? createRng();
  const evalCtx = ctx.settings ? ctx : { ...ctx, settings: resolveSettingsMap(compiled, store) };
  const evalOpts = { rng, helpers: { ...buildDefaultEngineHelpers(compiled, store, evalCtx), ...(deps.helpers || {}) } };
  const depth = deps.depth ?? 0;
  const maxDepth = compiled.manifest.hookGuardrails?.maxDepth ?? LIMITS.maxHookDepth;
  const out: HookDispatchResult = { cancelledPartnerHooks: false, cues: [], txDelta: null, interrupted: false, log: [] };
  if (depth >= maxDepth) return out;

  for (const act of actions) {
    if (typeof act.when === 'string' && act.when.trim()) {
      const ok = Boolean(evalExpr(act.when, evalCtx, evalOpts).value);
      if (!ok) continue;
    }
    switch (act.op) {
      case 'prime_cue': {
        const text = String(evalExpr(act.textExpr, ctx, evalOpts).value ?? '');
        if (text) {
          out.cues.push(text);
          store.ui.primedCue = text;
          out.log.push(text);
          deps.onLog?.(text);
        }
        break;
      }
      case 'modify_tx': {
        const val = Number(evalExpr(act.expr, ctx, evalOpts).value ?? 0);
        out.txDelta = val;
        if (ctx.tx) ctx.tx.delta = val;
        break;
      }
      case 'delta_resource': {
        if (act.target === 'target' && !ctx.target && !ctx.defender) break;
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const resKey = act.resource === '$weapon.damageResource' ? (ctx.weapon?.damageResource || 'hp') : act.resource;
        const dmgType = act.damageType === '$weapon.damageType' ? (ctx.weapon?.damageType || '') : act.damageType;
        const delta = Number(evalExpr(act.expr, ctx, evalOpts).value ?? 0);
        const maxTarget =
          act.maxTargetExpr !== undefined
            ? Number(evalExpr(act.maxTargetExpr, ctx, evalOpts).value)
            : undefined;
        const minTarget =
          act.minTargetExpr !== undefined
            ? Number(evalExpr(act.minTargetExpr, ctx, evalOpts).value)
            : undefined;
        if (deps.applyResourceDelta) {
          const sub = deps.applyResourceDelta(
            compiled,
            store,
            {
              targetId,
              resource: resKey,
              delta,
              sourceTag: act.sourceTag,
              damageType: dmgType,
              causedBy: ctx.actor?.id || ctx.self?.id,
              ...(maxTarget !== undefined && Number.isFinite(maxTarget) ? { maxTarget } : {}),
              ...(minTarget !== undefined && Number.isFinite(minTarget) ? { minTarget } : {}),
            },
            { ...deps, depth: depth + 1 }
          );
          if (sub?.cues) out.cues.push(...sub.cues);
        } else if (store.actors[targetId]) {
          store.actors[targetId].res[resKey] = (store.actors[targetId].res[resKey] ?? 0) + delta;
          store.stateRev++;
        }
        break;
      }
      case 'apply_condition': {
        if (act.target === 'target' && !ctx.target && !ctx.defender) break;
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor && !actor.conditions.some((c) => c.key === act.key)) {
          const dur = act.durationExpr ? Number(evalExpr(act.durationExpr, ctx, evalOpts).value ?? 1) : undefined;
          actor.conditions.push({ key: act.key, remaining: dur, unit: act.unit || 'turns', data: act.data });
          store.stateRev++;
        }
        break;
      }
      case 'remove_condition': {
        if (act.target === 'target' && !ctx.target && !ctx.defender) break;
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor) {
          const had = actor.conditions.some((c) => c.key === act.key);
          actor.conditions = actor.conditions.filter((c) => c.key !== act.key);
          if (had) {
            store.stateRev++;
            dispatchHooks(
              compiled,
              store,
              'onConditionRemoved',
              { ...ctx, actor, self: actor, condition: act.key },
              { rng, depth: depth + 1, seenHookIds: deps.seenHookIds, applyResourceDelta: deps.applyResourceDelta, helpers: deps.helpers }
            );
          }
        }
        break;
      }
      case 'apply_restraint': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const rDef = compiled.manifest.restraints?.restraints?.[act.restraintKey];
        if (actor && rDef) {
          const maxWear = typeof rDef.wear === 'number' ? rDef.wear : rDef.wear.max ?? 100;
          const lockType = act.lockType || rDef.lock?.lockType;
          const lockState = lockType
            ? {
                locked: true,
                lockType,
                ...(act.keyholder ? { keyholder: act.keyholder } : {}),
                ...(typeof rDef.lock?.unlockAtMinutes === 'number'
                  ? { unlockAtMinutes: store.world.timeMinutes + rDef.lock.unlockAtMinutes }
                  : {}),
              }
            : undefined;
          const existing = actor.activeRestraints.find((r) => r.key === act.restraintKey);
          if (existing) {
            existing.tightness = Math.min(rDef.maxTightness ?? 5, (existing.tightness ?? rDef.tightness) + 1);
            if (!existing.lockState?.locked && lockState) {
              existing.lockState = lockState;
            }
          } else {
            actor.activeRestraints.push({
              key: act.restraintKey,
              durability: maxWear,
              tightness: rDef.tightness,
              progress: 0,
              ...(lockState ? { lockState } : {}),
            });
          }
          store.stateRev++;
        } else if (actor) {
          const iDef = compiled.manifest.items?.[act.restraintKey];
          if (iDef?.restraint) {
            const defaultMaxWear = compiled.manifest.equipment?.defaultWearModel?.max ?? 100;
            let inv = actor.inventory.find((i) => i.key === iDef.key);
            const wasBound = Boolean(inv?.bound);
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
            const rc = iDef.restraint;
            if (rc.bindOnEquip !== false) {
              inv.bound = true;
              inv.tightness = wasBound
                ? Math.min(rc.maxTightness ?? 5, (inv.tightness ?? rc.tightness ?? 1) + 1)
                : (inv.tightness ?? rc.tightness ?? 1);
              inv.progress = inv.progress ?? 0;
            }
            const lockType = act.lockType || rc.lock?.lockType;
            if (lockType) {
              if (!inv.lockState?.locked) {
                inv.lockState = {
                  locked: true,
                  lockType,
                  ...(act.keyholder ? { keyholder: act.keyholder } : {}),
                  ...(typeof rc.lock?.unlockAtMinutes === 'number'
                    ? { unlockAtMinutes: store.world.timeMinutes + rc.lock.unlockAtMinutes }
                    : {}),
                };
              }
              inv.locked = true;
            }
            store.stateRev++;
          }
        }
        break;
      }
      case 'grant_item': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const itemKey = String(resolveChoiceToken(act.itemKey || act.key || '', ctx));
        const def = compiled.manifest.items?.[itemKey];
        if (actor && def) {
          const shouldEquip =
            act.equip !== undefined
              ? Boolean(act.equip)
              : Boolean(
                  def.autoEquip ||
                    def.cursed ||
                    def.kind === 'curse' ||
                    def.kind === 'technique' ||
                    def.kind === 'uniform' ||
                    def.kind === 'equipment'
                );
          let inv = actor.inventory.find((i) => i.key === def.key);
          if (inv) {
            if (shouldEquip) inv.equipped = true;
          } else {
            const defaultMaxWear = compiled.manifest.equipment?.defaultWearModel?.max ?? 100;
            const cPrimarySlot = compiled.manifest.equipment?.costumeConfig?.primarySlot || 'primary_costume';
            inv = {
              key: def.key,
              name: def.name,
              slot: def.slot || (def.kind === 'uniform' || def.kind === 'costume' ? cPrimarySlot : 'equipped_item'),
              layerId: def.layerId,
              equipped: shouldEquip,
              wear: defaultMaxWear,
              maxWear: defaultMaxWear,
              ...(def.cursed ? { curse: { bindOnEquip: true } } : {}),
              ...(def.locked ? { locked: true } : {}),
            };
            actor.inventory.push(inv);
          }
          const isCursed = Boolean(def.cursed || inv.curse?.bindOnEquip);
          const hasLock = Boolean(def.restraint?.lock);
          const shouldBind = Boolean(
            shouldEquip &&
            def.restraint &&
            (isCursed || act.lock === true || (!hasLock && def.restraint.bindOnEquip !== false))
          );
          if (shouldBind) {
            inv.bound = true;
            inv.tightness = inv.tightness ?? def.restraint!.tightness ?? 1;
            inv.progress = inv.progress ?? 0;
            if (hasLock && !inv.lockState?.locked) {
              inv.lockState = {
                locked: true,
                lockType: def.restraint!.lock!.lockType,
                ...(typeof def.restraint!.lock!.unlockAtMinutes === 'number'
                  ? { unlockAtMinutes: store.world.timeMinutes + def.restraint!.lock!.unlockAtMinutes }
                  : {}),
              };
              inv.locked = true;
            }
          }
          store.stateRev++;
        }
        break;
      }
      case 'remove_item': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const itemKey = String(resolveChoiceToken(act.itemKey || act.key || '', ctx));
        if (actor) {
          if (itemKey === '*' && act.kind) {
            actor.inventory = actor.inventory.filter((i) => {
              const def = compiled.manifest.items?.[i.key];
              return def?.kind !== act.kind;
            });
          } else {
            actor.inventory = actor.inventory.filter((i) => i.key !== itemKey && i.slot !== itemKey);
          }
          store.stateRev++;
        }
        break;
      }
      case 'remove_restraint': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor) {
          actor.activeRestraints =
            act.zoneOrKey === '*'
              ? []
              : actor.activeRestraints.filter((r) => {
                  if (r.key === act.zoneOrKey) return false;
                  const rDef = compiled.manifest.restraints?.restraints?.[r.key];
                  if (Array.isArray(rDef?.zones) && rDef.zones.includes(act.zoneOrKey)) return false;
                  return true;
                });
          actor.inventory = (actor.inventory || []).filter((inv) => {
            if (!inv?.bound) return true;
            const iDef = compiled.manifest.items?.[inv.key];
            const matches =
              act.zoneOrKey === '*' ||
              inv.key === act.zoneOrKey ||
              inv.slot === act.zoneOrKey ||
              (Array.isArray(iDef?.restraint?.zones) && iDef.restraint.zones.includes(act.zoneOrKey));
            if (!matches) return true;
            inv.bound = false;
            inv.locked = false;
            if (inv.lockState) inv.lockState.locked = false;
            inv.progress = 0;
            inv.equipped = false;
            inv.garmentState = 'removed';
            return !iDef?.restraint?.destroyOnEscape;
          });
          store.stateRev++;
        }
        break;
      }
      case 'delta_edge': {
        const fromId = resolveTargetActorId(store, act.from, ctx);
        const toId = resolveTargetActorId(store, act.to, ctx);
        if (fromId === toId && act.from !== act.to) break;
        const delta = Number(evalExpr(act.expr, ctx, evalOpts).value ?? 0);
        const ex = store.relationships.find((e) => e.edgeType === act.edgeType && e.from === fromId && e.to === toId);
        if (ex) ex.value += delta;
        else store.relationships.push({ edgeType: act.edgeType, from: fromId, to: toId, value: delta });
        store.stateRev++;
        break;
      }
      case 'cancel_partner_hook': {
        out.cancelledPartnerHooks = true;
        break;
      }
      case 'tick_track': {
        const delta = Number(evalExpr(act.expr, ctx, evalOpts).value ?? 0);
        store.tracks[act.trackKey] = (store.tracks[act.trackKey] ?? 0) + delta;
        store.stateRev++;
        break;
      }
      case 'draw_card': {
        drawCard(compiled, store, act.deckId, { toHand: act.toHand }, { rng });
        break;
      }
      case 'shuffle_deck': {
        shuffleDeck(compiled, store, act.deckId, { rng });
        break;
      }
      case 'set_world_var': {
        store.world.vars[act.key] = evalExpr(act.expr, ctx, evalOpts).value;
        store.stateRev++;
        break;
      }
      case 'interrupt_remaining_passes': {
        out.interrupted = true;
        break;
      }
      case 'damage_item': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const amt = Number(evalExpr(act.expr, ctx, evalOpts).value ?? 0);
        const itm = actor?.inventory.find((i) => i.key === act.slotOrItem || i.slot === act.slotOrItem);
        if (itm && typeof itm.wear === 'number') {
          itm.wear = Math.max(0, itm.wear - amt);
          store.stateRev++;
        }
        break;
      }
      case 'set_attr': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const attrKey = String(resolveChoiceToken(act.attr, ctx) || '');
        if (actor && attrKey) {
          const cur = actor.attr[attrKey] ?? 0;
          const v = Number(evalExpr(act.expr, { ...ctx, val: cur }, evalOpts).value ?? cur);
          if (act.mode === 'add') actor.attr[attrKey] = cur + v;
          else if (act.mode === 'mult') actor.attr[attrKey] = cur * v;
          else if (act.mode === 'shift_toward') {
            const tgt = Number(evalExpr(act.targetExpr || '0', ctx, evalOpts).value ?? 0);
            actor.attr[attrKey] = cur < tgt ? Math.min(tgt, cur + Math.abs(v)) : Math.max(tgt, cur - Math.abs(v));
          } else {
            actor.attr[attrKey] = v;
          }
          store.stateRev++;
        }
        break;
      }
      case 'add_timed_effect': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor) {
          if (!Array.isArray(actor.timedEffects)) actor.timedEffects = [];
          const mins = Math.max(1, Number(act.durationMinutes ?? (act.durationExpr ? evalExpr(act.durationExpr, ctx, evalOpts).value : 10)));
          const id = String(resolveChoiceToken(act.id || act.label || 'effect', ctx));
          const ex = actor.timedEffects.find((t) => t.id === id);
          const statMods: Record<string, number> | undefined = act.statMods ? { ...act.statMods } : undefined;
          const finalStatMods = statMods || (act.statModChoice ? {} : undefined);
          if (act.statModChoice && finalStatMods) {
            const chosenAttr = String(resolveChoiceToken(`$choice.${act.statModChoice.choiceKey}`, ctx) || '');
            if (chosenAttr && chosenAttr !== `$choice.${act.statModChoice.choiceKey}`) {
              finalStatMods[chosenAttr] = (finalStatMods[chosenAttr] ?? 0) + Number(act.statModChoice.delta ?? 0);
            }
          }
          const attrOverrides: Record<string, any> | undefined = act.attributeOverrides ? { ...act.attributeOverrides } : undefined;
          const finalAttrOv = attrOverrides || (act.attrOverrideChoice || Array.isArray(act.disabledAttrs) ? {} : undefined);
          if (Array.isArray(act.disabledAttrs) && finalAttrOv) {
            for (const da of act.disabledAttrs) {
              finalAttrOv[da] = { ...(finalAttrOv[da] || {}), disable: true };
            }
          }
          if (act.attrOverrideChoice && finalAttrOv) {
            const chosenAttr = String(resolveChoiceToken(`$choice.${act.attrOverrideChoice.choiceKey}`, ctx) || '');
            if (chosenAttr && chosenAttr !== `$choice.${act.attrOverrideChoice.choiceKey}`) {
              const ov: Record<string, any> = {};
              if (typeof act.attrOverrideChoice.set === 'number') ov.set = act.attrOverrideChoice.set;
              if (typeof act.attrOverrideChoice.min === 'number') ov.min = act.attrOverrideChoice.min;
              if (typeof act.attrOverrideChoice.max === 'number') ov.max = act.attrOverrideChoice.max;
              finalAttrOv[chosenAttr] = ov;
            }
          }
          let tempClassSwap: any;
          if (act.tempClassSwap) {
            const toCls = String(resolveChoiceToken(act.tempClassSwap.toClass, ctx) || '');
            if (toCls) {
              const prevArchetypes = [...actor.archetypes];
              tempClassSwap = { fromClass: act.tempClassSwap.fromClass, toClass: toCls, prevArchetypes };
              if (actor.archetypes.length > 0) actor.archetypes[0] = toCls;
              else actor.archetypes.push(toCls);
            }
          }
          const resolvedAppearance = act.appearance
            ? {
                ...act.appearance,
                prose: act.appearance.prose ? String(resolveChoiceToken(act.appearance.prose, ctx)) : undefined,
                imageTags: act.appearance.imageTags ? String(resolveChoiceToken(act.appearance.imageTags, ctx)) : undefined,
                throughProse: act.appearance.throughProse ? String(resolveChoiceToken(act.appearance.throughProse, ctx)) : undefined,
                throughImageTags: act.appearance.throughImageTags ? String(resolveChoiceToken(act.appearance.throughImageTags, ctx)) : undefined,
                parts: Array.isArray(act.appearance.parts)
                  ? act.appearance.parts.map((p: any) => ({
                      ...p,
                      prose: p.prose ? String(resolveChoiceToken(p.prose, ctx)) : undefined,
                      imageTags: p.imageTags ? String(resolveChoiceToken(p.imageTags, ctx)) : undefined,
                      throughProse: p.throughProse ? String(resolveChoiceToken(p.throughProse, ctx)) : undefined,
                      throughImageTags: p.throughImageTags ? String(resolveChoiceToken(p.throughImageTags, ctx)) : undefined,
                    }))
                  : undefined,
              }
            : undefined;
          const entry = {
            id,
            label: String(resolveChoiceToken(act.label || id, ctx)),
            sourceKey: act.sourceKey,
            remainingMinutes: mins,
            statMods: finalStatMods,
            attributeOverrides: finalAttrOv,
            sidelined: Boolean(act.sidelined),
            dotResource: act.dotResource ? { ...act.dotResource } : undefined,
            tempClassSwap,
            appearance: resolvedAppearance,
            onExpire: Array.isArray(act.onExpire) ? act.onExpire : undefined,
          };
          if (ex) Object.assign(ex, entry);
          else actor.timedEffects.push(entry);
          store.stateRev++;
        }
        break;
      }
      case 'add_trait': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const trait = String(resolveChoiceToken(act.trait, ctx) || '');
        if (actor && trait && !actor.traits.includes(trait)) {
          actor.traits.push(trait);
          store.stateRev++;
        }
        break;
      }
      case 'remove_trait': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const trait = String(resolveChoiceToken(act.trait, ctx) || '');
        if (actor && trait) {
          actor.traits = actor.traits.filter((t) => t !== trait);
          store.stateRev++;
        }
        break;
      }
      case 'set_flag': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const flagKey = String(resolveChoiceToken(act.key, ctx) || '');
        if (actor && flagKey) {
          actor.flags[flagKey] = act.expr !== undefined ? evalExpr(act.expr, ctx, evalOpts).value : resolveChoiceToken(act.value, ctx);
          store.stateRev++;
        }
        break;
      }
      case 'set_explosion': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const val = String(resolveChoiceToken(act.value, ctx) || '');
        if (actor && val) {
          actor.flags.stressExplosion = val;
          store.stateRev++;
        }
        break;
      }
      case 'swap_attrs': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor && act.attrA && act.attrB) {
          const valA = actor.attr[act.attrA] ?? 0;
          const valB = actor.attr[act.attrB] ?? 0;
          const keyB = valA === valB && act.fallbackAttr ? act.fallbackAttr : act.attrB;
          const tmp = actor.attr[act.attrA] ?? 0;
          actor.attr[act.attrA] = actor.attr[keyB] ?? 0;
          actor.attr[keyB] = tmp;
          store.stateRev++;
        }
        break;
      }
      case 'set_stage_field': {
        const fieldKey = String(resolveChoiceToken(act.field, ctx) || '');
        if (fieldKey) {
          store.stage.fields[fieldKey] = act.expr !== undefined ? evalExpr(act.expr, ctx, evalOpts).value : resolveChoiceToken(act.value, ctx);
          store.stateRev++;
        }
        break;
      }
      case 'change_role': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor) {
          if (Array.isArray(act.toggleBetween) && act.toggleBetween.length === 2) {
            const [r1, r2] = act.toggleBetween;
            actor.role = actor.role === r1 ? r2 : r1;
          } else if (act.role) {
            actor.role = String(resolveChoiceToken(act.role, ctx));
          }
          store.stateRev++;
        }
        break;
      }
      case 'swap_class': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const toLabel = String(resolveChoiceToken(act.toClass, ctx) || '');
        if (actor && toLabel) {
          if (Array.isArray(act.fromClasses) && act.fromClasses.length > 0) {
            const idx = actor.archetypes.findIndex((a) => act.fromClasses.includes(a));
            if (idx >= 0) actor.archetypes[idx] = toLabel;
            else if (actor.archetypes.length > 0) actor.archetypes[0] = toLabel;
            else actor.archetypes.push(toLabel);
          } else if (actor.archetypes.length > 0) {
            actor.archetypes[0] = toLabel;
          } else {
            actor.archetypes.push(toLabel);
          }
          if (act.statMods && typeof act.statMods === 'object') {
            for (const [ak, delta] of Object.entries(act.statMods)) {
              if (typeof delta === 'number') actor.attr[ak] = Math.max(0, (actor.attr[ak] ?? 0) + delta);
            }
          }
          store.stateRev++;
        }
        break;
      }
      case 'rename_append': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor && act.suffix && !actor.name.endsWith(String(act.suffix))) {
          actor.name = `${actor.name}${act.suffix}`;
          store.stateRev++;
        }
        break;
      }
      case 'reassign_edge': {
        const edgeType = String(act.edgeType || '');
        if (!edgeType) break;
        const newTo = resolveTargetActorId(store, act.to, ctx);
        const edge = store.relationships.find((e) => e.edgeType === edgeType);
        if (edge) {
          edge.to = newTo;
          store.stateRev++;
        }
        break;
      }
      case 'spawn_actor': {
        const baseName = String(resolveChoiceToken(act.name || 'Summon', ctx));
        const id = `pet_${Object.keys(store.actors).length + 1}_${baseName.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const attr: Record<string, number> = {};
        for (const a of compiled.manifest.attributes || []) {
          attr[a.key] = act.attrs?.[a.key] ?? act.defaultAttr ?? a.defaultValue;
        }
        const defaultRole =
          compiled.manifest.companionSync?.castDefaultRole && compiled.manifest.roles?.[compiled.manifest.companionSync.castDefaultRole]
            ? compiled.manifest.companionSync.castDefaultRole
            : (Object.keys(compiled.manifest.roles || {})[0] || '');
        const spawnRole = String(act.role || defaultRole);
        const res: Record<string, number> = {};
        const resMax: Record<string, number> = {};
        const spirit = Number(act.spirit ?? 10);
        for (const r of compiled.manifest.resources || []) {
          const maxVal = r.maxExpr
            ? Math.max(0, Number(evalExpr(r.maxExpr, { actor: { level: 1, role: spawnRole, attr }, attr, mod: {}, derived: { spirit }, res }, evalOpts).value ?? 0))
            : 0;
          resMax[r.key] = act.resMax?.[r.key] ?? (maxVal || (r.isDamagePool ? spirit : 0));
          res[r.key] = act.resources?.[r.key] ?? (r.startExpr === 'max' ? resMax[r.key] : (r.min ?? 0));
        }
        store.actors[id] = {
          id,
          name: baseName,
          role: spawnRole,
          inScene: true,
          level: 1,
          archetypes: [],
          archetypeLevels: {},
          archetypeXp: {},
          traits: Array.isArray(act.traits) ? [...act.traits] : [],
          attr,
          res,
          resMax,
          bodyPartHp: {},
          disabledZones: [],
          skillState: {},
          conditions: [],
          activeRestraints: [],
          revealedCurses: [],
          knownCurseRemovals: [],
          inventory: [],
          flags: { spawnedBy: ctx.actor?.id || store.activeActorId },
          memoizedRolls: {},
          biometrics: {},
          hands: {},
        };
        store.stateRev++;
        break;
      }
      case 'roll_table': {
        const targetId = resolveTargetActorId(store, act.targetActor || 'self', ctx);
        const actor = store.actors[targetId];
        const dest = act.target || 'cue';
        if (dest === 'grant_random_item') {
          const allKeys = Object.keys(compiled.manifest.items || {}).filter((k) => k !== act.excludeKey);
          if (actor && allKeys.length > 0) {
            const pickKey = allKeys[rng.rollDie(allKeys.length) - 1];
            const pickDef = compiled.manifest.items![pickKey];
            if (!actor.inventory.some((i) => i.key === pickKey)) {
              actor.inventory.push({ key: pickKey, name: pickDef.name, slot: pickDef.slot || 'equipped_item', equipped: Boolean(pickDef.cursed || pickDef.kind === 'technique') });
            }
            const cue = `Rolled item: ${pickDef.name}`;
            store.ui.primedCue = cue;
            out.cues.push(cue);
            store.stateRev++;
          }
          break;
        }
        const tableId = resolveRollTableId(store, act);
        if (!tableId) break;
        const count = Math.max(1, Number(act.count ?? 1));
        const rolledItems: Array<{ roll: number; label: string; values?: Record<string, any> }> = [];
        for (let i = 0; i < count; i++) {
          const r = rollInlineTableForHook(compiled, tableId, rng);
          if (r) rolledItems.push(r);
        }
        if (rolledItems.length === 0) break;
        if (dest === 'traits' && actor) {
          for (const ri of rolledItems) {
            if (!actor.traits.includes(ri.label)) actor.traits.push(ri.label);
          }
          const cue = `Gained trait(s): ${rolledItems.map((r) => r.label).join(', ')}`;
          store.ui.primedCue = cue;
          out.cues.push(cue);
          store.stateRev++;
        } else if (dest === 'flag' && actor) {
          const fk = String(act.flagKey || tableId);
          actor.flags[fk] = count > 1 || act.asArray ? rolledItems.map((r) => r.label) : rolledItems[0].label;
          const cue = `Rolled ${fk}: ${rolledItems.map((r) => r.label).join(', ')}`;
          store.ui.primedCue = cue;
          out.cues.push(cue);
          store.stateRev++;
        } else if (dest === 'weapon' && actor) {
          const w = rolledItems[0].label;
          actor.flags.rolledWeapon = w;
          const cue = `Rolled weapon: ${w}`;
          store.ui.primedCue = cue;
          out.cues.push(cue);
          store.stateRev++;
        } else if (dest === 'spawn_actor') {
          const ri = rolledItems[0];
          const baseName = ri.label;
          const id = `pet_${Object.keys(store.actors).length + 1}_${baseName.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
          const attr: Record<string, number> = {};
          for (const a of compiled.manifest.attributes || []) {
            attr[a.key] = ri.values?.[a.key] ?? act.defaultAttr ?? a.defaultValue;
          }
          const defaultRole =
            compiled.manifest.companionSync?.castDefaultRole && compiled.manifest.roles?.[compiled.manifest.companionSync.castDefaultRole]
              ? compiled.manifest.companionSync.castDefaultRole
              : (Object.keys(compiled.manifest.roles || {})[0] || '');
          const spawnRole = String(act.role || defaultRole);
          const spirit = Number(ri.values?.hp ?? act.spirit ?? 10);
          const res: Record<string, number> = {};
          const resMax: Record<string, number> = {};
          for (const r of compiled.manifest.resources || []) {
            const maxVal = r.maxExpr
              ? Math.max(0, Number(evalExpr(r.maxExpr, { actor: { level: 1, role: spawnRole, attr }, attr, mod: {}, derived: { spirit }, res }, evalOpts).value ?? 0))
              : 0;
            resMax[r.key] = maxVal || (r.isDamagePool ? spirit : 0);
            res[r.key] = r.startExpr === 'max' ? resMax[r.key] : (r.min ?? 0);
          }
          store.actors[id] = {
            id,
            name: baseName,
            role: spawnRole,
            inScene: true,
            level: 1,
            archetypes: [],
            archetypeLevels: {},
            archetypeXp: {},
            traits: [],
            attr,
            res,
            resMax,
            bodyPartHp: {},
            disabledZones: [],
            skillState: {},
            conditions: [],
            activeRestraints: [],
            revealedCurses: [],
            knownCurseRemovals: [],
            inventory: [],
            flags: { spawnedBy: ctx.actor?.id || store.activeActorId },
            memoizedRolls: {},
            biometrics: {},
            hands: {},
          };
          const cue = `Summoned ${baseName}!`;
          store.ui.primedCue = cue;
          out.cues.push(cue);
          store.stateRev++;
        } else {
          const ri = rolledItems[0];
          const cue = `${act.prefix ?? act.primePrefix ?? ''}[${ri.roll}] ${ri.label}`;
          store.ui.primedCue = cue;
          out.cues.push(cue);
        }
        break;
      }
      case 'mirror_resource': {
        if (!act.resource) break;
        const fromId = resolveTargetActorId(store, act.from || 'self', ctx);
        const toId = resolveTargetActorId(store, act.to || 'target', ctx);
        const fromActor = store.actors[fromId];
        if (fromActor && toId && toId !== fromId) {
          if (!Array.isArray(fromActor.mirrorTargets)) fromActor.mirrorTargets = [];
          fromActor.mirrorTargets.push({
            resource: String(act.resource),
            targetId: toId,
            sourceKey: String(act.sourceKey || 'mirror'),
          });
          store.stateRev++;
        }
        break;
      }
      case 'reset_all_resource': {
        if (!act.resource) break;
        const rKey = String(act.resource);
        const rDef = compiled.manifest.resources.find((r) => r.key === rKey);
        for (const a of Object.values(store.actors)) {
          if (Array.isArray(act.excludeRoles) && act.excludeRoles.includes(a.role)) continue;
          if (rDef?.startExpr === 'max') a.res[rKey] = a.resMax[rKey] ?? 0;
          else if (rDef?.startExpr) a.res[rKey] = Number(evalExpr(rDef.startExpr, { actor: a, attr: a.attr, res: a.res }, evalOpts).value ?? 0);
          else a.res[rKey] = 0;
        }
        store.stateRev++;
        break;
      }
      case 'delta_all_resource': {
        if (!act.resource) break;
        const rKey = String(act.resource);
        const delta = Number(evalExpr(act.expr, ctx, evalOpts).value ?? 0);
        for (const a of Object.values(store.actors)) {
          if (!a.inScene) continue;
          if (deps.applyResourceDelta) {
            deps.applyResourceDelta(compiled, store, { targetId: a.id, resource: rKey, delta, sourceTag: act.sourceTag }, { ...deps, depth: depth + 1 });
          } else {
            a.res[rKey] = (a.res[rKey] ?? 0) + delta;
          }
        }
        store.stateRev++;
        break;
      }
      case 'arm_check_mod': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor) {
          const prev = (actor.flags.pendingCheckMod && typeof actor.flags.pendingCheckMod === 'object')
            ? actor.flags.pendingCheckMod
            : { dieMod: 0, attrMod: 0, resultMod: 0 };
          const dMod = act.dieModExpr !== undefined ? Number(evalExpr(act.dieModExpr, ctx, evalOpts).value ?? 0) : Number(act.dieMod ?? 0);
          const aMod = act.attrModExpr !== undefined ? Number(evalExpr(act.attrModExpr, ctx, evalOpts).value ?? 0) : Number(act.attrMod ?? 0);
          const rMod = act.resultModExpr !== undefined ? Number(evalExpr(act.resultModExpr, ctx, evalOpts).value ?? 0) : Number(act.resultMod ?? 0);
          actor.flags.pendingCheckMod = {
            dieMod: (Number(prev.dieMod) || 0) + (Number.isFinite(dMod) ? dMod : 0),
            attrMod: (Number(prev.attrMod) || 0) + (Number.isFinite(aMod) ? aMod : 0),
            resultMod: (Number(prev.resultMod) || 0) + (Number.isFinite(rMod) ? rMod : 0),
          };
          if (targetId === store.activeActorId) {
            if (!store.ui.rollDraft) store.ui.rollDraft = {};
            if (dMod !== 0) store.ui.rollDraft.boostDie = (store.ui.rollDraft.boostDie ?? 0) + dMod;
            if (aMod !== 0) store.ui.rollDraft.boostAttr = (store.ui.rollDraft.boostAttr ?? 0) + aMod;
          }
          store.stateRev++;
        }
        break;
      }
      case 'swap_bodies': {
        const aId = resolveTargetActorId(store, act.actorA || 'self', ctx);
        const bId = resolveTargetActorId(store, act.actorB || 'target', ctx);
        const a = store.actors[aId];
        const b = store.actors[bId];
        if (a && b && a.id !== b.id) {
          const tmpAttr = a.attr; a.attr = b.attr; b.attr = tmpAttr;
          const tmpArch = a.archetypes; a.archetypes = b.archetypes; b.archetypes = tmpArch;
          const tmpTraits = a.traits; a.traits = b.traits; b.traits = tmpTraits;
          store.stateRev++;
        }
        break;
      }
      case 'set_item_mode': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const itemKey = String(resolveChoiceToken(act.itemKey ?? act.key ?? '', ctx) ?? '').trim();
        const def = itemKey ? getItemDef(compiled, itemKey) : undefined;
        if (actor && def?.modes?.length) {
          const prevModeId = actor.itemModes?.[def.key] || def.modes[0].id;
          const prevMode = def.modes.find((m) => m.id === prevModeId);
          const rawMode = String(resolveChoiceToken(act.mode ?? act.modeId ?? 'next', ctx) ?? '').trim();
          const lowMode = rawMode.toLowerCase();
          const nextMode =
            !rawMode || lowMode === 'next' || lowMode === 'cycle'
              ? def.modes[(def.modes.findIndex((m) => m.id === prevModeId) + 1) % def.modes.length]
              : def.modes.find((m) => m.id.toLowerCase() === lowMode || m.label.toLowerCase() === lowMode);
          if (nextMode && nextMode.id !== prevModeId) {
            const mCtx = { ...ctx, actor, self: actor, item: def, prevMode: prevModeId, nextMode: nextMode.id };
            if (Array.isArray(prevMode?.onExit) && prevMode.onExit.length > 0) {
              const exRes = executeHookActions(compiled, store, prevMode.onExit, mCtx, { ...deps, depth: depth + 1 });
              out.cues.push(...exRes.cues);
            }
            if (!actor.itemModes) actor.itemModes = {};
            actor.itemModes[def.key] = nextMode.id;
            if (Array.isArray(nextMode.onEnter) && nextMode.onEnter.length > 0) {
              const enRes = executeHookActions(compiled, store, nextMode.onEnter, mCtx, { ...deps, depth: depth + 1 });
              out.cues.push(...enRes.cues);
            }
            store.stateRev++;
          }
        }
        break;
      }
      default:
        break;
    }
  }
  return out;
}

export function dispatchHooks(
  compiled: CompiledRuleset,
  store: StoreState,
  trigger: string,
  ctx: Record<string, any> = {},
  deps: HookDeps = {}
): HookDispatchResult {
  const rng = deps.rng ?? createRng();
  const evalCtx = ctx.settings ? ctx : { ...ctx, settings: resolveSettingsMap(compiled, store) };
  const evalOpts = { rng, helpers: { ...buildDefaultEngineHelpers(compiled, store, evalCtx), ...(deps.helpers || {}) } };
  const depth = deps.depth ?? 0;
  const maxDepth = compiled.manifest.hookGuardrails?.maxDepth ?? LIMITS.maxHookDepth;
  const seen = deps.seenHookIds ?? new Set<string>();
  const agg: HookDispatchResult = { cancelledPartnerHooks: false, cues: [], txDelta: null, interrupted: false, log: [] };
  if (depth >= maxDepth) return agg;

  const targetActor = evalCtx.actor || evalCtx.self || store.actors[store.activeActorId];
  const combinedHooks = [
    ...(compiled.manifest.hooks || []),
    ...getActorRoleAndClassHooks(compiled, targetActor),
    ...getActorItemAndFacilityHooks(compiled, store, targetActor),
  ];
  const dedupedHooks: typeof combinedHooks = [];
  const seenDefIds = new Set<string>();
  for (const h of combinedHooks) {
    if (seenDefIds.has(h.id)) continue;
    seenDefIds.add(h.id);
    dedupedHooks.push(h);
  }
  const hooks = dedupedHooks
    .filter((h) => h.trigger === trigger)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

  for (const h of hooks) {
    const once = h.oncePerTx ?? compiled.manifest.hookGuardrails?.defaultOncePerTx ?? false;
    if (once && seen.has(h.id)) continue;
    if (h.when) {
      const ok = Boolean(evalExpr(compiled.astCache.get(h.when) ?? h.when, evalCtx, evalOpts).value);
      if (!ok) continue;
    }
    if (once) seen.add(h.id);
    const res = executeHookActions(compiled, store, h.actions, evalCtx, {
      ...deps,
      depth: h.noCascade ? maxDepth : depth,
      seenHookIds: seen,
    });
    agg.cues.push(...res.cues);
    agg.log.push(...res.log);
    if (res.txDelta !== null) agg.txDelta = res.txDelta;
    if (res.cancelledPartnerHooks) agg.cancelledPartnerHooks = true;
    if (res.interrupted) agg.interrupted = true;
  }

  return agg;
}
