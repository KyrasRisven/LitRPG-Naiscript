import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { DND55_MANIFEST as dndFixture } from './helpers/fixtures.mjs';

function makeTimerManifest(overrides = {}) {
  const base = structuredClone(dndFixture);
  return {
    ...base,
    id: 'item_timers_test',
    name: 'Item Timers Test',
    resources: [
      { key: 'hp', label: 'HP', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '20', startExpr: 'max' },
      { key: 'arousal', label: 'Arousal', kind: 'pool', direction: 'accumulate', min: 0, maxExpr: '100', startExpr: '0' },
    ],
    conditions: {
      ...(base.conditions || {}),
      glowing: {
        key: 'glowing',
        label: 'Glowing',
        tickIntervalExpr: '5',
        onTick: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '2' }],
      },
    },
    items: {
      vibrating_plug: {
        key: 'vibrating_plug',
        name: 'Enchanted Plug',
        kind: 'equipment',
        slot: 'intimate_rear',
        summary: 'A toggleable enchanted accessory.',
        appearance: { slot: 'intimate_rear', prose: 'tail plug', imageTags: 'butt plug' },
        modes: [
          {
            id: 'off',
            label: 'Off',
            onEnter: [{ op: 'set_flag', target: 'self', key: 'lastModeEnter', value: 'off' }],
            onExit: [{ op: 'set_flag', target: 'self', key: 'lastModeExit', value: 'off' }],
          },
          {
            id: 'high',
            label: 'High',
            dotResource: { resource: 'arousal', perMinute: 1, sourceTag: 'plug_buzz' },
            appearance: { slot: 'aura', prose: 'faint pink humming aura', imageTags: 'glowing, vibrating' },
            narrative: { exposeTo: 'an', proseCue: 'A steady hum vibrates from beneath.', modes: ['intimate'] },
            onEnter: [{ op: 'set_flag', target: 'self', key: 'lastModeEnter', value: 'high' }],
            onExit: [{ op: 'set_flag', target: 'self', key: 'lastModeExit', value: 'high' }],
          },
        ],
        timers: [
          {
            id: 'pulse',
            intervalMinutes: 10,
            repeating: true,
            activeModes: ['high'],
            actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '5' }],
          },
          {
            id: 'delayed_wake',
            delayMinutes: 15,
            repeating: false,
            actions: [
              { op: 'set_item_mode', target: 'self', itemKey: 'vibrating_plug', mode: 'high' },
              { op: 'prime_cue', textExpr: "'Plug activated automatically!'" },
            ],
          },
        ],
      },
    },
    sceneModes: {
      social: { label: 'Social' },
      intimate: { label: 'Intimate' },
    },
    defaultSceneMode: 'social',
    hooks: [
      ...(base.hooks || []),
      {
        id: 'per_actor_min_tick',
        trigger: 'onMinuteTick',
        when: 'actor != null && actor.id == "npc_1"',
        actions: [{ op: 'set_flag', target: 'self', key: 'npcTicked', value: true }],
      },
    ],
    ...overrides,
  };
}

test('validator checks ItemModeDef extensions and ItemTimerDef', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  assert.equal(validateManifest(makeTimerManifest()).ok, true);

  const bad = makeTimerManifest();
  bad.items.vibrating_plug.modes[1].dotResource = { resource: '', perMinute: 'fast' };
  bad.items.vibrating_plug.timers = [
    { id: 'broken_empty', actions: [] },
    { id: 'bad_mode_ref', intervalMinutes: 5, activeModes: ['turbo'], actions: [{ op: 'prime_cue', textExpr: "'hi'" }] },
  ];
  const rep = validateManifest(bad);
  assert.equal(rep.ok, false);
  assert.ok(rep.errors.some((e) => e.includes('dotResource.resource')));
  assert.ok(rep.errors.some((e) => e.includes('dotResource.perMinute')));
  assert.ok(rep.errors.some((e) => e.includes('broken_empty must define positive intervalMinutes')));
  assert.ok(rep.errors.some((e) => e.includes('broken_empty.actions')));
  assert.ok(rep.errors.some((e) => e.includes("activeModes references unknown mode 'turbo'")));
});

