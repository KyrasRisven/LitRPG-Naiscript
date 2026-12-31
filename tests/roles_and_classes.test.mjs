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

test('Maid RPG isolates Master vs Maid vs Butler vs NPC resources, gear, spends, hooks, and classes', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { executeSpendAction } = await loadSrc('engine/transactions.ts');
  const { dispatchHooks } = await loadSrc('engine/hooks.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;

  const store = createInitialStore(compiled, { actorName: 'Nejiri' });
  const masterId = 'master_1';
  store.actors[masterId] = createInitialActor(compiled, masterId, 'Nejiri', { role: 'master' });
  store.activeActorId = masterId;
  const master = store.actors[masterId];

  // Master starts with Power Sources=2 and no Maid Uniform
  assert.equal(master.res.powerSources, 2);
  assert.equal(master.inventory.length, 0);

  // Master Play tab shows Power Sources and hides Favor
  store.ui.activeTab = 'play';
  const masterPlayText = collectUiNodes(renderSidebarPanel(compiled, store, {})).map((n) => n.text || n.title || '').join(' | ');
  assert.ok(masterPlayText.includes('Power Sources'), 'Master Play tab should show Power Sources');
  assert.ok(!masterPlayText.includes('Favor:'), 'Master Play tab should hide Favor');
  assert.ok(masterPlayText.includes('Master Commands'), 'Master Play tab should show Master Commands group');

  // Master Body tab hides Maid Uniform
  store.ui.activeTab = 'body';
  const masterBodyText = collectUiNodes(renderSidebarPanel(compiled, store, {})).map((n) => n.text || n.title || '').join(' | ');
  assert.ok(!masterBodyText.includes('Maid Uniform'), 'Master Body tab should hide Maid Uniform');

  // Master Roll tab shows Session Order and blocks Maid-only spends
  store.ui.activeTab = 'roll';
  const masterRollText = collectUiNodes(renderSidebarPanel(compiled, store, {})).map((n) => n.text || n.title || '').join(' | ');
  assert.ok(masterRollText.includes('Session Order'), 'Master Roll tab should show Session Order');
  const badMaidSpend = await executeSpendAction(compiled, store, 'costume_change', { actorId: masterId });
  assert.equal(badMaidSpend.ok, false, 'Master must not use Maid-only costume_change');

  // Master can only pick Master Types, rejects Maid Types
  const badMasterClass = await runSlashCommand(compiled, store, '/class set lolita');
  assert.equal(badMasterClass.ok, false);
  const okMasterClass = await runSlashCommand(compiled, store, '/class set aristocrat');
  assert.equal(okMasterClass.ok, true);
  assert.deepEqual(master.archetypes, ['Aristocrat']);
  assert.ok(buildMemoryBlock(compiled, store).includes('High Command'), 'Memory should include unlocked class feature');

  // Verify node budget & widget validity across ALL tabs for Master
  for (const tab of ['play', 'roll', 'sheet', 'body', 'system']) {
    store.ui.activeTab = tab;
    const nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
    assert.ok(nodes.length <= 120, `Master tab '${tab}' exceeded 120 nodes: ${nodes.length}`);
    for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }

  // Maid shows Favor & Maid Uniform, hides Power Sources, rejects Master spend & Master class
  const maidId = 'maid_1';
  store.actors[maidId] = createInitialActor(compiled, maidId, 'Hizumi', { role: 'maid' });
  store.activeActorId = maidId;
  store.ui.activeTab = 'play';
  const maidPlayText = collectUiNodes(renderSidebarPanel(compiled, store, {})).map((n) => n.text || n.title || '').join(' | ');
  assert.ok(maidPlayText.includes('Favor'), 'Maid Play tab should show Favor');
  assert.ok(!maidPlayText.includes('Power Sources'), 'Maid Play tab should hide Power Sources');
  store.ui.activeTab = 'body';
  const maidBodyText = collectUiNodes(renderSidebarPanel(compiled, store, {})).map((n) => n.text || n.title || '').join(' | ');
  assert.ok(maidBodyText.includes('Maid Uniform'), 'Maid Body tab should show Maid Uniform');
  const badMasterSpend = await executeSpendAction(compiled, store, 'session_order', { actorId: maidId });
  assert.equal(badMasterSpend.ok, false, 'Maid must not use Master-only session_order');
  assert.equal((await runSlashCommand(compiled, store, '/class set aristocrat')).ok, false);

  // Head Maid role hook fires via dispatchHooks
  const hmId = 'hm_1';
  store.actors[hmId] = createInitialActor(compiled, hmId, 'Sakuya', { role: 'head_maid' });
  store.actors[hmId].res.stress = 19;
  const hookRes = dispatchHooks(compiled, store, 'onResourceDelta', {
    actor: store.actors[hmId],
    self: store.actors[hmId],
    res: store.actors[hmId].res,
    derived: { spirit: 20 },
    tx: { resource: 'stress', delta: 5 },
  });
  assert.ok(hookRes.cues.some((c) => c.includes('Head Maid may suppress Stress Explosion')));

  // NPC cannot pick classes
  const npcId = 'npc_1';
  store.actors[npcId] = createInitialActor(compiled, npcId, 'Visitor', { role: 'npc' });
  store.activeActorId = npcId;
  assert.equal((await runSlashCommand(compiled, store, '/class set lolita')).ok, false);
});

