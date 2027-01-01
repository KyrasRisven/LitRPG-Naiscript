import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';
import { DND55_MANIFEST, MAID_MANIFEST, ERO_TRAP_OVERLAY_MANIFEST } from './helpers/fixtures.mjs';

function makeManifestEntry(id, displayName, category, manifestObj) {
  return {
    id,
    displayName,
    category,
    enabled: false,
    text: `##<!-- LITRPG_LB_RULESET_MANIFEST -->\n<!-- LITRPG_DATA_START -->\n${JSON.stringify(manifestObj)}\n<!-- LITRPG_DATA_END -->`,
  };
}

function makeThreeRulesetMock() {
  const velvetOverwrite = { ...ERO_TRAP_OVERLAY_MANIFEST, id: 'velvet_overwrite', name: 'Velvet Overwrite', lorebookModeDefault: 'overwrite' };
  return createMockApi({
    categories: [
      { id: 'cat-dnd', name: 'D&D 5.5 SRD Database', enabled: true },
      { id: 'cat-maid', name: 'Maid RPG Database', enabled: true },
      { id: 'cat-velvet', name: 'Velvet Labyrinth Database', enabled: true },
      { id: 'cat-velvet-ow', name: 'Velvet Overwrite Database', enabled: true },
    ],
    entries: [
      makeManifestEntry('m-dnd', 'LitRPG: Ruleset Manifest', 'cat-dnd', DND55_MANIFEST),
      { id: 'i-dnd', displayName: 'D&D Items', category: 'cat-dnd', enabled: false, text: '##<!-- LITRPG_LB_ITEMS_DETAILS -->\n[]' },
      { id: 's-dnd', displayName: 'LitRPG Table: Mishaps [1-500]', category: 'cat-dnd', enabled: false, text: '1-500\tDND_MISHAP\t' },

      makeManifestEntry('m-maid', 'LitRPG: Ruleset Manifest (Maid)', 'cat-maid', MAID_MANIFEST),
      { id: 'i-maid', displayName: 'Maid Items', category: 'cat-maid', enabled: false, text: '##<!-- LITRPG_LB_ITEMS_DETAILS -->\n[]' },
      { id: 's-maid', displayName: 'LitRPG Table: Mishaps [1-500]', category: 'cat-maid', enabled: false, text: '1-500\tMAID_MISHAP\t' },

      makeManifestEntry('m-velvet', 'LitRPG: Ruleset Manifest (Velvet)', 'cat-velvet', ERO_TRAP_OVERLAY_MANIFEST),
      { id: 'i-velvet', displayName: 'Velvet Items', category: 'cat-velvet', enabled: false, text: '##<!-- LITRPG_LB_ITEMS_DETAILS -->\n[]' },

      makeManifestEntry('m-velvet-ow', 'LitRPG: Ruleset Manifest (Velvet OW)', 'cat-velvet-ow', velvetOverwrite),
      { id: 'i-velvet-ow', displayName: 'Velvet OW Items', category: 'cat-velvet-ow', enabled: false, text: '##<!-- LITRPG_LB_ITEMS_DETAILS -->\n[]' },
    ],
  });
}

test('multi-manifest: discoverLorebookManifests finds all manifests with exact category IDs and names', async () => {
  const { discoverLorebookManifests } = await loadSrc('host/lorebook.ts');
  const mock = makeThreeRulesetMock();
  const { manifests, errors } = await discoverLorebookManifests(mock.api);
  assert.equal(errors.length, 0);
  assert.equal(manifests.length, 4);
  assert.deepEqual(
    manifests.map((m) => [m.id, m.categoryId, m.categoryName]),
    [
      ['dnd55_srd', 'cat-dnd', 'D&D 5.5 SRD Database'],
      ['maid_rpg', 'cat-maid', 'Maid RPG Database'],
      ['velvet_labyrinth', 'cat-velvet', 'Velvet Labyrinth Database'],
      ['velvet_overwrite', 'cat-velvet-ow', 'Velvet Overwrite Database'],
    ]
  );
});

