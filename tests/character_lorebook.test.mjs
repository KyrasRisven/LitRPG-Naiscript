import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE_LB_PATH = path.join(ROOT, 'lorebooks', 'tri_state_core.lorebook');
const FANTASY_LB_PATH = path.join(ROOT, 'lorebooks', 'tri_state_fantasy.lorebook');

function stripNovelAiComments(text) {
  return String(text || '')
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('## '))
    .join('\n')
    .trim();
}

async function loadCore() {
  const core = JSON.parse(fs.readFileSync(CORE_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: core.categories, entries: core.entries, supportDeleteEntry: true });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const loaded = await loadManifestFromLorebook(mock.api, {}, { selectedManifestId: 'tri_state_core' });
  assert.equal(loaded.ok, true, loaded.errors.join('; '));
  return { core, mock, loaded };
}

test('characterLorebook syncs actors into game-defined categories with ## system lines and pure AI prose', async () => {
  const { mock, loaded } = await loadCore();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { syncCharacterLorebookEntries, isCharacterEntry } = await loadSrc('host/characterLorebook.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Aldric', seed: 1, emptyActors: true });
  const pc = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Aldric',
      role: 'pc',
      playerControlled: true,
      axisValues: { roleTemplate: 'civilian', ageCurve: 'adult', size: 'medium', susceptibility: 'standard' },
      grantItems: ['everyday_top', 'everyday_bottom', 'travel_boots'],
    },
    { rng: createRng(10), commit: true, switchTo: true }
  ).actor;
  pc.flags.aiBehaviorHint = 'SHOULD NEVER LEAK FOR PLAYER';

  const alice = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Alice',
      role: 'npc',
      axisValues: { roleTemplate: 'civilian', ageCurve: 'teen', size: 'small', susceptibility: 'standard' },
    },
    { rng: createRng(20), commit: true, switchTo: false }
  ).actor;

  const sync = await syncCharacterLorebookEntries(mock.api, loaded.compiled, store);
  assert.equal(sync.ok, true);
  assert.equal(sync.fallbackToMemory, false);
  assert.equal(sync.syncedCount, 2);

  // Categories created lazily for Protagonists and NPCs
  const catNames = new Map(mock.state.categories.map((c) => [c.id, c.name]));
  const charEntries = mock.state.entries.filter((e) => isCharacterEntry(e));
  assert.equal(charEntries.length, 2);

  const aldricEntry = charEntries.find((e) => e.displayName === 'Aldric');
  const aliceEntry = charEntries.find((e) => e.displayName === 'Alice');
  assert.ok(aldricEntry && aliceEntry);
  assert.equal(catNames.get(aldricEntry.category), 'Protagonists');
  assert.equal(catNames.get(aliceEntry.category), 'NPCs');
  assert.equal(aldricEntry.enabled, true);
  assert.equal(aldricEntry.forceActivation, true);
  assert.deepEqual(aldricEntry.keys, ['Aldric']);

  // Every HTML delimiter & system line starts with '## '
  for (const entry of [aldricEntry, aliceEntry]) {
    const visibleProse = stripNovelAiComments(entry.text);
    assert.ok(visibleProse.length > 0, `Expected non-empty prose for ${entry.displayName}`);
    assert.ok(!visibleProse.includes('<!--'), `HTML delimiter leaked into AI prose:\n${visibleProse}`);
    assert.ok(!visibleProse.includes('-->'), `HTML delimiter leaked into AI prose:\n${visibleProse}`);
    assert.ok(!visibleProse.includes('Template:'), `Template leaked into AI prose:\n${visibleProse}`);
    assert.ok(!visibleProse.includes('Susceptibility:'), `Susceptibility leaked into AI prose:\n${visibleProse}`);
    assert.ok(!visibleProse.includes('Gear Tier:'), `Gear Tier leaked into AI prose:\n${visibleProse}`);
    assert.ok(!visibleProse.includes('"rulesetId"'), `JSON payload leaked into AI prose:\n${visibleProse}`);
    assert.ok(!visibleProse.includes('teen / youth'), `Raw teen / youth label leaked into AI prose:\n${visibleProse}`);
  }

  const aldricProse = stripNovelAiComments(aldricEntry.text);
  assert.ok(!aldricProse.includes('SHOULD NEVER LEAK FOR PLAYER'), 'Player aiBehaviorHint leaked into prose');
  assert.ok(aldricProse.includes('wearing a neat fitted top, tailored bottoms, and sturdy travel boots'), `Expected collapsed wearing prose, got:\n${aldricProse}`);
  assert.ok(aldricProse.includes('Aptitudes:'), `Expected Aptitudes in Character Lorebook prose, got:\n${aldricProse}`);

  const aliceProse = stripNovelAiComments(aliceEntry.text);
  assert.ok(aliceProse.includes('teenager'), `Expected clean teenager label, got:\n${aliceProse}`);
  assert.ok(aliceProse.includes('small-framed'), `Expected clean small-framed size label, got:\n${aliceProse}`);
  assert.ok(!aliceProse.includes('Stats:'), `Stats leaked into prose:\n${aliceProse}`);

  // Lean Memory block when character entries are synced
  store.stage.name = 'Current Scene';
  store.stage.fields = { venueType: 'public_venue', privacyLevel: 'semi_private', dressCode: 'casual' };
  const mem = buildMemoryBlock(loaded.compiled, store, { characterEntriesSynced: true });
  assert.ok(mem.includes('In Scene: Aldric (Protagonist), Alice'), `Expected lean In Scene line:\n${mem}`);
  assert.ok(mem.includes('Scene: busy public venue — partially sheltered, not fully private; casual attire.'), `Expected clean Scene line:\n${mem}`);
  assert.ok(!mem.includes('Scene (Current Scene)'), `Placeholder duplicated:\n${mem}`);
  assert.ok(!mem.includes('public_venue'), `Raw snake_case leaked:\n${mem}`);
  assert.ok(!mem.includes('semi_private'), `Raw snake_case leaked:\n${mem}`);
  assert.ok(!mem.includes('Template:'), `Template leaked into lean Memory:\n${mem}`);
  assert.ok(!mem.includes('Tone:'), `Duplicate Tone line should be gone:\n${mem}`);
  assert.ok(!mem.includes('Appearance:'), `Appearance should be deduped from lean Memory:\n${mem}`);
  assert.ok(!mem.includes('Gear: neatly dressed'), `Redundant Gear summary should be gone:\n${mem}`);

  // Fallback Memory (even when characterEntriesSynced is false) strips Features, Skills, Aptitudes, and "street (city street)"
  pc.archetypes = ['Courtier'];
  pc.skillState = { persuasion: { pts: 2 }, seduction: { pts: 1 } };
  store.stage.name = 'Narrow Back Alley';
  store.stage.fields = { venueType: 'street', privacyLevel: 'private', dressCode: 'casual' };
  const memFallback = buildMemoryBlock(loaded.compiled, store, { characterEntriesSynced: false });
  assert.ok(!memFallback.includes('Features:'), `Features should be omitted from Memory when characterLorebook is enabled:\n${memFallback}`);
  assert.ok(!memFallback.includes('Skills:'), `Skills should be omitted from Memory when characterLorebook is enabled:\n${memFallback}`);
  assert.ok(!memFallback.includes('Aptitudes:'), `Aptitudes should be omitted from Memory when characterLorebook is enabled:\n${memFallback}`);
  assert.ok(memFallback.includes('city street'), `Expected clean city street label:\n${memFallback}`);
  assert.ok(!memFallback.includes('street (city street)'), `Redundant enum clarification leaked:\n${memFallback}`);

  // Verify Aptitudes, Abilities, and Skilled in appear in Character Lorebook prose
  await syncCharacterLorebookEntries(mock.api, loaded.compiled, store);
  const aldricUpdated = mock.state.entries.find((e) => e.id === aldricEntry.id);
  const aldricUpdatedProse = stripNovelAiComments(aldricUpdated.text);
  assert.ok(aldricUpdatedProse.includes('Abilities:'), `Expected Abilities in Character Lorebook prose:\n${aldricUpdatedProse}`);
  assert.ok(aldricUpdatedProse.includes('Skilled in Persuasion and Seduction'), `Expected Skilled in line:\n${aldricUpdatedProse}`);
  assert.ok(aldricUpdatedProse.includes('Aptitudes:'), `Expected Aptitudes line:\n${aldricUpdatedProse}`);

  // Toggling Alice offstage disables forceActivation while keeping keyword activation
  alice.inScene = false;
  await syncCharacterLorebookEntries(mock.api, loaded.compiled, store);
  const aliceAfter = mock.state.entries.find((e) => e.id === aliceEntry.id);
  assert.equal(aliceAfter.forceActivation, false);
  assert.equal(aliceAfter.enabled, true);
  assert.deepEqual(aliceAfter.keys, ['Alice']);
});

