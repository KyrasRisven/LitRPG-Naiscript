import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VELVET_LB_PATH = path.join(ROOT, 'lorebooks', 'velvet_labyrinth.lorebook');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');
const DND_LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');

async function loadVelvet() {
  const lb = JSON.parse(fs.readFileSync(VELVET_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook, createLorebookShardReader } = await loadSrc('host/lorebook.ts');
  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.errors.length, 0);
  assert.equal(loaded.compiled.id, 'velvet_labyrinth');
  return { lb, mock, loaded, readShard: createLorebookShardReader(mock.api, loaded.activeCategoryId) };
}

test('Velvet Labyrinth lorebook is isolated, disabled, and discovers cleanly alongside D&D 5.5 and Maid RPG', async () => {
  assert.ok(fs.existsSync(VELVET_LB_PATH), 'lorebooks/velvet_labyrinth.lorebook should exist');
  const velvet = JSON.parse(fs.readFileSync(VELVET_LB_PATH, 'utf8'));
  const maid = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const dnd = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));

  assert.equal(velvet.lorebookVersion, 5);
  assert.equal(velvet.categories.length, 1);
  assert.equal(velvet.categories[0].id, 'cat-velvet-labyrinth-database');
  assert.equal(velvet.entries.length, 3);
  for (const e of velvet.entries) {
    assert.equal(e.category, 'cat-velvet-labyrinth-database');
    assert.equal(e.enabled, false, `Entry ${e.displayName} must remain disabled`);
  }

  const otherCats = new Set([...dnd.categories, ...maid.categories].map((c) => c.id));
  const otherEntries = new Set([...dnd.entries, ...maid.entries].map((e) => e.id));
  for (const c of velvet.categories) assert.ok(!otherCats.has(c.id), `Duplicate category: ${c.id}`);
  for (const e of velvet.entries) assert.ok(!otherEntries.has(e.id), `Duplicate entry: ${e.id}`);

  const combined = createMockApi({
    categories: [...dnd.categories, ...maid.categories, ...velvet.categories],
    entries: [...dnd.entries, ...maid.entries, ...velvet.entries],
  });
  const { discoverLorebookManifests } = await loadSrc('host/lorebook.ts');
  const disc = await discoverLorebookManifests(combined.api);
  assert.equal(disc.errors.length, 0);
  assert.deepEqual(
    disc.manifests.map((m) => m.id).sort(),
    ['dnd55_srd', 'maid_rpg', 'velvet_labyrinth']
  );
});

test('Escalating status ladders promote at 30/60/90, cocoon at 90+, and demote on purge', async () => {
  const { loaded } = await loadVelvet();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Lyra' });
  const actor = store.actors[store.activeActorId];
  actor.role = 'delver';
  const rng = createRng(1);

  // Aphrodisiac ladder
  applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'aphrodisiac', delta: 35 }, { rng });
  assert.ok(actor.conditions.some((c) => c.key === 'flushed_1'));
  applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'aphrodisiac', delta: 30 }, { rng });
  assert.ok(actor.conditions.some((c) => c.key === 'heat_haze_2'));
  assert.ok(!actor.conditions.some((c) => c.key === 'flushed_1'));
  applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'aphrodisiac', delta: 30 }, { rng });
  assert.ok(actor.conditions.some((c) => c.key === 'overwhelming_heat_3'));
  assert.ok(!actor.conditions.some((c) => c.key === 'heat_haze_2'));

  // Demotion via purge_aphrodisiac
  const pAphro = runCheck(loaded.compiled, store, 'purge_aphrodisiac', { attr: 'CON', dc: 10, fixedRoll: 20 }, { rng });
  assert.equal(pAphro.outcomeId, 'pass');
  assert.equal(actor.res.aphrodisiac, 65);
  assert.ok(actor.conditions.some((c) => c.key === 'heat_haze_2'));
  assert.ok(!actor.conditions.some((c) => c.key === 'overwhelming_heat_3'));

  // Trance ladder
  applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'trance', delta: 92 }, { rng });
  assert.ok(actor.conditions.some((c) => c.key === 'enthralled_3'));
  const pTrance = runCheck(loaded.compiled, store, 'purge_trance', { attr: 'WIL', dc: 10, fixedRoll: 20 }, { rng });
  assert.equal(pTrance.outcomeId, 'pass');
  assert.ok(actor.conditions.some((c) => c.key === 'entranced_2'));
  assert.ok(!actor.conditions.some((c) => c.key === 'enthralled_3'));

  // Coating ladder auto-applies slime_cocoon at 90+ and clears it on purge below 90
  applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'coating', delta: 90 }, { rng });
  assert.ok(actor.conditions.some((c) => c.key === 'encased_3'));
  assert.ok(actor.activeRestraints.some((r) => r.key === 'slime_cocoon'));
  const pCoat = runCheck(loaded.compiled, store, 'purge_coating', { attr: 'STR', dc: 10, fixedRoll: 20 }, { rng });
  assert.equal(pCoat.outcomeId, 'pass');
  assert.equal(actor.res.coating, 55);
  assert.ok(actor.conditions.some((c) => c.key === 'slick_1'));
  assert.ok(!actor.activeRestraints.some((r) => r.key === 'slime_cocoon'));
});

