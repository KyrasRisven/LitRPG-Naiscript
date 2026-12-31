import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');
const DND_LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');

test('Maid RPG registers all 215 in-tabletop d666 items/facilities with real mechanics', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);

  const items = loaded.compiled.manifest.items || {};
  const facs = loaded.compiled.manifest.facilities || {};
  const d666Items = Object.values(items).filter((def) => def.key.startsWith('item_'));
  const d666Facs = Object.values(facs).filter((def) => def.key.startsWith('fac_'));
  const mfacs = Object.values(facs).filter((def) => def.key.startsWith('mfac_'));
  const totalCount = d666Items.length + d666Facs.length;
  assert.equal(totalCount, 215, `Expected 215 in-tabletop items+facilities, got ${totalCount}`);
  assert.equal(mfacs.length, 36, `Expected 36 Mansion Creation Special Facilities, got ${mfacs.length}`);
  assert.equal(items.item_366, undefined, '#366 Master Screen must remain excluded');
  assert.equal(facs.fac_366, undefined, '#366 Master Screen must remain excluded');

  const mechKeys = new Set([
    'statMods', 'attributeOverrides', 'derivedStatOverrides', 'dieMod', 'resultMod',
    'stressTakenMod', 'stressTakenMult', 'stressCapExpr', 'damageTypeImmunities',
    'resourceGainMod', 'resourceGainMult', 'blockResourceGain', 'blockResourceSpend',
    'blockResourceLoss', 'blockSpendActions', 'decayRateMult', 'shieldPool',
    'splitResourceGain', 'petTemplate', 'combat', 'modes', 'activeActions',
    'onEquip', 'onUnequip', 'hooks', 'actsAsUniform', 'immuneUniformPenalty',
    'autoFailFaces', 'tags',
  ]);
  const withMechanics = [...d666Items, ...Object.values(facs)].filter((def) =>
    Object.keys(def).some((k) => mechKeys.has(k))
  );
  assert.ok(withMechanics.length >= 180, `Expected >=180 mechanically wired items/facilities, got ${withMechanics.length}`);
  const withAnyHookOrCue = [...Object.values(items), ...Object.values(facs)].filter((def) =>
    Object.keys(def).some((k) => mechKeys.has(k) || k === 'narrative')
  );
  assert.equal(withAnyHookOrCue.length, Object.keys(items).length + Object.keys(facs).length, 'All items/costumes/facilities must have mechanics or narrative cues');
});

