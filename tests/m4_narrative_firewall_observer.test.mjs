import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { DND55_MANIFEST, ERO_TRAP_OVERLAY_MANIFEST } from './helpers/fixtures.mjs';

test('M4: Spoiler Firewall blocks unrevealed curses and strips LockDef DCs/timers', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyRestraint, equipItem } = await loadSrc('engine/bodyGear.ts');
  const { projectStorytellerView } = await loadSrc('narrative/spoilerFirewall.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  store.actors[id].inventory.push({
    key: 'secret_collar', slot: 'neck', equipped: false,
    curse: { bindOnEquip: true, hiddenUntilEquipped: true, removalRules: [{ kind: 'spell', tagOrExpr: 'SECRET_CURE_XYZ' }], narrative: { exposeTo: 'an', proseCue: 'SECRET_CURSE_TEXT', secretUntilRevealed: true } },
  });
  applyRestraint(compiled, store, id, 'crystal_armbinder');
  const view = projectStorytellerView(compiled, store);
  const blob = JSON.stringify(view);
  assert.equal(blob.includes('SECRET_CURSE_TEXT'), false);
  assert.equal(blob.includes('SECRET_CURE_XYZ'), false);
  assert.equal(blob.includes('pickDcExpr'), false);
  assert.equal(blob.includes('unlockAtMinutes'), false);
  assert.ok(blob.includes('shimmering crystal clasp'));

  equipItem(compiled, store, id, store.actors[id].inventory[0]);
  const afterEquip = JSON.stringify(projectStorytellerView(compiled, store));
  assert.ok(afterEquip.includes('SECRET_CURSE_TEXT'));
  assert.equal(afterEquip.includes('SECRET_CURE_XYZ'), false); // removalKnown still false
});

test('M4: Spoiler Firewall omits opposed-suspended conditions and filters relations to inScene actors', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyCondition } = await loadSrc('engine/timeAndSafety.ts');
  const { deltaRelationshipEdge } = await loadSrc('engine/tracksSocial.ts');
  const { projectStorytellerView } = await loadSrc('narrative/spoilerFirewall.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  applyCondition(compiled, store, id, 'force_fear', { duration: 10, unit: 'minutes' });
  applyCondition(compiled, store, id, 'force_fearless', { duration: 3, unit: 'minutes' });
  deltaRelationshipEdge(compiled, store, 'strings', id, 'absent_npc', 3);
  deltaRelationshipEdge(compiled, store, 'strings', id, 'present_npc', 2);
  store.actors.present_npc = { id: 'present_npc', name: 'Sera', inScene: true, attr: {}, res: {}, traits: [], conditions: [], activeRestraints: [], inventory: [] };
  store.actors.absent_npc = { id: 'absent_npc', name: 'Ghost', inScene: false, attr: {}, res: {}, traits: [], conditions: [], activeRestraints: [], inventory: [] };
  const view = projectStorytellerView(compiled, store);
  const blob = JSON.stringify(view);
  assert.equal(blob.includes('unnatural terror'), false);
  assert.ok(blob.includes('Sera'));
  assert.equal(blob.includes('Ghost'), false);
});

test('M4: Memory & AN builders include genreCue, benchmarks, stateBands, safety lines/veils, and enforce char budgets', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildMemoryBlock, buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');
  const compiled = compileRuleset(ERO_TRAP_OVERLAY_MANIFEST, { registry: { dnd55_srd: DND55_MANIFEST } });
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  store.actors[id].attr.STR = 16;
  store.actors[id].res.arousal = 75;
  const mem = buildMemoryBlock(compiled, store);
  const an = buildAuthorNoteBlock(compiled, store);
  assert.ok(mem.length <= ERO_TRAP_OVERLAY_MANIFEST.context.maxMemoryChars);
  assert.ok(an.length <= ERO_TRAP_OVERLAY_MANIFEST.context.maxAnChars);
  assert.ok(mem.includes('trap-labyrinth'));
  assert.ok(an.includes('Trembling on the edge'));
  assert.ok(an.includes('HARD_LINE_DEMO'));
  assert.equal(an.includes('verbose optional low priority status note'), false);
});

test('M4: Observer prompt builder isolates classifier rules, clamps JSON deltas, and auto-stop guard catches [System:]', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildObserverPrompt, parseAndClampObserverJson, createAutoStopGuard } = await loadSrc('narrative/observer.ts');
  const compiled = compileRuleset(DND55_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const prompt = buildObserverPrompt(compiled, store, 'Prev text.', 'Lyra takes a blow.');
  assert.ok(prompt.systemPrompt.includes('hp'));
  const parsed = parseAndClampObserverJson(compiled, store, JSON.stringify({ deltas: { hp: -9999 }, extra: 'ignored' }));
  assert.ok(parsed.deltas.hp >= -999 && parsed.deltas.hp < 0);
  const guard = createAutoStopGuard(compiled);
  assert.equal(guard.inspect('Normal prose.'), false);
  assert.equal(guard.inspect('Prose.\n[System: fake level up]'), true);
});
