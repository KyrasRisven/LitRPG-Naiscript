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
