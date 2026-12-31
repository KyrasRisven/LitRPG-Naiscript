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
  assert.ok(base.imageTags.includes('navy and gold maid dress'), `Expected prepended outfit color on maid dress: ${base.imageTags}`);
  assert.ok(base.imageTags.includes('navy and gold pleated skirt'), `Expected prepended outfit color on pleated skirt: ${base.imageTags}`);
  assert.ok(!base.imageTags.includes('navy theme') && !base.imageTags.includes('navy accents') && !base.imageTags.includes('gold trim') && !base.imageTags.includes('gold accents'), `Standalone color tags should not leak: ${base.imageTags}`);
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

test('Maid RPG Special Quality uniform & visual subtable traits override uniform slots and update NAI V5 tags', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { equipItem, setSlotDamaged, unequipItem } = await loadSrc('engine/bodyGear.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;

  const store = createInitialStore(compiled, { actorName: 'Rin' });
  const id = store.activeActorId;
  const maid = store.actors[id];

  // Uniform: Miniskirt replaces skirt slot only
  maid.traits = ['Uniform: Miniskirt'];
  store.stateRev++;
  const mini = buildCharacterAppearance(compiled, store);
  assert.ok(mini.imageTags.includes('miniskirt') && mini.imageTags.includes('frilled miniskirt'));
  assert.ok(!mini.imageTags.includes('pleated skirt'), 'Miniskirt must replace pleated skirt');
  assert.ok(mini.imageTags.includes('maid headdress') && mini.imageTags.includes('white apron'));

  // Unequipping skirt hides Miniskirt override; damaging skirt keeps Miniskirt in damaged form (showBeneath: true)
  unequipItem(compiled, store, id, 'skirt');
  const noSkirt = buildCharacterAppearance(compiled, store);
  assert.ok(!noSkirt.imageTags.includes('miniskirt'));
  equipItem(compiled, store, id, { key: 'uniform_skirt', name: 'Skirt', slot: 'skirt', layerId: 'uniform', equipped: true, damaged: false });
  setSlotDamaged(compiled, store, id, 'skirt', true);
  const dmgSkirt = buildCharacterAppearance(compiled, store);
  assert.ok(dmgSkirt.imageTags.includes('torn miniskirt'), `Expected damaged Miniskirt tags: ${dmgSkirt.imageTags}`);
  assert.ok(!dmgSkirt.imageTags.includes('pleated skirt'), `Should not revert to generic pleated skirt: ${dmgSkirt.imageTags}`);
  assert.ok(dmgSkirt.prose.includes('undergarments'), `Damaged miniskirt should allow showBeneath underwear: ${dmgSkirt.prose}`);
  setSlotDamaged(compiled, store, id, 'skirt', false);

  // Uniform: Miniskirt yields to primary Costume Change
  maid.flags.costumeChanged = true;
  store.stateRev++;
  assert.ok(!buildCharacterAppearance(compiled, store).imageTags.includes('miniskirt'));
  maid.flags.costumeChanged = false;

  // Uniform: Tights replaces stockings and preserves trait when damaged
  maid.traits = ['Uniform: Tights'];
  store.stateRev++;
  const tights = buildCharacterAppearance(compiled, store);
  assert.ok(tights.imageTags.includes('pantyhose') && tights.imageTags.includes('tights'));
  assert.ok(!tights.imageTags.includes('thighhighs'));
  setSlotDamaged(compiled, store, id, 'stockings', true);
  const dmgTights = buildCharacterAppearance(compiled, store);
  assert.ok(dmgTights.imageTags.includes('torn pantyhose') && !dmgTights.imageTags.includes('torn thighhighs'));
  setSlotDamaged(compiled, store, id, 'stockings', false);
  unequipItem(compiled, store, id, 'stockings');
  assert.ok(!buildCharacterAppearance(compiled, store).imageTags.includes('pantyhose'));
  equipItem(compiled, store, id, { key: 'uniform_stockings', name: 'Stockings', slot: 'stockings', layerId: 'uniform', equipped: true, damaged: false });

  // Uniform: China Dress, Armor, Bondage replace BOTH blouse and skirt while keeping headdress & apron
  for (const [trait, expectedTag, dmgExpectedTag, dmgForbiddenTag] of [
    ['Uniform: China Dress', 'china dress', 'torn dress', 'torn shirt'],
    ['Uniform: Armor', 'battle maid', 'damaged armor', 'torn shirt'],
    ['Uniform: Bondage', 'leather maid dress', 'loose straps', 'torn shirt'],
  ]) {
    maid.traits = [trait];
    store.stateRev++;
    const app = buildCharacterAppearance(compiled, store);
    assert.ok(app.imageTags.includes(expectedTag), `${trait} missing ${expectedTag}: ${app.imageTags}`);
    assert.ok(!app.imageTags.includes('white shirt'), `${trait} should replace blouse: ${app.imageTags}`);
    assert.ok(!app.imageTags.includes('pleated skirt'), `${trait} should replace skirt: ${app.imageTags}`);
    assert.ok(app.imageTags.includes('maid headdress') && app.imageTags.includes('white apron'));

    setSlotDamaged(compiled, store, id, 'blouse', true);
    const dmgApp = buildCharacterAppearance(compiled, store);
    assert.ok(dmgApp.imageTags.includes(dmgExpectedTag), `${trait} damaged missing ${dmgExpectedTag}: ${dmgApp.imageTags}`);
    assert.ok(!dmgApp.imageTags.includes(dmgForbiddenTag), `${trait} damaged leaked ${dmgForbiddenTag}: ${dmgApp.imageTags}`);
    setSlotDamaged(compiled, store, id, 'blouse', false);
  }

  // Uniform: Kappougi replaces apron and preserves trait when damaged
  maid.traits = ['Uniform: Kappougi'];
  store.stateRev++;
  const kap = buildCharacterAppearance(compiled, store);
  assert.ok(kap.imageTags.includes('kappougi') && !kap.imageTags.includes('maid apron'));
  setSlotDamaged(compiled, store, id, 'apron', true);
  const dmgKap = buildCharacterAppearance(compiled, store);
  assert.ok(dmgKap.imageTags.includes('kappougi') && dmgKap.imageTags.includes('torn apron') && !dmgKap.imageTags.includes('maid apron'));
  setSlotDamaged(compiled, store, id, 'apron', false);

  // Prefixed subtable traits match cleanly across subtables
  maid.traits = [
    'Hairstyle: Long Ringlets',
    'Accessory: Black Leather Gloves',
    'Injury: One Eye',
    'Shapeshifter: Tiger',
    'Monster: Succubus',
  ];
  store.stateRev++;
  const subApp = buildCharacterAppearance(compiled, store);
  assert.ok(subApp.prose.includes('drill ringlets') && subApp.imageTags.includes('drill hair'));
  assert.ok(subApp.prose.includes('black leather gloves') && subApp.imageTags.includes('black gloves'));
  assert.ok(subApp.prose.includes('eyepatch') && subApp.imageTags.includes('eyepatch'));
  assert.ok(subApp.prose.includes('tiger ears') && subApp.imageTags.includes('tiger ears'));
  assert.ok(subApp.prose.includes('succubus horns') && subApp.imageTags.includes('succubus'));

  // Newly tagged other sub-entries and direct traits
  maid.traits = [
    'Magic: Onmyouji',
    'Secret Job: Pharmacist',
    'Perversion: Sadist',
    'Criminal Tendencies: Pyromaniac',
    'Membership: Cult',
    'Actually A Guy',
  ];
  store.stateRev++;
  const extraApp = buildCharacterAppearance(compiled, store);
  assert.ok(extraApp.imageTags.includes('ofuda') && extraApp.imageTags.includes('onmyouji'));
  assert.ok(extraApp.imageTags.includes('potion vials') && extraApp.imageTags.includes('pharmacist'));
  assert.ok(extraApp.imageTags.includes('sadistic smile'));
  assert.ok(extraApp.imageTags.includes('lighter'));
  assert.ok(extraApp.imageTags.includes('occult pendant'));
  assert.ok(extraApp.imageTags.includes('otokonoko'));

  // Butler & Master newly tagged direct traits
  maid.role = 'butler';
  maid.traits = ['A Woman'];
  store.stateRev++;
  assert.ok(buildCharacterAppearance(compiled, store).imageTags.includes('female butler'));

  maid.role = 'master';
  maid.traits = ['Royalty'];
  store.stateRev++;
  assert.ok(buildCharacterAppearance(compiled, store).imageTags.includes('royal cape'));
});