test('Climax onMaxCycle increments climax_count and scales sensitivity; edging_lock caps arousal at 95', async () => {
  const { loaded } = await loadVelvet();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Sera' });
  const actor = store.actors[store.activeActorId];
  actor.res.stamina = 100;
  actor.res.willpower = 100;
  actor.res.arousal = 0;
  actor.res.climax_count = 0;
  store.stateRev++;
  const rng = createRng(2);

  // Trigger climax cycle
  const tx1 = applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'arousal', delta: 100 }, { rng });
  assert.equal(tx1.cycled, true);
  assert.equal(actor.res.climax_count, 1);
  assert.equal(actor.res.arousal, 25);
  assert.equal(actor.res.stamina, 80);
  assert.equal(actor.res.willpower, 85);
  assert.ok(actor.conditions.some((c) => c.key === 'refractory_stun'));

  // Subsequent arousal gain scales by +15% (20 -> 23)
  const tx2 = applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'arousal', delta: 20 }, { rng });
  assert.equal(tx2.appliedDelta, 23);
  assert.equal(actor.res.arousal, 48);

  // Edging lock pins arousal strictly at 95, drains willpower, raises trance, and blocks climax
  actor.conditions.push({ key: 'edging_lock', unit: 'permanent' });
  const wpBefore = actor.res.willpower;
  const trBefore = actor.res.trance;
  store.stateRev++;
  const txEdge = applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'arousal', delta: 60 }, { rng });
  assert.equal(txEdge.cycled, false);
  assert.equal(actor.res.arousal, 95);
  assert.equal(actor.res.climax_count, 1);
  assert.ok(actor.res.willpower < wpBefore);
  assert.ok(actor.res.trance > trBefore);
});

test('Hook apply_restraint initializes lockState, tightens instead of duplicating, and enforces crystal lock arousal gate', async () => {
  const { loaded } = await loadVelvet();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { executeHookActions } = await loadSrc('engine/hooks.ts');
  const { unlockItem } = await loadSrc('engine/bodyGear.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Mira' });
  const actor = store.actors[store.activeActorId];

  executeHookActions(loaded.compiled, store, [{ op: 'apply_restraint', target: 'self', restraintKey: 'crystal_armbinder' }], { self: actor, actor });
  assert.equal(actor.activeRestraints.length, 1);
  assert.equal(actor.activeRestraints[0].lockState?.locked, true);
  assert.equal(actor.activeRestraints[0].lockState?.lockType, 'crystal');
  const initialTightness = actor.activeRestraints[0].tightness;

  // Reapplying tightens instead of duplicating
  executeHookActions(loaded.compiled, store, [{ op: 'apply_restraint', target: 'self', restraintKey: 'crystal_armbinder' }], { self: actor, actor });
  assert.equal(actor.activeRestraints.length, 1);
  assert.equal(actor.activeRestraints[0].tightness, initialTightness + 1);

  // Crystal lock cannot be picked while arousal >= 25
  actor.res.arousal = 40;
  store.stateRev++;
  const failPick = unlockItem(loaded.compiled, store, actor.id, 'crystal_armbinder', { method: 'pick' });
  assert.equal(failPick.ok, false);
  assert.equal(failPick.reason, 'requirements_not_met');

  // Succeeds once arousal < 25
  actor.res.arousal = 10;
  store.stateRev++;
  const okPick = unlockItem(loaded.compiled, store, actor.id, 'crystal_armbinder', { method: 'pick' });
  assert.equal(okPick.ok, true);
  assert.equal(actor.activeRestraints[0].lockState?.locked, false);
});

