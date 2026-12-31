import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');

test('3-stage AI Turn Planner: plans combat in Stage 1, defers mutations during Stage 2, commits Stress in Stage 3, and supports retry & undo', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  let genResponse = '```json\n{"actionId":"ai_rival_combat","target":"Reina","attr":"Athletics","intent":"hip-checks Reina in the hallway"}\n```';
  const mock = createMockApi({
    categories: lb.categories,
    entries: lb.entries,
    document: 'Sir James ordered afternoon tea immediately. Makoto glared at Reina.',
    onGenerate: async () => ({ choices: [{ message: { content: genResponse } }] }),
  });

  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createInitialActor } = await loadSrc('state/store.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');

  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();

  const makoto = store.actors[store.activeActorId];
  makoto.name = 'Makoto';
  makoto.role = 'maid';
  makoto.attr.Athletics = 4;
  makoto.res.stress = 0;
  makoto.res.favor = 10;

  const master = createInitialActor(compiled, 'master_1', 'Sir James', { role: 'master', playerControlled: true, seed: 10 });
  store.actors[master.id] = master;

  const reina = createInitialActor(compiled, 'maid_2', 'Reina', { role: 'maid', seed: 11 });
  reina.attr.Athletics = 2;
  reina.res.stress = 0;
  store.actors[reina.id] = reina;

  // AI Turn Planner is ON by default for manifests defining aiTurnPlanner
  assert.equal(store.ui.aiPlannerEnabled, true, 'AI Turn Planner should be enabled by default');

  // Stage 1: onBeforeContextBuild runs planner, primes AN, does NOT mutate Stress yet
  await mock.triggerHook('onBeforeContextBuild');
  assert.equal(mock.generateCalls.length, 1, 'Planner should call api.v1.generate once');
  const plan = store.ui.pendingTurnPlan;
  assert.ok(plan, 'pendingTurnPlan should be staged');
  assert.equal(plan.plannedBy, 'ai');
  assert.equal(plan.actionId, 'ai_rival_combat');
  assert.equal(plan.targetName, 'Reina');
  assert.equal(plan.intent, 'hip-checks Reina in the hallway');
  assert.ok(mock.state.an.includes('hip-checks Reina in the hallway'), `AN missing planner intent:\n${mock.state.an}`);
  assert.equal(reina.res.stress, 0, 'Stage 1 must NOT mutate Reina Stress before generation ends');
  assert.equal(makoto.res.stress, 0, 'Stage 1 must NOT mutate Makoto Stress before generation ends');

  // Retry safety: calling onBeforeContextBuild again reuses staged plan without another generate call
  await mock.triggerHook('onBeforeContextBuild');
  assert.equal(mock.generateCalls.length, 1, 'Retry must reuse staged plan');

  // Play tab renders Planned line within 120 valid widgets
  store.turns = { active: true, round: 1, index: 0, order: [{ actorId: makoto.id, pass: 1, init: 1 }], mode: 'role_order', autoAdvance: false };
  store.ui.activeTab = 'play';
  const initNodes = collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  await initNodes.find((n) => n.type === 'button' && n.text === 'System').callback();
  const sysNodes = collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  assert.ok(sysNodes.length <= 120, `System tab exceeded 120 nodes: ${sysNodes.length}`);
  for (const n of sysNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(sysNodes.some((n) => n.type === 'button' && n.text === 'AI Planner: On'));
  assert.ok(sysNodes.some((n) => n.type === 'button' && n.text === 'Plan AI Turn'));

  // Stage 3: onGenerationEnd commits deferred Stress to loser and clears pendingTurnPlan
  const prevOutcome = plan.outcomeId;
  await mock.triggerHook('onGenerationEnd', { text: 'Makoto hip-checked Reina!' });
  assert.equal(store.ui.pendingTurnPlan, null, 'pendingTurnPlan should be cleared after commit');
  if (prevOutcome === 'win') {
    assert.ok(reina.res.stress > 0, 'Reina should take Stress after Makoto wins');
  } else if (prevOutcome === 'lose' || prevOutcome === 'auto_fail') {
    assert.ok(makoto.res.stress > 0, 'Makoto should take Stress after losing');
  }

  // Undo reverts committed turn effects cleanly
  const undoRes = await runSlashCommand(compiled, store, '/undo');
  assert.equal(undoRes.ok, true);
  assert.equal(store.actors[reina.id].res.stress, 0);
  assert.equal(store.actors[makoto.id].res.stress, 0);

  // Player-controlled actor is never planned on onBeforeContextBuild
  store.turns.active = false;
  store.activeActorId = master.id;
  await mock.triggerHook('onBeforeContextBuild');
  assert.equal(mock.generateCalls.length, 1, 'Planner must not run for player-controlled Master');
  assert.equal(store.ui.pendingTurnPlan, null);

  // Fallback when api.v1.generate returns invalid JSON
  store.activeActorId = makoto.id;
  genResponse = 'not valid json at all';
  await mock.triggerHook('onBeforeContextBuild');
  assert.equal(mock.generateCalls.length, 2);
  assert.ok(store.ui.pendingTurnPlan, 'Fallback should still stage a plan');
  assert.equal(store.ui.pendingTurnPlan.plannedBy, 'fallback');
  await runSlashCommand(compiled, store, '/aiplan clear');
  assert.equal(store.ui.pendingTurnPlan, null);
});

