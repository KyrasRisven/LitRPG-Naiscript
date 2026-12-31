import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');

test('Maid RPG complete single-turn loop runs end-to-end via manifest GUI rules and stays within 120 nodes', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook, createLorebookShardReader } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { renderSidebarPanel, renderBottomBar, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  const store = createInitialStore(loaded.compiled, { actorName: 'Hizumi' });
  const readShard = createLorebookShardReader(mock.api, loaded.activeCategoryId);

  // 1. Custom manifest tab labels & Actor Switcher render cleanly
  const initialPanel = renderSidebarPanel(loaded.compiled, store, {});
  const initialText = collectUiNodes(initialPanel).map((n) => n.text || '').join(' | ');
  assert.ok(initialText.includes('Mansion') && initialText.includes('Uniform'));
  assert.ok(initialText.includes('Hizumi'));

  // 2. Generate Maid (Hizumi), add Master (Nejiri) & generate, switch back to Hizumi
  await runSlashCommand(loaded.compiled, store, '/chargen maid', { readShard, rng: createRng(10) });
  await runSlashCommand(loaded.compiled, store, '/actor add Nejiri master', { readShard, rng: createRng(11) });
  await runSlashCommand(loaded.compiled, store, '/chargen master', { readShard, rng: createRng(12) });
  await runSlashCommand(loaded.compiled, store, '/actor switch Hizumi', { readShard });
  const hizumi = store.actors[store.activeActorId];
  assert.equal(hizumi.name, 'Hizumi');
  assert.equal(hizumi.role, 'maid');
  hizumi.attr.Skill = 3;
  hizumi.attr.Will = 2;
  hizumi.res.favor = 20;
  hizumi.res.stress = 0;
  hizumi.flags.powers = [];
  store.stateRev++;

  const memWithMaster = buildMemoryBlock(loaded.compiled, store);
  assert.ok(memWithMaster.includes('Nejiri'), 'Storyteller prompt in Memory should include Master Nejiri');

  // 3. Roll Mansion Stage & trigger Random Event
  const stRes = await runSlashCommand(loaded.compiled, store, '/stage roll', { readShard, rng: createRng(13) });
  assert.equal(stRes.ok, true);
  const evRes = await runSlashCommand(loaded.compiled, store, '/event', { readShard, rng: createRng(14) });
  assert.equal(evRes.ok, true);
  assert.ok(hizumi.res.favor < 20, 'Random event should deduct 1d6 Favor');
  assert.match(store.ui.primedCue, /^RANDOM EVENT: \[\d+\] /);

  // 4. Configure rollDraft, remove headdress (-2 die), arm /boost die (-1d6 Favor, +1 die), roll action
  store.ui.rollDraft = { attr: 'Skill', dc: 6, boostDie: 0, boostAttr: 0 };
  await runSlashCommand(loaded.compiled, store, '/unequip headdress');
  const favBeforeBoost = hizumi.res.favor;
  const boostRes = await runSlashCommand(loaded.compiled, store, '/boost die', { readShard, rng: createRng(15) });
  assert.equal(boostRes.ok, true);
  assert.ok(hizumi.res.favor < favBeforeBoost);
  assert.equal(store.ui.rollDraft.boostDie, 1);

  const rollRes = await runSlashCommand(loaded.compiled, store, '/roll action', { fixedRoll: 4, rng: createRng(16) });
  assert.equal(rollRes.ok, true);
  assert.ok(rollRes.message.includes('(9 vs 6)'), `Expected max(0, 4 - 2 + 1) * 3 = 9, got: ${rollRes.message}`);
  assert.equal(store.ui.rollDraft.boostDie, 0, 'Boost must be consumed after roll');

  // 5. Romantic heartbreak Stress triggers Tragedy & Crisis UI badges/actions
  hizumi.res.favor = 5;
  store.stateRev++;
  const tragRes = await runSlashCommand(loaded.compiled, store, '/res stress +30 romantic_activity', { rng: createRng(17) });
  assert.equal(tragRes.ok, true);
  assert.ok(hizumi.conditions.some((c) => c.key === 'tragedy'));
  assert.ok(hizumi.res.favor < 0, 'Tragedy loss should push Favor below 0');

  // Verify every tab + bottom bar during FULL CRISIS stays within 120 nodes & valid widgets
  for (const tab of ['play', 'roll', 'sheet', 'body', 'system']) {
    store.ui.activeTab = tab;
    const panel = renderSidebarPanel(loaded.compiled, store, {});
    const nodes = collectUiNodes(panel);
    assert.ok(nodes.length <= 120, `Maid tab '${tab}' exceeded 120 nodes during crisis: ${nodes.length}`);
    for (const n of nodes) {
      assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
    }
    if (tab === 'play') {
      const playText = nodes.map((n) => n.text || n.title || '').join(' | ');
      assert.ok(playText.includes('TRAGEDY!'), 'Play tab should display TRAGEDY badge');
      assert.ok(playText.includes('Uniform Penalty: -2 die'), 'Play tab should display Uniform Penalty badge');
      assert.ok(playText.includes('DISMISSAL RISK!'), 'Play tab should display Dismissal Risk badge');
      assert.ok(playText.includes('Crisis & Recovery'), 'Play tab should show Crisis & Recovery group');
    }
  }
  const bar = renderBottomBar(loaded.compiled, store, {});
  const barText = collectUiNodes(bar).map((n) => n.text || '').join(' | ');
  assert.ok(barText.includes('Hizumi (maid)') && barText.includes('Uniform -2d'));

  // 6. Tragedy resist check, table roll, and attribute sacrifice bailout
  const trRes = await runSlashCommand(loaded.compiled, store, '/roll tragedy_resist Will 8', { fixedRoll: 2, rng: createRng(18) });
  assert.equal(trRes.ok, true);
  const trTbl = await runSlashCommand(loaded.compiled, store, '/table tragedy_table', { rng: createRng(19) });
  assert.equal(trTbl.ok, true);

  const favBeforeSac = hizumi.res.favor;
  const sacRes = await runSlashCommand(loaded.compiled, store, '/sacrifice Skill', { rng: createRng(20) });
  assert.equal(sacRes.ok, true);
  assert.equal(hizumi.attr.Skill, 2);
  assert.equal(hizumi.res.favor, favBeforeSac + 20);

  // 7. Time advancement recovers Stress
  hizumi.res.stress = 10;
  hizumi.conditions = [{ key: 'stress_explosion' }];
  store.stateRev++;
  await runSlashCommand(loaded.compiled, store, '/time +10m', { rng: createRng(21) });
  assert.equal(hizumi.res.stress, 0);
  assert.ok(!hizumi.conditions.some((c) => c.key === 'stress_explosion'));
});