test('Birthday Suit emits explicit nude tags and suppresses uniform, underwear, outfit colors, and maid tag', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { equipCostume } = await loadSrc('engine/itemsFacilities.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');

  const compiled = (await loadManifestFromLorebook(mock.api, {})).compiled;
  const store = createInitialStore(compiled, { actorName: 'Emi' });
  const maid = store.actors[store.activeActorId];
  maid.res.favor = 20;
  maid.flags.colors = ['Blue', 'Silver', 'Navy', 'White'];
  store.stateRev++;

  const eq = equipCostume(compiled, store, maid.id, 'c1_15');
  assert.equal(eq.ok, true, eq.message);

  const app = buildCharacterAppearance(compiled, store, { actorId: maid.id });
  assert.ok(app.prose.includes('completely unclothed'), `Missing unclothed prose: ${app.prose}`);
  assert.ok(app.prose.includes('blue eyes') && app.prose.includes('silver hair'), `Eye/hair colors should remain: ${app.prose}`);
  assert.ok(!app.prose.includes('undergarments'), `Underwear prose leaked: ${app.prose}`);
  assert.ok(!app.prose.includes('accented outfit') && !app.prose.includes('secondary outfit trim'), `Outfit colors leaked: ${app.prose}`);
  assert.ok(!app.prose.includes('headdress') && !app.prose.includes('apron'), `Uniform leaked: ${app.prose}`);
  assert.ok(!app.prose.includes('alternate costume'), `Alternate costume prose leaked: ${app.prose}`);

  const tags = app.imageTags.split(',').map((t) => t.trim().toLowerCase());
  assert.equal(app.imageRating, 'sensitive');
  assert.equal(tags[0], 'rating:sensitive', `Expected rating:sensitive first: ${app.imageTags}`);
  assert.equal(tags.filter((t) => t.startsWith('rating:')).length, 1, `Expected single rating tag: ${app.imageTags}`);
  assert.ok(tags.includes('completely nude') && tags.includes('nude') && tags.includes('blushing'), `Missing nude tags: ${app.imageTags}`);
  assert.ok(tags.includes('blue eyes') && tags.includes('silver hair'), `Eye/hair tags should remain: ${app.imageTags}`);
  assert.ok(!tags.includes('maid'), `Stray maid tag leaked: ${app.imageTags}`);
  assert.ok(!tags.includes('maid headdress'), `Headdress tag leaked: ${app.imageTags}`);
  assert.ok(!tags.includes('alternate costume'), `Alternate costume tag leaked: ${app.imageTags}`);
  assert.ok(!tags.includes('navy theme') && !tags.includes('white trim') && !tags.includes('navy and white') && !app.imageTags.includes('accents'), `Outfit color tags leaked: ${app.imageTags}`);

  // Stacking multiple sensitive costumes emits only ONE rating:sensitive tag
  equipCostume(compiled, store, maid.id, 'c2_22');
  equipCostume(compiled, store, maid.id, 'c2_14');
  const stacked = buildCharacterAppearance(compiled, store, { actorId: maid.id });
  const stackedTags = stacked.imageTags.split(',').map((t) => t.trim().toLowerCase());
  assert.equal(stacked.imageRating, 'sensitive');
  assert.equal(stackedTags.filter((t) => t.startsWith('rating:')).length, 1);

  // Competing tiers resolve to the single highest rating (explicit > questionable > sensitive > general)
  maid.flags.customAppearanceTags = 'rating:general, sparkle';
  maid.timedEffects = [
    { id: 't_q', label: 'Q', remainingMinutes: 5, appearance: { imageRating: 'questionable' } },
    { id: 't_e', label: 'E', remainingMinutes: 5, appearance: { imageRating: 'explicit' } },
  ];
  store.stateRev++;
  const competing = buildCharacterAppearance(compiled, store, { actorId: maid.id });
  const compTags = competing.imageTags.split(',').map((t) => t.trim().toLowerCase());
  assert.equal(competing.imageRating, 'explicit');
  assert.equal(compTags[0], 'rating:explicit');
  assert.equal(compTags.filter((t) => t.startsWith('rating:')).length, 1);

  // Overridden slot does not leak its replaced imageRating
  maid.timedEffects = [];
  delete maid.flags.customAppearanceTags;
  maid.inventory = [
    { key: 'low_out', name: 'Low', slot: 'primary_costume', equipped: true, appearance: { prose: 'low', imageTags: 'low', imageRating: 'explicit', slot: 'full_outfit', priority: 50 } },
    { key: 'hi_out', name: 'High', slot: 'primary_costume', equipped: true, appearance: { prose: 'high', imageTags: 'high', imageRating: 'general', slot: 'full_outfit', priority: 90 } },
  ];
  store.stateRev++;
  const ovApp = buildCharacterAppearance(compiled, store, { actorId: maid.id });
  assert.equal(ovApp.imageRating, 'general');
  assert.ok(ovApp.imageTags.startsWith('rating:general,'));

  // Validator rejects invalid imageRating
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const badManifest = structuredClone(compiled.manifest);
  badManifest.items.c1_15.appearance.imageRating = 'nsfw_invalid';
  const vRes = validateManifest(badManifest);
  assert.equal(vRes.ok, false);
  assert.ok(vRes.errors.some((e) => e.includes('imageRating')));
});

