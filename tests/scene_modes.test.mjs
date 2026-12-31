import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';
import { DND55_MANIFEST as dndFixture } from './helpers/fixtures.mjs';

function makeModesManifest(overrides = {}) {
  const base = structuredClone(dndFixture);
  return {
    ...base,
    id: 'scene_modes_test',
    name: 'Scene Modes Test',
    defaultSceneMode: 'social',
    sceneModes: {
      combat: {
        label: 'Combat',
        description: 'Tactical turn-based combat',
        turnsMode: 'active',
        aiPlanner: 'enabled',
        roundScale: 'combat',
        onEnter: [{ op: 'set_world_var', key: 'enteredCombat', expr: '1' }],
        onExit: [{ op: 'set_world_var', key: 'exitedCombat', expr: '1' }],
      },
      social: {
        label: 'Social',
        description: 'Freeform dialogue and intrigue',
        turnsMode: 'paused',
        aiPlanner: 'disabled',
        onEnter: [{ op: 'set_world_var', key: 'enteredSocial', expr: '1' }],
      },
      intimate: {
        label: 'Intimate',
        turnsMode: 'unchanged',
        aiPlanner: 'disabled',
      },
    },
    hooks: [
      ...(base.hooks || []),
      {
        id: 'hook_mode_exit_log',
        trigger: 'onSceneModeExit',
        actions: [{ op: 'set_world_var', key: 'lastExit', expr: 'prevMode' }],
      },
      {
        id: 'hook_mode_enter_log',
        trigger: 'onSceneModeEnter',
        actions: [{ op: 'set_world_var', key: 'lastEnter', expr: 'nextMode' }],
      },
    ],
    aiPrompts: {
      storyteller: [
        {
          when: "stage.mode == 'combat'",
          systemPrompt: 'Combat mode ({{stage.modeLabel}}): keep prose kinetic.',
          priority: 950,
        },
        {
          when: "stage.mode == 'social'",
          systemPrompt: 'Social mode ({{stage.mode}}): emphasize dialogue and subtext.',
          priority: 950,
        },
        {
          when: "stage.mode == 'intimate'",
          systemPrompt: 'Intimate mode ({{stage.modeLabel}}): focus on chemistry and continuity.',
          priority: 950,
        },
      ],
    },
    context: {
      ...base.context,
      memoryLines: [
        { label: 'Focus', expr: "'Tactics'", when: "stage.mode == 'combat'", priority: 500 },
        { label: 'Focus', expr: "'Dialogue'", when: "stage.mode == 'social'", priority: 500 },
      ],
      anLines: [
        { label: 'Pacing', expr: "'Fast'", when: "stage.mode == 'combat'", priority: 500 },
        { label: 'Pacing', expr: "'Slow'", when: "stage.mode == 'intimate'", priority: 500 },
      ],
    },
    ui: {
      ...base.ui,
      actionGroups: [
        {
          id: 'combat_only',
          label: 'Combat Actions',
          when: "stage.mode == 'combat'",
          buttons: [{ label: 'Strike', command: '/roll' }],
        },
        {
          id: 'social_only',
          label: 'Social Actions',
          when: "stage.mode == 'social'",
          buttons: [{ label: 'Chat', command: '/mode list' }],
        },
      ],
    },
    ...overrides,
  };
}

