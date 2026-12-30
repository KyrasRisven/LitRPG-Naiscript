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

test('AI Maid Turn upgrades: control-aware prompts, anti-godmoding guard, compact multi-maid memory, /aiact, enhanced Observer, and validator', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const { collectUiNodes, VALID_NAISCRIPT_WIDGETS } = await import('./helpers/mockApi.mjs');
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { buildMemoryBlock, buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { startTurnTracker, setTurnActor } = await loadSrc('engine/turns.ts');
  const { runSlashCommand, renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { parseAndClampObserverJson, applyObserverResult, buildObserverPrompt } = await loadSrc('narrative/observer.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;

  // --- Scenario 1: Player = Master, AI = 4 maids ---
  const store1 = createInitialStore(compiled, { actorName: 'Makoto' });
  const makoto1 = store1.actors[store1.activeActorId];
  makoto1.role = 'maid';
  makoto1.res.favor = 8;
  makoto1.flags.aiBehaviorHint = 'tries to serve tea first';

  const master1 = createInitialActor(compiled, 'master_1', 'Sir James', { role: 'master', playerControlled: true, seed: 21 });
  store1.actors[master1.id] = master1;
  const reina = createInitialActor(compiled, 'maid_2', 'Reina', { role: 'maid', seed: 22 });
  reina.res.favor = 5;
  store1.actors[reina.id] = reina;
  const yuki = createInitialActor(compiled, 'maid_3', 'Yuki', { role: 'maid', seed: 23 });
  yuki.res.favor = 4;
  store1.actors[yuki.id] = yuki;
  const hana = createInitialActor(compiled, 'maid_4', 'Hana', { role: 'maid', seed: 24 });
  hana.res.favor = 6;
  store1.actors[hana.id] = hana;

  store1.relationships.push({ edgeType: 'seduced_by', from: reina.id, to: master1.id, value: 1 });
  store1.stage.name = 'Rose Manor';
  store1.activeActorId = master1.id;
  store1.stateRev++;

  // On Master's turn (playerControlled = true)
  const masterMem1 = buildMemoryBlock(compiled, store1);
  assert.ok(masterMem1.includes('The player controls Master Sir James'), `Missing Player-Master directive:\n${masterMem1}`);
  assert.ok(masterMem1.includes('NEVER write actions, commands, or dialogue for Sir James'), `Missing Master hands-off:\n${masterMem1}`);
  assert.ok(masterMem1.includes('Makoto') && masterMem1.includes('Reina') && masterMem1.includes('Yuki') && masterMem1.includes('Hana'), `Missing one of 4 maids in Memory:\n${masterMem1}`);
  assert.ok(masterMem1.includes('Reina is seduced by Sir James'), `Missing inScene relation in compact Memory:\n${masterMem1}`);
  assert.ok(masterMem1.length <= (compiled.manifest.context.maxMemoryChars ?? 2800), `Memory exceeded maxMemoryChars: ${masterMem1.length}`);

  const masterAn1 = buildAuthorNoteBlock(compiled, store1);
  assert.ok(masterAn1.includes('Player-Controlled (do NOT write actions, decisions, or dialogue for): Sir James.'), `Missing anti-godmoding guard on Master:\n${masterAn1}`);
  assert.ok(!masterAn1.includes('responding directly to Sir James'));

  // On AI maid's turn when Master is Player-Controlled
  store1.activeActorId = makoto1.id;
  const maidMem1 = buildMemoryBlock(compiled, store1);
  assert.ok(maidMem1.includes('Act proactively in-character as Makoto'), `AI maid should act proactively:\n${maidMem1}`);
  assert.ok(maidMem1.includes("leave Master Sir James's actions, commands, and dialogue strictly to the player"), `Should leave Player-Master to player:\n${maidMem1}`);
  assert.ok(!maidMem1.includes("leave Makoto's actions and dialogue to the player"));
  const maidAn1 = buildAuthorNoteBlock(compiled, store1);
  assert.ok(maidAn1.includes("Spotlight Makoto's actions"), `AN should spotlight AI maid:\n${maidAn1}`);
  assert.ok(maidAn1.includes('Player-Controlled (do NOT write actions, decisions, or dialogue for): Sir James.'), `AN must guard Player-Master:\n${maidAn1}`);
  assert.ok(!maidAn1.includes('Voice Master Sir James'), `AN must NOT tell AI to voice Player-Master:\n${maidAn1}`);

  // --- Scenario 2: Player = 1 Maid, AI = 2 other maids + AI Master ---
  const store2 = createInitialStore(compiled, { actorName: 'Makoto' });
  const pMaid = store2.actors[store2.activeActorId];
  pMaid.role = 'maid';
  pMaid.playerControlled = true;
  const aiMaster = createInitialActor(compiled, 'master_1', 'Lord Victor', { role: 'master', seed: 30 });
  store2.actors[aiMaster.id] = aiMaster;
  const akane = createInitialActor(compiled, 'maid_2', 'Akane', { role: 'maid', seed: 31 });
  akane.res.favor = 10;
  akane.res.stress = 16;
  store2.actors[akane.id] = akane;
  const mei = createInitialActor(compiled, 'maid_3', 'Mei', { role: 'maid', seed: 32 });
  store2.actors[mei.id] = mei;

  startTurnTracker(compiled, store2, { rng: createRng(5) });
  setTurnActor(compiled, store2, akane.id, { rng: createRng(6) });

  const akaneMem = buildMemoryBlock(compiled, store2);
  assert.ok(akaneMem.includes('Act proactively in-character as Akane'), `Mixed-cast AI maid should act proactively:\n${akaneMem}`);
  assert.ok(!akaneMem.includes("leave Akane's actions and dialogue to the player"));

  const akaneAn = buildAuthorNoteBlock(compiled, store2);
  assert.ok(akaneAn.includes("Spotlight Akane's in-character turn first"), `AN should spotlight Akane:\n${akaneAn}`);
  assert.ok(akaneAn.includes('Player-Controlled (do NOT write actions, decisions, or dialogue for): Makoto.'), `AN must guard player maid Makoto:\n${akaneAn}`);

  // --- /aiact & AI Action UI button ---
  store2.activeActorId = pMaid.id;
  const blockedAi = await runSlashCommand(compiled, store2, '/aiact', { rng: createRng(7) });
  assert.equal(blockedAi.ok, false);
  assert.match(blockedAi.message, /Player-Controlled/i);

  store2.activeActorId = akane.id;
  const calmRes = await runSlashCommand(compiled, store2, '/aiact ai_calm_stress', { rng: createRng(8) });
  assert.equal(calmRes.ok, true, calmRes.message);
  assert.ok(store2.ui.primedCue.includes('Akane'), `Expected primedCue for Akane: ${store2.ui.primedCue}`);

  const choreRes = await runSlashCommand(compiled, store2, '/aiact ai_service_chore', { rng: createRng(9) });
  assert.equal(choreRes.ok, true, choreRes.message);
  assert.ok(choreRes.message.includes('Service / Chore Check'));

  const seduceRes = await runSlashCommand(compiled, store2, '/aiact ai_seduce_master', { rng: createRng(10) });
  assert.equal(seduceRes.ok, true, seduceRes.message);
  assert.ok(seduceRes.message.includes('Lord Victor'));

  // Play tab renders AI Action button on AI turn and stays within 120 valid widgets
  store2.ui.activeTab = 'play';
  setTurnActor(compiled, store2, akane.id, { rng: createRng(11) });
  const playNodes = collectUiNodes(renderSidebarPanel(compiled, store2, {}));
  assert.ok(playNodes.length <= 120, `Play tab exceeded 120 nodes: ${playNodes.length}`);
  for (const n of playNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(playNodes.some((n) => n.type === 'button' && n.text === 'AI Action'), 'Missing AI Action button on AI turn');

  // --- Enhanced Observer: damageSlots, addConditions, whitelist, intentCheckId ---
  const obsPrompt = buildObserverPrompt(compiled, store2, '', 'Akane rips her apron and swoons.');
  assert.ok(obsPrompt.systemPrompt.includes('Allowed conditions'));
  assert.ok(obsPrompt.systemPrompt.includes('Allowed equipment slots'));

  const parsedObs = parseAndClampObserverJson(
    compiled,
    store2,
    JSON.stringify({
      actorDeltas: {
        Akane: {
          damageSlots: ['apron', 'not_a_real_slot'],
          addConditions: ['fainted', 'bogus_condition'],
        },
      },
      intent: 'seduction',
    })
  );
  assert.deepEqual(parsedObs.actorDeltas.Akane.damageSlots, ['apron']);
  assert.deepEqual(parsedObs.actorDeltas.Akane.addConditions, ['fainted']);
  assert.equal(parsedObs.intentCheckId, 'seduction');

  const appliedObs = applyObserverResult(compiled, store2, parsedObs);
  assert.equal(appliedObs.suggestedCheckId, 'seduction');
  assert.ok(appliedObs.cues.some((c) => c.includes('/roll seduction')));
  assert.ok(akane.conditions.some((c) => c.key === 'fainted'));
  assert.equal(akane.inventory.find((i) => i.slot === 'apron')?.damaged, true);

  // --- Validator catches invalid aiPrompts array variant AST and invalid aiTurnActions refs ---
  const badManifest = {
    ...compiled.manifest,
    aiPrompts: {
      storyteller: [{ systemPrompt: 'ok', when: '1 + * 2' }],
    },
    aiTurnActions: [
      { id: 'bad_check', label: 'Bad', kind: 'check', checkId: 'does_not_exist' },
      { id: 'bad_spend', label: 'Bad Spend', kind: 'spend', spendId: 'nope' },
    ],
  };
  const vReport = validateManifest(badManifest);
  assert.equal(vReport.ok, false);
  assert.ok(vReport.errors.some((e) => e.includes('aiPrompts.storyteller[0].when')));
  assert.ok(vReport.errors.some((e) => e.includes('aiTurnActions.bad_check.checkId')));
  assert.ok(vReport.errors.some((e) => e.includes('aiTurnActions.bad_spend.spendId')));
});
