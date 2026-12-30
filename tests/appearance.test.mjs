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

test('Maid RPG appearance aggregates prose and NovelAI Diffusion V5 tags across role, class, tables, gear, damage, outfits, and timed effects', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { unequipItem, setSlotDamaged } = await loadSrc('engine/bodyGear.ts');
  const { grantCatalogItem, useItemAction } = await loadSrc('engine/itemsFacilities.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;

  const store = createInitialStore(compiled, { actorName: 'Hizumi' });
  const id = store.activeActorId;
  const maid = store.actors[id];
  maid.archetypes = ['Lolita'];
  maid.traits = ['Nekomimi', 'Glasses'];
  maid.flags.colors = ['Navy', 'Gold'];
  maid.flags.weapons = ['Mop/Broom'];
  store.stateRev++;

  const base = buildCharacterAppearance(compiled, store);
  assert.ok(base.prose.includes('maid'));
  assert.ok(base.prose.includes('petite'));
  assert.ok(base.prose.includes('cat ears'));
  assert.ok(base.prose.includes('Navy color accents'));
  assert.ok(base.prose.includes('Mop/Broom'));
  assert.ok(base.imageTags.includes('1girl'));
  assert.ok(base.imageTags.includes('maid headdress'));
  assert.ok(base.imageTags.includes('cat ears'));
  assert.ok(base.imageTags.includes('glasses'));
  assert.ok(base.imageTags.includes('navy theme'));
  assert.ok(base.imageTags.includes('holding mop/broom'));

  // Unequipping headdress removes headdress tags live
  unequipItem(compiled, store, id, 'headdress');
  const noHead = buildCharacterAppearance(compiled, store);
  assert.ok(!noHead.imageTags.includes('maid headdress'));

  // Damaging apron swaps to damaged appearance
  setSlotDamaged(compiled, store, id, 'apron', true);
  const dmgApp = buildCharacterAppearance(compiled, store);
  assert.ok(dmgApp.prose.includes('torn, rumpled white apron'));
  assert.ok(dmgApp.imageTags.includes('torn apron'));

  // Full outfit replacement: #264 Maid Swimsuit replaces lower-priority 'outfit' slot entries
  grantCatalogItem(compiled, store, id, '264');
  const swimApp = buildCharacterAppearance(compiled, store);
  assert.ok(swimApp.imageTags.includes('maid bikini'));

  // Timed effect: #513 Giant Growth adds giantess tags, then disappears after 30m
  grantCatalogItem(compiled, store, id, '513');
  useItemAction(compiled, store, id, '513');
  const giantApp = buildCharacterAppearance(compiled, store);
  assert.ok(giantApp.imageTags.includes('giantess'));
  advanceTimeMinutes(compiled, store, 30);
  const afterGiant = buildCharacterAppearance(compiled, store);
  assert.ok(!afterGiant.imageTags.includes('giantess'));

  // Memory includes prose by default, omits raw NAI V5 tags unless enabled
  const mem = buildMemoryBlock(compiled, store);
  assert.ok(mem.includes('Appearance:'), 'Memory must include Appearance prose');
  assert.ok(!mem.includes('Image Tags (NAI V5):'), 'Memory should omit V5 tags by default');

  // Slash commands /appearance prose|tags|both
  assert.ok((await runSlashCommand(compiled, store, '/appearance prose')).message.includes('maid'));
  assert.ok((await runSlashCommand(compiled, store, '/appearance tags')).message.includes('1girl'));
  const both = (await runSlashCommand(compiled, store, '/appearance')).message;
  assert.ok(both.includes('Prose:') && both.includes('NAI V5 Tags:'));

  // Sheet tab renders Appearance & NAI V5 section within 120 nodes
  store.ui.activeTab = 'sheet';
  const nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(nodes.length <= 120, `Sheet tab exceeded 120 nodes: ${nodes.length}`);
  for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(nodes.some((n) => n.type === 'collapsibleSection' && n.title === 'Appearance & NAI V5'));
});

