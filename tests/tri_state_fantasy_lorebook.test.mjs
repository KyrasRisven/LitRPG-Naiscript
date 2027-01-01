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

test('Tri-State Fantasy expanded toys, pony/pet play sets, petsuits, ring/dildo gags, and magic curios work end-to-end', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { grantCatalogItem, setItemMode, useItemAction } = await loadSrc('engine/itemsFacilities.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { projectStorytellerView } = await loadSrc('narrative/spoilerFirewall.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Sylvie' });
  const a = store.actors[store.activeActorId];
  const rng = createRng(9);

  // 1. Rare Strong (thunderstone_orb) vs Light Frequent (faerie_flutter_bead)
  grantCatalogItem(loaded.compiled, store, a.id, 'thunderstone_orb', { autoEquip: true });
  setItemMode(loaded.compiled, store, a.id, 'thunderstone_orb', 'rare_thunder');
  setSceneMode(loaded.compiled, store, 'intimate');
  a.res.arousal = 0;
  advanceTimeMinutes(loaded.compiled, store, 10, { rng });
  assert.equal(a.res.arousal, 0, 'thunderstone rare_thunder must stay quiet at 10m');
  advanceTimeMinutes(loaded.compiled, store, 15, { rng });
  assert.equal(a.res.arousal, 16, 'thunderstone rare_thunder must deliver +16 surge at 25m');

  // Switch to faerie_flutter_bead (edging_veil caps strictly at 75 even under x2.5 mult)
  grantCatalogItem(loaded.compiled, store, a.id, 'faerie_flutter_bead', { autoEquip: true });
  setItemMode(loaded.compiled, store, a.id, 'faerie_flutter_bead', 'edging_veil');
  a.res.arousal = 65;
  a.res.climax_count = 4;
  a.conditions = [{ key: 'flustered', unit: 'permanent' }, { key: 'exposed', unit: 'permanent' }];
  store.stateRev++;
  advanceTimeMinutes(loaded.compiled, store, 10, { rng });
  assert.equal(a.res.arousal, 75, 'faerie_flutter_bead edging_veil must cap at 75');

  // 2. Combat-triggered battle_hymn_plug (vanguard_pulse)
  a.conditions = [];
  a.res.climax_count = 0;
  a.res.arousal = 10;
  grantCatalogItem(loaded.compiled, store, a.id, 'battle_hymn_plug', { autoEquip: true });
  setItemMode(loaded.compiled, store, a.id, 'battle_hymn_plug', 'vanguard_pulse');
  setSceneMode(loaded.compiled, store, 'combat');
  runCheck(loaded.compiled, store, 'attack', { actorId: a.id, dc: 10 }, { rng });
  assert.equal(a.res.arousal, 16, 'battle_hymn_plug vanguard_pulse should add +6 arousal on combat attack');

  // 3. Fluster-triggered teasing_siren_clamps (isolated on a fresh actor so earlier toys don't tick)
  const fStore = createInitialStore(loaded.compiled, { actorName: 'Nyx' });
  const f = fStore.actors[fStore.activeActorId];
  grantCatalogItem(loaded.compiled, fStore, f.id, 'teasing_siren_clamps', { autoEquip: true });
  setItemMode(loaded.compiled, fStore, f.id, 'teasing_siren_clamps', 'fluster_surge');
  setSceneMode(loaded.compiled, fStore, 'intimate');
  f.res.arousal = 10;
  f.res.composure = 10;
  f.conditions = [];
  fStore.stateRev++;
  advanceTimeMinutes(loaded.compiled, fStore, 2, { rng });
  assert.equal(f.res.arousal, 10, 'fluster_surge must stay dormant while composed');
  f.conditions = [{ key: 'flustered', unit: 'permanent' }];
  fStore.stateRev++;
  advanceTimeMinutes(loaded.compiled, fStore, 2, { rng });
  assert.ok(f.res.arousal > 10, 'fluster_surge must activate when flustered');

  // 4. Pony gear, pet play gear, petsuit, ring gag, dildo gag capability blocking & appearance prose
  const gStore = createInitialStore(loaded.compiled, { actorName: 'Elara' });
  const g = gStore.actors[gStore.activeActorId];
  grantCatalogItem(loaded.compiled, gStore, g.id, 'sculpted_dildo_gag', { autoEquip: true });
  grantCatalogItem(loaded.compiled, gStore, g.id, 'equine_hoof_mittens', { autoEquip: true });
  grantCatalogItem(loaded.compiled, gStore, g.id, 'dressage_pony_boots', { autoEquip: true });
  grantCatalogItem(loaded.compiled, gStore, g.id, 'hound_leather_petsuit', { autoEquip: true });
  gStore.stateRev++;
  const caps = getActorComputed(loaded.compiled, gStore, g.id).capabilities;
  assert.equal(caps.has('speech'), false);
  assert.equal(caps.has('weapon_use'), false);
  assert.equal(caps.has('sprint'), false);
  assert.equal(caps.has('flee'), false);
  const gApp = buildCharacterAppearance(loaded.compiled, gStore, { actorId: g.id });
  assert.ok(gApp.prose.includes('petsuit'), `Expected petsuit prose, got: ${gApp.prose}`);

  // 5. Magic curios: stat mods, arousal decay boost, Spoiler Firewall narrative cue, active action
  const mStore = createInitialStore(loaded.compiled, { actorName: 'Seraphina' });
  const m = mStore.actors[mStore.activeActorId];
  const baseComp = getActorComputed(loaded.compiled, mStore, m.id);
  grantCatalogItem(loaded.compiled, mStore, m.id, 'whisperstep_slippers', { autoEquip: true });
  grantCatalogItem(loaded.compiled, mStore, m.id, 'signet_of_iron_decorum', { autoEquip: true });
  grantCatalogItem(loaded.compiled, mStore, m.id, 'amulet_of_transparent_hearts', { autoEquip: true });
  grantCatalogItem(loaded.compiled, mStore, m.id, 'chalice_of_velvet_truth', { autoEquip: false });
  mStore.stateRev++;
  const modComp = getActorComputed(loaded.compiled, mStore, m.id);
  assert.equal(modComp.derived.evasion, baseComp.derived.evasion + 2);
  assert.equal(modComp.derived.tempo, baseComp.derived.tempo + 1);
  assert.equal(modComp.derived.poise, baseComp.derived.poise + 1); // +2 signet -1 amulet

  // signet_of_iron_decorum boosts arousal decay (1.5x -> floor(1.5 * 2) = 3 for 2 min)
  m.res.arousal = 20;
  advanceTimeMinutes(loaded.compiled, mStore, 2, { rng });
  assert.equal(m.res.arousal, 17, 'signet_of_iron_decorum should speed arousal decay by 1.5x');

  // Spoiler Firewall surfaces ItemDef.narrative.proseCue
  const view = projectStorytellerView(loaded.compiled, mStore, { actorId: m.id });
  assert.ok(view.activeConstraints.some((c) => c.text.includes('rose-quartz amulet')), 'ItemDef narrative proseCue missing from Spoiler Firewall');

  // chalice_of_velvet_truth active action works
  m.res.composure = 10;
  const sipRes = useItemAction(loaded.compiled, mStore, m.id, 'chalice_of_velvet_truth', 'sip', { rng });
  assert.equal(sipRes.ok, true, sipRes.message);
  assert.ok(m.res.composure > 10, 'chalice_of_velvet_truth should restore composure');
});

test('Tri-State Fantasy 30 new achievements (Combat/Social/Lewd) and 15 special perks unlock cleanly and apply stat modifiers', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { evaluateDeterministicAchievements, unlockAchievement } = await loadSrc('engine/achievements.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { aggregateActorItemMods } = await loadSrc('manifest/itemEffects.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const fantasyLb = JSON.parse(fs.readFileSync(FANTASY_LB_PATH, 'utf8'));
  const manifestJson = fantasyLb.entries[0].text.match(/<!-- LITRPG_DATA_START -->\n([\s\S]*?)\n<!-- LITRPG_DATA_END -->/)[1];
  const rawManifest = JSON.parse(manifestJson);

  const achKeys = Object.keys(rawManifest.achievements || {});
  assert.ok(achKeys.length >= 36, `Expected >= 36 fantasy achievements, got ${achKeys.length}`);
  for (const [k, def] of Object.entries(rawManifest.achievements)) {
    assert.ok(typeof def.title === 'string' && def.title.trim().length > 0, `${k}.title missing`);
    assert.ok(typeof def.criteria === 'string' && def.criteria.trim().length > 0, `${k}.criteria missing`);
    assert.ok(Array.isArray(def.onUnlock) && def.onUnlock.length > 0, `${k}.onUnlock must reward at least one action`);
  }

  const expectedPerks = [
    'titan_breaker', 'untouchable_footwork', 'aegis_of_grit', 'spellbreaker_edge', 'pack_hunter_tempo',
    'silver_envoy', 'gilded_broker', 'velvet_alibi', 'oathbound_gravitas', 'peacemaker_aura',
    'velvet_edge_mastery', 'show_pony_gait', 'devoted_pet_charm', 'silent_poise', 'crimson_stamina',
  ];
  for (const pk of expectedPerks) {
    assert.ok(loaded.compiled.manifest.powers[pk], `Missing perk power '${pk}'`);
  }

  const rng = createRng(11);

  // Combat deterministic unlock: iron_bulwark_stand -> aegis_of_grit (+1 vigor, +1 poise)
  const cStore = createInitialStore(loaded.compiled, { actorName: 'Garrick' });
  const cActor = cStore.actors[cStore.activeActorId];
  const cBase = getActorComputed(loaded.compiled, cStore, cActor.id);
  const cBaseVigor = cBase.attr.vigor;
  const cBasePoise = cBase.derived.poise;
  setSceneMode(loaded.compiled, cStore, 'combat');
  cActor.conditions.push({ key: 'arcane_warded', unit: 'permanent' });
  cStore.stateRev++;
  const cWithWard = getActorComputed(loaded.compiled, cStore, cActor.id);
  const cUnlocked = evaluateDeterministicAchievements(loaded.compiled, cStore, { actorId: cActor.id, rng });
  assert.ok(cUnlocked.some((u) => u.key === 'iron_bulwark_stand'), 'Expected iron_bulwark_stand to unlock');
  assert.ok(cActor.traits.includes('aegis_of_grit'), 'Expected aegis_of_grit trait to be granted');
  assert.ok(cActor.res.xp >= 60, `Expected >= 60 XP, got ${cActor.res.xp}`);
  const cAfter = getActorComputed(loaded.compiled, cStore, cActor.id);
  assert.equal(cAfter.attr.vigor, cBaseVigor + 1);
  assert.equal(cAfter.derived.poise, cWithWard.derived.poise + 1);
  assert.equal(cAfter.derived.poise, cBasePoise + 2); // +1 arcane_warded +1 aegis_of_grit

  // Social deterministic unlock: patron_of_the_realm -> 120 XP + 250 coin
  const sStore = createInitialStore(loaded.compiled, { actorName: 'Isolde' });
  const sActor = sStore.actors[sStore.activeActorId];
  const sStartCoin = sActor.res.coin;
  setSceneMode(loaded.compiled, sStore, 'social');
  sActor.res.favor = 5;
  sStore.stateRev++;
  const sUnlocked = evaluateDeterministicAchievements(loaded.compiled, sStore, { actorId: sActor.id, rng });
  assert.ok(sUnlocked.some((u) => u.key === 'patron_of_the_realm'), 'Expected patron_of_the_realm to unlock');
  assert.equal(sActor.res.xp, 120);
  assert.equal(sActor.res.coin, sStartCoin + 250);

  // Lewd deterministic unlock: edging_virtuoso -> velvet_edge_mastery (+1 poise, 1.25x arousal decay)
  const lStore = createInitialStore(loaded.compiled, { actorName: 'Veyra' });
  const lActor = lStore.actors[lStore.activeActorId];
  const lBasePoise = getActorComputed(loaded.compiled, lStore, lActor.id).derived.poise;
  setSceneMode(loaded.compiled, lStore, 'intimate');
  lActor.res.arousal = 77;
  lStore.stateRev++;
  const lUnlocked = evaluateDeterministicAchievements(loaded.compiled, lStore, { actorId: lActor.id, rng });
  assert.ok(lUnlocked.some((u) => u.key === 'edging_virtuoso'), 'Expected edging_virtuoso to unlock');
  assert.ok(lActor.traits.includes('velvet_edge_mastery'), 'Expected velvet_edge_mastery trait');
  assert.equal(lActor.res.xp, 75);
  assert.equal(getActorComputed(loaded.compiled, lStore, lActor.id).derived.poise, lBasePoise + 1);
  const lMods = aggregateActorItemMods(loaded.compiled, lStore, lActor);
  assert.equal(lMods.decayRateMult.arousal, 1.25);

  // Narrative perk unlocks: silver_tongued_envoy & giant_slayer
  const nStore = createInitialStore(loaded.compiled, { actorName: 'Cassian' });
  const nActor = nStore.actors[nStore.activeActorId];
  const nBase = getActorComputed(loaded.compiled, nStore, nActor.id);
  unlockAchievement(loaded.compiled, nStore, 'silver_tongued_envoy', { actorId: nActor.id, rng });
  unlockAchievement(loaded.compiled, nStore, 'giant_slayer', { actorId: nActor.id, rng });
  const nAfter = getActorComputed(loaded.compiled, nStore, nActor.id);
  assert.ok(nActor.traits.includes('silver_envoy'));
  assert.ok(nActor.traits.includes('titan_breaker'));
  assert.equal(nAfter.derived.magnetism, nBase.derived.magnetism + 1);
  assert.equal(nAfter.derived.force, nBase.derived.force + 1);
  assert.equal(nActor.res.xp, 175);
});

