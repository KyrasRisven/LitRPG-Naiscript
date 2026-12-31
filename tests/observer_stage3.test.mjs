import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes } from './helpers/mockApi.mjs';
import { DND55_MANIFEST as dndFixture } from './helpers/fixtures.mjs';

function makeStage3Manifest(overrides = {}) {
  const base = structuredClone(dndFixture);
  return {
    ...base,
    id: 'observer_stage3_test',
    name: 'Observer Stage 3 Test',
    defaultSceneMode: 'social',
    resources: [
      { key: 'hp', label: 'HP', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '20', startExpr: 'max', isDamagePool: true },
      { key: 'stamina', label: 'Stamina', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '10', startExpr: 'max' },
    ],
    relationships: {
      edgeTypes: [
        { key: 'trust', label: 'Trust', directed: true, allowMutual: true, allowMultipleSources: false, minValue: -5, maxValue: 5, defaultValue: 0, proseTemplate: '{{from}} trusts {{to}} ({{value}})', hooks: [] },
        { key: 'rival', label: 'Rival', directed: false, allowMutual: true, allowMultipleSources: false, minValue: 0, maxValue: 5, defaultValue: 0, proseTemplate: '{{from}} rivals {{to}} ({{value}})', hooks: [] },
      ],
    },
    tracks: [
      {
        key: 'privacy_risk',
        label: 'Privacy Risk',
        style: 'clock',
        scope: 'stage',
        segments: 4,
        stateBands: [{ min: 3, anCue: 'Footsteps stop outside.' }],
        onFull: [{ op: 'prime_cue', textExpr: "'Interrupted!'" }],
      },
    ],
    sceneModes: {
      combat: {
        label: 'Combat',
        turnsMode: 'active',
        aiPlanner: 'enabled',
        observer: {
          enabled: true,
          suppressDamagePoolDeltas: true,
          promptRules: ['Ignore narration flavor during combat.'],
        },
      },
      social: {
        label: 'Social',
        turnsMode: 'paused',
        aiPlanner: 'disabled',
        observer: {
          trackRelationships: ['trust'],
          trackedTracks: ['privacy_risk'],
          maxRelationshipDeltaPerTurn: 2,
          maxTrackDeltaPerTurn: 2,
          suggestSceneMode: true,
          autoSwitchMode: false,
        },
      },
      intimate: {
        label: 'Intimate',
        turnsMode: 'paused',
        aiPlanner: 'disabled',
        observer: {
          enabled: false,
        },
      },
    },
    observer: {
      trackedResources: ['hp', 'stamina'],
      maxDeltaPerTurn: 10,
      trackRelationships: ['trust'],
      trackedTracks: ['privacy_risk'],
      maxRelationshipDeltaPerTurn: 2,
      maxTrackDeltaPerTurn: 2,
      suggestSceneMode: true,
      autoSwitchMode: false,
      dedupeDeterministicEvents: true,
      extraJsonFields: {},
      promptRules: ['Be conservative.'],
      doIntentCategories: [],
    },
    ...overrides,
  };
}

test('Stage 3 validator checks ObserverConfigDef and SceneModeDef.observer fields', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  assert.equal(validateManifest(makeStage3Manifest()).ok, true);

  const bad = makeStage3Manifest();
  bad.observer.trackRelationships = ['unknown_edge'];
  bad.observer.trackedTracks = ['unknown_track'];
  bad.observer.maxRelationshipDeltaPerTurn = 0;
  bad.sceneModes.social.observer.enabled = 'no';
  bad.sceneModes.social.observer.maxTrackDeltaPerTurn = -3;
  const rep = validateManifest(bad);
  assert.equal(rep.ok, false);
  assert.ok(rep.errors.some((e) => e.includes("observer.trackRelationships references unknown edgeType 'unknown_edge'")));
  assert.ok(rep.errors.some((e) => e.includes("observer.trackedTracks references unknown track 'unknown_track'")));
  assert.ok(rep.errors.some((e) => e.includes('observer.maxRelationshipDeltaPerTurn')));
  assert.ok(rep.errors.some((e) => e.includes('sceneModes.social.observer.enabled')));
  assert.ok(rep.errors.some((e) => e.includes('sceneModes.social.observer.maxTrackDeltaPerTurn')));
});

