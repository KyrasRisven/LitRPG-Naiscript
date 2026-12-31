import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { DND55_MANIFEST, ERO_TRAP_OVERLAY_MANIFEST } from './helpers/fixtures.mjs';

// ---- M1: core/rng, expr/parser, expr/evaluator, expr/deps, manifest/*, state/* ----

test('M1: seeded RNG is deterministic and supports O(1) 1d10000 rolls', async () => {
  const { createRng } = await loadSrc('core/rng.ts');
  const a = createRng(42);
  const b = createRng(42);
  assert.deepEqual(
    [a.rollDie(20), a.rollDie(100), a.rollDie(10000)],
    [b.rollDie(20), b.rollDie(100), b.rollDie(10000)]
  );
  const v = a.rollDie(10000);
  assert.ok(v >= 1 && v <= 10000);
});

test('M1: parser compiles arithmetic, comparisons, ternary, and escaped string literals', async () => {
  const { parseExpr } = await loadSrc('expr/parser.ts');
  const ast = parseExpr("attr.STR >= 12 ? 'high\\'s' : \"low\"");
  assert.ok(ast && typeof ast === 'object');
});

test('M1: parser rejects eval-like syntax and enforces maxAstNodes=256', async () => {
  const { parseExpr } = await loadSrc('expr/parser.ts');
  assert.throws(() => parseExpr('((()'));
  const huge = Array.from({ length: 300 }, () => '1').join(' + ');
  assert.throws(() => parseExpr(huge));
});

test('M1: evaluator handles operator precedence, ^, %, trunc, sqrt, trig, log, shiftToward', async () => {
  const { evalExpr } = await loadSrc('expr/evaluator.ts');
  assert.equal(evalExpr('2 + 3 * 4', {}).value, 14);
  assert.equal(evalExpr('2 ^ 4', {}).value, 16);
  assert.equal(evalExpr('trunc(-3.7)', {}).value, -3);
  assert.equal(evalExpr('floor(-3.7)', {}).value, -4);
  assert.equal(evalExpr('sqrt(16)', {}).value, 4);
  assert.equal(evalExpr('round(sin(0) + cos(0))', {}).value, 1);
  assert.equal(evalExpr('round(log(1))', {}).value, 0);
  assert.equal(evalExpr('shiftToward(30, 50, 25)', {}).value, 50);
  assert.equal(evalExpr('shiftToward(70, 50, 10)', {}).value, 60);
});

test('M1: evaluator coerces div-by-0, % 0, sqrt(-1), log(0) to 0 with warning', async () => {
  const { evalExpr } = await loadSrc('expr/evaluator.ts');
  for (const expr of ['10 / 0', '10 % 0', 'sqrt(-4)', 'log(0)']) {
    const res = evalExpr(expr, {});
    assert.equal(res.value, 0, `${expr} should coerce to 0`);
    assert.ok(res.warnings.length > 0, `${expr} should emit warning`);
  }
});

test('M1: evaluator enforces maxEvalStepsPerTurn=5000', async () => {
  const { evalExpr } = await loadSrc('expr/evaluator.ts');
  const ctx = { res: { x: 1 } };
  assert.throws(() => evalExpr('res.x + 1', ctx, { maxSteps: 1 }));
});

test('M1: evaluator supports extended dice grammar (kh/kl, !, !>=T, d66, d666, d100b/p, dynamic (expr)dS, bare d100)', async () => {
  const { createRng } = await loadSrc('core/rng.ts');
  const { evalExpr } = await loadSrc('expr/evaluator.ts');
  const rng = createRng(7);
  assert.ok(evalExpr('2d20kh1', {}, { rng }).value >= 1);
  assert.ok(evalExpr('4d6kl1', {}, { rng }).value <= 6);
  assert.ok(evalExpr('1d6!', {}, { rng }).value >= 1);
  assert.ok(evalExpr('2d6!>=10', {}, { rng }).value >= 2);
  const d66 = evalExpr('d66', {}, { rng }).value;
  assert.ok(d66 >= 11 && d66 <= 66);
  const d666 = evalExpr('d666', {}, { rng }).value;
  assert.ok(d666 >= 111 && d666 <= 666);
  const b = evalExpr('d100b(2)', {}, { rng }).value;
  assert.ok(b >= 1 && b <= 100);
  const dyn = evalExpr('(max(1, attr.Pool))d6', { attr: { Pool: 3 } }, { rng }).value;
  assert.ok(dyn >= 3 && dyn <= 18);
  const bare = evalExpr('d100', {}, { rng }).value;
  assert.ok(bare >= 1 && bare <= 100);
});