test('sceneModes validator accepts valid config and rejects bad definitions', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');

  const good = validateManifest(makeModesManifest());
  assert.equal(good.ok, true, good.errors.join('; '));

  const badDefault = validateManifest(makeModesManifest({ defaultSceneMode: 'missing_mode' }));
  assert.equal(badDefault.ok, false);
  assert.ok(badDefault.errors.some((e) => e.includes('defaultSceneMode')));

  const badTurns = validateManifest(
    makeModesManifest({
      sceneModes: {
        bad: { label: 'Bad', turnsMode: 'invalid_val', aiPlanner: 'maybe', roundScale: 'nonexistent_scale' },
      },
      defaultSceneMode: 'bad',
    })
  );
  assert.equal(badTurns.ok, false);
  assert.ok(badTurns.errors.some((e) => e.includes('turnsMode')));
  assert.ok(badTurns.errors.some((e) => e.includes('aiPlanner')));

  const missingLabel = validateManifest(
    makeModesManifest({
      sceneModes: { broken: { label: '' } },
      defaultSceneMode: 'broken',
    })
  );
  assert.equal(missingLabel.ok, false);
  assert.ok(missingLabel.errors.some((e) => e.includes('label')));

  const badHookOp = validateManifest(
    makeModesManifest({
      sceneModes: { broken: { label: 'Broken', onEnter: [{}], onExit: 'not-an-array' } },
      defaultSceneMode: 'broken',
    })
  );
  assert.equal(badHookOp.ok, false);
  assert.ok(badHookOp.errors.some((e) => e.includes('onEnter')));
  assert.ok(badHookOp.errors.some((e) => e.includes('onExit')));
});

test('sceneModes inherits and overrides via extends merge', async () => {
  const { resolveManifestExtends } = await loadSrc('manifest/merge.ts');
  const base = makeModesManifest();
  const child = {
    schemaVersion: base.schemaVersion,
    extends: base.id,
    id: 'scene_modes_child',
    name: 'Child Modes',
    version: '1.0.0',
    description: 'Extends base scene modes',
    sceneModes: {
      stealth: { label: 'Stealth', turnsMode: 'unchanged', aiPlanner: 'unchanged' },
    },
    defaultSceneMode: 'stealth',
  };
  const merged = resolveManifestExtends(child, { [base.id]: base });
  assert.ok(merged.sceneModes.combat);
  assert.ok(merged.sceneModes.social);
  assert.ok(merged.sceneModes.stealth);
  assert.equal(merged.defaultSceneMode, 'stealth');
});

test('stage.mode initializes, persists, falls back safely, and restores on undo', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { pushSnapshot, undoSnapshot } = await loadSrc('state/snapshots.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');

  const compiled = compileRuleset(makeModesManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  assert.equal(store.stage.mode, 'social');

  pushSnapshot(store);
  const res = setSceneMode(compiled, store, 'combat');
  assert.equal(res.ok, true);
  assert.equal(res.changed, true);
  assert.equal(store.stage.mode, 'combat');

  const restored = deserializeStoreFromStorage(compiled, serializeStoreForStorage(store));
  assert.equal(restored.stage.mode, 'combat');

  const staleRaw = JSON.parse(serializeStoreForStorage(store));
  staleRaw.stage.mode = 'deleted_mode';
  const fallbackRestored = deserializeStoreFromStorage(compiled, JSON.stringify(staleRaw));
  assert.equal(fallbackRestored.stage.mode, 'social');

  assert.equal(undoSnapshot(store), true);
  assert.equal(store.stage.mode, 'social');
});