test('characterLorebook preserves user notes, moves category on role change, hydrates on reload, and cleans orphans', async () => {
  const { mock, loaded } = await loadCore();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const {
    syncCharacterLorebookEntries,
    hydrateActorsFromLorebook,
    clearManagedCharacterEntries,
  } = await loadSrc('host/characterLorebook.ts');
  const { createInitialActor } = await loadSrc('state/store.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Sera', emptyActors: true });
  const sera = createInitialActor(loaded.compiled, 'npc_sera', 'Sera', { role: 'npc', seed: 3 });
  store.actors[sera.id] = sera;
  store.activeActorId = sera.id;

  await syncCharacterLorebookEntries(mock.api, loaded.compiled, store);
  const entryId = store.actorLorebookIds[sera.id];
  const entry = mock.state.entries.find((e) => e.id === entryId);
  entry.text = `User Backstory: Sera grew up near the harbor.\n\n${entry.text}`;

  // Move Sera from NPC -> Companion and rename
  sera.role = 'companion';
  sera.name = 'Sera Vale';
  await syncCharacterLorebookEntries(mock.api, loaded.compiled, store);

  const updated = mock.state.entries.find((e) => e.id === entryId);
  assert.equal(updated.displayName, 'Sera Vale');
  assert.ok(updated.text.startsWith('User Backstory: Sera grew up near the harbor.'));
  const compCat = mock.state.categories.find((c) => c.id === updated.category);
  assert.equal(compCat.name, 'Companions');
  assert.deepEqual(updated.keys, ['Sera Vale', 'Sera']);

  // Hydrate into a fresh empty store from Lorebook
  const freshStore = createInitialStore(loaded.compiled, { emptyActors: true });
  const hyd = await hydrateActorsFromLorebook(mock.api, loaded.compiled, freshStore);
  assert.equal(hyd.imported, 1);
  assert.ok(freshStore.actors[sera.id]);
  assert.equal(freshStore.actors[sera.id].name, 'Sera Vale');
  assert.equal(freshStore.actors[sera.id].role, 'companion');

  // Clear preserves user-written backstory while stripping managed block & disabling
  await clearManagedCharacterEntries(mock.api, loaded.compiled, freshStore);
  const afterClear = mock.state.entries.find((e) => e.id === entryId);
  assert.ok(afterClear, 'Entry with user backstory should not be deleted');
  assert.equal(afterClear.text, 'User Backstory: Sera grew up near the harbor.');
  assert.equal(afterClear.enabled, false);
  assert.equal(afterClear.forceActivation, false);
});

