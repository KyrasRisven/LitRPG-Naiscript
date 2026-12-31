import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { DND55_MANIFEST } from './helpers/fixtures.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

function makeMinimalManifest(overrides = {}) {
  const base = structuredClone(DND55_MANIFEST);
  return { ...base, schemaVersion: 16, ...overrides };
}

function makeSeededRng(seed) {
  let s = (Number(seed) || 1) >>> 0;
  return {
    nextFloat() {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 0x100000000;
    },
    rollDie(sides) {
      return Math.floor(this.nextFloat() * sides) + 1;
    },
  };
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadLorebookManifest(fileName) {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'lorebooks', fileName), 'utf8'));
  const entry = raw.entries.find((e) => String(e.text || '').includes('LITRPG_LB_RULESET_MANIFEST'));
  assert.ok(entry, `Missing manifest entry in ${fileName}`);
  const s = entry.text.indexOf('<!-- LITRPG_DATA_START -->') + '<!-- LITRPG_DATA_START -->'.length;
  const e = entry.text.indexOf('<!-- LITRPG_DATA_END -->');
  return { raw, manifest: JSON.parse(entry.text.slice(s, e).trim()) };
}

test('storyStart validator catches invalid configs and extends merges scenarios by id', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { resolveManifestExtends } = await loadSrc('manifest/merge.ts');

  const bad = makeMinimalManifest({
    id: 'ss_bad',
    sceneModes: { social: { label: 'Social' } },
    actorGenerator: {
      presets: [{ id: 'guard', label: 'Guard', role: 'pc' }],
      encounterTemplates: [{ id: 'ambush', label: 'Ambush', spawns: [{ role: 'pc' }] }],
    },
    storyStart: {
      defaultLaunchMode: 'bogus',
      defaultScenarioId: 'missing_sc',
      scenarios: [
        {
          id: 'sc1',
          label: 'Bad Scenario',
          sceneMode: 'no_such_mode',
          spawnPresetIds: ['no_such_preset'],
          encounterTemplateId: 'no_such_enc',
        },
      ],
    },
  });
  const rep = validateManifest(bad);
  assert.equal(rep.ok, false);
  assert.ok(rep.errors.some((e) => e.includes('defaultLaunchMode')));
  assert.ok(rep.errors.some((e) => e.includes('no_such_mode')));
  assert.ok(rep.errors.some((e) => e.includes('no_such_preset')));
  assert.ok(rep.errors.some((e) => e.includes('no_such_enc')));
  assert.ok(rep.errors.some((e) => e.includes('defaultScenarioId')));

  const base = makeMinimalManifest({
    id: 'ss_base',
    storyStart: {
      enabled: true,
      scenarios: [
        { id: 's1', label: 'Base One', summary: 'Base summary' },
        { id: 's2', label: 'Base Two' },
      ],
    },
  });
  const child = makeMinimalManifest({
    id: 'ss_child',
    extends: 'ss_base',
    storyStart: {
      defaultScenarioId: 's3',
      scenarios: [
        { id: 's1', label: 'Child One Override', summary: 'Overridden' },
        { id: 's3', label: 'Child Three' },
      ],
    },
  });
  const merged = resolveManifestExtends(child, { ss_base: base, ss_child: child });
  assert.equal(merged.storyStart.defaultScenarioId, 's3');
  assert.equal(merged.storyStart.scenarios.length, 3);
  assert.equal(merged.storyStart.scenarios[0].label, 'Child One Override');
  assert.equal(merged.storyStart.scenarios[1].label, 'Base Two');
  assert.equal(merged.storyStart.scenarios[2].label, 'Child Three');
});