test('multi-manifest: selecting maid_rpg loads ONLY Maid category entries and Maid shard', async () => {
  const { loadManifestFromLorebook, createLorebookShardReader } = await loadSrc('host/lorebook.ts');
  const mock = makeThreeRulesetMock();
  const loaded = await loadManifestFromLorebook(mock.api, {}, { selectedManifestId: 'maid_rpg' });
  assert.equal(loaded.ok, true);
  assert.equal(loaded.activeCategoryId, 'cat-maid');
  assert.deepEqual(loaded.categoryChain, ['cat-maid']);
  assert.deepEqual(loaded.catalogs.entries.map((e) => e.displayName), ['Maid Items', 'LitRPG Table: Mishaps [1-500]']);

  const readShard = createLorebookShardReader(mock.api, loaded.activeCategoryId);
  const shard = await readShard('LitRPG Table: Mishaps [1-500]');
  assert.ok(shard?.text.includes('MAID_MISHAP'));
});

test('multi-manifest: merge overlay resolves extends from another category and scopes to [base, overlay]', async () => {
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const mock = makeThreeRulesetMock();
  const loaded = await loadManifestFromLorebook(mock.api, {}, { selectedManifestId: 'velvet_labyrinth' });
  assert.equal(loaded.ok, true);
  assert.deepEqual(loaded.categoryChain, ['cat-dnd', 'cat-velvet']);
  const names = loaded.catalogs.entries.map((e) => e.displayName);
  assert.ok(names.includes('D&D Items'));
  assert.ok(names.includes('Velvet Items'));
  assert.equal(names.includes('Maid Items'), false);
});

test('multi-manifest: overwrite mode loads ONLY active manifest category even when extends is set', async () => {
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const mock = makeThreeRulesetMock();
  const loaded = await loadManifestFromLorebook(mock.api, {}, { selectedManifestId: 'velvet_overwrite' });
  assert.equal(loaded.ok, true);
  assert.deepEqual(loaded.categoryChain, ['cat-velvet-ow']);
  assert.deepEqual(loaded.catalogs.entries.map((e) => e.displayName), ['Velvet OW Items']);
});

test('multi-manifest: System tab renders switcher buttons cleanly within 120 nodes', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const mock = makeThreeRulesetMock();
  const host = await registerInterpreterHost(mock.api, { defaultManifest: DND55_MANIFEST });
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();
  assert.equal(store.availableManifests.length, 4);
  store.ui.activeTab = 'system';
  const panel = renderSidebarPanel(compiled, store, {});
  const nodes = collectUiNodes(panel);
  assert.ok(nodes.length <= 120, `System tab exceeded 120 nodes (${nodes.length})`);
  for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
  assert.ok(nodes.some((n) => n.type === 'button' && n.text === 'Maid RPG'));
});