test('D&D 5.5 SRD supports roles (pc, ally, npc), 12 classes with Hit Die HP, AC overrides, level-up features, and multiclassing', async () => {
  const lb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;
  assert.equal(Object.keys(compiled.manifest.classes || {}).length, 12);

  const store = createInitialStore(compiled, { actorName: 'Kael' });
  const hero = store.actors[store.activeActorId];
  assert.equal(hero.role, 'pc');
  hero.attr.DEX = 14; // +2
  hero.attr.CON = 16; // +3
  hero.attr.INT = 12; // +1
  store.stateRev++;

  // Barbarian: d12 HP (12+3=15), Unarmored Defense AC (10+2+3=15), Rage at Lv.1
  const barbRes = await runSlashCommand(compiled, store, '/class set barbarian');
  assert.equal(barbRes.ok, true);
  assert.equal(hero.resMax.hp, 15);
  assert.equal(getActorComputed(compiled, store, hero.id).derived.ac, 15);
  assert.ok(hero.inventory.some((i) => i.key === 'greataxe'));
  assert.ok(buildMemoryBlock(compiled, store).includes('Rage'));

  // Level up unlocks Reckless Attack (Lv.2) and increases HP by 7 + CON(3) = 10 -> 25
  const lvlRes = await runSlashCommand(compiled, store, '/class levelup');
  assert.equal(lvlRes.ok, true);
  assert.ok(lvlRes.message.includes('Reckless Attack'));
  assert.equal(hero.resMax.hp, 25);

  // Multiclass add Wizard
  const mcRes = await runSlashCommand(compiled, store, '/class add wizard');
  assert.equal(mcRes.ok, true);
  assert.deepEqual(hero.archetypes, ['Barbarian', 'Wizard']);

  // Switch to NPC: strips classes, hides hitDice/coins, rejects class set
  const npcRoleRes = await runSlashCommand(compiled, store, '/role npc');
  assert.equal(npcRoleRes.ok, true);
  assert.deepEqual(hero.archetypes, []);
  assert.equal((await runSlashCommand(compiled, store, '/class set fighter')).ok, false);
  store.ui.activeTab = 'play';
  const npcPlayText = collectUiNodes(renderSidebarPanel(compiled, store, {})).map((n) => n.text || '').join(' | ');
  assert.ok(!npcPlayText.includes('Hit Dice') && !npcPlayText.includes('Coins'));

  // Node budget & widget validity across all tabs for D&D PC & NPC
  for (const role of ['pc', 'npc']) {
    await runSlashCommand(compiled, store, `/role ${role}`);
    for (const tab of ['play', 'roll', 'sheet', 'body', 'system']) {
      store.ui.activeTab = tab;
      const nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
      assert.ok(nodes.length <= 120, `D&D ${role} tab '${tab}' exceeded 120 nodes: ${nodes.length}`);
      for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
    }
  }
});

test('validator catches invalid role.allowedClasses, class.allowedRoles, and bad override ASTs', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const dndLb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const entry = dndLb.entries.find((e) => e.text.includes('LITRPG_LB_RULESET_MANIFEST'));
  const start = entry.text.indexOf('<!-- LITRPG_DATA_START -->') + '<!-- LITRPG_DATA_START -->'.length;
  const end = entry.text.indexOf('<!-- LITRPG_DATA_END -->');
  const dndManifest = JSON.parse(entry.text.slice(start, end).trim());

  const badRoleCls = structuredClone(dndManifest);
  badRoleCls.roles.pc.allowedClasses = ['nonexistent_class'];
  assert.equal(validateManifest(badRoleCls).ok, false);

  const badClsRole = structuredClone(dndManifest);
  badClsRole.classes.fighter.allowedRoles = ['ghost_role'];
  assert.equal(validateManifest(badClsRole).ok, false);

  const badAst = structuredClone(dndManifest);
  badAst.classes.barbarian.derivedStatOverrides.ac.formulaExpr = '10 + (';
  assert.equal(validateManifest(badAst).ok, false);

  const badHintType = structuredClone(dndManifest);
  badHintType.roles.pc.aiBehaviorHints = 'not an array';
  assert.equal(validateManifest(badHintType).ok, false);

  const badHintEmpty = structuredClone(dndManifest);
  badHintEmpty.classes.wizard.aiBehaviorHints = ['valid hint', '   '];
  assert.equal(validateManifest(badHintEmpty).ok, false);
});