test('3-stage AI Turn Planner: deferred seduction effects and Stress Explosion lockout', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { stageAiTurnPlan, commitPendingTurnPlan } = await loadSrc('engine/aiTurn.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;
  const store = createInitialStore(compiled, { actorName: 'Akane' });
  const akane = store.actors[store.activeActorId];
  akane.role = 'maid';
  akane.attr.Affection = 5;
  akane.res.favor = 10;
  akane.flags.stressExplosion = 'Rampage';

  const master = createInitialActor(compiled, 'master_1', 'Lord Victor', { role: 'master', seed: 44 });
  master.attr.Will = 1;
  store.actors[master.id] = master;

  // Stage seduction -> zero mutation before commit
  const staged = await stageAiTurnPlan(compiled, store, {
    actorId: akane.id,
    actionId: 'ai_seduce_master',
    targetId: master.id,
    attr: 'Affection',
    intent: 'leans in with a coy smile',
    plannedBy: 'ai',
    rng: createRng(12),
  });
  assert.equal(staged.ok, true);
  assert.equal(store.relationships.length, 0, 'Seduction edge must NOT be applied during Stage 1');
  assert.equal(master.conditions.some((c) => c.key === 'seduced'), false);
  assert.equal(akane.res.favor, 10, 'Failed seduction penalty must NOT be applied during Stage 1');

  // Commit seduction -> outcome actions execute now
  const committed = commitPendingTurnPlan(compiled, store, { rng: createRng(12) });
  assert.equal(committed.committed, true);
  if (staged.plan.outcomeId === 'seduced') {
    assert.ok(master.conditions.some((c) => c.key === 'seduced'));
    assert.ok(store.relationships.some((e) => e.edgeType === 'seduced_by' && e.from === master.id && e.to === akane.id));
  } else {
    assert.ok(akane.res.favor < 10, 'Failed seduction should deduct Favor on commit');
  }

  // Stress Explosion lockout stages a narrative crisis plan instead of rolling normal actions
  akane.conditions.push({ key: 'stress_explosion' });
  const locked = await stageAiTurnPlan(compiled, store, {
    actorId: akane.id,
    plannedBy: 'ai',
    rng: createRng(13),
  });
  assert.equal(locked.ok, true);
  assert.equal(locked.plan.kind, 'narrative');
  assert.equal(locked.plan.actionId, 'locked_stress_explosion');
  assert.ok(locked.plan.cue.includes('Rampage'));
});