test('D&D 5.5 appearance aggregates species, class, magic gear, conditions, and timed resistance aura', async () => {
  const lb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { grantCatalogItem, useItemAction } = await loadSrc('engine/itemsFacilities.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { DEFAULT_DND55_MANIFEST } = await loadSrc('presets/dnd55.ts');

  const compiled = (await loadManifestFromLorebook(mock.api, {})).compiled;
  const store = createInitialStore(compiled, { actorName: 'Zara' });
  const id = store.activeActorId;
  const hero = store.actors[id];
  hero.archetypes = ['Wizard'];
  hero.flags.species = 'Tiefling';
  hero.conditions = [{ key: 'invisible' }];
  grantCatalogItem(compiled, store, id, 'cloak_of_protection');
  grantCatalogItem(compiled, store, id, 'gauntlets_of_ogre_power');
  grantCatalogItem(compiled, store, id, 'potion_of_resistance');
  useItemAction(compiled, store, id, 'potion_of_resistance', undefined, { choice: 'Fire' });

  const app = buildCharacterAppearance(compiled, store);
  assert.ok(app.prose.includes('tiefling'));
  assert.ok(app.prose.includes('wizard robes'));
  assert.ok(app.prose.includes('cloak of protection'));
  assert.ok(app.prose.includes('gauntlets of ogre power'));
  assert.ok(app.prose.includes('Fire aura'));
  assert.ok(app.imageTags.includes('tiefling'));
  assert.ok(app.imageTags.includes('demon horns'));
  assert.ok(app.imageTags.includes('magic cloak'));
  assert.ok(app.imageTags.includes('invisible'));
  assert.ok(app.imageTags.includes('Fire'));

  // Deduplication check
  const tagList = app.imageTags.split(',').map((t) => t.trim().toLowerCase());
  assert.equal(tagList.length, new Set(tagList).size, 'Image tags must be deduplicated');

  // Validator rejects bad appearance.when AST
  const bad = structuredClone(DEFAULT_DND55_MANIFEST);
  bad.items.cloak_of_protection.appearance.when = 'actor.level === (';
  assert.equal(validateManifest(bad).ok, false);
});

test('Sheet Appearance & NAI V5 copy buttons request clipboardWrite permission and copy exact text', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');

  // Granted path
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries, allowClipboard: true });
  await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const initNodes = collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  await initNodes.find((n) => n.type === 'button' && n.text === 'Sheet').callback();

  const lastUpdate = mock.state.uiUpdates[mock.state.uiUpdates.length - 1];
  const nodes = collectUiNodes(lastUpdate[0]);
  assert.ok(nodes.length <= 120, `Sheet tab exceeded 120 nodes: ${nodes.length}`);
  const copyProseBtn = nodes.find((n) => n.type === 'button' && n.text === 'Copy Prose');
  const copyTagsBtn = nodes.find((n) => n.type === 'button' && n.text === 'Copy NAI V5');
  assert.ok(copyProseBtn && copyTagsBtn, 'Expected Copy Prose and Copy NAI V5 buttons in Sheet tab');

  await copyProseBtn.callback();
  assert.equal(mock.permissionRequests.length, 1);
  assert.equal(mock.permissionRequests[0].perm, 'clipboardWrite');
  assert.equal(mock.clipboardWrites.length, 1);
  assert.ok(mock.clipboardWrites[0].includes('maid'));

  await copyTagsBtn.callback();
  assert.equal(mock.permissionRequests.length, 1, 'Should reuse granted permission without re-prompting');
  assert.equal(mock.clipboardWrites.length, 2);
  assert.ok(mock.clipboardWrites[1].includes('1girl'));
  assert.ok(mock.state.toasts.some((t) => t.type === 'success' && /NAI V5 tags/i.test(t.msg)));

  // Denied path
  const deniedMock = createMockApi({ categories: lb.categories, entries: lb.entries, allowClipboard: false });
  await registerInterpreterHost(deniedMock.api);
  await deniedMock.triggerHook('onScriptsLoaded');
  const dInitNodes = collectUiNodes(deniedMock.state.uiUpdates[deniedMock.state.uiUpdates.length - 1][0]);
  await dInitNodes.find((n) => n.type === 'button' && n.text === 'Sheet').callback();
  const dNodes = collectUiNodes(deniedMock.state.uiUpdates[deniedMock.state.uiUpdates.length - 1][0]);
  const dBtn = dNodes.find((n) => n.type === 'button' && n.text === 'Copy NAI V5');
  await dBtn.callback();
  assert.equal(deniedMock.clipboardWrites.length, 0, 'Must not write to clipboard when permission denied');
  assert.ok(deniedMock.state.toasts.some((t) => t.type === 'warning' && /denied/i.test(t.msg)));
});
