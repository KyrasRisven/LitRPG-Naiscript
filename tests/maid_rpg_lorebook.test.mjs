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

test('Maid RPG lorebook uses a single isolated category, keeps all entries disabled, and excludes IRL/GM-swap rules', () => {
  assert.ok(fs.existsSync(MAID_LB_PATH), 'lorebooks/maid_rpg.lorebook should exist');
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  assert.equal(lb.lorebookVersion, 5);
  assert.equal(lb.categories.length, 1);
  assert.equal(lb.categories[0].id, 'cat-maid-rpg-database');
  assert.match(lb.categories[0].name, /Maid RPG/i);
  assert.equal(lb.entries.length, 13);

  for (const e of lb.entries) {
    assert.equal(e.category, 'cat-maid-rpg-database', `Entry ${e.displayName} must stay in cat-maid-rpg-database`);
    assert.equal(e.enabled, false, `Entry ${e.displayName} must remain disabled`);
  }

  const costumes = lb.entries.find((e) => e.id === 'entry-maid-costumes');
  const items = lb.entries.find((e) => e.id === 'entry-maid-items-shard');
  assert.ok(costumes && items);
  assert.doesNotMatch(costumes.text, /^\s*-\s*\*\*24 Pajamas/m);
  assert.doesNotMatch(costumes.text, /^\s*-\s*\*\*65 Master/m);
  assert.doesNotMatch(costumes.text, /^\s*-\s*\*\*66 Hero Suit/m);
  assert.doesNotMatch(costumes.text, /sleep at the game/i);
  assert.doesNotMatch(costumes.text, /takes over as the GM/i);
  assert.doesNotMatch(items.text, /^366\t/m);
  assert.doesNotMatch(items.text, /real die collection/i);
  assert.doesNotMatch(items.text, /name stamp/i);
});

test('Maid RPG manifest validates, compiles, resolves checks/Stress/shards, and renders UI cleanly', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook, createLorebookShardReader } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { rollTable } = await loadSrc('engine/tablesDecks.ts');
  const { buildAuthorNoteBlock, buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.errors.length, 0);
  assert.equal(loaded.compiled.id, 'maid_rpg');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hizumi' });
  const actor = store.actors[store.activeActorId];
  actor.attr.Luck = 0;
  actor.attr.Will = 2;
  actor.res.favor = 20;
  actor.res.stress = 0;
  store.stateRev++;

  // Attribute 0 auto-fails
  const zeroCheck = runCheck(loaded.compiled, store, 'action', { attr: 'Luck', dc: 4, fixedRoll: 6 }, { rng: createRng(1) });
  assert.equal(zeroCheck.total, 0);
  assert.equal(zeroCheck.outcomeId, 'auto_fail');

  // Action check: max(0, roll + dieMod) * effectiveAttr
  actor.attr.Skill = 3;
  store.stateRev++;
  const actionOk = runCheck(loaded.compiled, store, 'action', { attr: 'Skill', dc: 8, dieMod: -1, fixedRoll: 4 }, { rng: createRng(2) });
  assert.equal(actionOk.total, 9);
  assert.equal(actionOk.outcomeId, 'pass');

  // Die floor at 0 when uniform penalties exceed rolled die
  const actionFloored = runCheck(loaded.compiled, store, 'action', { attr: 'Skill', dc: 4, dieMod: -5, fixedRoll: 2 }, { rng: createRng(3) });
  assert.equal(actionFloored.total, 0);

  // Stress Explosion on normal combat Stress exceeding Spirit (2 * 10 = 20)
  const expTx = applyResourceDelta(
    loaded.compiled,
    store,
    { targetId: actor.id, resource: 'stress', delta: 21, sourceTag: 'combat' },
    { rng: createRng(4) }
  );
  assert.ok(expTx.triggeredThresholds.includes('explosion'));
  assert.ok(!expTx.triggeredThresholds.includes('tragedy'));
  assert.ok(actor.conditions.some((c) => c.key === 'stress_explosion'));

  // Tragedy priority (100) beats explosion (40) on romantic_activity Stress exceeding Spirit
  actor.conditions = [];
  actor.res.stress = 0;
  actor.res.favor = 30;
  store.stateRev++;
  const tragTx = applyResourceDelta(
    loaded.compiled,
    store,
    { targetId: actor.id, resource: 'stress', delta: 25, sourceTag: 'romantic_activity' },
    { rng: createRng(5) }
  );
  assert.equal(tragTx.triggeredThresholds[0], 'tragedy');
  assert.ok(!tragTx.triggeredThresholds.includes('explosion'));
  assert.ok(actor.conditions.some((c) => c.key === 'tragedy'));
  assert.ok(actor.res.favor < 30, 'Tragedy should deduct 4d6 Favor');

  // Sharded tables inside Maid RPG category
  const readShard = createLorebookShardReader(mock.api, loaded.activeCategoryId);
  const itemRoll = await rollTable(loaded.compiled, store, 'items_d666', { fixedRoll: 152 }, { readShard, rng: createRng(6) });
  assert.match(itemRoll.label, /Reverse Bat/i);
  const weatherRoll = await rollTable(loaded.compiled, store, 'weather_d66', { fixedRoll: 16 }, { readShard, rng: createRng(7) });
  assert.match(weatherRoll.label, /rainbow/i);

  // Context builder & UI budget
  const an = buildAuthorNoteBlock(loaded.compiled, store);
  const mem = buildMemoryBlock(loaded.compiled, store);
  assert.ok(an.includes('Stress:'));
  assert.ok(mem.includes('Maid'));

  const panel = renderSidebarPanel(loaded.compiled, store, {});
  const nodes = collectUiNodes(panel);
  assert.ok(nodes.length <= 120);
  for (const n of nodes) {
    assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }
});