test('Canonical appearance slots validate strictly, enforce single winner per exclusive slot, order deterministically, and occlude via showBeneath', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { equipCostume, grantCatalogItem } = await loadSrc('engine/itemsFacilities.ts');
  const { unequipItem, setSlotDamaged } = await loadSrc('engine/bodyGear.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;

  // 1. Strict canonical slot validation
  const badSlot = structuredClone(compiled.manifest);
  badSlot.items.c1_15.appearance.slot = 'nonexistent_slot';
  assert.equal(validateManifest(badSlot).ok, false);

  const badBeneath = structuredClone(compiled.manifest);
  badBeneath.items.c1_15.appearance.showBeneath = 'yes';
  assert.equal(validateManifest(badBeneath).ok, false);

  const badPri = structuredClone(compiled.manifest);
  badPri.items.c1_15.appearance.priority = Number.NaN;
  assert.equal(validateManifest(badPri).ok, false);

  const badOcclude = structuredClone(compiled.manifest);
  badOcclude.items.c1_15.appearance.occludesSlots = ['bad_slot'];
  assert.equal(validateManifest(badOcclude).ok, false);

  const badPart = structuredClone(compiled.manifest);
  badPart.items.c1_15.appearance.parts[0].slot = 'invalid_part_slot';
  assert.equal(validateManifest(badPart).ok, false);

  // 2. Exclusive single-winner resolution & 'other' coexistence
  const store = createInitialStore(compiled, { actorName: 'Akane' });
  const id = store.activeActorId;
  const actor = store.actors[id];
  actor.res.favor = 50;
  actor.archetypes = ['Boyish'];
  actor.flags.colors = ['Blue', 'Silver', 'Navy', 'White'];
  actor.traits = [
    'Actually A Guy',
    'Albino',
    'Hairstyle: Long Ringlets',
    'Freckles',
    'Delinquent: Piercings',
    'Symbol: Star',
    'Accessory: Pet',
  ];
  store.stateRev++;

  const app = buildCharacterAppearance(compiled, store);
  const tags = app.imageTags.split(',').map((t) => t.trim().toLowerCase());
  // Actually A Guy replaces role:maid's 1girl in subject
  assert.ok(tags.includes('1boy') && tags.includes('otokonoko'));
  assert.ok(!tags.includes('1girl'), `1girl should be replaced: ${app.imageTags}`);
  // Albino replaces rolled eye_color & hair_color
  assert.ok(tags.includes('white hair') && tags.includes('red eyes') && tags.includes('pale skin'));
  assert.ok(!tags.includes('blue eyes') && !tags.includes('silver hair'));
  // Long Ringlets beats Boyish's short hair
  assert.ok(tags.includes('drill hair') && !tags.includes('short hair'));
  // All 'other' entries coexist (plus piercings in ears_accessory)
  assert.ok(tags.includes('freckles') && tags.includes('star emblem') && tags.includes('pet'));
  assert.ok(tags.includes('piercings'));
  // Canonical ordering: style -> subject -> skin -> hair_color -> hair_style -> eye_color -> ... -> other
  assert.ok(tags.indexOf('anime style') < tags.indexOf('1boy'));
  assert.ok(tags.indexOf('1boy') < tags.indexOf('pale skin'));
  assert.ok(tags.indexOf('pale skin') < tags.indexOf('white hair'));
  assert.ok(tags.indexOf('white hair') < tags.indexOf('drill hair'));
  assert.ok(tags.indexOf('drill hair') < tags.indexOf('red eyes'));
  assert.ok(tags.indexOf('red eyes') < tags.indexOf('freckles'));

  // Butler 'A Woman' replaces 1boy
  const bStore = createInitialStore(compiled, { actorName: 'Elena' });
  const bActor = bStore.actors[bStore.activeActorId];
  bActor.role = 'butler';
  bActor.archetypes = ['Veteran'];
  bActor.traits = ['A Woman'];
  bStore.stateRev++;
  const bTags = buildCharacterAppearance(compiled, bStore).imageTags.split(',').map((t) => t.trim().toLowerCase());
  assert.ok(bTags.includes('1girl') && bTags.includes('female butler'));
  assert.ok(!bTags.includes('1boy') && !bTags.includes('mature male'));

  // 3. bottom occludes underwear unless removed or damaged (showBeneath: true)
  const uStore = createInitialStore(compiled, { actorName: 'Mina' });
  const uId = uStore.activeActorId;
  assert.ok(!buildCharacterAppearance(compiled, uStore).prose.includes('undergarments'));
  unequipItem(compiled, uStore, uId, 'skirt');
  assert.ok(buildCharacterAppearance(compiled, uStore).prose.includes('undergarments'));
  uStore.actors[uId].inventory.push({
    key: 'uniform_skirt', name: 'Skirt', slot: 'skirt', layerId: 'uniform', equipped: true, damaged: false, wear: 100, maxWear: 100,
  });
  setSlotDamaged(compiled, uStore, uId, 'skirt', true);
  assert.ok(buildCharacterAppearance(compiled, uStore).prose.includes('undergarments'));

  // 4. outerwear showBeneath controls full_outfit AND imageRating visibility
  const cStore = createInitialStore(compiled, { actorName: 'Rei' });
  const cId = cStore.activeActorId;
  cStore.actors[cId].res.favor = 50;
  equipCostume(compiled, cStore, cId, 'c1_15'); // Birthday Suit (sensitive)
  equipCostume(compiled, cStore, cId, 'c2_12'); // +Cloak (showBeneath: true)
  const openCloak = buildCharacterAppearance(compiled, cStore);
  assert.equal(openCloak.imageRating, 'sensitive');
  assert.ok(openCloak.imageTags.includes('cloak') && openCloak.imageTags.includes('completely nude'));
  // Closed Black Cloak (showBeneath: false) hides full_outfit and its sensitive rating
  equipCostume(compiled, cStore, cId, 'c2_35');
  const closedCloak = buildCharacterAppearance(compiled, cStore);
  assert.equal(closedCloak.imageRating, undefined);
  assert.ok(closedCloak.imageTags.includes('black cloak'));
  assert.ok(!closedCloak.imageTags.includes('completely nude'));

  // 5. full_enclosure (#116 Mecha Suit / Mascot) occludes hair, eyes, clothes, headwear, colors
  const mStore = createInitialStore(compiled, { actorName: 'Yuki' });
  const mId = mStore.activeActorId;
  mStore.actors[mId].flags.colors = ['Blue', 'Silver', 'Navy', 'White'];
  mStore.actors[mId].traits = ['Glasses', 'Hairstyle: Long Ringlets'];
  grantCatalogItem(compiled, mStore, mId, '116');
  const mecha = buildCharacterAppearance(compiled, mStore);
  assert.ok(mecha.imageTags.includes('mecha'));
  assert.ok(!mecha.imageTags.includes('blue eyes') && !mecha.imageTags.includes('silver hair'));
  assert.ok(!mecha.imageTags.includes('glasses') && !mecha.imageTags.includes('drill hair'));
  assert.ok(!mecha.imageTags.includes('maid headdress') && !mecha.imageTags.includes('white apron'));

  // 6. #264 Maid Swimsuit replaces all 6 base uniform pieces
  const sStore = createInitialStore(compiled, { actorName: 'Hana' });
  const sId = sStore.activeActorId;
  grantCatalogItem(compiled, sStore, sId, '264');
  const swim = buildCharacterAppearance(compiled, sStore);
  assert.ok(swim.imageTags.includes('maid bikini'));
  assert.ok(!swim.imageTags.includes('maid headdress') && !swim.imageTags.includes('white apron'));
  assert.ok(!swim.imageTags.includes('pleated skirt') && !swim.imageTags.includes('thighhighs'));

  // 7. eyewear occlusion (Sunglasses hides eyes; Glasses shows beneath)
  const eStore = createInitialStore(compiled, { actorName: 'Aoi' });
  const eActor = eStore.actors[eStore.activeActorId];
  eActor.flags.colors = ['Blue', 'Black', 'Red', 'White'];
  eActor.traits = ['Glasses'];
  eStore.stateRev++;
  assert.ok(buildCharacterAppearance(compiled, eStore).imageTags.includes('blue eyes'));
  eActor.traits = ['Delinquent: Sunglasses'];
  eStore.stateRev++;
  const sunglassTags = buildCharacterAppearance(compiled, eStore).imageTags;
  assert.ok(sunglassTags.includes('sunglasses') && !sunglassTags.includes('blue eyes'));

  // 8. fainted (closed eyes, showBeneath: false) hides eye_color, clears expression & held_item
  const fStore = createInitialStore(compiled, { actorName: 'Kana' });
  const fActor = fStore.actors[fStore.activeActorId];
  fActor.flags.colors = ['Green', 'Gold', 'White', 'Blue'];
  fActor.archetypes = ['Heroine'];
  fActor.flags.weapons = ['Katana'];
  fActor.conditions = [{ key: 'fainted' }];
  fStore.stateRev++;
  const fTags = buildCharacterAppearance(compiled, fStore).imageTags;
  assert.ok(fTags.includes('closed eyes') && fTags.includes('unconscious'));
  assert.ok(!fTags.includes('green eyes') && !fTags.includes('sparkling eyes'));
  assert.ok(!fTags.includes('holding katana'));

  // 9. Nurse clears held_item & hides outfit_color; +Restraints occludes held_item
  const nStore = createInitialStore(compiled, { actorName: 'Nori' });
  const nId = nStore.activeActorId;
  nStore.actors[nId].res.favor = 50;
  nStore.actors[nId].attr.Skill = 3;
  nStore.actors[nId].flags.colors = ['Green', 'Gold', 'Purple', 'Pink'];
  nStore.actors[nId].flags.weapons = ['Katana'];
  equipCostume(compiled, nStore, nId, 'c1_31');
  const nurseTags = buildCharacterAppearance(compiled, nStore).imageTags;
  assert.ok(nurseTags.includes('nurse') && !nurseTags.includes('holding katana'));
  assert.ok(!nurseTags.includes('purple theme') && !nurseTags.includes('pink trim') && !nurseTags.includes('purple and pink'));

  const rStore = createInitialStore(compiled, { actorName: 'Saki' });
  const rId = rStore.activeActorId;
  rStore.actors[rId].res.favor = 50;
  rStore.actors[rId].flags.weapons = ['Katana'];
  equipCostume(compiled, rStore, rId, 'c1_14');
  const restTags = buildCharacterAppearance(compiled, rStore).imageTags;
  assert.ok(restTags.includes('restraints') && !restTags.includes('holding katana'));

  // 10. headwear showBeneath: false (winged helmet) hides hair_style
  const vStore = createInitialStore(compiled, { actorName: 'Vera' });
  const vId = vStore.activeActorId;
  vStore.actors[vId].res.favor = 50;
  vStore.actors[vId].attr.Athletics = 3;
  vStore.actors[vId].traits = ['Hairstyle: Long Ringlets'];
  equipCostume(compiled, vStore, vId, 'c2_54');
  const valkTags = buildCharacterAppearance(compiled, vStore).imageTags;
  assert.ok(valkTags.includes('winged helmet') && !valkTags.includes('drill hair'));

  // 11. Non-held maid_weapons emit clean tags instead of 'holding <abstract>'
  const wStore = createInitialStore(compiled, { actorName: 'Riko' });
  const wActor = wStore.actors[wStore.activeActorId];
  for (const [wpn, expected, forbidden] of [
    ['Hand-to-Hand', 'martial arts stance', 'holding hand-to-hand'],
    ['Magic', 'glowing hands', 'holding magic'],
    ['Psychic Powers', 'psychic aura', 'holding psychic powers'],
    ['Claws', 'claws', 'holding claws'],
  ]) {
    wActor.flags.weapons = [wpn];
    wStore.stateRev++;
    const wt = buildCharacterAppearance(compiled, wStore).imageTags;
    assert.ok(wt.includes(expected), `${wpn} missing ${expected}: ${wt}`);
    assert.ok(!wt.includes(forbidden), `${wpn} leaked ${forbidden}: ${wt}`);
  }
});

