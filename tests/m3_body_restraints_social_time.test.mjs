import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { DND55_MANIFEST, ERO_TRAP_OVERLAY_MANIFEST, CRUNCH_SIM_MANIFEST, GURPS_MANIFEST } from './helpers/fixtures.mjs';

test('M3: outer restraint layer occludes inner clothing and blocks direct removal', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { equipItem, unequipItem, isSlotOccluded, applyRestraint } = await loadSrc('engine/bodyGear.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  equipItem(compiled, store, id, { key: 'tunic', slot: 'chest', layerId: 'clothing', wear: 100 });
  applyRestraint(compiled, store, id, 'crystal_armbinder');
  assert.equal(isSlotOccluded(compiled, store, id, 'chest'), true);
  assert.equal(unequipItem(compiled, store, id, 'chest').ok, false);
});

test('M3: restraints aggregate blocked capabilities while Trait bypassCapabilities overrides them', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyRestraint, getActiveCapabilities } = await loadSrc('engine/bodyGear.ts');
  const m = structuredClone(ERO_TRAP_OVERLAY_MANIFEST);
  m.traits = [{ key: 'psychic', name: 'Psychic', category: 'perk', summary: '', bypassCapabilities: ['somatic'] }];
  const compiled = compileRuleset(m, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  applyRestraint(compiled, store, id, 'crystal_armbinder');
  const caps1 = getActiveCapabilities(compiled, store, id);
  assert.equal(caps1.has('hands'), false);
  assert.equal(caps1.has('somatic'), false);
  store.actors[id].traits.push('psychic');
  const caps2 = getActiveCapabilities(compiled, store, id);
  assert.equal(caps2.has('somatic'), true);
});

test('M3: damageItem triggers WearModelDef degradation bands (Tattered -> Shredded)', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { equipItem, damageItem } = await loadSrc('engine/bodyGear.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  equipItem(compiled, store, id, { key: 'tunic', slot: 'chest', layerId: 'clothing', wear: 100 });
  const d1 = damageItem(compiled, store, id, 'chest', 55, 'acid');
  assert.equal(d1.bandLabel, 'Tattered');
  const d2 = damageItem(compiled, store, id, 'chest', 50, 'acid');
  assert.equal(d2.bandLabel, 'Shredded');
  assert.equal(d2.appliedCondition, 'armor_shredded');
});

test('M3: crystal lock blocks picking when arousal >= 25 and unlocks with magic_key or timed expiry', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyRestraint, unlockItem } = await loadSrc('engine/bodyGear.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  applyRestraint(compiled, store, id, 'crystal_armbinder');
  store.actors[id].res.arousal = 50;
  assert.equal(unlockItem(compiled, store, id, 'crystal_armbinder', { method: 'pick' }).ok, false);
  const okKey = unlockItem(compiled, store, id, 'crystal_armbinder', { keyTag: 'magic_key' });
  assert.equal(okKey.ok, true);
});

test('M3: attemptEscape struggle spends stamina and adds arousal on fail', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyRestraint, attemptEscape } = await loadSrc('engine/bodyGear.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  store.actors[id].res.stamina = 100;
  store.actors[id].res.arousal = 0;
  applyRestraint(compiled, store, id, 'crystal_armbinder');
  const res = attemptEscape(compiled, store, id, 'crystal_armbinder', 'struggle', { fixedRoll: 1 });
  assert.equal(res.escaped, false);
  assert.equal(store.actors[id].res.stamina, 90);
  assert.equal(store.actors[id].res.arousal, 8);
});

test('M3: hidden CurseDef blocks slot replace until lifted via removalRules', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { equipItem, unequipItem, liftCurse } = await loadSrc('engine/bodyGear.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  equipItem(compiled, store, id, {
    key: 'collar', slot: 'neck', layerId: 'clothing',
    curse: { bindOnEquip: true, hiddenUntilEquipped: true, preventsSlotReplace: true, removalRules: [{ kind: 'spell', tagOrExpr: 'remove_curse' }] },
  });
  assert.equal(unequipItem(compiled, store, id, 'neck').ok, false);
  assert.equal(liftCurse(compiled, store, id, 'neck', { kind: 'spell', tag: 'remove_curse' }).ok, true);
  assert.equal(unequipItem(compiled, store, id, 'neck').ok, true);
});

