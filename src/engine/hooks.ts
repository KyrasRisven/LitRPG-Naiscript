import { LIMITS } from '../core/limits.ts';
import { createRng } from '../core/rng.ts';
import type { CompiledRuleset, HookAction, Rng, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { drawCard, shuffleDeck } from './tablesDecks.ts';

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
}

function resolveTargetActorId(store: StoreState, ref: string | undefined, ctx: Record<string, any>): string {
  if (!ref || ref === 'self') return ctx.self?.id || ctx.actor?.id || store.activeActorId;
  if (ref === 'target') return ctx.target?.id || ctx.defender?.id || ctx.self?.id || store.activeActorId;
  if (ref === 'source') return ctx.source?.id || ctx.attacker?.id || store.activeActorId;
  if (ref === 'partner') return ctx.partner?.id || store.activeActorId;
  return store.actors[ref] ? ref : store.activeActorId;
}

export function executeHookActions(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: HookAction[] = [],
  ctx: Record<string, any> = {},
  deps: HookDeps = {}
): HookDispatchResult {
  const rng = deps.rng ?? createRng();
  const depth = deps.depth ?? 0;
  const maxDepth = compiled.manifest.hookGuardrails?.maxDepth ?? LIMITS.maxHookDepth;
  const out: HookDispatchResult = { cancelledPartnerHooks: false, cues: [], txDelta: null, interrupted: false, log: [] };
  if (depth >= maxDepth) return out;

  for (const act of actions) {
    switch (act.op) {
      case 'prime_cue': {
        const text = String(evalExpr(act.textExpr, ctx, { rng }).value ?? '');
        if (text) {
          out.cues.push(text);
          store.ui.primedCue = text;
          out.log.push(text);
          deps.onLog?.(text);
        }
        break;
      }
      case 'modify_tx': {
        const val = Number(evalExpr(act.expr, ctx, { rng }).value ?? 0);
        out.txDelta = val;
        if (ctx.tx) ctx.tx.delta = val;
        break;
      }
      case 'delta_resource': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const delta = Number(evalExpr(act.expr, ctx, { rng }).value ?? 0);
        if (deps.applyResourceDelta) {
          const sub = deps.applyResourceDelta(
            compiled,
            store,
            { targetId, resource: act.resource, delta, sourceTag: act.sourceTag, damageType: act.damageType },
            { ...deps, depth: depth + 1 }
          );
          if (sub?.cues) out.cues.push(...sub.cues);
        } else if (store.actors[targetId]) {
          store.actors[targetId].res[act.resource] = (store.actors[targetId].res[act.resource] ?? 0) + delta;
          store.stateRev++;
        }
        break;
      }
      case 'apply_condition': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor && !actor.conditions.some((c) => c.key === act.key)) {
          const dur = act.durationExpr ? Number(evalExpr(act.durationExpr, ctx, { rng }).value ?? 1) : undefined;
          actor.conditions.push({ key: act.key, remaining: dur, unit: act.unit || 'turns', data: act.data });
          store.stateRev++;
        }
        break;
      }
      case 'remove_condition': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        if (actor) {
          actor.conditions = actor.conditions.filter((c) => c.key !== act.key);
          store.stateRev++;
        }
        break;
      }
      case 'apply_restraint': {
        const targetId = resolveTargetActorId(store, act.target, ctx);
        const actor = store.actors[targetId];
        const rDef = compiled.manifest.restraints?.restraints?.[act.restraintKey];
        if (actor && rDef) {
          const maxWear = typeof rDef.wear === 'number' ? rDef.wear : rDef.wear.max ?? 100;
          actor.activeRestraints.push({ key: act.restraintKey, durability: maxWear, tightness: rDef.tightness });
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
              : actor.activeRestraints.filter((r) => r.key !== act.zoneOrKey);
          store.stateRev++;
        }
        break;
      }
      case 'delta_edge': {
        const fromId = resolveTargetActorId(store, act.from, ctx);
        const toId = resolveTargetActorId(store, act.to, ctx);
        const delta = Number(evalExpr(act.expr, ctx, { rng }).value ?? 0);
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
        const delta = Number(evalExpr(act.expr, ctx, { rng }).value ?? 0);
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
        store.world.vars[act.key] = evalExpr(act.expr, ctx, { rng }).value;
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
        const amt = Number(evalExpr(act.expr, ctx, { rng }).value ?? 0);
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
        if (actor && act.attr) {
          const cur = actor.attr[act.attr] ?? 0;
          const v = Number(evalExpr(act.expr, { ...ctx, val: cur }, { rng }).value ?? cur);
          if (act.mode === 'add') actor.attr[act.attr] = cur + v;
          else if (act.mode === 'mult') actor.attr[act.attr] = cur * v;
          else if (act.mode === 'shift_toward') {
            const tgt = Number(evalExpr(act.targetExpr || '0', ctx, { rng }).value ?? 0);
            actor.attr[act.attr] = cur < tgt ? Math.min(tgt, cur + Math.abs(v)) : Math.max(tgt, cur - Math.abs(v));
          } else {
            actor.attr[act.attr] = v;
          }
          store.stateRev++;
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
  const depth = deps.depth ?? 0;
  const maxDepth = compiled.manifest.hookGuardrails?.maxDepth ?? LIMITS.maxHookDepth;
  const seen = deps.seenHookIds ?? new Set<string>();
  const agg: HookDispatchResult = { cancelledPartnerHooks: false, cues: [], txDelta: null, interrupted: false, log: [] };
  if (depth >= maxDepth) return agg;

  const hooks = (compiled.manifest.hooks || [])
    .filter((h) => h.trigger === trigger)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

  for (const h of hooks) {
    const once = h.oncePerTx ?? compiled.manifest.hookGuardrails?.defaultOncePerTx ?? false;
    if (once && seen.has(h.id)) continue;
    if (h.when) {
      const ok = Boolean(evalExpr(compiled.astCache.get(h.when) ?? h.when, ctx, { rng }).value);
      if (!ok) continue;
    }
    if (once) seen.add(h.id);
    const res = executeHookActions(compiled, store, h.actions, ctx, {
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