test('Tri-State Fantasy expanded 30-entry Bestiary covers Lv. 1–20 across T0–T4 and new monster presets generate cleanly', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { generateActorFromSpec, applyPresetToSpec } = await loadSrc('engine/actorGenerator.ts');
  const { getEffectiveResources } = await loadSrc('manifest/rolesClasses.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const bestiary = loaded.compiled.manifest.tables.fantasy_bestiary;
  const creatureNames = loaded.compiled.manifest.tables.fantasy_creature_names;
  assert.equal(bestiary.entries.length, 30);
  assert.equal(bestiary.dice, '1d30');
  assert.equal(creatureNames.entries.length, 20);

  const levelsSet = new Set();
  const tiersSet = new Set();
  let monsterCount = 0;
  for (const e of bestiary.entries) {
    levelsSet.add(e.values.level);
    tiersSet.add(e.values.tier);
    if (e.values.type === 'monster') monsterCount++;
  }
  for (let lv = 1; lv <= 20; lv++) {
    assert.ok(levelsSet.has(lv), `Bestiary missing level ${lv}`);
  }
  for (const t of ['T0', 'T1', 'T2', 'T3', 'T4']) {
    assert.ok(tiersSet.has(t), `Bestiary missing tier ${t}`);
  }
  assert.ok(monsterCount >= 20, `Expected >= 20 monster entries, got ${monsterCount}`);

  const store = createInitialStore(loaded.compiled, { actorName: 'Hunter' });
  const presets = loaded.compiled.manifest.actorGenerator.presets;
  const makeFromPreset = (id, name, seed) => {
    const p = presets.find((x) => x.id === id);
    assert.ok(p, `Missing preset '${id}'`);
    return generateActorFromSpec(loaded.compiled, store, applyPresetToSpec(p, name), { rng: createRng(seed), commit: false });
  };

  const goblin = makeFromPreset('goblin_pilferer_t0', 'Goblin Pilferer', 21);
  assert.equal(goblin.actor.level, 1);
  assert.equal(goblin.actor.flags.size, 'small');

  const mimic = makeFromPreset('velvet_mimic_t0', 'Velvet Mimic', 22);
  const mimicRes = getEffectiveResources(loaded.compiled, mimic.actor).map((r) => r.key);
  assert.ok(!mimicRes.includes('composure'));
  assert.ok(!mimicRes.includes('arousal'));

  const golem = makeFromPreset('runic_brass_golem_t3', 'Brass Golem', 23);
  assert.equal(golem.actor.level, 12);
  const golemRes = getEffectiveResources(loaded.compiled, golem.actor).map((r) => r.key);
  assert.ok(!golemRes.includes('composure'));
  assert.ok(!golemRes.includes('arousal'));

  const alraune = makeFromPreset('nectar_alraune_t1', 'Nectar Alraune', 24);
  assert.equal(alraune.actor.level, 6);

  const lamia = makeFromPreset('gilded_lamia_t2', 'Gilded Lamia', 25);
  assert.equal(lamia.actor.level, 7);
  assert.equal(lamia.actor.flags.size, 'large');

  const archfiend = makeFromPreset('eclipse_archfiend_t4', 'Eclipse Archfiend', 26);
  assert.equal(archfiend.actor.level, 20);
  assert.equal(archfiend.actor.flags.size, 'large');
  assert.ok(archfiend.actor.shields?.ward?.max > 0);
  assert.ok(archfiend.actor.resMax.hp >= 150, `Expected high archfiend HP, got ${archfiend.actor.resMax.hp}`);
});

test('Tri-State Fantasy adds 4 new starting classes and 4 new starting scenarios cleanly', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { getStoryStartScenarios, prepareStoryWorldAndCast } = await loadSrc('engine/storyStart.ts');
  const { renderStoryStartModal } = await loadSrc('ui/tabs/playTab.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const expectedClasses = [
    'knight_errant', 'arcanist', 'blade_dancer', 'sylvan_warden',
    'dawn_cleric', 'shadow_rogue', 'runic_alchemist', 'court_minstrel',
  ];
  for (const ck of expectedClasses) {
    assert.ok(loaded.compiled.manifest.classes[ck], `Missing class '${ck}'`);
  }

  const newClassChecks = [
    { key: 'dawn_cleric', item: 'sunlit_mace', skill: 'discipline', power: 'dawn_blessing' },
    { key: 'shadow_rogue', item: 'shadow_leathers', skill: 'stealth', power: 'cutpurse_feint' },
    { key: 'runic_alchemist', item: 'alchemist_bandolier', skill: 'lore', power: 'volatile_flask' },
    { key: 'court_minstrel', item: 'gilded_lute', skill: 'persuasion', power: 'velvet_ballad' },
  ];
  const cStore = createInitialStore(loaded.compiled, { actorName: 'Tester' });
  for (const [idx, chk] of newClassChecks.entries()) {
    const gen = generateActorFromSpec(
      loaded.compiled,
      cStore,
      {
        name: `Hero_${chk.key}`,
        role: 'pc',
        level: 1,
        archetype: chk.key,
        axisValues: { roleTemplate: 'standard', ageCurve: 'adult', species: 'human', size: 'medium', susceptibility: 'standard' },
      },
      { rng: createRng(40 + idx), commit: false }
    );
    assert.ok(gen.actor.inventory.some((i) => i.key === chk.item), `${chk.key} missing starter item '${chk.item}'`);
    assert.ok((gen.actor.skillState?.[chk.skill]?.pts ?? 0) >= 1, `${chk.key} missing skill '${chk.skill}'`);
    assert.ok((gen.actor.flags?.powers || []).includes(chk.power), `${chk.key} missing Lv.1 power '${chk.power}'`);
  }

  const scenarioIds = getStoryStartScenarios(loaded.compiled).map((s) => s.id);
  for (const sid of [
    'tavern_wager', 'border_patrol', 'gilded_court_parlor',
    'sylvan_grove_shrine', 'arcane_spire_archive', 'under_crypt_delve', 'alraune_conservatory',
  ]) {
    assert.ok(scenarioIds.includes(sid), `Missing scenario '${sid}'`);
  }

  // Under-Crypt delve spawns 2 creatures, switches to combat, sets Under-Crypt region, and starts turns
  const cryptStore = createInitialStore(loaded.compiled, { actorName: 'Delver' });
  const cryptRes = await prepareStoryWorldAndCast(loaded.compiled, cryptStore, {
    scenarioId: 'under_crypt_delve',
    rng: createRng(50),
  });
  assert.equal(cryptRes.ok, true);
  assert.equal(cryptStore.stage.mode, 'combat');
  assert.equal(cryptStore.stage.fields.realmRegion, 'Subterranean Ruins');
  assert.equal(cryptRes.spawnedNames.length, 2);
  assert.equal(cryptStore.turns.active, true);

  // Sylvan Grove shrine switches to social, sets Sylvan Grove region, spawns Briar Dryad
  const groveStore = createInitialStore(loaded.compiled, { actorName: 'Wanderer' });
  const groveRes = await prepareStoryWorldAndCast(loaded.compiled, groveStore, {
    scenarioId: 'sylvan_grove_shrine',
    rng: createRng(51),
  });
  assert.equal(groveRes.ok, true);
  assert.equal(groveStore.stage.mode, 'social');
  assert.equal(groveStore.stage.fields.realmRegion, 'Enchanted Woods');
  assert.equal(groveRes.spawnedNames.length, 1);

  // Story Start modal renders cleanly within 120 nodes across paginated scenarios
  groveStore.ui.pendingDecision = { kind: 'story_start', draft: { scenarioPage: 1 } };
  const modalNodes = collectUiNodes(renderStoryStartModal(loaded.compiled, groveStore, {}));
  assert.ok(modalNodes.length <= 120, `Story start modal exceeded 120 nodes: ${modalNodes.length}`);
  for (const n of modalNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
});