test('setSceneMode handles turns, aiPlanner, roundScale, hooks, label matching, and no-op', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActiveSceneMode, setSceneMode } = await loadSrc('engine/stage.ts');

  const compiled = compileRuleset(makeModesManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  store.ui.pendingTurnPlan = {
    actorId: store.activeActorId,
    actorName: 'Aria',
    round: 1,
    actionId: 'strike',
    label: 'Strike',
    kind: 'narrative',
    stagedActions: [],
    cue: 'Pending',
    plannedBy: 'fallback',
  };

  assert.equal(getActiveSceneMode(compiled, store)?.key, 'social');
  assert.equal(setSceneMode(compiled, store, 'social').changed, false);

  const toCombat = setSceneMode(compiled, store, 'Combat');
  assert.equal(toCombat.ok, true);
  assert.equal(toCombat.changed, true);
  assert.equal(store.stage.mode, 'combat');
  assert.equal(store.turns.active, true);
  assert.equal(store.ui.aiPlannerEnabled, true);
  assert.equal(store.stage.roundScale, 'combat');
  assert.equal(store.world.vars.enteredCombat, 1);
  assert.equal(store.world.vars.lastExit, 'social');
  assert.equal(store.world.vars.lastEnter, 'combat');

  const toIntimate = setSceneMode(compiled, store, 'intimate');
  assert.equal(toIntimate.ok, true);
  assert.equal(store.turns.active, true, 'turnsMode unchanged should keep turns active');
  assert.equal(store.ui.aiPlannerEnabled, false);
  assert.equal(store.ui.pendingTurnPlan, null);
  assert.equal(store.world.vars.exitedCombat, 1);
  assert.equal(store.world.vars.lastExit, 'combat');
  assert.equal(store.world.vars.lastEnter, 'intimate');

  const toSocial = setSceneMode(compiled, store, 'social');
  assert.equal(toSocial.ok, true);
  assert.equal(store.turns.active, false, 'turnsMode paused should end turns');
  assert.equal(store.world.vars.enteredSocial, 1);

  const bad = setSceneMode(compiled, store, 'nonexistent');
  assert.equal(bad.ok, false);
  assert.equal(store.stage.mode, 'social');
});

test('stage.mode gates aiPrompts, memoryLines, anLines, ui.actionGroups, and /mode CLI', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { resolveAiPrompt } = await loadSrc('narrative/prompts.ts');
  const { buildAuthorNoteBlock, buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel, renderBottomBar, runSlashCommand } = await loadSrc('ui/dispatcher.ts');

  const compiled = compileRuleset(makeModesManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });

  // Social mode initially
  assert.match(resolveAiPrompt(compiled, store, 'storyteller').systemPrompt, /Social mode \(social\)/);
  assert.ok(buildMemoryBlock(compiled, store).includes('Focus: Dialogue'));
  assert.ok(!buildMemoryBlock(compiled, store).includes('Focus: Tactics'));

  let listRes = await runSlashCommand(compiled, store, '/mode list');
  assert.equal(listRes.ok, true);
  assert.match(listRes.message, /Social/);
  assert.match(listRes.message, /combat \[Combat\]/);

  // Switch via /mode label
  let sw = await runSlashCommand(compiled, store, '/mode Combat');
  assert.equal(sw.ok, true);
  assert.equal(store.stage.mode, 'combat');
  assert.match(resolveAiPrompt(compiled, store, 'storyteller').systemPrompt, /Combat mode \(Combat\)/);
  assert.ok(buildMemoryBlock(compiled, store).includes('Focus: Tactics'));
  assert.ok(buildAuthorNoteBlock(compiled, store).includes('Pacing: Fast'));

  const combatPanel = renderSidebarPanel(compiled, store, {});
  const combatNodes = collectUiNodes(combatPanel);
  assert.ok(combatNodes.length <= 120);
  for (const n of combatNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(combatNodes.some((n) => n.text === 'Combat'));
  assert.ok(combatNodes.some((n) => n.title === 'Combat Actions'));
  assert.ok(!combatNodes.some((n) => n.title === 'Social Actions'));

  const barNodes = collectUiNodes(renderBottomBar(compiled, store, {}));
  assert.ok(barNodes.some((n) => typeof n.text === 'string' && n.text.includes('[Combat]')));

  // Switch to intimate
  sw = await runSlashCommand(compiled, store, '/mode intimate');
  assert.equal(sw.ok, true);
  assert.match(resolveAiPrompt(compiled, store, 'storyteller').systemPrompt, /Intimate mode \(Intimate\)/);
  assert.ok(buildAuthorNoteBlock(compiled, store).includes('Pacing: Slow'));

  // Ruleset without sceneModes gets no extra mode row and clean /mode message
  const plainCompiled = compileRuleset(structuredClone(dndFixture));
  const plainStore = createInitialStore(plainCompiled, { actorName: 'Eldrin' });
  const plainModeRes = await runSlashCommand(plainCompiled, plainStore, '/mode');
  assert.equal(plainModeRes.ok, false);
  const plainBarNodes = collectUiNodes(renderBottomBar(plainCompiled, plainStore, {}));
  assert.ok(!plainBarNodes.some((n) => typeof n.text === 'string' && n.text.includes('[Combat]')));
});

