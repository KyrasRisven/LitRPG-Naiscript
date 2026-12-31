import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');
const DND_LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');

test('memory: Maid RPG and D&D 5.5 emit complete compact character sheets without leaking hidden curses', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const dndLb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runChargen } = await loadSrc('engine/chargen.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // Maid RPG sheet in Memory
  const maidMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const maidLoaded = await loadManifestFromLorebook(maidMock.api, {});
  const maidStore = createInitialStore(maidLoaded.compiled, { actorName: 'Sakuya' });
  await runChargen(maidLoaded.compiled, maidStore, maidStore.activeActorId, { role: 'maid', rng: createRng(7) });
  const maid = maidStore.actors[maidStore.activeActorId];
  maid.inventory.push({
    key: 'secret_ring',
    name: 'Silver Ring',
    equipped: true,
    curse: { bindOnEquip: true, hiddenUntilEquipped: true, narrative: { proseCue: 'SECRET CURSE SPOILER' } },
  });
  maidStore.stateRev++;

  const maidMem = buildMemoryBlock(maidLoaded.compiled, maidStore);
  assert.ok(maidMem.includes('Character: Sakuya'));
  assert.ok(maidMem.includes('maid'));
  assert.ok(maidMem.includes('Special Quality:'));
  assert.ok(maidMem.includes('Roots:'));
  assert.ok(maidMem.includes('Explosion:'));
  assert.ok(maidMem.includes('Stats:'));
  assert.ok(maidMem.includes('Powers:'));
  assert.ok(maidMem.includes('Weapons:'));
  assert.ok(maidMem.includes('Gear:'));
  assert.ok(!maidMem.includes('SECRET CURSE SPOILER'), 'Hidden curse text must not leak into Memory');
  assert.ok(maidMem.length <= (maidLoaded.compiled.manifest.context.maxMemoryChars ?? 1800));

  // D&D 5.5 sheet in Memory
  const dndMock = createMockApi({ categories: dndLb.categories, entries: dndLb.entries });
  const dndLoaded = await loadManifestFromLorebook(dndMock.api, {});
  const dndStore = createInitialStore(dndLoaded.compiled, { actorName: 'Lyra' });
  await runChargen(dndLoaded.compiled, dndStore, dndStore.activeActorId, {
    choices: { class: 'Wizard', abilities: 'standard_array', background: 'Sage' },
    rng: createRng(19),
  });
  const dndMem = buildMemoryBlock(dndLoaded.compiled, dndStore);
  assert.ok(dndMem.includes('Character: Lyra'));
  assert.ok(dndMem.includes('Wizard'));
  assert.ok(dndMem.includes('Species:'));
  assert.ok(dndMem.includes('Background: Sage'));
  assert.ok(dndMem.includes('Trait: Magic Initiate (Wizard)'));
  assert.ok(dndMem.includes('Stats:'));
  assert.ok(dndMem.includes('Spells:'));
  assert.ok(dndMem.includes('Skills:'));
  assert.ok(dndMem.includes('Gear:'));
  assert.ok(dndMem.length <= (dndLoaded.compiled.manifest.context.maxMemoryChars ?? 1800));
});