test('Ecological bestiary fuzzy matching clamps monster level ranges appropriately across Lv. 1–20', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { matchBestiaryEntry, planNarrativeHostiles } = await loadSrc('engine/actorGenerator.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');

  // Every bestiary entry has valid minLevel <= level <= maxLevel and non-empty aliases
  const bestiary = loaded.compiled.manifest.tables.fantasy_bestiary;
  for (const entry of bestiary.entries) {
    const v = entry.values;
    assert.ok(typeof v.minLevel === 'number' && typeof v.maxLevel === 'number', `${v.key} missing min/maxLevel`);
    assert.ok(v.minLevel >= 1 && v.minLevel <= v.level && v.level <= v.maxLevel && v.maxLevel <= 20, `${v.key} bad range ${v.minLevel}-${v.level}-${v.maxLevel}`);
    assert.ok(typeof v.aliases === 'string' && v.aliases.trim().length > 0, `${v.key} missing aliases`);
  }

  // Helper to build a store with a PC at a given level
  const makeStoreAt = (lv) => {
    const s = createInitialStore(loaded.compiled, { actorName: 'Hero' });
    s.actors[s.activeActorId].faction = 'party';
    s.actors[s.activeActorId].level = lv;
    return s;
  };

  // Goblins across level spectrum: Lv.1 ok, Lv.7 ok, Lv.18 capped at 9 (never Lv.20 apex goblin)
  const gobLv1 = planNarrativeHostiles(loaded.compiled, makeStoreAt(1), [{ name: 'Goblins', count: 2, threat: 'minion' }]);
  assert.equal(gobLv1[0].matchedKey, 'goblin_pilferer');
  assert.equal(gobLv1[0].level, 1);
  assert.equal(gobLv1[0].outOfTier, null);

  const gobLv7 = planNarrativeHostiles(loaded.compiled, makeStoreAt(7), [{ name: 'Goblin Raiders', type: 'goblin', count: 2 }]);
  assert.equal(gobLv7[0].matchedKey, 'goblin_pilferer');
  assert.ok(gobLv7[0].level >= 6 && gobLv7[0].level <= 7, `Expected mid-level goblin, got Lv.${gobLv7[0].level}`);
  assert.equal(gobLv7[0].outOfTier, null);

  const gobLv18 = planNarrativeHostiles(loaded.compiled, makeStoreAt(18), [{ name: 'Goblins', count: 2, threat: 'boss' }]);
  assert.equal(gobLv18[0].matchedKey, 'goblin_pilferer');
  assert.ok(gobLv18[0].level <= 9, `Goblin exceeded ecological cap: Lv.${gobLv18[0].level}`);
  assert.equal(gobLv18[0].outOfTier, 'below');
  assert.notEqual(gobLv18[0].threat, 'boss', 'Low-tier goblin must not become boss');

  // Dragon at Lv.2 is floored at minLevel 8 (outOfTier: above), forceScaleToParty scales down to Lv.2..5
  const dragLv2 = planNarrativeHostiles(loaded.compiled, makeStoreAt(2), [{ name: 'Dragon', count: 1, threat: 'boss' }]);
  assert.equal(dragLv2[0].matchedKey, 'abyssal_dragon');
  assert.equal(dragLv2[0].level, 8);
  assert.equal(dragLv2[0].outOfTier, 'above');

  const dragScaled = planNarrativeHostiles(loaded.compiled, makeStoreAt(2), [{ name: 'Dragon', count: 1, threat: 'boss' }], { forceScaleToParty: true });
  assert.ok(dragScaled[0].level >= 2 && dragScaled[0].level <= 5, `Expected scaled dragon Lv.2-5, got ${dragScaled[0].level}`);

  // Multi-tier family matching
  assert.equal(matchBestiaryEntry(loaded.compiled, 'demon', 6)?.key, 'fiend_infiltrator');
  assert.equal(matchBestiaryEntry(loaded.compiled, 'demon', 16)?.key, 'eclipse_archfiend');
  assert.equal(matchBestiaryEntry(loaded.compiled, 'fae', 2)?.key, 'briar_pixie');
  assert.equal(matchBestiaryEntry(loaded.compiled, 'fae', 5)?.key, 'briar_dryad');
  assert.equal(matchBestiaryEntry(loaded.compiled, 'fae', 14)?.key, 'unseelie_regent');
});

test('Reactive observer newHostiles clamps count to threat budget, avoids pink-elephanting, and honors autoTrackHostiles', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { buildMemoryBlock, buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { parseAndClampObserverJson, applyObserverResult } = await loadSrc('narrative/observer.ts');
  const { spawnNarrativeHostiles } = await loadSrc('engine/actorGenerator.ts');
  const { renderSidebarHeader } = await loadSrc('ui/headerAndBar.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const soloStore = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  soloStore.actors[soloStore.activeActorId].faction = 'party';
  setSceneMode(loaded.compiled, soloStore, 'social');

  // Storyteller Memory/AN stay free of enemy-spawning instructions (no pink-elephanting)
  const mem = buildMemoryBlock(loaded.compiled, soloStore);
  const an = buildAuthorNoteBlock(loaded.compiled, soloStore);
  for (const txt of [mem, an]) {
    assert.ok(!txt.includes('newHostiles'), 'Storyteller context must not mention newHostiles');
    assert.ok(!txt.includes('fantasy_bestiary'), 'Storyteller context must not mention fantasy_bestiary');
    assert.ok(!txt.toLowerCase().includes('spawn enemies'), 'Storyteller context must not instruct spawning enemies');
  }

  // Solo Lv.1 PC facing "20 goblins" -> clamped to 3 minions (omittedCount: 17)
  const parsed20 = parseAndClampObserverJson(
    loaded.compiled,
    soloStore,
    JSON.stringify({
      newHostiles: [{ name: 'Goblin', type: 'goblin', count: 20, threat: 'minion', concept: 'Rushing from the shadows.' }],
    })
  );
  assert.equal(parsed20.newHostiles.length, 1);
  assert.equal(parsed20.newHostiles[0].count, 12); // parser pre-cap
  const applied = applyObserverResult(loaded.compiled, soloStore, parsed20, { rng: createRng(7) });
  assert.equal(applied.suggestedHostiles.length, 1);
  assert.equal(applied.suggestedHostiles[0].count, 3);
  assert.equal(applied.suggestedHostiles[0].omittedCount, 9);

  // Header shows confirmation banner within node budget
  const hdrNodes = collectUiNodes({ type: 'column', content: renderSidebarHeader(loaded.compiled, soloStore, {}) });
  assert.ok(JSON.stringify(hdrNodes).includes('Foes: 3× Goblin (Lv.1)'));
  assert.ok(hdrNodes.length <= 60);

  // Spawning starts combat and turns with 3 distinct goblins
  const spawnedRes = spawnNarrativeHostiles(loaded.compiled, soloStore, applied.suggestedHostiles, { rng: createRng(8) });
  assert.equal(spawnedRes.ok, true);
  assert.equal(spawnedRes.spawned.length, 3);
  assert.equal(soloStore.stage.mode, 'combat');
  assert.equal(soloStore.turns.active, true);

  // 4-person Lv.7 party facing 20 goblins -> up to 6 mid-level goblins
  const p4Store = createInitialStore(loaded.compiled, { actorName: 'Lead' });
  p4Store.actors[p4Store.activeActorId].faction = 'party';
  p4Store.actors[p4Store.activeActorId].level = 7;
  for (let i = 1; i <= 3; i++) {
    const c = createInitialActor(loaded.compiled, `c_${i}`, `Ally ${i}`, { role: 'companion', faction: 'party', seed: 30 + i });
    c.level = 7;
    p4Store.actors[c.id] = c;
  }
  const p4Applied = applyObserverResult(loaded.compiled, p4Store, parsed20, { rng: createRng(9) });
  assert.equal(p4Applied.suggestedHostiles[0].count, 6);
  assert.ok(p4Applied.suggestedHostiles[0].level >= 6 && p4Applied.suggestedHostiles[0].level <= 7);

  // autoTrackHostiles: true auto-spawns in-tier foes, but pauses on out-of-tier above (Dragon at Lv.2)
  const autoStore = createInitialStore(loaded.compiled, { actorName: 'Adventurer' });
  autoStore.actors[autoStore.activeActorId].faction = 'party';
  autoStore.actors[autoStore.activeActorId].level = 2;
  autoStore.settings = { autoTrackHostiles: true };
  const autoGob = applyObserverResult(
    loaded.compiled,
    autoStore,
    parseAndClampObserverJson(loaded.compiled, autoStore, JSON.stringify({ newHostiles: [{ name: 'Goblin', count: 2, threat: 'minion' }] })),
    { rng: createRng(10) }
  );
  assert.equal(autoStore.ui.suggestedHostiles, null);
  assert.ok(autoGob.changes.some((c) => c.includes('Hostiles entered:')));

  const autoDrag = applyObserverResult(
    loaded.compiled,
    autoStore,
    parseAndClampObserverJson(loaded.compiled, autoStore, JSON.stringify({ newHostiles: [{ name: 'Dragon', count: 1, threat: 'boss' }] })),
    { rng: createRng(11) }
  );
  assert.equal(autoDrag.suggestedHostiles?.[0].outOfTier, 'above');
  assert.ok(Array.isArray(autoStore.ui.suggestedHostiles) && autoStore.ui.suggestedHostiles.length === 1);
  const outHdr = collectUiNodes({ type: 'column', content: renderSidebarHeader(loaded.compiled, autoStore, {}) });
  assert.ok(JSON.stringify(outHdr).includes('Out-of-tier:'));
  assert.ok(JSON.stringify(outHdr).includes('Scale Lv.'));
});

test('Tri-State Fantasy routes character creation purely through Actor Studio with no Wizard chargen', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { createActorGenDraft, applyPresetToSpec, generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  assert.ok(!loaded.compiled.manifest.chargen || loaded.compiled.manifest.chargen.length === 0, 'Tri-State Fantasy must not define standalone chargen wizard');

  const emptyStore = createInitialStore(loaded.compiled, { emptyActors: true });
  for (const tab of ['play', 'sheet', 'body']) {
    emptyStore.ui.activeTab = tab;
    const nodes = collectUiNodes(renderSidebarPanel(loaded.compiled, emptyStore, {}));
    assert.ok(!nodes.some((n) => n.type === 'button' && (n.text === 'Wizard' || n.text === 'Auto-Roll' || n.text === 'Guided Wizard')), `tab=${tab} should not show Wizard/Auto-Roll`);
    assert.ok(nodes.some((n) => n.type === 'button' && (n.text === 'Create Character' || n.text === '+ Create')), `tab=${tab} should link to Actor Studio`);
  }

  emptyStore.ui.activeTab = 'sheet';
  emptyStore.ui.pendingDecision = { kind: 'actor_gen', draft: createActorGenDraft(loaded.compiled, { mode: 'pick_mode', role: 'pc', playerControlled: true }) };
  const studioNodes = collectUiNodes(renderSidebarPanel(loaded.compiled, emptyStore, {}));
  assert.ok(studioNodes.some((n) => n.type === 'button' && n.text === 'Build Character'), 'Actor Studio should show Build Character');
  assert.ok(studioNodes.some((n) => n.type === 'button' && n.text === 'New PC (Lv.1)'), 'Actor Studio should show New PC (Lv.1) preset');
  assert.ok(!studioNodes.some((n) => n.type === 'button' && n.text === 'Guided Wizard'), 'Actor Studio should not show Guided Wizard on Tri-State');

  const pcPreset = loaded.compiled.manifest.actorGenerator.presets.find((p) => p.id === 'pc_starter');
  assert.ok(pcPreset, 'Expected pc_starter preset');
  const gen = generateActorFromSpec(loaded.compiled, emptyStore, applyPresetToSpec(pcPreset, 'Aldric'), { rng: createRng(31), commit: true, switchTo: true });
  assert.equal(gen.actor.role, 'pc');
  assert.equal(gen.actor.level, 1);
  assert.equal(gen.actor.playerControlled, true);
  assert.ok(gen.actor.inventory.some((i) => i.key === 'everyday_top'));
  assert.ok((gen.actor.profileMods?.appearanceEntries || []).some((e) => e.slot === 'hair_color'));
});

test('Cast Roster delete button requires two-step confirmation', async () => {
  const { core, fantasy } = await loadFantasyWithCore();
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createInitialActor } = await loadSrc('state/store.ts');
  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);

  const { compiled, store } = host.getState();
  const hero = store.actors[store.activeActorId];
  const ally = createInitialActor(compiled, 'ally_1', 'Lyra', { role: 'companion', faction: 'party', seed: 9 });
  store.actors[ally.id] = ally;
  store.ui.activeTab = 'sheet';
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Sheet').callback();

  // First click on Lyra's ✕ opens confirmation without deleting
  let nodes = getLastPanel();
  const xBtns = nodes.filter((n) => n.type === 'button' && n.text === '✕');
  assert.ok(xBtns.length >= 2, 'Expected delete buttons for hero and ally');
  await xBtns[1].callback();
  nodes = getLastPanel();
  assert.ok(nodes.length <= 120, `Sheet tab exceeded 120 nodes: ${nodes.length}`);
  assert.ok(store.actors[ally.id], 'First click must not delete actor');
  assert.ok(nodes.some((n) => n.type === 'text' && String(n.text).includes('Delete Lyra?')));

  // Cancel keeps actor and clears confirmation
  await nodes.find((n) => n.type === 'button' && n.text === 'Cancel').callback();
  nodes = getLastPanel();
  assert.ok(store.actors[ally.id], 'Cancel must keep actor');
  assert.ok(!nodes.some((n) => n.type === 'text' && String(n.text).includes('Delete Lyra?')));

  // Click ✕ then Confirm removes actor
  await nodes.filter((n) => n.type === 'button' && n.text === '✕')[1].callback();
  nodes = getLastPanel();
  await nodes.find((n) => n.type === 'button' && n.text === 'Confirm').callback();
  assert.equal(host.getState().store.actors[ally.id], undefined, 'Confirm must remove actor');
  assert.ok(host.getState().store.actors[hero.id], 'Other actors must remain intact');
});