test('host onSetSceneMode switches mode via sidebar button callback', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const mock = createMockApi();
  const manifest = makeModesManifest();
  const host = await registerInterpreterHost(mock.api, { defaultManifest: manifest });

  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();
  assert.equal(store.stage.mode, 'social');

  const panel = mock.state.uiUpdates.at(-1)?.find?.((e) => e.type === 'sidebarPanel');
  assert.ok(panel);
  const combatBtn = collectUiNodes(panel).find((n) => n.type === 'button' && n.text === 'Combat');
  assert.ok(combatBtn, 'Expected Combat mode switcher button in sidebar header');
  await combatBtn.callback();

  assert.equal(host.getState().store.stage.mode, 'combat');
  assert.equal(host.getState().store.turns.active, true);
  assert.equal(compiled.featureFlags.sceneModes, true);
});

test('Stage 2 validator checks SceneModeContextOverrides and unknown mode filters', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');

  const valid = makeModesManifest();
  valid.sceneModes.combat.context = {
    includeNumericStatsInMemory: true,
    includeAppearanceInMemory: false,
    includeImageTagsInMemory: false,
    includeLoadoutInMemory: true,
    includeRelationsInMemory: false,
    includeUniformPenaltiesInAn: true,
    maxMemoryChars: 900,
    maxAnChars: 600,
    priorityOverrides: { stats: 960, loadout: 920 },
  };
  valid.tracks = [
    {
      key: 'privacy_risk',
      label: 'Privacy Risk',
      style: 'clock',
      scope: 'stage',
      segments: 4,
      stateBands: [{ min: 2, anCue: 'Footsteps echo nearby.', modes: ['social', 'intimate'] }],
    },
  ];
  assert.equal(validateManifest(valid).ok, true, validateManifest(valid).errors.join('; '));

  const badCtx = makeModesManifest();
  badCtx.sceneModes.combat.context = {
    includeNumericStatsInMemory: 'yes',
    maxMemoryChars: -10,
    maxAnChars: 0,
    priorityOverrides: { stats: 'high' },
  };
  const rBadCtx = validateManifest(badCtx);
  assert.equal(rBadCtx.ok, false);
  assert.ok(rBadCtx.errors.some((e) => e.includes('includeNumericStatsInMemory')));
  assert.ok(rBadCtx.errors.some((e) => e.includes('maxMemoryChars')));
  assert.ok(rBadCtx.errors.some((e) => e.includes('maxAnChars')));
  assert.ok(rBadCtx.errors.some((e) => e.includes('priorityOverrides.stats')));

  const badModeRef = makeModesManifest();
  badModeRef.tracks = [
    {
      key: 'alarm',
      label: 'Alarm',
      style: 'clock',
      scope: 'stage',
      segments: 4,
      stateBands: [{ min: 1, anCue: 'Alert!', modes: ['nonexistent'] }],
    },
  ];
  badModeRef.relationships = {
    edgeTypes: [
      { key: 'trust', label: 'Trust', directed: true, allowMutual: true, allowMultipleSources: false, proseTemplate: '{{from}} trusts {{to}}', modes: ['ghost'], hooks: [] },
    ],
  };
  const rBadRef = validateManifest(badModeRef);
  assert.equal(rBadRef.ok, false);
  assert.ok(rBadRef.errors.some((e) => e.includes("track.alarm.stateBands[0].modes references unknown sceneMode 'nonexistent'")));
  assert.ok(rBadRef.errors.some((e) => e.includes("relationship.trust.modes references unknown sceneMode 'ghost'")));
});