test('AI behavior hints roll from Maid RPG roles and D&D 5.5 classes, surface for in-scene cast, and persist /behavior commands', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const dndLb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // Maid RPG: all 7 roles define hints
  const maidMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const maidCompiled = (await loadManifestFromLorebook(maidMock.api, {})).compiled;
  for (const rKey of ['maid', 'head_maid', 'butler', 'master', 'apprentice_maid', 'apprentice_butler', 'npc']) {
    const hints = maidCompiled.manifest.roles[rKey]?.aiBehaviorHints;
    assert.ok(Array.isArray(hints) && hints.length >= 4, `Maid role '${rKey}' missing aiBehaviorHints`);
  }
  assert.ok(
    maidCompiled.manifest.roles.maid.aiBehaviorHints.some((h) => /fight other maids/i.test(h)),
    'Expected rival-fighting behavior hint on Maid role'
  );

  const mStore = createInitialStore(maidCompiled, { actorName: 'Makoto', seed: 11 });
  const maid1 = mStore.actors[mStore.activeActorId];
  assert.ok(maidCompiled.manifest.roles.maid.aiBehaviorHints.includes(maid1.flags.aiBehaviorHint));

  // Second maid in scene surfaces via In Scene (Maid): ... Behavior: ...
  const rival = createInitialActor(maidCompiled, 'maid_2', 'Akane', { role: 'maid', seed: 22 });
  mStore.actors[rival.id] = rival;
  const master = createInitialActor(maidCompiled, 'master_1', 'Sir James', { role: 'master', seed: 33 });
  mStore.actors[master.id] = master;
  const mem = buildMemoryBlock(maidCompiled, mStore);
  assert.ok(mem.includes(`In Scene (Maid): Akane`), `Missing rival maid in Memory:\n${mem}`);
  assert.ok(mem.includes(`Behavior: ${rival.flags.aiBehaviorHint}`), `Missing rival maid hint in Memory:\n${mem}`);
  assert.ok(mem.includes(`Behavior: ${master.flags.aiBehaviorHint}`), `Missing Master hint in storyteller prompt:\n${mem}`);
  assert.ok(!mem.includes('In Scene (Master): Sir James'), `Master should not be duplicated in In Scene:\n${mem}`);

  // /behavior roll / set / clear + storage persistence of cleared value
  const prevHint = maid1.flags.aiBehaviorHint;
  const rolled = await runSlashCommand(maidCompiled, mStore, '/behavior roll', { rng: createRng(99) });
  assert.equal(rolled.ok, true);
  assert.notEqual(maid1.flags.aiBehaviorHint, prevHint);

  const custom = await runSlashCommand(maidCompiled, mStore, '/behavior set fiercely guards the tea cart');
  assert.equal(custom.ok, true);
  assert.equal(maid1.flags.aiBehaviorHint, 'fiercely guards the tea cart');

  const cleared = await runSlashCommand(maidCompiled, mStore, '/behavior clear');
  assert.equal(cleared.ok, true);
  assert.equal(maid1.flags.aiBehaviorHint, '');
  const restored = deserializeStoreFromStorage(maidCompiled, serializeStoreForStorage(mStore));
  assert.equal(restored.actors[restored.activeActorId].flags.aiBehaviorHint, '', 'Cleared hint must stay cleared across reload');

  // D&D 5.5: all 12 classes define hints and class switching rolls from that class pool
  const dndMock = createMockApi({ categories: dndLb.categories, entries: dndLb.entries });
  const dndCompiled = (await loadManifestFromLorebook(dndMock.api, {})).compiled;
  for (const cKey of ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard']) {
    const hints = dndCompiled.manifest.classes[cKey]?.aiBehaviorHints;
    assert.ok(Array.isArray(hints) && hints.length >= 4, `D&D class '${cKey}' missing aiBehaviorHints`);
  }
  const dStore = createInitialStore(dndCompiled, { actorName: 'Eldrin', seed: 44 });
  await runSlashCommand(dndCompiled, dStore, '/class set wizard', { rng: createRng(45) });
  const wiz = dStore.actors[dStore.activeActorId];
  assert.ok(dndCompiled.manifest.classes.wizard.aiBehaviorHints.includes(wiz.flags.aiBehaviorHint));
  await runSlashCommand(dndCompiled, dStore, '/class set barbarian', { rng: createRng(46) });
  assert.ok(dndCompiled.manifest.classes.barbarian.aiBehaviorHints.includes(wiz.flags.aiBehaviorHint));

  // Sheet tab renders AI Behavior and Reroll Behavior within 120 nodes
  dStore.ui.activeTab = 'sheet';
  const nodes = collectUiNodes(renderSidebarPanel(dndCompiled, dStore, {}));
  assert.ok(nodes.length <= 120, `Sheet tab exceeded 120 nodes: ${nodes.length}`);
  assert.ok(nodes.some((n) => n.type === 'text' && String(n.text).startsWith('AI Behavior: ')));
  assert.ok(nodes.some((n) => n.type === 'button' && n.text === 'Reroll Behavior'));
});

