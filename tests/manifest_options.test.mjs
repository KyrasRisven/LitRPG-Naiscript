import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { DND55_MANIFEST } from './helpers/fixtures.mjs';

test('Manifest options: isDamagePool, onReachMin, raiseAttribute, resultSummaryExpr, worldClockPeriods, autoStopMarkers, and appearanceConfig', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createAutoStopGuard } = await loadSrc('narrative/observer.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');

  const manifest = structuredClone(DND55_MANIFEST);
  manifest.id = 'custom_scifi';
  manifest.resources.push({
    key: 'heat',
    label: 'Heat',
    kind: 'pool',
    direction: 'accumulate',
    min: 0,
    maxExpr: '20',
    startExpr: '0',
    isDamagePool: true,
    decayPerMinuteExpr: '5',
    onReachMin: [{ op: 'remove_condition', target: 'self', key: 'overheated' }],
  });
  manifest.resources.push({
    key: 'credits',
    label: 'Credits',
    kind: 'currency',
    direction: 'deplete',
    min: 0,
    maxExpr: null,
    startExpr: '100',
  });
  manifest.progression = {
    mode: 'metacurrency',
    raiseAttribute: { resource: 'credits', costExpr: 'nextLevel * 5' },
  };
  manifest.resolution.defaultDc = 8;
  manifest.resolution.checks.check.outcomes = [
    { id: 'pass', label: 'Hit', when: 'total >= dc' },
    { id: 'fail', label: 'Miss', when: 'true', isFailure: true, resultSummaryExpr: "'Margin: ' + (dc - total)" },
  ];
  manifest.stage = {
    label: 'Station',
    fields: [],
    worldClockPeriods: [
      { maxMinute: 480, period: 'alpha_shift', isNight: true },
      { maxMinute: 1440, period: 'beta_shift', isNight: false },
    ],
  };
  manifest.observer.autoStopMarkers = ['\n<STOP>'];
  manifest.appearanceConfig = {
    flagLookupKeys: ['augment'],
    imageTagsLabel: 'CustomGen',
  };
  manifest.tables = {
    aug_tbl: {
      id: 'aug_tbl',
      label: 'Augments',
      kind: 'list_1d',
      entries: [{ range: '1', label: 'Chrome Arm', appearance: { slot: 'arms', priority: 80, prose: 'a chrome arm', imageTags: 'cybernetic arm' } }],
    },
  };

  assert.equal(validateManifest(manifest).ok, true);

  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled, { actorName: 'Vex' });
  const id = store.activeActorId;
  const actor = store.actors[id];
  actor.res.credits = 100;
  actor.attr.STR = 10;
  actor.flags.augment = 'Chrome Arm';
  actor.conditions.push({ key: 'overheated' });
  actor.res.heat = 10;
  store.stateRev++;

  // isDamagePool tracks damagedBy on custom 'heat' resource
  applyResourceDelta(compiled, store, { targetId: id, resource: 'heat', delta: 5, causedBy: 'drone_1' });
  assert.deepEqual(actor.flags.damagedBy, ['drone_1']);

  // onReachMin clears overheated when 'heat' decays to 0
  advanceTimeMinutes(compiled, store, 5);
  assert.equal(actor.res.heat, 0);
  assert.ok(!actor.conditions.some((c) => c.key === 'overheated'));

  // worldClockPeriods drives custom period names
  assert.equal(store.world.period, 'alpha_shift');
  advanceTimeMinutes(compiled, store, 500);
  assert.equal(store.world.period, 'beta_shift');

  // progression.raiseAttribute uses credits & custom formula (11 * 5 = 55)
  const raiseRes = await runSlashCommand(compiled, store, '/raise STR');
  assert.equal(raiseRes.ok, true);
  assert.ok(raiseRes.message.includes('-55 Credits'), raiseRes.message);
  assert.equal(actor.attr.STR, 11);
  assert.equal(actor.res.credits, 45);

  // resultSummaryExpr runs on non-maid_rpg ruleset
  const rollRes = await runSlashCommand(compiled, store, '/roll check STR 20', { fixedRoll: 1 });
  assert.ok(rollRes.message.includes('Margin:'), rollRes.message);

  // observer.autoStopMarkers overrides defaults
  const guard = createAutoStopGuard(compiled);
  assert.equal(guard.inspect('hi\n<STOP>'), true);
  assert.equal(guard.inspect('hi\n[Ding!'), false);

  // appearanceConfig.flagLookupKeys resolves custom flag key
  const app = buildCharacterAppearance(compiled, store);
  assert.ok(app.imageTags.includes('cybernetic arm'));
});