test('Manifest-defined custom character name input honors placement, conditions, validation, and persists rename', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, STORE_STORAGE_KEY } = await loadSrc('state/store.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { DEFAULT_DND55_MANIFEST } = await loadSrc('presets/dnd55.ts');

  // 1. Both rebuilt lorebooks & built-in preset enable ui.sheet.nameInput
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const dndLb = JSON.parse(fs.readFileSync(path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook'), 'utf8'));
  const extractManifest = (lb) => {
    const entry = lb.entries.find((e) => e.text.includes('LITRPG_LB_RULESET_MANIFEST'));
    const start = entry.text.indexOf('<!-- LITRPG_DATA_START -->') + '<!-- LITRPG_DATA_START -->'.length;
    const end = entry.text.indexOf('<!-- LITRPG_DATA_END -->');
    return JSON.parse(entry.text.slice(start, end).trim());
  };
  const maidManifest = extractManifest(maidLb);
  const dndManifest = extractManifest(dndLb);
  assert.equal(maidManifest.ui?.sheet?.nameInput?.enabled, true);
  assert.equal(dndManifest.ui?.sheet?.nameInput?.enabled, true);
  assert.equal(DEFAULT_DND55_MANIFEST.ui?.sheet?.nameInput?.enabled, true);

  // 2. Validator catches invalid placement & invalid when AST
  const badPlacement = structuredClone(DEFAULT_DND55_MANIFEST);
  badPlacement.ui.sheet.nameInput.placement = 'bottom_moon';
  assert.equal(validateManifest(badPlacement).ok, false);

  const badWhen = structuredClone(DEFAULT_DND55_MANIFEST);
  badWhen.ui.sheet.nameInput.when = 'actor.level === (';
  assert.equal(validateManifest(badWhen).ok, false);

  // 3. Placement rendering & node budget across all four spots
  for (const placement of ['top', 'header', 'after_stats', 'profile']) {
    const m = structuredClone(DEFAULT_DND55_MANIFEST);
    m.ui.sheet.nameInput = {
      enabled: true,
      label: 'Custom Name',
      placeholder: 'Type name...',
      buttonLabel: 'Rename',
      placement,
    };
    const compiled = compileRuleset(m);
    const store = createInitialStore(compiled, { actorName: 'Hero' });
    store.actors[store.activeActorId].traits = [];
    store.actors[store.activeActorId].flags = {};
    store.ui.activeTab = 'sheet';

    const panel = renderSidebarPanel(compiled, store, {});
    const nodes = collectUiNodes(panel);
    assert.ok(nodes.length <= 120, `Placement '${placement}' exceeded 120 nodes: ${nodes.length}`);
    for (const n of nodes) {
      assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
    }
    const input = nodes.find((n) => n.type === 'textInput' && n.placeholder === 'Type name...');
    assert.ok(input, `Expected textInput for placement '${placement}'`);
    const btn = nodes.find((n) => n.type === 'button' && n.text === 'Rename');
    assert.ok(btn, `Expected Rename button for placement '${placement}'`);

    if (placement === 'top') {
      const sheetBoxIdx = panel.content[0].content.findIndex((c) => collectUiNodes(c).some((n) => n.type === 'textInput'));
      const headerBoxIdx = panel.content[0].content.findIndex((c) => collectUiNodes(c).some((n) => (n.text || '').includes('Hero ·')));
      assert.ok(sheetBoxIdx >= 0 && sheetBoxIdx < headerBoxIdx, `'top' placement must render before actor header box`);
    } else if (placement === 'profile') {
      const profileSec = nodes.find((n) => n.type === 'collapsibleSection' && n.title === 'Profile');
      assert.ok(profileSec, `'profile' placement must render Profile section even when traits/flags are empty`);
      assert.ok(collectUiNodes(profileSec).some((n) => n.type === 'textInput'));
    }
  }

  // 4. Omitted, disabled, or falsy when hides textInput
  for (const cfg of [
    undefined,
    { enabled: false, label: 'Name' },
    { enabled: true, label: 'Name', when: 'actor.level > 10' },
  ]) {
    const m = structuredClone(DEFAULT_DND55_MANIFEST);
    if (cfg === undefined) delete m.ui.sheet;
    else m.ui.sheet.nameInput = cfg;
    const compiled = compileRuleset(m);
    const store = createInitialStore(compiled, { actorName: 'Hero' });
    store.ui.activeTab = 'sheet';
    const panel = renderSidebarPanel(compiled, store, {});
    const inputs = collectUiNodes(panel).filter((n) => n.type === 'textInput');
    assert.equal(inputs.length, 0, `Expected no textInput when cfg=${JSON.stringify(cfg)}`);
  }

  // 5. End-to-end rename via UI callbacks, /rename, /actor rename, encounter table sync, Memory, & reload persistence
  const mock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const host = await registerInterpreterHost(mock.api, { defaultManifest: DEFAULT_DND55_MANIFEST });
  await mock.triggerHook('onScriptsLoaded');

  const { compiled, store } = host.getState();
  store.ui.activeTab = 'sheet';
  await runSlashCommand(compiled, store, '/stage roll');
  assert.ok(Array.isArray(store.stage.encounterTable) && store.stage.encounterTable.length > 0);

  // Trigger UI callback on the rendered Sheet tab textInput + Rename button
  const sheetPanel = renderSidebarPanel(compiled, store, {});
  assert.ok(collectUiNodes(sheetPanel).some((n) => n.type === 'textInput'));

  // Re-render through host update hook to capture live actions
  let lastPanel = null;
  mock.api.v1.ui.update = async (exts) => {
    lastPanel = exts.find((e) => e.id === 'ttrpg-interpreter-panel');
  };
  await mock.triggerHook('onGenerationEnd');
  const liveNodes = collectUiNodes(lastPanel);
  const nameInput = liveNodes.find((n) => n.type === 'textInput');
  const renameBtn = liveNodes.find((n) => n.type === 'button' && n.text === 'Rename');
  assert.ok(nameInput && renameBtn, 'Live Maid RPG Sheet tab should expose textInput + Rename button');

  nameInput.onChange('Sakuya Izayoi');
  await renameBtn.callback();

  const activeAfterUi = host.getState().store.actors[host.getState().store.activeActorId];
  assert.equal(activeAfterUi.name, 'Sakuya Izayoi');
  assert.ok(
    host.getState().store.stage.encounterTable.some((e) => e.label.includes('Sakuya Izayoi')),
    'Encounter table must update with the new custom name'
  );
  assert.ok(buildMemoryBlock(host.getState().compiled, host.getState().store).includes('Sakuya Izayoi'));

  // Confirm persisted in storyStorage and survives a fresh reload
  const rawSaved = await mock.api.v1.storyStorage.get(STORE_STORAGE_KEY);
  assert.ok(rawSaved && rawSaved.includes('Sakuya Izayoi'));

  const mock2 = createMockApi({
    categories: maidLb.categories,
    entries: maidLb.entries,
    initialStorage: { [STORE_STORAGE_KEY]: rawSaved },
  });
  const host2 = await registerInterpreterHost(mock2.api, { defaultManifest: DEFAULT_DND55_MANIFEST });
  await mock2.triggerHook('onScriptsLoaded');
  const reloadedActor = host2.getState().store.actors[host2.getState().store.activeActorId];
  assert.equal(reloadedActor.name, 'Sakuya Izayoi');

  // Verify /rename and /actor rename slash commands + empty rejection
  const bad1 = await runSlashCommand(compiled, host2.getState().store, '/rename   ');
  assert.equal(bad1.ok, false);
  const ok1 = await runSlashCommand(compiled, host2.getState().store, '/rename   Remilia\nScarlet  ');
  assert.equal(ok1.ok, true);
  assert.equal(host2.getState().store.actors[host2.getState().store.activeActorId].name, 'Remilia Scarlet');
  const ok2 = await runSlashCommand(compiled, host2.getState().store, '/actor rename Flandre');
  assert.equal(ok2.ok, true);
  assert.equal(host2.getState().store.actors[host2.getState().store.activeActorId].name, 'Flandre');
});