test('playerControlled flag suppresses AI behavior hints in Memory, blocks /behavior edits, persists, and toggles on Sheet tab', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const maidMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore, createInitialActor, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const compiled = (await loadManifestFromLorebook(maidMock.api, {})).compiled;
  const store = createInitialStore(compiled, { actorName: 'Makoto', seed: 12 });
  const maid = store.actors[store.activeActorId];
  assert.ok(maid.flags.aiBehaviorHint, 'Default AI-controlled actor should have a rolled hint');

  // Enable player control
  const onRes = await runSlashCommand(compiled, store, '/player on');
  assert.equal(onRes.ok, true);
  assert.equal(maid.playerControlled, true);
  assert.equal(maid.flags.aiBehaviorHint, '');

  // Blocks /behavior roll and /behavior set
  assert.equal((await runSlashCommand(compiled, store, '/behavior roll')).ok, false);
  assert.equal((await runSlashCommand(compiled, store, '/behavior set sneaky')).ok, false);
  assert.equal(maid.flags.aiBehaviorHint, '');

  // Stays empty across role change and class set
  await runSlashCommand(compiled, store, '/role head_maid', { rng: createRng(13) });
  await runSlashCommand(compiled, store, '/class set pure', { rng: createRng(14) });
  assert.equal(maid.flags.aiBehaviorHint, '');

  // Even if manually injected, Memory never emits AI Behavior for playerControlled actor
  maid.flags.aiBehaviorHint = 'should never appear';
  const memActive = buildMemoryBlock(compiled, store);
  assert.ok(memActive.includes('· Player'), `Expected Player tag on Character line:\n${memActive}`);
  assert.ok(!memActive.includes('AI Behavior:'), `Player-controlled actor leaked AI Behavior:\n${memActive}`);
  assert.ok(!memActive.includes('should never appear'));

  // Also suppressed when appearing as an In Scene actor
  const other = createInitialActor(compiled, 'maid_2', 'Akane', { role: 'maid', seed: 15 });
  store.actors[other.id] = other;
  store.activeActorId = other.id;
  const memOther = buildMemoryBlock(compiled, store);
  assert.ok(memOther.includes('In Scene (Head Maid): Makoto'), `Missing player actor in In Scene:\n${memOther}`);
  assert.ok(memOther.includes('Player-Controlled'), `Missing Player-Controlled tag in In Scene:\n${memOther}`);
  assert.ok(!memOther.includes('should never appear'), `In Scene leaked Behavior hint for player actor:\n${memOther}`);

  // Persist across reload without backfilling hint
  maid.flags.aiBehaviorHint = '';
  const restored = deserializeStoreFromStorage(compiled, serializeStoreForStorage(store));
  assert.equal(restored.actors[maid.id].playerControlled, true);
  assert.equal(restored.actors[maid.id].flags.aiBehaviorHint, '');

  // Sheet tab shows Player Controlled ✓ and hides Reroll Behavior within 120 nodes
  restored.activeActorId = maid.id;
  restored.ui.activeTab = 'sheet';
  const pNodes = collectUiNodes(renderSidebarPanel(compiled, restored, {}));
  assert.ok(pNodes.length <= 120, `Sheet tab exceeded 120 nodes: ${pNodes.length}`);
  assert.ok(pNodes.some((n) => n.type === 'button' && n.text === 'Player Controlled ✓'));
  assert.ok(!pNodes.some((n) => n.type === 'button' && n.text === 'Reroll Behavior'));

  // Turning off re-enables AI control and rolls a hint
  const offRes = await runSlashCommand(compiled, restored, '/player off', { rng: createRng(16) });
  assert.equal(offRes.ok, true);
  assert.equal(restored.actors[maid.id].playerControlled, false);
  assert.ok(restored.actors[maid.id].flags.aiBehaviorHint, 'Disabling player control should roll an AI behavior hint');
  const aNodes = collectUiNodes(renderSidebarPanel(compiled, restored, {}));
  assert.ok(aNodes.some((n) => n.type === 'button' && n.text === 'AI Controlled'));
  assert.ok(aNodes.some((n) => n.type === 'button' && n.text === 'Reroll Behavior'));
});
