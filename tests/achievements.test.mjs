import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';
import { DND55_MANIFEST as dndFixture } from './helpers/fixtures.mjs';

function makeAchievementsManifest(overrides = {}) {
  const base = structuredClone(dndFixture);
  return {
    ...base,
    id: 'achievements_test',
    name: 'Achievements Test',
    defaultSceneMode: 'social',
    sceneModes: {
      combat: { label: 'Combat', observer: { trackAchievements: true, maxAchievementCandidates: 2 } },
      social: { label: 'Social', observer: { trackAchievements: true, requireAchievementEvidence: true } },
    },
    resources: [
      { key: 'hp', label: 'HP', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '20', startExpr: 'max' },
      { key: 'xp', label: 'XP', kind: 'counter', direction: 'accumulate', min: 0, startExpr: '0' },
    ],
    achievements: {
      veteran: {
        key: 'veteran',
        title: 'Battle Tested',
        description: 'Reached level 2.',
        criteria: 'Deterministic level check',
        aiEvaluated: false,
        when: 'actor.level >= 2',
        exposeTitleInMemory: true,
        priority: 90,
        onUnlock: [{ op: 'delta_resource', target: 'self', resource: 'xp', expr: '50' }],
      },
      smooth_talker: {
        key: 'smooth_talker',
        title: 'Silver Tongue',
        description: 'Defused a tense standoff with words.',
        criteria: 'The character calms or persuades a hostile person without fighting.',
        modes: ['social'],
        exposeTitleInMemory: true,
        priority: 80,
        onUnlock: [{ op: 'delta_resource', target: 'self', resource: 'xp', expr: '25' }],
      },
      secret_flirt: {
        key: 'secret_flirt',
        title: 'Charming Rogue',
        criteria: 'Successfully flirts their way out of trouble.',
        modes: ['social'],
        hidden: true,
        repeatable: true,
        priority: 70,
      },
      combat_ace: {
        key: 'combat_ace',
        title: 'Steel Tempest',
        criteria: 'Lands a decisive acrobatic blow in combat.',
        modes: ['combat'],
        priority: 95,
      },
      world_first: {
        key: 'world_first',
        title: 'Gate Openers',
        criteria: 'The party opens the sealed outer gate.',
        scope: 'world',
        exposeTitleInMemory: true,
        priority: 60,
      },
    },
    hooks: [
      ...(base.hooks || []),
      {
        id: 'ach_global_hook',
        trigger: 'onAchievementUnlocked',
        actions: [{ op: 'set_world_var', key: 'lastAchKey', expr: 'achievementKey' }],
      },
    ],
    observer: {
      trackedResources: ['hp'],
      trackAchievements: true,
      maxAchievementCandidates: 8,
      requireAchievementEvidence: false,
      extraJsonFields: {},
      promptRules: [],
      doIntentCategories: [],
    },
    ...overrides,
  };
}

test('achievements validator checks AchievementDef and observer achievement options', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  assert.equal(validateManifest(makeAchievementsManifest()).ok, true);

  const bad = makeAchievementsManifest();
  bad.roles = { pc: { key: 'pc', label: 'PC' } };
  bad.achievements.bad_det = { key: 'bad_det', title: 'No When', criteria: 'x', aiEvaluated: false };
  bad.achievements.bad_ai = { key: 'bad_ai', title: 'No Criteria', criteria: '' };
  bad.achievements.bad_role = { key: 'bad_role', title: 'Bad Role', criteria: 'x', roles: ['ghost_role'] };
  bad.achievements.bad_mode = { key: 'bad_mode', title: 'Bad Mode', criteria: 'x', modes: ['ghost_mode'] };
  bad.observer.maxAchievementCandidates = 0;
  bad.observer.requireAchievementEvidence = 'yes';
  const rep = validateManifest(bad);
  assert.equal(rep.ok, false);
  assert.ok(rep.errors.some((e) => e.includes("achievements.bad_det with aiEvaluated=false requires a 'when' expression")));
  assert.ok(rep.errors.some((e) => e.includes('achievements.bad_ai.criteria')));
  assert.ok(rep.errors.some((e) => e.includes("achievements.bad_role.roles references unknown role 'ghost_role'")));
  assert.ok(rep.errors.some((e) => e.includes("achievements.bad_mode.modes references unknown sceneMode 'ghost_mode'")));
  assert.ok(rep.errors.some((e) => e.includes('observer.maxAchievementCandidates')));
  assert.ok(rep.errors.some((e) => e.includes('observer.requireAchievementEvidence')));
});

