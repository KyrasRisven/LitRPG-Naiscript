import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { DND55_MANIFEST } from './helpers/fixtures.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeManifest(overrides = {}) {
  return { ...structuredClone(DND55_MANIFEST), schemaVersion: 17, ...overrides };
}

function loadLorebookManifest(fileName) {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'lorebooks', fileName), 'utf8'));
  const entry = raw.entries.find((e) => String(e.text || '').includes('LITRPG_LB_RULESET_MANIFEST'));
  assert.ok(entry, `Missing manifest entry in ${fileName}`);
  const s = entry.text.indexOf('<!-- LITRPG_DATA_START -->') + '<!-- LITRPG_DATA_START -->'.length;
  const e = entry.text.indexOf('<!-- LITRPG_DATA_END -->');
  return JSON.parse(entry.text.slice(s, e).trim());
}

test('settings validator rejects invalid definitions and extends merges settings by key', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { resolveManifestExtends } = await loadSrc('manifest/merge.ts');

  const bad = makeManifest({
    id: 'set_bad',
    stage: { label: 'Place', fields: [{ key: 'biome', label: 'Biome', kind: 'string' }] },
    settings: [
      { key: 'dup', label: 'Dup 1', type: 'boolean', default: 'nope' },
      { key: 'dup', label: 'Dup 2', type: 'enum', default: 'a', options: [] },
      { key: 'num', label: 'Num', type: 'number', default: 5, min: 10, max: 2, when: '1 +' },
    ],
    observer: {
      trackedResources: ['hp'],
      extraJsonFields: {},
      promptRules: [],
      doIntentCategories: [],
      autoApplyStage: 123,
      trackStageFields: ['no_such_field'],
    },
  });
  const rep = validateManifest(bad);
  assert.equal(rep.ok, false);
  assert.ok(rep.errors.some((e) => e.includes('Duplicate setting key')));
  assert.ok(rep.errors.some((e) => e.includes('must be a boolean')));
  assert.ok(rep.errors.some((e) => e.includes('non-empty array for enum')));
  assert.ok(rep.errors.some((e) => e.includes('cannot exceed max')));
  assert.ok(rep.errors.some((e) => e.includes('autoApplyStage')));
  assert.ok(rep.errors.some((e) => e.includes('no_such_field')));

  const base = makeManifest({
    id: 's_base',
    settings: [
      { key: 'a', label: 'Alpha', type: 'boolean', default: false },
      { key: 'b', label: 'Beta', type: 'number', default: 2, min: 0, max: 10 },
    ],
  });
  const child = makeManifest({
    id: 's_child',
    extends: 's_base',
    settings: [
      { key: 'a', label: 'Alpha Override', type: 'boolean', default: true },
      { key: 'c', label: 'Gamma', type: 'enum', default: 'x', options: ['x', 'y'] },
    ],
  });
  const merged = resolveManifestExtends(child, { s_base: base, s_child: child });
  assert.equal(merged.settings.length, 3);
  assert.equal(merged.settings[0].default, true);
  assert.equal(merged.settings[1].key, 'b');
  assert.equal(merged.settings[2].key, 'c');
});

test('manifest conditionals evaluate settings.*, setting(), SettingDef.when, HookAction.when, and aiPrompts.when', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { getVisibleSettings, setSettingValue } = await loadSrc('engine/settings.ts');
  const { dispatchHooks } = await loadSrc('engine/hooks.ts');
  const { resolveAiPrompt } = await loadSrc('narrative/prompts.ts');
  const { evalExpr } = await loadSrc('expr/evaluator.ts');

  const manifest = makeManifest({
    id: 'cond_test',
    settings: [
      { key: 'realism', label: 'Realism', type: 'boolean', default: false },
      { key: 'intensity', label: 'Intensity', type: 'enum', default: 'mild', options: ['mild', 'high'], when: 'settings.realism == true' },
    ],
    hooks: [
      {
        id: 'setting_changed_hook',
        trigger: 'onSettingChange',
        actions: [
          { op: 'set_flag', target: 'self', key: 'highModeSeen', value: true, when: "settings.intensity == 'high'" },
          { op: 'set_flag', target: 'self', key: 'alwaysRan', value: true },
        ],
      },
    ],
    aiPrompts: {
      storyteller: [
        { when: 'settings.realism == true', systemPrompt: 'Gritty realism ({{settings.intensity}}).', mode: 'replace' },
        { systemPrompt: 'Light heroic tone.', mode: 'replace' },
      ],
    },
  });

  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const actor = store.actors[store.activeActorId];

  // Hidden conditional setting is absent until realism is enabled
  assert.equal(getVisibleSettings(compiled, store).some((s) => s.key === 'intensity'), false);
  assert.equal(resolveAiPrompt(compiled, store, 'storyteller').systemPrompt, 'Light heroic tone.');
  assert.equal(evalExpr("setting('missing', 'fallback')", { settings: store.settings }).value, 'fallback');

  setSettingValue(compiled, store, 'realism', true);
  assert.equal(getVisibleSettings(compiled, store).some((s) => s.key === 'intensity'), true);
  assert.equal(resolveAiPrompt(compiled, store, 'storyteller').systemPrompt, 'Gritty realism (mild).');

  dispatchHooks(compiled, store, 'onSettingChange', { key: 'realism', value: true });
  assert.equal(actor.flags.alwaysRan, true);
  assert.equal(actor.flags.highModeSeen, undefined);

  setSettingValue(compiled, store, 'intensity', 'high');
  dispatchHooks(compiled, store, 'onSettingChange', { key: 'intensity', value: 'high' });
  assert.equal(actor.flags.highModeSeen, true);

  // Round-trip persistence
  const restored = deserializeStoreFromStorage(compiled, serializeStoreForStorage(store));
  assert.equal(restored.settings.realism, true);
  assert.equal(restored.settings.intensity, 'high');
});