test('memory & AN: managed block splicing preserves user-written notes with zero duplication', async () => {
  const {
    MEMORY_BLOCK_START,
    MEMORY_BLOCK_END,
    mergeManagedContextBlock,
  } = await loadSrc('narrative/contextBuilder.ts');

  const userNotes = 'My custom story premise.\nKeep prose cozy.';
  assert.equal(MEMORY_BLOCK_START, '## <!-- LITRPG_MEMORY_START -->');
  assert.equal(MEMORY_BLOCK_END, '## <!-- LITRPG_MEMORY_END -->');
  const once = mergeManagedContextBlock(userNotes, 'Character: Lyra\nStats: STR 10', MEMORY_BLOCK_START, MEMORY_BLOCK_END);
  assert.ok(once.startsWith(userNotes));
  assert.ok(once.includes(MEMORY_BLOCK_START) && once.includes(MEMORY_BLOCK_END));
  // Legacy unprefixed delimiters upgrade cleanly in place without duplication
  const legacyText = `${userNotes}\n\n<!-- LITRPG_MEMORY_START -->\nOld line\n<!-- LITRPG_MEMORY_END -->\n\nTail note.`;
  const upgraded = mergeManagedContextBlock(legacyText, 'Character: Lyra', MEMORY_BLOCK_START, MEMORY_BLOCK_END);
  assert.ok(upgraded.startsWith(userNotes));
  assert.ok(upgraded.endsWith('Tail note.'));
  assert.equal((upgraded.match(/LITRPG_MEMORY_START/g) || []).length, 1);
  assert.ok(upgraded.includes('## <!-- LITRPG_MEMORY_START -->'));
  assert.ok(!upgraded.includes('Old line'));
  assert.ok(once.includes('Character: Lyra'));

  const twice = mergeManagedContextBlock(once, 'Character: Lyra\nStats: STR 12', MEMORY_BLOCK_START, MEMORY_BLOCK_END);
  assert.ok(twice.startsWith(userNotes));
  assert.equal(twice.split(MEMORY_BLOCK_START).length - 1, 1, 'Must not duplicate managed block');
  assert.ok(twice.includes('Stats: STR 12') && !twice.includes('Stats: STR 10'));
});

