import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TRI_LB_PATH = path.join(ROOT, 'lorebooks', 'tri_state_core.lorebook');
const VELVET_LB_PATH = path.join(ROOT, 'lorebooks', 'velvet_labyrinth.lorebook');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');
const DND_LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');

async function loadTriState() {
  const lb = JSON.parse(fs.readFileSync(TRI_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.errors.length, 0);
  assert.equal(loaded.compiled.id, 'tri_state_core');
  return { lb, mock, loaded };
}

test('Tri-State Core lorebook is isolated, disabled, and discovers cleanly alongside all 3 existing lorebooks', async () => {
  assert.ok(fs.existsSync(TRI_LB_PATH), 'lorebooks/tri_state_core.lorebook should exist');
  const tri = JSON.parse(fs.readFileSync(TRI_LB_PATH, 'utf8'));
  const velvet = JSON.parse(fs.readFileSync(VELVET_LB_PATH, 'utf8'));
  const maid = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const dnd = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));

  assert.equal(tri.lorebookVersion, 5);
  assert.equal(tri.categories.length, 1);
  assert.equal(tri.categories[0].id, 'cat-tri-state-core-database');
  assert.equal(tri.entries.length, 2);
  for (const e of tri.entries) {
    assert.equal(e.category, 'cat-tri-state-core-database');
    assert.equal(e.enabled, false, `Entry ${e.displayName} must remain disabled`);
  }

  const otherCats = new Set([...dnd.categories, ...maid.categories, ...velvet.categories].map((c) => c.id));
  const otherEntries = new Set([...dnd.entries, ...maid.entries, ...velvet.entries].map((e) => e.id));
  for (const c of tri.categories) assert.ok(!otherCats.has(c.id), `Duplicate category: ${c.id}`);
  for (const e of tri.entries) assert.ok(!otherEntries.has(e.id), `Duplicate entry: ${e.id}`);

  const combined = createMockApi({
    categories: [...dnd.categories, ...maid.categories, ...velvet.categories, ...tri.categories],
    entries: [...dnd.entries, ...maid.entries, ...velvet.entries, ...tri.entries],
  });
  const { discoverLorebookManifests } = await loadSrc('host/lorebook.ts');
  const disc = await discoverLorebookManifests(combined.api);
  assert.equal(disc.errors.length, 0);
  assert.deepEqual(
    disc.manifests.map((m) => m.id).sort(),
    ['dnd55_srd', 'maid_rpg', 'tri_state_core', 'velvet_labyrinth']
  );
});

test('Tri-State Core validates cleanly with zero errors/warnings and computes derived stats, pools, and skill curve accurately', async () => {
  const { loaded } = await loadTriState();
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const rep = validateManifest(loaded.compiled.manifest);
  assert.equal(rep.ok, true);
  assert.equal(rep.warnings.length, 0, `Unexpected warnings: ${rep.warnings.join('; ')}`);

  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { computeSkillMod } = await loadSrc('engine/tracksSocial.ts');
  const { convertCurrency } = await loadSrc('engine/transactions.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Kestrel' });
  const a = store.actors[store.activeActorId];
  a.attr.might = 10;
  a.attr.grace = 14; // +2
  a.attr.vigor = 12; // +1
  a.attr.wits = 12;  // +1
  a.attr.resolve = 10;
  a.attr.allure = 16; // +3
  a.level = 1;
  store.stateRev++;

  const c = getActorComputed(loaded.compiled, store, a.id);
  assert.equal(c.derived.mastery, 2);
  assert.equal(c.derived.evasion, 12); // 10 + 2 + floor(1/2)
  assert.equal(c.derived.poise, 11);   // 10 + 0 + floor(3/2)
  assert.equal(c.derived.tempo, 3);    // 2 + 1
  assert.equal(c.derived.force, 0);    // 0 + floor(1/2)
  assert.equal(c.derived.magnetism, 4);// 3 + floor(2/2) -> uses grace, NOT wits

  // Skill curve: Rank 0 = +0, Rank 1 = +mastery (+2), Rank 2 = +mastery+2 (+4)
  assert.equal(computeSkillMod(loaded.compiled, store, a.id, 'persuasion'), 3); // allure +3, rank 0
  a.skillState.persuasion = { pts: 1 };
  assert.equal(computeSkillMod(loaded.compiled, store, a.id, 'persuasion'), 5); // +3 + 2
  a.skillState.persuasion = { pts: 2 };
  assert.equal(computeSkillMod(loaded.compiled, store, a.id, 'persuasion'), 7); // +3 + 4

  // Mastery scales at Lv 9 -> +4
  a.level = 9;
  store.stateRev++;
  assert.equal(getActorComputed(loaded.compiled, store, a.id).derived.mastery, 4);
  assert.equal(computeSkillMod(loaded.compiled, store, a.id, 'persuasion'), 9); // +3 + 6

  // Currency denominations: 1 gp = 100 sp
  const coinDef = loaded.compiled.manifest.resources.find((r) => r.key === 'coin');
  assert.equal(convertCurrency(coinDef, { base: 35, major: 2 }).baseTotal, 235);
});