test('Importing Maid RPG alongside D&D 5.5 SRD preserves clean isolation for both rulesets', async () => {
  const dnd = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const maid = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));

  // No category or entry ID collisions
  const dndCatIds = new Set(dnd.categories.map((c) => c.id));
  for (const c of maid.categories) {
    assert.ok(!dndCatIds.has(c.id), `Duplicate category id: ${c.id}`);
  }
  const dndEntryIds = new Set(dnd.entries.map((e) => e.id));
  for (const e of maid.entries) {
    assert.ok(!dndEntryIds.has(e.id), `Duplicate entry id: ${e.id}`);
  }

  const combined = createMockApi({
    categories: [...dnd.categories, ...maid.categories],
    entries: [...dnd.entries, ...maid.entries],
  });
  const { discoverLorebookManifests, loadManifestFromLorebook, createLorebookShardReader } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { rollTable } = await loadSrc('engine/tablesDecks.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const disc = await discoverLorebookManifests(combined.api);
  assert.equal(disc.errors.length, 0);
  assert.equal(disc.manifests.length, 2);
  const ids = disc.manifests.map((m) => m.id).sort();
  assert.deepEqual(ids, ['dnd55_srd', 'maid_rpg']);

  // Loading D&D 5.5 SRD must ONLY load D&D's 38 non-manifest entries
  const loadedDnd = await loadManifestFromLorebook(combined.api, {}, { selectedManifestId: 'dnd55_srd' });
  assert.equal(loadedDnd.ok, true);
  assert.equal(loadedDnd.activeCategoryId, 'cat-dnd-srd-database');
  assert.equal(loadedDnd.catalogs.entries.length, 38);
  assert.ok(loadedDnd.catalogs.entries.every((e) => e.category === 'cat-dnd-srd-database'));
  const dndStore = createInitialStore(loadedDnd.compiled, { actorName: 'Eldrin' });
  const dndChk = runCheck(loadedDnd.compiled, dndStore, 'attack', { attr: 'STR', dc: 12 }, { rng: createRng(10) });
  assert.ok(['crit', 'fumble', 'hit', 'miss'].includes(dndChk.outcomeId));

  // Loading Maid RPG must ONLY load Maid RPG's 12 non-manifest entries
  const loadedMaid = await loadManifestFromLorebook(combined.api, {}, { selectedManifestId: 'maid_rpg' });
  assert.equal(loadedMaid.ok, true);
  assert.equal(loadedMaid.activeCategoryId, 'cat-maid-rpg-database');
  assert.equal(loadedMaid.catalogs.entries.length, 12);
  assert.ok(loadedMaid.catalogs.entries.every((e) => e.category === 'cat-maid-rpg-database'));
  const maidStore = createInitialStore(loadedMaid.compiled, { actorName: 'Yugami' });
  const readMaidShard = createLorebookShardReader(combined.api, loadedMaid.activeCategoryId);
  const maidItem = await rollTable(loadedMaid.compiled, maidStore, 'items_d666', { fixedRoll: 456 }, { readShard: readMaidShard, rng: createRng(11) });
  assert.match(maidItem.label, /Risky Dice/i);
});