test('Exact age replaces humanoid Age/Size toggles and derives life stage and size from species', async () => {
  const { core, fantasy, loaded } = await loadFantasyWithCore();
  const {
    createActorGenDraft,
    generateActorFromSpec,
    parseAiActorJson,
  } = await loadSrc('engine/actorGenerator.ts');
  const { buildCharacterProse } = await loadSrc('host/characterLorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });

  // 1. Actor Studio UI hides Age/Size axis toggles for pc/npc, shows exact Age controls; creature shows Size toggle
  store.ui.activeTab = 'sheet';
  store.ui.pendingDecision = {
    kind: 'actor_gen',
    prompt: 'Actor Studio',
    draft: createActorGenDraft(loaded.compiled, { mode: 'npc_builder', role: 'pc', age: 80, axisValues: { roleTemplate: 'standard', species: 'fae_touched', susceptibility: 'standard' } }),
  };
  let pcNodes = collectUiNodes(renderSidebarPanel(loaded.compiled, store, {}));
  assert.ok(pcNodes.length <= 120, `pc npc_builder exceeded 120 nodes: ${pcNodes.length}`);
  assert.ok(pcNodes.some((n) => n.type === 'text' && String(n.text).includes('Age 80 · Prime Adult · Size: Small')));
  assert.ok(!pcNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Size:')), 'Humanoid builder must not show Size toggle');
  assert.ok(!pcNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Age:')), 'Humanoid builder must not show Age curve toggle');

  store.ui.pendingDecision = {
    kind: 'actor_gen',
    prompt: 'Actor Studio',
    draft: createActorGenDraft(loaded.compiled, { mode: 'npc_builder', role: 'creature' }),
  };
  const creatureNodes = collectUiNodes(renderSidebarPanel(loaded.compiled, store, {}));
  assert.ok(creatureNodes.length <= 120, `creature npc_builder exceeded 120 nodes: ${creatureNodes.length}`);
  assert.ok(creatureNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Size:')), 'Creature builder must keep Size toggle');
  assert.ok(!creatureNodes.some((n) => n.type === 'text' && String(n.text) === 'Age:'), 'Creature builder must not show exact Age input');

  // 2. Species + exact age derivation and prose smoothing
  const humanChild = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Pip', role: 'npc', age: 9, axisValues: { roleTemplate: 'civilian', species: 'human', susceptibility: 'standard' } },
    { rng: createRng(101), commit: true, switchTo: false }
  ).actor;
  assert.equal(humanChild.flags.age, 9);
  assert.equal(humanChild.flags.ageCurve, 'child');
  assert.equal(humanChild.flags.size, 'small');
  assert.equal(humanChild.flags.allowIntimate, 0);
  assert.ok(!(humanChild.profileMods?.appearanceEntries || []).some((e) => e.slot === 'anatomy_chest'));

  const humanAdult = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Aldric', role: 'pc', age: 24, axisValues: { roleTemplate: 'standard', species: 'human', susceptibility: 'standard' } },
    { rng: createRng(102), commit: true, switchTo: false }
  ).actor;
  assert.equal(humanAdult.flags.age, 24);
  assert.equal(humanAdult.flags.ageCurve, 'adult');
  assert.equal(humanAdult.flags.size, 'medium');
  assert.ok(buildCharacterProse(loaded.compiled, store, humanAdult.id).includes('Aldric is 24 years old'));

  const elfAdult = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Liriel', role: 'npc', age: 180, axisValues: { roleTemplate: 'standard', species: 'elf', susceptibility: 'standard' } },
    { rng: createRng(103), commit: true, switchTo: false }
  ).actor;
  assert.equal(elfAdult.flags.age, 180);
  assert.equal(elfAdult.flags.ageCurve, 'adult');
  assert.equal(elfAdult.flags.ageCurveLabel, 'Prime Adult');
  assert.equal(elfAdult.flags.size, 'medium');
  const elfProse = buildCharacterProse(loaded.compiled, store, elfAdult.id);
  assert.ok(elfProse.includes('Liriel is a 180-year-old graceful elf with pointed ears'), elfProse);

  const faeAdult = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Tamsin', role: 'npc', age: 80, axisValues: { roleTemplate: 'standard', species: 'fae_touched', susceptibility: 'standard' } },
    { rng: createRng(104), commit: true, switchTo: false }
  ).actor;
  assert.equal(faeAdult.flags.ageCurve, 'adult');
  assert.equal(faeAdult.flags.size, 'small');

  const faeChild = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Nori', role: 'npc', age: 9, axisValues: { roleTemplate: 'civilian', species: 'fae_touched', susceptibility: 'standard' } },
    { rng: createRng(105), commit: true, switchTo: false }
  ).actor;
  assert.equal(faeChild.flags.ageCurve, 'child');
  assert.equal(faeChild.flags.size, 'tiny');
  assert.equal(faeChild.flags.allowIntimate, 0);

  // 3. AI parser strips adult-only anatomy slots for exact juvenile age and derives size
  const aiParsed = parseAiActorJson(
    JSON.stringify({
      name: 'Wisp',
      role: 'npc',
      age: 10,
      axisValues: { species: 'fae_touched', size: 'large' },
      appearance: [
        { slot: 'eye_color', prose: 'silver eyes', imageTags: 'silver eyes' },
        { slot: 'anatomy_chest', prose: 'adult chest', imageTags: 'nsfw', imageRating: 'explicit' },
      ],
    }),
    loaded.compiled,
    { role: 'npc' }
  );
  assert.equal(aiParsed.ok, true);
  assert.equal(aiParsed.spec.age, 10);
  assert.equal(aiParsed.spec.axisValues.ageCurve, 'child');
  assert.equal(aiParsed.spec.axisValues.size, 'tiny');
  assert.ok(aiParsed.spec.extraAppearance.every((e) => e.slot === 'eye_color'));

  // 4. Slash command /npc gen supports numeric exact age
  const cmdRes = await runSlashCommand(loaded.compiled, store, '/npc gen npc age=10 name=TinyPip');
  assert.equal(cmdRes.ok, true, cmdRes.message);
  const cmdActor = store.actors[store.activeActorId];
  assert.equal(cmdActor.flags.age, 10);
  assert.equal(cmdActor.flags.ageCurve, 'child');
  assert.equal(cmdActor.flags.size, 'small');

  // 5. Actor Studio age stepper updates live readout through host handler
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Sheet').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === '+ Actor Studio').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Build Character').callback();
  const agePlus = getLastPanel().filter((n) => n.type === 'button' && n.text === '+5');
  assert.ok(agePlus.length >= 2, 'Expected +5 buttons for level and age');
  await agePlus[1].callback();
  assert.ok(host.getState().store.ui.pendingDecision.draft.age === '29');
});

test('Actor Studio Appearance tab pins exact traits, defaults to Random, respects juvenile gate, and stays <= 120 nodes', async () => {
  const { core, fantasy, loaded } = await loadFantasyWithCore();
  const { createActorGenDraft, generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });

  // 1. Creature role has no appearancePools -> Appearance tab hidden
  store.ui.activeTab = 'sheet';
  store.ui.pendingDecision = {
    kind: 'actor_gen',
    prompt: 'Actor Studio',
    draft: createActorGenDraft(loaded.compiled, { mode: 'npc_builder', role: 'creature' }),
  };
  const creatureNodes = collectUiNodes(renderSidebarPanel(loaded.compiled, store, {}));
  assert.ok(!creatureNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Appearance')));

  // 2. Host flow: open Actor Studio -> Build Character -> Appearance tab (defaults to Random)
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);

  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Sheet').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === '+ Actor Studio').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Build Character').callback();

  let nodes = getLastPanel();
  assert.ok(nodes.some((n) => n.type === 'button' && n.text === 'Core'));
  assert.ok(nodes.some((n) => n.type === 'button' && n.text === 'Appearance'));
  await nodes.find((n) => n.type === 'button' && n.text === 'Appearance').callback();

  nodes = getLastPanel();
  assert.ok(nodes.length <= 120, `Appearance tab exceeded 120 nodes: ${nodes.length}`);
  assert.ok(nodes.some((n) => n.type === 'button' && String(n.text).includes('Hair Color: Random')));
  assert.ok(nodes.some((n) => n.type === 'button' && String(n.text).includes('Eye Color: Random')));
  assert.ok(nodes.some((n) => n.type === 'text' && String(n.text).includes('Base Anatomy (Adult')));

  // Cycle Hair Color once -> pinned to first concrete entry ('raven'), tab shows badge (1)
  await nodes.find((n) => n.type === 'button' && String(n.text).startsWith('Hair Color:')).callback();
  nodes = getLastPanel();
  assert.equal(host.getState().store.ui.pendingDecision.draft.appearanceSelections.hair_color, 'raven');
  assert.ok(nodes.some((n) => n.type === 'button' && n.text === 'Appearance (1)'));

  // Roll Looks fills all applicable slots; All Random clears them back to empty
  await nodes.find((n) => n.type === 'button' && n.text === 'Roll Looks').callback();
  const rolledSel = host.getState().store.ui.pendingDecision.draft.appearanceSelections;
  assert.ok(Object.keys(rolledSel).length >= 8, `Expected >= 8 rolled appearance slots, got ${Object.keys(rolledSel).length}`);
  nodes = getLastPanel();
  await nodes.find((n) => n.type === 'button' && n.text === 'All Random').callback();
  assert.equal(Object.keys(host.getState().store.ui.pendingDecision.draft.appearanceSelections).length, 0);

  // Pin hair_color, eye_color, build + customAppearance -> Preview -> Create & Switch keeps exact traits
  await getLastPanel().find((n) => n.type === 'button' && String(n.text).startsWith('Hair Color:')).callback();
  await getLastPanel().find((n) => n.type === 'button' && String(n.text).startsWith('Eye Color:')).callback();
  await getLastPanel().find((n) => n.type === 'button' && String(n.text).startsWith('Build:')).callback();
  const lookInput = getLastPanel().find((n) => n.type === 'textInput' && String(n.placeholder).includes('Extra look detail'));
  assert.ok(lookInput, 'Expected custom appearance input');
  lookInput.onChange('faint scar across left brow');
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Preview').callback();
  nodes = getLastPanel();
  const previewText = JSON.stringify(nodes);
  assert.ok(previewText.includes('raven-black hair'), 'Preview should include pinned hair color');
  assert.ok(previewText.includes('amber eyes'), 'Preview should include pinned eye color');
  assert.ok(previewText.includes('slender'), 'Preview should include pinned build');
  assert.ok(previewText.includes('faint scar across left brow'), 'Preview should include custom appearance detail');

  await nodes.find((n) => n.type === 'button' && n.text === 'Create & Switch').callback();
  const created = host.getState().store.actors[host.getState().store.activeActorId];
  const entries = created.profileMods?.appearanceEntries || [];
  assert.ok(entries.some((e) => e.slot === 'hair_color' && String(e.prose).includes('raven-black')));
  assert.ok(entries.some((e) => e.slot === 'eye_color' && String(e.prose).includes('amber')));
  assert.ok(entries.some((e) => e.slot === 'build' && String(e.prose).includes('slender')));
  assert.ok(entries.some((e) => e.slot === 'other' && String(e.prose).includes('faint scar across left brow')));

  // 3. Juvenile safety gate: lowering age to 10 hides adult-only anatomy pools, prunes selections, and blocks spec override
  await getLastPanel().find((n) => n.type === 'button' && n.text === '+ Actor Studio').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Build Character').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Appearance').callback();
  await getLastPanel().find((n) => n.type === 'button' && String(n.text).startsWith('Chest:')).callback();
  assert.ok(host.getState().store.ui.pendingDecision.draft.appearanceSelections.anatomy_chest, 'Adult should allow selecting chest');

  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Core').callback();
  // Drop age from 24 -> 9 (3 clicks of -5)
  for (let i = 0; i < 3; i++) {
    await getLastPanel().filter((n) => n.type === 'button' && n.text === '-5')[1].callback();
  }
  assert.equal(host.getState().store.ui.pendingDecision.draft.age, '9');
  assert.equal(host.getState().store.ui.pendingDecision.draft.appearanceSelections.anatomy_chest, undefined, 'Juvenile age must prune adult anatomy selection');
  await getLastPanel().find((n) => n.type === 'button' && String(n.text).startsWith('Appearance')).callback();
  nodes = getLastPanel();
  assert.ok(!nodes.some((n) => n.type === 'text' && String(n.text).includes('Base Anatomy (Adult')), 'Juvenile Appearance tab must hide adult anatomy pools');

  const blocked = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'BlockedCheck',
      role: 'npc',
      age: 10,
      axisValues: { roleTemplate: 'civilian', species: 'human', susceptibility: 'standard' },
      appearanceSelections: { hair_color: 'copper', anatomy_chest: 'full' },
    },
    { rng: createRng(55), commit: false }
  ).actor;
  assert.ok((blocked.profileMods?.appearanceEntries || []).some((e) => e.slot === 'hair_color' && String(e.prose).includes('copper')));
  assert.ok(!(blocked.profileMods?.appearanceEntries || []).some((e) => e.slot === 'anatomy_chest'), 'Engine must block adult anatomy selection for juveniles');

  // 4. Prune adult anatomy when susceptibility becomes immune (via pruneDraftAppearance)
  const { pruneDraftAppearance } = await loadSrc('engine/actorGenerator.ts');
  const immuneDraft = createActorGenDraft(loaded.compiled, {
    mode: 'npc_builder',
    role: 'npc',
    age: 24,
    axisValues: { roleTemplate: 'standard', species: 'human', susceptibility: 'immune' },
    appearanceSelections: { hair_color: 'raven', anatomy_chest: 'full' },
  });
  pruneDraftAppearance(loaded.compiled, immuneDraft);
  assert.equal(immuneDraft.appearanceSelections.hair_color, 'raven');
  assert.equal(immuneDraft.appearanceSelections.anatomy_chest, undefined, 'Immune susceptibility must prune adult anatomy selection');
});