test('ItemModeDef fires onExit/onEnter, ticks dotResource, and updates appearance & AN cues', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { grantCatalogItem, setItemMode } = await loadSrc('engine/itemsFacilities.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { projectStorytellerView } = await loadSrc('narrative/spoilerFirewall.ts');

  const compiled = compileRuleset(makeTimerManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];
  grantCatalogItem(compiled, store, a.id, 'vibrating_plug', { autoEquip: true });

  // Mode 'off': no mode aura, no DoT, no AN cue
  let app = buildCharacterAppearance(compiled, store, { actorId: a.id });
  assert.ok(!app.prose.includes('faint pink humming aura'));
  advanceTimeMinutes(compiled, store, 5);
  assert.equal(a.res.arousal, 0);

  // Switch off -> high
  const r = setItemMode(compiled, store, a.id, 'vibrating_plug', 'high');
  assert.equal(r.ok, true);
  assert.equal(a.flags.lastModeExit, 'off');
  assert.equal(a.flags.lastModeEnter, 'high');

  app = buildCharacterAppearance(compiled, store, { actorId: a.id });
  assert.ok(app.prose.includes('faint pink humming aura'));
  assert.ok(app.imageTags.includes('vibrating'));

  // Narrative cue filtered by scene mode
  assert.ok(!projectStorytellerView(compiled, store).activeConstraints.some((c) => c.text.includes('steady hum')));
  setSceneMode(compiled, store, 'intimate');
  assert.ok(projectStorytellerView(compiled, store).activeConstraints.some((c) => c.text.includes('steady hum')));

  // Mode DoT ticks +1/min (5 min = +5 arousal; pulse timer not yet at 10m)
  advanceTimeMinutes(compiled, store, 5);
  assert.equal(a.res.arousal, 5);
});

test('ItemTimerDef one-shot delay triggers set_item_mode, repeating timer respects activeModes & persists', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, serializeStoreForStorage, deserializeStoreFromStorage } = await loadSrc('state/store.ts');
  const { grantCatalogItem } = await loadSrc('engine/itemsFacilities.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');

  const compiled = compileRuleset(makeTimerManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];
  grantCatalogItem(compiled, store, a.id, 'vibrating_plug', { autoEquip: true });

  // At t=10: still 'off', so pulse timer paused and delayed_wake not yet due
  advanceTimeMinutes(compiled, store, 10);
  assert.equal(a.itemModes?.vibrating_plug || 'off', 'off');
  assert.equal(a.res.arousal, 0);

  // At t=15: delayed_wake fires once -> switches plug to 'high' and sets primedCue
  advanceTimeMinutes(compiled, store, 5);
  assert.equal(a.itemModes.vibrating_plug, 'high');
  assert.equal(a.itemTimers['vibrating_plug:delayed_wake'], -1);
  assert.equal(store.ui.primedCue, 'Plug activated automatically!');

  // Persist & reload mid-timer
  const restored = deserializeStoreFromStorage(compiled, serializeStoreForStorage(store));
  const ra = restored.actors[restored.activeActorId];
  assert.equal(ra.itemTimers['vibrating_plug:delayed_wake'], -1);
  assert.equal(ra.itemModes.vibrating_plug, 'high');

  // Advance 10 more minutes (t=25): DoT (+10) + pulse (+5) = +15 arousal
  advanceTimeMinutes(compiled, restored, 10);
  assert.equal(ra.res.arousal, 15);
  assert.equal(ra.itemTimers['vibrating_plug:delayed_wake'], -1, 'One-shot must not re-fire');
});

test('ConditionDef.onTick, CurseDef.onTick, and per-actor onMinuteTick fire for all actors', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { advanceTimeMinutes } = await loadSrc('engine/timeAndSafety.ts');

  const compiled = compileRuleset(makeTimerManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];
  a.conditions.push({ key: 'glowing', unit: 'permanent' });
  a.inventory.push({
    key: 'cursed_ring',
    name: 'Cursed Ring',
    equipped: true,
    curse: {
      bindOnEquip: true,
      removalRules: [],
      tickIntervalExpr: '5',
      onTick: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '3' }],
    },
  });

  const npc = createInitialActor(compiled, 'npc_1', 'Lyra', { role: compiled.manifest.companionSync.castDefaultRole });
  store.actors[npc.id] = npc;

  // Advance 10 minutes: glowing fires twice (+4), cursed_ring fires twice (+6) = +10 arousal
  advanceTimeMinutes(compiled, store, 10);
  assert.equal(a.res.arousal, 10);
  assert.equal(npc.flags.npcTicked, true, 'Non-active actor must receive onMinuteTick');
});

