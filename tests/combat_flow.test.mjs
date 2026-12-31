import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadLorebookManifest(fileName) {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'lorebooks', fileName), 'utf8'));
  const entry = raw.entries.find((e) => String(e.text || '').includes('LITRPG_LB_RULESET_MANIFEST'));
  assert.ok(entry, `Missing manifest entry in ${fileName}`);
  const s = entry.text.indexOf('<!-- LITRPG_DATA_START -->') + '<!-- LITRPG_DATA_START -->'.length;
  const e = entry.text.indexOf('<!-- LITRPG_DATA_END -->');
  return JSON.parse(entry.text.slice(s, e).trim());
}

test('spawnEncounter assigns distinct epithet names instead of Raider 1/2/3', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { spawnEncounter } = await loadSrc('engine/actorGenerator.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const compiled = compileRuleset(core);
  const store = createInitialStore(compiled, { actorName: 'Kai', emptyActors: true });
  const kai = createInitialActor(compiled, 'pc_kai', 'Kai', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  store.actors[kai.id] = kai;
  store.activeActorId = kai.id;

  const res = spawnEncounter(compiled, store, 'skirmish_minions', { rng: createRng(7) });
  assert.equal(res.ok, true);
  assert.ok(res.spawned.length >= 2);
  const names = res.spawned.map((a) => a.name);
  assert.equal(new Set(names).size, names.length, `Duplicate names: ${names.join(', ')}`);
  for (const n of names) {
    assert.ok(!/\s\d+$/.test(n), `Expected descriptive epithet instead of numbered clone: '${n}'`);
    assert.ok(n.includes('Raider'), `Expected base name in '${n}'`);
  }
});

test('batched consecutive AI turns form an Enemy Wave, hide Next: and raw math, and advance straight to Player', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { getConsecutiveAiTurnActorIds, startTurnTracker, setTurnActor } = await loadSrc('engine/turns.ts');
  const { stageAiTurnPlan, combineBatchedAiTurnPlans, commitPendingTurnPlan } = await loadSrc('engine/aiTurn.ts');
  const { buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const compiled = compileRuleset(core);
  const store = createInitialStore(compiled, { actorName: 'Kai', emptyActors: true });
  const kai = createInitialActor(compiled, 'pc_kai', 'Kai', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  const r1 = createInitialActor(compiled, 'cr_1', 'Scarred Raider', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 2 });
  const r2 = createInitialActor(compiled, 'cr_2', 'Lanky Raider', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 3 });
  store.actors = { [kai.id]: kai, [r1.id]: r1, [r2.id]: r2 };
  store.activeActorId = kai.id;
  store.stage.mode = 'combat';

  startTurnTracker(compiled, store, { actorIds: [r1.id, r2.id, kai.id], mode: 'spotlight', rng: createRng(1) });
  setTurnActor(compiled, store, r1.id, { rng: createRng(1) });

  const waveIds = getConsecutiveAiTurnActorIds(compiled, store, 4);
  assert.deepEqual(waveIds, [r1.id, r2.id], 'Wave should stop before player-controlled Kai');

  // Single-turn cue has no raw "(14 vs 11)" math and AN omits "Next:" in combat
  const p1 = (await stageAiTurnPlan(compiled, store, { actorId: r1.id, targetId: kai.id, rng: createRng(4) })).plan;
  assert.ok(!/\(\d+\s+vs\s+\d+\)/i.test(p1.cue), `Cue should not leak raw dice math: ${p1.cue}`);
  const singleAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(!singleAn.includes('Next: Lanky Raider'), `Combat AN must omit Next: cue:\n${singleAn}`);

  // Batched wave combines both raiders into 1 cue and 1 commit
  const p2 = (await stageAiTurnPlan(compiled, store, { actorId: r2.id, targetId: kai.id, rng: createRng(5) })).plan;
  const wave = combineBatchedAiTurnPlans(compiled, store, [p1, p2]);
  assert.ok(wave.cue.startsWith('AI Wave (Round 1):'));
  assert.ok(wave.cue.includes('Scarred Raider') && wave.cue.includes('Lanky Raider'));
  const waveAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(waveAn.includes('Enemy Wave (Scarred Raider, Lanky Raider)'));
  assert.ok(!waveAn.includes('Next:'));

  const committed = commitPendingTurnPlan(compiled, store, { rng: createRng(6) });
  assert.equal(committed.committed, true);
  assert.equal(committed.batchedCount, 2);
  assert.ok(committed.summary.startsWith('Applied AI Wave (2 turns):'));
});