test('Gear menu Costumes button is hidden unless equipment.costumeConfig.showCostumeButton is true (Maid RPG only)', async () => {
  const { loaded: triFantasy } = await loadFantasyWithCore();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { getCatalogCostumes } = await loadSrc('engine/itemsFacilities.ts');

  // Tri-State Fantasy has costume items, but showCostumeButton is not enabled
  assert.ok(getCatalogCostumes(triFantasy.compiled).length > 0, 'Tri-State Fantasy should still have costume items');
  const fStore = createInitialStore(triFantasy.compiled, { actorName: 'Hero' });
  fStore.ui.activeTab = 'body';
  const fNodes = collectUiNodes(renderSidebarPanel(triFantasy.compiled, fStore, {}));
  assert.ok(!fNodes.some((n) => n.type === 'button' && n.text === 'Costumes'), 'Tri-State Fantasy Gear tab must hide Costumes button');

  // Maid RPG enables showCostumeButton: true
  const maidLb = JSON.parse(fs.readFileSync(path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook'), 'utf8'));
  const maidMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const maidLoaded = await loadManifestFromLorebook(maidMock.api, {});
  assert.equal(maidLoaded.ok, true);
  assert.equal(maidLoaded.compiled.manifest.equipment?.costumeConfig?.showCostumeButton, true);
  const mStore = createInitialStore(maidLoaded.compiled, { actorName: 'Maid' });
  mStore.ui.activeTab = 'body';
  const mNodes = collectUiNodes(renderSidebarPanel(maidLoaded.compiled, mStore, {}));
  assert.ok(mNodes.some((n) => n.type === 'button' && n.text === 'Costumes'), 'Maid RPG Gear tab must show Costumes button');
});

test('Gender axis drives subject tags, gendered hair/anatomy pools, pruning, and species×gender name tables without AI clichés', async () => {
  const { core, fantasy, loaded } = await loadFantasyWithCore();
  const {
    createActorGenDraft,
    generateActorFromSpec,
    pruneDraftAppearance,
    resolveNameTableId,
    resolveAppearancePoolTableId,
  } = await loadSrc('engine/actorGenerator.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // 1. No banned AI cliché names in any tri_state_core or tri_state_fantasy name table
  const banned = new Set([
    'elara', 'lyra', 'kael', 'kaelen', 'caelen', 'seraphina', 'aurelia', 'cassian',
    'lucian', 'corvus', 'vesper', 'nyx', 'nyxia', 'veyra', 'aldric', 'theron',
  ]);
  const coreLoaded = await (async () => {
    const mock = createMockApi({ categories: core.categories, entries: core.entries });
    const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
    return loadManifestFromLorebook(mock.api, {});
  })();
  for (const [label, comp] of [['tri_state_core', coreLoaded.compiled], ['tri_state_fantasy', loaded.compiled]]) {
    for (const [tId, tDef] of Object.entries(comp.manifest.tables || {})) {
      if (!tId.includes('names') || tId.includes('creature')) continue;
      for (const e of tDef.entries || []) {
        const low = String(e.label || '').trim().toLowerCase();
        assert.ok(!banned.has(low), `Banned AI cliché name '${e.label}' found in ${label}.${tId}`);
      }
    }
  }

  // 2. resolveNameTableId picks species:gender in fantasy, gender fallback in core, and creature table for creatures
  assert.equal(resolveNameTableId(loaded.compiled, 'pc', { species: 'elf', gender: 'female' }), 'fantasy_names_elf_female');
  assert.equal(resolveNameTableId(loaded.compiled, 'npc', { species: 'dwarf', gender: 'male' }), 'fantasy_names_dwarf_male');
  assert.equal(resolveNameTableId(loaded.compiled, 'companion', { species: 'fae_touched', gender: 'androgynous' }), 'fantasy_names_fae_touched_androgynous');
  assert.equal(resolveNameTableId(loaded.compiled, 'creature', {}), 'fantasy_creature_names');
  assert.equal(resolveNameTableId(coreLoaded.compiled, 'pc', { gender: 'male' }), 'tri_state_names_male');
  assert.equal(resolveNameTableId(coreLoaded.compiled, 'pc', { gender: 'female' }), 'tri_state_names_female');

  // 3. Default name rolls from the matching species×gender table, and gender drives subject tags + gendered hair/anatomy
  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const elfFemale = generateActorFromSpec(
    loaded.compiled,
    store,
    { role: 'npc', age: 120, axisValues: { roleTemplate: 'standard', gender: 'female', species: 'elf', susceptibility: 'standard' } },
    { rng: createRng(11), commit: true, switchTo: false }
  ).actor;
  const elfFemaleNames = new Set(loaded.compiled.manifest.tables.fantasy_names_elf_female.entries.map((e) => e.label));
  assert.ok(elfFemaleNames.has(elfFemale.name), `Expected elf:female name, got '${elfFemale.name}'`);
  assert.ok(buildCharacterAppearance(loaded.compiled, store, { actorId: elfFemale.id }).imageTags.includes('1girl'));

  const dwarfMale = generateActorFromSpec(
    loaded.compiled,
    store,
    { role: 'npc', age: 80, axisValues: { roleTemplate: 'standard', gender: 'male', species: 'dwarf', susceptibility: 'standard' } },
    { rng: createRng(12), commit: true, switchTo: false }
  ).actor;
  const dwarfMaleNames = new Set(loaded.compiled.manifest.tables.fantasy_names_dwarf_male.entries.map((e) => e.label));
  assert.ok(dwarfMaleNames.has(dwarfMale.name), `Expected dwarf:male name, got '${dwarfMale.name}'`);
  assert.ok(buildCharacterAppearance(loaded.compiled, store, { actorId: dwarfMale.id }).imageTags.includes('1boy'));

  const hairPool = loaded.compiled.manifest.actorGenerator.appearancePools.find((p) => p.slot === 'hair_style');
  const chestPool = loaded.compiled.manifest.actorGenerator.appearancePools.find((p) => p.slot === 'anatomy_chest');
  assert.equal(resolveAppearancePoolTableId(hairPool, { gender: 'female' }), 'appearance_hair_style_female');
  assert.equal(resolveAppearancePoolTableId(hairPool, { gender: 'male' }), 'appearance_hair_style_male');
  assert.equal(resolveAppearancePoolTableId(hairPool, { gender: 'androgynous' }), 'appearance_hair_style');
  assert.equal(resolveAppearancePoolTableId(chestPool, { gender: 'male' }), 'appearance_anatomy_chest_male');

  // Juvenile male still strips adult anatomy
  const youngMale = generateActorFromSpec(
    loaded.compiled,
    store,
    { role: 'npc', age: 10, axisValues: { roleTemplate: 'civilian', gender: 'male', species: 'human', susceptibility: 'standard' } },
    { rng: createRng(14), commit: false }
  ).actor;
  assert.ok(!(youngMale.profileMods?.appearanceEntries || []).some((e) => e.slot === 'anatomy_chest'));

  // 4. Switching gender prunes incompatible pinned gendered hair style / anatomy
  const draft = createActorGenDraft(loaded.compiled, {
    mode: 'npc_builder',
    role: 'npc',
    age: 24,
    axisValues: { roleTemplate: 'standard', gender: 'female', species: 'human', susceptibility: 'standard' },
    appearanceSelections: { hair_style: 'twin_braids', anatomy_chest: 'full', eye_color: 'amber' },
  });
  draft.axisValues.gender = 'male';
  pruneDraftAppearance(loaded.compiled, draft);
  assert.equal(draft.appearanceSelections.hair_style, undefined, 'Female-only hair_style must prune when switching to male');
  assert.equal(draft.appearanceSelections.anatomy_chest, undefined, 'Female-only anatomy_chest must prune when switching to male');
  assert.equal(draft.appearanceSelections.eye_color, 'amber', 'Shared eye_color must remain pinned');

  // 5. Actor Studio Core tab shows Gender button and stays <= 120 nodes
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Sheet').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === '+ Actor Studio').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Build Character').callback();
  const coreNodes = getLastPanel();
  assert.ok(coreNodes.length <= 120, `Core builder with Gender exceeded 120 nodes: ${coreNodes.length}`);
  assert.ok(coreNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Gender:')));
});

test('Dependent subspecies axis, racial traits/powers, keyed-object capability bypass, and AI parsing', async () => {
  const { core, fantasy, loaded } = await loadFantasyWithCore();
  const {
    generateActorFromSpec,
    getAxisOptions,
    getEditableAxes,
    parseAiActorJson,
  } = await loadSrc('engine/actorGenerator.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // 1. Host UI flow: Human hides Subspecies; Beastkin reveals Cat-kin (6 options); Elf swaps to 3; Human clears it
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);

  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Sheet').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === '+ Actor Studio').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Build Character').callback();

  let nodes = getLastPanel();
  assert.ok(nodes.length <= 120, `Core builder (Human) exceeded 120 nodes: ${nodes.length}`);
  assert.ok(!nodes.some((n) => n.type === 'button' && String(n.text).startsWith('Subspecies:')), 'Human must hide Subspecies button');

  const subAxis = loaded.compiled.manifest.actorGenerator.axes.find((a) => a.key === 'subspecies');
  assert.ok(subAxis, 'Expected subspecies axis in tri_state_fantasy');
  assert.equal(getAxisOptions(loaded.compiled, subAxis, { species: 'beastkin' }).length, 6);
  assert.equal(getAxisOptions(loaded.compiled, subAxis, { species: 'elf' }).length, 3);
  assert.equal(getEditableAxes(loaded.compiled, 'npc', { species: 'human' }).some((a) => a.key === 'subspecies'), false);

  // Cycle Species: human -> elf -> half_elf -> dwarf -> tiefling -> beastkin
  for (let i = 0; i < 5; i++) {
    await getLastPanel().find((n) => n.type === 'button' && String(n.text).startsWith('Species:')).callback();
  }
  nodes = getLastPanel();
  assert.ok(nodes.length <= 120, `Core builder (Beastkin) exceeded 120 nodes: ${nodes.length}`);
  assert.equal(host.getState().store.ui.pendingDecision.draft.axisValues.species, 'beastkin');
  assert.equal(host.getState().store.ui.pendingDecision.draft.axisValues.subspecies, 'cat_kin');
  assert.ok(nodes.some((n) => n.type === 'button' && String(n.text).includes('Subspecies: Cat-kin')));

  // Switch Beastkin -> fae_touched -> dragonkin -> human
  for (let i = 0; i < 3; i++) {
    await getLastPanel().find((n) => n.type === 'button' && String(n.text).startsWith('Species:')).callback();
  }
  nodes = getLastPanel();
  assert.equal(host.getState().store.ui.pendingDecision.draft.axisValues.species, 'human');
  assert.equal(host.getState().store.ui.pendingDecision.draft.axisValues.subspecies, undefined, 'Switching back to Human must clear subspecies');
  assert.ok(!nodes.some((n) => n.type === 'button' && String(n.text).startsWith('Subspecies:')));

  // 2. Beastkin + Cat-kin grants base + subspecies traits, applies statMods, and overrides species appearance
  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const baseBeastkin = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'BaseBeast', role: 'npc', age: 24, axisValues: { roleTemplate: 'standard', species: 'beastkin', susceptibility: 'standard' } },
    { rng: createRng(77), commit: true, switchTo: false }
  ).actor;
  const catKin = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Mina', role: 'npc', age: 24, axisValues: { roleTemplate: 'standard', species: 'beastkin', subspecies: 'cat_kin', susceptibility: 'standard' } },
    { rng: createRng(77), commit: true, switchTo: false }
  ).actor;
  assert.ok(catKin.traits.includes('Keen Senses'), 'Expected base beastkin trait Keen Senses');
  assert.ok(catKin.traits.includes('Feline Poise'), 'Expected subspecies trait Feline Poise');
  assert.equal(catKin.flags.subspeciesLabel, 'Cat-kin');
  const app = buildCharacterAppearance(loaded.compiled, store, { actorId: catKin.id });
  assert.ok(app.prose.includes('cat-kin'), `Expected cat-kin prose override, got '${app.prose}'`);
  assert.ok(app.imageTags.includes('cat ears'), `Expected cat ears imageTag, got '${app.imageTags}'`);
  const catComp = getActorComputed(loaded.compiled, store, catKin.id);
  const expectedBaseTempo = catComp.mod.grace + catComp.mod.wits;
  const expectedBasePoise = 10 + catComp.mod.resolve + Math.floor(catComp.mod.allure / 2);
  assert.equal(catComp.derived.tempo, expectedBaseTempo + 2, 'Keen Senses (+1) + Feline Poise (+1) must boost tempo by +2');
  assert.equal(catComp.derived.poise, expectedBasePoise + 1, 'Feline Poise (+1) must boost poise by +1');
  assert.ok(baseBeastkin.traits.includes('Keen Senses'), 'Base beastkin must include Keen Senses');

  // 3. Keyed-object manifest.traits bypassCapabilities (Fleet Bound / Fey Step bypass 'flee' even when snared/webbed)
  const bunnyKin = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Pip', role: 'npc', age: 22, axisValues: { roleTemplate: 'standard', species: 'beastkin', subspecies: 'bunny_kin', susceptibility: 'standard' } },
    { rng: createRng(78), commit: true, switchTo: false }
  ).actor;
  assert.ok(bunnyKin.traits.includes('Fleet Bound'), 'Expected bunny_kin trait Fleet Bound');
  bunnyKin.conditions.push({ key: 'webbed', stacks: 1, durationTurns: 2 });
  store.stateRev++;
  assert.equal(getActorComputed(loaded.compiled, store, bunnyKin.id).capabilities.has('flee'), true, 'Fleet Bound must bypass flee block');

  const fae = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Thistle', role: 'npc', age: 85, axisValues: { roleTemplate: 'standard', species: 'fae_touched', subspecies: 'seelie_bloom', susceptibility: 'standard' } },
    { rng: createRng(79), commit: true, switchTo: false }
  ).actor;
  assert.ok(fae.traits.includes('Fey Step'), 'Expected fae_touched trait Fey Step');
  fae.conditions.push({ key: 'webbed', stacks: 1, durationTurns: 2 });
  store.stateRev++;
  assert.equal(getActorComputed(loaded.compiled, store, fae.id).capabilities.has('flee'), true, 'Fey Step must bypass flee block');

  // 4. parseAiActorJson parses dependent subspecies when species: 'beastkin'
  const aiParsed = parseAiActorJson(
    JSON.stringify({
      name: 'Kira',
      role: 'npc',
      age: 23,
      axisValues: { species: 'beastkin', subspecies: 'fox_kin', gender: 'female' },
    }),
    loaded.compiled,
    { role: 'npc' }
  );
  assert.equal(aiParsed.ok, true);
  assert.equal(aiParsed.spec.axisValues.species, 'beastkin');
  assert.equal(aiParsed.spec.axisValues.subspecies, 'fox_kin');
});