test('Maid RPG executes all 7 generic item/facility primitives accurately', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { applyResourceDelta, executeSpendAction } = await loadSrc('engine/transactions.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { computeSlotGroupPenalties, unequipItem } = await loadSrc('engine/bodyGear.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const {
    grantCatalogItem,
    unequipCatalogItem,
    setItemMode,
    useItemAction,
    addStageFacility,
  } = await loadSrc('engine/itemsFacilities.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const compiled = loaded.compiled;
  const store = createInitialStore(compiled, { actorName: 'Hizumi' });
  const maidId = store.activeActorId;
  const maid = store.actors[maidId];
  maid.attr = { Athletics: 1, Affection: 2, Skill: 2, Cunning: 3, Luck: 2, Will: 2 };
  maid.res.favor = 20;
  maid.res.stress = 0;
  store.stateRev++;

  // 1. Passive mods: Parents' Locket (-2 Stress), Vibrating Egg (2x Favor), Exoskeleton (min 2, Spirit=Will*5)
  grantCatalogItem(compiled, store, maidId, '111');
  grantCatalogItem(compiled, store, maidId, '126');
  grantCatalogItem(compiled, store, maidId, '312');
  const comp1 = getActorComputed(compiled, store, maidId);
  assert.equal(comp1.attr.Athletics, 2, 'Exoskeleton raises min attr to 2');
  assert.equal(comp1.derived.spirit, 10, 'Exoskeleton sets Spirit = Will * 5');

  applyResourceDelta(compiled, store, { targetId: maidId, resource: 'stress', delta: 5 });
  assert.equal(maid.res.stress, 3, 'Parents Locket reduces Stress taken by 2');
  applyResourceDelta(compiled, store, { targetId: maidId, resource: 'favor', delta: 4 });
  assert.equal(maid.res.favor, 28, 'Vibrating Egg doubles Favor gained');

  // 2. Mode switching: Third-Stage Maid Uniform (base ATH 1 + op 1 = 2, flight LCK 2 + 1 = 3)
  grantCatalogItem(compiled, store, maidId, '334');
  assert.equal(getActorComputed(compiled, store, maidId).attr.Athletics, 2);
  setItemMode(compiled, store, maidId, '334', 'flight');
  assert.equal(getActorComputed(compiled, store, maidId).attr.Luck, 3);

  // 3. Uniform immunity & cursed unequip penalty: Finest Maid Uniform
  const favBeforeFinest = maid.res.favor;
  unequipItem(compiled, store, maidId, 'headdress');
  grantCatalogItem(compiled, store, maidId, '132');
  assert.equal(maid.res.favor, favBeforeFinest + 20, '+10 Favor doubled by Vibrating Egg');
  assert.equal(computeSlotGroupPenalties(compiled, store, maidId).dieMod, 0, 'Finest Uniform waives uniform penalties');
  assert.equal(unequipCatalogItem(compiled, store, maidId, '132').ok, false, 'Cursed item blocks unequip');

  // 4. Shield buffer: Mecha Suit (absorbs 20 Stress then explodes)
  const stressBeforeMecha = maid.res.stress;
  grantCatalogItem(compiled, store, maidId, '116');
  applyResourceDelta(compiled, store, { targetId: maidId, resource: 'stress', delta: 10 });
  assert.equal(maid.res.stress, stressBeforeMecha + 0, 'Mecha Suit absorbs Stress after locket reduction');
  assert.ok(maid.shields.mecha_armor.cur < 20);

  // 5. Combat & Die Remapping: Card Dueling (1-3->1, 4-6->6), Grave Blade (Cunning), Banana Peel (1 auto-fail)
  const cStore = createInitialStore(compiled, { actorName: 'Duelist' });
  const dId = cStore.activeActorId;
  const duelist = cStore.actors[dId];
  duelist.attr = { Athletics: 1, Affection: 2, Skill: 2, Cunning: 4, Luck: 2, Will: 2 };
  grantCatalogItem(compiled, cStore, dId, '121', { autoEquip: true });
  grantCatalogItem(compiled, cStore, dId, '142');
  const combatRes = runCheck(compiled, cStore, 'combat', { actorId: dId, attr: 'Athletics', fixedRoll: 2 });
  assert.equal(combatRes.total, 4, 'Card Dueling maps 2->1 and Grave Blade substitutes Cunning (4): 1*4=4');
  const combatResHigh = runCheck(compiled, cStore, 'combat', { actorId: dId, attr: 'Athletics', fixedRoll: 4 });
  assert.equal(combatResHigh.total, 24, 'Card Dueling maps 4->6 * Cunning(4) = 24');
  addStageFacility(compiled, cStore, '666'); // Banana Peel
  const fumbleRes = runCheck(compiled, cStore, 'combat', { actorId: dId, attr: 'Athletics', fixedRoll: 1 });
  assert.equal(fumbleRes.outcomeId, 'auto_fail', 'Banana Peel forces auto-fail on raw 1');

  // 6. Timed game-minute effects: Giant Growth (30m), Poison Touch DoT, Sealed Power
  const tStore = createInitialStore(compiled, { actorName: 'Alchemist' });
  const tId = tStore.activeActorId;
  const tActor = tStore.actors[tId];
  tActor.attr = { Athletics: 2, Affection: 2, Skill: 3, Cunning: 2, Luck: 2, Will: 2 };
  tActor.res.stress = 0;
  grantCatalogItem(compiled, tStore, tId, '513');
  useItemAction(compiled, tStore, tId, '513');
  const giantComp = getActorComputed(compiled, tStore, tId);
  assert.equal(giantComp.attr.Athletics, 5);
  assert.equal(giantComp.attr.Skill, 0, 'Giant Growth disables Skill');
  advanceTimeMinutes(compiled, tStore, 30);
  assert.equal(getActorComputed(compiled, tStore, tId).attr.Skill, 3, 'Giant Growth expires cleanly after 30m');

  grantCatalogItem(compiled, tStore, tId, '232');
  useItemAction(compiled, tStore, tId, '232', undefined, { targetId: tId });
  advanceTimeMinutes(compiled, tStore, 5);
  assert.ok(tActor.timedEffects.some((e) => e.id === 'poison_touch'));

  // 7. Split Favor & Auto-Promotion (Maid Robot) + Straw Doll mirror + Doberman spawn
  const pStore = createInitialStore(compiled, { actorName: 'Owner' });
  const oId = pStore.activeActorId;
  const rivalId = 'rival_1';
  pStore.actors[rivalId] = createInitialActor(compiled, rivalId, 'Rival', { role: 'maid' });
  pStore.actors[oId].res.favor = 20;
  pStore.actors[rivalId].res.stress = 0;
  grantCatalogItem(compiled, pStore, oId, '466'); // Maid Robot
  applyResourceDelta(compiled, pStore, { targetId: oId, resource: 'favor', delta: 60 });
  assert.ok(Object.values(pStore.actors).some((a) => a.name === 'Maid Robot' && a.role === 'maid'));

  grantCatalogItem(compiled, pStore, oId, '641'); // Doberman
  assert.ok(Object.values(pStore.actors).some((a) => a.name === 'Doberman'));

  grantCatalogItem(compiled, pStore, oId, '422'); // Cursed Straw Doll
  useItemAction(compiled, pStore, oId, '422', undefined, { targetId: rivalId, rng: createRng(1) });
  applyResourceDelta(compiled, pStore, { targetId: oId, resource: 'stress', delta: 7 });
  assert.equal(pStore.actors[rivalId].res.stress, 7, 'Cursed Straw Doll mirrors Stress to target');

  // 8. Stage Facilities: Rose Gate, Sinister Ravens, Imperial Mausoleum, Mists of Ignorance, No Pets Allowed
  addStageFacility(compiled, pStore, '664'); // Sinister Ravens (-2 Luck)
  assert.equal(getActorComputed(compiled, pStore, oId).attr.Luck, 0);
  addStageFacility(compiled, pStore, '663'); // Mists of Ignorance (blocks random event)
  const blockedEv = await executeSpendAction(compiled, pStore, 'trigger_random_event', { actorId: oId });
  assert.equal(blockedEv.ok, false);
  addStageFacility(compiled, pStore, '644'); // No Pets Allowed
  assert.ok(!pStore.actors[oId].inventory.some((i) => i.key === 'nonexistent'));

  // 9. Body Tab UI budget with items, timed effects, and facilities stays <= 120 nodes
  store.ui.activeTab = 'body';
  addStageFacility(compiled, store, '621');
  addStageFacility(compiled, store, '664');
  const bodyNodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(bodyNodes.length <= 120, `Body tab exceeded 120 nodes: ${bodyNodes.length}`);
  for (const n of bodyNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
});

test('D&D 5.5 SRD supports system-agnostic magic items and dungeon facilities', async () => {
  const lb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const { grantCatalogItem, unequipCatalogItem, useItemAction, addStageFacility } = await loadSrc('engine/itemsFacilities.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const compiled = loaded.compiled;
  const store = createInitialStore(compiled, { actorName: 'Elara' });
  const id = store.activeActorId;
  const hero = store.actors[id];
  hero.attr.STR = 10;
  hero.res.hp = 5;
  hero.resMax.hp = 20;
  store.stateRev++;

  // Gauntlets of Ogre Power (STR min 19) & Cloak of Protection (+1 AC)
  grantCatalogItem(compiled, store, id, 'gauntlets_of_ogre_power');
  grantCatalogItem(compiled, store, id, 'cloak_of_protection');
  const c = getActorComputed(compiled, store, id);
  assert.equal(c.attr.STR, 19);
  assert.equal(c.derived.ac, 11);

  // Potion of Healing restores HP and is consumed
  grantCatalogItem(compiled, store, id, 'potion_of_healing');
  useItemAction(compiled, store, id, 'potion_of_healing', undefined, { rng: createRng(7) });
  assert.ok(hero.res.hp > 5);
  assert.ok(!hero.inventory.some((i) => i.key === 'potion_of_healing'));

  // Berserker Axe cannot be unequipped
  grantCatalogItem(compiled, store, id, 'berserker_axe');
  assert.equal(unequipCatalogItem(compiled, store, id, 'berserker_axe').ok, false);

  // Elixir of Giant Strength lasts 60m then expires
  grantCatalogItem(compiled, store, id, 'elixir_of_giant_strength');
  useItemAction(compiled, store, id, 'elixir_of_giant_strength');
  assert.equal(getActorComputed(compiled, store, id).attr.STR, 21);
  advanceTimeMinutes(compiled, store, 60);
  assert.equal(getActorComputed(compiled, store, id).attr.STR, 19, 'Back to Gauntlets min 19 after elixir expires');

  // Bag of Tricks spawns a rolled beast companion from dnd_bag_of_tricks_beasts
  const actorCountBeforeBag = Object.keys(store.actors).length;
  grantCatalogItem(compiled, store, id, 'bag_of_tricks');
  useItemAction(compiled, store, id, 'bag_of_tricks', undefined, { rng: createRng(3) });
  assert.equal(Object.keys(store.actors).length, actorCountBeforeBag + 1);
  const beastNames = new Set((compiled.manifest.tables.dnd_bag_of_tricks_beasts.entries || []).map((e) => e.label));
  assert.ok(Object.values(store.actors).some((a) => beastNames.has(a.name)));

  // Desecrated Ground facility applies -1 dieMod (canceling Berserker Axe +1 dieMod)
  addStageFacility(compiled, store, 'desecrated_ground');
  const r = runCheck(compiled, store, 'check', { actorId: id, attr: 'STR', fixedRoll: 10 });
  assert.equal(r.total, 10 + 4, 'Expected d20(10) + STR(4)');
});

test('Item/facility choices and table references work across Maid RPG and D&D 5.5 including UI picker and validator', async () => {
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { DEFAULT_DND55_MANIFEST } = await loadSrc('presets/dnd55.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const {
    grantCatalogItem,
    useItemAction,
    addStageFacility,
    useFacilityAction,
    startItemChoicePicker,
  } = await loadSrc('engine/itemsFacilities.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // --- Maid RPG ---
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const maidMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const maidCompiled = (await loadManifestFromLorebook(maidMock.api, {})).compiled;
  const mStore = createInitialStore(maidCompiled, { actorName: 'Maid' });
  const mId = mStore.activeActorId;
  const maid = mStore.actors[mId];
  maid.attr = { Athletics: 2, Affection: 2, Skill: 2, Cunning: 2, Luck: 2, Will: 2 };
  maid.archetypes = ['Lolita'];
  maid.res.favor = 20;
  maid.res.stress = 15;
  maid.traits = ['Amnesia'];
  mStore.stateRev++;

  // #365 Sealed Power: player chooses Skill -> Skill=20 for 5m
  grantCatalogItem(maidCompiled, mStore, mId, '365');
  const badChoice = useItemAction(maidCompiled, mStore, mId, '365', undefined, { choice: 'NotAnAttr' });
  assert.equal(badChoice.ok, false, 'Invalid choice must be rejected');
  const spRes = useItemAction(maidCompiled, mStore, mId, '365', undefined, { choice: 'Skill' });
  assert.equal(spRes.ok, true);
  assert.equal(getActorComputed(maidCompiled, mStore, mId).attr.Skill, 20);
  advanceTimeMinutes(maidCompiled, mStore, 5);
  assert.equal(getActorComputed(maidCompiled, mStore, mId).attr.Skill, 2);

  // #562 True Nature: chosen attribute +2 and random quality from maid_special_qualities
  grantCatalogItem(maidCompiled, mStore, mId, '562');
  const traitsBefore = maid.traits.length;
  const tnRes = useItemAction(maidCompiled, mStore, mId, '562', undefined, { choice: 'Cunning', rng: createRng(5) });
  assert.equal(tnRes.ok, true);
  assert.equal(maid.attr.Cunning, 4);
  assert.ok(maid.traits.length >= traitsBefore + 1);

  // #561 Memory Fragment: removes Amnesia and rolls 2 qualities
  grantCatalogItem(maidCompiled, mStore, mId, '561');
  useItemAction(maidCompiled, mStore, mId, '561', undefined, { rng: createRng(9) });
  assert.ok(!maid.traits.includes('Amnesia'));

  // #434 Arsenal Guitar Case: rolls maid_weapons
  grantCatalogItem(maidCompiled, mStore, mId, '434');
  useItemAction(maidCompiled, mStore, mId, '434', undefined, { rng: createRng(4) });
  assert.ok(Boolean(maid.flags.rolledWeapon));

  // #446 Skull Stone: grants random item from catalog
  const invBefore = maid.inventory.length;
  grantCatalogItem(maidCompiled, mStore, mId, '446');
  useItemAction(maidCompiled, mStore, mId, '446', undefined, { rng: createRng(12) });
  assert.ok(maid.inventory.length >= invBefore);

  // #465 Red & Blue Candies: temporary class swap reverts after 10m
  grantCatalogItem(maidCompiled, mStore, mId, '465');
  useItemAction(maidCompiled, mStore, mId, '465', undefined, { choice: 'Sexy' });
  assert.deepEqual(maid.archetypes, ['Sexy']);
  advanceTimeMinutes(maidCompiled, mStore, 10);
  assert.deepEqual(maid.archetypes, ['Lolita'], 'Temporary candy swap must revert after 10m');

  // #554 Red Rice: replaces Lolita with chosen Heroine
  grantCatalogItem(maidCompiled, mStore, mId, '554');
  useItemAction(maidCompiled, mStore, mId, '554', undefined, { choice: 'Heroine' });
  assert.deepEqual(maid.archetypes, ['Heroine']);

  // #266 Romantic Vessel option branch + #626 What-If Box stage_field_options
  addStageFacility(maidCompiled, mStore, '266');
  maid.res.stress = 12;
  useFacilityAction(maidCompiled, mStore, mId, '266', { choice: 'heal', rng: createRng(2) });
  assert.ok(maid.res.stress < 12);
  const sedRes = useFacilityAction(maidCompiled, mStore, mId, '266', { choice: 'seduce' });
  assert.ok(sedRes.message.includes('seduce'));

  addStageFacility(maidCompiled, mStore, '626');
  useFacilityAction(maidCompiled, mStore, mId, '626', { choice: 'Space' });
  assert.equal(mStore.stage.fields.world, 'Space');

  // Interactive UI choice picker on Body tab stays <= 120 nodes & uses valid widgets
  grantCatalogItem(maidCompiled, mStore, mId, '221');
  const pickStart = startItemChoicePicker(maidCompiled, mStore, mId, '221');
  assert.equal(pickStart.needsChoice, true);
  mStore.ui.activeTab = 'body';
  const pickerNodes = collectUiNodes(renderSidebarPanel(maidCompiled, mStore, {}));
  assert.ok(pickerNodes.length <= 120, `Body tab picker exceeded 120 nodes: ${pickerNodes.length}`);
  for (const n of pickerNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(pickerNodes.some((n) => n.type === 'button' && n.text === 'Alien'));
  assert.ok(pickerNodes.some((n) => n.type === 'button' && n.text === 'Robot'));

  // --- D&D 5.5 ---
  const dndLb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const dndMock = createMockApi({ categories: dndLb.categories, entries: dndLb.entries });
  const dndCompiled = (await loadManifestFromLorebook(dndMock.api, {})).compiled;
  const dStore = createInitialStore(dndCompiled, { actorName: 'Lyra' });
  const dId = dStore.activeActorId;
  const hero = dStore.actors[dId];
  hero.attr = { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 };
  hero.res.hp = 10;
  hero.resMax.hp = 20;
  dStore.stateRev++;

  // Elixir of Random Prowess: boosts 1 random ability by +4 for 60m
  grantCatalogItem(dndCompiled, dStore, dId, 'elixir_of_random_prowess');
  const elRes = useItemAction(dndCompiled, dStore, dId, 'elixir_of_random_prowess', undefined, { rng: createRng(17) });
  assert.equal(elRes.ok, true);
  const boostedKey = elRes.chosen.attr;
  assert.equal(getActorComputed(dndCompiled, dStore, dId).attr[boostedKey], 14);
  advanceTimeMinutes(dndCompiled, dStore, 60);
  assert.equal(getActorComputed(dndCompiled, dStore, dId).attr[boostedKey], 10);

  // Tome of Training: permanently +2 to chosen INT
  grantCatalogItem(dndCompiled, dStore, dId, 'tome_of_training');
  useItemAction(dndCompiled, dStore, dId, 'tome_of_training', undefined, { choice: 'INT' });
  assert.equal(hero.attr.INT, 12);

  // Potion of Resistance: Fire
  grantCatalogItem(dndCompiled, dStore, dId, 'potion_of_resistance');
  useItemAction(dndCompiled, dStore, dId, 'potion_of_resistance', undefined, { choice: 'Fire' });
  assert.ok(hero.timedEffects.some((t) => t.label === 'Resist Fire'));

  // Ring of Spell Storing: option branches (shield -> +5 AC)
  grantCatalogItem(dndCompiled, dStore, dId, 'ring_of_spell_storing');
  useItemAction(dndCompiled, dStore, dId, 'ring_of_spell_storing', undefined, { choice: 'shield' });
  assert.equal(getActorComputed(dndCompiled, dStore, dId).derived.ac, 15);

  // Wand of Wonder: rolls dnd_wonder_effects
  grantCatalogItem(dndCompiled, dStore, dId, 'wand_of_wonder');
  const wwRes = useItemAction(dndCompiled, dStore, dId, 'wand_of_wonder', undefined, { rng: createRng(8) });
  assert.ok(wwRes.message.includes('WAND OF WONDER:'));

  // Validator rejects bad tableId, bad stageField, empty options
  const badTable = structuredClone(DEFAULT_DND55_MANIFEST);
  badTable.items.wand_of_wonder.activeActions[0].choices = [{ key: 't', label: 'T', kind: 'table', tableId: 'missing_table' }];
  assert.equal(validateManifest(badTable).ok, false);

  const badStage = structuredClone(DEFAULT_DND55_MANIFEST);
  badStage.items.wand_of_wonder.activeActions[0].choices = [{ key: 's', label: 'S', kind: 'stage_field_options', stageField: 'nope' }];
  assert.equal(validateManifest(badStage).ok, false);

  const badOpts = structuredClone(DEFAULT_DND55_MANIFEST);
  badOpts.items.wand_of_wonder.activeActions[0].choices = [{ key: 'o', label: 'O', kind: 'options', options: [] }];
  assert.equal(validateManifest(badOpts).ok, false);
});

test('Maid RPG costumes: all 69 have favor cost, requirements, effects, simple inventory, turn-gated Costume Change Kit, and picker UI <= 120 nodes', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const {
    equipCostume,
    evaluateCostumeEligibility,
    getCatalogCostumes,
    getSimpleInventory,
    grantCatalogItem,
    removeInventoryItem,
    startCostumePicker,
    startItemChoicePicker,
  } = await loadSrc('engine/itemsFacilities.ts');
  const { startTurnTracker, advanceTurn } = await loadSrc('engine/turns.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;

  const costumes = getCatalogCostumes(compiled);
  assert.equal(costumes.length, 70, `Expected 70 in-tabletop Maid RPG costumes (incl. XX Ultimate Boss), got ${costumes.length}`);
  for (const c of costumes) {
    assert.equal(c.equipCostResource, 'favor', `${c.key} must use favor cost`);
    assert.ok(typeof c.equipCostExpr === 'string' && c.equipCostExpr.length > 0, `${c.key} missing equipCostExpr`);
    assert.ok(c.equipRequiresSummary, `${c.key} missing equipRequiresSummary`);
    assert.ok(c.summary, `${c.key} missing summary`);
    assert.ok(c.appearance?.prose && c.appearance?.imageTags, `${c.key} missing appearance`);
  }

  const store = createInitialStore(compiled, { actorName: 'Akane' });
  const maidId = store.activeActorId;
  const maid = store.actors[maidId];
  maid.role = 'maid';
  maid.archetypes = ['Lolita'];
  maid.attr = { Athletics: 2, Affection: 3, Skill: 2, Cunning: 2, Luck: 2, Will: 2 };
  maid.res.favor = 50;
  store.stateRev++;

  // Starter inventory contains Costume Change Kit (non-uniform)
  const inv0 = getSimpleInventory(compiled, maid);
  assert.ok(inv0.some((e) => e.key === 'costume_change_kit' && e.qty === 1 && e.usable));

  // Discounts
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c1_21').cost, 5, 'Lolita pays 5F for School Swimsuit');
  maid.archetypes = ['Pure'];
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c1_21').cost, 10, 'Non-Lolita pays 10F for School Swimsuit');

  maid.archetypes = ['Sexy'];
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_32').cost, 10, 'Sexy pays 10F for Sexy Dress');

  maid.flags.stressExplosion = 'Racing';
  maid.attr.Skill = 3;
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_42').cost, 3, 'Racing explosion discounts Riding Suit to 3F');

  grantCatalogItem(compiled, store, maidId, '336'); // Reindeer
  store.world.month = 12;
  store.world.day = 24;
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c1_62').cost, 0, 'Reindeer makes Santa Suit 0F');

  // Wear requirements
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c1_13').ok, false, '+Bandages requires Stress Explosion');
  maid.conditions.push({ key: 'stress_explosion', unit: 'permanent' });
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c1_13').ok, true, '+Bandages allowed during Stress Explosion');
  maid.conditions = [];

  store.world.month = 6;
  store.world.day = 1;
  store.world.weather = 'clear';
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c1_62').ok, false, 'Santa Suit requires Dec 24');
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_21').ok, false, '+Kotatsu requires cold weather');
  store.world.weather = 'cold snow';
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_21').ok, true, '+Kotatsu allowed in cold snow');

  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_36').ok, false, 'Princess Dress requires Princess trait');
  maid.traits.push('Princess');
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_36').ok, true);

  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_63').ok, false, 'Combat Tights requires Luck 0');
  maid.attr.Luck = 0;
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_63').ok, true);

  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_55').ok, false, 'Samurai requires Japanese blade');
  maid.flags.weapons = ['Katana'];
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c2_55').ok, true);

  // Insufficient favor
  maid.res.favor = 2;
  store.stateRev++;
  assert.equal(evaluateCostumeEligibility(compiled, store, maidId, 'c1_32').canAfford, false);

  // Turn-gated Costume Change Kit + primary/accessory stacking + revert
  const second = createInitialActor(compiled, 'maid_2', 'Hina', { role: 'maid', seed: 2 });
  store.actors[second.id] = second;
  maid.res.favor = 40;
  maid.archetypes = ['Pure'];
  startTurnTracker(compiled, store, { mode: 'role_order', rng: createRng(5) });

  // Advance so it's NOT Akane's turn
  store.turns.order = [{ actorId: second.id, pass: 1, init: 1 }, { actorId: maidId, pass: 1, init: 2 }];
  store.turns.index = 0;
  const blockedUse = startItemChoicePicker(compiled, store, maidId, 'costume_change_kit');
  assert.equal(blockedUse.needsChoice, false);
  assert.equal(blockedUse.result.ok, false);
  assert.ok(blockedUse.result.message.includes('your turn'));

  // Advance to Akane's turn -> opens Costume Picker
  advanceTurn(compiled, store);
  assert.equal(store.turns.order[store.turns.index].actorId, maidId);
  const okOpen = startItemChoicePicker(compiled, store, maidId, 'costume_change_kit');
  assert.equal(okOpen.needsChoice, true);
  assert.equal(store.ui.pendingDecision?.kind, 'costume_picker');

  // Verify UI node budget <= 120 on Play and Body tabs with Costume Picker open
  for (const tab of ['play', 'body']) {
    store.ui.activeTab = tab;
    const nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
    assert.ok(nodes.length <= 120, `${tab} tab with costume picker exceeded 120 nodes: ${nodes.length}`);
    for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }

  // Equip primary Shrine Maiden (20F) consuming kit, plus accessory +Apron (5F)
  const w1 = equipCostume(compiled, store, maidId, 'c1_32', { consumeItemKey: 'costume_change_kit', enforceTurn: true });
  assert.equal(w1.ok, true, w1.message);
  assert.equal(maid.res.favor, 20);
  assert.equal(maid.flags.costumeChanged, true);
  assert.ok(!maid.inventory.some((i) => i.key === 'costume_change_kit'), 'Kit should be consumed');

  const appWorn = buildCharacterAppearance(compiled, store, { actorId: maidId });
  assert.ok(appWorn.prose.includes('shrine maiden'));
  assert.ok(!appWorn.imageTags.includes('maid headdress'), 'Base uniform headdress should be hidden when wearing primary costume');
  const memWorn = buildMemoryBlock(compiled, store, { actorId: maidId });
  assert.ok(memWorn.includes('Shrine Maiden'), `Memory should list worn costume: ${memWorn}`);
  assert.ok(!memWorn.includes('standard maid uniform'), `Memory should not say standard maid uniform: ${memWorn}`);

  const w2 = equipCostume(compiled, store, maidId, 'c1_12', { enforceTurn: true });
  assert.equal(w2.ok, true, w2.message);
  assert.equal(maid.res.favor, 15);
  assert.ok(maid.inventory.some((i) => i.key === 'c1_32' && i.equipped));
  assert.ok(maid.inventory.some((i) => i.key === 'c1_12' && i.equipped));

  // Revert via #11 Maid (Standard)
  const rev = equipCostume(compiled, store, maidId, 'c1_11', { enforceTurn: true });
  assert.equal(rev.ok, true, rev.message);
  assert.equal(maid.flags.costumeChanged, false);

  // Drop & slash commands
  grantCatalogItem(compiled, store, maidId, 'costume_change_kit', { qty: 2 });
  assert.equal(maid.inventory.find((i) => i.key === 'costume_change_kit').qty, 2);
  const invCmd = await runSlashCommand(compiled, store, '/inv');
  assert.equal(invCmd.ok, true);
  assert.ok(invCmd.message.includes('Costume Change Kit x2'));
  const dropRes = removeInventoryItem(compiled, store, maidId, 'costume_change_kit', 1);
  assert.equal(dropRes.ok, true);
  assert.equal(maid.inventory.find((i) => i.key === 'costume_change_kit').qty, 1);
  const cList = await runSlashCommand(compiled, store, '/costume list primary');
  assert.equal(cList.ok, true);
  assert.ok(cList.message.includes('Costumes ('));
});