test('Tri-State Fantasy overrides creature category via extends and keeps fallback when Lorebook writes are unavailable', async () => {
  const core = JSON.parse(fs.readFileSync(CORE_LB_PATH, 'utf8'));
  const fantasy = JSON.parse(fs.readFileSync(FANTASY_LB_PATH, 'utf8'));
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
    supportDeleteEntry: true,
  });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const loaded = await loadManifestFromLorebook(mock.api, {}, { selectedManifestId: 'tri_state_fantasy' });
  assert.equal(loaded.ok, true);

  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { syncCharacterLorebookEntries, resolveActorCategoryDef } = await loadSrc('host/characterLorebook.ts');

  const store = createInitialStore(loaded.compiled, { emptyActors: true });
  const drake = createInitialActor(loaded.compiled, 'cr_1', 'Cinderwing', { role: 'creature', seed: 9 });
  store.actors[drake.id] = drake;
  store.activeActorId = drake.id;

  const catDef = resolveActorCategoryDef(loaded.compiled, store, drake);
  assert.equal(catDef.name, 'Bestiary & Creatures');

  // Fallback when createEntry/updateEntry are missing
  const readOnlyApi = { v1: { lorebook: { entries: async () => [] } } };
  const roRes = await syncCharacterLorebookEntries(readOnlyApi, loaded.compiled, store);
  assert.equal(roRes.ok, false);
  assert.equal(roRes.fallbackToMemory, true);
});