test('Stage 3 resolveEffectiveObserverConfig handles mode overrides and suppressDamagePoolDeltas', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { resolveEffectiveObserverConfig, buildObserverPrompt } = await loadSrc('narrative/observer.ts');

  const compiled = compileRuleset(makeStage3Manifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });

  const socialEff = resolveEffectiveObserverConfig(compiled, store);
  assert.equal(socialEff.enabled, true);
  assert.deepEqual(socialEff.trackedResources, ['hp', 'stamina']);
  assert.deepEqual(socialEff.trackRelationships, ['trust']);
  assert.deepEqual(socialEff.trackedTracks, ['privacy_risk']);

  setSceneMode(compiled, store, 'combat');
  const combatEff = resolveEffectiveObserverConfig(compiled, store);
  assert.deepEqual(combatEff.trackedResources, ['stamina'], 'hp isDamagePool should be suppressed in combat mode');
  assert.ok(combatEff.promptRules.includes('Ignore narration flavor during combat.'));
  const combatPrompt = buildObserverPrompt(compiled, store, '', 'She parries the blow.');
  assert.ok(combatPrompt.systemPrompt.includes('Ignore narration flavor during combat.'));

  setSceneMode(compiled, store, 'intimate');
  assert.equal(resolveEffectiveObserverConfig(compiled, store).enabled, false);
});

test('Stage 3 observer relationshipDeltas and trackDeltas clamp, whitelist, and fire onFull', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { buildObserverPrompt, parseAndClampObserverJson, applyObserverResult } = await loadSrc('narrative/observer.ts');

  const compiled = compileRuleset(makeStage3Manifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const lyra = createInitialActor(compiled, 'ally_1', 'Lyra', { role: compiled.manifest.companionSync.castDefaultRole });
  store.actors[lyra.id] = lyra;
  const offScene = createInitialActor(compiled, 'off_1', 'Ghost', { role: compiled.manifest.companionSync.castDefaultRole });
  offScene.inScene = false;
  store.actors[offScene.id] = offScene;
  store.tracks.privacy_risk = 2;

  const { systemPrompt } = buildObserverPrompt(compiled, store, '', 'Aria whispers a secret to Lyra.');
  assert.ok(systemPrompt.includes('relationshipDeltas'));
  assert.ok(systemPrompt.includes('trackDeltas'));
  assert.ok(systemPrompt.includes('suggestedMode'));

  const raw = JSON.stringify({
    relationshipDeltas: [
      { from: 'Aria', to: 'Lyra', edgeType: 'trust', delta: 9 }, // clamped to +2
      { from: 'Aria', to: 'Aria', edgeType: 'trust', delta: 1 }, // self-loop skipped
      { from: 'Aria', to: 'Lyra', edgeType: 'rival', delta: 2 }, // not whitelisted
      { from: 'Aria', to: 'Ghost', edgeType: 'trust', delta: 1 }, // off-scene skipped on apply
    ],
    trackDeltas: {
      privacy_risk: 5, // clamped to +2 -> 2 + 2 = 4 -> triggers onFull
      unknown_track: 1, // ignored
    },
    suggestedMode: 'Combat',
  });

  const parsed = parseAndClampObserverJson(compiled, store, raw);
  assert.equal(parsed.relationshipDeltas.length, 2); // Aria->Lyra trust +2, Aria->Ghost trust +1
  assert.equal(parsed.relationshipDeltas[0].delta, 2);
  assert.deepEqual(parsed.trackDeltas, { privacy_risk: 2 });
  assert.equal(parsed.suggestedMode, 'combat');

  const applied = applyObserverResult(compiled, store, parsed);
  const trustEdge = store.relationships.find((e) => e.edgeType === 'trust' && e.to === lyra.id);
  assert.equal(trustEdge?.value, 2);
  assert.equal(store.relationships.some((e) => e.to === offScene.id), false);
  assert.equal(store.tracks.privacy_risk, 4);
  assert.ok(applied.cues.includes('Interrupted!'), 'Expected onFull hook cue');
  assert.equal(store.ui.suggestedSceneMode, 'combat');
  assert.equal(store.stage.mode, 'social', 'Non-auto mode should only suggest');
});

