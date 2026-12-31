import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE_LB_PATH = path.join(ROOT, 'lorebooks', 'tri_state_core.lorebook');
const FANTASY_LB_PATH = path.join(ROOT, 'lorebooks', 'tri_state_fantasy.lorebook');
const VELVET_LB_PATH = path.join(ROOT, 'lorebooks', 'velvet_labyrinth.lorebook');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');
const DND_LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');

async function loadFantasyWithCore() {
  const core = JSON.parse(fs.readFileSync(CORE_LB_PATH, 'utf8'));
  const fantasy = JSON.parse(fs.readFileSync(FANTASY_LB_PATH, 'utf8'));
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const loaded = await loadManifestFromLorebook(mock.api, {}, { selectedManifestId: 'tri_state_fantasy' });
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.errors.length, 0);
  assert.equal(loaded.compiled.id, 'tri_state_fantasy');
  return { core, fantasy, mock, loaded };
}

test('Tri-State Fantasy lorebook is isolated, disabled, and discovers cleanly alongside all 4 other lorebooks', async () => {
  assert.ok(fs.existsSync(FANTASY_LB_PATH), 'lorebooks/tri_state_fantasy.lorebook should exist');
  const fantasy = JSON.parse(fs.readFileSync(FANTASY_LB_PATH, 'utf8'));
  const core = JSON.parse(fs.readFileSync(CORE_LB_PATH, 'utf8'));
  const velvet = JSON.parse(fs.readFileSync(VELVET_LB_PATH, 'utf8'));
  const maid = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const dnd = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));

  assert.equal(fantasy.lorebookVersion, 5);
  assert.equal(fantasy.categories.length, 1);
  assert.equal(fantasy.categories[0].id, 'cat-tri-state-fantasy-database');
  assert.equal(fantasy.entries.length, 3);
  for (const e of fantasy.entries) {
    assert.equal(e.category, 'cat-tri-state-fantasy-database');
    assert.equal(e.enabled, false, `Entry ${e.displayName} must remain disabled`);
  }

  const otherCats = new Set([...dnd.categories, ...maid.categories, ...velvet.categories, ...core.categories].map((c) => c.id));
  const otherEntries = new Set([...dnd.entries, ...maid.entries, ...velvet.entries, ...core.entries].map((e) => e.id));
  for (const c of fantasy.categories) assert.ok(!otherCats.has(c.id), `Duplicate category: ${c.id}`);
  for (const e of fantasy.entries) assert.ok(!otherEntries.has(e.id), `Duplicate entry: ${e.id}`);

  const combined = createMockApi({
    categories: [...dnd.categories, ...maid.categories, ...velvet.categories, ...core.categories, ...fantasy.categories],
    entries: [...dnd.entries, ...maid.entries, ...velvet.entries, ...core.entries, ...fantasy.entries],
  });
  const { discoverLorebookManifests } = await loadSrc('host/lorebook.ts');
  const disc = await discoverLorebookManifests(combined.api);
  assert.equal(disc.errors.length, 0);
  assert.deepEqual(
    disc.manifests.map((m) => m.id).sort(),
    ['dnd55_srd', 'maid_rpg', 'tri_state_core', 'tri_state_fantasy', 'velvet_labyrinth']
  );
});

test('Tri-State Fantasy extends tri_state_core cleanly with zero errors/warnings and merges core + fantasy catalogs', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const rep = validateManifest(loaded.compiled.manifest);
  assert.equal(rep.ok, true, rep.errors.join('; '));
  assert.equal(rep.warnings.length, 0, `Unexpected warnings: ${rep.warnings.join('; ')}`);

  assert.deepEqual(loaded.categoryChain, ['cat-tri-state-core-database', 'cat-tri-state-fantasy-database']);
  assert.equal(loaded.compiled.manifest.attributes.length, 6);
  assert.equal(Object.keys(loaded.compiled.manifest.skills.skills).length, 12);
  assert.deepEqual(
    loaded.compiled.manifest.ui.tabs.map((t) => t.id),
    ['play', 'roll', 'sheet', 'body', 'system']
  );
  assert.equal(loaded.compiled.manifest.actorGenerator.appearancePools.length, 8);
  assert.ok(loaded.compiled.manifest.classes.knight_errant);
  assert.ok(loaded.compiled.manifest.classes.blade_dancer);
  assert.ok(loaded.compiled.manifest.classes.vanguard);
  assert.ok(loaded.compiled.manifest.items.runic_crystal_plug);
  assert.ok(loaded.compiled.manifest.items.sovereign_bonded_collar);
  assert.ok(loaded.compiled.manifest.restraints.restraints.runic_manacles);
  assert.ok(loaded.compiled.manifest.hooks.some((h) => h.id === 'static_insert_soft_ceiling'));
  assert.ok(loaded.compiled.manifest.hooks.some((h) => h.id === 'composure_overflow_to_arousal'));
});