test('host auto-inserts paragraph break, preserves turn on failed/empty gen, and Play AI runs wave to player', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createInitialActor } = await loadSrc('state/store.ts');
  const { startTurnTracker, setTurnActor } = await loadSrc('engine/turns.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const mock = createMockApi({
    document: 'Kai gripped his blade in the dim alley.',
    documentEditGranted: true,
    onGenerate: async () => JSON.stringify({ actionId: 'ai_strike', targetId: 'pc_kai', intent: 'lunges forward' }),
  });
  const host = await registerInterpreterHost(mock.api, { defaultManifest: core });
  const { compiled, store } = host.getState();

  const kai = createInitialActor(compiled, 'pc_kai', 'Kai', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  const r1 = createInitialActor(compiled, 'cr_1', 'Scarred Raider', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 2 });
  const r2 = createInitialActor(compiled, 'cr_2', 'Lanky Raider', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 3 });
  store.actors = { [kai.id]: kai, [r1.id]: r1, [r2.id]: r2 };
  store.activeActorId = kai.id;
  store.stage.mode = 'combat';
  startTurnTracker(compiled, store, { actorIds: [r1.id, r2.id, kai.id], mode: 'spotlight', rng: createRng(1) });
  store.turns.autoAdvance = true;
  setTurnActor(compiled, store, r1.id, { rng: createRng(1) });

  // Trigger Play AI button via UI update
  await mock.triggerHook('onScriptsLoaded');
  // Restore combat state (onScriptsLoaded initialized default store)
  const liveStore = host.getState().store;
  const liveCompiled = host.getState().compiled;
  liveStore.actors = { [kai.id]: kai, [r1.id]: r1, [r2.id]: r2 };
  liveStore.activeActorId = kai.id;
  liveStore.stage.mode = 'combat';
  startTurnTracker(liveCompiled, liveStore, { actorIds: [r1.id, r2.id, kai.id], mode: 'spotlight', rng: createRng(1) });
  liveStore.turns.autoAdvance = true;
  setTurnActor(liveCompiled, liveStore, r1.id, { rng: createRng(1) });
  await mock.triggerHook('onBeforeContextBuild');

  // Verify Play tab renders both Play AI and AI Action within 120 widgets
  const playNodes = collectUiNodes(mock.state.uiUpdates.at(-1)[0]);
  assert.ok(playNodes.length <= 120, `Play tab exceeded 120 nodes: ${playNodes.length}`);
  for (const n of playNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
  const playAiBtn = playNodes.find((n) => n.type === 'button' && n.text === 'Play AI');
  assert.ok(playAiBtn, 'Expected Play AI button during AI turn');
  await playAiBtn.callback();
  assert.equal(mock.state.editorGenerateCalls, 1);
  assert.ok(mock.state.document.endsWith('\n\n'), `Expected paragraph break appended, got: ${JSON.stringify(mock.state.document)}`);

  // Failed / empty generation must preserve staged wave & turn index
  const savedCue = liveStore.ui.primedCue;
  const savedPlan = liveStore.ui.pendingTurnPlan;
  assert.ok(savedPlan && savedPlan.batchedPlans?.length === 2);
  await mock.triggerHook('onGenerationEnd', { text: '   ' });
  assert.equal(liveStore.ui.primedCue, savedCue);
  assert.equal(liveStore.ui.pendingTurnPlan?.actorId, r1.id);
  assert.equal(liveStore.turns.index, 1, 'Failed gen must keep turn on Scarred Raider (index 1)');

  // Valid generation commits wave and advances straight past both raiders to Kai
  await mock.triggerHook('onGenerationEnd', { text: 'Both raiders lunged from the shadows in quick succession!' });
  assert.equal(liveStore.ui.pendingTurnPlan, null);
  assert.equal(liveStore.activeActorId, kai.id, 'Batched wave should advance straight to Player Kai');
});