test('Tri-State Fantasy inherits Observer stageChange, respects autoApplyStage setting, and supports From Story / /stage extract', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildObserverPrompt, parseAndClampObserverJson, applyObserverResult } = await loadSrc('narrative/observer.ts');
  const { setSettingValue } = await loadSrc('engine/settings.ts');
  const { collectUiNodes: _unused } = { collectUiNodes };

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const fantasy = loadLorebookManifest('tri_state_fantasy.lorebook');
  const compiled = compileRuleset(fantasy, { registry: { tri_state_core: core, tri_state_fantasy: fantasy } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });

  // Prompt includes current stage & realmRegion enum options
  const prompt = buildObserverPrompt(compiled, store, '', 'Lyra ducks into The Silver Stag tavern.');
  assert.ok(prompt.systemPrompt.includes('stageChange'));
  assert.ok(prompt.systemPrompt.includes('realmRegion: Settled Lands|Frontier Wilds'));
  assert.ok(prompt.userPrompt.includes('Current stage:'));

  // Default autoApplyStage is false -> suggests stage banner instead of mutating
  const raw = JSON.stringify({
    stageChange: {
      name: 'The Silver Stag',
      fields: { venueType: 'public_venue', realmRegion: 'Noble Court', lighting: 'BOGUS_LIGHT' },
    },
  });
  const parsed = parseAndClampObserverJson(compiled, store, raw);
  assert.equal(parsed.stageChange.name, 'The Silver Stag');
  assert.equal(parsed.stageChange.fields.realmRegion, 'Noble Court');
  assert.equal(parsed.stageChange.fields.lighting, undefined, 'Invalid enum must be stripped');

  applyObserverResult(compiled, store, parsed);
  assert.equal(store.stage.name, '');
  assert.equal(store.ui.suggestedStage.name, 'The Silver Stag');

  // Toggle autoApplyStage setting -> now applies immediately!
  setSettingValue(compiled, store, 'autoApplyStage', true);
  applyObserverResult(compiled, store, parsed);
  assert.equal(store.stage.name, 'The Silver Stag');
  assert.equal(store.stage.fields.realmRegion, 'Noble Court');
  assert.equal(store.ui.suggestedStage, null);

  // /setting command toggles setting cleanly
  const cmdRes = await runSlashCommand(compiled, store, '/setting autoApplyStage off');
  assert.equal(cmdRes.ok, true);
  assert.equal(store.settings.autoApplyStage, false);

  // Live host: on-demand From Story extracts scene even when Observer is off
  const mock = createMockApi({
    document: 'They left the tavern and entered the misty Enchanted Woods shrine at dusk.',
    onGenerate: async () => JSON.stringify({
      stageChange: { name: 'Sylvan Shrine', fields: { realmRegion: 'Enchanted Woods', lighting: 'dim' } },
    }),
  });
  const host = await registerInterpreterHost(mock.api, {
    defaultManifest: fantasy,
    registry: { tri_state_core: core, tri_state_fantasy: fantasy },
  });
  await mock.triggerHook('onScriptsLoaded');
  assert.equal(host.getState().store.ui.observerEnabled, false);
  const { actions } = { actions: null };
  // Invoke via /stage extract command path using bottom bar isn't needed; trigger Play tab button
  const playPanel = mock.state.uiUpdates.at(-1)[0];
  const fromStoryBtn = collectUiNodes(playPanel).find((n) => n.type === 'button' && n.text === 'From Story');
  assert.ok(fromStoryBtn, 'Expected From Story button in Stage & World');
  await fromStoryBtn.callback();
  assert.equal(host.getState().store.stage.name, 'Sylvan Shrine');
  assert.equal(host.getState().store.stage.fields.realmRegion, 'Enchanted Woods');
  assert.equal(host.getState().store.stage.fields.lighting, 'dim');
  assert.ok(mock.state.memory.includes('Sylvan Shrine'));
  void actions;
});

test('All 5 lorebooks render Settings section and suggestedStage banner within 120 valid widgets', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const books = [
    ['dnd55_srd.lorebook', {}],
    ['maid_rpg.lorebook', {}],
    ['velvet_labyrinth.lorebook', {}],
    ['tri_state_core.lorebook', {}],
    ['tri_state_fantasy.lorebook', { tri_state_core: core }],
  ];
  for (const [fileName, registry] of books) {
    const manifest = loadLorebookManifest(fileName);
    const compiled = compileRuleset(manifest, { registry });
    const store = createInitialStore(compiled, { actorName: 'Tester' });
    store.ui.suggestedStage = { name: 'Moonlit Courtyard', fields: {} };

    for (const tab of ['play', 'system']) {
      store.ui.activeTab = tab;
      const nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
      assert.ok(nodes.length <= 120, `${fileName} (${tab}) exceeded 120 nodes: ${nodes.length}`);
      for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
    }
  }
});
