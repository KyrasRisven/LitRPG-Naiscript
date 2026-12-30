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
  assert.ok(maidMem.includes('Traits:'));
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
  assert.ok(dndMem.includes('Traits: Magic Initiate (Wizard)'));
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
  const once = mergeManagedContextBlock(userNotes, 'Character: Lyra\nStats: STR 10', MEMORY_BLOCK_START, MEMORY_BLOCK_END);
  assert.ok(once.startsWith(userNotes));
  assert.ok(once.includes(MEMORY_BLOCK_START) && once.includes(MEMORY_BLOCK_END));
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
  assert.ok(memHard.includes('purple eyes, vermillion hair, gold-accented outfit'), `Expected positional colors: ${memHard}`);
  assert.ok(memHard.includes('favors a Wooden Sword/Staff in a fight') && !memHard.includes('wielding a'), `Weapon should not be glued to hand: ${memHard}`);
  assert.ok(memHard.includes('Look: ') && memHard.includes('mobility aid'), `Master appearance missing in Look: ${memHard}`);
  assert.ok(memHard.includes("unhurried, oblivious to others' rush"), `My Pace hint missing: ${memHard}`);
  assert.ok(memHard.includes('harmlessly obsessive fan'), `Criminal Tendencies: Otaku hint missing: ${memHard}`);
  assert.ok(memHard.includes('lingering memory-echo halls'), `Traces of Memories hint missing: ${memHard}`);
  assert.ok(memHard.includes('impenetrable protective shielding'), `Perfect Shielding hint missing: ${memHard}`);
  assert.ok(memHard.includes('Artificial sky: clear'), `Space world should use Artificial sky label: ${memHard}`);
  assert.ok(memHard.length <= (loaded.compiled.manifest.context.maxMemoryChars ?? 1800), `Memory exceeded budget: ${memHard.length}`);
});