test('Expanded 64-slot registry enforces split underwear, coversSlots multi-slot coverage (straitjacket), transitive occlusion, and bondage chains', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');

  const compiled = (await loadManifestFromLorebook(mock.api, {})).compiled;

  // 1. Validator rejects invalid coversSlots entries
  const badCover = structuredClone(compiled.manifest);
  badCover.items.c1_14.appearance.coversSlots = ['not_a_real_slot'];
  assert.equal(validateManifest(badCover).ok, false);

  // 2. Split underwear & intimate transitive occlusion chains
  const uStore = createInitialStore(compiled, { actorName: 'Sora' });
  const uActor = uStore.actors[uStore.activeActorId];
  uActor.inventory = [
    { key: 'c_under', name: 'Chest Under', slot: 'c', equipped: true, appearance: { prose: 'chest clamps', imageTags: 'chest_under_tag', slot: 'chest_under', priority: 70 } },
    { key: 'i_front', name: 'Front Toy', slot: 'f', equipped: true, appearance: { prose: 'front toy', imageTags: 'intimate_front_tag', slot: 'intimate_front', priority: 70 } },
    { key: 'i_rear', name: 'Rear Toy', slot: 'r', equipped: true, appearance: { prose: 'rear toy', imageTags: 'intimate_rear_tag', slot: 'intimate_rear', priority: 70 } },
    { key: 'u_top', name: 'Bra', slot: 'ut', equipped: true, appearance: { prose: 'lace bra', imageTags: 'bra_tag', slot: 'underwear_top', priority: 70 } },
    { key: 'u_bot', name: 'Panties', slot: 'ub', equipped: true, appearance: { prose: 'lace panties', imageTags: 'panties_tag', slot: 'underwear_bottom', priority: 70 } },
    { key: 'p_belt', name: 'Chastity Belt', slot: 'pg', equipped: true, appearance: { prose: 'steel chastity belt', imageTags: 'chastity_belt_tag', slot: 'pelvis_gear', priority: 75 } },
    { key: 'b_skirt', name: 'Skirt', slot: 'b', equipped: true, appearance: { prose: 'pleated skirt', imageTags: 'skirt_tag', slot: 'bottom', priority: 75 } },
  ];
  uStore.stateRev++;
  // bottom occludes pelvis_gear -> underwear_bottom -> intimate_front/rear, while underwear_top remains visible (no top worn)
  let t = buildCharacterAppearance(compiled, uStore).imageTags;
  assert.ok(t.includes('skirt_tag') && t.includes('bra_tag'));
  assert.ok(!t.includes('chest_under_tag') && !t.includes('chastity_belt_tag') && !t.includes('panties_tag') && !t.includes('intimate_front_tag') && !t.includes('intimate_rear_tag'));

  // Remove bottom -> pelvis_gear shows, still occludes underwear_bottom & intimate layers
  uActor.inventory = uActor.inventory.filter((i) => i.key !== 'b_skirt');
  uStore.stateRev++;
  t = buildCharacterAppearance(compiled, uStore).imageTags;
  assert.ok(t.includes('chastity_belt_tag') && !t.includes('panties_tag') && !t.includes('intimate_front_tag') && !t.includes('intimate_rear_tag'));

  // Mark pelvis_gear showBeneath: true -> reveals underwear_bottom, which still hides intimate_front/rear
  uActor.inventory.find((i) => i.key === 'p_belt').appearance.showBeneath = true;
  uStore.stateRev++;
  t = buildCharacterAppearance(compiled, uStore).imageTags;
  assert.ok(t.includes('chastity_belt_tag') && t.includes('panties_tag') && !t.includes('intimate_front_tag') && !t.includes('intimate_rear_tag'));

  // 3. Multi-slot coverage (Straitjacket) with transitive occlusion & priority check
  const jStore = createInitialStore(compiled, { actorName: 'Lina' });
  const jActor = jStore.actors[jStore.activeActorId];
  jActor.inventory = [
    { key: 'cu', name: 'Chest Under', slot: 'cu', equipped: true, appearance: { prose: 'cu', imageTags: 'chest_under_tag', slot: 'chest_under', priority: 60 } },
    { key: 'ut', name: 'Bra', slot: 'ut', equipped: true, appearance: { prose: 'bra', imageTags: 'bra_tag', slot: 'underwear_top', priority: 60 } },
    { key: 'top', name: 'Shirt', slot: 'top', equipped: true, appearance: { prose: 'shirt', imageTags: 'shirt_tag', slot: 'top', priority: 70 } },
    { key: 'ta', name: 'Plate', slot: 'ta', equipped: true, appearance: { prose: 'plate', imageTags: 'plate_tag', slot: 'torso_armor', priority: 75 } },
    { key: 'arms', name: 'Sleeves', slot: 'arms', equipped: true, appearance: { prose: 'sleeves', imageTags: 'arms_tag', slot: 'arms', priority: 70 } },
    { key: 'fa', name: 'Bracers', slot: 'fa', equipped: true, appearance: { prose: 'bracers', imageTags: 'forearms_tag', slot: 'forearms', priority: 70 } },
    { key: 'hn', name: 'Gloves', slot: 'hn', equipped: true, appearance: { prose: 'gloves', imageTags: 'hands_tag', slot: 'hands', priority: 70 } },
    { key: 'ws', name: 'Corset', slot: 'ws', equipped: true, appearance: { prose: 'corset', imageTags: 'waist_tag', slot: 'waist', priority: 70 } },
    { key: 'mh', name: 'Sword', slot: 'mh', equipped: true, appearance: { prose: 'sword', imageTags: 'sword_tag', slot: 'held_main', priority: 70 } },
    { key: 'oh', name: 'Shield', slot: 'oh', equipped: true, appearance: { prose: 'shield', imageTags: 'shield_tag', slot: 'held_off', priority: 70 } },
    {
      key: 'straitjacket',
      name: 'Straitjacket',
      slot: 'ra',
      equipped: true,
      appearance: {
        prose: 'buckled into a heavy canvas straitjacket',
        imageTags: 'straitjacket',
        slot: 'restraints_arms',
        priority: 90,
        coversSlots: ['arms', 'forearms', 'hands', 'top', 'torso_armor', 'waist'],
      },
    },
  ];
  jStore.stateRev++;
  const jApp = buildCharacterAppearance(compiled, jStore);
  const jTags = jApp.imageTags;
  // Emits straitjacket ONCE
  assert.equal(jTags.split(',').filter((x) => x.trim() === 'straitjacket').length, 1);
  // Hides all covered slots + transitive children (underwear_top, chest_under) + held_main/held_off
  for (const hidden of ['shirt_tag', 'plate_tag', 'arms_tag', 'forearms_tag', 'hands_tag', 'waist_tag', 'bra_tag', 'chest_under_tag', 'sword_tag', 'shield_tag']) {
    assert.ok(!jTags.includes(hidden), `Straitjacket should hide ${hidden}: ${jTags}`);
  }

  // Higher-priority covered slot (priority 95) resists lower-priority coversSlots (priority 90)
  jActor.inventory.find((i) => i.key === 'hn').appearance.priority = 95;
  jStore.stateRev++;
  assert.ok(buildCharacterAppearance(compiled, jStore).imageTags.includes('hands_tag'));

  // showBeneath: true on straitjacket reveals covered slots beneath
  jActor.inventory.find((i) => i.key === 'straitjacket').appearance.showBeneath = true;
  jStore.stateRev++;
  const jOpen = buildCharacterAppearance(compiled, jStore).imageTags;
  assert.ok(jOpen.includes('straitjacket') && jOpen.includes('plate_tag') && jOpen.includes('sword_tag') && jOpen.includes('shield_tag'));

  // 4. Head/Mouth/Hood, Neck, Footwear/Ankles, Dual-Wield & Device occlusion chains
  const kStore = createInitialStore(compiled, { actorName: 'Nadia' });
  const kActor = kStore.actors[kStore.activeActorId];
  kActor.flags.colors = ['Blue', 'Black', 'Red', 'Gold'];
  kActor.inventory = [
    { key: 'ea', name: 'Earrings', slot: 'ea', equipped: true, appearance: { prose: 'ea', imageTags: 'earrings_tag', slot: 'ears_accessory', priority: 70 } },
    { key: 'mi', name: 'Ball Gag', slot: 'mi', equipped: true, appearance: { prose: 'mi', imageTags: 'ball_gag_tag', slot: 'mouth_inner', priority: 70 } },
    { key: 'mo', name: 'Harness Gag', slot: 'mo', equipped: true, appearance: { prose: 'mo', imageTags: 'harness_gag_tag', slot: 'mouth_outer', priority: 72 } },
    { key: 'ey', name: 'Blindfold', slot: 'ey', equipped: true, appearance: { prose: 'ey', imageTags: 'blindfold_tag', slot: 'eyewear', priority: 75 } },
    { key: 'nk', name: 'Collar', slot: 'nk', equipped: true, appearance: { prose: 'nk', imageTags: 'collar_tag', slot: 'neck', priority: 70 } },
    { key: 'na', name: 'Leash', slot: 'na', equipped: true, appearance: { prose: 'na', imageTags: 'leash_tag', slot: 'neck_accessory', priority: 70 } },
    { key: 'nr', name: 'Posture Collar', slot: 'nr', equipped: true, appearance: { prose: 'nr', imageTags: 'posture_collar_tag', slot: 'neck_restraint', priority: 80 } },
    { key: 'ak', name: 'Ankle Shackles', slot: 'ak', equipped: true, appearance: { prose: 'ak', imageTags: 'ankles_tag', slot: 'ankles', priority: 70 } },
    { key: 'fw', name: 'Boots', slot: 'fw', equipped: true, appearance: { prose: 'fw', imageTags: 'boots_tag', slot: 'footwear', priority: 75 } },
    { key: 'mh', name: 'Dagger', slot: 'mh', equipped: true, appearance: { prose: 'mh', imageTags: 'dagger_tag', slot: 'held_main', priority: 70 } },
    { key: 'oh', name: 'Torch', slot: 'oh', equipped: true, appearance: { prose: 'oh', imageTags: 'torch_tag', slot: 'held_off', priority: 70 } },
  ];
  kStore.stateRev++;
  let kt = buildCharacterAppearance(compiled, kStore).imageTags;
  let kSet = new Set(kt.split(',').map((s) => s.trim()));
  // mouth_outer hides mouth_inner but NOT eyewear
  assert.ok(kSet.has('harness_gag_tag') && !kSet.has('ball_gag_tag') && kSet.has('blindfold_tag'));
  // neck_restraint hides neck & neck_accessory
  assert.ok(kSet.has('posture_collar_tag') && !kSet.has('collar_tag') && !kSet.has('leash_tag'));
  // footwear hides ankles when showBeneath is false
  assert.ok(kSet.has('boots_tag') && !kSet.has('ankles_tag'));
  // dual-wield held_main + held_off coexist
  assert.ok(kSet.has('dagger_tag') && kSet.has('torch_tag'));

  // Sandals (showBeneath: true) reveal ankles
  kActor.inventory.find((i) => i.key === 'fw').appearance.showBeneath = true;
  kStore.stateRev++;
  assert.ok(buildCharacterAppearance(compiled, kStore).imageTags.includes('ankles_tag'));

  // Hood hides eyewear, mouth_outer, mouth_inner, ears_accessory, hair_color
  kActor.inventory.push({ key: 'hd', name: 'Leather Hood', slot: 'hd', equipped: true, appearance: { prose: 'hd', imageTags: 'leather_hood_tag', slot: 'hood', priority: 88 } });
  kStore.stateRev++;
  kt = buildCharacterAppearance(compiled, kStore).imageTags;
  assert.ok(kt.includes('leather_hood_tag'));
  for (const hidden of ['blindfold_tag', 'harness_gag_tag', 'ball_gag_tag', 'earrings_tag', 'black hair']) {
    assert.ok(!kt.includes(hidden), `Hood should hide ${hidden}: ${kt}`);
  }

  // Device (pillory/stocks) hides neck_restraint, held_main, held_off
  kActor.inventory.push({
    key: 'dev', name: 'Pillory', slot: 'dev', equipped: true,
    appearance: { prose: 'locked in stocks', imageTags: 'pillory_tag', slot: 'device', priority: 92, coversSlots: ['neck_restraint'] },
  });
  kStore.stateRev++;
  kt = buildCharacterAppearance(compiled, kStore).imageTags;
  assert.ok(kt.includes('pillory_tag'));
  assert.ok(!kt.includes('posture_collar_tag') && !kt.includes('dagger_tag') && !kt.includes('torch_tag'));
});