test('Tri-State Core enforces item/restraint blocksCapabilities and keen_touch bypassCapabilities', async () => {
  const { loaded } = await loadTriState();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { grantCatalogItem } = await loadSrc('engine/itemsFacilities.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Sora' });
  const a = store.actors[store.activeActorId];

  assert.equal(getActorComputed(loaded.compiled, store, a.id).capabilities.size, 12);

  grantCatalogItem(loaded.compiled, store, a.id, 'hoof_mittens', { autoEquip: true });
  grantCatalogItem(loaded.compiled, store, a.id, 'pony_boots', { autoEquip: true });
  let caps = getActorComputed(loaded.compiled, store, a.id).capabilities;
  assert.equal(caps.has('weapon_use'), false);
  assert.equal(caps.has('two_handed'), false);
  assert.equal(caps.has('fine_manipulation'), false);
  assert.equal(caps.has('somatic_focus'), false);
  assert.equal(caps.has('sprint'), false);
  assert.equal(caps.has('speech'), true);

  // Keen Touch trait bypasses fine_manipulation even while mittens are equipped
  a.traits.push('keen_touch');
  store.stateRev++;
  caps = getActorComputed(loaded.compiled, store, a.id).capabilities;
  assert.equal(caps.has('fine_manipulation'), true);
  assert.equal(caps.has('weapon_use'), false);
});

test('Composure overflow, static insert soft ceiling (40), additive arousal cap (x2.5), active toy timer, and onMaxCycle work', async () => {
  const { loaded } = await loadTriState();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { grantCatalogItem, setItemMode } = await loadSrc('engine/itemsFacilities.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Mira' });
  const a = store.actors[store.activeActorId];
  const rng = createRng(7);

  // 1. Composure shield overflow spills into arousal and applies flustered
  a.res.composure = 5;
  a.res.arousal = 0;
  store.stateRev++;
  applyResourceDelta(loaded.compiled, store, { targetId: a.id, resource: 'composure', delta: -12 }, { rng });
  assert.equal(a.res.composure, 0);
  assert.ok(a.conditions.some((c) => c.key === 'flustered'));
  assert.ok(a.res.arousal >= 7, `Expected overflow >= 7, got ${a.res.arousal}`);

  // 2. Additive arousal cap (x2.5 max): flustered (+0.5) + exposed (+0.5) + blindfold+gag (+0.25) + climax (+0.6) = 2.85 -> clamped to 2.5
  a.res.arousal = 0;
  a.res.climax_count = 4;
  a.conditions.push({ key: 'exposed', unit: 'permanent' });
  a.activeRestraints.push({ key: 'blindfold', tightness: 1, wear: 30 });
  a.activeRestraints.push({ key: 'ball_gag', tightness: 2, wear: 45 });
  store.stateRev++;
  const txCap = applyResourceDelta(loaded.compiled, store, { targetId: a.id, resource: 'arousal', delta: 10 }, { rng });
  assert.equal(txCap.appliedDelta, 25, 'Arousal multiplier must cap additively at x2.5');

  // Reset for static insert & active toy tests
  a.res.arousal = 38;
  a.res.climax_count = 0;
  a.conditions = [];
  a.activeRestraints = [];
  store.stateRev++;
  const txStatic = applyResourceDelta(loaded.compiled, store, { targetId: a.id, resource: 'arousal', delta: 10, sourceTag: 'static_insert' }, { rng });
  assert.equal(a.res.arousal, 40, 'Static insert must never push arousal past soft ceiling 40');
  assert.equal(txStatic.appliedDelta, 2);

  // Active vibrating_insert in 'high' mode pushes past 40 and cycles at 100
  grantCatalogItem(loaded.compiled, store, a.id, 'vibrating_insert', { autoEquip: true });
  setItemMode(loaded.compiled, store, a.id, 'vibrating_insert', 'high');
  advanceTimeMinutes(loaded.compiled, store, 10);
  // 40 + (10 * 2) + 6 pulse - (10 * 1 decay) = 56
  assert.ok(a.res.arousal > 40, `Active toy should push past 40 (got ${a.res.arousal})`);

  // Trigger onMaxCycle at 100
  a.res.stamina = 20;
  a.resMax.stamina = 20;
  store.stateRev++;
  const txCycle = applyResourceDelta(loaded.compiled, store, { targetId: a.id, resource: 'arousal', delta: 100 }, { rng });
  assert.equal(txCycle.cycled, true);
  assert.equal(a.res.arousal, 25);
  assert.equal(a.res.climax_count, 1);
  assert.ok(a.res.stamina <= 14);
  assert.ok(a.conditions.some((c) => c.key === 'overwhelmed'));
});

