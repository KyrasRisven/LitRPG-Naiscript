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

test('Phase 1 zero-schema cleanup: no silent Maid/D&D/LitRPG fallbacks on minimal manifest', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { createAutoStopGuard } = await loadSrc('narrative/observer.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { handleCompanionMessage } = await loadSrc('host/companions.ts');
  const { renderPlayTab } = await loadSrc('ui/tabs/playTab.ts');
  const { renderBodyTab } = await loadSrc('ui/tabs/bodyTab.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');

  const collectText = (node, out = []) => {
    if (!node) return out;
    if (Array.isArray(node)) {
      for (const x of node) collectText(x, out);
      return out;
    }
    if (typeof node === 'object') {
      if (typeof node.text === 'string') out.push(node.text);
      if (typeof node.title === 'string') out.push(node.title);
      if (node.content) collectText(node.content, out);
      if (node.children) collectText(node.children, out);
    }
    return out;
  };

  const minimalManifest = {
    schemaVersion: 12,
    id: 'minimal_noir',
    name: 'Minimal Noir',
    version: '1.0.0',
    lorebookModeDefault: 'overwrite',
    attributes: [{ key: 'GRIT', label: 'Grit', min: 1, max: 10, defaultValue: 5, modExpr: 'val' }],
    derivedStats: [],
    resources: [
      { key: 'stress', label: 'Stress', kind: 'pool', direction: 'accumulate', min: 0, maxExpr: '10', startExpr: '0' },
      { key: 'vitality', label: 'Vitality', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '10', startExpr: 'max' },
    ],
    resolution: {
      defaultCheckId: 'roll',
      defaultDc: 7,
      checks: {
        roll: {
          id: 'roll',
          label: 'Check',
          mode: 'target_number',
          channels: { main: { diceExpr: '1d10' } },
          totalExpr: 'ch.main.sum + mod(effectiveAttr)',
          outcomes: [
            { id: 'pass', label: 'Pass', when: 'total >= dc' },
            { id: 'fail', label: 'Fail', when: 'true', isFailure: true },
          ],
        },
      },
    },
    roles: {
      detective: {
        key: 'detective',
        label: 'Detective',
        defaultName: 'Marlowe',
        appearance: { prose: 'wearing a trenchcoat', imageTags: 'trenchcoat', slot: 'outerwear', priority: 50 },
        hooks: [],
      },
    },
    anatomy: {
      mainHpResourceKey: 'vitality',
      biometrics: [],
      zones: {
        left_arm: { key: 'left_arm', label: 'Left Arm' },
      },
    },
    companionSync: { castDefaultRole: 'detective', timeTickOnWthMinutes: false },
    context: { boxPrefix: '[Noir:', maxAnChars: 800, maxMemoryChars: 1200 },
    appearanceConfig: { imageTagsLabel: 'NoirGen' },
    ui: {
      statusBadges: [
        { id: 'b1', when: 'true', labelExpr: "'Badge 1'", tone: 'info' },
        { id: 'b2', when: 'true', labelExpr: "'Badge 2'", tone: 'info' },
        { id: 'b3', when: 'true', labelExpr: "'Badge 3'", tone: 'info' },
      ],
      actionGroups: [
        { id: 'g1', label: 'Group 1', buttons: [{ label: 'Act 1', command: '/roll' }] },
        { id: 'g2', label: 'Group 2', buttons: [{ label: 'Act 2', command: '/roll' }] },
      ],
      nodeBudget: { maxBadges: 1, maxActionGroups: 1 },
      hudSections: [
        { id: 's_b', kind: 'status_badges' },
        { id: 's_a', kind: 'action_groups' },
        { id: 's_z', kind: 'body_zones', label: 'Injuries' },
      ],
    },
  };

  const compiled = compileRuleset(minimalManifest);
  const store = createInitialStore(compiled);
  const actor = store.actors[store.activeActorId];

  // Role defaultName and role-based actorId (not 'Adventurer' / 'pc_1')
  assert.equal(actor.role, 'detective');
  assert.equal(actor.name, 'Marlowe');
  assert.equal(store.activeActorId, 'detective_1');

  // Empty capabilities when equipment.capabilities is omitted
  const computed = getActorComputed(compiled, store, actor.id);
  assert.equal(computed.capabilities.size, 0);

  // autoStopGuard uses only \n${boxPrefix} when autoStopMarkers is omitted
  const guard = createAutoStopGuard(compiled);
  assert.equal(guard.inspect('Line\n[Noir: alert]'), true);
  assert.equal(guard.inspect('Line\n[Ding!'), false);
  assert.equal(guard.inspect('Line\n[Level Up'), false);
  assert.equal(guard.inspect('Line\n[Status:'), false);

  // 'stress' without isDamagePool: true does NOT record damagedBy
  applyResourceDelta(compiled, store, { targetId: actor.id, resource: 'stress', delta: 3, causedBy: 'thug_1' });
  assert.equal(actor.flags.damagedBy, undefined);

  // companionSync.timeTickOnWthMinutes: false updates timeMinutes without ticking timedEffects
  actor.timedEffects = [{ id: 't1', label: 'Smoke', remainingMinutes: 10, appliedAtMinutes: 0 }];
  handleCompanionMessage(compiled, store, { channel: 'WTH_STATE_SYNC', payload: { timeMinutes: 15 } });
  assert.equal(store.world.timeMinutes, 15);
  assert.equal(actor.timedEffects[0].remainingMinutes, 10);

  // anatomy.mainHpResourceKey + zones[k].label in both playTab & bodyTab
  actor.bodyPartHp = { left_arm: 4 };
  const playText = collectText(renderPlayTab(compiled, store, {})).join(' | ');
  const bodyText = collectText(renderBodyTab(compiled, store, {})).join(' | ');
  assert.ok(playText.includes('Left Arm: 4 Vitality'), `Expected zone/resource labels in playTab: ${playText}`);
  assert.ok(bodyText.includes('Left Arm: 4 Vitality'), `Expected zone/resource labels in bodyTab: ${bodyText}`);

  // ui.nodeBudget.maxBadges and maxActionGroups respected in playTab
  assert.ok(playText.includes('Badge 1'));
  assert.ok(!playText.includes('Badge 2'));
  assert.ok(playText.includes('Group 1'));
  assert.ok(!playText.includes('Group 2'));

  // appearanceConfig.imageTagsLabel used in /appearance
  const appRes = await runSlashCommand(compiled, store, '/appearance');
  assert.ok(appRes.message.includes('NoirGen Tags:'), appRes.message);

  // Unconfigured /raise, /sacrifice, and /item roll cleanly reject
  assert.equal((await runSlashCommand(compiled, store, '/raise GRIT')).ok, false);
  assert.equal((await runSlashCommand(compiled, store, '/sacrifice GRIT')).ok, false);
  assert.equal((await runSlashCommand(compiled, store, '/item roll')).ok, false);
});