test('Recategorized Maid RPG & D&D 5.5 wearables, restraints, species, and classes map cleanly to the 64-slot hierarchy', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const dndLb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { equipCostume, grantCatalogItem, useItemAction } = await loadSrc('engine/itemsFacilities.ts');

  // --- Maid RPG ---
  const mCompiled = (await loadManifestFromLorebook(createMockApi({ categories: maidLb.categories, entries: maidLb.entries }).api, {})).compiled;
  const mStore = createInitialStore(mCompiled, { actorName: 'Yumi' });
  const mId = mStore.activeActorId;
  const maid = mStore.actors[mId];
  maid.res.favor = 50;
  maid.attr.Skill = 4;
  maid.archetypes = ['Cool'];
  maid.flags.colors = ['Blue', 'Black', 'Purple', 'Gold'];
  maid.flags.weapons = ['Katana'];
  maid.traits = ['Glasses', 'Accessory: Collar'];
  mStore.stateRev++;

  // Secretary clipboard in held_off coexists with Katana in held_main
  equipCostume(mCompiled, mStore, mId, 'c1_53');
  let mt = buildCharacterAppearance(mCompiled, mStore).imageTags;
  assert.ok(mt.includes('clipboard') && mt.includes('holding katana'));

  // Black Cloak hood hides hair_color & eyewear
  equipCostume(mCompiled, mStore, mId, 'c2_35');
  mt = buildCharacterAppearance(mCompiled, mStore).imageTags;
  assert.ok(mt.includes('black cloak') && mt.includes('hooded cloak'));
  assert.ok(!mt.includes('black hair') && !mt.includes('glasses'));

  // Newly categorized d666 wearables: Rocket Pack (back), Corset of Fate (waist), Collar of Contests (neck_restraint), Adamantium Chastity Belt (pelvis_gear)
  const wStore = createInitialStore(mCompiled, { actorName: 'Momo' });
  const wId = wStore.activeActorId;
  wStore.actors[wId].traits = ['Accessory: Collar'];
  grantCatalogItem(mCompiled, wStore, wId, '311'); // Rocket Pack
  grantCatalogItem(mCompiled, wStore, wId, '244'); // Corset of Fate
  grantCatalogItem(mCompiled, wStore, wId, '316'); // Collar of Contests
  let wt = buildCharacterAppearance(mCompiled, wStore).imageTags;
  assert.ok(wt.includes('jetpack') && wt.includes('corset') && wt.includes('metal collar'));
  assert.ok(!wt.includes('choker'), `neck_restraint should occlude Collar neck slot: ${wt}`);

  // #433 Adamantium Chastity Belt in pelvis_gear is hidden by skirt, revealed when skirt removed
  grantCatalogItem(mCompiled, wStore, wId, '433');
  assert.ok(!buildCharacterAppearance(mCompiled, wStore).imageTags.includes('chastity belt'));
  wStore.actors[wId].inventory = wStore.actors[wId].inventory.filter((i) => i.slot !== 'skirt');
  wStore.stateRev++;
  assert.ok(buildCharacterAppearance(mCompiled, wStore).imageTags.includes('chastity belt'));

  // #163 Maid Bath Towel sets sensitive rating & occludes outfit_color
  const tStore = createInitialStore(mCompiled, { actorName: 'Rina' });
  const tId = tStore.activeActorId;
  tStore.actors[tId].flags.colors = ['Green', 'Silver', 'Purple', 'Pink'];
  grantCatalogItem(mCompiled, tStore, tId, '163');
  const towelApp = buildCharacterAppearance(mCompiled, tStore);
  assert.equal(towelApp.imageRating, 'sensitive');
  assert.ok(towelApp.imageTags.includes('bath towel') && !towelApp.imageTags.includes('purple theme') && !towelApp.imageTags.includes('purple and pink'));

  // #215 Food Mascot Suit uses full_enclosure
  const fmStore = createInitialStore(mCompiled, { actorName: 'Saki' });
  const fmId = fmStore.activeActorId;
  fmStore.actors[fmId].flags.colors = ['Blue', 'Black', 'Red', 'White'];
  grantCatalogItem(mCompiled, fmStore, fmId, '215');
  const fmTags = buildCharacterAppearance(mCompiled, fmStore).imageTags;
  assert.ok(fmTags.includes('food costume') && !fmTags.includes('blue eyes') && !fmTags.includes('black hair'));

  // #511 Master Capturing Cage applies device slot timed effect
  const cgStore = createInitialStore(mCompiled, { actorName: 'Lord Kai' });
  const cgId = cgStore.activeActorId;
  cgStore.actors[cgId].flags.weapons = ['Katana'];
  grantCatalogItem(mCompiled, cgStore, cgId, '511');
  useItemAction(mCompiled, cgStore, cgId, '511', undefined, { targetId: cgId });
  const cgTags = buildCharacterAppearance(mCompiled, cgStore).imageTags;
  assert.ok(cgTags.includes('iron bars') && !cgTags.includes('holding katana'));

  // --- D&D 5.5 SRD ---
  const dCompiled = (await loadManifestFromLorebook(createMockApi({ categories: dndLb.categories, entries: dndLb.entries }).api, {})).compiled;
  const dStore = createInitialStore(dCompiled, { actorName: 'Grog' });
  const dId = dStore.activeActorId;
  const hero = dStore.actors[dId];
  hero.flags.species = 'Orc';
  hero.archetypes = ['Ranger'];
  dStore.stateRev++;
  let dt = buildCharacterAppearance(dCompiled, dStore).imageTags;
  assert.ok(dt.includes('orc') && dt.includes('green skin') && dt.includes('quiver') && dt.includes('forest cloak') && dt.includes('longbow'));

  // petrified (skin pri 95) overrides Orc green skin (skin pri 70)
  hero.conditions = [{ key: 'petrified' }];
  dStore.stateRev++;
  dt = buildCharacterAppearance(dCompiled, dStore).imageTags;
  assert.ok(dt.includes('gray skin') && !dt.includes('green skin'));

  // cloak_of_protection (outerwear pri 70) overrides Ranger forest cloak (48); berserker_axe (held_main pri 78) overrides longbow (50)
  hero.conditions = [];
  grantCatalogItem(dCompiled, dStore, dId, 'cloak_of_protection');
  grantCatalogItem(dCompiled, dStore, dId, 'berserker_axe');
  dt = buildCharacterAppearance(dCompiled, dStore).imageTags;
  assert.ok(dt.includes('magic cloak') && !dt.includes('forest cloak'));
  assert.ok(dt.includes('cursed weapon') && !dt.includes('longbow'));

  // Fighter with chain_mail uses torso_armor covering shoulders & arms
  const fStore = createInitialStore(dCompiled, { actorName: 'Tora' });
  const fId = fStore.activeActorId;
  fStore.actors[fId].archetypes = ['Fighter'];
  grantCatalogItem(dCompiled, fStore, fId, 'chain_mail');
  const ft = buildCharacterAppearance(dCompiled, fStore).imageTags;
  assert.ok(ft.includes('chainmail') && ft.includes('longsword') && ft.includes('shield'));

  // Pose overrides: Heroine dynamic pose yielded to +Restraints, Mascot Costume, and fainted
  const pStore = createInitialStore(mCompiled, { actorName: 'Aoi' });
  const pId = pStore.activeActorId;
  const pActor = pStore.actors[pId];
  pActor.res.favor = 50;
  pActor.attr.Affection = 3;
  pActor.archetypes = ['Heroine'];
  pStore.stateRev++;
  assert.ok(buildCharacterAppearance(mCompiled, pStore).imageTags.includes('dynamic pose'));

  equipCostume(mCompiled, pStore, pId, 'c1_14'); // +Restraints
  let pt = buildCharacterAppearance(mCompiled, pStore).imageTags;
  assert.ok(pt.includes('bound pose') && pt.includes('arms behind back') && pt.includes('helpless'));
  assert.ok(!pt.includes('dynamic pose'), `+Restraints should override dynamic pose: ${pt}`);

  // fainted (pose pri 90) overrides +Restraints pose (pri 82) while keeping restraints
  pActor.conditions = [{ key: 'fainted' }];
  pStore.stateRev++;
  pt = buildCharacterAppearance(mCompiled, pStore).imageTags;
  assert.ok(pt.includes('unconscious') && pt.includes('lying') && pt.includes('restraints'));
  assert.ok(!pt.includes('bound pose'), `fainted should override bound pose: ${pt}`);

  // Mascot Costume overrides Heroine dynamic pose with standing, stiff pose
  const msStore = createInitialStore(mCompiled, { actorName: 'Nana' });
  const msId = msStore.activeActorId;
  msStore.actors[msId].res.favor = 50;
  msStore.actors[msId].attr.Affection = 3;
  msStore.actors[msId].archetypes = ['Heroine'];
  equipCostume(mCompiled, msStore, msId, 'c2_64');
  const mst = buildCharacterAppearance(mCompiled, msStore).imageTags;
  assert.ok(mst.includes('standing') && mst.includes('stiff pose') && !mst.includes('dynamic pose'));

  // D&D restrained emits bound pose, overridden by unconscious
  const drStore = createInitialStore(dCompiled, { actorName: 'Kael' });
  const drActor = drStore.actors[drStore.activeActorId];
  drActor.conditions = [{ key: 'restrained' }];
  drStore.stateRev++;
  let drt = buildCharacterAppearance(dCompiled, drStore).imageTags;
  assert.ok(drt.includes('bound pose') && drt.includes('struggling'));
  drActor.conditions = [{ key: 'restrained' }, { key: 'unconscious' }];
  drStore.stateRev++;
  drt = buildCharacterAppearance(dCompiled, drStore).imageTags;
  assert.ok(drt.includes('unconscious') && !drt.includes('bound pose'));
});

