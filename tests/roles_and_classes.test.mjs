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
  const { DEFAULT_DND55_MANIFEST } = await loadSrc('presets/dnd55.ts');

  const badRoleCls = structuredClone(DEFAULT_DND55_MANIFEST);
  badRoleCls.roles.pc.allowedClasses = ['nonexistent_class'];
  assert.equal(validateManifest(badRoleCls).ok, false);

  const badClsRole = structuredClone(DEFAULT_DND55_MANIFEST);
  badClsRole.classes.fighter.allowedRoles = ['ghost_role'];
  assert.equal(validateManifest(badClsRole).ok, false);

  const badAst = structuredClone(DEFAULT_DND55_MANIFEST);
  badAst.classes.barbarian.derivedStatOverrides.ac.formulaExpr = '10 + (';
  assert.equal(validateManifest(badAst).ok, false);
});
