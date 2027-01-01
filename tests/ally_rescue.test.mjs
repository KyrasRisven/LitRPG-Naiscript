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

test('getEligibleRescueAllies finds allies in scene and excludes hostiles/offstage', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { getEligibleRescueAllies } = await loadSrc('engine/bodyGear.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const compiled = compileRuleset(core);
  const store = createInitialStore(compiled, { actorName: 'Aria', emptyActors: true });
  const aria = createInitialActor(compiled, 'pc_aria', 'Aria', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  const raider = createInitialActor(compiled, 'cr_raider', 'Raider', { role: 'creature', faction: 'hostile', seed: 2 });
  const offstageAlly = createInitialActor(compiled, 'comp_away', 'Away Companion', { role: 'companion', faction: 'party', seed: 3 });
  offstageAlly.inScene = false;
  store.actors = { [aria.id]: aria, [raider.id]: raider, [offstageAlly.id]: offstageAlly };
  store.activeActorId = aria.id;

  assert.equal(getEligibleRescueAllies(compiled, store, aria.id).length, 0);

  // Add an in-scene companion and a friendly neutral NPC
  const lyra = createInitialActor(compiled, 'comp_lyra', 'Lyra', { role: 'companion', faction: 'party', seed: 4 });
  const merchant = createInitialActor(compiled, 'npc_merch', 'Bram', { role: 'npc', faction: 'neutral', seed: 5 });
  store.actors[lyra.id] = lyra;
  store.actors[merchant.id] = merchant;
  store.relationships = [{ edgeType: 'trust', from: merchant.id, to: aria.id, value: 2 }];

  const allies = getEligibleRescueAllies(compiled, store, aria.id).map((a) => a.id);
  assert.ok(allies.includes(lyra.id));
  assert.ok(allies.includes(merchant.id));
  assert.ok(!allies.includes(raider.id));
  assert.ok(!allies.includes(offstageAlly.id));
});

test('Body tab disables Ally rescue button when no allies exist and enables it when allies are present', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { renderBodyTab } = await loadSrc('ui/tabs/bodyTab.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const compiled = compileRuleset(core);
  const store = createInitialStore(compiled, { actorName: 'Aria', emptyActors: true });
  const aria = createInitialActor(compiled, 'pc_aria', 'Aria', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  aria.activeRestraints = [{ key: 'ball_gag', durability: 45, tightness: 2 }];
  store.actors = { [aria.id]: aria };
  store.activeActorId = aria.id;

  // Solo -> Ally rescue button disabled and has no callback
  const soloNodes = collectUiNodes(renderBodyTab(compiled, store, { onEscape: () => {} }));
  assert.ok(soloNodes.length <= 120);
  for (const n of soloNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
  const soloBtn = soloNodes.find((n) => n.type === 'button' && n.text === 'Ally rescue');
  assert.ok(soloBtn, 'Expected Ally rescue button');
  assert.equal(soloBtn.disabled, true);
  assert.equal(soloBtn.callback, undefined);

  // With ally in scene -> enabled with disableWhileCallbackRunning
  const lyra = createInitialActor(compiled, 'comp_lyra', 'Lyra', { role: 'companion', faction: 'party', seed: 2 });
  store.actors[lyra.id] = lyra;
  const allyNodes = collectUiNodes(renderBodyTab(compiled, store, { onEscape: () => {} }));
  const allyBtn = allyNodes.find((n) => n.type === 'button' && n.text === 'Ally rescue');
  assert.ok(allyBtn);
  assert.notEqual(allyBtn.disabled, true);
  assert.equal(allyBtn.disableWhileCallbackRunning, true);
  assert.equal(typeof allyBtn.callback, 'function');
});

test('buildAllyRescuePrompt and parseAllyRescueJson enforce present/able/willing and handle malformed output', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { buildAllyRescuePrompt, parseAllyRescueJson } = await loadSrc('engine/bodyGear.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const compiled = compileRuleset(core);
  const store = createInitialStore(compiled, { actorName: 'Aria', emptyActors: true });
  const aria = createInitialActor(compiled, 'pc_aria', 'Aria', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  aria.activeRestraints = [{ key: 'ball_gag', durability: 45, tightness: 2 }];
  const lyra = createInitialActor(compiled, 'comp_lyra', 'Lyra', { role: 'companion', faction: 'party', seed: 2 });
  store.actors = { [aria.id]: aria, [lyra.id]: lyra };
  store.activeActorId = aria.id;

  const built = buildAllyRescuePrompt(compiled, store, aria.id, 'ball_gag', 'Lyra rushes to the cell door with a small brass key.');
  assert.ok(built.userPrompt.includes('Lyra'));
  assert.ok(built.userPrompt.includes('brass key'));

  // Fenced valid approval
  const ok = parseAllyRescueJson(
    '```json\n{"canRescue":true,"rescuerId":"comp_lyra","rescuerName":"Lyra","present":true,"able":true,"willing":true,"reason":"Lyra has the key and wants to help.","cue":"Lyra quickly unbuckles the gag."}\n```',
    built.allies
  );
  assert.equal(ok.canRescue, true);
  assert.equal(ok.rescuerId, 'comp_lyra');
  assert.equal(ok.rescuerName, 'Lyra');

  // Even if canRescue:true, willing:false forces denial
  const unwilling = parseAllyRescueJson(
    '{"canRescue":true,"rescuerName":"Lyra","present":true,"able":true,"willing":false,"reason":"Lyra hesitates."}',
    built.allies
  );
  assert.equal(unwilling.canRescue, false);

  // Malformed JSON safely denies
  const bad = parseAllyRescueJson('not valid json', built.allies);
  assert.equal(bad.canRescue, false);
});

test('host runs AI call on Ally rescue, denies when unable/unwilling, rescues when approved, and blocks when no allies', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createInitialActor } = await loadSrc('state/store.ts');
  const { renderBodyTab } = await loadSrc('ui/tabs/bodyTab.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  let aiReply = JSON.stringify({
    canRescue: false,
    rescuerId: 'comp_lyra',
    rescuerName: 'Lyra',
    present: true,
    able: false,
    willing: true,
    reason: 'Lyra is pinned down behind the crates.',
    cue: 'Lyra strains to reach Aria but cannot break cover.',
  });
  const mock = createMockApi({
    document: 'Aria is gagged while Lyra crouches behind the crates across the alley.',
    documentEditGranted: true,
    storyEditGranted: true,
    onGenerate: async () => aiReply,
  });
  const host = await registerInterpreterHost(mock.api, { defaultManifest: core });
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();

  const aria = createInitialActor(compiled, 'pc_aria', 'Aria', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  aria.activeRestraints = [{ key: 'ball_gag', durability: 45, tightness: 2 }];
  store.actors = { [aria.id]: aria };
  store.activeActorId = aria.id;

  // Switch to Body tab -> Ally rescue is disabled with no allies
  await mock.triggerHook('onBeforeContextBuild');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates.at(-1)[0]);
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Body').callback();
  let nodes = getLastPanel();
  const disabledBtn = nodes.find((n) => n.type === 'button' && n.text === 'Ally rescue');
  assert.equal(disabledBtn?.disabled, true);
  assert.equal(mock.generateCalls.length, 0);

  // Add Lyra, re-render, click Ally rescue -> AI denies (pinned down)
  const lyra = createInitialActor(compiled, 'comp_lyra', 'Lyra', { role: 'companion', faction: 'party', seed: 2 });
  store.actors[lyra.id] = lyra;
  store.stateRev++;
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Body').callback();
  nodes = getLastPanel();
  await nodes.find((n) => n.type === 'button' && n.text === 'Ally rescue').callback();
  assert.equal(mock.generateCalls.length, 1);
  assert.equal(aria.activeRestraints.length, 1, 'Restraint must remain when AI denies rescue');
  assert.ok(store.ui.primedCue.includes('cannot break cover'));

  // Now AI approves rescue -> restraint removed and cue primed
  aiReply = JSON.stringify({
    canRescue: true,
    rescuerId: 'comp_lyra',
    rescuerName: 'Lyra',
    present: true,
    able: true,
    willing: true,
    reason: 'Lyra reaches Aria safely and unbuckles the clasp.',
    cue: 'Lyra dashes in and swiftly unbuckles the ball gag from Aria.',
  });
  nodes = getLastPanel();
  await nodes.find((n) => n.type === 'button' && n.text === 'Ally rescue').callback();
  assert.equal(mock.generateCalls.length, 2);
  assert.equal(aria.activeRestraints.length, 0, 'Approved Ally rescue must free Aria');
  assert.ok(store.ui.primedCue.includes('unbuckles the ball gag'));

  // Also ensure Velvet Labyrinth explicit dcExpr still rolls with rescuer after approval
  const vl = loadLorebookManifest('velvet_labyrinth.lorebook');
  const vlComp = (await loadSrc('manifest/compiler.ts')).compileRuleset(vl);
  const vlStore = (await loadSrc('state/store.ts')).createInitialStore(vlComp, { actorName: 'Elena', emptyActors: true });
  const elena = createInitialActor(vlComp, 'pc_elena', 'Elena', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  const ally = createInitialActor(vlComp, 'comp_ally', 'Sera', { role: 'companion', faction: 'party', seed: 2 });
  elena.activeRestraints = [{ key: 'crystal_cuffs', durability: 80, tightness: 2 }];
  vlStore.actors = { [elena.id]: elena, [ally.id]: ally };
  vlStore.activeActorId = elena.id;
  const { attemptEscape } = await loadSrc('engine/bodyGear.ts');
  const dcRes = attemptEscape(vlComp, vlStore, elena.id, 'crystal_cuffs', 'ally_rescue', { rescueApproved: true, rescuerId: ally.id, fixedRoll: 20 });
  assert.equal(typeof dcRes.escaped, 'boolean');
  assert.ok(renderBodyTab(vlComp, vlStore, {}).length > 0);
});