test('storyStorage: full reload restores active ruleset, character sheet, stage, and syncs Memory/AN without clobbering user text', async () => {
  const dndLb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({
    categories: [...dndLb.categories, ...maidLb.categories],
    entries: [...dndLb.entries, ...maidLb.entries],
    memory: 'User Lore: Welcome to the Grand Estate.',
    an: 'Style: Lighthearted anime comedy.',
  });

  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { STORE_STORAGE_KEY, serializeStoreForStorage, createInitialStore } = await loadSrc('state/store.ts');
  const { MEMORY_BLOCK_START, AN_BLOCK_START } = await loadSrc('narrative/contextBuilder.ts');
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { runChargen } = await loadSrc('engine/chargen.ts');
  const { generateStage, setStageName } = await loadSrc('engine/stage.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const maidLoaded = await loadManifestFromLorebook(mock.api, {}, { selectedManifestId: 'maid_rpg' });
  const savedStore = createInitialStore(maidLoaded.compiled, { actorName: 'Yugami' });
  savedStore.activeCategoryId = maidLoaded.activeCategoryId;
  savedStore.activeCategoryName = maidLoaded.activeCategoryName;
  await runChargen(maidLoaded.compiled, savedStore, savedStore.activeActorId, { role: 'maid', rng: createRng(42) });
  await generateStage(maidLoaded.compiled, savedStore, { rng: createRng(43) });
  setStageName(savedStore, 'Moonlight Manor');
  savedStore.actors[savedStore.activeActorId].res.stress = 7;

  const rawJson = serializeStoreForStorage(savedStore);
  assert.ok(!rawJson.includes('astCache'), 'Storage must never contain astCache');
  await mock.api.v1.storyStorage.set(STORE_STORAGE_KEY, rawJson);

  // Session 2 (simulated browser reload / reopening story)
  const host2 = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const s2 = host2.getState();
  assert.equal(s2.compiled.id, 'maid_rpg', 'Should restore maid_rpg ruleset on reload');
  const restoredActor = s2.store.actors[s2.store.activeActorId];
  assert.equal(restoredActor.name, 'Yugami');
  assert.equal(restoredActor.res.stress, 7);
  assert.deepEqual(restoredActor.archetypes, savedStore.actors[savedStore.activeActorId].archetypes);
  assert.equal(s2.store.stage.name, 'Moonlight Manor');

  // Verify user Memory & AN preserved verbatim alongside managed blocks
  const memText = await mock.api.v1.memory.get();
  const anText = await mock.api.v1.an.get();
  assert.ok(memText.startsWith('User Lore: Welcome to the Grand Estate.'));
  assert.ok(memText.includes(MEMORY_BLOCK_START));
  assert.ok(memText.includes('Character: Yugami'));
  assert.ok(memText.includes('Moonlight Manor'));
  assert.ok(anText.startsWith('Style: Lighthearted anime comedy.'));
  assert.ok(anText.includes(AN_BLOCK_START));
});

test('memory cleanup: no duplicate Powers/Weapons, omits Lv.1 and Role: maid, clean Mansion header, labeled Colors, compact Aptitudes, and legacy age migration', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { runChargen } = await loadSrc('engine/chargen.ts');
  const { generateStage, setStageName } = await loadSrc('engine/stage.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const store = createInitialStore(loaded.compiled, { actorName: 'Makoto' });
  await runChargen(loaded.compiled, store, store.activeActorId, { role: 'maid', rng: createRng(17) });
  await generateStage(loaded.compiled, store, { rng: createRng(18) });
  setStageName(store, 'The Mansion');

  // Inject legacy Master with "(Age d66)" archetype and no rolled age
  const master = createInitialActor(loaded.compiled, 'master_legacy', 'Sir James', { role: 'master', seed: 19 });
  master.archetypes = ['Aristocrat (Age d66)'];
  master.archetypeLevels = { 'Aristocrat (Age d66)': 1 };
  master.flags.powers = ['Renown', 'Military Might'];
  master.flags.stressExplosion = 'Mischief';
  delete master.flags.age;
  delete store.actors[store.activeActorId].flags.age;
  store.actors[master.id] = master;

  const raw = serializeStoreForStorage(store);
  const migrated = deserializeStoreFromStorage(loaded.compiled, raw);
  assert.ok(migrated);

  const migMaster = migrated.actors.master_legacy;
  assert.deepEqual(migMaster.archetypes, ['Aristocrat']);
  assert.equal(migMaster.archetypeLevels.Aristocrat, 1);
  assert.equal(migMaster.archetypeLevels['Aristocrat (Age d66)'], undefined);
  assert.ok(typeof migMaster.flags.age === 'number');
  assert.ok(Math.floor(migMaster.flags.age / 10) >= 1 && Math.floor(migMaster.flags.age / 10) <= 6);
  assert.ok(migMaster.flags.age % 10 >= 1 && migMaster.flags.age % 10 <= 6);

  const migMaid = migrated.actors[migrated.activeActorId];
  assert.ok(typeof migMaid.flags.age === 'number' && migMaid.flags.age >= 16 && migMaid.flags.age <= 26);

  const mem = buildMemoryBlock(loaded.compiled, migrated);
  assert.ok(!mem.includes('(Age d66)'), `Legacy (Age d66) leaked into Memory: ${mem}`);
  assert.ok(mem.includes(`Aristocrat, Age ${migMaster.flags.age}`), `Master age missing in storyteller prompt: ${mem}`);
  assert.ok(!mem.includes('Lv.1'), `Maid RPG Memory should omit Lv.1: ${mem}`);
  assert.ok(!mem.includes('Role: maid'), `Maid RPG Memory should omit redundant Role: maid: ${mem}`);
  assert.ok(!mem.includes('in-tabletop rules'), `genreCue should omit meta tag: ${mem}`);
  assert.ok(!mem.includes('[MaidRPG:') && !mem.includes('[System:'), `Pink-elephant box strings leaked into Memory: ${mem}`);
  assert.ok(!mem.includes('You are the GM'), `Chat-instruct GM framing leaked into Memory: ${mem}`);
  assert.ok(mem.includes('Narrative Direction:'), `Expected third-person narrative direction in Memory: ${mem}`);
  assert.ok(mem.includes('Power Sources: Renown, Military Might'), `Master should use Power Sources label: ${mem}`);
  assert.ok(mem.includes('Stress Meltdown: snaps into Mischief'), `Master stress meltdown should be clarified: ${mem}`);
  assert.equal((mem.match(/Powers:/g) || []).length, 1, 'Powers: should appear only once for Maid (Master uses Power Sources:)');
  assert.equal((mem.match(/Weapons:/g) || []).length, 1, 'Weapons: should appear only once');
  assert.ok(mem.includes('Colors: Eyes '), `Colors should be labeled: ${mem}`);
  assert.ok(mem.includes('Gear: standard maid uniform'), `Intact uniform should summarize cleanly: ${mem}`);
  assert.ok(!mem.includes('Underwear'), `Intact uniform should not mention Underwear in Memory: ${mem}`);
  assert.ok(mem.includes('(0-6 scale)'), `Stats should include explicit 0-6 scale note: ${mem}`);
  assert.ok(!mem.includes('Spirit:'), `Standalone Spirit line should be omitted from Memory: ${mem}`);
  assert.ok(!mem.includes('auto-fails'), `Tabletop auto-fail jargon should not appear in Memory: ${mem}`);
  assert.ok(mem.includes('Day 1 (daytime)'), `World period should read daytime: ${mem}`);
  assert.ok(mem.includes('The Mansion: '), `Stage header should not duplicate Mansion: ${mem}`);
  assert.ok(!mem.includes('Mansion (The Mansion)'), `Stage header duplicated Mansion: ${mem}`);
  assert.ok(!mem.includes('World=') && !mem.includes('Mood=') && !mem.includes('Special Facilities='), `Raw Key=Value stage syntax leaked: ${mem}`);
  assert.ok(mem.includes('Aptitudes: Athletics: '), `Benchmarks should be compacted onto one Aptitudes line: ${mem}`);

  // Verify positional 3-color appearance, non-glued weapon, Master Look, narrative hints, and Space weather label
  migMaster.traits = ['Handicapped', 'My Pace'];
  migMaid.traits = ['Criminal Tendencies: Otaku'];
  migMaid.flags.colors = ['Purple', 'Vermillion', 'Gold'];
  migMaid.flags.weapons = ['Wooden Sword/Staff'];
  migrated.stage.fields.world = 'Space';
  migrated.stage.fields.facilities = ['Traces of Memories', 'Perfect Shielding'];
  migrated.stateRev++;
  const memHard = buildMemoryBlock(loaded.compiled, migrated);
  assert.ok(
    memHard.includes('vermillion hair') && memHard.includes('purple eyes') && memHard.includes('gold-accented outfit'),
    `Expected positional colors: ${memHard}`
  );
  assert.ok(memHard.includes('holding a manga volume') && !memHard.includes('wielding a'), `Otaku should occupy held_item without duplicate wielding: ${memHard}`);
  // Without another held_item trait, Wooden Sword/Staff populates held_item cleanly
  migMaid.traits = [];
  migrated.stateRev++;
  const memWeapon = buildMemoryBlock(loaded.compiled, migrated);
  assert.ok(memWeapon.includes('favors a Wooden Sword/Staff in a fight') && !memWeapon.includes('wielding a'), `Weapon should not be glued to hand: ${memWeapon}`);
  migMaid.traits = ['Criminal Tendencies: Otaku'];
  migrated.stateRev++;
  assert.ok(memHard.includes('Look: ') && memHard.includes('mobility aid'), `Master appearance missing in Look: ${memHard}`);
  assert.ok(memHard.includes("unhurried, oblivious to others' rush"), `My Pace hint missing: ${memHard}`);
  assert.ok(memHard.includes('harmlessly obsessive fan'), `Criminal Tendencies: Otaku hint missing: ${memHard}`);
  assert.ok(memHard.includes('lingering memory-echo halls'), `Traces of Memories hint missing: ${memHard}`);
  assert.ok(memHard.includes('impenetrable protective shielding'), `Perfect Shielding hint missing: ${memHard}`);
  assert.ok(memHard.includes('Artificial sky: clear'), `Space world should use Artificial sky label: ${memHard}`);
  assert.ok(memHard.length <= (loaded.compiled.manifest.context.maxMemoryChars ?? 1800), `Memory exceeded budget: ${memHard.length}`);
});

test('System tab: double-confirm Clear All Data wipes manifest, characters, world, storage, and managed Memory/AN while preserving user notes', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const { collectUiNodes, VALID_NAISCRIPT_WIDGETS } = await import('./helpers/mockApi.mjs');
  const mock = createMockApi({
    categories: maidLb.categories,
    entries: maidLb.entries,
    memory: 'My Custom User Memory.',
    an: 'My Custom User AN.',
  });

  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { STORE_STORAGE_KEY } = await loadSrc('state/store.ts');
  const { MEMORY_BLOCK_START, AN_BLOCK_START } = await loadSrc('narrative/contextBuilder.ts');

  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastNodes = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);

  const initial = host.getState();
  assert.equal(initial.compiled.id, 'maid_rpg');
  initial.store.actors[initial.store.activeActorId].name = 'Sakuya';
  initial.store.stage.name = 'Scarlet Manor';
  initial.store.world.day = 5;
  initial.store.log.push('Previous action log');
  await host.persistStore();
  await host.syncMemoryAndAn();
  assert.ok(mock.state.storage.has(STORE_STORAGE_KEY));
  assert.ok(mock.state.memory.includes(MEMORY_BLOCK_START));
  assert.ok(mock.state.an.includes(AN_BLOCK_START));

  // Open System tab -> step 0 shows Clear All Data
  await getLastNodes().find((n) => n.type === 'button' && n.text === 'System').callback();
  let sysNodes = getLastNodes();
  assert.ok(sysNodes.length <= 120, `System tab step 0 exceeded 120 nodes: ${sysNodes.length}`);
  for (const n of sysNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(sysNodes.some((n) => n.type === 'button' && n.text === 'Clear All Data'));

  // Step 1 -> shows Confirm Clear (1/2) and Cancel
  await sysNodes.find((n) => n.type === 'button' && n.text === 'Clear All Data').callback();
  sysNodes = getLastNodes();
  assert.ok(sysNodes.length <= 120, `System tab step 1 exceeded 120 nodes: ${sysNodes.length}`);
  assert.ok(sysNodes.some((n) => n.type === 'button' && n.text === 'Confirm Clear (1/2)'));
  assert.ok(sysNodes.some((n) => n.type === 'button' && n.text === 'Cancel'));

  // Cancel resets back to step 0 without wiping data
  await sysNodes.find((n) => n.type === 'button' && n.text === 'Cancel').callback();
  assert.equal(host.getState().store.ui.clearDataConfirmStep, 0);
  assert.equal(host.getState().compiled.id, 'maid_rpg');
  assert.ok(mock.state.storage.has(STORE_STORAGE_KEY));

  // Step 1 -> switching tabs cancels confirmation
  await getLastNodes().find((n) => n.type === 'button' && n.text === 'Clear All Data').callback();
  assert.equal(host.getState().store.ui.clearDataConfirmStep, 1);
  await getLastNodes().find((n) => n.type === 'button' && n.text === 'Mansion').callback();
  assert.equal(host.getState().store.ui.clearDataConfirmStep, 0);
  await getLastNodes().find((n) => n.type === 'button' && n.text === 'System').callback();

  // Step 1 -> Step 2 -> Final Erase
  await getLastNodes().find((n) => n.type === 'button' && n.text === 'Clear All Data').callback();
  await getLastNodes().find((n) => n.type === 'button' && n.text === 'Confirm Clear (1/2)').callback();
  sysNodes = getLastNodes();
  assert.ok(sysNodes.length <= 120, `System tab step 2 exceeded 120 nodes: ${sysNodes.length}`);
  assert.ok(sysNodes.some((n) => n.type === 'button' && n.text === 'Yes, Erase All (2/2)'));

  await sysNodes.find((n) => n.type === 'button' && n.text === 'Yes, Erase All (2/2)').callback();

  const after = host.getState();
  assert.equal(mock.state.storage.has(STORE_STORAGE_KEY), false, 'storyStorage must be cleared');
  assert.notEqual(after.compiled.id, 'maid_rpg', 'Loaded Maid RPG manifest must be cleared back to default fallback');
  assert.equal(after.store.activeCategoryId, null);
  assert.equal(after.store.stage.name, '');
  assert.equal(after.store.world.day, 1);
  assert.equal(after.store.log.length, 0);
  assert.equal(Object.keys(after.store.actors).length, 1);
  assert.equal(after.store.ui.clearDataConfirmStep, 0);
  assert.ok(Array.isArray(after.store.availableManifests) && after.store.availableManifests.some((m) => m.id === 'maid_rpg'), 'Available manifests should stay discoverable');

  // Managed LitRPG blocks stripped while user text is preserved
  assert.equal(mock.state.memory.trim(), 'My Custom User Memory.');
  assert.equal(mock.state.an.trim(), 'My Custom User AN.');
});

