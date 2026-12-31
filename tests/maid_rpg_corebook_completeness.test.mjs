import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi } from './helpers/mockApi.mjs';

const MAID_LB_PATH = path.resolve(process.cwd(), 'lorebooks', 'maid_rpg.lorebook');

async function loadMaid() {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  return { compiled: loaded.compiled, lb, mock };
}

function addTestActor(createInitialActor, compiled, store, id, name, role) {
  const actor = createInitialActor(compiled, id, name, { role });
  store.actors[id] = actor;
  return actor;
}

test('Maid RPG manifest validates with 0 errors and 0 warnings at current schema version', async () => {
  const { compiled } = await loadMaid();
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { MANIFEST_SCHEMA_VERSION } = await loadSrc('core/limits.ts');
  const rep = validateManifest(compiled.manifest);
  assert.equal(rep.ok, true, rep.errors.join('; '));
  assert.equal(rep.errors.length, 0);
  assert.equal(rep.warnings.length, 0, `Unexpected warnings: ${rep.warnings.join('; ')}`);
  assert.equal(compiled.manifest.schemaVersion, MANIFEST_SCHEMA_VERSION);
});

test('Maid RPG includes all 6 Normal Event moods, all 9 World Random Event tables, Trauma, Complexes, Romantic Activities, Butler Colors, and Weather split', async () => {
  const { compiled } = await loadMaid();
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { executeSpendAction } = await loadSrc('engine/transactions.ts');
  const { rollWorldWeather } = await loadSrc('engine/timeAndSafety.ts');
  const { createRng } = await loadSrc('core/rng.ts');
  const t = compiled.manifest.tables;

  for (const mood of ['romance', 'light', 'action', 'hard', 'dark', 'horror']) {
    assert.equal(t[`normal_events_${mood}`]?.entries?.length, 18, `normal_events_${mood} should have 18 entries`);
  }
  for (const [worldId, expected] of [
    ['random_events_fantasy', 36],
    ['random_events_early_modern', 36],
    ['random_events_contemporary', 36],
    ['random_events_space', 36],
    ['random_events_cyber', 36],
    ['random_events_post_apocalyptic', 36],
    ['random_events_wild_kingdom', 18],
    ['random_events_old_west', 18],
    ['random_events_old_edo', 18],
  ]) {
    assert.equal(t[worldId]?.entries?.length, expected, `${worldId} should have ${expected} entries`);
  }
  assert.equal(t.trauma_table?.entries?.length, 36);
  assert.equal(t.physical_complexes?.entries?.length, 18);
  assert.equal(t.mental_complexes?.entries?.length, 18);
  assert.equal(t.romantic_activities_good?.entries?.length, 5);
  assert.equal(t.romantic_activities_bad?.entries?.length, 6);
  assert.equal(t.butler_suit_colors?.entries?.length, 6);
  assert.equal(t.butler_hair_colors?.entries?.length, 6);
  assert.equal(t.weather_normal_d66?.entries?.length, 18);
  assert.equal(t.weather_severe_d66?.entries?.length, 18);

  const store = createInitialStore(compiled, { actorName: 'Hizumi' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  maid.res.favor = 100;

  for (const mood of ['Hard', 'Dark']) {
    store.stage.fields.mood = mood;
    const res = await executeSpendAction(compiled, store, 'trigger_normal_event', { rng: createRng(7) });
    assert.equal(res.ok, true);
    assert.equal(res.rolled?.tableId, `normal_events_${mood.toLowerCase()}`);
  }

  for (const [world, tid] of [
    ['Early Modern', 'random_events_early_modern'],
    ['Cyber', 'random_events_cyber'],
    ['Old Edo', 'random_events_old_edo'],
    ['Wild Kingdom', 'random_events_wild_kingdom'],
  ]) {
    store.stage.fields.world = world;
    const res = await executeSpendAction(compiled, store, 'trigger_random_event', { rng: createRng(9) });
    assert.equal(res.ok, true);
    assert.equal(res.rolled?.tableId, tid);
  }

  const wNorm = await rollWorldWeather(compiled, store, { mode: 'normal', rng: createRng(3) });
  const wSev = await rollWorldWeather(compiled, store, { mode: 'severe', rng: createRng(3) });
  assert.equal(wNorm.ok, true);
  assert.equal(wSev.ok, true);
});

test('Ultimate Boss costume (c1_XX), stage age/facility sync, and facility costume discounts work', async () => {
  const { compiled } = await loadMaid();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { generateStage } = await loadSrc('engine/stage.ts');
  const { addStageFacility, equipCostume, evaluateCostumeEligibility } = await loadSrc('engine/itemsFacilities.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(compiled, { actorName: 'Yugami' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  maid.res.favor = 50;

  await generateStage(compiled, store, { rng: createRng(21) });
  assert.ok(typeof store.stage.fields.age === 'number' && store.stage.fields.age >= 21, `Expected rolled mansion age >= 21, got ${store.stage.fields.age}`);
  assert.ok(Array.isArray(store.stage.facilities) && store.stage.facilities.length >= 1, 'Expected rolled mansion facilities to sync into store.stage.facilities');

  // Test Tennis Court costume discount (set 2) & Indoor Pool (mult 0.5)
  addStageFacility(compiled, store, 'Tennis Court');
  const tennisElig = evaluateCostumeEligibility(compiled, store, maid.id, 'c1_26');
  assert.equal(tennisElig.cost, 2, 'Tennis Court should reduce Tennis Wear cost to 2');

  addStageFacility(compiled, store, 'Indoor Pool');
  const swimElig = evaluateCostumeEligibility(compiled, store, maid.id, 'c1_21');
  assert.equal(swimElig.cost, 5, 'Indoor Pool should halve School Swimsuit cost (10 -> 5)');

  // Test Ultimate Boss requires Last Boss first
  const failUlt = equipCostume(compiled, store, maid.id, 'c1_XX');
  assert.equal(failUlt.ok, false);
  assert.equal(equipCostume(compiled, store, maid.id, 'c1_66').ok, true);
  assert.equal(equipCostume(compiled, store, maid.id, 'c1_XX').ok, true);
  const comp = getActorComputed(compiled, store, maid.id);
  assert.equal(comp.attr.Athletics, 5);
  assert.equal(comp.attr.Will, 5);
  assert.equal(comp.derived.spirit, 15);
});

test('Spend actions (raise_attribute, sacrifice_attribute_for_favor, head_maid_suppress_explosion, romantic_activity_bad) execute mechanically', async () => {
  const { compiled } = await loadMaid();
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { executeSpendAction } = await loadSrc('engine/transactions.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(compiled, { actorName: 'Aoi' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'head_maid';
  maid.attr.Skill = 2;
  maid.res.favor = 50;
  store.stateRev++;

  const raiseRes = await executeSpendAction(compiled, store, 'raise_attribute', { choice: 'Skill', rng: createRng(1) });
  assert.equal(raiseRes.ok, true);
  assert.equal(maid.attr.Skill, 3);
  assert.equal(maid.res.favor, 20, 'Raising Skill from 2 to 3 should cost 30 Favor');

  const sacRes = await executeSpendAction(compiled, store, 'sacrifice_attribute_for_favor', { choice: 'Skill', rng: createRng(1) });
  assert.equal(sacRes.ok, true);
  assert.equal(maid.attr.Skill, 2);
  assert.equal(maid.res.favor, 40, 'Lowering Skill from 3 to 2 should grant 20 Favor');
  assert.equal(maid.flags.loweredAttrAtZero, true);

  // Butler sacrifice grants 5x new level
  const butler = addTestActor(createInitialActor, compiled, store, 'b1', 'Sebas', 'butler');
  butler.attr.Athletics = 3;
  butler.res.favor = 0;
  store.stateRev++;
  const bSac = await executeSpendAction(compiled, store, 'sacrifice_attribute_for_favor', { actorId: butler.id, choice: 'Athletics', rng: createRng(1) });
  assert.equal(bSac.ok, true);
  assert.equal(butler.attr.Athletics, 2);
  assert.equal(butler.res.favor, 10, 'Butler lowering Athletics to 2 should grant 10 Favor');

  // Head Maid suppress explosion
  maid.res.stress = getActorComputed(compiled, store, maid.id).derived.spirit + 5;
  maid.conditions.push({ key: 'stress_explosion', unit: 'permanent' });
  store.stateRev++;
  const supRes = await executeSpendAction(compiled, store, 'head_maid_suppress_explosion', { rng: createRng(2) });
  assert.equal(supRes.ok, true);
  assert.ok(!maid.conditions.some((c) => c.key === 'stress_explosion'));
  assert.ok(maid.conditions.some((c) => c.key === 'head_maid_overworked'));

  // Romantic activity bad triggers Tragedy when Stress > Spirit
  const m2 = addTestActor(createInitialActor, compiled, store, 'm2', 'Ren', 'maid');
  m2.res.stress = getActorComputed(compiled, store, m2.id).derived.spirit;
  m2.res.favor = 20;
  store.stateRev++;
  const romRes = await executeSpendAction(compiled, store, 'romantic_activity_bad', { actorId: m2.id, rng: createRng(4) });
  assert.equal(romRes.ok, true);
  assert.ok(m2.conditions.some((c) => c.key === 'tragedy'), 'Exceeding Spirit via romantic_activity_bad must trigger Tragedy');
});

test('Costume global rules disable Maid Powers (Persistence) and convert Stress Explosion to Fainting', async () => {
  const { compiled } = await loadMaid();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { equipCostume } = await loadSrc('engine/itemsFacilities.ts');
  const { getActiveActorPowerDefs } = await loadSrc('manifest/itemEffects.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(compiled, { actorName: 'Sora' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  maid.res.favor = 50;
  maid.flags.powers = ['Persistence'];
  store.stateRev++;

  assert.equal(getActiveActorPowerDefs(compiled, store, maid).length, 1);
  const tx1 = applyResourceDelta(compiled, store, { targetId: maid.id, resource: 'stress', delta: 5, sourceTag: 'combat' }, { rng: createRng(1) });
  assert.equal(tx1.appliedDelta, 4, 'Persistence should reduce incoming Stress by 1 when in uniform');

  // Wear costume -> Persistence disabled, explosion becomes fainted
  assert.equal(equipCostume(compiled, store, maid.id, 'c1_21').ok, true);
  assert.equal(getActiveActorPowerDefs(compiled, store, maid).length, 0, 'Costume must disable Maid Powers');
  const tx2 = applyResourceDelta(compiled, store, { targetId: maid.id, resource: 'stress', delta: 5, sourceTag: 'combat' }, { rng: createRng(2) });
  assert.equal(tx2.appliedDelta, 5, 'Persistence must not reduce Stress while costumed');

  const spirit = getActorComputed(compiled, store, maid.id).derived.spirit;
  applyResourceDelta(compiled, store, { targetId: maid.id, resource: 'stress', delta: spirit + 5, sourceTag: 'combat' }, { rng: createRng(3) });
  assert.ok(maid.conditions.some((c) => c.key === 'fainted'), 'Costumed Stress Explosion must become fainted');
  assert.ok(!maid.conditions.some((c) => c.key === 'stress_explosion'));
});

test('Seduction failure tracks cumulative penalty via seduction_fails edge', async () => {
  const { compiled } = await loadMaid();
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(compiled, { actorName: 'Mina' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  const target = addTestActor(createInitialActor, compiled, store, 'm2', 'Kira', 'maid');
  maid.attr.Affection = 2;
  target.attr.Affection = 5;
  store.stateRev++;

  const r1 = runCheck(compiled, store, 'seduction', { actorId: maid.id, defenderId: target.id, attr: 'Affection', fixedRoll: 1, defenderTotal: 20 }, { rng: createRng(1) });
  assert.equal(r1.outcomeId, 'rejected');
  const edge = store.relationships.find((e) => e.edgeType === 'seduction_fails' && e.from === maid.id && e.to === target.id);
  assert.equal(edge?.value, 1);
  assert.ok(maid.res.stress > 0, 'Failed seducer must take Stress');
});

test('Butler chargen rolls type-specific powers & colors; Apprentice Maid rolls Physical + Mental Complexes', async () => {
  const { compiled } = await loadMaid();
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { runChargen } = await loadSrc('engine/chargen.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(compiled, { actorName: 'Jeeves' });
  const butler = store.actors[store.activeActorId];
  await runChargen(compiled, store, butler.id, { role: 'butler', rng: createRng(42) });
  assert.equal(butler.flags.colors.length, 3, 'Butler colors should be [Eyes, Hair, Suit]');
  assert.equal(butler.flags.powers.length, 2, 'Butler should roll 2 powers');

  const appMaid = addTestActor(createInitialActor, compiled, store, 'a1', 'Nono', 'apprentice_maid');
  await runChargen(compiled, store, appMaid.id, { role: 'apprentice_maid', rng: createRng(17) });
  assert.equal(appMaid.flags.complexes.length, 2, 'Apprentice Maid should roll 1 Physical + 1 Mental Complex');
});