test('resolveSpawnEpithetPool honors full precedence order', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { resolveSpawnEpithetPool, DEFAULT_SPAWN_EPITHETS } = await loadSrc('engine/actorGenerator.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const custom = {
    ...core,
    actorGenerator: {
      ...core.actorGenerator,
      spawnEpithets: ['GlobalEpithet'],
      spawnEpithetsByRole: {
        creature: ['RoleCreature'],
        npc: ['RoleNpc'],
      },
      spawnEpithetsByType: {
        dragon: ['TypeDragon'],
        elf: ['TypeElf'],
        abyssal_wyrm: ['TypePresetId'],
        fire_drake: ['TypeNameNormalized'],
        blade_dancer: ['TypeArchetype'],
      },
    },
  };
  const compiled = compileRuleset(custom);

  // 1. EncounterSpawnDef.spawnEpithets wins over everything
  assert.deepEqual(
    resolveSpawnEpithetPool(compiled, {
      spawn: { spawnEpithets: ['SpawnOverride'] },
      preset: { id: 'abyssal_wyrm', label: 'Abyssal Dragon', role: 'creature', spawnEpithets: ['PresetOverride'] },
      role: 'creature',
      baseName: 'Abyssal Dragon',
    }),
    ['SpawnOverride']
  );

  // 2. Preset.spawnEpithets wins over byType/byRole/flat
  assert.deepEqual(
    resolveSpawnEpithetPool(compiled, {
      preset: { id: 'abyssal_wyrm', label: 'Abyssal Dragon', role: 'creature', spawnEpithets: ['PresetOverride'] },
      role: 'creature',
      baseName: 'Abyssal Dragon',
    }),
    ['PresetOverride']
  );

  // 3a. byType exact preset id
  assert.deepEqual(
    resolveSpawnEpithetPool(compiled, {
      preset: { id: 'abyssal_wyrm', label: 'Winged Horror', role: 'creature' },
      role: 'creature',
      baseName: 'Winged Horror',
    }),
    ['TypePresetId']
  );

  // 3b. byType normalized namePrefix ("Fire Drake" -> "fire_drake")
  assert.deepEqual(
    resolveSpawnEpithetPool(compiled, {
      role: 'creature',
      baseName: 'Fire Drake',
    }),
    ['TypeNameNormalized']
  );

  // 3c. byType species axis value
  assert.deepEqual(
    resolveSpawnEpithetPool(compiled, {
      role: 'npc',
      baseName: 'Sentinel',
      axisValues: { species: 'elf' },
    }),
    ['TypeElf']
  );

  // 3d. byType rightmost token match ("Frost Dragon" -> "dragon")
  assert.deepEqual(
    resolveSpawnEpithetPool(compiled, {
      role: 'creature',
      baseName: 'Frost Dragon',
    }),
    ['TypeDragon']
  );

  // 4. byRole fallback
  assert.deepEqual(
    resolveSpawnEpithetPool(compiled, {
      role: 'creature',
      baseName: 'Cave Ooze',
    }),
    ['RoleCreature']
  );

  // 5. flat spawnEpithets fallback
  assert.deepEqual(
    resolveSpawnEpithetPool(compiled, {
      role: 'construct',
      baseName: 'Golem',
    }),
    ['GlobalEpithet']
  );

  // 6. DEFAULT_SPAWN_EPITHETS fallback when nothing configured
  const bareCompiled = compileRuleset({
    ...core,
    actorGenerator: {
      ...core.actorGenerator,
      spawnEpithets: undefined,
      spawnEpithetsByRole: undefined,
      spawnEpithetsByType: undefined,
    },
  });
  assert.deepEqual(
    resolveSpawnEpithetPool(bareCompiled, { role: 'construct', baseName: 'Golem' }),
    DEFAULT_SPAWN_EPITHETS
  );
});

