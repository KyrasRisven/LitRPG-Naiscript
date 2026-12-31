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

test('Phase 2 schema v13 generalization: custom slots, skipPenaltyWhen, resourceCapExpr, calendar, weatherTables, moduleFlag, curse proseCue, rollBuilder labels, cliAliases', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { computeSlotGroupPenalties } = await loadSrc('engine/bodyGear.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');
  const { advanceTimeMinutes, rollWorldWeather } = await loadSrc('engine/timeAndSafety.ts');
  const { getEffectiveChecks } = await loadSrc('manifest/rolesClasses.ts');
  const { projectStorytellerView } = await loadSrc('narrative/spoilerFirewall.ts');
  const { renderRollTab } = await loadSrc('ui/tabs/rollTab.ts');
  const { renderPlayTab } = await loadSrc('ui/tabs/playTab.ts');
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
    }
    return out;
  };

  const scifi = {
    schemaVersion: 13,
    id: 'scifi_general',
    name: 'Sci-Fi General',
    version: '1.0.0',
    description: 'Tests Phase 2 generalized schema fields.',
    lorebookModeDefault: 'overwrite',
    modules: { sanity_checks: false },
    attributes: [{ key: 'TECH', label: 'Tech', min: 1, max: 10, defaultValue: 5, modExpr: 'val' }],
    skills: {
      defaultCheckId: 'task',
      defaultStartingPts: 3,
      skills: { hacking: { key: 'hacking', label: 'Hacking', relatedAttrs: [{ attr: 'TECH' }], attrCombine: 'sum' } },
    },
    derivedStats: [],
    resources: [
      { key: 'heat', label: 'Heat', kind: 'pool', direction: 'accumulate', min: 0, maxExpr: '50', startExpr: '0', isDamagePool: true },
      { key: 'credits', label: 'Credits', kind: 'currency', direction: 'deplete', min: 0, maxExpr: null, startExpr: '50' },
    ],
    resolution: {
      defaultCheckId: 'task',
      defaultDc: 6,
      checks: {
        task: {
          id: 'task',
          label: 'Task',
          mode: 'target_number',
          channels: { main: { diceExpr: '1d10' } },
          totalExpr: 'ch.main.sum',
          outcomes: [{ id: 'pass', label: 'Pass', when: 'total >= dc' }, { id: 'fail', label: 'Fail', when: 'true', isFailure: true }],
        },
        panic: {
          id: 'panic',
          label: 'Panic',
          moduleFlag: 'sanity_checks',
          mode: 'target_number',
          channels: { main: { diceExpr: '1d10' } },
          totalExpr: 'ch.main.sum',
        },
      },
    },
    roles: {
      pilot: {
        key: 'pilot',
        label: 'Pilot',
        defaultName: 'Nova',
        defaultPlayerControlled: true,
        hooks: [],
      },
    },
    items: {
      heat_sink: {
        key: 'heat_sink',
        name: 'Heat Sink',
        kind: 'equipment',
        alwaysActive: true,
        summary: 'Caps heat at 10',
        resourceCapExpr: { heat: '10' },
        damagePoolGainMod: 1,
        immuneSlotGroupIds: ['eva_suit'],
      },
      cursed_chip: {
        key: 'cursed_chip',
        name: 'Cursed Chip',
        kind: 'curse',
        summary: 'Locked neural chip',
        curse: {
          bindOnEquip: true,
          removalRules: [{ kind: 'item', tagOrExpr: 'purge_key', proseCue: 'unplug at a cleanroom dock' }],
        },
      },
    },
    equipment: {
      defaultLayerId: 'chassis',
      slotGroups: [
        {
          id: 'eva_suit',
          label: 'EVA Suit',
          penaltiesApplyTo: 'resultMod',
          clothingStateEnabled: false,
          slots: [
            { key: 'helmet', label: 'Helmet', missingPenalty: -2 },
            { key: 'visor', label: 'Visor', missingPenalty: -1, skipPenaltyWhen: 'flags.visorRetracted == true' },
          ],
        },
      ],
    },
    appearanceConfig: {
      slots: [
        { id: 'mech_chassis', order: 255, exclusive: true, occlusionDepth: 2, occludes: ['skin'] },
      ],
      garmentStateFallbacks: {
        disheveled: { proseSuffix: ' (scuffed)', imageTagsSuffix: ', scuffed' },
      },
    },
    tables: {
      wx_calm: { id: 'wx_calm', label: 'Calm', kind: 'list_1d', rollTabPriority: 5, entries: [{ range: '1-100', label: 'Clear Orbit' }] },
      wx_storm: { id: 'wx_storm', label: 'Storm', kind: 'list_1d', rollTabPriority: 1, entries: [{ range: '1-100', label: 'Solar Flare' }] },
      axis_chassis: {
        id: 'axis_chassis',
        label: 'Chassis',
        kind: 'list_1d',
        entries: [{ range: '1', label: 'Heavy', values: { key: 'heavy' } }],
      },
    },
    stage: {
      label: 'Orbital Rig',
      fields: [],
      weatherTables: { calm: 'wx_calm', storm: 'wx_storm' },
      calendar: { minutesPerHour: 60, hoursPerDay: 10, daysPerMonth: 2, monthsPerYear: 10 },
      initialWorld: { timeMinutes: 120, day: 1, month: 1, weather: 'Nominal' },
    },
    actorGenerator: {
      enabled: true,
      defaultRole: 'pilot',
      axes: [
        { key: 'chassis', label: 'Chassis', tableId: 'axis_chassis', cliAliases: ['frame'], effects: { flagKeys: ['chassisTag'] } },
      ],
    },
    ui: {
      rollBuilder: {
        showAttrPicker: true,
        showDcPicker: true,
        dcLabel: 'TN',
        dcPresets: [4, 6, 8],
        showBoostToggle: true,
        boostSpendId: 'none',
        boostCommand: '/boost attr',
        boostLabel: 'Overclock',
      },
      hudSections: [
        { id: 's_inv', label: 'Cargo', kind: 'inventory' },
      ],
    },
    companionSync: { castDefaultRole: 'pilot', timeTickOnWthMinutes: true },
    context: { boxPrefix: '[Rig:' },
  };

  const valRes = validateManifest(scifi);
  assert.equal(valRes.ok, true, `Validation failed: ${valRes.errors.join('; ')}`);

  const compiled = compileRuleset(scifi);
  const store = createInitialStore(compiled);
  const actor = store.actors[store.activeActorId];

  // Initial world from stage.initialWorld
  assert.equal(store.world.timeMinutes, 120);
  assert.equal(store.world.weather, 'Nominal');

  // Custom calendar wraps day & month (10h day, 2-day month = 1200m/month)
  advanceTimeMinutes(compiled, store, 1200);
  assert.equal(store.world.month, 2);

  // stage.weatherTables supports arbitrary mode keys
  const wCalm = await rollWorldWeather(compiled, store, { mode: 'calm' });
  const wStorm = await rollWorldWeather(compiled, store, { mode: 'storm' });
  assert.equal(wCalm.weather, 'Clear Orbit');
  assert.equal(wStorm.weather, 'Solar Flare');

  // CheckDef.moduleFlag gates panic check via manifest.modules
  const effChecks = getEffectiveChecks(compiled, actor).map((c) => c.id);
  assert.ok(effChecks.includes('task'));
  assert.ok(!effChecks.includes('panic'));

  // Custom appearanceConfig.slots renders cleanly
  actor.profileMods = { appearanceEntries: [{ slot: 'mech_chassis', prose: 'titanium frame', imageTags: 'mecha', priority: 50 }] };
  const app = buildCharacterAppearance(compiled, store);
  assert.ok(app.prose.includes('titanium frame'));
  assert.ok(app.imageTags.includes('mecha'));

  // slot.skipPenaltyWhen & immuneSlotGroupIds
  actor.flags.visorRetracted = true;
  let pen = computeSlotGroupPenalties(compiled, store, actor.id);
  assert.equal(pen.resultMod, -2); // helmet missing (-2), visor skipped
  actor.inventory.push({ key: 'heat_sink', name: 'Heat Sink', equipped: false }); // alwaysActive: true
  pen = computeSlotGroupPenalties(compiled, store, actor.id);
  assert.equal(pen.resultMod, 0); // immuneSlotGroupIds: ['eva_suit']

  // ItemDef.resourceCapExpr caps heat at 10 (alwaysActive)
  applyResourceDelta(compiled, store, { targetId: actor.id, resource: 'heat', delta: 30 });
  assert.equal(actor.res.heat, 10);

  // CurseDef.removalRules[].proseCue surfaces in Spoiler Firewall when known
  actor.inventory.push({
    key: 'cursed_chip',
    name: 'Cursed Chip',
    equipped: true,
    curse: scifi.items.cursed_chip.curse,
  });
  actor.knownCurseRemovals.push('cursed_chip');
  const view = projectStorytellerView(compiled, store);
  assert.ok(view.activeConstraints.some((c) => c.text.includes('unplug at a cleanroom dock')));

  // rollBuilder.dcLabel, boostLabel, & TableDef.rollTabPriority
  const rollText = collectText(renderRollTab(compiled, store, {})).join(' | ');
  assert.ok(rollText.includes('TN4'));
  assert.ok(rollText.includes('Overclock'));
  assert.ok(rollText.indexOf('Roll Storm') < rollText.indexOf('Roll Calm'));

  // hudSections 'inventory' renders cleanly without duplication
  const playText = collectText(renderPlayTab(compiled, store, {})).join(' | ');
  assert.equal((playText.match(/Inventory/g) || []).length, 1);

  // ActorGeneratorAxisDef.cliAliases works in /npc gen
  const genRes = await runSlashCommand(compiled, store, '/npc gen pilot frame=heavy');
  assert.equal(genRes.ok, true, genRes.message);
  assert.equal(store.actors[store.activeActorId].flags.chassisTag, undefined);
  assert.equal(store.actors[store.activeActorId].playerControlled, true); // defaultPlayerControlled: true
});