test('Cursed costumes replace outfit prose/V5 tags and purifying_talisman cleanses them', async () => {
  const { loaded } = await loadVelvet();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { executeHookActions } = await loadSrc('engine/hooks.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { useItemAction } = await loadSrc('engine/itemsFacilities.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Nadia' });
  const actor = store.actors[store.activeActorId];
  actor.inventory.push(
    { key: 'outfit_bodice', name: 'Delver Bodice', slot: 'bodice', equipped: true, wear: 100, maxWear: 100 },
    { key: 'purifying_talisman', name: 'Purifying Talisman', equipped: false }
  );
  store.stateRev++;

  const baseApp = buildCharacterAppearance(loaded.compiled, store);
  assert.match(baseApp.imageTags, /corset/i);

  executeHookActions(loaded.compiled, store, [{ op: 'grant_item', target: 'self', itemKey: 'cursed_dancer_silks' }], { self: actor, actor });
  const cursedApp = buildCharacterAppearance(loaded.compiled, store);
  assert.match(cursedApp.prose, /dancer silks/i);
  assert.match(cursedApp.imageTags, /dancer outfit/i);
  assert.doesNotMatch(cursedApp.imageTags, /adventurer outfit/i);

  const cleansed = useItemAction(loaded.compiled, store, actor.id, 'purifying_talisman', 'cleanse');
  assert.equal(cleansed.ok, true);
  assert.ok(!actor.inventory.some((i) => i.key === 'cursed_dancer_silks'));
});

test('Paralysis auto-fails trap_evade and jelly_legs timed effect lowers STR and DEX by 3', async () => {
  const { loaded } = await loadVelvet();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { dispatchHooks } = await loadSrc('engine/hooks.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Elen' });
  const actor = store.actors[store.activeActorId];
  actor.attr.STR = 12;
  actor.attr.DEX = 14;
  actor.conditions.push({ key: 'paralyzed', remaining: 2, unit: 'turns' });
  store.stateRev++;

  const evade = runCheck(loaded.compiled, store, 'trap_evade', { attr: 'DEX', dc: 5, fixedRoll: 20 }, { rng: createRng(3) });
  assert.equal(evade.outcomeId, 'fail');
  assert.match(evade.outcomeLabel, /Paralyzed/i);

  // Trigger post_climax_jelly_legs hook
  actor.conditions.push({ key: 'refractory_stun', remaining: 1, unit: 'turns' });
  actor.res.climax_count = 2;
  store.stateRev++;
  const pre = getActorComputed(loaded.compiled, store, actor.id);
  dispatchHooks(loaded.compiled, store, 'onTurnStart', {
    self: actor,
    actor,
    res: actor.res,
    attr: pre.attr,
    mod: pre.mod,
    derived: pre.derived,
  });
  const post = getActorComputed(loaded.compiled, store, actor.id);
  assert.equal(post.attr.STR, 9);
  assert.equal(post.attr.DEX, 11);
});

test('Lewd Crest (Inmon) scales arousal gain and emits arousal-reactive appearance tags', async () => {
  const { loaded } = await loadVelvet();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { executeHookActions } = await loadSrc('engine/hooks.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Vera' });
  const actor = store.actors[store.activeActorId];
  actor.res.arousal = 0;

  // inmon_1 hidden until arousal >= 50
  executeHookActions(loaded.compiled, store, [{ op: 'grant_item', target: 'self', itemKey: 'inmon_1' }], { self: actor, actor });
  assert.doesNotMatch(buildCharacterAppearance(loaded.compiled, store).imageTags, /womb tattoo/i);

  applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'arousal', delta: 50 }, { rng: createRng(4) });
  // +15% from inmon_1 => 57 (or 58 rounded)
  assert.ok(actor.res.arousal >= 57);
  assert.match(buildCharacterAppearance(loaded.compiled, store).imageTags, /womb tattoo/i);
});