test('prepareStoryWorldAndCast auto-rolls generic stage/weather, runs hooks, and spawns cast idempotently', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { prepareStoryWorldAndCast } = await loadSrc('engine/storyStart.ts');

  // 1. Generic manifest with NO storyStart block
  let hookFired = false;
  const genericManifest = makeMinimalManifest({
    id: 'ss_generic',
    stage: {
      label: 'Region',
      defaultName: 'Northgate',
      worldWeatherTableId: 'wth',
      fields: [
        { key: 'mood', label: 'Mood', kind: 'enum', options: ['Calm', 'Tense'] },
      ],
    },
    tables: {
      wth: {
        id: 'wth',
        label: 'Weather',
        kind: 'list_1d',
        dice: '1d2',
        entries: [
          { range: '1', label: 'Mist' },
          { range: '2', label: 'Rain' },
        ],
      },
    },
    hooks: [
      {
        id: 'on_start_prime',
        trigger: 'onStoryStart',
        actions: [{ op: 'set_flag', target: 'self', key: 'storyHookRan', value: true }],
      },
    ],
  });
  const genCompiled = compileRuleset(genericManifest);
  const genStore = createInitialStore(genCompiled, { actorName: 'Rowan', seed: 42 });
  const prep1 = await prepareStoryWorldAndCast(genCompiled, genStore, {
    autoRollStage: true,
    autoRollWeather: true,
    rng: makeSeededRng(7),
  });
  assert.equal(prep1.ok, true);
  assert.equal(genStore.story.started, true);
  assert.equal(genStore.stage.name, 'Northgate');
  assert.ok(['Calm', 'Tense'].includes(genStore.stage.fields.mood));
  assert.ok(['Mist', 'Rain'].includes(genStore.world.weather));
  assert.equal(genStore.actors[genStore.activeActorId].flags.storyHookRan, true);
  assert.ok(genStore.ui.primedCue.includes('Northgate'));
  hookFired = Boolean(genStore.actors[genStore.activeActorId].flags.storyHookRan);
  assert.equal(hookFired, true);

  // Serialization round-trip preserves store.story
  const restored = deserializeStoreFromStorage(genCompiled, serializeStoreForStorage(genStore));
  assert.equal(restored.story.started, true);
  assert.equal(restored.story.scenarioId, '__freeform__');
  assert.equal(restored.ui.documentEditMissing, false);

  // 2. Tri-State Core + Fantasy preset spawning (idempotent) + encounterTemplateId
  const core = loadLorebookManifest('tri_state_core.lorebook').manifest;
  const fantasy = loadLorebookManifest('tri_state_fantasy.lorebook').manifest;
  const fCompiled = compileRuleset(fantasy, { registry: { tri_state_core: core, tri_state_fantasy: fantasy } });
  const fStore = createInitialStore(fCompiled, { actorName: 'Lyra', seed: 11 });
  const fPrep1 = await prepareStoryWorldAndCast(fCompiled, fStore, {
    scenarioId: 'tavern_wager',
    spawnCast: true,
    rng: makeSeededRng(3),
  });
  assert.equal(fPrep1.ok, true);
  assert.equal(fStore.stage.name, 'Crossroads Tavern');
  assert.equal(fStore.stage.fields.realmRegion, 'Settled Lands');
  assert.equal(fStore.stage.mode, 'social');
  assert.equal(Object.keys(fStore.actors).length, 2, 'Expected PC + Velvet Duelist');

  // Re-running same scenario does not duplicate the spawned preset
  const fPrep2 = await prepareStoryWorldAndCast(fCompiled, fStore, {
    scenarioId: 'tavern_wager',
    spawnCast: true,
    rng: makeSeededRng(3),
  });
  assert.equal(fPrep2.ok, true);
  assert.equal(Object.keys(fStore.actors).length, 2, 'Spawn must be idempotent per scenarioId');

  // Encounter scenario activates combat + turns
  const cCompiled = compileRuleset(core);
  const cStore = createInitialStore(cCompiled, { actorName: 'Kael', seed: 5 });
  await prepareStoryWorldAndCast(cCompiled, cStore, {
    scenarioId: 'sudden_ambush',
    spawnCast: true,
    rng: makeSeededRng(9),
  });
  assert.equal(cStore.stage.mode, 'combat');
  assert.equal(cStore.turns.active, true);
  assert.ok(Object.keys(cStore.actors).length >= 2);
});