test('storyEdit permission: auto-requests on load, shows recovery banner on deny, and syncs once allowed', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { MEMORY_BLOCK_START, AN_BLOCK_START } = await loadSrc('narrative/contextBuilder.ts');
  const { collectUiNodes } = await import('./helpers/mockApi.mjs');

  // Case 1: missing initially, user grants on prompt
  const allowMock = createMockApi({
    categories: maidLb.categories,
    entries: maidLb.entries,
    storyEditGranted: false,
    allowStoryEdit: true,
    enforceStoryEdit: true,
    memory: 'User Memory.',
    an: 'User AN.',
  });
  const allowHost = await registerInterpreterHost(allowMock.api);
  await allowMock.triggerHook('onScriptsLoaded');
  assert.equal(allowMock.permissionRequests.length, 1);
  assert.equal(allowMock.permissionRequests[0].perm, 'storyEdit');
  assert.ok(allowMock.state.memory.includes(MEMORY_BLOCK_START), 'Memory should be injected after grant');
  assert.ok(allowMock.state.an.includes(AN_BLOCK_START), 'AN should be injected after grant');
  assert.equal(allowHost.getState().store.ui.storyEditMissing, false);

  // Case 2: denied initially -> shows warning banner & Allow Memory/AN button; granting later recovers
  let allowLate = false;
  const denyMock = createMockApi({
    categories: maidLb.categories,
    entries: maidLb.entries,
    storyEditGranted: false,
    allowStoryEdit: () => allowLate,
    enforceStoryEdit: true,
    memory: 'User Memory.',
    an: 'User AN.',
  });

  const denyHost = await registerInterpreterHost(denyMock.api);
  await denyMock.triggerHook('onScriptsLoaded');
  assert.equal(denyHost.getState().store.ui.storyEditMissing, true);
  assert.equal(denyMock.state.memory, 'User Memory.');
  assert.equal(denyMock.state.an, 'User AN.');

  const nodes = collectUiNodes(denyMock.state.uiUpdates[denyMock.state.uiUpdates.length - 1][0]);
  const allowBtn = nodes.find((n) => n.type === 'button' && n.text === 'Allow Memory/AN');
  assert.ok(allowBtn, 'Expected Allow Memory/AN button in header when storyEdit is missing');

  // Now simulate user allowing the prompt and clicking Allow Memory/AN
  allowLate = true;
  await allowBtn.callback();
  assert.equal(denyHost.getState().store.ui.storyEditMissing, false);
  assert.ok(denyMock.state.memory.includes(MEMORY_BLOCK_START));
  assert.ok(denyMock.state.an.includes(AN_BLOCK_START));
});