test('Stage 2 mode-aware contextBuilder, priorityOverrides, budgets, and safety lines', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { buildAuthorNoteBlock, buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');

  const m = makeModesManifest();
  m.safetyOverride = { lines: ['Never depict gore'], veils: ['Fade explicit violence'] };
  m.equipment = {
    ...m.equipment,
    slotGroups: [
      {
        id: 'uniform',
        label: 'Attire',
        penaltiesApplyTo: 'dieMod',
        slots: [{ key: 'top', label: 'Top', missingPenalty: -1 }],
      },
    ],
  };
  m.relationships = {
    edgeTypes: [
      {
        key: 'trust',
        label: 'Trust',
        directed: true,
        allowMutual: true,
        allowMultipleSources: false,
        proseTemplate: '{{from}} trusts {{to}} ({{value}})',
        priority: 810,
        modes: ['social', 'intimate'],
        hooks: [],
      },
    ],
  };
  m.stage = {
    label: 'Room',
    defaultName: 'Hall',
    fields: [
      { key: 'lighting', label: 'Lighting', kind: 'string', defaultValue: 'Dim candles', narrative: { exposeTo: 'an', modes: ['combat'] } },
      { key: 'privacy', label: 'Privacy', kind: 'string', defaultValue: 'Locked door', narrative: { exposeTo: 'an', modes: ['intimate'] } },
      { key: 'lore', label: 'Lore', kind: 'string', defaultValue: 'Ancient hall', narrative: { exposeTo: 'memory', modes: ['social'] } },
    ],
  };
  m.conditions = {
    ...(m.conditions || {}),
    combat_focus: { key: 'combat_focus', label: 'Combat Focus', narrative: { exposeTo: 'an', proseCue: 'Blade ready.', modes: ['combat'] } },
    flustered: { key: 'flustered', label: 'Flustered', narrative: { exposeTo: 'an', proseCue: 'Cheeks warm.', modes: ['social', 'intimate'] } },
  };
  m.sceneModes.combat.context = {
    includeNumericStatsInMemory: true,
    includeLoadoutInMemory: true,
    includeRelationsInMemory: false,
    includeUniformPenaltiesInAn: true,
    priorityOverrides: { stats: 970, uniformPenalties: 960 },
  };
  m.sceneModes.intimate.context = {
    includeNumericStatsInMemory: false,
    includeLoadoutInMemory: false,
    includeRelationsInMemory: true,
    includeUniformPenaltiesInAn: false,
    includeAppearanceInMemory: true,
    maxAnChars: 300,
    priorityOverrides: { relations: 960 },
  };

  const compiled = compileRuleset(m);
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const ally = createInitialActor(compiled, 'ally_1', 'Lyra', { role: compiled.manifest.companionSync.castDefaultRole });
  store.actors[ally.id] = ally;
  store.actors[store.activeActorId].conditions.push({ key: 'combat_focus' }, { key: 'flustered' });
  store.actors[store.activeActorId].flags.weapons = ['Rapier'];
  store.stage.fields = { lighting: 'Dim candles', privacy: 'Locked door', lore: 'Ancient hall' };
  store.relationships.push({ edgeType: 'trust', from: store.activeActorId, to: ally.id, value: 3 });

  // Social mode: lore & flustered & trust shown; combat_focus & lighting hidden
  const socialMem = buildMemoryBlock(compiled, store);
  const socialAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(socialMem.includes('Lore: Ancient hall'));
  assert.ok(socialMem.includes('Aria trusts Lyra (3)'));
  assert.ok(socialAn.includes('Cheeks warm.'));
  assert.ok(!socialAn.includes('Blade ready.'));
  assert.ok(!socialAn.includes('Lighting: Dim candles'));
  assert.ok(socialAn.includes('Hard Lines (NEVER depict): Never depict gore'));

  // Combat mode: stats & loadout & lighting & Uniform penalty shown; relations & flustered & privacy hidden
  setSceneMode(compiled, store, 'combat');
  const combatMem = buildMemoryBlock(compiled, store);
  const combatAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(combatMem.includes('Stats:'));
  assert.ok(combatMem.includes('Weapons: Rapier'));
  assert.ok(!combatMem.includes('Aria trusts Lyra'));
  assert.ok(!combatMem.includes('Lore: Ancient hall'));
  assert.ok(combatAn.includes('Lighting: Dim candles'));
  assert.ok(combatAn.includes('Blade ready.'));
  assert.ok(combatAn.includes('Uniform/Gear Penalty'));
  assert.ok(!combatAn.includes('Cheeks warm.'));
  assert.ok(!combatAn.includes('Privacy: Locked door'));

  // Intimate mode: stats/loadout/uniform penalty suppressed; relations, privacy, flustered & safety lines preserved
  setSceneMode(compiled, store, 'intimate');
  const intMem = buildMemoryBlock(compiled, store);
  const intAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(!intMem.includes('Stats:'));
  assert.ok(!intMem.includes('Weapons: Rapier'));
  assert.ok(intMem.includes('Aria trusts Lyra (3)'));
  assert.ok(intAn.includes('Privacy: Locked door'));
  assert.ok(intAn.includes('Cheeks warm.'));
  assert.ok(!intAn.includes('Uniform/Gear Penalty'));
  assert.ok(intAn.includes('Hard Lines (NEVER depict): Never depict gore'));
  assert.ok(intAn.includes('Veils (fade-to-black): Fade explicit violence'));
  assert.ok(intAn.length <= 300, `Expected AN <= maxAnChars (300), got ${intAn.length}`);
});

