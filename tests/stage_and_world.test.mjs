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

test('Stage & World: Maid RPG Mansion generation, encounters, Stress decay guards, weather, and Memory', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook, createLorebookShardReader } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { generateStage, rollStageEncounter } = await loadSrc('engine/stage.ts');
  const { advanceTimeMinutes, rollWorldWeather } = await loadSrc('engine/timeAndSafety.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Errors: ${loaded.errors.join('; ')}`);
  const store = createInitialStore(loaded.compiled, { actorName: 'Sakuya' });
  const readShard = createLorebookShardReader(mock.api, loaded.activeCategoryId);

  // Generate Mansion
  const gen = await generateStage(loaded.compiled, store, { readShard, rng: createRng(77) });
  assert.equal(gen.ok, true);
  assert.ok(store.stage.fields.world);
  assert.ok(store.stage.fields.mood);
  assert.ok(store.stage.fields.appearance);
  assert.equal(store.stage.fields.colors.length, 2);
  assert.equal(store.stage.fields.facilities.length, 2);
  assert.equal(store.stage.encounterTable.length, 6);
  assert.equal(store.stage.encounterTable[5].label, 'Master');

  // Encounter roll
  const enc = rollStageEncounter(loaded.compiled, store, { rng: createRng(88) });
  assert.equal(enc.ok, true);
  assert.ok(enc.roll >= 1 && enc.roll <= 6);
  assert.match(store.ui.primedCue, /^Encounter \[\d+\]: /);

  // Weather shard via World Handler
  const w = await rollWorldWeather(loaded.compiled, store, { readShard, rng: createRng(99) });
  assert.equal(w.ok, true);
  assert.equal(store.world.weather, w.weather);

  // Stress decay works for regular Maid and clears stress_explosion at 0
  const actor = store.actors[store.activeActorId];
  actor.role = 'maid';
  actor.res.stress = 8;
  actor.conditions.push({ key: 'stress_explosion' });
  store.stateRev++;
  advanceTimeMinutes(loaded.compiled, store, 10, { rng: createRng(10) });
  assert.equal(actor.res.stress, 0);
  assert.ok(!actor.conditions.some((c) => c.key === 'stress_explosion'));

  // Stress decay blocked for Butler
  actor.role = 'butler';
  actor.res.stress = 12;
  store.stateRev++;
  advanceTimeMinutes(loaded.compiled, store, 10, { rng: createRng(11) });
  assert.equal(actor.res.stress, 12);

  // Stress decay blocked for Maid during Master Stress Explosion
  actor.role = 'maid';
  store.world.vars.masterInExplosion = true;
  store.stateRev++;
  advanceTimeMinutes(loaded.compiled, store, 10, { rng: createRng(12) });
  assert.equal(actor.res.stress, 12);

  // Slash commands
  await runSlashCommand(loaded.compiled, store, '/world set masterInExplosion false');
  assert.equal(store.world.vars.masterInExplosion, false);
  const ev = await runSlashCommand(loaded.compiled, store, '/event', { readShard, rng: createRng(13) });
  assert.equal(ev.ok, true);
  assert.match(store.ui.primedCue, /^RANDOM EVENT: \[\d+\] /);

  // Memory includes Mansion & World in natural prose
  const mem = buildMemoryBlock(loaded.compiled, store);
  assert.ok(mem.includes('Mansion'));
  assert.ok(mem.includes(`${store.stage.fields.world} world`), `Expected natural world prose: ${mem}`);
  assert.ok(mem.includes(`${store.stage.fields.mood} mood`), `Expected natural mood prose: ${mem}`);
  assert.ok(!mem.includes('World=') && !mem.includes('Mood=') && !mem.includes('Appearance=') && !mem.includes('Special Facilities='), `Raw Key=Value stage syntax leaked: ${mem}`);
  assert.ok(mem.includes('World: Day'));

  // Play tab budget
  store.ui.activeTab = 'play';
  const panel = renderSidebarPanel(loaded.compiled, store, {});
  const nodes = collectUiNodes(panel);
  assert.ok(nodes.length <= 120, `Maid Play tab exceeded 120 nodes: ${nodes.length}`);
  for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
});

test('Stage & World: D&D 5.5 Location exposes lighting/terrain to AN, biome/features to Memory, preserves World across swaps', async () => {
  const lb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { generateStage } = await loadSrc('engine/stage.ts');
  const { buildAuthorNoteBlock, buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Errors: ${loaded.errors.join('; ')}`);
  const store = createInitialStore(loaded.compiled, { actorName: 'Eldrin' });

  const gen = await generateStage(loaded.compiled, store, { rng: createRng(21) });
  assert.equal(gen.ok, true);
  assert.ok(store.stage.fields.biome);
  assert.ok(store.stage.fields.lighting);
  assert.ok(store.stage.fields.terrain);
  assert.equal(store.stage.fields.features.length, 2);

  // Advance World time & weather
  const tRes = await runSlashCommand(loaded.compiled, store, '/time +1h', { rng: createRng(22) });
  assert.equal(tRes.ok, true);
  const wRes = await runSlashCommand(loaded.compiled, store, '/weather', { rng: createRng(23) });
  assert.equal(wRes.ok, true);
  const savedMinutes = store.world.timeMinutes;
  const savedWeather = store.world.weather;

  // Swap Location via slash commands — World stays continuous
  await runSlashCommand(loaded.compiled, store, '/stage name "Spider Vault"');
  await runSlashCommand(loaded.compiled, store, '/stage set biome Underdark');
  await runSlashCommand(loaded.compiled, store, '/stage set lighting Darkness');
  assert.equal(store.stage.name, 'Spider Vault');
  assert.equal(store.stage.fields.biome, 'Underdark');
  assert.equal(store.world.timeMinutes, savedMinutes);
  assert.equal(store.world.weather, savedWeather);

  // AN gets lighting/terrain; Memory gets biome/features & World
  const an = buildAuthorNoteBlock(loaded.compiled, store);
  const mem = buildMemoryBlock(loaded.compiled, store);
  assert.ok(an.includes('Lighting: Darkness'));
  assert.ok(an.includes('Terrain:'));
  assert.ok(mem.includes('Spider Vault'));
  assert.ok(mem.includes('Underdark environment'), `Expected natural biome prose: ${mem}`);
  assert.ok(!mem.includes('Biome='), `Raw Biome= syntax leaked: ${mem}`);
  assert.ok(mem.includes('World: Day'));

  // Play tab budget
  store.ui.activeTab = 'play';
  const panel = renderSidebarPanel(loaded.compiled, store, {});
  const nodes = collectUiNodes(panel);
  assert.ok(nodes.length <= 120, `D&D Play tab exceeded 120 nodes: ${nodes.length}`);
  for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
});