test('achievements inherit and override via extends merge', async () => {
  const { resolveManifestExtends } = await loadSrc('manifest/merge.ts');
  const base = makeAchievementsManifest();
  const child = {
    schemaVersion: base.schemaVersion,
    extends: base.id,
    id: 'ach_child',
    name: 'Child',
    version: '1.0.0',
    description: 'Extends base achievements',
    achievements: {
      child_feat: { key: 'child_feat', title: 'Child Feat', criteria: 'Does something new.' },
    },
  };
  const merged = resolveManifestExtends(child, { [base.id]: base });
  assert.ok(merged.achievements.smooth_talker);
  assert.ok(merged.achievements.child_feat);
});

test('deterministic achievements unlock, run onUnlock + global hook, persist, and undo', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { pushSnapshot, undoSnapshot } = await loadSrc('state/snapshots.ts');
  const { evaluateDeterministicAchievements, hasUnlockedAchievement } = await loadSrc('engine/achievements.ts');

  const compiled = compileRuleset(makeAchievementsManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];

  assert.equal(evaluateDeterministicAchievements(compiled, store).length, 0);

  pushSnapshot(store);
  a.level = 2;
  const unlocked = evaluateDeterministicAchievements(compiled, store);
  assert.equal(unlocked.length, 1);
  assert.equal(unlocked[0].key, 'veteran');
  assert.equal(hasUnlockedAchievement(store, 'veteran', a.id), true);
  assert.equal(a.res.xp, 50);
  assert.equal(store.world.vars.lastAchKey, 'veteran');
  assert.match(store.ui.primedCue, /Achievement Unlocked: Battle Tested/);

  // Re-evaluating does not duplicate
  assert.equal(evaluateDeterministicAchievements(compiled, store).length, 0);

  // Storage persistence
  const restored = deserializeStoreFromStorage(compiled, serializeStoreForStorage(store));
  assert.equal(hasUnlockedAchievement(restored, 'veteran', a.id), true);

  // Undo reverts
  assert.equal(undoSnapshot(store), true);
  assert.equal(hasUnlockedAchievement(store, 'veteran', a.id), false);
});