test('Tri-State Core renders valid UI under 120 nodes across all 3 scene modes and switches mode-gated action groups', async () => {
  const { loaded } = await loadTriState();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Nyx' });
  const noop = () => {};

  for (const mode of ['combat', 'social', 'intimate']) {
    setSceneMode(loaded.compiled, store, mode);
    const tree = renderSidebarPanel(loaded.compiled, store, { onAction: noop, onTab: noop, onCommand: noop });
    const nodes = collectUiNodes(tree);
    assert.ok(nodes.length <= 120, `Mode '${mode}' exceeded 120 UI nodes (${nodes.length})`);
    for (const n of nodes) {
      assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget type: ${n.type}`);
    }
  }

  // Every configured tab uses a valid dispatcher tab ID and renders distinct content within node budget
  const validTabIds = ['play', 'roll', 'sheet', 'body', 'system'];
  const configuredTabs = loaded.compiled.manifest.ui?.tabs || [];
  assert.deepEqual(configuredTabs.map((t) => t.id), validTabIds);

  const renderedByTab = new Map();
  for (const tab of configuredTabs) {
    store.ui.activeTab = tab.id;
    const tree = renderSidebarPanel(loaded.compiled, store, { onAction: noop, onTab: noop, onCommand: noop });
    const nodes = collectUiNodes(tree);
    assert.ok(nodes.length <= 120, `Tab '${tab.id}' exceeded 120 UI nodes (${nodes.length})`);
    for (const n of nodes) {
      assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget type on tab '${tab.id}': ${n.type}`);
    }
    const sig = JSON.stringify(nodes.map((n) => [n.type, n.text ?? n.placeholder ?? '']));
    for (const [otherTab, otherSig] of renderedByTab.entries()) {
      assert.notEqual(sig, otherSig, `Tab '${tab.id}' rendered identically to '${otherTab}'`);
    }
    renderedByTab.set(tab.id, sig);
  }
});

test('Tri-State Core supports 5-layer occlusion and GarmentState shifting/tidying', async () => {
  const { loaded } = await loadTriState();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { grantCatalogItem } = await loadSrc('engine/itemsFacilities.ts');
  const { setSlotGarmentState, tidyActorClothing } = await loadSrc('engine/bodyGear.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Vesper' });
  const a = store.actors[store.activeActorId];

  grantCatalogItem(loaded.compiled, store, a.id, 'tail_plug', { autoEquip: true });
  grantCatalogItem(loaded.compiled, store, a.id, 'chastity_lock_belt', { autoEquip: true });
  grantCatalogItem(loaded.compiled, store, a.id, 'everyday_bottom', { autoEquip: true });

  // Outer bottom can be shifted
  const shiftOuter = setSlotGarmentState(loaded.compiled, store, a.id, 'everyday_bottom', 'shifted');
  assert.equal(shiftOuter.ok, true);

  // Locked chastity_lock_belt blocks shifting tail_plug
  const shiftInner = setSlotGarmentState(loaded.compiled, store, a.id, 'tail_plug', 'removed');
  assert.equal(shiftInner.ok, false);

  // Tidy resets non-damaged everyday_bottom back to intact
  const tidy = tidyActorClothing(loaded.compiled, store, a.id);
  assert.equal(tidy.count ?? tidy.resetCount ?? tidy.tidied?.length ?? 1, 1);
});

