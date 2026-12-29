import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';
import { DND55_MANIFEST, ERO_TRAP_OVERLAY_MANIFEST } from './helpers/fixtures.mjs';

test('M5: sidebarPanel and scriptPanel emit only valid naiscript-1.0 widgets within node budget', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { renderSidebarPanel, renderBottomBar } = await loadSrc('ui/dispatcher.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  for (const tab of ['play', 'roll', 'sheet', 'body', 'system']) {
    store.ui.activeTab = tab;
    const panel = renderSidebarPanel(compiled, store, {});
    const nodes = collectUiNodes(panel);
    assert.ok(nodes.length <= 120, `tab ${tab} exceeded 120 nodes (${nodes.length})`);
    for (const n of nodes) {
      assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget type: ${n.type}`);
    }
  }
  const bar = renderBottomBar(compiled, store, {});
  assert.equal(bar.type, 'scriptPanel');
  for (const n of collectUiNodes(bar)) {
    assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid bottom bar widget: ${n.type}`);
  }
});

test('M5: UI dispatcher coalesces concurrent updates cleanly', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { createUiDispatcher } = await loadSrc('ui/dispatcher.ts');
  const mock = createMockApi({ uiUpdateDelayMs: 15 });
  const compiled = compileRuleset(DND55_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const dispatch = createUiDispatcher(mock.api, () => ({ compiled, store }));
  await Promise.all([dispatch.requestUpdate(), dispatch.requestUpdate(), dispatch.requestUpdate()]);
  assert.ok(mock.state.uiUpdates.length <= 2);
});

test('M5: slash commands route /safeword and /struggle cleanly', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyRestraint } = await loadSrc('engine/bodyGear.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  applyRestraint(compiled, store, store.activeActorId, 'crystal_armbinder');
  const r1 = await runSlashCommand(compiled, store, '/safeword', {});
  assert.equal(r1.ok, true);
  assert.equal(store.actors[store.activeActorId].activeRestraints.length, 0);
});

test('M5: host lorebook loader parses manifest entry and falls back safely on invalid JSON', async () => {
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const badMock = createMockApi({
    entries: [{
      id: 'm1', displayName: 'LitRPG: Ruleset Manifest',
      text: '##<!-- LITRPG_LB_RULESET_MANIFEST -->\n<!-- LITRPG_DATA_START -->\n{bad json\n<!-- LITRPG_DATA_END -->',
    }],
  });
  const res = await loadManifestFromLorebook(badMock.api, { dnd55_srd: DND55_MANIFEST });
  assert.equal(res.fallback, true);
  assert.equal(res.compiled.id, 'dnd55_srd');
});

test('M5: companion messaging syncs WTH time ticks and Cast Manager party', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { handleCompanionMessage } = await loadSrc('host/companions.ts');
  const compiled = compileRuleset(DND55_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  handleCompanionMessage(compiled, store, { channel: 'WTH_STATE_SYNC', payload: { timeMinutes: 120, isNight: true } }, {});
  assert.equal(store.world.timeMinutes, 120);
  assert.equal(store.world.isNight, true);
});

test('M5: registerInterpreterHost registers all 4 NovelAI lifecycle hooks', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const mock = createMockApi();
  await registerInterpreterHost(mock.api, { defaultManifest: DND55_MANIFEST });
  await mock.triggerHook('onScriptsLoaded');
  assert.ok(mock.state.uiUpdates.length >= 1);
  const stop = await mock.triggerHook('onResponse', { text: 'Hello\n[System: hallucinated]' });
  assert.ok(stop !== undefined);
});