test('multi-manifest: loading a new lorebook clears existing characters and shows create-character prompt in character bar', async () => {
  const mock = makeThreeRulesetMock();
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const host = await registerInterpreterHost(mock.api, { defaultManifest: DND55_MANIFEST });
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  const getLastBar = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][1]);

  // Give initial character a custom name (auto-selects leaf expansion velvet_labyrinth over base dnd55_srd)
  const first = host.getState();
  const initialId = first.compiled.id;
  assert.equal(initialId, 'velvet_labyrinth');
  first.store.actors[first.store.activeActorId].name = 'Eldrin';
  assert.equal(Object.keys(first.store.actors).length, 1);

  // Switch to System tab and test two-step confirmation on Reload LB (Cancel keeps Eldrin intact)
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'System').callback();
  let sysNodes = getLastPanel();
  await sysNodes.find((n) => n.type === 'button' && n.text === 'Reload LB').callback();
  sysNodes = getLastPanel();
  assert.ok(sysNodes.length <= 120, `System tab with reload confirm exceeded 120 nodes (${sysNodes.length})`);
  assert.ok(sysNodes.some((n) => n.type === 'button' && n.text === 'Confirm Reload'), 'Reload LB must require confirmation');
  await sysNodes.find((n) => n.type === 'button' && n.text === 'Cancel').callback();
  assert.equal(host.getState().compiled.id, initialId);
  assert.equal(Object.keys(host.getState().store.actors).length, 1, 'Cancel must not clear characters');

  // Click 'Maid RPG' -> opens two-step confirm WITHOUT switching or clearing Eldrin yet
  sysNodes = getLastPanel();
  await sysNodes.find((n) => n.type === 'button' && n.text === 'Maid RPG').callback();
  sysNodes = getLastPanel();
  assert.ok(sysNodes.length <= 120, `System tab with switch confirm exceeded 120 nodes (${sysNodes.length})`);
  assert.equal(host.getState().compiled.id, initialId, 'Must not switch before confirmation');
  assert.equal(Object.keys(host.getState().store.actors).length, 1, 'Must not clear Eldrin before confirmation');
  const confirmSwitchBtn = sysNodes.find((n) => n.type === 'button' && n.text === 'Confirm Switch');
  assert.ok(confirmSwitchBtn, 'Expected Confirm Switch button');
  await confirmSwitchBtn.callback();

  const switched = host.getState();
  assert.equal(switched.compiled.id, 'maid_rpg');
  assert.equal(Object.keys(switched.store.actors).length, 0, 'Existing characters must be cleared on lorebook switch');
  assert.equal(switched.store.activeActorId, '');

  // Character bar & bottom bar show create-character prompt and stay within 120 valid nodes
  const barNodes = getLastBar();
  assert.ok(barNodes.some((n) => n.type === 'text' && String(n.text || '').includes('No character')));
  const { renderSidebarHeader } = await loadSrc('ui/headerAndBar.ts');
  switched.compiled.manifest.ui = { ...(switched.compiled.manifest.ui || {}), actorSwitcher: true };
  const headerNodes = collectUiNodes(renderSidebarHeader(switched.compiled, switched.store, {}));
  assert.ok(headerNodes.length <= 120);
  for (const n of headerNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
  assert.ok(
    headerNodes.some((n) => n.type === 'text' && String(n.text || '').includes('No characters yet — create one to begin.')),
    'Character bar must show create-character prompt'
  );

  // Switch to Play tab and click 'Create Character' from empty state (opens Actor Studio picker modal)
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Play').callback();
  const emptyPlayNodes = getLastPanel();
  await emptyPlayNodes.find((n) => n.type === 'button' && n.text === 'Create Character').callback();
  assert.equal(host.getState().store.ui.pendingDecision?.kind, 'actor_gen', 'Create Character should open Actor Studio picker');
  const quickRoleBtn = getLastPanel().find((n) => n.type === 'button' && n.text !== '+ Create' && String(n.text || '').startsWith('+ '));
  assert.ok(quickRoleBtn, 'Actor Studio picker should show quick-add role buttons');
  await quickRoleBtn.callback();
  const afterCreate = host.getState();
  assert.equal(Object.keys(afterCreate.store.actors).length, 1, 'Quick-add button should create a fresh character');
  assert.ok(afterCreate.store.activeActorId.length > 0);
});

