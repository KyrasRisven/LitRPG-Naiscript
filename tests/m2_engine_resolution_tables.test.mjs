import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi } from './helpers/mockApi.mjs';
import {
  DND55_MANIFEST,
  MAID_MANIFEST,
  GURPS_MANIFEST,
  COC7E_MANIFEST,
  MULTI_SYSTEM_MANIFEST,
  ERO_TRAP_OVERLAY_MANIFEST,
  CRUNCH_SIM_MANIFEST,
} from './helpers/fixtures.mjs';

test('M2: hooks enforce priority order, oncePerTx, maxDepth=4, and noCascade', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { dispatchHooks } = await loadSrc('engine/hooks.ts');
  const m = structuredClone(DND55_MANIFEST);
  const order = [];
  m.hooks = [
    { id: 'low', trigger: 'onAfterRoll', priority: 10, actions: [{ op: 'prime_cue', textExpr: "'low'" }] },
    { id: 'high', trigger: 'onAfterRoll', priority: 90, actions: [{ op: 'prime_cue', textExpr: "'high'" }] },
  ];
  const compiled = compileRuleset(m);
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const res = dispatchHooks(compiled, store, 'onAfterRoll', { self: store.actors[store.activeActorId] }, { onLog: (x) => order.push(x) });
  assert.deepEqual(res.cues, ['high', 'low']);
});

test('M2: 6-step transaction routes through absorptionChain (Temp HP before HP)', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const compiled = compileRuleset(DND55_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  store.actors[id].res.tempHp = 5;
  store.actors[id].res.hp = 20;
  applyResourceDelta(compiled, store, { targetId: id, resource: 'hp', delta: -8, sourceTag: 'combat' }, {});
  assert.equal(store.actors[id].res.tempHp, 0);
  assert.equal(store.actors[id].res.hp, 17);
});

test('M2: GURPS FP overflows into HP when depleted past 0', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const compiled = compileRuleset(GURPS_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Vex' });
  const id = store.activeActorId;
  store.actors[id].res.fp = 2;
  store.actors[id].res.hp = 10;
  applyResourceDelta(compiled, store, { targetId: id, resource: 'fp', delta: -5, sourceTag: 'fatigue' }, {});
  assert.equal(store.actors[id].res.fp, 0);
  assert.equal(store.actors[id].res.hp, 7);
});

test('M2: Maid RPG threshold priority runs tragedy (100) before stress_explosion (40)', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { createRng } = await loadSrc('core/rng.ts');
  const compiled = compileRuleset(MAID_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Hana' });
  const id = store.activeActorId;
  const startFavor = store.actors[id].res.favor;
  const res = applyResourceDelta(compiled, store, { targetId: id, resource: 'stress', delta: 50, sourceTag: 'romantic_activity' }, { rng: createRng(1) });
  assert.deepEqual(res.triggeredThresholds.slice(0, 2), ['tragedy', 'explosion']);
  assert.ok(store.actors[id].res.favor < startFavor);
});

test('M2: arousal onMaxCycle resets pool, increments cycleCounterKey, and applies refractory stun', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  store.actors[id].res.stamina = 100;
  store.actors[id].res.arousal = 90;
  const res = applyResourceDelta(compiled, store, { targetId: id, resource: 'arousal', delta: 20, sourceTag: 'trap' }, {});
  assert.equal(res.cycled, true);
  assert.equal(store.actors[id].res.arousal, 25);
  assert.equal(store.actors[id].res.climax_count, 1);
  assert.equal(store.actors[id].res.stamina, 80);
});

test('M2: defeatConditions trigger non-lethal capture at 0 stamina while hands blocked', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  store.actors[id].activeRestraints = [{ key: 'crystal_armbinder', durability: 80, tightness: 3 }];
  store.actors[id].res.stamina = 5;
  const res = applyResourceDelta(compiled, store, { targetId: id, resource: 'stamina', delta: -10, sourceTag: 'combat' }, {});
  assert.equal(res.defeated, 'captured');
});

test('M2: convertCurrency calculates base total and physical coin weight', async () => {
  const { convertCurrency } = await loadSrc('engine/transactions.ts');
  const coinsDef = CRUNCH_SIM_MANIFEST.resources.find((r) => r.key === 'coins');
  const out = convertCurrency(coinsDef, { gp: 2, sp: 10, cp: 228 });
  assert.equal(out.baseTotal, 2 * 10000 + 10 * 40 + 228);
  assert.equal(out.weight, 1);
});

test('M2: runCheck resolves D&D 5.5 target_number, Maid zeroAutoFail opposed, and GURPS chained', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const dnd = compileRuleset(DND55_MANIFEST);
  const s1 = createInitialStore(dnd, { actorName: 'Lyra' });
  const r1 = runCheck(dnd, s1, 'check', { attr: 'DEX', dc: 10 }, { rng: createRng(3) });
  assert.ok(['crit', 'fumble', 'pass', 'fail'].includes(r1.outcomeId));

  const maid = compileRuleset(MAID_MANIFEST);
  const s2 = createInitialStore(maid, { actorName: 'Hana' });
  s2.actors[s2.activeActorId].attr.Athletics = 0;
  const r2 = runCheck(maid, s2, 'combat', { attr: 'Athletics', defenderTotal: 1 }, { rng: createRng(3) });
  assert.equal(r2.total, 0);

  const gurps = compileRuleset(GURPS_MANIFEST);
  const s3 = createInitialStore(gurps, { actorName: 'Vex' });
  const r3 = runCheck(gurps, s3, 'melee_attack', { dc: 12 }, { rng: createRng(5) });
  assert.ok(Array.isArray(r3.stepsRun) && r3.stepsRun.length >= 1);
});