test('tri_state_fantasy extends merges spawnEpithetsByRole/Type and spawns dragon vs human epithets', async () => {
  const { resolveManifestExtends } = await loadSrc('manifest/merge.ts');
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { spawnEncounter } = await loadSrc('engine/actorGenerator.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const fantasy = loadLorebookManifest('tri_state_fantasy.lorebook');
  const merged = resolveManifestExtends(fantasy, { [core.id]: core });

  // Base entries survive extends merge
  assert.ok(merged.actorGenerator.spawnEpithetsByRole?.npc?.length > 0);
  assert.ok(merged.actorGenerator.spawnEpithetsByRole?.creature?.length > 0);
  assert.ok(merged.actorGenerator.spawnEpithetsByType?.raider?.length > 0);
  assert.ok(merged.actorGenerator.spawnEpithetsByType?.dragon?.length > 0);

  // Inject test encounter template with both preset dragon, generic Frost Dragon, and human cutpurse
  merged.actorGenerator.encounterTemplates = [
    ...(merged.actorGenerator.encounterTemplates || []),
    {
      id: 'mixed_epithet_test',
      label: 'Mixed Epithet Test',
      mode: 'combat',
      startTurns: false,
      spawns: [
        { presetId: 'abyssal_dragon_t4', role: 'creature', faction: 'hostile', countExpr: '2' },
        { role: 'creature', faction: 'hostile', countExpr: '2', namePrefix: 'Frost Dragon' },
        { presetId: 'cutpurse_t0', role: 'npc', faction: 'hostile', countExpr: '2' },
      ],
    },
  ];

  const compiled = compileRuleset(merged);
  const store = createInitialStore(compiled, { actorName: 'Hero', emptyActors: true });
  const hero = createInitialActor(compiled, 'pc_hero', 'Hero', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  store.actors[hero.id] = hero;
  store.activeActorId = hero.id;

  const res = spawnEncounter(compiled, store, 'mixed_epithet_test', { rng: createRng(42) });
  assert.equal(res.ok, true);
  assert.equal(res.spawned.length, 6);

  const abyssalPool = merged.actorGenerator.presets.find((p) => p.id === 'abyssal_dragon_t4').spawnEpithets;
  const dragonPool = merged.actorGenerator.spawnEpithetsByType.dragon;
  const humanPool = merged.actorGenerator.spawnEpithetsByType.human;

  const abyssalNames = res.spawned.slice(0, 2).map((a) => a.name);
  const frostNames = res.spawned.slice(2, 4).map((a) => a.name);
  const cutpurseNames = res.spawned.slice(4, 6).map((a) => a.name);

  for (const name of abyssalNames) {
    assert.ok(abyssalPool.some((ep) => name.startsWith(`${ep} `)), `Expected abyssal dragon epithet in '${name}'`);
    assert.ok(name.endsWith('Abyssal Dragon'), `Expected stripped label in '${name}'`);
  }
  for (const name of frostNames) {
    assert.ok(dragonPool.some((ep) => name.startsWith(`${ep} `)), `Expected dragon epithet in '${name}'`);
    assert.ok(name.endsWith('Frost Dragon'));
  }
  for (const name of cutpurseNames) {
    assert.ok(humanPool.some((ep) => name.startsWith(`${ep} `)), `Expected human epithet in '${name}'`);
    assert.ok(name.endsWith('Cutpurse'), `Expected stripped label in '${name}'`);
  }
});

test('validator validates per-preset, per-spawn, spawnEpithetsByRole, and spawnEpithetsByType', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const core = loadLorebookManifest('tri_state_core.lorebook');

  // Valid config passes
  const valid = structuredClone(core);
  valid.actorGenerator.spawnEpithetsByRole = { creature: ['Feral', 'Hulking'] };
  valid.actorGenerator.spawnEpithetsByType = { dragon: ['Ashen', 'Obsidian'] };
  valid.actorGenerator.presets[0].spawnEpithets = ['Swift'];
  valid.actorGenerator.encounterTemplates[0].spawns[0].spawnEpithets = ['Ambusher'];
  const okRes = validateManifest(valid);
  assert.equal(okRes.errors.length, 0, okRes.errors.join('\n'));

  // Invalid configs rejected
  const invalid = structuredClone(core);
  invalid.actorGenerator.spawnEpithetsByRole = ['not-an-object'];
  invalid.actorGenerator.spawnEpithetsByType = { dragon: [''] };
  invalid.actorGenerator.presets[0].spawnEpithets = 'not-an-array';
  invalid.actorGenerator.encounterTemplates[0].spawns[0].spawnEpithets = [123];
  const badRes = validateManifest(invalid);
  assert.ok(badRes.errors.some((e) => e.includes('spawnEpithetsByRole')));
  assert.ok(badRes.errors.some((e) => e.includes('spawnEpithetsByType.dragon')));
  assert.ok(badRes.errors.some((e) => e.includes('.spawnEpithets')));
  assert.ok(badRes.errors.some((e) => e.includes('spawns.spawnEpithets')));
});