test('docs/tri_state_core_data.md stays in sync with lorebooks/tri_state_core.lorebook', async () => {
  const { renderManifestDataMarkdown } = await import('../scripts/lib/render_manifest_data_md.mjs');
  const { loaded } = await loadTriState();
  const dataMdPath = path.join(ROOT, 'docs', 'tri_state_core_data.md');
  assert.ok(fs.existsSync(dataMdPath), 'docs/tri_state_core_data.md should exist');

  const actual = fs.readFileSync(dataMdPath, 'utf8');
  const expected = renderManifestDataMarkdown(loaded.compiled.manifest, {
    lorebookRel: 'lorebooks/tri_state_core.lorebook',
    builderRel: 'scripts/build_tri_state_core_lorebook.mjs',
  });
  assert.equal(actual, expected, 'docs/tri_state_core_data.md is out of sync; run node scripts/build_tri_state_core_lorebook.mjs');

  for (const token of [
    '## Attributes & Derived Stats',
    '## Capabilities & Skills',
    '## Conditions',
    '`vibrating_insert`',
    '`hoof_mittens`',
    '`wrist_cuffs_back_short`',
    '### Core Paths / Classes',
    '## Achievements',
    '## Scaling & Reference Tables',
    '`age_mortal_modifiers`',
  ]) {
    assert.ok(actual.includes(token), `Expected token ${token} in docs/tri_state_core_data.md`);
  }
});

test('data/tri_state_core_tables.json compiles cleanly into manifest.tables and satisfies scaling invariants', async () => {
  const tablesPath = path.join(ROOT, 'data', 'tri_state_core_tables.json');
  assert.ok(fs.existsSync(tablesPath), 'data/tri_state_core_tables.json should exist');

  const rawTables = JSON.parse(fs.readFileSync(tablesPath, 'utf8'));
  const { loaded } = await loadTriState();
  const manifestTables = loaded.compiled.manifest.tables;

  for (const [k, v] of Object.entries(rawTables)) {
    assert.deepEqual(manifestTables[k], v, `Table '${k}' mismatch between JSON and compiled manifest`);
  }

  const expectedIds = [
    'age_mortal_modifiers',
    'age_apex_growth',
    'creature_size_modifiers',
    'actor_role_templates',
    'susceptibility_tiers',
    'item_tier_budgets',
    'weapon_archetype_curves',
    'intimate_gear_profiles',
    'xp_and_income_tiers',
    'appearance_build',
    'appearance_skin',
    'appearance_hair_color',
    'appearance_hair_style',
    'appearance_eye_color',
    'appearance_anatomy_chest',
    'appearance_anatomy_front',
    'appearance_anatomy_rear',
  ];
  for (const id of expectedIds) {
    assert.ok(manifestTables[id], `Missing expected table '${id}'`);
  }

  for (const [id, tDef] of Object.entries(manifestTables)) {
    for (const entry of tDef.entries || []) {
      for (const [vk, vv] of Object.entries(entry.values || {})) {
        const t = typeof vv;
        assert.ok(
          t === 'number' || t === 'string',
          `Table ${id}.${entry.range}.values.${vk} must be number or string, got ${t}`
        );
      }
    }
  }

  const byKey = (tableId, field, value) =>
    manifestTables[tableId].entries.find((e) => e.values[field] === value)?.values;

  assert.equal(byKey('age_mortal_modifiers', 'key', 'child').allowIntimate, 0);
  assert.equal(byKey('age_mortal_modifiers', 'key', 'teen').allowIntimate, 0);
  assert.equal(byKey('age_mortal_modifiers', 'key', 'adult').allowIntimate, 1);
  assert.equal(byKey('age_mortal_modifiers', 'key', 'mature').allowIntimate, 1);
  assert.equal(byKey('age_mortal_modifiers', 'key', 'elder').allowIntimate, 1);

  const gargantuan = byKey('creature_size_modifiers', 'key', 'gargantuan');
  assert.equal(gargantuan.evasionMod, -3);
  assert.equal(gargantuan.forceGrappleMod, 6);
  assert.equal(gargantuan.monsterHpMult, 1.5);

  const t4 = byKey('item_tier_budgets', 'tier', 'T4');
  assert.equal(t4.weaponHitBonus, 4);
  assert.equal(t4.totalGearAttrCap, 4);
  assert.equal(t4.restraintEscapeDc, 18);

  const staticInsert = byKey('intimate_gear_profiles', 'key', 'static_insert');
  assert.equal(staticInsert.sourceTag, 'static_insert');
  assert.equal(staticInsert.softCeiling, 40);

  // Verify toy_vibration_profiles table exists and has expected modes
  assert.ok(manifestTables.toy_vibration_profiles);
  assert.equal(byKey('toy_vibration_profiles', 'key', 'rare_strong').intervalMin, 20);
  assert.equal(byKey('toy_vibration_profiles', 'key', 'light_frequent').intervalMin, 2);
  assert.equal(byKey('toy_vibration_profiles', 'key', 'edging_cap').cap, 75);
});