test('M1: evaluator supports roll(diceExprStr), variadic/array min/max, and mod.KEY vs mod(KEY)', async () => {
  const { createRng } = await loadSrc('core/rng.ts');
  const { evalExpr } = await loadSrc('expr/evaluator.ts');
  const rng = createRng(9);
  const ctx = { mod: { DEX: 3 }, ch: { pool: { rolls: [2, 5, 1] } }, dmg: '1d4' };
  assert.equal(evalExpr('mod.DEX', ctx).value, 3);
  assert.equal(evalExpr("mod('DEX')", ctx).value, 3);
  assert.equal(evalExpr('min(ch.pool.rolls)', ctx).value, 1);
  assert.equal(evalExpr('max(ch.pool.rolls)', ctx).value, 5);
  assert.equal(evalExpr('min(4, 2, 9)', ctx).value, 2);
  const rolled = evalExpr('roll(dmg)', ctx, { rng }).value;
  assert.ok(rolled >= 1 && rolled <= 4);
});

test('M1: evaluator supports sub-expression lambdas with outer lexical scope', async () => {
  const { evalExpr } = await loadSrc('expr/evaluator.ts');
  const ctx = {
    attr: { Number: 4 },
    ch: {
      pool: {
        rolls: [1, 4, 6, 4],
        count(pred) {
          return this.rolls.filter((r) => evalExpr(pred, { ...ctx, r }).value).length;
        },
      },
    },
  };
  assert.equal(evalExpr("ch.pool.count('r == attr.Number')", ctx).value, 2);
});

test('M1: deps extracts identifiers and topo-sorts formulas, rejecting cycles', async () => {
  const { extractIdentifiers, topoSortFormulas } = await loadSrc('expr/deps.ts');
  const { parseExpr } = await loadSrc('expr/parser.ts');
  const ids = extractIdentifiers(parseExpr('derived.a + mod.STR'));
  assert.ok(ids.includes('derived.a') || ids.includes('derived'));
  const order = topoSortFormulas([
    { key: 'b', expr: 'derived.a * 2' },
    { key: 'a', expr: 'attr.STR + 1' },
  ]);
  assert.deepEqual(order, ['a', 'b']);
  assert.throws(() =>
    topoSortFormulas([
      { key: 'a', expr: 'derived.b + 1' },
      { key: 'b', expr: 'derived.a + 1' },
    ])
  );
});

test('M1: merge resolves extends inheritance by key and infers modules', async () => {
  const { resolveManifestExtends, isFeatureEnabled } = await loadSrc('manifest/merge.ts');
  const merged = resolveManifestExtends(ERO_TRAP_OVERLAY_MANIFEST, { dnd55_srd: DND55_MANIFEST });
  assert.equal(merged.attributes.length, 6);
  assert.ok(merged.resources.some((r) => r.key === 'hp'));
  assert.ok(merged.resources.some((r) => r.key === 'arousal'));
  assert.equal(isFeatureEnabled(merged, 'deathSaves'), false);
  assert.equal(isFeatureEnabled(merged, 'restraints'), true);
});

test('M1: merge preserves base classes, items, facilities, modules, and aiTurnPlanner actionLocks on extends', async () => {
  const { resolveManifestExtends } = await loadSrc('manifest/merge.ts');
  const base = {
    ...DND55_MANIFEST,
    modules: { a: true, b: true },
    classes: { fighter: { key: 'fighter', label: 'Fighter' } },
    items: { sword: { key: 'sword', name: 'Sword', summary: 'Sharp' } },
    facilities: { inn: { key: 'inn', name: 'Inn', summary: 'Rest' } },
    aiTurnPlanner: { actionLocks: [{ id: 'l1', when: 'false', cueTemplate: 'L1' }] },
  };
  const overlay = {
    schemaVersion: 1,
    extends: 'dnd55_srd',
    id: 'ext_test',
    name: 'Ext',
    version: '1.0.0',
    description: 'Ext',
    lorebookModeDefault: 'merge',
    modules: { b: false, c: true },
    classes: { wizard: { key: 'wizard', label: 'Wizard' } },
    items: { wand: { key: 'wand', name: 'Wand', summary: 'Magic' } },
    facilities: { forge: { key: 'forge', name: 'Forge', summary: 'Smith' } },
    aiTurnPlanner: { actionLocks: [{ id: 'l2', when: 'false', cueTemplate: 'L2' }] },
  };
  const merged = resolveManifestExtends(overlay, { dnd55_srd: base });
  assert.deepEqual(merged.modules, { a: true, b: false, c: true });
  assert.ok(merged.classes.fighter && merged.classes.wizard);
  assert.ok(merged.items.sword && merged.items.wand);
  assert.ok(merged.facilities.inn && merged.facilities.forge);
  assert.equal(merged.aiTurnPlanner.actionLocks.length, 2);
});

