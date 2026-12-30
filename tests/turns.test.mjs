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

test('turns: Maid RPG role_order rotation, Player vs AI Author Note cues, condition ticks, round time advance, and persistence', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { applyCondition } = await loadSrc('engine/timeAndSafety.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const compiled = (await loadManifestFromLorebook(mock.api, {})).compiled;
  const store = createInitialStore(compiled, { actorName: 'Makoto', seed: 10 });
  const makoto = store.actors[store.activeActorId];
  makoto.role = 'maid';
  await runSlashCommand(compiled, store, '/player on');

  const master = createInitialActor(compiled, 'master_1', 'Sir James', { role: 'master', seed: 11 });
  const akane = createInitialActor(compiled, 'maid_2', 'Akane', { role: 'maid', seed: 12 });
  store.actors[master.id] = master;
  store.actors[akane.id] = akane;

  // Before starting turns, Play tab shows Start Turns button
  store.ui.activeTab = 'play';
  const preNodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(preNodes.some((n) => n.type === 'button' && n.text === 'Start Turns'));

  // Start role_order turns: Makoto (Player Maid) -> Akane (AI Maid) -> Sir James (AI Master)
  const startRes = await runSlashCommand(compiled, store, '/turn start', { rng: createRng(13) });
  assert.equal(startRes.ok, true);
  assert.deepEqual(store.turns.order.map((e) => e.actorId), [makoto.id, akane.id, master.id]);
  assert.equal(store.activeActorId, makoto.id);
  assert.equal(store.turns.round, 1);

  // Author's Note reflects Player-Controlled turn without leaking behavior hints
  const an1 = buildAuthorNoteBlock(compiled, store);
  assert.ok(an1.includes('Current Turn (Round 1): Makoto (Player-Controlled Maid)'), `Unexpected AN:\n${an1}`);
  assert.ok(an1.includes('Next: Akane'));

  // Add a 1-turn condition on Makoto -> should expire when Makoto's turn ends
  applyCondition(compiled, store, makoto.id, 'seduced', { duration: 1, unit: 'turns' });
  assert.ok(makoto.conditions.some((c) => c.key === 'seduced'));

  const n1 = await runSlashCommand(compiled, store, '/next', { rng: createRng(14) });
  assert.equal(n1.ok, true);
  assert.equal(store.activeActorId, akane.id);
  assert.ok(!makoto.conditions.some((c) => c.key === 'seduced'), '1-turn condition should expire after ending turn');

  // Author's Note reflects AI-Controlled turn with Akane's behavior hint
  const an2 = buildAuthorNoteBlock(compiled, store);
  assert.ok(an2.includes('Current Turn (Round 1): Akane (AI-Controlled Maid)'), `Unexpected AN:\n${an2}`);
  assert.ok(an2.includes(akane.flags.aiBehaviorHint), `Missing AI behavior hint in AN:\n${an2}`);

  // Persistence preserves active turn tracker
  const restored = deserializeStoreFromStorage(compiled, serializeStoreForStorage(store));
  assert.equal(restored.turns.active, true);
  assert.equal(restored.turns.round, 1);
  assert.equal(restored.turns.index, 1);
  assert.equal(restored.turns.order.length, 3);

  // Advance through Sir James -> wraps to Round 2 (+1 minute)
  await runSlashCommand(compiled, store, '/next', { rng: createRng(15) });
  assert.equal(store.activeActorId, master.id);
  const startMinutes = store.world.timeMinutes;
  const wrap = await runSlashCommand(compiled, store, '/turn next', { rng: createRng(16) });
  assert.equal(wrap.ok, true);
  assert.equal(store.turns.round, 2);
  assert.equal(store.activeActorId, makoto.id);
  assert.equal(store.world.timeMinutes, startMinutes + 1, 'Wrapping round in Maid RPG should advance 1 game minute');

  // Play tab stays within 120 nodes with active turn tracker
  const activeNodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(activeNodes.length <= 120, `Play tab with turns exceeded 120 nodes: ${activeNodes.length}`);
  for (const n of activeNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(activeNodes.some((n) => n.type === 'button' && n.text === 'Next Turn'));
  assert.ok(activeNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Auto: ')));
  assert.ok(activeNodes.some((n) => n.type === 'button' && n.text === 'End'));
});

test('turns: autoAdvance advances turn on onGenerationEnd and D&D 5.5 supports /init rolled initiative', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createInitialActor } = await loadSrc('state/store.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();
  const a1 = store.activeActorId;
  const a2 = createInitialActor(compiled, 'maid_2', 'Hizumi', { role: 'maid', seed: 20 });
  store.actors[a2.id] = a2;

  await runSlashCommand(compiled, store, '/turn start', { rng: createRng(21) });
  await runSlashCommand(compiled, store, '/turn auto on');
  assert.equal(store.turns.autoAdvance, true);
  assert.equal(store.activeActorId, a1);

  await mock.triggerHook('onGenerationEnd');
  assert.equal(store.activeActorId, a2.id, 'onGenerationEnd should auto-advance turn when autoAdvance is ON');

  // D&D 5.5 rolled initiative
  const dndLb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const dndMock = createMockApi({ categories: dndLb.categories, entries: dndLb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const dndCompiled = (await loadManifestFromLorebook(dndMock.api, {})).compiled;
  const dStore = createInitialStore(dndCompiled, { actorName: 'Eldrin', seed: 30 });
  const goblin = createInitialActor(dndCompiled, 'npc_1', 'Goblin', { role: 'npc', seed: 31 });
  dStore.actors[goblin.id] = goblin;

  const initRes = await runSlashCommand(dndCompiled, dStore, '/init', { rng: createRng(32) });
  assert.equal(initRes.ok, true);
  assert.equal(dStore.turns.mode, 'roll');
  assert.ok(dStore.turns.order[0].init >= dStore.turns.order[1].init, 'Initiative order must be descending');

  // /turn set and /turn end
  const jumpRes = await runSlashCommand(dndCompiled, dStore, '/turn set Goblin');
  assert.equal(jumpRes.ok, true);
  assert.equal(dStore.activeActorId, goblin.id);

  const endRes = await runSlashCommand(dndCompiled, dStore, '/turn end');
  assert.equal(endRes.ok, true);
  assert.equal(dStore.turns.active, false);
});