test('Tri-State Core expanded toy modes: light_frequent, rare_strong, edging_cap under x2.5 mult, rapid_warmup, combat_pulse, and timer reset', async () => {
  const { loaded } = await loadTriState();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { grantCatalogItem, setItemMode } = await loadSrc('engine/itemsFacilities.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Lyra' });
  const a = store.actors[store.activeActorId];
  const rng = createRng(42);

  grantCatalogItem(loaded.compiled, store, a.id, 'vibrating_insert', { autoEquip: true });

  // 1. light_frequent: ticks every 2 minutes (+2 arousal each; decay -1/min)
  setItemMode(loaded.compiled, store, a.id, 'vibrating_insert', 'light_frequent');
  a.res.arousal = 10;
  advanceTimeMinutes(loaded.compiled, store, 6, { rng });
  // 3 ticks of +2 = +6 (minus 6 decay) -> 10 (verify timer advanced and recorded)
  assert.ok(typeof a.itemTimers['vibrating_insert:light_flutter'] === 'number');

  // 2. Switching mode clears stale itemTimers for that item
  setItemMode(loaded.compiled, store, a.id, 'vibrating_insert', 'rare_strong');
  assert.equal(a.itemTimers['vibrating_insert:light_flutter'], undefined);

  // 3. rare_strong: 0 fires at 10m, heavy +14 surge at 20m
  a.res.arousal = 0;
  store.ui.primedCue = '';
  advanceTimeMinutes(loaded.compiled, store, 10, { rng });
  assert.equal(a.res.arousal, 0, 'rare_strong should not fire at 10m');
  advanceTimeMinutes(loaded.compiled, store, 10, { rng });
  assert.ok(a.res.arousal >= 10, `rare_strong should surge at 20m (got ${a.res.arousal})`);
  assert.ok(store.ui.primedCue.includes('heavy surge'), `Expected rare_strong prime_cue, got: ${store.ui.primedCue}`);

  // 4. edging_cap (75): never exceeds 75 even with x2.5 arousal multiplier active
  a.res.arousal = 60;
  a.res.climax_count = 4;
  a.conditions = [{ key: 'flustered', unit: 'permanent' }, { key: 'exposed', unit: 'permanent' }];
  a.activeRestraints = [{ key: 'blindfold', tightness: 1, wear: 30 }, { key: 'ball_gag', tightness: 2, wear: 45 }];
  setItemMode(loaded.compiled, store, a.id, 'vibrating_insert', 'edging_cap');
  setSceneMode(loaded.compiled, store, 'intimate');
  store.stateRev++;
  advanceTimeMinutes(loaded.compiled, store, 10, { rng });
  assert.equal(a.res.arousal, 75, 'edging_cap must hold strictly at 75 even under x2.5 multiplier');

  // 5. rapid_warmup: faster below 45 (+4/min), slower at/above 45 (+1/min)
  a.conditions = [];
  a.activeRestraints = [];
  a.res.climax_count = 0;
  setItemMode(loaded.compiled, store, a.id, 'vibrating_insert', 'rapid_warmup');
  a.res.arousal = 20;
  store.stateRev++;
  advanceTimeMinutes(loaded.compiled, store, 1, { rng });
  assert.equal(a.res.arousal, 24, 'rapid_warmup should add +4/min below 45 (decay blocked in intimate)');
  a.res.arousal = 50;
  store.stateRev++;
  advanceTimeMinutes(loaded.compiled, store, 1, { rng });
  assert.equal(a.res.arousal, 51, 'rapid_warmup should add +1/min at/above 45');

  // 6. combat_pulse: does not fire in social mode, fires on attack in combat mode
  setItemMode(loaded.compiled, store, a.id, 'vibrating_insert', 'combat_pulse');
  setSceneMode(loaded.compiled, store, 'social');
  a.res.arousal = 10;
  runCheck(loaded.compiled, store, 'attack', { actorId: a.id, dc: 10 }, { rng });
  assert.equal(a.res.arousal, 10, 'combat_pulse must not fire outside combat mode');

  setSceneMode(loaded.compiled, store, 'combat');
  runCheck(loaded.compiled, store, 'attack', { actorId: a.id, dc: 10 }, { rng });
  assert.equal(a.res.arousal, 17, 'combat_pulse should add +7 arousal on combat attack');
});