test('Fantasy mechanics synergize with core hooks, Spoiler Firewall, and capability blocking', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { grantCatalogItem, setItemMode } = await loadSrc('engine/itemsFacilities.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { projectStorytellerView } = await loadSrc('narrative/spoilerFirewall.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Elara' });
  const a = store.actors[store.activeActorId];
  const rng = createRng(1);

  // Runic Crystal Insert in idle mode respects inherited static_insert soft ceiling (40)
  grantCatalogItem(loaded.compiled, store, a.id, 'runic_crystal_plug', { autoEquip: true });
  setItemMode(loaded.compiled, store, a.id, 'runic_crystal_plug', 'idle');
  a.res.arousal = 38;
  store.stateRev++;
  advanceTimeMinutes(loaded.compiled, store, 10, { rng });
  assert.ok(a.res.arousal <= 40, `Idle crystal plug should cap softly at 40 (got ${a.res.arousal})`);

  // Switching to pulsing pushes well past 40
  setItemMode(loaded.compiled, store, a.id, 'runic_crystal_plug', 'pulsing');
  advanceTimeMinutes(loaded.compiled, store, 10, { rng });
  assert.ok(a.res.arousal > 40, `Pulsing crystal plug should exceed 40 (got ${a.res.arousal})`);

  // Hidden sovereign_bonded_collar curse is blocked by Spoiler Firewall until revealed
  grantCatalogItem(loaded.compiled, store, a.id, 'sovereign_bonded_collar', { autoEquip: true });
  const collarInv = a.inventory.find((i) => i.key === 'sovereign_bonded_collar');
  collarInv.curse = loaded.compiled.manifest.items.sovereign_bonded_collar.curse;
  const hiddenView = projectStorytellerView(loaded.compiled, store, { actorId: a.id });
  assert.equal(hiddenView.hiddenCursesBlocked, 1);
  assert.ok(!hiddenView.activeConstraints.some((c) => c.text.includes('sovereign collar')));

  a.revealedCurses.push('sovereign_bonded_collar');
  const revealedView = projectStorytellerView(loaded.compiled, store, { actorId: a.id });
  assert.equal(revealedView.hiddenCursesBlocked, 0);
  assert.ok(revealedView.activeConstraints.some((c) => c.text.includes('sovereign collar')));

  // Runic manacles block weapon_use, two_handed, fine_manipulation, somatic_focus and emit AN cue
  a.activeRestraints.push({ key: 'runic_manacles', durability: 80, tightness: 2 });
  store.stateRev++;
  const caps = getActorComputed(loaded.compiled, store, a.id).capabilities;
  for (const blocked of ['weapon_use', 'two_handed', 'fine_manipulation', 'somatic_focus']) {
    assert.equal(caps.has(blocked), false, `runic_manacles should block '${blocked}'`);
  }
  const boundView = projectStorytellerView(loaded.compiled, store, { actorId: a.id });
  assert.ok(boundView.activeConstraints.some((c) => c.text.includes('rune-etched manacles')));
});

test('Fantasy actorGenerator applies species deltas, inherited appearancePools, mindless slime, and Abyssal Dragon boss preset', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { generateActorFromSpec, applyPresetToSpec } = await loadSrc('engine/actorGenerator.ts');
  const { getEffectiveResources } = await loadSrc('manifest/rolesClasses.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });

  // Elf Blade-Dancer: Elf deltas (+1 grace, +1 allure, -1 vigor) + species appearance + inherited 8 appearancePools
  const elf = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Sylvie',
      role: 'npc',
      level: 1,
      archetype: 'blade_dancer',
      axisValues: { roleTemplate: 'standard', ageCurve: 'adult', species: 'elf', size: 'medium', susceptibility: 'standard' },
    },
    { rng: createRng(5), commit: true, switchTo: true }
  );
  // standard_array [14,13,12,11,10,8] prioritized by [grace, allure] -> grace=14+1=15, allure=13+1=14, vigor=11-1=10
  assert.equal(elf.actor.attr.grace, 15);
  assert.equal(elf.actor.attr.allure, 14);
  const elfSlots = (elf.actor.profileMods?.appearanceEntries || []).map((e) => e.slot);
  assert.ok(elfSlots.includes('species'));
  assert.ok(elfSlots.includes('hair_color'));
  assert.ok(elfSlots.includes('eye_color'));
  assert.ok(elfSlots.includes('anatomy_chest'));
  const elfApp = buildCharacterAppearance(loaded.compiled, store, { actorId: elf.actor.id });
  assert.ok(elfApp.prose.includes('pointed ears'), elfApp.prose);

  // Mire Slime preset: mindless -> omits composure & arousal
  const slimePreset = loaded.compiled.manifest.actorGenerator.presets.find((p) => p.id === 'mire_slime_t0');
  const slime = generateActorFromSpec(loaded.compiled, store, applyPresetToSpec(slimePreset, 'Mire Slime'), {
    rng: createRng(6),
    commit: false,
  });
  const slimeRes = getEffectiveResources(loaded.compiled, slime.actor).map((r) => r.key);
  assert.ok(!slimeRes.includes('composure'));
  assert.ok(!slimeRes.includes('arousal'));

  // Abyssal Dragon preset: Lv.19 Gargantuan Boss with ward shield
  const dragonPreset = loaded.compiled.manifest.actorGenerator.presets.find((p) => p.id === 'abyssal_dragon_t4');
  const dragon = generateActorFromSpec(loaded.compiled, store, applyPresetToSpec(dragonPreset, 'Crystallis'), {
    rng: createRng(7),
    commit: false,
  });
  assert.equal(dragon.actor.level, 19);
  assert.equal(dragon.actor.flags.size, 'gargantuan');
  assert.ok(dragon.actor.shields?.ward?.max > 0);
  assert.ok(dragon.actor.resMax.hp >= 150, `Expected high Apex Boss HP, got ${dragon.actor.resMax.hp}`);
});