test('ItemDef and ItemModeDef blocksCapabilities remove capabilities and respect trait bypassCapabilities', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { grantCatalogItem, setItemMode } = await loadSrc('engine/itemsFacilities.ts');

  const manifest = makeTimerManifest({
    equipment: {
      slotGroups: [],
      capabilities: ['fine_manipulation', 'weapon_use', 'speech', 'sight'],
    },
    traits: [
      {
        key: 'keen_touch',
        name: 'Keen Touch',
        category: 'physical',
        summary: 'Retains fine manipulation despite bulky gear.',
        bypassCapabilities: ['fine_manipulation'],
      },
    ],
    items: {
      hoof_mittens: {
        key: 'hoof_mittens',
        name: 'Hoof Mittens',
        kind: 'equipment',
        slot: 'hands',
        summary: 'Padded mittens that restrict fingers and weapons.',
        blocksCapabilities: ['fine_manipulation', 'weapon_use'],
      },
      leather_hood: {
        key: 'leather_hood',
        name: 'Leather Hood',
        kind: 'equipment',
        slot: 'hood',
        summary: 'A hood with a toggleable blindfold flap.',
        modes: [
          { id: 'open', label: 'Open' },
          { id: 'blindfolded', label: 'Blindfolded', blocksCapabilities: ['sight'] },
        ],
      },
    },
  });

  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];

  // 1. Before equipping: all capabilities present
  let caps = getActorComputed(compiled, store, a.id).capabilities;
  assert.equal(caps.has('fine_manipulation'), true);
  assert.equal(caps.has('weapon_use'), true);
  assert.equal(caps.has('speech'), true);
  assert.equal(caps.has('sight'), true);

  // 2. Equip hoof_mittens: blocks fine_manipulation and weapon_use; keeps speech and sight
  grantCatalogItem(compiled, store, a.id, 'hoof_mittens', { autoEquip: true });
  caps = getActorComputed(compiled, store, a.id).capabilities;
  assert.equal(caps.has('fine_manipulation'), false);
  assert.equal(caps.has('weapon_use'), false);
  assert.equal(caps.has('speech'), true);
  assert.equal(caps.has('sight'), true);

  // 3. Trait bypassCapabilities restores fine_manipulation while weapon_use remains blocked
  a.traits.push('keen_touch');
  store.stateRev++;
  caps = getActorComputed(compiled, store, a.id).capabilities;
  assert.equal(caps.has('fine_manipulation'), true);
  assert.equal(caps.has('weapon_use'), false);

  // 4. Equip leather_hood in default 'open' mode: sight remains present
  grantCatalogItem(compiled, store, a.id, 'leather_hood', { autoEquip: true });
  caps = getActorComputed(compiled, store, a.id).capabilities;
  assert.equal(caps.has('sight'), true);

  // Switch leather_hood to 'blindfolded': sight is removed
  const res = setItemMode(compiled, store, a.id, 'leather_hood', 'blindfolded');
  assert.equal(res.ok, true);
  caps = getActorComputed(compiled, store, a.id).capabilities;
  assert.equal(caps.has('sight'), false);

  // Switch leather_hood back to 'open': sight is restored
  setItemMode(compiled, store, a.id, 'leather_hood', 'open');
  caps = getActorComputed(compiled, store, a.id).capabilities;
  assert.equal(caps.has('sight'), true);

  // 5. Unequip hoof_mittens: weapon_use is restored
  const mitts = a.inventory.find((i) => i.key === 'hoof_mittens');
  mitts.equipped = false;
  store.stateRev++;
  caps = getActorComputed(compiled, store, a.id).capabilities;
  assert.equal(caps.has('weapon_use'), true);
});