test('Stage 3 deterministic roll-deduplication ledger prevents double-counting and clears on turn end', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta, clearDeterministicEvents } = await loadSrc('engine/transactions.ts');
  const { buildObserverPrompt, parseAndClampObserverJson, applyObserverResult } = await loadSrc('narrative/observer.ts');

  const compiled = compileRuleset(makeStage3Manifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];
  assert.equal(a.res.hp, 20);
  assert.equal(a.res.stamina, 10);

  // Engine applies -6 HP
  applyResourceDelta(compiled, store, { targetId: a.id, resource: 'hp', delta: -6, sourceTag: 'combat_hit' });
  assert.equal(a.res.hp, 14);
  assert.equal(store.ui.recentDeterministicEvents.length, 1);

  const { userPrompt } = buildObserverPrompt(compiled, store, '', 'Aria staggers from the wound and catches her breath.');
  assert.ok(userPrompt.includes('Already applied by engine this turn'));
  assert.ok(userPrompt.includes('Aria hp -6 (combat_hit)'));

  // Observer proposes same-sign hp -5 (should skip!), different resource stamina -2 (should apply!)
  const parsed = parseAndClampObserverJson(
    compiled,
    store,
    JSON.stringify({ actorDeltas: { Aria: { hp: -5, stamina: -2 } } })
  );
  const res = applyObserverResult(compiled, store, parsed);
  assert.equal(a.res.hp, 14, 'Duplicate HP loss should be skipped');
  assert.equal(a.res.stamina, 8, 'Non-duplicate stamina loss should apply');
  assert.equal(res.skippedDuplicates.length, 1);
  assert.equal(store.ui.recentDeterministicEvents.length, 1, 'Observer delta should not pollute ledger');

  // Healing (opposite sign) should NOT be blocked
  const healParsed = parseAndClampObserverJson(compiled, store, JSON.stringify({ actorDeltas: { Aria: { hp: 3 } } }));
  applyObserverResult(compiled, store, healParsed);
  assert.equal(a.res.hp, 17);

  // Clearing ledger allows same-sign delta on the next turn
  clearDeterministicEvents(store);
  assert.equal(store.ui.recentDeterministicEvents.length, 0);
  const nextParsed = parseAndClampObserverJson(compiled, store, JSON.stringify({ actorDeltas: { Aria: { hp: -2 } } }));
  applyObserverResult(compiled, store, nextParsed);
  assert.equal(a.res.hp, 15);
});

test('Stage 3 UI suggestion banner, dismiss/switch actions, disabled mode skip, and autoSwitchMode', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { parseAndClampObserverJson, applyObserverResult } = await loadSrc('narrative/observer.ts');

  const manifest = makeStage3Manifest();
  const mock = createMockApi({
    document: 'They draw steel as the doors burst open.',
    onGenerate: async () => JSON.stringify({ suggestedMode: 'combat' }),
  });
  const host = await registerInterpreterHost(mock.api, { defaultManifest: manifest });
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();
  store.ui.observerEnabled = true;

  // Non-auto suggestion on generation end -> banner rendered
  await mock.triggerHook('onGenerationEnd', { text: 'They draw steel as the doors burst open.' });
  assert.equal(store.ui.suggestedSceneMode, 'combat');
  assert.equal(store.stage.mode, 'social');
  assert.equal(store.ui.recentDeterministicEvents.length, 0);

  let panel = mock.state.uiUpdates.at(-1)?.find?.((e) => e.type === 'sidebarPanel');
  let nodes = collectUiNodes(panel);
  assert.ok(nodes.some((n) => n.text === 'Switch mode to Combat?'));
  const dismissBtn = nodes.find((n) => n.type === 'button' && n.text === '✕');
  assert.ok(dismissBtn);
  await dismissBtn.callback();
  assert.equal(store.ui.suggestedSceneMode, null);

  // Re-suggest and click Switch
  store.ui.suggestedSceneMode = 'combat';
  await mock.triggerHook('onGenerationEnd', { text: '' });
  panel = mock.state.uiUpdates.at(-1)?.find?.((e) => e.type === 'sidebarPanel');
  nodes = collectUiNodes(panel);
  const switchBtn = nodes.find((n) => n.type === 'button' && n.text === 'Switch');
  if (switchBtn) {
    await switchBtn.callback();
    assert.equal(host.getState().store.stage.mode, 'combat');
    assert.equal(host.getState().store.ui.suggestedSceneMode, null);
  }

  // Disabled observer in intimate mode skips api.v1.generate
  host.getState().store.stage.mode = 'intimate';
  const genCountBefore = mock.generateCalls.length;
  await mock.triggerHook('onGenerationEnd', { text: 'A quiet moment.' });
  assert.equal(mock.generateCalls.length, genCountBefore);

  // autoSwitchMode: true switches immediately
  compiled.manifest.sceneModes.social.observer.autoSwitchMode = true;
  host.getState().store.stage.mode = 'social';
  const autoParsed = parseAndClampObserverJson(compiled, host.getState().store, JSON.stringify({ suggestedMode: 'combat' }));
  applyObserverResult(compiled, host.getState().store, autoParsed);
  assert.equal(host.getState().store.stage.mode, 'combat');
});