test('multi-manifest: extended base lorebook auto-selects leaf expansion and hides switcher when no choice exists', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const core = JSON.parse(fs.readFileSync(path.resolve('lorebooks/tri_state_core.lorebook'), 'utf8'));
  const fantasy = JSON.parse(fs.readFileSync(path.resolve('lorebooks/tri_state_fantasy.lorebook'), 'utf8'));
  const maid = JSON.parse(fs.readFileSync(path.resolve('lorebooks/maid_rpg.lorebook'), 'utf8'));
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');

  // 1. Only core + fantasy loaded (core listed first): auto-selects fantasy and shows NO switcher buttons
  const pairMock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const pairHost = await registerInterpreterHost(pairMock.api);
  await pairMock.triggerHook('onScriptsLoaded');
  const pairState = pairHost.getState();
  assert.equal(pairState.compiled.id, 'tri_state_fantasy');
  pairState.store.ui.activeTab = 'system';
  const pairNodes = collectUiNodes(renderSidebarPanel(pairState.compiled, pairState.store, {}));
  assert.ok(!pairNodes.some((n) => n.type === 'button' && n.text === 'Tri-State LitRPG Core'), 'Base core button must be hidden');
  assert.ok(!pairNodes.some((n) => n.type === 'button' && n.text === 'Tri-State LitRPG: Fantasy'), 'Single expansion button must be hidden when no choice exists');

  // 2. Core + fantasy + maid loaded: switcher shows ONLY leaf choices (fantasy + maid), hiding core
  const trioMock = createMockApi({
    categories: [...core.categories, ...fantasy.categories, ...maid.categories],
    entries: [...core.entries, ...fantasy.entries, ...maid.entries],
  });
  const trioHost = await registerInterpreterHost(trioMock.api);
  await trioMock.triggerHook('onScriptsLoaded');
  const trioState = trioHost.getState();
  trioState.store.ui.activeTab = 'system';
  const trioNodes = collectUiNodes(renderSidebarPanel(trioState.compiled, trioState.store, {}));
  assert.ok(!trioNodes.some((n) => n.type === 'button' && n.text === 'Tri-State LitRPG Core'), 'Extended base must be omitted from switcher');
  assert.ok(trioNodes.some((n) => n.type === 'button' && n.text === 'Tri-State LitRPG: Fantasy'), 'Leaf expansion must be selectable');
  assert.ok(trioNodes.some((n) => n.type === 'button' && n.text === 'Maid: The Role-Playing Game'), 'Unrelated ruleset must be selectable');

  // 3. Starting on saved core and reloading after fantasy is added upgrades to fantasy
  const upgradeMock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
    storage: {
      'litrpg.interpreter.state.v1': JSON.stringify({
        schemaVersion: 1,
        rulesetId: 'tri_state_core',
        activeCategoryId: 'cat-tri-state-core-database',
      }),
    },
  });
  const upgradeHost = await registerInterpreterHost(upgradeMock.api);
  await upgradeMock.triggerHook('onScriptsLoaded');
  assert.equal(upgradeHost.getState().compiled.id, 'tri_state_fantasy');
});