test('buildOpeningScenePrompt enforces safety/player guardrails and cleanOpeningSceneOutput strips artifacts', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildOpeningScenePrompt, cleanOpeningSceneOutput } = await loadSrc('engine/storyStart.ts');

  const manifest = makeMinimalManifest({
    id: 'ss_prompt',
    safetyOverride: {
      command: '/safeword',
      lines: ['No graphic harm'],
      veils: ['Fade harsh torture'],
    },
    stage: { label: 'Hall', defaultName: 'Lantern Hall', fields: [] },
    storyStart: {
      scenarios: [{ id: 'intro', label: 'Intro', summary: 'Lanterns flicker.', openingPrompt: 'Begin at dusk.' }],
    },
  });
  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled, { actorName: 'Sera' });
  store.actors[store.activeActorId].playerControlled = true;
  store.stage.name = 'Lantern Hall';

  const built = buildOpeningScenePrompt(compiled, store, { scenarioId: 'intro', premise: 'Rain drums outside.' });
  assert.ok(built.systemPrompt.includes('Sera'));
  assert.ok(built.systemPrompt.includes('No graphic harm'));
  assert.ok(built.systemPrompt.includes('Fade harsh torture'));
  assert.ok(built.userPrompt.includes('Rain drums outside.'));
  assert.ok(built.fallbackStarter.includes('Sera'));
  assert.ok(built.fallbackStarter.includes('Lantern Hall'));

  const cleaned = cleanOpeningSceneOutput(
    '```markdown\n**Opening Scene:**\n[System: rolled 15] Rain pattered against the dark glass.\n\nA bell tolled.\n```'
  );
  assert.equal(cleaned, 'Rain pattered against the dark glass.\n\nA bell tolled.');
});