test('Maid RPG random/normal events, /spend, /table, /roll <checkId>, and Roll tab work cleanly', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook, createLorebookShardReader } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const store = createInitialStore(loaded.compiled, { actorName: 'Rin' });
  const actor = store.actors[store.activeActorId];
  actor.role = 'maid';
  actor.res.favor = 20;
  actor.res.stress = 5;
  store.stateRev++;
  const readShard = createLorebookShardReader(mock.api, loaded.activeCategoryId);

  // Quick-action button command: /spend trigger_random_event (Modern default)
  const evRes = await runSlashCommand(loaded.compiled, store, '/spend trigger_random_event', { readShard, rng: createRng(123) });
  assert.equal(evRes.ok, true, evRes.message);
  assert.ok(actor.res.favor < 20, 'Random event should deduct 1d6 Favor');
  assert.match(store.ui.primedCue, /^RANDOM EVENT: \[\d+\] /);

  // /event respects stage.fields.world = 'Fantasy'
  store.stage.fields.world = 'Fantasy';
  const beforeFav = actor.res.favor;
  const fanRes = await runSlashCommand(loaded.compiled, store, '/event', { readShard, rng: createRng(124) });
  assert.equal(fanRes.ok, true, fanRes.message);
  assert.ok(actor.res.favor < beforeFav);
  assert.match(store.ui.primedCue, /^RANDOM EVENT: \[\d+\] /);

  // Head Maid and Butler cannot trigger random events
  const favBeforeBlock = actor.res.favor;
  actor.role = 'head_maid';
  store.stateRev++;
  const hmBlock = await runSlashCommand(loaded.compiled, store, '/spend trigger_random_event', { readShard, rng: createRng(125) });
  assert.equal(hmBlock.ok, false);
  assert.equal(actor.res.favor, favBeforeBlock);

  actor.role = 'butler';
  store.stateRev++;
  const btBlock = await runSlashCommand(loaded.compiled, store, '/event', { readShard, rng: createRng(126) });
  assert.equal(btBlock.ok, false);
  assert.equal(actor.res.favor, favBeforeBlock);

  // /spend trigger_normal_event & /event normal
  actor.role = 'maid';
  store.stage.fields.mood = 'Horror';
  store.stateRev++;
  const normRes = await runSlashCommand(loaded.compiled, store, '/event normal', { readShard, rng: createRng(127) });
  assert.equal(normRes.ok, true, normRes.message);
  assert.match(store.ui.primedCue, /^NORMAL EVENT: \[\d+\] /);

  // /spend remove_stress deducts 1 Favor and removes 1 Stress
  const f1 = actor.res.favor;
  const s1 = actor.res.stress;
  const remRes = await runSlashCommand(loaded.compiled, store, '/spend remove_stress', { readShard, rng: createRng(128) });
  assert.equal(remRes.ok, true, remRes.message);
  assert.equal(actor.res.favor, f1 - 1);
  assert.equal(actor.res.stress, s1 - 1);

  // /roll combat and /table weather_d66
  const cbtRes = await runSlashCommand(loaded.compiled, store, '/roll combat', { rng: createRng(129) });
  assert.equal(cbtRes.ok, true, cbtRes.message);
  const tblRes = await runSlashCommand(loaded.compiled, store, '/table weather_d66', { readShard, rng: createRng(130) });
  assert.equal(tblRes.ok, true, tblRes.message);
  assert.match(tblRes.message, /^weather_d66 \[\d+\]: /);

  // Roll tab stays within 120 nodes and valid widgets
  store.ui.activeTab = 'roll';
  const rollPanel = renderSidebarPanel(loaded.compiled, store, {});
  const nodes = collectUiNodes(rollPanel);
  assert.ok(nodes.length <= 120, `Roll tab exceeded 120 nodes: ${nodes.length}`);
  for (const n of nodes) {
    assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }
});