test('M3: applyZoneDamage enforces capMainHpLossToLocation and cascades distalChildren disable', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyZoneDamage } = await loadSrc('engine/bodyGear.ts');
  const compiled = compileRuleset(CRUNCH_SIM_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Knight' });
  const id = store.activeActorId;
  store.actors[id].res.lp = 40;
  const res = applyZoneDamage(compiled, store, id, 'upper_arm_r', 20);
  assert.equal(res.zoneHpAfter, 0);
  assert.equal(store.actors[id].res.lp, 34); // capped at zone max HP (6)
  assert.ok(res.disabledDistal.includes('hand_r'));
});

test('M3: computeFitSimilarity checks wearer garment tolerance and getEncumbranceState applies statMults', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { computeFitSimilarity, getEncumbranceState } = await loadSrc('engine/bodyGear.ts');
  const c1 = compileRuleset(CRUNCH_SIM_MANIFEST);
  const s1 = createInitialStore(c1, { actorName: 'Knight' });
  assert.ok(computeFitSimilarity(c1, s1, s1.activeActorId, { height_in: 68, weight_lb: 170 }) >= 0.9);
  assert.ok(computeFitSimilarity(c1, s1, s1.activeActorId, { height_in: 45, weight_lb: 80 }) < 0.9);

  const c2 = compileRuleset(GURPS_MANIFEST);
  const s2 = createInitialStore(c2, { actorName: 'Vex' });
  const enc = getEncumbranceState(c2, s2, s2.activeActorId, 35); // BL = 20, Light max = 40
  assert.equal(enc.tierKey, 'light');
  assert.equal(enc.statMults.Sprint, 0.75);
});

test('M3: tracks, multi-attr skills with LC decay, weighted Strings spend, and per-archetype XP', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { computeSkillMod, recordSkillUse, deltaRelationshipEdge, spendRelationshipEdge, awardArchetypeXp, buildCompositeUnit } = await loadSrc('engine/tracksSocial.ts');
  const compiled = compileRuleset(CRUNCH_SIM_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Duelist' });
  const id = store.activeActorId;
  const before = computeSkillMod(compiled, store, id, 'swordsmanship');
  recordSkillUse(compiled, store, id, 'swordsmanship');
  const after = computeSkillMod(compiled, store, id, 'swordsmanship');
  assert.equal(after, before + 1);

  awardArchetypeXp(compiled, store, id, { tag: 'spell_kill' });
  assert.equal(store.actors[id].archetypeXp.sorcerer, 100);
  assert.equal(store.actors[id].archetypeXp.assassin, 50);

  const squad = buildCompositeUnit(compiled, 'warfare_squad', [
    { lp: 20, ca: 10, drive: 50, sprint: 8 },
    { lp: 30, ca: 20, drive: 70, sprint: 6 },
  ]);
  assert.equal(squad.lp, 50);
  assert.equal(squad.ca, 15);
  assert.equal(squad.sprint, 6);

  const ero = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const se = createInitialStore(ero, { actorName: 'Lyra' });
  deltaRelationshipEdge(ero, se, 'strings', se.activeActorId, 'sera', 2);
  assert.equal(spendRelationshipEdge(ero, se, 'strings', se.activeActorId, 'sera', 1).ok, true);
  assert.equal(spendRelationshipEdge(ero, se, 'strings', se.activeActorId, 'sera', 5).ok, false);
});

test('M3: opposing conditions suspend shorter/equal and resume when expired; /safeword clears restraints', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyRestraint } = await loadSrc('engine/bodyGear.ts');
  const { applyCondition, getEffectiveConditions, advanceTimeMinutes, invokeSafetyOverride } = await loadSrc('engine/timeAndSafety.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  applyCondition(compiled, store, id, 'force_fear', { duration: 10, unit: 'minutes' });
  applyCondition(compiled, store, id, 'force_fearless', { duration: 3, unit: 'minutes' });
  assert.equal(getEffectiveConditions(compiled, store, id).some((c) => c.key === 'force_fear'), false);
  advanceTimeMinutes(compiled, store, 5);
  assert.equal(getEffectiveConditions(compiled, store, id).some((c) => c.key === 'force_fear'), true);

  applyRestraint(compiled, store, id, 'crystal_armbinder');
  store.actors[id].res.arousal = 80;
  invokeSafetyOverride(compiled, store, id);
  assert.equal(store.actors[id].activeRestraints.length, 0);
  assert.equal(store.actors[id].res.arousal, 0);
});