test('AI-evaluated achievements pre-filter, require evidence, whitelist, and support repeatable', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { buildObserverPrompt, parseAndClampObserverJson, applyObserverResult } = await loadSrc('narrative/observer.ts');

  const compiled = compileRuleset(makeAchievementsManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];

  // Social mode prompt lists social AI candidates, NOT combat_ace or deterministic veteran
  const socPrompt = buildObserverPrompt(compiled, store, '', 'Aria smiles and calms the guard.');
  assert.ok(socPrompt.systemPrompt.includes('unlockAchievements'));
  assert.ok(socPrompt.systemPrompt.includes('smooth_talker'));
  assert.ok(socPrompt.systemPrompt.includes('secret_flirt'));
  assert.ok(!socPrompt.systemPrompt.includes('combat_ace'));
  assert.ok(!socPrompt.systemPrompt.includes('veteran'));

  // Social mode has requireAchievementEvidence: true -> drops entries without evidence
  const parsed1 = parseAndClampObserverJson(
    compiled,
    store,
    JSON.stringify({
      unlockAchievements: [
        { key: 'smooth_talker', evidence: 'Calmed the guard with gentle words' },
        { key: 'secret_flirt' }, // dropped: missing evidence
        { key: 'combat_ace', evidence: 'Wrong mode' }, // dropped: ineligible in social
        { key: 'smooth_talker', evidence: 'Duplicate in same turn' }, // deduped
      ],
    })
  );
  assert.equal(parsed1.unlockAchievements.length, 1);
  assert.equal(parsed1.unlockAchievements[0].key, 'smooth_talker');

  const res1 = applyObserverResult(compiled, store, parsed1);
  assert.ok(res1.summary.includes('🏆 Silver Tongue'));
  assert.equal(a.res.xp, 25);

  // Repeatable achievement increments count
  const pRep = parseAndClampObserverJson(
    compiled,
    store,
    JSON.stringify({ unlockAchievements: [{ key: 'secret_flirt', evidence: 'Blushed and winked' }] })
  );
  applyObserverResult(compiled, store, pRep);
  applyObserverResult(compiled, store, pRep);
  const flirtEntry = a.achievements.find((x) => x.key === 'secret_flirt');
  assert.equal(flirtEntry?.count, 2);

  // Combat mode only includes combat_ace
  setSceneMode(compiled, store, 'combat');
  const combatPrompt = buildObserverPrompt(compiled, store, '', 'She leaps and strikes.');
  assert.ok(combatPrompt.systemPrompt.includes('combat_ace'));
  assert.ok(!combatPrompt.systemPrompt.includes('smooth_talker'));
});

test('Memory Titles, hidden Sheet UI, /ach CLI, and host onGenerationEnd integration', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');

  const mock = createMockApi({
    document: 'Aria talked the bandits down and they unlocked the outer gate.',
    onGenerate: async () =>
      JSON.stringify({
        unlockAchievements: [
          { key: 'smooth_talker', evidence: 'Talked the bandits down' },
          { key: 'world_first', evidence: 'Unlocked the outer gate' },
        ],
      }),
  });
  const host = await registerInterpreterHost(mock.api, { defaultManifest: makeAchievementsManifest() });
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();
  const a = store.actors[store.activeActorId];
  store.ui.observerEnabled = true;

  // Before unlock: hidden achievement secret_flirt is absent from Sheet tab
  store.ui.activeTab = 'sheet';
  let nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(nodes.length <= 120);
  for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
  assert.ok(nodes.some((n) => n.title === 'Achievements (0/5)'));
  assert.ok(!nodes.some((n) => typeof n.text === 'string' && n.text.includes('Charming Rogue')));

  // Trigger onGenerationEnd: observer unlocks smooth_talker & world_first; deterministic unlocks veteran when level=2
  a.level = 2;
  await mock.triggerHook('onGenerationEnd', { text: 'Aria talked the bandits down and they unlocked the outer gate.' });
  assert.equal(a.achievements.some((x) => x.key === 'smooth_talker'), true);
  assert.equal(store.achievements.some((x) => x.key === 'world_first'), true);
  assert.equal(a.achievements.some((x) => x.key === 'veteran'), true);

  // Memory includes exposed Titles (capped at 3)
  const mem = buildMemoryBlock(compiled, store);
  assert.ok(mem.includes('Titles:'));
  assert.ok(mem.includes('Silver Tongue'));
  assert.ok(mem.includes('Gate Openers'));
  assert.ok(mem.includes('Battle Tested'));

  // /ach CLI list & unlock
  const listRes = await runSlashCommand(compiled, store, '/ach');
  assert.equal(listRes.ok, true);
  assert.match(listRes.message, /Achievements \(3\/5\)/);

  const unlockRes = await runSlashCommand(compiled, store, '/ach unlock secret_flirt');
  assert.equal(unlockRes.ok, true);
  nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(nodes.some((n) => typeof n.text === 'string' && n.text.includes('Charming Rogue')));
});