test('Sheet tab renders dedicated Traits and Features sections with effects, preserves core traits on merge, and stays <= 120 nodes', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });

  // 1. Beastkin Cat-kin Blade-Dancer renders expanded Traits (2) and Features (1) with effects, and Profile does not repeat Traits:
  const mina = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Mina',
      role: 'pc',
      age: 24,
      archetype: 'blade_dancer',
      axisValues: { roleTemplate: 'standard', species: 'beastkin', subspecies: 'cat_kin', susceptibility: 'standard' },
    },
    { rng: createRng(91), commit: true, switchTo: true }
  ).actor;
  store.ui.activeTab = 'sheet';
  const minaNodes = collectUiNodes(renderSidebarPanel(loaded.compiled, store, {}));
  assert.ok(minaNodes.length <= 120, `Sheet tab (Mina) exceeded 120 nodes: ${minaNodes.length}`);
  const profileSec = minaNodes.find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.sheet.profile');
  const traitsSec = minaNodes.find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.sheet.traits');
  const featuresSec = minaNodes.find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.sheet.features');
  assert.ok(profileSec, 'Expected Profile section');
  assert.ok(!JSON.stringify(profileSec).includes('Traits:'), 'Profile must not duplicate Traits: line');
  assert.ok(traitsSec && traitsSec.title === 'Traits (2)' && traitsSec.initiallyCollapsed === false, 'Expected expanded Traits (2) section');
  assert.ok(featuresSec && featuresSec.title === 'Features (1)' && featuresSec.initiallyCollapsed === false, 'Expected expanded Features (1) section');
  const traitsJson = JSON.stringify(traitsSec);
  assert.ok(traitsJson.includes('Keen Senses') && traitsJson.includes('+1 Tempo'), `Expected Keen Senses + effect in Traits, got ${traitsJson}`);
  assert.ok(traitsJson.includes('Feline Poise') && traitsJson.includes('+1 Poise'), `Expected Feline Poise + effect in Traits, got ${traitsJson}`);
  const featuresJson = JSON.stringify(featuresSec);
  assert.ok(featuresJson.includes('Velvet Flourish (Lv.1)') && featuresJson.includes('+1 magnetism'), `Expected Velvet Flourish + effect in Features, got ${featuresJson}`);

  // 2. Bunny-kin Fleet Bound renders [bypasses flee], and inherited core trait keen_touch still bypasses fine_manipulation
  const pip = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Pip',
      role: 'pc',
      age: 22,
      archetype: 'blade_dancer',
      axisValues: { roleTemplate: 'standard', species: 'beastkin', subspecies: 'bunny_kin', susceptibility: 'standard' },
    },
    { rng: createRng(92), commit: true, switchTo: true }
  ).actor;
  pip.traits.push('keen_touch');
  pip.traits.push('titan_breaker');
  pip.flags.powers = ['velvet_flourish', 'velvet_tongue'];
  store.stateRev++;
  const pipNodes = collectUiNodes(renderSidebarPanel(loaded.compiled, store, {}));
  assert.ok(pipNodes.length <= 120, `Sheet tab (Pip) exceeded 120 nodes: ${pipNodes.length}`);
  const pipTraitsSec = pipNodes.find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.sheet.traits');
  const pipFeaturesSec = pipNodes.find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.sheet.features');
  const pipTraitsJson = JSON.stringify(pipTraitsSec);
  assert.ok(pipTraitsJson.includes('Fleet Bound') && pipTraitsJson.includes('[bypasses flee]'), `Expected [bypasses flee] for Fleet Bound, got ${pipTraitsJson}`);
  assert.ok(pipTraitsJson.includes('Keen Touch') && pipTraitsJson.includes('[bypasses fine manipulation]'), `Expected inherited Keen Touch trait, got ${pipTraitsJson}`);
  assert.ok(pipTraitsJson.includes('Titan-Breaker') && pipTraitsJson.includes('+1 Force'), `Expected Titan-Breaker display name & summary, got ${pipTraitsJson}`);
  const pipFeaturesJson = JSON.stringify(pipFeaturesSec);
  assert.equal(pipFeaturesSec.title, 'Features (2)', 'Extra power velvet_tongue should be added without duplicating Velvet Flourish');
  assert.ok(pipFeaturesJson.includes('Velvet Tongue') && pipFeaturesJson.includes('+1 Magnetism'), `Expected Velvet Tongue + effect in Features, got ${pipFeaturesJson}`);
  assert.ok(getActorComputed(loaded.compiled, store, pip.id).capabilities.has('fine_manipulation'), 'Merged core trait keen_touch must still bypass fine_manipulation');
});