test('Phase 3 empty shell: boots cleanly without built-in D&D 5.5 and respects defaultManifestId', async () => {
  const { EMPTY_SHELL_MANIFEST } = await loadSrc('presets/emptyShell.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } = await import('./helpers/mockApi.mjs');

  const val = validateManifest(EMPTY_SHELL_MANIFEST);
  assert.equal(val.ok, true, `EMPTY_SHELL_MANIFEST errors: ${val.errors.join('; ')}`);
  assert.equal(val.warnings.length, 0, `EMPTY_SHELL_MANIFEST warnings: ${val.warnings.join('; ')}`);

  // Boots onto neutral unloaded shell on System tab without touching Memory/AN
  const mock = createMockApi({ memory: 'User memory.', an: 'User AN.' });
  const host = await registerInterpreterHost(mock.api);
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();
  assert.equal(compiled.id, 'unloaded');
  assert.equal(store.ui.activeTab, 'system');
  assert.equal(mock.state.memory, 'User memory.');
  assert.equal(mock.state.an, 'User AN.');
  const lastExt = mock.state.uiUpdates[mock.state.uiUpdates.length - 1];
  assert.ok(Array.isArray(lastExt) && lastExt.length >= 2);
  const nodes = collectUiNodes(lastExt[0]);
  assert.ok(nodes.length <= 120);
  for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(nodes.some((n) => typeof n.text === 'string' && n.text.includes('Import a Ruleset Manifest')));

  // loadManifestFromLorebook honors opts.defaultManifestId and first registry entry, never hardcoding dnd55_srd
  const customA = { ...structuredClone(EMPTY_SHELL_MANIFEST), id: 'custom_a', name: 'Custom A' };
  const fakeDnd = { ...structuredClone(EMPTY_SHELL_MANIFEST), id: 'dnd55_srd', name: 'Fake DnD' };
  const resFirst = await loadManifestFromLorebook(createMockApi().api, { custom_a: customA, dnd55_srd: fakeDnd });
  assert.equal(resFirst.compiled.id, 'custom_a');
  const resExplicit = await loadManifestFromLorebook(
    createMockApi().api,
    { custom_a: customA, dnd55_srd: fakeDnd },
    { defaultManifestId: 'dnd55_srd' }
  );
  assert.equal(resExplicit.compiled.id, 'dnd55_srd');
});