test('Stage 2 TrackDef.stateBands projects clock, progress, and discrete_boxes with mode filtering', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { projectStorytellerView } = await loadSrc('narrative/spoilerFirewall.ts');

  const m = makeModesManifest();
  m.tracks = [
    {
      key: 'privacy_risk',
      label: 'Privacy Risk',
      style: 'clock',
      scope: 'stage',
      segments: 4,
      stateBands: [
        { min: 3, anCue: 'Someone is right outside the door.', priority: 90, modes: ['intimate'] },
        { min: 1, anCue: 'Mild background murmur.', priority: 60 },
      ],
    },
    {
      key: 'ritual',
      label: 'Ritual',
      style: 'progress',
      scope: 'stage',
      boxes: 2,
      ticksPerBox: 4,
      stateBands: [
        { maxPct: 50, anCue: 'Ritual half-woven.', priority: 75 },
      ],
    },
    {
      key: 'favor_boxes',
      label: 'Favor Boxes',
      style: 'discrete_boxes',
      scope: 'stage',
      boxValues: [1, 2, 3],
      stateBands: [
        { min: 2, max: 3, anCue: 'Favor runs high.', priority: 70 },
      ],
    },
  ];
  const compiled = compileRuleset(m);
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  store.tracks.privacy_risk = 3;
  store.tracks.ritual = 4; // 50% of 8
  store.tracks.favor_boxes = 2;

  // In social mode, privacy_risk skips intimate-only band and hits fallback band
  const socialCues = projectStorytellerView(compiled, store).stateCues.map((c) => c.text);
  assert.ok(socialCues.includes('Mild background murmur.'));
  assert.ok(!socialCues.includes('Someone is right outside the door.'));
  assert.ok(socialCues.includes('Ritual half-woven.'));
  assert.ok(socialCues.includes('Favor runs high.'));

  // In intimate mode, privacy_risk emits the intimate-only high-risk band
  setSceneMode(compiled, store, 'intimate');
  const intCues = projectStorytellerView(compiled, store).stateCues.map((c) => c.text);
  assert.ok(intCues.includes('Someone is right outside the door.'));
  assert.ok(!intCues.includes('Mild background murmur.'));
});