test('Host bridge supports ai_scene preview/append, clipboard fallback, editor.generate, manual start, and /start', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const dnd = loadLorebookManifest('dnd55_srd.lorebook').manifest;

  // 1. ai_scene happy path with document.append + document.scan
  const mockAi = createMockApi({
    entries: [],
    onGenerate: async () => 'Cold mist curls up the steps of the Sunken Threshold.',
  });
  const hostAi = await registerInterpreterHost(mockAi.api, { defaultManifest: dnd });
  await mockAi.triggerHook('onScriptsLoaded');
  const lastPanel = () => mockAi.state.uiUpdates[mockAi.state.uiUpdates.length - 1][0];
  const findBtn = (panel, label) => collectUiNodes(panel).find((n) => n.type === 'button' && n.text === label);

  // Open Start Story from Play banner
  let startBtn = findBtn(lastPanel(), 'Start Story');
  assert.ok(startBtn, 'Expected Start Story button in initial Play banner');
  await startBtn.callback();

  // Draft AI Opening -> preview
  const draftBtn = findBtn(lastPanel(), 'Draft AI Opening');
  assert.ok(draftBtn, 'Expected Draft AI Opening button');
  await draftBtn.callback();
  assert.equal(hostAi.getState().store.ui.pendingDecision?.draft?.step, 'preview');
  assert.ok(hostAi.getState().store.ui.pendingDecision.draft.draftProse.includes('Sunken Threshold'));

  // Append to Story -> writes to mock document & clears pendingDecision
  const appendBtn = findBtn(lastPanel(), 'Append to Story');
  assert.ok(appendBtn, 'Expected Append to Story button');
  await appendBtn.callback();
  assert.ok(mockAi.state.document.includes('Sunken Threshold'));
  assert.equal(hostAi.getState().store.ui.pendingDecision, null);
  assert.equal(hostAi.getState().store.story.started, true);
  assert.equal(hostAi.getState().store.ui.observerEnabled, false, 'Observer must remain opt-in');

  // 2. Denied documentEdit permission falls back to clipboard
  const mockDeny = createMockApi({
    documentEditGranted: false,
    allowDocumentEdit: false,
    enforceDocumentEdit: true,
    onGenerate: async () => 'Lantern light flickers inside the tavern.',
  });
  const hostDeny = await registerInterpreterHost(mockDeny.api, { defaultManifest: dnd });
  await mockDeny.triggerHook('onScriptsLoaded');
  await findBtn(mockDeny.state.uiUpdates.at(-1)[0], 'Start Story').callback();
  await findBtn(mockDeny.state.uiUpdates.at(-1)[0], 'Draft AI Opening').callback();
  await findBtn(mockDeny.state.uiUpdates.at(-1)[0], 'Append to Story').callback();
  assert.equal(mockDeny.state.document, '');
  assert.equal(hostDeny.getState().store.ui.documentEditMissing, true);
  assert.ok(mockDeny.clipboardWrites.some((t) => t.includes('Lantern light')));

  // 3. Prime & Send triggers editor.generate()
  const mockGen = createMockApi({});
  await registerInterpreterHost(mockGen.api, { defaultManifest: dnd });
  await mockGen.triggerHook('onScriptsLoaded');
  await findBtn(mockGen.state.uiUpdates.at(-1)[0], 'Start Story').callback();
  await findBtn(mockGen.state.uiUpdates.at(-1)[0], 'Prime & Send').callback();
  assert.equal(mockGen.state.editorGenerateCalls, 1);

  // 4. /start slash commands work directly
  const compiled = compileRuleset(dnd);
  const store = createInitialStore(compiled);
  const rList = await runSlashCommand(compiled, store, '/start list');
  assert.equal(rList.ok, true);
  assert.ok(rList.message.includes('dungeon_entrance'));
  const rQuick = await runSlashCommand(compiled, store, '/start quick tavern_job');
  assert.equal(rQuick.ok, true);
  assert.equal(store.story.started, true);
  assert.equal(store.stage.name, 'The Lantern & Flagon');
});

test('All 5 lorebooks render Start Story banner, setup/preview modals, Sheet handoff, and System button within 120 valid nodes', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { createStoryStartDraft } = await loadSrc('engine/storyStart.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook').manifest;
  const books = [
    ['dnd55_srd.lorebook', {}],
    ['maid_rpg.lorebook', {}],
    ['velvet_labyrinth.lorebook', {}],
    ['tri_state_core.lorebook', {}],
    ['tri_state_fantasy.lorebook', { tri_state_core: core }],
  ];

  for (const [fileName, registry] of books) {
    const { manifest } = loadLorebookManifest(fileName);
    const compiled = compileRuleset(manifest, { registry });
    const store = createInitialStore(compiled, { actorName: 'Tester', seed: 1 });
    store.actors[store.activeActorId].flags.chargenComplete = true;

    const checkPanel = (label) => {
      const panel = renderSidebarPanel(compiled, store, {});
      const nodes = collectUiNodes(panel);
      assert.ok(nodes.length <= 120, `${fileName} (${label}) exceeded 120 nodes: ${nodes.length}`);
      for (const n of nodes) {
        assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `${fileName} (${label}) invalid widget: ${n.type}`);
      }
    };

    store.ui.activeTab = 'play';
    store.ui.pendingDecision = null;
    checkPanel('play+banner');

    store.ui.pendingDecision = { kind: 'story_start', prompt: 'Start Story', draft: createStoryStartDraft(compiled, store) };
    checkPanel('play+setup');

    store.ui.pendingDecision.draft.step = 'preview';
    store.ui.pendingDecision.draft.draftProse = 'The lanterns flare softly as the first beat opens.';
    checkPanel('play+preview');

    store.ui.pendingDecision = null;
    store.ui.activeTab = 'sheet';
    checkPanel('sheet+handoff');

    store.ui.activeTab = 'system';
    checkPanel('system');
  }
});