test('Maid RPG starting uniform gear auto-equips on maid creation and tracks clothing penalties', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { computeSlotGroupPenalties } = await loadSrc('engine/bodyGear.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const store = createInitialStore(loaded.compiled, { actorName: 'Maid-chan' });
  const actor = store.actors[store.activeActorId];

  // Defaults to maid role with all 6 basic uniform pieces equipped + Costume Change Kit
  assert.equal(actor.role, 'maid');
  assert.equal(actor.inventory.length, 7);
  assert.ok(actor.inventory.some((i) => i.key === 'costume_change_kit'));
  for (const slot of ['headdress', 'apron', 'blouse', 'skirt', 'underwear', 'stockings']) {
    assert.ok(actor.inventory.some((i) => i.slot === slot && i.equipped), `Missing starting slot: ${slot}`);
  }
  assert.equal(computeSlotGroupPenalties(loaded.compiled, store, actor.id).dieMod, 0);

  // Removing headdress applies -2 die penalty in checks & AN
  const rem = await runSlashCommand(loaded.compiled, store, '/unequip headdress');
  assert.equal(rem.ok, true, rem.message);
  assert.equal(computeSlotGroupPenalties(loaded.compiled, store, actor.id).dieMod, -2);
  actor.attr.Skill = 3;
  store.stateRev++;
  const chk = runCheck(loaded.compiled, store, 'action', { attr: 'Skill', dc: 6, fixedRoll: 4 }, { rng: createRng(1) });
  assert.equal(chk.total, 6, 'Expected (4 - 2) * 3 = 6');
  assert.ok(buildAuthorNoteBlock(loaded.compiled, store).includes('Headdress (missing)'));

  // Damaging skirt adds -1 (total -3); repairing & re-equipping restores 0
  await runSlashCommand(loaded.compiled, store, '/damage skirt');
  assert.equal(computeSlotGroupPenalties(loaded.compiled, store, actor.id).dieMod, -3);
  await runSlashCommand(loaded.compiled, store, '/repair skirt');
  await runSlashCommand(loaded.compiled, store, '/equip headdress');
  assert.equal(computeSlotGroupPenalties(loaded.compiled, store, actor.id).dieMod, 0);

  // Suspended when costumeChanged, absoluteMaid, or butler role
  await runSlashCommand(loaded.compiled, store, '/unequip headdress');
  actor.flags.costumeChanged = true;
  store.stateRev++;
  assert.equal(computeSlotGroupPenalties(loaded.compiled, store, actor.id).dieMod, 0);
  actor.flags.costumeChanged = false;
  actor.flags.absoluteMaid = true;
  store.stateRev++;
  assert.equal(computeSlotGroupPenalties(loaded.compiled, store, actor.id).dieMod, 0);
  actor.flags.absoluteMaid = false;
  actor.role = 'butler';
  store.stateRev++;
  assert.equal(computeSlotGroupPenalties(loaded.compiled, store, actor.id).dieMod, 0);

  // noUnderwearDefault skips underwear penalty
  actor.role = 'maid';
  await runSlashCommand(loaded.compiled, store, '/equip headdress');
  await runSlashCommand(loaded.compiled, store, '/unequip underwear');
  assert.equal(computeSlotGroupPenalties(loaded.compiled, store, actor.id).dieMod, -1);
  actor.flags.noUnderwearDefault = true;
  store.stateRev++;
  assert.equal(computeSlotGroupPenalties(loaded.compiled, store, actor.id).dieMod, 0);

  // Body/Gear tab renders cleanly within 120 nodes
  store.ui.activeTab = 'body';
  const panel = renderSidebarPanel(loaded.compiled, store, {});
  const nodes = collectUiNodes(panel);
  assert.ok(nodes.length <= 120, `Maid Body tab exceeded 120 nodes: ${nodes.length}`);
  for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
});