test('Sheet Skills section respects ui.sheet.skills config, expands all skills into one text node, and validates topCount', async () => {
  const { core, fantasy, loaded } = await loadFantasyWithCore();
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');

  // 1. Tri-State Fantasy inherits ui.sheet.skills from tri_state_core
  const skillsCfg = loaded.compiled.manifest.ui?.sheet?.skills;
  assert.deepEqual(skillsCfg, { topCount: 3, sortByMod: true, allowExpandAll: true });
  const totalSkills = Object.keys(loaded.compiled.manifest.skills?.skills || {}).length;
  assert.ok(totalSkills > 3, `Expected > 3 skills in tri_state_fantasy, got ${totalSkills}`);

  // 2. Host UI flow: compact view shows top 3 + Show All button; clicking expands to ONE text node
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);

  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Sheet').callback();
  const compactNodes = getLastPanel();
  assert.ok(compactNodes.length <= 120, `Compact Sheet exceeded 120 nodes: ${compactNodes.length}`);
  const compactSec = compactNodes.find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.sheet.skills');
  assert.ok(compactSec, 'Expected Skills collapsibleSection');
  assert.equal(compactSec.title, `Skills (Top 3/${totalSkills})`);
  const compactTextNodes = compactSec.content.filter((c) => c.type === 'text');
  assert.equal(compactTextNodes.length, 3, 'Compact Skills view must show exactly 3 skill rows');
  const expandBtn = compactNodes.find((n) => n.type === 'button' && n.text === `Show All Skills (${totalSkills})`);
  assert.ok(expandBtn, 'Expected Show All Skills button');

  await expandBtn.callback();
  assert.equal(host.getState().store.ui.sheetSkillsExpanded, true);
  const expandedNodes = getLastPanel();
  assert.ok(expandedNodes.length <= 120, `Expanded Sheet exceeded 120 nodes: ${expandedNodes.length}`);
  assert.ok(expandedNodes.length < compactNodes.length, 'Expanded single-label Skills must use fewer nodes than top-3 rows');
  const expandedSec = expandedNodes.find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.sheet.skills');
  assert.equal(expandedSec.title, `Skills (${totalSkills})`);
  const expandedTextNodes = expandedSec.content.filter((c) => c.type === 'text');
  assert.equal(expandedTextNodes.length, 1, 'Expanded Skills view must render all skills in a single text label');
  for (const s of Object.values(loaded.compiled.manifest.skills.skills)) {
    assert.ok(expandedTextNodes[0].text.includes(s.label), `Expanded text label missing skill '${s.label}'`);
  }
  const collapseBtn = expandedNodes.find((n) => n.type === 'button' && n.text === 'Top 3 Skills');
  assert.ok(collapseBtn, 'Expected Top 3 Skills collapse button');

  await collapseBtn.callback();
  assert.equal(host.getState().store.ui.sheetSkillsExpanded, false);
  const recollapsedSec = getLastPanel().find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.sheet.skills');
  assert.equal(recollapsedSec.content.filter((c) => c.type === 'text').length, 3);

  // 3. Validator rejects invalid topCount values (0, -1)
  for (const badTop of [0, -1]) {
    const badManifest = {
      ...structuredClone(loaded.compiled.manifest),
      ui: {
        ...structuredClone(loaded.compiled.manifest.ui),
        sheet: {
          ...structuredClone(loaded.compiled.manifest.ui.sheet),
          skills: { topCount: badTop, sortByMod: true, allowExpandAll: true },
        },
      },
    };
    const res = validateManifest(badManifest);
    assert.equal(res.ok, false, `Expected validator to reject topCount=${badTop}`);
    assert.ok(res.errors.some((e) => e.includes('ui.sheet.skills.topCount')), `Expected topCount error, got ${res.errors.join('; ')}`);
  }
});