test('Tri-State Fantasy UI renders <= 120 valid nodes across modes/tabs and keeps clean prose Memory/AN', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { buildMemoryBlock, buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Aurelia' });
  const noop = () => {};

  for (const mode of ['combat', 'social', 'intimate']) {
    setSceneMode(loaded.compiled, store, mode);
    const nodes = collectUiNodes(renderSidebarPanel(loaded.compiled, store, { onAction: noop, onTab: noop }));
    assert.ok(nodes.length <= 120, `Mode '${mode}' exceeded 120 nodes (${nodes.length})`);
    for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
  }

  const seenSigs = new Set();
  for (const tab of loaded.compiled.manifest.ui.tabs) {
    store.ui.activeTab = tab.id;
    const nodes = collectUiNodes(renderSidebarPanel(loaded.compiled, store, { onAction: noop, onTab: noop }));
    assert.ok(nodes.length <= 120, `Tab '${tab.id}' exceeded 120 nodes (${nodes.length})`);
    const sig = JSON.stringify(nodes.map((n) => [n.type, n.text ?? n.placeholder ?? '']));
    assert.ok(!seenSigs.has(sig), `Tab '${tab.id}' duplicated another tab`);
    seenSigs.add(sig);
  }

  const mem = buildMemoryBlock(loaded.compiled, store);
  const an = buildAuthorNoteBlock(loaded.compiled, store);
  assert.ok(!mem.includes('Image Tags (NAI V5):'), `Memory should stay pure prose:\n${mem}`);
  assert.ok(!an.includes('Voices stir nearby'), `AN should not emit 0-tick track cues:\n${an}`);
  assert.ok(!an.includes('Distant footsteps'), `AN should not emit 0-tick privacy cues:\n${an}`);
});

test('data/tri_state_fantasy_tables.json and docs/tri_state_fantasy_data.md stay in sync with compiled lorebook', async () => {
  const { renderManifestDataMarkdown } = await import('../scripts/lib/render_manifest_data_md.mjs');
  const tablesPath = path.join(ROOT, 'data', 'tri_state_fantasy_tables.json');
  const dataMdPath = path.join(ROOT, 'docs', 'tri_state_fantasy_data.md');
  assert.ok(fs.existsSync(tablesPath));
  assert.ok(fs.existsSync(dataMdPath));

  const rawTables = JSON.parse(fs.readFileSync(tablesPath, 'utf8'));
  const fantasyLb = JSON.parse(fs.readFileSync(FANTASY_LB_PATH, 'utf8'));
  const manifestJson = fantasyLb.entries[0].text.match(/<!-- LITRPG_DATA_START -->\n([\s\S]*?)\n<!-- LITRPG_DATA_END -->/)[1];
  const rawManifest = JSON.parse(manifestJson);

  for (const [k, v] of Object.entries(rawTables)) {
    assert.deepEqual(rawManifest.tables[k], v, `Table '${k}' mismatch`);
    for (const entry of v.entries || []) {
      for (const [vk, vv] of Object.entries(entry.values || {})) {
        assert.ok(typeof vv === 'number' || typeof vv === 'string', `${k}.${entry.range}.values.${vk} must be number or string`);
      }
    }
  }

  const actualMd = fs.readFileSync(dataMdPath, 'utf8');
  const expectedMd = renderManifestDataMarkdown(rawManifest, {
    lorebookRel: 'lorebooks/tri_state_fantasy.lorebook',
    builderRel: 'scripts/build_tri_state_fantasy_lorebook.mjs',
  });
  assert.equal(actualMd, expectedMd, 'docs/tri_state_fantasy_data.md is out of sync');
  assert.ok(actualMd.includes('**Extends:** `tri_state_core`'));
  assert.ok(actualMd.includes('`fantasy_species`'));
  assert.ok(actualMd.includes('`fantasy_bestiary`'));
});