test('multi-manifest: updating/reloading a lorebook or upgrading a base lorebook preserves characters and session state', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const core = JSON.parse(fs.readFileSync(path.resolve('lorebooks/tri_state_core.lorebook'), 'utf8'));
  const fantasy = JSON.parse(fs.readFileSync(path.resolve('lorebooks/tri_state_fantasy.lorebook'), 'utf8'));
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // 1. Same ruleset updated with new categoryId + bumped version + new item -> Reload LB preserves all characters
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);

  const st = host.getState().store;
  const pc = st.actors[st.activeActorId];
  pc.name = 'Maren';
  pc.res.hp = Math.max(1, pc.resMax.hp - 7);
  const hpBefore = pc.res.hp;
  pc.inventory.push({ key: 'iron_dagger', name: 'Iron Dagger', equipped: false });

  const comp = generateActorFromSpec(
    host.getState().compiled,
    st,
    { name: 'Alden', role: 'companion', faction: 'party', age: 26, playerControlled: false, archetype: 'dawn_cleric' },
    { rng: createRng(11), commit: true, switchTo: false }
  ).actor;
  assert.equal(Object.keys(st.actors).length, 2);

  // Replace fantasy category with an updated copy (new categoryId + bumped version + new item)
  const updatedCats = fantasy.categories.map((c) => ({ ...c, id: `${c.id}-v2` }));
  const updatedEntries = fantasy.entries.map((e) => {
    const cloned = { ...e, category: `${e.category}-v2` };
    if (String(e.text).includes('"id": "tri_state_fantasy"') || String(e.text).includes('"id":"tri_state_fantasy"')) {
      const start = e.text.indexOf('{');
      const end = e.text.lastIndexOf('}');
      const parsed = JSON.parse(e.text.slice(start, end + 1));
      parsed.version = '9.9.9';
      parsed.items = { ...(parsed.items || {}), test_charm: { key: 'test_charm', name: 'Test Charm', kind: 'tool', summary: 'Added in v9.9.9.' } };
      cloned.text = e.text.slice(0, start) + JSON.stringify(parsed) + e.text.slice(end + 1);
    }
    return cloned;
  });
  mock.state.categories.splice(0, mock.state.categories.length, ...core.categories, ...updatedCats);
  mock.state.entries.splice(0, mock.state.entries.length, ...core.entries, ...updatedEntries);

  await getLastPanel().find((n) => n.type === 'button' && n.text === 'System').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Reload LB').callback();
  let sysNodes = getLastPanel();
  assert.ok(sysNodes.some((n) => n.type === 'text' && String(n.text).includes('preserved')), 'Reload confirm should state characters are preserved');
  await sysNodes.find((n) => n.type === 'button' && n.text === 'Confirm Reload').callback();

  const afterReload = host.getState();
  assert.equal(afterReload.compiled.id, 'tri_state_fantasy');
  assert.equal(afterReload.compiled.manifest.version, '9.9.9');
  assert.ok(afterReload.compiled.manifest.items.test_charm, 'Updated item from new lorebook version must be loaded');
  assert.equal(Object.keys(afterReload.store.actors).length, 2, 'Reloading updated lorebook must NOT delete characters');
  assert.equal(afterReload.store.actors[pc.id]?.name, 'Maren');
  assert.equal(afterReload.store.actors[pc.id]?.res.hp, hpBefore, 'Damaged HP must be preserved on reload');
  assert.ok(afterReload.store.actors[pc.id]?.inventory.some((i) => i.key === 'iron_dagger'), 'Inventory must be preserved');
  assert.equal(afterReload.store.actors[comp.id]?.name, 'Alden');

  // 2. Saved tri_state_core actors survive auto-upgrade to tri_state_fantasy on load
  const upgradeMock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
    initialStorage: {
      'litrpg_interpreter_state_v1': JSON.stringify({
        schemaVersion: 1,
        rulesetId: 'tri_state_core',
        activeActorId: 'pc_saved',
        actors: {
          pc_saved: {
            id: 'pc_saved',
            name: 'Britta',
            role: 'pc',
            faction: 'party',
            playerControlled: true,
            level: 2,
            inScene: true,
            attr: { might: 12, grace: 11, vigor: 12, wits: 10, resolve: 11, allure: 10 },
            res: { hp: 14, stamina: 10, composure: 12, arousal: 0 },
            resMax: { hp: 20, stamina: 15, composure: 15, arousal: 100 },
            inventory: [{ key: 'iron_dagger', name: 'Iron Dagger', equipped: true }],
            flags: { species: 'human' },
            conditions: [],
            activeRestraints: [],
            traits: [],
            archetypes: ['Vanguard'],
            archetypeLevels: { Vanguard: 2 },
            skillState: {},
          },
        },
        stateRev: 5,
      }),
    },
  });
  const upgradeHost = await registerInterpreterHost(upgradeMock.api);
  await upgradeMock.triggerHook('onScriptsLoaded');
  const upgraded = upgradeHost.getState();
  assert.equal(upgraded.compiled.id, 'tri_state_fantasy');
  assert.equal(upgraded.store.actors.pc_saved?.name, 'Britta', 'Saved core character must survive upgrade to fantasy');
  assert.equal(upgraded.store.actors.pc_saved?.res.hp, 14, 'Saved HP must be preserved on upgrade');
  assert.equal(upgraded.store.rulesetId, 'tri_state_fantasy');
});