test('Live host requests lorebookEdit, handles object createCategory/createEntry returns, and shows Allow Lorebook banner when denied', async () => {
  const core = JSON.parse(fs.readFileSync(CORE_LB_PATH, 'utf8'));
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { isCharacterEntry } = await loadSrc('host/characterLorebook.ts');

  // 1. Live NovelAI-like API returning objects from createCategory / createEntry
  const mockObj = createMockApi({
    categories: core.categories,
    entries: core.entries,
    lorebookEditGranted: false,
    allowLorebookEdit: true,
    enforceLorebookEdit: true,
    createCategoryReturnsObject: true,
    createEntryReturnsObject: true,
  });
  const hostObj = await registerInterpreterHost(mockObj.api);
  await mockObj.triggerHook('onScriptsLoaded');
  assert.ok(mockObj.permissionRequests.some((r) => r.perm === 'lorebookEdit'), 'Expected lorebookEdit permission request');
  const charEntries = mockObj.state.entries.filter((e) => isCharacterEntry(e));
  assert.equal(charEntries.length, 1);
  assert.notEqual(charEntries[0].category, '[object Object]', 'Category ID must be extracted from object response');
  assert.notEqual(hostObj.getState().store.actorLorebookIds[hostObj.getState().store.activeActorId], '[object Object]');
  assert.ok(mockObj.state.memory.includes('In Scene:'), `Expected lean deduped Memory:\n${mockObj.state.memory}`);
  assert.ok(!mockObj.state.memory.includes('Aptitudes:'), `Aptitudes should live in Character Lorebook:\n${mockObj.state.memory}`);

  // 2. Denied lorebookEdit shows Allow Lorebook banner within 120 nodes, and re-requests on click
  let allowNow = false;
  const mockDeny = createMockApi({
    categories: core.categories,
    entries: core.entries,
    lorebookEditGranted: false,
    allowLorebookEdit: () => allowNow,
    enforceLorebookEdit: true,
    createCategoryReturnsObject: true,
  });
  const hostDeny = await registerInterpreterHost(mockDeny.api);
  await mockDeny.triggerHook('onScriptsLoaded');
  assert.equal(hostDeny.getState().store.ui.lorebookEditMissing, true);
  const panel = mockDeny.state.uiUpdates.at(-1)[0];
  const nodes = collectUiNodes(panel);
  assert.ok(nodes.length <= 120, `Banner exceeded 120 nodes: ${nodes.length}`);
  for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
  const allowBtn = nodes.find((n) => n.type === 'button' && n.text === 'Allow Lorebook');
  assert.ok(allowBtn, 'Expected Allow Lorebook button when lorebookEdit is denied');

  allowNow = true;
  await allowBtn.callback();
  assert.equal(hostDeny.getState().store.ui.lorebookEditMissing, false);
  assert.equal(mockDeny.state.entries.filter((e) => isCharacterEntry(e)).length, 1);
});