test('non-Maid RPG (D&D 5.5) NPC turns: no auto-crit bug, targeted AC + HP damage, item/narrative actions, skipTurnWhen, actionLocks, and POV-aware AN', async () => {
  const DND_LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');
  const lb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { buildAiPlannerPrompt, stageAiTurnPlan, commitPendingTurnPlan } = await loadSrc('engine/aiTurn.ts');
  const { startTurnTracker, advanceTurn, setTurnActor } = await loadSrc('engine/turns.ts');
  const { buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { grantCatalogItem } = await loadSrc('engine/itemsFacilities.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;

  const store = createInitialStore(compiled, { actorName: 'Eldrin' });
  const eldrin = store.actors[store.activeActorId];
  eldrin.role = 'pc';
  eldrin.faction = 'party';
  eldrin.playerControlled = true;
  eldrin.attr.DEX = 22; // +6 mod -> AC 16
  eldrin.res.hp = 20;
  eldrin.resMax.hp = 20;

  const lyra = createInitialActor(compiled, 'ally_1', 'Lyra', { role: 'ally', seed: 50 });
  lyra.faction = 'party';
  lyra.attr.STR = 16;
  lyra.res.hp = 4;
  lyra.resMax.hp = 16;
  store.actors[lyra.id] = lyra;
  grantCatalogItem(compiled, store, lyra.id, 'potion_of_healing');

  const goblin = createInitialActor(compiled, 'npc_1', 'Goblin', { role: 'npc', seed: 51 });
  goblin.faction = 'monsters';
  goblin.attr.STR = 14;
  goblin.res.hp = 5;
  goblin.resMax.hp = 12;
  store.actors[goblin.id] = goblin;

  const goblin2 = createInitialActor(compiled, 'npc_2', 'Hobgoblin', { role: 'npc', seed: 52 });
  goblin2.faction = 'monsters';
  goblin2.res.hp = 12;
  goblin2.resMax.hp = 12;
  store.actors[goblin2.id] = goblin2;
  store.stateRev++;

  // 1. roles.npc has pb and critThreshold (no longer 100% auto-crit!)
  const gobComputed = getActorComputed(compiled, store, goblin.id);
  assert.equal(gobComputed.derived.critThreshold, 20);
  assert.ok(gobComputed.derived.pb >= 2);
  const nonCrit = runCheck(compiled, store, 'attack', { actorId: goblin.id, attr: 'STR', dc: 16, fixedRoll: 10 }, { rng: createRng(1) });
  assert.notEqual(nonCrit.outcomeId, 'crit', 'NPC rolling 10 must NOT auto-crit');

  // 2. buildAiPlannerPrompt lists only valid enemy targets for targeted attack_vs_derived
  const prompt = buildAiPlannerPrompt(compiled, store, goblin.id, 'The goblin snarls.');
  const atkLine = prompt.systemPrompt.split('\n').find((l) => l.includes('ai_npc_attack'));
  assert.ok(atkLine && atkLine.includes('Eldrin') && atkLine.includes('Lyra'), `Missing enemy targets:\n${atkLine}`);
  assert.ok(!atkLine.includes('Hobgoblin'), `Goblin must not target fellow NPC Hobgoblin:\n${atkLine}`);

  // 3. Targeted attack_vs_derived uses Eldrin's real AC (16), defers HP damage until commit
  const stagedAtk = await stageAiTurnPlan(compiled, store, {
    actorId: goblin.id,
    actionId: 'ai_npc_attack',
    targetId: eldrin.id,
    attr: 'STR',
    intent: 'lunges with a rusty scimitar',
    plannedBy: 'ai',
    rng: createRng(7),
  });
  assert.equal(stagedAtk.ok, true);
  assert.equal(stagedAtk.plan.dc, 16, `Expected target AC 16, got ${stagedAtk.plan.dc}`);
  assert.equal(stagedAtk.plan.targetName, 'Eldrin');
  assert.equal(eldrin.res.hp, 20, 'HP must not mutate during Stage 1');
  const atkCommit = commitPendingTurnPlan(compiled, store, { rng: createRng(8) });
  assert.equal(atkCommit.committed, true);
  if (stagedAtk.plan.outcomeId === 'hit' || stagedAtk.plan.outcomeId === 'crit') {
    assert.ok(eldrin.res.hp < 20, 'Hit/crit should deduct Eldrin HP on Stage 3 commit');
  }

  // 4. kind: 'item' (ai_drink_potion) defers consumption & healing until Stage 3 commit
  const stagedItem = await stageAiTurnPlan(compiled, store, {
    actorId: lyra.id,
    actionId: 'ai_drink_potion',
    intent: 'uncorks a healing potion behind a pillar',
    plannedBy: 'ai',
    rng: createRng(9),
  });
  assert.equal(stagedItem.ok, true);
  assert.equal(stagedItem.plan.kind, 'item');
  assert.equal(lyra.res.hp, 4, 'Potion must not heal during Stage 1');
  assert.ok(lyra.inventory.some((i) => i.key === 'potion_of_healing'), 'Potion must not be consumed during Stage 1');
  commitPendingTurnPlan(compiled, store, { rng: createRng(10) });
  assert.ok(lyra.res.hp > 4, 'Potion should heal Lyra on Stage 3 commit');
  assert.ok(!lyra.inventory.some((i) => i.key === 'potion_of_healing'), 'Potion should be consumed on Stage 3 commit');

  // 5. kind: 'narrative' (ai_parley_or_retreat) works for bloodied NPC
  const stagedNar = await stageAiTurnPlan(compiled, store, {
    actorId: goblin.id,
    actionId: 'ai_parley_or_retreat',
    targetId: eldrin.id,
    intent: 'drops its blade and begs for mercy',
    plannedBy: 'ai',
    rng: createRng(11),
  });
  assert.equal(stagedNar.ok, true);
  assert.equal(stagedNar.plan.kind, 'narrative');
  assert.ok(stagedNar.plan.cue.includes('begs for mercy'));
  commitPendingTurnPlan(compiled, store, { rng: createRng(11) });

  // 6. actionLocks: stunned NPC incapacitated; downed ally forced into death_save
  goblin.conditions.push({ key: 'stunned' });
  const stunnedPlan = await stageAiTurnPlan(compiled, store, { actorId: goblin.id, rng: createRng(12) });
  assert.equal(stunnedPlan.ok, true);
  assert.equal(stunnedPlan.plan.actionId, 'locked_incapacitated');
  goblin.conditions = [];

  lyra.res.hp = 0;
  const dsPlan = await stageAiTurnPlan(compiled, store, { actorId: lyra.id, rng: createRng(13) });
  assert.equal(dsPlan.ok, true);
  assert.equal(dsPlan.plan.actionId, 'ai_death_save');
  commitPendingTurnPlan(compiled, store, { rng: createRng(13) });

  // 7. skipTurnWhen skips 0 HP NPC in turn rotation
  goblin.res.hp = 0;
  store.stateRev++;
  startTurnTracker(compiled, store, { mode: 'spotlight', rng: createRng(14) });
  assert.ok(!store.turns.order.some((e) => e.actorId === goblin.id), '0 HP NPC should be skipped by startTurnTracker');

  // Re-add goblin at 0 HP and verify advanceTurn skips it
  store.turns.order.push({ actorId: goblin.id, pass: 1, init: 1 });
  setTurnActor(compiled, store, hobgoblinOrEldrin(eldrin.id, goblin2.id), { rng: createRng(15) });
  advanceTurn(compiled, store, { rng: createRng(16) });
  assert.notEqual(store.activeActorId, goblin.id, '0 HP NPC should be skipped by advanceTurn');

  // 8. POV-aware D&D 5.5 author_note
  setTurnActor(compiled, store, goblin2.id, { rng: createRng(17) });
  const npcAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(npcAn.includes('third-person'), `AI NPC turn should use third-person AN:\n${npcAn}`);
  assert.ok(!npcAn.includes('second-person'), `AI NPC turn must NOT use second-person AN:\n${npcAn}`);
  assert.ok(npcAn.includes('Player-Controlled (do NOT write actions, decisions, or dialogue for): Eldrin.'));

  setTurnActor(compiled, store, eldrin.id, { rng: createRng(18) });
  const pcAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(pcAn.includes('second-person'), `PC turn should use second-person AN:\n${pcAn}`);
});

function hobgoblinOrEldrin(_eldrinId, hobId) {
  return hobId;
}

test('AI-controlled turns invoke api.v1.generate via Play tab AI Action button, legacy save default, and turn advance', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({
    categories: lb.categories,
    entries: lb.entries,
    document: 'The Master clapped and demanded spotless tea service immediately.',
    onGenerate: async () => ({
      choices: [{
        message: {
          content: JSON.stringify({
            actionId: 'ai_service_chore',
            target: null,
            attr: 'Skill',
            intent: 'sprints to brew Assam tea with theatrical grace',
          }),
        },
      }],
    }),
  });

  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createInitialActor, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { startTurnTracker, advanceTurn } = await loadSrc('engine/turns.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();

  assert.equal(store.ui.aiPlannerEnabled, true, 'Fresh Maid RPG store defaults aiPlannerEnabled to true');

  // Legacy save without ui.aiPlannerEnabled defaults back to true
  const rawObj = JSON.parse(serializeStoreForStorage(store));
  delete rawObj.ui.aiPlannerEnabled;
  const restored = deserializeStoreFromStorage(compiled, rawObj);
  assert.equal(restored.ui.aiPlannerEnabled, true, 'Legacy save should default aiPlannerEnabled to true');

  const makoto = store.actors[store.activeActorId];
  makoto.name = 'Makoto';
  makoto.role = 'maid';
  const akane = createInitialActor(compiled, 'maid_2', 'Akane', { role: 'maid', seed: 77 });
  store.actors[akane.id] = akane;

  startTurnTracker(compiled, store, { mode: 'role_order', rng: createRng(1) });
  await mock.triggerHook('onBeforeContextBuild');
  assert.equal(mock.generateCalls.length, 1, 'First AI turn calls api.v1.generate automatically');
  assert.equal(store.ui.pendingTurnPlan?.plannedBy, 'ai');

  // Play tab renders '⏳ Planned (AI):' and clicking 'AI Action' re-invokes api.v1.generate
  const playNodes = collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  assert.ok(playNodes.length <= 120, `Play tab exceeded 120 nodes: ${playNodes.length}`);
  assert.ok(
    playNodes.some((n) => n.type === 'text' && String(n.text || '').includes('⏳ Planned (AI):')),
    'Play tab should show Planned (AI) status line'
  );
  const aiBtn = playNodes.find((n) => n.type === 'button' && n.text === 'AI Action');
  assert.ok(aiBtn, 'Play tab missing AI Action button');
  await aiBtn.callback();
  assert.equal(mock.generateCalls.length, 2, 'Clicking AI Action must call api.v1.generate');

  // Advancing to the next AI actor clears stale pendingTurnPlan and calls api.v1.generate for the new actor
  advanceTurn(compiled, store, { rng: createRng(2) });
  assert.equal(store.ui.pendingTurnPlan, null, 'Advancing turn must clear previous actor pendingTurnPlan');
  await mock.triggerHook('onBeforeContextBuild');
  assert.equal(mock.generateCalls.length, 3, 'Next AI actor turn must call api.v1.generate');
  assert.equal(store.ui.pendingTurnPlan?.actorId, store.activeActorId);
});

test('AI Action and onBeforeContextBuild act on the active turn actor even when viewing another character sheet', async () => {
  const triPath = path.join(ROOT, 'lorebooks', 'tri_state_core.lorebook');
  const lb = JSON.parse(fs.readFileSync(triPath, 'utf8'));
  const mock = createMockApi({
    categories: lb.categories,
    entries: lb.entries,
    onGenerate: async () => JSON.stringify({ actionId: 'ai_strike', targetId: 'pc_kyras', intent: 'lunges forward' }),
  });
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createInitialActor } = await loadSrc('state/store.ts');
  const { startTurnTracker, setTurnActor } = await loadSrc('engine/turns.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();

  const kyras = createInitialActor(compiled, 'pc_kyras', 'Kyras', { role: 'pc', faction: 'party', playerControlled: false, seed: 10 });
  const raider = createInitialActor(compiled, 'cr_raider_1', 'Raider 1', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 20 });
  store.actors = { [kyras.id]: kyras, [raider.id]: raider };
  store.activeActorId = kyras.id;
  store.stage.mode = 'combat';
  store.settings = { ...(store.settings || {}), batchAiTurns: false };

  startTurnTracker(compiled, store, { actorIds: [raider.id, kyras.id], rng: createRng(1) });
  setTurnActor(compiled, store, raider.id, { rng: createRng(1) });

  // User switches sidebar sheet to Kyras (even when Kyras.playerControlled is false!)
  store.activeActorId = kyras.id;
  await mock.triggerHook('onBeforeContextBuild');

  assert.equal(store.ui.pendingTurnPlan?.actorId, raider.id, 'onBeforeContextBuild must plan for Raider 1, not Kyras');
  assert.ok(store.ui.primedCue.startsWith('AI Turn (Raider 1):'), `Expected Raider 1 cue, got: ${store.ui.primedCue}`);

  // Clicking AI Action button on Play tab also targets Raider 1
  let playNodes = collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  const aiBtn = playNodes.find((n) => n.type === 'button' && n.text === 'AI Action');
  assert.ok(aiBtn, 'Play tab missing AI Action button during Raider 1 turn');
  await aiBtn.callback();
  assert.equal(store.ui.pendingTurnPlan?.actorId, raider.id, 'AI Action must plan for Raider 1, not Kyras');
  assert.ok(store.ui.primedCue.startsWith('AI Turn (Raider 1):'), `Expected Raider 1 cue, got: ${store.ui.primedCue}`);

  // Switching sidebar sheet to Kyras preserves Raider 1's active-turn plan (including when Kyras is playerControlled: true)
  kyras.playerControlled = true;
  playNodes = collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  const kyrasSwitch = playNodes.find((n) => n.type === 'button' && String(n.text || '').includes('Kyras'));
  if (kyrasSwitch) await kyrasSwitch.callback();
  assert.equal(store.ui.pendingTurnPlan?.actorId, raider.id, 'Switching sheet should not clear active turn actor plan');
});