test('Maid RPG outfit colors directly prepend main clothing tags instead of emitting floating theme/accent/trim tags', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { equipCostume, grantCatalogItem } = await loadSrc('engine/itemsFacilities.ts');
  const { setSlotDamaged } = await loadSrc('engine/bodyGear.ts');

  const loaded = await loadManifestFromLorebook(createMockApi({ categories: maidLb.categories, entries: maidLb.entries }).api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;

  // Validator rejects non-string colorValue
  const badColor = structuredClone(compiled.manifest);
  badColor.tables.maid_colors.appearanceTemplate.colorValue = 123;
  assert.equal(validateManifest(badColor).ok, false);

  const makeMaid = () => {
    const store = createInitialStore(compiled, { actorName: 'Koharu' });
    const id = store.activeActorId;
    const actor = store.actors[id];
    actor.res.favor = 100;
    actor.attr.Skill = 4;
    actor.attr.Athletics = 4;
    actor.archetypes = ['Cool'];
    return { store, id, actor };
  };

  // 1. Two distinct primary colors prepend cleanly while keeping eye/hair colors and omitting floating tags
  const { store, id, actor } = makeMaid();
  actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Gold'];
  store.stateRev++;
  const twoColor = buildCharacterAppearance(compiled, store);
  assert.ok(twoColor.imageTags.includes('blue eyes') && twoColor.imageTags.includes('silver hair'));
  assert.ok(twoColor.imageTags.includes('navy and gold maid dress'), twoColor.imageTags);
  assert.ok(twoColor.imageTags.includes('navy and gold pleated skirt'), twoColor.imageTags);
  for (const forbidden of ['navy theme', 'navy accents', 'gold trim', 'gold accents', '{{']) {
    assert.ok(!twoColor.imageTags.includes(forbidden), `Forbidden token '${forbidden}' in: ${twoColor.imageTags}`);
  }
  assert.ok(twoColor.prose.includes('gold secondary outfit trim'), `Prose should retain color info: ${twoColor.prose}`);

  // 2. Single primary color (3-element array) and duplicate primary colors emit only one color word
  actor.flags.colors = ['Blue', 'Silver', 'Navy'];
  store.stateRev++;
  const threeEl = buildCharacterAppearance(compiled, store);
  assert.ok(threeEl.imageTags.includes('navy maid dress'), threeEl.imageTags);
  assert.ok(!threeEl.imageTags.includes('navy and navy'), threeEl.imageTags);

  actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Navy'];
  store.stateRev++;
  const dupColor = buildCharacterAppearance(compiled, store);
  assert.ok(dupColor.imageTags.includes('navy maid dress'), dupColor.imageTags);
  assert.ok(!dupColor.imageTags.includes('navy and navy'), dupColor.imageTags);

  // 3. No colors set -> clean base tags with no double spaces or unresolved tokens
  delete actor.flags.colors;
  store.stateRev++;
  const noColor = buildCharacterAppearance(compiled, store);
  assert.ok(noColor.imageTags.includes('maid dress') && noColor.imageTags.includes('pleated skirt'), noColor.imageTags);
  assert.ok(!noColor.imageTags.includes('  ') && !noColor.imageTags.includes('{{'), noColor.imageTags);

  // 4. Damaged blouse/skirt with and without colors
  setSlotDamaged(compiled, store, id, 'blouse', true);
  setSlotDamaged(compiled, store, id, 'skirt', true);
  const dmgNoColor = buildCharacterAppearance(compiled, store);
  assert.ok(dmgNoColor.imageTags.includes('torn maid dress') && dmgNoColor.imageTags.includes('torn skirt'), dmgNoColor.imageTags);
  assert.ok(!dmgNoColor.imageTags.includes('  ') && !dmgNoColor.imageTags.includes('{{'), dmgNoColor.imageTags);

  actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Gold'];
  store.stateRev++;
  const dmgColored = buildCharacterAppearance(compiled, store);
  assert.ok(dmgColored.imageTags.includes('torn navy and gold maid dress'), dmgColored.imageTags);
  assert.ok(dmgColored.imageTags.includes('torn navy and gold skirt'), dmgColored.imageTags);
  setSlotDamaged(compiled, store, id, 'blouse', false);
  setSlotDamaged(compiled, store, id, 'skirt', false);

  // 5. sq_uniform overrides receive outfit color prefix
  for (const [trait, expectedTag] of [
    ['Uniform: China Dress', 'navy and gold china dress'],
    ['Uniform: Miniskirt', 'navy and gold miniskirt'],
    ['Uniform: Armor', 'navy and gold armored dress'],
    ['Uniform: Bondage', 'navy and gold leather maid dress'],
  ]) {
    actor.traits = [trait];
    store.stateRev++;
    const sqApp = buildCharacterAppearance(compiled, store);
    assert.ok(sqApp.imageTags.includes(expectedTag), `${trait} missing '${expectedTag}': ${sqApp.imageTags}`);
  }
  actor.traits = [];

  // 6. Colorable primary costumes prepend clothing tag (NOT role/archetype tags)
  const k = makeMaid();
  k.actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Gold'];
  equipCostume(compiled, k.store, k.id, 'c1_63'); // Kimono
  assert.ok(buildCharacterAppearance(compiled, k.store).imageTags.includes('navy and gold kimono'));

  const b = makeMaid();
  b.actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Gold'];
  equipCostume(compiled, b.store, b.id, 'c1_51'); // Bunny
  const bTags = buildCharacterAppearance(compiled, b.store).imageTags;
  assert.ok(bTags.includes('playboy bunny') && bTags.includes('navy and gold leotard') && !bTags.includes('navy and gold playboy bunny'), bTags);

  const s = makeMaid();
  s.actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Gold'];
  equipCostume(compiled, s.store, s.id, 'c1_53'); // Secretary
  const sTags = buildCharacterAppearance(compiled, s.store).imageTags;
  assert.ok(sTags.includes('office lady') && sTags.includes('navy and gold blazer') && !sTags.includes('navy and gold office lady'), sTags);

  const sw = makeMaid();
  sw.actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Gold'];
  grantCatalogItem(compiled, sw.store, sw.id, '264'); // Maid Swimsuit
  assert.ok(buildCharacterAppearance(compiled, sw.store).imageTags.includes('navy and gold maid bikini'));

  // 7. Fixed-color and enclosed costumes emit zero outfit color tags or prefixes
  for (const costumeId of ['c1_15', 'c1_31', 'c1_34']) {
    const f = makeMaid();
    f.actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Gold'];
    equipCostume(compiled, f.store, f.id, costumeId);
    const ft = buildCharacterAppearance(compiled, f.store).imageTags;
    assert.ok(!ft.includes('navy and gold') && !ft.includes('navy theme') && !ft.includes('gold trim'), `${costumeId} leaked outfit colors: ${ft}`);
  }
  const mech = makeMaid();
  mech.actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Gold'];
  grantCatalogItem(compiled, mech.store, mech.id, '116'); // Mecha Suit
  const mt = buildCharacterAppearance(compiled, mech.store).imageTags;
  assert.ok(!mt.includes('navy and gold') && !mt.includes('navy theme') && !mt.includes('gold trim'), `Mecha leaked outfit colors: ${mt}`);
});