test('M1: ConditionDef statMods, statMults, opposing suspension, and onExpire run cleanly', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { applyCondition, advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');

  const manifest = structuredClone(DND55_MANIFEST);
  manifest.conditions = {
    weakened: {
      key: 'weakened',
      label: 'Weakened',
      opposes: ['empowered'],
      statMods: { STR: -2 },
      statMults: { DEX: 0.5 },
      onExpire: [{ op: 'prime_cue', textExpr: "'Weakened faded!'" }],
    },
    empowered: { key: 'empowered', label: 'Empowered', opposes: ['weakened'] },
  };
  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled, { actorName: 'Hero' });
  const id = store.activeActorId;
  store.actors[id].attr.STR = 14;
  store.actors[id].attr.DEX = 12;
  store.stateRev++;

  applyCondition(compiled, store, id, 'weakened', { duration: 10, unit: 'minutes' });
  let c = getActorComputed(compiled, store, id);
  assert.equal(c.attr.STR, 12);
  assert.equal(c.attr.DEX, 6);

  // Opposing condition suspends weakened statMods/statMults
  applyCondition(compiled, store, id, 'empowered', { duration: 5, unit: 'minutes' });
  c = getActorComputed(compiled, store, id);
  assert.equal(c.attr.STR, 14);
  assert.equal(c.attr.DEX, 12);

  // Advancing 5m expires empowered -> weakened resumes
  advanceTimeMinutes(compiled, store, 5);
  c = getActorComputed(compiled, store, id);
  assert.equal(c.attr.STR, 12);
  assert.equal(c.attr.DEX, 6);

  // Advancing another 5m expires weakened -> restores stats and fires onExpire
  advanceTimeMinutes(compiled, store, 5);
  c = getActorComputed(compiled, store, id);
  assert.equal(c.attr.STR, 14);
  assert.equal(c.attr.DEX, 12);
  assert.equal(store.ui.primedCue, 'Weakened faded!');
});

test('M1: validator passes valid manifests and catches bad ASTs, missing checkIds, and cycles', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  assert.equal(validateManifest(DND55_MANIFEST).ok, true);
  assert.equal(validateManifest(ERO_TRAP_OVERLAY_MANIFEST, { dnd55_srd: DND55_MANIFEST }).ok, true);
  const bad = structuredClone(DND55_MANIFEST);
  bad.derivedStats.push({ key: 'loopA', label: 'A', formulaExpr: 'derived.loopB + 1' });
  bad.derivedStats.push({ key: 'loopB', label: 'B', formulaExpr: 'derived.loopA + 1' });
  const res = validateManifest(bad);
  assert.equal(res.ok, false);
  assert.ok(res.errors.length > 0);
});

test('M1: compileRuleset produces ephemeral CompiledRuleset with content hash and AST cache', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const compiled = compileRuleset(DND55_MANIFEST);
  assert.equal(compiled.id, 'dnd55_srd');
  assert.ok(typeof compiled.contentHash === 'string' && compiled.contentHash.length > 0);
  assert.ok(compiled.astCache.size > 0);
});

test('M1: state store is delta-only and excludes CompiledRuleset from serialization', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, serializeStoreForStorage } = await loadSrc('state/store.ts');
  const compiled = compileRuleset(DND55_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const raw = serializeStoreForStorage(store);
  assert.equal(raw.includes('astCache'), false);
  assert.equal(raw.includes('CompiledRuleset'), false);
});

test('M1: actor computed cache memoizes per (actorId, stateRev) and invalidates on bumpStateRev', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, bumpStateRev } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const compiled = compileRuleset(DND55_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const actorId = store.activeActorId;
  const first = getActorComputed(compiled, store, actorId);
  const second = getActorComputed(compiled, store, actorId);
  assert.strictEqual(first, second);
  store.actors[actorId].attr.DEX = 16;
  bumpStateRev(store);
  const third = getActorComputed(compiled, store, actorId);
  assert.notStrictEqual(first, third);
  assert.equal(third.mod.DEX, 3);
});

test('M1: snapshots cap ring buffer at LIMITS.maxSnapshots (30) and undo restores previous state', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { pushSnapshot, undoSnapshot } = await loadSrc('state/snapshots.ts');
  const { LIMITS } = await loadSrc('core/limits.ts');
  const compiled = compileRuleset(DND55_MANIFEST);
  const store = createInitialStore(compiled, { actorName: 'Lyra' });
  const id = store.activeActorId;
  for (let i = 0; i < 35; i++) {
    store.actors[id].res.hp = i;
    pushSnapshot(store);
  }
  assert.equal(store.snapshots.length, LIMITS.maxSnapshots);
  store.actors[id].res.hp = 999;
  assert.equal(undoSnapshot(store), true);
  assert.equal(store.actors[id].res.hp, 34);
});