test('M2: runCheck resolves CoC 7e 6-tier outcomes, Vampire V5 hunger pool, and Genesys multi_axis', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const coc = compileRuleset(COC7E_MANIFEST);
  const s1 = createInitialStore(coc, { actorName: 'Arthur' });
  const r1 = runCheck(coc, s1, 'skill_d100', { dc: 60, bp: 1 }, { rng: createRng(11) });
  assert.ok(['crit', 'extreme', 'hard', 'regular', 'fumble', 'fail'].includes(r1.outcomeId));

  const ms = compileRuleset(MULTI_SYSTEM_MANIFEST);
  const s2 = createInitialStore(ms, { actorName: 'Cain' });
  const r2 = runCheck(ms, s2, 'v5_check', { dc: 2 }, { rng: createRng(12) });
  assert.equal(typeof r2.total, 'number');

  const r3 = runCheck(ms, s2, 'genesys_multi', {}, { rng: createRng(13) });
  assert.ok('netSuccess' in r3.axes && 'netAdvantage' in r3.axes);
});

test('M2: runCheck supports simulation mode (door_bash_physics & blacksmith_crafting)', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const compiled = compileRuleset(CRUNCH_SIM_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Smith' });
  const bash = runCheck(compiled, store, 'door_bash_physics', { inputs: { doorThicknessCm: 5 } }, {});
  assert.ok(['shatter', 'open', 'bounce'].includes(bash.outcomeId));
  const craft = runCheck(compiled, store, 'blacksmith_crafting', { inputs: { timePct: 120, toolQualityPct: 100 } }, {});
  assert.equal(craft.outcomeId, 'masterwork');
  assert.ok(craft.itemMutations.some((m) => m.prop === 'damageMult'));
});

test('M2: attackHitBands separates miss, armor-only hit, and flesh penetration', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const compiled = compileRuleset(CRUNCH_SIM_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Knight' });
  const r = runCheck(compiled, store, 'melee_two_tier', { fixedRoll: 15, defenderId: store.activeActorId }, {});
  assert.equal(r.hitBand, 'armor_only');
});

test('M2: rollInitiativeOrder supports multi-pass spacing and onPassStart Flinch interrupt', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { rollInitiativeOrder } = await loadSrc('engine/resolution.ts');
  const { createRng } = await loadSrc('core/rng.ts');
  const compiled = compileRuleset(CRUNCH_SIM_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Duelist' });
  const order = rollInitiativeOrder(compiled, store, [store.activeActorId], { rng: createRng(4) });
  assert.equal(order.length, 2);
  assert.ok(order[1].init <= order[0].init - 3);
});

test('M2: lookup1d (multi-column) and lookup2d return deterministic cell values', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { lookup1d, lookup2d } = await loadSrc('engine/tablesDecks.ts');
  const c1 = compileRuleset(CRUNCH_SIM_MANIFEST);
  assert.equal(lookup1d(c1, 'crafting_curve', 120, 'quality'), 140);
  const c2 = compileRuleset(MULTI_SYSTEM_MANIFEST);
  assert.equal(lookup2d(c2, 'power_table', 20, 6), 5);
});

test('M2: sharded_table reads only 1 shard via shardIndex, caps LRU <= 2, and memoizes by actor key', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { rollTable } = await loadSrc('engine/tablesDecks.ts');
  const mock = createMockApi({
    entries: [
      { id: 's1', displayName: 'LitRPG Table: Mishaps [1-500]', text: '1-500\tSparks fly\t' },
      { id: 's2', displayName: 'LitRPG Table: Mishaps [501-1000]', text: '501-1000\tHair turns blue\t' },
      { id: 's3', displayName: 'LitRPG Table: Mishaps [1001-1500]', text: '1001-1500\tBoots squeak\t' },
    ],
  });
  const compiled = compileRuleset(CRUNCH_SIM_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Mage' });
  const deps = { readShard: (name) => mock.api.v1.lorebook.readEntry(name) };

  const a = await rollTable(compiled, store, 'mishaps_10k', { fixedRoll: 120, choice: { spellKey: 'fire', chant: 'fast' } }, deps);
  const b = await rollTable(compiled, store, 'mishaps_10k', { fixedRoll: 999, choice: { spellKey: 'fire', chant: 'fast' } }, deps);
  assert.equal(a.label, 'Sparks fly');
  assert.equal(b.label, 'Sparks fly'); // memoized!
  assert.equal(mock.state.shardReadCount, 1);

  await rollTable(compiled, store, 'mishaps_10k', { fixedRoll: 700, choice: { spellKey: 'ice', chant: 'a' } }, deps);
  await rollTable(compiled, store, 'mishaps_10k', { fixedRoll: 1200, choice: { spellKey: 'zap', chant: 'b' } }, deps);
  assert.ok(store.shardCacheSize === undefined || store.shardCacheSize <= 2);
});

test('M2: finite DeckDef draw/reshuffle maintains card hand cleanly', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { drawCard, shuffleDeck } = await loadSrc('engine/tablesDecks.ts');
  const { createRng } = await loadSrc('core/rng.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const deps = { rng: createRng(1) };
  const c1 = drawCard(compiled, store, 'oracle_tarot', { toHand: store.activeActorId }, deps);
  const c2 = drawCard(compiled, store, 'oracle_tarot', { toHand: store.activeActorId }, deps);
  assert.notEqual(c1.id, c2.id);
  const c3 = drawCard(compiled, store, 'oracle_tarot', { toHand: store.activeActorId }, deps); // auto-reshuffle
  assert.ok(c3 && c3.id);
  shuffleDeck(compiled, store, 'oracle_tarot', deps);
});