test('Transparent primary color explicitly skips occluding layers beneath (outfit_color & direct colorValue)', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { equipCostume, grantCatalogItem } = await loadSrc('engine/itemsFacilities.ts');
  const { setSlotDamaged } = await loadSrc('engine/bodyGear.ts');

  const compiled = (await loadManifestFromLorebook(createMockApi({ categories: maidLb.categories, entries: maidLb.entries }).api, {})).compiled;
  const tagSetOf = (s) => new Set(s.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean));
  const makeMaid = () => {
    const store = createInitialStore(compiled, { actorName: 'Suzu' });
    const id = store.activeActorId;
    const actor = store.actors[id];
    actor.res.favor = 100;
    actor.attr.Skill = 4;
    actor.attr.Athletics = 4;
    actor.archetypes = ['Cool'];
    return { store, id, actor };
  };

  // 0. Validator rejects non-string throughImageTags / throughProse
  const badThroughTags = structuredClone(compiled.manifest);
  badThroughTags.items.c2_26.appearance.throughImageTags = 42;
  assert.equal(validateManifest(badThroughTags).ok, false);
  const badThroughProse = structuredClone(compiled.manifest);
  badThroughProse.items.c2_26.appearance.throughProse = true;
  assert.equal(validateManifest(badThroughProse).ok, false);

  // 1. Primary Color 1 = Transparent emits see-through garment tags and visible-through-clothes underlayers
  // (never bare 'panties' / 'bra' / 'underwear'), while opaque underwear_bottom still occludes intimate_front.
  const { store, id, actor } = makeMaid();
  actor.flags.colors = ['Blue', 'Silver', 'Transparent', 'Gold'];
  actor.inventory.push({
    key: 'test_intimate', name: 'Intimate', slot: 'if', equipped: true,
    appearance: { prose: 'intimate', imageTags: 'intimate_front_tag', slot: 'intimate_front', priority: 50 },
  });
  store.stateRev++;
  let app = buildCharacterAppearance(compiled, store);
  let ts = tagSetOf(app.imageTags);
  assert.ok(ts.has('see-through gold maid dress'), app.imageTags);
  assert.ok(ts.has('see-through gold pleated skirt'), app.imageTags);
  assert.ok(ts.has('bra visible through clothes') && ts.has('panties visible through clothes'), app.imageTags);
  assert.ok(!ts.has('panties') && !ts.has('underwear') && !ts.has('bra'), `Bare underwear tags leaked: ${app.imageTags}`);
  assert.ok(app.prose.includes('undergarments faintly visible through her sheer outfit'), app.prose);
  assert.ok(!ts.has('intimate_front_tag'), `Opaque panties should still occlude intimate_front: ${app.imageTags}`);

  grantCatalogItem(compiled, store, id, '433'); // Adamantium Chastity Belt (pelvis_gear)
  app = buildCharacterAppearance(compiled, store);
  ts = tagSetOf(app.imageTags);
  assert.ok(ts.has('chastity belt visible through clothes'), `Expected chastity belt visible through clothes: ${app.imageTags}`);
  assert.ok(!ts.has('chastity belt'), `Bare chastity belt leaked: ${app.imageTags}`);
  assert.ok(!ts.has('panties visible through clothes') && !ts.has('panties'), `Opaque chastity belt should still occlude panties: ${app.imageTags}`);
  assert.ok(ts.has('bra visible through clothes'), app.imageTags);

  // 1b. Single/duplicate Transparent primary color emits bare 'see-through <garment>'
  const stOnly = makeMaid();
  stOnly.actor.flags.colors = ['Blue', 'Silver', 'Transparent'];
  stOnly.store.stateRev++;
  const stTags = tagSetOf(buildCharacterAppearance(compiled, stOnly.store).imageTags);
  assert.ok(stTags.has('see-through maid dress') && stTags.has('see-through pleated skirt'), [...stTags].join(', '));

  // 1c. Torn/damaged skirt (showBeneath: true) exposes bare panties/underwear, while intact sheer blouse keeps bra visible through clothes
  const dmg = makeMaid();
  dmg.actor.flags.colors = ['Blue', 'Silver', 'Transparent', 'Gold'];
  setSlotDamaged(compiled, dmg.store, dmg.id, 'skirt', true);
  const dmgTags = tagSetOf(buildCharacterAppearance(compiled, dmg.store).imageTags);
  assert.ok(dmgTags.has('panties') && dmgTags.has('underwear') && !dmgTags.has('panties visible through clothes'), [...dmgTags].join(', '));
  assert.ok(dmgTags.has('bra visible through clothes') && !dmgTags.has('bra'), [...dmgTags].join(', '));

  // 2. Opaque Primary Color 1 + Transparent Secondary Color 2 still occludes undergarments
  const s2 = makeMaid();
  s2.actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Transparent'];
  s2.store.stateRev++;
  const s2App = buildCharacterAppearance(compiled, s2.store);
  assert.ok(!s2App.imageTags.includes('bra') && !s2App.imageTags.includes('panties') && !s2App.prose.includes('undergarments'), s2App.imageTags);

  // 3. Transparent sq_uniform full-body replacements reveal undergarments as visible-through-clothes without leaking blouse/skirt
  for (const [trait, expected] of [
    ['Uniform: China Dress', 'see-through gold china dress'],
    ['Uniform: Armor', 'see-through gold armored dress'],
    ['Uniform: Bondage', 'see-through gold leather maid dress'],
  ]) {
    const u = makeMaid();
    u.actor.flags.colors = ['Blue', 'Silver', 'Transparent', 'Gold'];
    u.actor.traits = [trait];
    u.store.stateRev++;
    const uApp = buildCharacterAppearance(compiled, u.store);
    const ut = tagSetOf(uApp.imageTags);
    assert.ok(ut.has(expected), `${trait} missing ${expected}: ${uApp.imageTags}`);
    assert.ok(ut.has('bra visible through clothes') && ut.has('panties visible through clothes'), `${trait} should reveal through tags: ${uApp.imageTags}`);
    assert.ok(!ut.has('bra') && !ut.has('panties'), `${trait} leaked bare underwear tags: ${uApp.imageTags}`);
    assert.ok(!ut.has('white shirt') && !ut.has('pleated skirt'), `${trait} leaked replaced blouse/skirt: ${uApp.imageTags}`);
  }

  // 4. Transparent colorable primary costumes (Kimono, Riding Suit) reveal underlayers via through tags, non-underlayers normally
  const kim = makeMaid();
  kim.actor.flags.colors = ['Blue', 'Silver', 'Transparent', 'Gold'];
  equipCostume(compiled, kim.store, kim.id, 'c1_63');
  const kimTags = tagSetOf(buildCharacterAppearance(compiled, kim.store).imageTags);
  assert.ok(kimTags.has('see-through gold kimono') && kimTags.has('bra visible through clothes') && kimTags.has('panties visible through clothes'), [...kimTags].join(', '));

  const rs = makeMaid();
  rs.actor.flags.colors = ['Blue', 'Silver', 'Transparent', 'Gold'];
  rs.actor.inventory.push(
    { key: 'test_legs', name: 'Legs', slot: 'lg', equipped: true, appearance: { prose: 'stockings', imageTags: 'striped_thighhighs_tag', slot: 'legwear', priority: 60 } },
    { key: 'test_fa', name: 'Forearms', slot: 'fa', equipped: true, appearance: { prose: 'bracers', imageTags: 'bracers_tag', slot: 'forearms', priority: 60 } }
  );
  equipCostume(compiled, rs.store, rs.id, 'c2_42');
  const rsTags = tagSetOf(buildCharacterAppearance(compiled, rs.store).imageTags);
  assert.ok(rsTags.has('see-through gold racing suit'), [...rsTags].join(', '));
  assert.ok(rsTags.has('bra visible through clothes') && rsTags.has('panties visible through clothes'), [...rsTags].join(', '));
  assert.ok(rsTags.has('striped_thighhighs_tag') && rsTags.has('bracers_tag'), [...rsTags].join(', '));

  // 5. Fixed-color / enclosed costumes still occlude beneath even when character primary color is Transparent
  for (const costumeId of ['c2_35', 'c1_31']) {
    const fc = makeMaid();
    fc.actor.flags.colors = ['Blue', 'Silver', 'Transparent', 'Gold'];
    equipCostume(compiled, fc.store, fc.id, costumeId);
    const fcApp = buildCharacterAppearance(compiled, fc.store);
    assert.ok(!fcApp.imageTags.includes('bra') && !fcApp.imageTags.includes('panties') && !fcApp.prose.includes('undergarments'), `${costumeId} should still occlude: ${fcApp.imageTags}`);
  }
  const mech = makeMaid();
  mech.actor.flags.colors = ['Blue', 'Silver', 'Transparent', 'Gold'];
  grantCatalogItem(compiled, mech.store, mech.id, '116');
  const mechApp = buildCharacterAppearance(compiled, mech.store);
  assert.ok(!mechApp.imageTags.includes('bra') && !mechApp.imageTags.includes('panties') && !mechApp.prose.includes('undergarments'), mechApp.imageTags);

  // 6. Direct colorValue: 'transparent' fallback appends 'visible through clothes' for underlayers & preserves inner imageRating
  const dir = makeMaid();
  dir.actor.flags.colors = ['Blue', 'Silver', 'Navy', 'Gold'];
  dir.actor.inventory = [
    { key: 'under_if', name: 'Intimate', slot: 'if', equipped: true, appearance: { prose: 'intimate', imageTags: 'intimate_tag', imageRating: 'sensitive', slot: 'intimate_front', priority: 60 } },
    { key: 'clear_panties', name: 'Clear Panties', slot: 'ub', equipped: true, appearance: { prose: 'clear panties', imageTags: 'clear panties', colorValue: 'transparent', slot: 'underwear_bottom', priority: 70 } },
    { key: 'inner_top', name: 'Top', slot: 'tp', equipped: true, appearance: { prose: 'camisole', imageTags: 'camisole_tag', slot: 'top', priority: 60 } },
    { key: 'clear_coat', name: 'Clear Coat', slot: 'ow', equipped: true, appearance: { prose: 'raincoat', imageTags: 'clear raincoat', colorValue: 'transparent', slot: 'outerwear', priority: 75 } },
  ];
  dir.store.stateRev++;
  const dirApp = buildCharacterAppearance(compiled, dir.store);
  const dirTags = tagSetOf(dirApp.imageTags);
  assert.ok(dirTags.has('clear raincoat') && dirTags.has('camisole_tag'), dirApp.imageTags);
  assert.ok(dirTags.has('clear panties visible through clothes') && dirTags.has('intimate_tag visible through clothes'), dirApp.imageTags);
  assert.equal(dirApp.imageRating, 'sensitive');
});
