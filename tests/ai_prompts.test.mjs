import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi } from './helpers/mockApi.mjs';
import { DND55_MANIFEST } from './helpers/fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');
const DND_LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');

test('aiPrompts: Maid RPG roleplays as the Master with live traits, powers, and explosion', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { resolveAiPrompt } = await loadSrc('narrative/prompts.ts');
  const { buildMemoryBlock, buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { buildObserverPrompt } = await loadSrc('narrative/observer.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Errors: ${loaded.errors.join('; ')}`);
  const store = createInitialStore(loaded.compiled, { actorName: 'Hizumi' });
  store.actors[store.activeActorId].role = 'maid';

  // Before a Master exists: fallbacks render cleanly without unresolved {{tokens}}
  const preStory = resolveAiPrompt(loaded.compiled, store, 'storyteller');
  assert.equal(preStory.found, true);
  assert.match(preStory.systemPrompt, /an eccentric Mansion Master/i);
  assert.doesNotMatch(preStory.systemPrompt, /\{\{/);

  // Add a Master actor with traits, archetype, powers, and stressExplosion
  const master = createInitialActor(loaded.compiled, 'master_1', 'Nejiri', { role: 'master' });
  master.archetypes = ['Aristocrat'];
  master.traits = ['Cross-Dresser', 'Vampire'];
  master.flags.powers = ['Magical Power', 'Assets'];
  master.flags.stressExplosion = 'Binge';
  store.actors.master_1 = master;
  store.stage.name = 'Nightmare Manor';
  store.stage.fields.world = 'Fantasy';
  store.stage.fields.mood = 'Dark';
  store.stage.fields.appearance = 'Castle';
  store.stateRev++;

  const mem = buildMemoryBlock(loaded.compiled, store);
  assert.ok(mem.includes('Nejiri'), `Memory missing Master name: ${mem}`);
  assert.ok(mem.includes('Cross-Dresser, Vampire'), `Memory missing Master traits: ${mem}`);
  assert.ok(mem.includes('Aristocrat'), `Memory missing Master archetype: ${mem}`);
  assert.ok(mem.includes('Magical Power, Assets'), `Memory missing Master powers: ${mem}`);
  assert.ok(mem.includes('Binge'), `Memory missing Master explosion: ${mem}`);
  assert.ok(mem.includes('Fantasy') && mem.includes('Dark'), `Memory missing stage world/mood: ${mem}`);
  assert.doesNotMatch(mem, /\{\{/);

  const an = buildAuthorNoteBlock(loaded.compiled, store);
  assert.ok(an.includes('Nejiri') && an.includes('Cross-Dresser, Vampire') && an.includes('Binge'), `AN missing Master info: ${an}`);

  const obs = buildObserverPrompt(loaded.compiled, store, '', 'Hizumi spills the tea.');
  assert.ok(obs.systemPrompt.includes('strict JSON state-delta observer'));
  assert.ok(obs.systemPrompt.includes('Maid RPG Rules: The Master never receives Favor.'));

  const ev = resolveAiPrompt(loaded.compiled, store, 'event_narrator', { vars: { event: 'A UFO lands' } });
  assert.ok(ev.systemPrompt.includes('A UFO lands') && ev.systemPrompt.includes('Nightmare Manor') && ev.systemPrompt.includes('Nejiri'));
  assert.doesNotMatch(ev.systemPrompt, /\{\{/);

  const bio = resolveAiPrompt(loaded.compiled, store, 'chargen_bio');
  assert.equal(bio.found, true);
  assert.doesNotMatch(bio.systemPrompt, /\{\{/);

  const listCmd = await runSlashCommand(loaded.compiled, store, '/prompt');
  assert.equal(listCmd.ok, true);
  assert.ok(listCmd.message.includes('storyteller') && listCmd.message.includes('event_narrator'));
  const showCmd = await runSlashCommand(loaded.compiled, store, '/prompt storyteller');
  assert.equal(showCmd.ok, true);
  assert.ok(showCmd.message.includes('Nejiri'));
});

test('aiPrompts: D&D 5.5 prompts, overlay merge, replace mode, when guard, and validator', async () => {
  const lb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildMemoryBlock, buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { buildObserverPrompt } = await loadSrc('narrative/observer.ts');
  const { resolveAiPrompt } = await loadSrc('narrative/prompts.ts');
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Errors: ${loaded.errors.join('; ')}`);
  const store = createInitialStore(loaded.compiled, { actorName: 'Eldrin' });
  store.actors[store.activeActorId].archetypes = ['Wizard'];
  store.stage.name = 'Crypt of Ash';
  store.stage.fields.biome = 'Dungeon';
  store.stage.fields.lighting = 'Darkness';
  store.stateRev++;

  const mem = buildMemoryBlock(loaded.compiled, store);
  assert.ok(mem.includes('Dungeon Master') && mem.includes('Eldrin') && mem.includes('Crypt of Ash'));
  const an = buildAuthorNoteBlock(loaded.compiled, store);
  assert.ok(an.includes('Darkness'));

  // Overlay replace mode on observer preserves base storyteller prompt
  const overlay = {
    ...DND55_MANIFEST,
    id: 'dnd_custom_prompts',
    extends: 'dnd55_srd',
    aiPrompts: {
      observer: { systemPrompt: 'CUSTOM OBSERVER ONLY', mode: 'replace' },
      guarded: { systemPrompt: 'LOW HP PANIC', when: 'res.hp <= 5' },
    },
  };
  const compiledOv = compileRuleset(overlay, { registry: { dnd55_srd: loaded.compiled.manifest } });
  const ovStore = createInitialStore(compiledOv, { actorName: 'Vex' });
  assert.equal(resolveAiPrompt(compiledOv, ovStore, 'storyteller').found, true);
  assert.equal(buildObserverPrompt(compiledOv, ovStore, '', 'hit').systemPrompt, 'CUSTOM OBSERVER ONLY');
  assert.equal(resolveAiPrompt(compiledOv, ovStore, 'guarded').found, false);
  ovStore.actors[ovStore.activeActorId].res.hp = 3;
  ovStore.stateRev++;
  assert.equal(resolveAiPrompt(compiledOv, ovStore, 'guarded').systemPrompt, 'LOW HP PANIC');

  // Validator catches invalid AST in aiPrompts.*.when
  const bad = {
    ...DND55_MANIFEST,
    aiPrompts: { broken: { systemPrompt: 'hi', when: '1 + * 2' } },
  };
  const report = validateManifest(bad);
  assert.equal(report.ok, false);
  assert.ok(report.errors.some((e) => e.includes('aiPrompts.broken.when')));
});

test('AI Master upgrades: Favorite Maid Type, no self-addressing AN, staff standing, Master Crisis AN, and post-gen Observer pass', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const { collectUiNodes, VALID_NAISCRIPT_WIDGETS } = await import('./helpers/mockApi.mjs');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createInitialActor } = await loadSrc('state/store.ts');
  const { buildMemoryBlock, buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { unequipItem } = await loadSrc('engine/bodyGear.ts');

  const mock = createMockApi({
    categories: lb.categories,
    entries: lb.entries,
    document: 'Sir James beamed as Makoto served flawless tea, while Akane knocked over a vase in embarrassment.',
    onGenerate: async () => ({
      choices: [{
        message: {
          content: '```json\n{"actorDeltas":{"Makoto":{"favor":99},"Akane":{"favor":-4,"stress":6}},"intent":null,"extras":{}}\n```',
        },
      }],
    }),
  });

  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();

  const makoto = store.actors[store.activeActorId];
  makoto.name = 'Makoto';
  makoto.role = 'maid';
  makoto.res.favor = 10;
  makoto.res.stress = 2;

  const master = createInitialActor(compiled, 'master_1', 'Sir James', { role: 'master', seed: 10 });
  master.flags.favoriteMaidType = 'Pure';
  master.flags.stressExplosion = 'Mischief';
  store.actors[master.id] = master;

  const akane = createInitialActor(compiled, 'maid_2', 'Akane', { role: 'maid', seed: 11 });
  akane.res.favor = 2;
  akane.res.stress = 16;
  store.actors[akane.id] = akane;
  unequipItem(compiled, store, akane.id, 'headdress');

  // 1. On Maid's turn, Memory includes Master's Favorite Maid Type
  const maidMem = buildMemoryBlock(compiled, store);
  assert.ok(maidMem.includes('Favorite Maid Type: Pure'), `Missing Favorite Maid Type in Memory:\n${maidMem}`);

  // 2. When Master is exploding, Maid's AN shows Master Crisis
  store.world.vars.masterInExplosion = true;
  const maidAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(maidAn.includes('Sir James') && maidAn.includes('responding directly to Makoto'));
  assert.ok(maidAn.includes('Master Crisis:'), `Missing Master Crisis in Maid AN:\n${maidAn}`);

  // 3. On Master's turn, AN must NOT self-address Sir James, and In Scene shows staff standing/stress/uniform
  store.activeActorId = master.id;
  const masterAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(!masterAn.includes('responding directly to Sir James'), `AN self-addressed Master:\n${masterAn}`);
  assert.ok(!masterAn.includes('Master Crisis:'), `Master should not see Maid-only Master Crisis line:\n${masterAn}`);
  const masterMem = buildMemoryBlock(compiled, store);
  assert.ok(masterMem.includes('Standing: low standing'), `Missing Akane standing:\n${masterMem}`);
  assert.ok(masterMem.includes('Stress: frazzled'), `Missing Akane stress status:\n${masterMem}`);
  assert.ok(masterMem.includes('uniform disheveled (-2d)'), `Missing Akane uniform penalty:\n${masterMem}`);

  // 4. Observer does NOT run when disabled
  store.activeActorId = makoto.id;
  await mock.triggerHook('onGenerationEnd');
  assert.equal(mock.generateCalls.length, 0, 'Observer must not run when disabled');

  // 5. System tab renders Observer toggle & Run Observer within 120 nodes
  const initNodes = collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  await initNodes.find((n) => n.type === 'button' && n.text === 'System').callback();
  const sysNodes = collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  assert.ok(sysNodes.length <= 120, `System tab exceeded 120 nodes: ${sysNodes.length}`);
  for (const n of sysNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(sysNodes.some((n) => n.type === 'button' && n.text === 'Observer: Off'));
  assert.ok(sysNodes.some((n) => n.type === 'button' && n.text === 'Run Observer'));

  // 6. Enable Observer via toggle -> onGenerationEnd parses fenced JSON, clamps favor +99 -> +25, updates both actors
  await sysNodes.find((n) => n.type === 'button' && n.text === 'Observer: Off').callback();
  assert.equal(store.ui.observerEnabled, true);
  await mock.triggerHook('onGenerationEnd');
  assert.equal(mock.generateCalls.length, 1);
  assert.equal(mock.generateCalls[0].params.model, 'glm-4-6');
  assert.equal(makoto.res.favor, 35, 'Makoto favor delta +99 must be clamped to maxDeltaPerTurn (25)');
  assert.equal(akane.res.favor, -2, 'Akane favor should drop by 4');
  assert.equal(akane.res.stress, 22, 'Akane stress should rise by 6');

  // 7. Undo reverts Observer mutation cleanly
  const undoRes = await runSlashCommand(compiled, store, '/undo');
  assert.equal(undoRes.ok, true);
  assert.equal(store.actors[makoto.id].res.favor, 10);
});