test('Maid RPG seduction interpolates relationship names cleanly and avoids self-edges when alone', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const store = createInitialStore(loaded.compiled, { actorName: 'Makoto' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  maid.attr.Affection = 3;

  // Alone in scene: must NOT create a self-edge or apply seduced to self
  const solo = await runSlashCommand(loaded.compiled, store, '/roll seduction Affection 4', { fixedRoll: 6, rng: createRng(1) });
  assert.equal(solo.ok, true);
  assert.equal(store.relationships.length, 0, 'Solo seduction should not create a self-edge');
  assert.ok(!maid.conditions.some((c) => c.key === 'seduced'), 'Solo seduction should not seduce self');

  // With Sir James in scene: interpolates names cleanly in Memory (no literal {from}/{to})
  const master = createInitialActor(loaded.compiled, 'master_1', 'Sir James', { role: 'master', seed: 2 });
  store.actors[master.id] = master;
  const res = await runSlashCommand(loaded.compiled, store, '/roll seduction Affection 4 Sir James', { fixedRoll: 6, rng: createRng(2) });
  assert.equal(res.ok, true);
  const mem = buildMemoryBlock(loaded.compiled, store);
  assert.ok(mem.includes('Sir James is seduced by Makoto'), `Expected interpolated seduction line, got:\n${mem}`);
  assert.ok(!mem.includes('{from}') && !mem.includes('{to}'), `Unresolved placeholders in Memory:\n${mem}`);
  assert.ok(master.conditions.some((c) => c.key === 'seduced'));

  // Legacy single-brace template should also interpolate properly
  const legacyDef = loaded.compiled.manifest.relationships.edgeTypes.find((e) => e.key === 'seduced_by');
  legacyDef.proseTemplate = '{from} is seduced by {to}';
  const memLegacy = buildMemoryBlock(loaded.compiled, store);
  assert.ok(memLegacy.includes('Sir James is seduced by Makoto'), `Single-brace template failed:\n${memLegacy}`);
  assert.ok(!memLegacy.includes('{from}') && !memLegacy.includes('{to}'));
});

test('Maid RPG manifest-driven role rules: NPC defeat, Master explosion/eval, combat/seduction modifiers, demotions, /sacrifice, and Butler ages', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { runChargen } = await loadSrc('engine/chargen.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { applyResourceDelta, executeSpendAction } = await loadSrc('engine/transactions.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const compiled = (await loadManifestFromLorebook(mock.api, {})).compiled;
  const store = createInitialStore(compiled, { actorName: 'Makoto', seed: 1 });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  maid.attr.Skill = 3;
  maid.attr.Affection = 2;
  maid.res.favor = 20;

  // 1. NPC exceeding Spirit triggers npc_defeated, NOT stress_explosion
  const npc = createInitialActor(compiled, 'npc_1', 'Bandit', { role: 'npc', seed: 2 });
  store.actors[npc.id] = npc;
  const npcTx = applyResourceDelta(compiled, store, { targetId: npc.id, resource: 'stress', delta: 99, sourceTag: 'combat' }, { rng: createRng(3) });
  assert.ok(npcTx.triggeredThresholds.includes('npc_defeated'));
  assert.ok(!npcTx.triggeredThresholds.includes('explosion'));
  assert.ok(!npc.conditions.some((c) => c.key === 'stress_explosion'));

  // 2. Master explosion auto-sets/clears world.vars.masterInExplosion & Master Evaluate Staff picker works
  const master = createInitialActor(compiled, 'master_1', 'Sir James', { role: 'master', seed: 4 });
  store.actors[master.id] = master;
  await runChargen(compiled, store, master.id, { role: 'master', rng: createRng(5) });
  assert.ok(master.flags.favoriteMaidType, 'Master chargen should roll favoriteMaidType');
  applyResourceDelta(compiled, store, { targetId: master.id, resource: 'stress', delta: 25, sourceTag: 'combat' }, { rng: createRng(6) });
  assert.equal(store.world.vars.masterInExplosion, true);
  assert.ok(master.conditions.some((c) => c.key === 'stress_explosion'));
  advanceTimeMinutes(compiled, store, 30, { rng: createRng(7) });
  assert.equal(store.world.vars.masterInExplosion, false, 'Clearing master stress_explosion should clear masterInExplosion');

  store.activeActorId = master.id;
  store.ui.activeTab = 'play';
  const mNodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(mNodes.length <= 120, `Master Play tab exceeded 120 nodes: ${mNodes.length}`);
  assert.ok(mNodes.some((n) => n.type === 'collapsibleSection' && n.title === 'Evaluate Staff'));

  const favBefore = maid.res.favor;
  const evalRes = await runSlashCommand(compiled, store, `/res @${maid.id} favor +1d6`, { rng: createRng(8) });
  assert.equal(evalRes.ok, true);
  assert.ok(maid.res.favor > favBefore, '/res @<id> should award Favor to targeted maid');

  // 3. Combat & seduction manifest modifiers
  const hm = createInitialActor(compiled, 'hm_1', 'Sakuya', { role: 'head_maid', seed: 9 });
  hm.attr.Skill = 2;
  hm.res.favor = 10;
  store.actors[hm.id] = hm;
  const hmChk = runCheck(compiled, store, 'combat', { actorId: hm.id, defenderId: maid.id, attr: 'Skill', dc: 6, fixedRoll: 3 }, { rng: createRng(10) });
  assert.equal(hmChk.total, 8, 'Head Maid should get +1 die vs Maid: (3+1)*2 = 8');

  // seduced_by edge -> auto-win for seducer, auto-lose for seduced
  store.relationships.push({ edgeType: 'seduced_by', from: maid.id, to: hm.id, value: 1 });
  const sedWin = runCheck(compiled, store, 'combat', { actorId: hm.id, defenderId: maid.id, attr: 'Skill', dc: 99, fixedRoll: 1 }, { rng: createRng(11) });
  assert.equal(sedWin.outcomeId, 'win');
  const sedLose = runCheck(compiled, store, 'combat', { actorId: maid.id, defenderId: hm.id, attr: 'Skill', dc: 1, fixedRoll: 6 }, { rng: createRng(12) });
  assert.equal(sedLose.outcomeId, 'lose');
  store.relationships = [];

  // Butler auto-loses combat vs Maid unless orderedToFight, and pays Favor on seduction
  const butler = createInitialActor(compiled, 'butler_1', 'Sebastian', { role: 'butler', seed: 13 });
  butler.attr.Athletics = 4;
  butler.res.favor = 30;
  store.actors[butler.id] = butler;
  const bLose = runCheck(compiled, store, 'combat', { actorId: butler.id, defenderId: maid.id, attr: 'Athletics', dc: 1, fixedRoll: 6 }, { rng: createRng(14) });
  assert.equal(bLose.outcomeId, 'lose');
  butler.flags.orderedToFight = true;
  const bFight = runCheck(compiled, store, 'combat', { actorId: butler.id, defenderId: maid.id, attr: 'Athletics', dc: 4, fixedRoll: 6 }, { rng: createRng(15) });
  assert.equal(bFight.outcomeId, 'win');

  const bFavBefore = butler.res.favor;
  runCheck(compiled, store, 'seduction', { actorId: butler.id, defenderId: maid.id, attr: 'Affection', dc: 99, fixedRoll: 1 }, { rng: createRng(16) });
  assert.ok(butler.res.favor < bFavBefore, 'Butler seducing a maid should deduct Favor');

  // Failed seduction vs Master deducts 2d6 Favor
  const mFavBefore = maid.res.favor;
  runCheck(compiled, store, 'seduction', { actorId: maid.id, defenderId: master.id, attr: 'Affection', dc: 99, fixedRoll: 1 }, { rng: createRng(17) });
  assert.ok(maid.res.favor < mFavBefore, 'Failed seduction vs Master should deduct 2d6 Favor');

  // 4. Head Maid auto-demotion, Master out-of-Power-Sources, manifest /sacrifice
  applyResourceDelta(compiled, store, { targetId: hm.id, resource: 'favor', delta: -10, sourceTag: 'penalty' }, { rng: createRng(18) });
  assert.equal(hm.role, 'maid', 'Head Maid should be demoted to maid at 0 Favor');

  master.res.powerSources = 1;
  await executeSpendAction(compiled, store, 'session_order', { actorId: master.id, rng: createRng(19) });
  assert.equal(master.role, 'npc', 'Master spending last Power Source should lose Master role');

  store.activeActorId = butler.id;
  const bSacStart = butler.res.favor;
  const bSacRes = await runSlashCommand(compiled, store, '/sacrifice Athletics', { rng: createRng(20) });
  assert.equal(bSacRes.ok, true);
  assert.equal(butler.res.favor, bSacStart + 3 * 5, 'Butler /sacrifice should pay nextLevel * 5');

  // 5. Rulebook Butler (1d66) & Apprentice Butler (3d6 + 5) ages
  const bGen = createInitialActor(compiled, 'b_gen', 'Jeeves', { role: 'butler', seed: 21 });
  store.actors[bGen.id] = bGen;
  await runChargen(compiled, store, bGen.id, { role: 'butler', rng: createRng(22) });
  assert.ok(Math.floor(bGen.flags.age / 10) >= 1 && Math.floor(bGen.flags.age / 10) <= 6, `Butler age not base-6 d66: ${bGen.flags.age}`);
  assert.ok(bGen.flags.age % 10 >= 1 && bGen.flags.age % 10 <= 6, `Butler age not base-6 d66: ${bGen.flags.age}`);

  const abGen = createInitialActor(compiled, 'ab_gen', 'Tim', { role: 'apprentice_butler', seed: 23 });
  store.actors[abGen.id] = abGen;
  await runChargen(compiled, store, abGen.id, { role: 'apprentice_butler', rng: createRng(24) });
  assert.ok(abGen.flags.age >= 8 && abGen.flags.age <= 23, `Apprentice Butler age out of 8..23: ${abGen.flags.age}`);
});