test('Gag + Blindfold sensory deprivation blocks steady_breath, amplifies arousal +15%, and ticks trance/willpower', async () => {
  const { loaded } = await loadVelvet();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { executeHookActions, dispatchHooks } = await loadSrc('engine/hooks.ts');
  const { applyResourceDelta, executeSpendAction } = await loadSrc('engine/transactions.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Iris' });
  const actor = store.actors[store.activeActorId];
  actor.res.stamina = 80;
  actor.res.willpower = 80;
  actor.res.arousal = 0;
  actor.res.trance = 0;
  store.stateRev++;

  executeHookActions(
    loaded.compiled,
    store,
    [
      { op: 'apply_restraint', target: 'self', restraintKey: 'velvet_gag' },
      { op: 'apply_restraint', target: 'self', restraintKey: 'silk_blindfold' },
    ],
    { self: actor, actor }
  );

  // steady_breath blocked by gag
  const sp = await executeSpendAction(loaded.compiled, store, 'steady_breath', { actorId: actor.id });
  assert.equal(sp.ok, false);

  // Blindfold adds +15% arousal (20 -> 23)
  const tx = applyResourceDelta(loaded.compiled, store, { targetId: actor.id, resource: 'arousal', delta: 20 }, { rng: createRng(5) });
  assert.equal(tx.appliedDelta, 23);

  // Total sensory deprivation hook onTurnEnd adds +6 trance and -4 willpower
  const comp = getActorComputed(loaded.compiled, store, actor.id);
  dispatchHooks(
    loaded.compiled,
    store,
    'onTurnEnd',
    { self: actor, actor, res: actor.res, attr: comp.attr, mod: comp.mod, derived: comp.derived, capabilities: comp.capabilities },
    { applyResourceDelta, rng: createRng(6) }
  );
  assert.equal(actor.res.trance, 6);
  assert.equal(actor.res.willpower, 76);
});

test('Warden attackHitBands shreds garment wear, succumb triggers defeat, /safeword clears state, Observer/sharded table/UI work', async () => {
  const { loaded, readShard } = await loadVelvet();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { invokeSafetyOverride } = await loadSrc('engine/timeAndSafety.ts');
  const { parseAndClampObserverJson, applyObserverResult } = await loadSrc('narrative/observer.ts');
  const { rollTable } = await loadSrc('engine/tablesDecks.ts');
  const { renderSidebarPanel, renderBottomBar } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Kira' });
  const delver = store.actors[store.activeActorId];
  delver.role = 'delver';
  delver.inventory.push({ key: 'outfit_bodice', name: 'Delver Bodice', slot: 'bodice', equipped: true, wear: 100, maxWear: 100 });
  store.actors.warden_1 = {
    ...JSON.parse(JSON.stringify(delver)),
    id: 'warden_1',
    name: 'Silk Weaver',
    role: 'warden',
    inventory: [],
    activeRestraints: [],
    conditions: [],
  };
  store.stateRev++;

  // Grazing hit between evasion (10) and wardAc (14) shreds bodice wear by 35
  const graze = runCheck(
    loaded.compiled,
    store,
    'warden_attack',
    { actorId: 'warden_1', defenderId: delver.id, attr: 'DEX', fixedRoll: 12 },
    { rng: createRng(7) }
  );
  assert.equal(graze.hitBand, 'armor_only');
  assert.equal(delver.inventory.find((i) => i.slot === 'bodice')?.wear, 65);

  // Observer applies resource delta + condition + slot damage
  const parsedObs = parseAndClampObserverJson(
    loaded.compiled,
    store,
    JSON.stringify({
      actorDeltas: {
        Kira: { arousal: 15, addConditions: ['exposed'], damageSlots: ['cloak'] },
      },
      intent: 'evade_trap',
    })
  );
  assert.equal(parsedObs.intentCheckId, 'trap_evade');
  const obsRes = applyObserverResult(loaded.compiled, store, parsedObs, { rng: createRng(8) });
  assert.ok(obsRes.changes.length >= 2);
  assert.ok(delver.conditions.some((c) => c.key === 'exposed'));

  // Succumb defeatCondition (cocoon)
  applyResourceDelta(loaded.compiled, store, { targetId: delver.id, resource: 'coating', delta: 100 }, { rng: createRng(9) });
  assert.ok(delver.conditions.some((c) => c.key === 'captive'));
  assert.equal(store.stage.fields.room_state, 'Encased Alcove');

  // Safeword clears acute state
  const safeRes = invokeSafetyOverride(loaded.compiled, store, delver.id);
  assert.equal(safeRes.ok, true);
  assert.equal(delver.activeRestraints.length, 0);
  assert.equal(delver.res.arousal, 0);
  assert.ok(!delver.conditions.some((c) => c.key === 'captive'));

  // Sharded d66 table
  const mishap = await rollTable(loaded.compiled, store, 'trap_mishaps_d66', { fixedRoll: 45 }, { readShard, rng: createRng(10) });
  assert.match(mishap.label, /crystal/i);

  // UI budget & valid widgets
  const sidebar = renderSidebarPanel(loaded.compiled, store, {});
  const bar = renderBottomBar(loaded.compiled, store, {});
  const nodes = [...collectUiNodes(sidebar), ...collectUiNodes(bar)];
  assert.ok(collectUiNodes(sidebar).length <= 120);
  for (const n of nodes) {
    assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }
});