test('Targeting modes: default preferred list, cross-list casting, blockedLists, onlyPreferredTargets, AI targeting, and <= 120 nodes', async () => {
  const { core, fantasy, loaded } = await loadFantasyWithCore();
  const { generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { usePowerAction } = await loadSrc('engine/itemsFacilities.ts');
  const { runAiTurnAction } = await loadSrc('engine/aiTurn.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // 1. UI flow via host: Dawn Blessing defaults to Allies, allows switching to Enemies & healing Raider
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);

  const st = host.getState().store;
  const pc = st.actors[st.activeActorId];
  pc.flags.powers = ['dawn_blessing', 'arcane_lance', 'composure_shield'];
  pc.res.stamina = 20;
  pc.res.hp = Math.max(1, pc.resMax.hp - 5);

  const comp = generateActorFromSpec(
    loaded.compiled,
    st,
    { name: 'Alden', role: 'companion', faction: 'party', age: 26, playerControlled: false, archetype: 'dawn_cleric' },
    { rng: createRng(101), commit: true, switchTo: false }
  ).actor;
  const raider = generateActorFromSpec(
    loaded.compiled,
    st,
    { name: 'Raider', role: 'creature', faction: 'hostile', level: 1, playerControlled: false },
    { rng: createRng(102), commit: true, switchTo: false }
  ).actor;
  raider.res.hp = Math.max(1, raider.resMax.hp - 8);
  const raiderHpBefore = raider.res.hp;
  st.stateRev++;

  // Re-render Play tab via tab switch so the updated PC powers appear
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Sheet').callback();
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Play').callback();
  const playNodes = getLastPanel();
  const powersSec = playNodes.find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.play.powers');
  assert.ok(powersSec, 'Expected Powers section on Play tab');
  const dawnRow = powersSec.content.find((r) => JSON.stringify(r).includes('Dawn Blessing'));
  assert.ok(dawnRow, 'Expected Dawn Blessing row');
  await dawnRow.content.find((c) => c.type === 'button' && c.text === 'Use').callback();

  let nodes = getLastPanel();
  assert.ok(nodes.length <= 120, `Target picker exceeded 120 nodes: ${nodes.length}`);
  const getPickerNodes = (all) => {
    const box = all.find((n) => n.type === 'container' && Array.isArray(n.content) && n.content.some((c) => c.type === 'text' && String(c.text).startsWith('Target · ')));
    return box ? collectUiNodes(box) : [];
  };
  let pickerNodes = getPickerNodes(nodes);
  assert.ok(pickerNodes.some((n) => n.type === 'text' && String(n.text).includes('Target · Dawn Blessing')));
  assert.ok(pickerNodes.some((n) => n.type === 'button' && String(n.text).startsWith(pc.name.slice(0, 12))), 'Allies list should show PC');
  assert.ok(pickerNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Alden')), 'Allies list should show Companion');
  assert.ok(!pickerNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Raider')), 'Allies list must NOT show Raider');

  // Switch target list to Enemies -> Raider appears -> click Raider -> heals Raider!
  await pickerNodes.find((n) => n.type === 'button' && String(n.text).startsWith('Enemies')).callback();
  pickerNodes = getPickerNodes(getLastPanel());
  const raiderBtn = pickerNodes.find((n) => n.type === 'button' && String(n.text).startsWith('Raider'));
  assert.ok(raiderBtn, 'Enemies list should reveal Raider for Dawn Blessing');
  await raiderBtn.callback();
  assert.ok(raider.res.hp > raiderHpBefore, `Dawn Blessing should heal Raider across lists (${raiderHpBefore} -> ${raider.res.hp})`);

  // 2. Arcane Lance defaults to Enemies, hides Self (blockedLists: ['self']), rejects self-cast
  const arcaneRow = getLastPanel().find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.play.powers')
    .content.find((r) => JSON.stringify(r).includes('Arcane Lance'));
  await arcaneRow.content.find((c) => c.type === 'button' && c.text === 'Use').callback();
  nodes = getLastPanel();
  pickerNodes = getPickerNodes(nodes);
  assert.ok(nodes.length <= 120, `Target picker (Arcane Lance) exceeded 120 nodes: ${nodes.length}`);
  assert.ok(pickerNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Raider')), 'Arcane Lance must default to Enemies');
  assert.ok(!pickerNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Self (')), 'Arcane Lance must hide Self list');
  await pickerNodes.find((n) => n.type === 'button' && n.text === 'Cancel').callback();
  const selfLance = usePowerAction(loaded.compiled, st, pc.id, 'arcane_lance', 'cast', { targetId: pc.id, rng: createRng(1) });
  assert.equal(selfLance.ok, false, 'Engine must reject Arcane Lance targeting self');

  // 3. Composure Shield (onlyPreferredTargets: true) shows ONLY Allies list and rejects targeting Raider
  const shieldRow = getLastPanel().find((n) => n.type === 'collapsibleSection' && n.storageKey === 'ui.play.powers')
    .content.find((r) => JSON.stringify(r).includes('Composure Shield'));
  await shieldRow.content.find((c) => c.type === 'button' && c.text === 'Use').callback();
  pickerNodes = getPickerNodes(getLastPanel());
  assert.ok(pickerNodes.some((n) => n.type === 'text' && String(n.text).includes('Target list: Allies only')));
  assert.ok(!pickerNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Enemies')), 'onlyPreferredTargets must hide Enemies list button');
  assert.ok(!pickerNodes.some((n) => n.type === 'button' && String(n.text).startsWith('Neutrals')), 'onlyPreferredTargets must hide Neutrals list button');
  await pickerNodes.find((n) => n.type === 'button' && n.text === 'Cancel').callback();
  const enemyShield = usePowerAction(loaded.compiled, st, pc.id, 'composure_shield', 'cast', { targetId: raider.id, rng: createRng(2) });
  assert.equal(enemyShield.ok, false, 'Engine must reject Composure Shield on hostile Raider');

  // 4. AI targeting: AI Dawn Cleric heals wounded ally (never enemy), hostile healer heals hostile ally, AI Arcanist hits enemy
  const aiStore = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const hero = aiStore.actors[aiStore.activeActorId];
  hero.res.hp = Math.max(1, hero.resMax.hp - 10);
  const heroBefore = hero.res.hp;

  const cleric = generateActorFromSpec(
    loaded.compiled,
    aiStore,
    { name: 'Sera', role: 'companion', faction: 'party', age: 25, playerControlled: false, archetype: 'dawn_cleric' },
    { rng: createRng(103), commit: true, switchTo: false }
  ).actor;
  cleric.flags.powers = ['dawn_blessing'];
  cleric.res.stamina = 10;

  const foe1 = generateActorFromSpec(
    loaded.compiled,
    aiStore,
    { name: 'Cultist', role: 'creature', faction: 'hostile', level: 1, playerControlled: false },
    { rng: createRng(104), commit: true, switchTo: false }
  ).actor;
  foe1.flags.powers = ['dawn_blessing'];
  foe1.res.stamina = 10;

  const foe2 = generateActorFromSpec(
    loaded.compiled,
    aiStore,
    { name: 'Guard', role: 'creature', faction: 'hostile', level: 1, playerControlled: false },
    { rng: createRng(105), commit: true, switchTo: false }
  ).actor;
  foe2.res.hp = Math.max(1, foe2.resMax.hp - 10);
  const foe2Before = foe2.res.hp;

  const aiHeal = await runAiTurnAction(loaded.compiled, aiStore, { actorId: cleric.id, actionId: 'ai_dawn_blessing', rng: createRng(5) });
  assert.equal(aiHeal.ok, true, aiHeal.message);
  assert.ok(hero.res.hp > heroBefore, `AI cleric must heal wounded ally hero (${heroBefore} -> ${hero.res.hp})`);
  assert.equal(foe2.res.hp, foe2Before, 'AI cleric must NOT heal hostile foe2');

  const foeHeal = await runAiTurnAction(loaded.compiled, aiStore, { actorId: foe1.id, actionId: 'ai_dawn_blessing', rng: createRng(6) });
  assert.equal(foeHeal.ok, true, foeHeal.message);
  assert.ok(foe2.res.hp > foe2Before, `Hostile healer must heal wounded hostile ally (${foe2Before} -> ${foe2.res.hp})`);

  const mage = generateActorFromSpec(
    loaded.compiled,
    aiStore,
    { name: 'Lyss', role: 'companion', faction: 'party', age: 27, playerControlled: false, archetype: 'arcanist' },
    { rng: createRng(106), commit: true, switchTo: false }
  ).actor;
  mage.flags.powers = ['arcane_lance'];
  mage.res.stamina = 10;
  const foe1Before = foe1.res.hp;
  const aiLance = await runAiTurnAction(loaded.compiled, aiStore, { actorId: mage.id, actionId: 'ai_arcane_lance', targetId: foe1.id, rng: createRng(7) });
  assert.equal(aiLance.ok, true, aiLance.message);
  assert.ok(foe1.res.hp < foe1Before, `AI Arcanist must damage hostile target with Arcane Lance (${foe1Before} -> ${foe1.res.hp})`);
});

test('Testing starting scenarios equip full pony gear and simple bondage restraints cleanly', async () => {
  const { loaded } = await loadFantasyWithCore();
  const { prepareStoryWorldAndCast, createStoryStartDraft } = await loadSrc('engine/storyStart.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // 1. Full pony gear scenario
  const ponyStore = createInitialStore(loaded.compiled, { actorName: 'Rider' });
  await prepareStoryWorldAndCast(loaded.compiled, ponyStore, { scenarioId: 'pony_paddock_showcase', spawnCast: false }, { rng: createRng(201) });
  const ponyPc = ponyStore.actors[ponyStore.activeActorId];
  const expectedPonyKeys = [
    'velvet_ponysuit',
    'gilded_pony_bridle',
    'runed_pony_bit_gag',
    'velvet_pony_harness',
    'equine_hoof_mittens',
    'dressage_pony_boots',
    'braided_mane_tail_plug',
    'gilded_pony_chastity',
  ];
  for (const k of expectedPonyKeys) {
    assert.ok(ponyPc.inventory.some((i) => i.key === k && i.equipped), `Expected pony gear '${k}' to be equipped`);
  }
  const ponyCaps = getActorComputed(loaded.compiled, ponyStore, ponyPc.id).capabilities;
  for (const cap of ['clear_speech', 'weapon_use', 'fine_manipulation', 'sprint']) {
    assert.equal(ponyCaps.has(cap), false, `Pony gear should block '${cap}'`);
  }
  const ponyApp = buildCharacterAppearance(loaded.compiled, ponyStore, { actorId: ponyPc.id });
  assert.ok(ponyApp.prose.toLowerCase().includes('pony'), `Expected pony prose, got '${ponyApp.prose}'`);
  assert.ok(ponyApp.imageTags.toLowerCase().includes('pony'), `Expected pony imageTags, got '${ponyApp.imageTags}'`);
  // Even when holding charm_fan (held_off), full pony gear shows all pieces and hoof mittens occlude folding fan
  ponyPc.inventory.push({ key: 'charm_fan', name: 'Silk Charm Fan', slot: 'held_off', equipped: true });
  ponyStore.stateRev++;
  const ponyTags = buildCharacterAppearance(loaded.compiled, ponyStore, { actorId: ponyPc.id }).imageTags.toLowerCase();
  for (const tag of ['bridle', 'bit gag', 'hoof mittens', 'pony boots', 'horse tail', 'leather harness']) {
    assert.ok(ponyTags.includes(tag), `Expected pony tag '${tag}' in '${ponyTags}'`);
  }
  assert.ok(!ponyTags.includes('folding fan'), `Hoof mittens must occlude folding fan, got '${ponyTags}'`);

  // 2. Simple bondage scenario
  const bondStore = createInitialStore(loaded.compiled, { actorName: 'Captive' });
  await prepareStoryWorldAndCast(loaded.compiled, bondStore, { scenarioId: 'simple_bondage_trial', spawnCast: false }, { rng: createRng(202) });
  const bondPc = bondStore.actors[bondStore.activeActorId];
  for (const rk of ['iron_watch_cuffs', 'ball_gag', 'blindfold']) {
    assert.ok(bondPc.activeRestraints.some((r) => r.key === rk), `Expected active restraint '${rk}'`);
  }
  for (const ik of ['silver_bell_pet_collar', 'silk_pet_leash']) {
    assert.ok(bondPc.inventory.some((i) => i.key === ik && i.equipped), `Expected item '${ik}' to be equipped`);
  }
  const bondCaps = getActorComputed(loaded.compiled, bondStore, bondPc.id).capabilities;
  for (const cap of ['sight', 'speech', 'flee']) {
    assert.equal(bondCaps.has(cap), false, `Bondage scenario should block '${cap}'`);
  }

  // 3. Story Start modal pagination stays <= 120 nodes with the new scenarios on page 2
  const uiStore = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  uiStore.ui.activeTab = 'play';
  uiStore.ui.pendingDecision = {
    kind: 'story_start',
    draft: { ...createStoryStartDraft(loaded.compiled, uiStore), scenarioPage: 1 },
  };
  let nodes = collectUiNodes(renderSidebarPanel(loaded.compiled, uiStore, {}));
  assert.ok(nodes.length <= 120, `Story Start page 1 exceeded 120 nodes: ${nodes.length}`);
  uiStore.ui.pendingDecision.draft.scenarioPage = 2;
  nodes = collectUiNodes(renderSidebarPanel(loaded.compiled, uiStore, {}));
  assert.ok(nodes.length <= 120, `Story Start page 2 exceeded 120 nodes: ${nodes.length}`);
  assert.ok(nodes.some((n) => n.type === 'button' && String(n.text).includes('Gilded Pony')));
  assert.ok(nodes.some((n) => n.type === 'button' && String(n.text).includes('Simple Bondage')));
});

test('Pony scenario starts with bit gag and belt locked (cover-locking plug) while other gear equips unlocked with two-step Lock button', async () => {
  const { core, fantasy, loaded } = await loadFantasyWithCore();
  const { prepareStoryWorldAndCast } = await loadSrc('engine/storyStart.ts');
  const { attemptEscape, getActiveRestraints, unlockItem } = await loadSrc('engine/bodyGear.ts');
  const { getSimpleInventory, grantCatalogItem, removeInventoryItem, unequipCatalogItem } = await loadSrc('engine/itemsFacilities.ts');
  const { executeHookActions } = await loadSrc('engine/hooks.ts');
  const { invokeSafetyOverride } = await loadSrc('engine/timeAndSafety.ts');
  const { evalExpr } = await loadSrc('expr/evaluator.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // 1. Host UI flow: pony scenario starts with runed_pony_bit_gag and gilded_pony_chastity locked;
  //    remaining 5 lockable pieces start unlocked with Lock button; tail plug is cover-locked by belt
  const mock = createMockApi({
    categories: [...core.categories, ...fantasy.categories],
    entries: [...core.entries, ...fantasy.entries],
  });
  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const getLastPanel = () => collectUiNodes(mock.state.uiUpdates[mock.state.uiUpdates.length - 1][0]);

  const store = host.getState().store;
  await prepareStoryWorldAndCast(loaded.compiled, store, { scenarioId: 'pony_paddock_showcase', spawnCast: false }, { rng: createRng(301) });
  const pc = store.actors[store.activeActorId];
  const initialLocked = getActiveRestraints(loaded.compiled, pc).map((r) => r.key).sort();
  assert.deepEqual(initialLocked, ['gilded_pony_chastity', 'runed_pony_bit_gag'], 'Only bit gag and chastity belt should start locked');
  assert.equal(Boolean(evalExpr('hasRestraint()', { actor: pc }).value), true);
  assert.equal(Boolean(evalExpr("hasRestraint('runed_pony_bit_gag')", { actor: pc }).value), true);
  assert.equal(Boolean(evalExpr("hasRestraint('gilded_pony_chastity')", { actor: pc }).value), true);

  const invList = getSimpleInventory(loaded.compiled, pc);
  for (const k of ['velvet_ponysuit', 'gilded_pony_bridle', 'velvet_pony_harness', 'equine_hoof_mittens', 'dressage_pony_boots']) {
    const row = invList.find((e) => e.key === k);
    assert.ok(row?.canLock, `Expected '${k}' to be lockable`);
    assert.ok(row?.canToggleEquip, `Expected '${k}' to be removable while unlocked`);
  }
  const plugRow = invList.find((e) => e.key === 'braided_mane_tail_plug');
  assert.equal(plugRow?.canLock, false, 'Tail plug must NOT have its own lock');
  assert.equal(plugRow?.lockedBy, 'Gilded Pony Chastity Belt', 'Tail plug must start cover-locked by the locked chastity belt');
  assert.equal(unequipCatalogItem(loaded.compiled, store, pc.id, 'braided_mane_tail_plug').ok, false, 'Locked belt must block removing tail plug');
  assert.equal(removeInventoryItem(loaded.compiled, store, pc.id, 'braided_mane_tail_plug').ok, false, 'Locked belt must block dropping tail plug');

  // Click Body tab -> click Lock on Equine Hoof Mittens -> two-step confirm -> Confirm Lock
  await getLastPanel().find((n) => n.type === 'button' && n.text === 'Body').callback();
  let bodyNodes = getLastPanel();
  assert.ok(bodyNodes.length <= 120, `Gear tab (pony gear) exceeded 120 nodes: ${bodyNodes.length}`);
  const mittensRow = bodyNodes.find((n) => n.type === 'row' && JSON.stringify(n).includes('Equine Hoof Mittens'));
  assert.ok(mittensRow, 'Expected Equine Hoof Mittens inventory row');
  await mittensRow.content.find((c) => c.type === 'button' && c.text === 'Lock').callback();

  bodyNodes = getLastPanel();
  assert.ok(bodyNodes.length <= 120, `Gear tab (lock confirm) exceeded 120 nodes: ${bodyNodes.length}`);
  assert.ok(!getActiveRestraints(loaded.compiled, pc).some((r) => r.key === 'equine_hoof_mittens'), 'Must not lock before confirm');
  await bodyNodes.find((n) => n.type === 'button' && n.text === 'Confirm Lock').callback();

  bodyNodes = getLastPanel();
  assert.ok(bodyNodes.length <= 120, `Gear tab (locked mittens) exceeded 120 nodes: ${bodyNodes.length}`);
  assert.ok(getActiveRestraints(loaded.compiled, pc).some((r) => r.key === 'equine_hoof_mittens'), 'Confirmed lock adds mittens to RESTRAINTS');
  assert.equal(Boolean(evalExpr("hasRestraint('equine_hoof_mittens')", { actor: pc }).value), true);
  assert.ok(bodyNodes.some((n) => n.type === 'button' && n.text === 'Struggle'));
  assert.ok(bodyNodes.some((n) => n.type === 'button' && n.text === 'Pick'));
  assert.equal(unequipCatalogItem(loaded.compiled, store, pc.id, 'equine_hoof_mittens').ok, false);
  assert.equal(removeInventoryItem(loaded.compiled, store, pc.id, 'equine_hoof_mittens').ok, false);

  // 2. Picking gilded_pony_chastity unlocks BOTH the belt and the tail plug underneath
  assert.equal(unlockItem(loaded.compiled, store, pc.id, 'gilded_pony_chastity', { method: 'pick' }).ok, true);
  assert.equal(getSimpleInventory(loaded.compiled, pc).find((e) => e.key === 'braided_mane_tail_plug')?.canToggleEquip, true);

  // 4. Escaping hoof mittens preserves them unequipped in inventory and restores weapon_use & fine_manipulation
  const esc = attemptEscape(loaded.compiled, store, pc.id, 'equine_hoof_mittens', 'struggle', { fixedRoll: 20 });
  assert.equal(esc.escaped, true);
  assert.ok(pc.inventory.some((i) => i.key === 'equine_hoof_mittens' && !i.equipped));
  const capsAfter = getActorComputed(loaded.compiled, store, pc.id).capabilities;
  assert.equal(capsAfter.has('weapon_use'), true);
  assert.equal(capsAfter.has('fine_manipulation'), true);

  // 5. Secretly cursed item still binds/locks immediately on equip
  const curseStore = createInitialStore(loaded.compiled, { actorName: 'Noble' });
  const noble = curseStore.actors[curseStore.activeActorId];
  grantCatalogItem(loaded.compiled, curseStore, noble.id, 'sovereign_bonded_collar', { autoEquip: true });
  assert.equal(unequipCatalogItem(loaded.compiled, curseStore, noble.id, 'sovereign_bonded_collar').ok, false, 'Cursed collar must stay locked');

  // 6. apply_restraint hook locks immediately (hound_leather_petsuit) and /safeword releases all
  executeHookActions(
    loaded.compiled,
    store,
    [{ op: 'apply_restraint', target: 'self', restraintKey: 'hound_leather_petsuit' }],
    { self: pc, actor: pc }
  );
  assert.ok(getActiveRestraints(loaded.compiled, pc).some((r) => r.key === 'hound_leather_petsuit'));
  invokeSafetyOverride(loaded.compiled, store, pc.id);
  assert.equal(getActiveRestraints(loaded.compiled, pc).length, 0);
});
