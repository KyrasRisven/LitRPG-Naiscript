import test from 'node:test';
import assert from 'node:assert/strict';

import { MANIFEST_SCHEMA_VERSION } from '../src/core/limits.ts';
import { createRng } from '../src/core/rng.ts';
import { compileRuleset } from '../src/manifest/compiler.ts';
import { validateManifest } from '../src/manifest/validator.ts';
import { getEffectiveChecks } from '../src/manifest/rolesClasses.ts';
import {
  createInitialStore,
  createInitialActor,
  serializeStoreForStorage,
  deserializeStoreFromStorage,
} from '../src/state/store.ts';
import { getActorComputed } from '../src/state/cache.ts';
import { pushSnapshot, undoSnapshot } from '../src/state/snapshots.ts';
import { evalExpr, evalExprBounds, rollDiceChannel } from '../src/expr/evaluator.ts';
import { executeHookActions } from '../src/engine/hooks.ts';
import { applyChargenStep } from '../src/engine/chargen.ts';
import { buildMemoryBlock } from '../src/narrative/contextBuilder.ts';
import {
  buildObserverPrompt,
  parseAndClampObserverJson,
  applyObserverResult,
} from '../src/narrative/observer.ts';
import { renderPlayTab } from '../src/ui/tabs/playTab.ts';
import { renderBodyTab } from '../src/ui/tabs/bodyTab.ts';
import { renderRollTab } from '../src/ui/tabs/rollTab.ts';
import { renderSystemTab } from '../src/ui/tabs/systemTab.ts';
import { renderBottomBar } from '../src/ui/headerAndBar.ts';
import { runSlashCommand } from '../src/ui/dispatcher.ts';
import { MAID_MANIFEST as maidFixture, DND55_MANIFEST as dndFixture } from './helpers/fixtures.mjs';

function createActor(compiled, store, { id, name, role }) {
  const actor = createInitialActor(compiled, id, name, { role });
  store.actors[id] = actor;
  if (!store.actors[store.activeActorId] || Object.keys(store.actors).length === 1) {
    store.activeActorId = id;
  }
  return actor;
}

function makeRngSequence(rolls) {
  let i = 0;
  return {
    rollDie(sides) {
      const v = i < rolls.length ? rolls[i++] : 1;
      return Math.max(1, Math.min(sides, v));
    },
    next() {
      return 0.5;
    },
  };
}

function collectText(node, out = []) {
  if (!node) return out;
  if (typeof node === 'string') {
    out.push(node);
    return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectText(item, out);
    return out;
  }
  if (typeof node === 'object') {
    if (typeof node.text === 'string') out.push(node.text);
    if (typeof node.label === 'string') out.push(node.label);
    if (Array.isArray(node.content)) collectText(node.content, out);
    if (Array.isArray(node.children)) collectText(node.children, out);
  }
  return out;
}

test('validator accepts v1 with compatibility warning, current version cleanly, and rejects out-of-range', () => {
  const v1 = { ...structuredClone(maidFixture), schemaVersion: 1 };
  const r1 = validateManifest(v1);
  assert.equal(r1.ok, true, r1.errors.join('; '));
  assert.ok(r1.warnings.some((w) => w.includes('older schemaVersion 1')));

  const vCur = { ...structuredClone(maidFixture), schemaVersion: MANIFEST_SCHEMA_VERSION };
  const rCur = validateManifest(vCur);
  assert.equal(rCur.ok, true, rCur.errors.join('; '));
  assert.ok(!rCur.warnings.some((w) => w.includes('older schemaVersion')));

  for (const bad of [0, MANIFEST_SCHEMA_VERSION + 1, 1.5]) {
    const rBad = validateManifest({ ...structuredClone(maidFixture), schemaVersion: bad });
    assert.equal(rBad.ok, false);
    assert.ok(rBad.errors.some((e) => e.includes('Unsupported schemaVersion')));
  }
});

test('store deserialize restores itemCharges, itemCooldowns, shields, and mirrorTargets', () => {
  const compiled = compileRuleset(structuredClone(maidFixture));
  const store = createInitialStore(compiled);
  const actor = createActor(compiled, store, { id: 'a1', name: 'Mina', role: 'maid' });
  actor.itemCharges = { Wand: 3 };
  actor.itemCooldowns = { Heal: 2 };
  actor.shields = [{ id: 's1', amount: 5, resource: 'hp' }];
  actor.mirrorTargets = [{ resource: 'stress', targetId: 'other', sourceKey: 'bond' }];

  const raw = serializeStoreForStorage(store);
  const restored = deserializeStoreFromStorage(compiled, raw);
  assert.ok(restored);
  assert.deepEqual(restored.actors.a1.itemCharges, { Wand: 3 });
  assert.deepEqual(restored.actors.a1.itemCooldowns, { Heal: 2 });
  assert.deepEqual(restored.actors.a1.shields, [{ id: 's1', amount: 5, resource: 'hp' }]);
  assert.deepEqual(restored.actors.a1.mirrorTargets, [
    { resource: 'stress', targetId: 'other', sourceKey: 'bond' },
  ]);
});

test('undoSnapshot restores store.turns', () => {
  const compiled = compileRuleset(structuredClone(maidFixture));
  const store = createInitialStore(compiled);
  createActor(compiled, store, { id: 'a1', name: 'Alice', role: 'maid' });
  createActor(compiled, store, { id: 'a2', name: 'Bob', role: 'maid' });
  store.turns = {
    active: true,
    round: 1,
    index: 0,
    order: [{ actorId: 'a1', init: 10 }, { actorId: 'a2', init: 5 }],
    mode: 'round_robin',
  };
  pushSnapshot(store);

  store.turns.round = 2;
  store.turns.index = 1;
  assert.equal(undoSnapshot(store), true);
  assert.equal(store.turns.round, 1);
  assert.equal(store.turns.index, 0);
});

test('explode_wrap actually explodes attrDie and dice, rollDiceChannel preserves rolls, attrDieSizes populates', () => {
  // attrDie('str')! with die_step size 6: roll 6, then 6, then 3 -> 15
  const rng1 = makeRngSequence([6, 6, 3]);
  const res = evalExpr("attrDie('str')!", { attrDieSizes: { str: 6 } }, { rng: rng1 });
  assert.equal(res.value, 15);

  const rng2 = makeRngSequence([6, 4]);
  const ch = rollDiceChannel("attrDie('str')!", { attrDieSizes: { str: 6 } }, rng2);
  assert.equal(ch.sum, 10);
  assert.deepEqual(ch.rolls, [6, 4]);

  const b = evalExprBounds("attrDie('str')!", { attrDieSizes: { str: 6 } });
  assert.equal(b.min, 1);
  assert.ok(b.max > 6);
  assert.equal(b.hasDice, true);

  // Verify attrDieSizes populated on getActorComputed for die_step attribute
  const manifest = structuredClone(dndFixture);
  manifest.attributes[0].valueType = 'die_step';
  manifest.attributes[0].steps = [4, 6, 8, 10, 12];
  manifest.attributes[0].defaultValue = 8;
  manifest.attributes[0].min = 4;
  manifest.attributes[0].max = 12;
  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled);
  const actor = createActor(compiled, store, { id: 'h1', name: 'Hero', role: 'pc' });
  actor.attr[manifest.attributes[0].key] = 8;
  const comp = getActorComputed(compiled, store, 'h1');
  assert.equal(comp.attrDieSizes?.[manifest.attributes[0].key], 8);
});

test('loop_age_years records rolled labels in actor.flags.ageEvents and runs entry effects', async () => {
  const manifest = structuredClone(maidFixture);
  manifest.tables = {
    ...(manifest.tables || {}),
    life_events: {
      id: 'life_events',
      label: 'Life Events',
      dice: '1d2',
      entries: [
        {
          range: '1-2',
          label: 'Studied abroad',
          effects: [{ op: 'set_flag', target: 'self', key: 'abroad', value: true }],
        },
      ],
    },
  };
  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled);
  const actor = createActor(compiled, store, { id: 'a1', name: 'Rin', role: 'maid' });

  const step = {
    id: 'age_loop',
    label: 'Age Years',
    kind: 'loop_age_years',
    config: { years: 2, yearlyTableId: 'life_events' },
  };
  const res = await applyChargenStep(compiled, store, actor.id, step, { rng: createRng(1) });
  assert.deepEqual(actor.flags.ageEvents, ['Studied abroad', 'Studied abroad']);
  assert.equal(actor.flags.abroad, true);
  assert.ok(res.summary.includes('Studied abroad'));
});

test('executeHookActions passes deps.helpers into evalExpr and remove_restraint matches by zone', () => {
  const manifest = structuredClone(maidFixture);
  manifest.restraints = {
    enforceOuterLayerOcclusion: false,
    restraints: {
      wrist_cuffs: {
        zones: ['wrists', 'hands'],
        layerId: 'outer',
        tightness: 2,
        wear: 100,
        blocksCapabilities: ['hands'],
        escapeMethods: [],
      },
      ankle_chains: {
        zones: ['ankles'],
        layerId: 'outer',
        tightness: 2,
        wear: 100,
        blocksCapabilities: ['legs'],
        escapeMethods: [],
      },
    },
  };
  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled);
  const actor = createActor(compiled, store, { id: 'a1', name: 'Sora', role: 'maid' });
  actor.activeRestraints = [
    { key: 'wrist_cuffs', durability: 100, tightness: 2, progress: 0 },
    { key: 'ankle_chains', durability: 100, tightness: 2, progress: 0 },
  ];

  executeHookActions(
    compiled,
    store,
    [
      { op: 'set_flag', target: 'self', key: 'helperFlag', expr: 'myHelper(7)' },
      { op: 'remove_restraint', target: 'self', zoneOrKey: 'wrists' },
    ],
    { actor, self: actor },
    { helpers: { myHelper: (n) => n * 3 } }
  );

  assert.equal(actor.flags.helperFlag, 21);
  assert.deepEqual(
    actor.activeRestraints.map((r) => r.key),
    ['ankle_chains']
  );
});

test('observer extraJsonFields are prompted, coerced/defaulted, and persisted to store.world.vars.observerExtras', () => {
  const manifest = structuredClone(maidFixture);
  manifest.observer = {
    trackedResources: ['stress'],
    extraJsonFields: {
      moodScore: { type: 'number', default: 5, instruction: 'Scene tension 0-10' },
      flagTag: { type: 'string', default: 'calm', instruction: 'Short mood tag' },
      escalated: { type: 'boolean', default: false, instruction: 'True if combat started' },
      clues: { type: 'string[]', default: [], instruction: 'New clues found' },
    },
  };
  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled);
  createActor(compiled, store, { id: 'a1', name: 'Mina', role: 'maid' });

  const prompt = buildObserverPrompt(compiled, store, 'Prev', 'New');
  assert.ok(prompt.systemPrompt.includes('moodScore (number, default 5): Scene tension 0-10'));
  assert.ok(prompt.systemPrompt.includes('escalated (boolean, default false)'));

  const parsed = parseAndClampObserverJson(
    compiled,
    store,
    JSON.stringify({
      deltas: {},
      extras: {
        moodScore: '8',
        flagTag: 'tense',
        escalated: 'true',
        clues: 'not-an-array',
      },
    })
  );
  assert.equal(parsed.extras.moodScore, 8);
  assert.equal(parsed.extras.flagTag, 'tense');
  assert.equal(parsed.extras.escalated, true);
  assert.deepEqual(parsed.extras.clues, []);

  const applied = applyObserverResult(compiled, store, parsed);
  assert.deepEqual(store.world.vars.observerExtras, {
    moodScore: 8,
    flagTag: 'tense',
    escalated: true,
    clues: [],
  });
  assert.ok(applied.changes.some((c) => c.includes('extra moodScore=8')));
  assert.ok(applied.changes.some((c) => c.includes('extra escalated=true')));
});

test('module featureFlags gate checks, memory relationships, UI tabs, bottom bar, and dispatcher', async () => {
  const manifest = structuredClone(dndFixture);
  manifest.safetyOverride = { command: '/safeword', lines: ['no'], veils: ['fade'] };
  manifest.tracks = [{ key: 'doom', label: 'Doom Clock', segments: 4 }];
  manifest.decks = { fate: { id: 'fate', label: 'Fate Deck', cards: ['A', 'B'] } };
  manifest.restraints = { enforceOuterLayerOcclusion: false, restraints: {} };
  manifest.resolution.checks.death_save = {
    id: 'death_save',
    label: 'Death Save',
    mode: 'd20_dc',
    diceExpr: '1d20',
    outcomes: [{ id: 'pass', label: 'Pass', when: 'total >= 10' }],
  };
  manifest.ui = {
    ...(manifest.ui || {}),
    quickActions: [{ id: 'safe', label: 'Safe', targetKind: 'safety' }],
  };
  manifest.modules = {
    tracks: false,
    restraints: false,
    decks: false,
    safetyOverride: false,
    deathSaves: false,
    relationships: false,
    anatomy: false,
    hitLocations: false,
  };

  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled);
  const a1 = createActor(compiled, store, { id: 'a1', name: 'Hero', role: 'pc' });
  store.activeActorId = a1.id;
  createActor(compiled, store, { id: 'a2', name: 'Rival', role: 'pc' });
  store.relationships.push({ edgeType: 'trust', from: 'a1', to: 'a2', value: 5 });
  a1.bodyPartHp = { arm: 2 };

  // death_save filtered out
  assert.ok(!getEffectiveChecks(compiled, a1).some((c) => c.id === 'death_save'));

  // relationships filtered out from memory
  const mem = buildMemoryBlock(compiled, store);
  assert.ok(!mem.includes('trust'));

  // bodyTab hides RESTRAINTS and Body Zones
  const bodyText = collectText(renderBodyTab(compiled, store)).join(' ');
  assert.ok(!bodyText.includes('RESTRAINTS'));
  assert.ok(!bodyText.includes('Body Zones (damaged)'));

  // rollTab hides decks
  const rollText = collectText(renderRollTab(compiled, store)).join(' ');
  assert.ok(!rollText.includes('Draw Fate Deck'));

  // systemTab hides Safety box
  const sysText = collectText(renderSystemTab(compiled, store)).join(' ');
  assert.ok(!sysText.includes('Invoke /safeword'));

  // bottomBar hides safety quickAction
  const barText = collectText(renderBottomBar(compiled, store)).join(' ');
  assert.ok(!barText.includes('Safe'));

  // playTab hides tracks
  const playText = collectText(renderPlayTab(compiled, store)).join(' ');
  assert.ok(!playText.includes('Doom Clock'));

  // dispatcher ignores /safeword when disabled
  const cmdRes = await runSlashCommand(compiled, store, '/safeword');
  assert.equal(cmdRes.ok, false);
});

test('playTab renders all 8 additional hudSections kinds and honors keys and onlyWhenNonDefault', () => {
  const manifest = structuredClone(dndFixture);
  manifest.skills = {
    skills: {
      stealth: { key: 'stealth', label: 'Stealth', attr: 'dex' },
      arcana: { key: 'arcana', label: 'Arcana', attr: 'int' },
    },
  };
  manifest.decks = {
    tarot: { id: 'tarot', label: 'Tarot Deck', cards: ['Sun', 'Moon'] },
  };
  manifest.restraints = {
    enforceOuterLayerOcclusion: false,
    restraints: { rope: { zones: ['wrists'], layerId: 'outer', tightness: 1, wear: 50, blocksCapabilities: [], escapeMethods: [] } },
  };
  manifest.anatomy = { biometrics: [], zones: { legs: { key: 'legs', label: 'Legs' } } };
  manifest.conditions = {
    blinded: { key: 'blinded', label: 'Blinded' },
  };
  manifest.relationships = { edgeTypes: [{ key: 'rival', label: 'Rival' }] };
  manifest.ui = {
    ...(manifest.ui || {}),
    hudSections: [
      { id: 's_attr', label: 'My Attrs', kind: 'attributes', keys: ['STR'] },
      { id: 's_der', label: 'My Derived', kind: 'derived' },
      { id: 's_res', label: 'My Restraints', kind: 'restraints', onlyWhenNonDefault: true },
      { id: 's_bz', label: 'My Zones', kind: 'body_zones', onlyWhenNonDefault: true },
      { id: 's_sk', label: 'My Skills', kind: 'skills', onlyWhenNonDefault: true },
      { id: 's_dk', label: 'My Decks', kind: 'decks' },
      { id: 's_rel', label: 'My Rels', kind: 'relationships', onlyWhenNonDefault: true },
      { id: 's_cd', label: 'My Conds', kind: 'conditions', onlyWhenNonDefault: true },
    ],
  };

  const compiled = compileRuleset(manifest);
  const store = createInitialStore(compiled);
  const a1 = createActor(compiled, store, { id: 'a1', name: 'Hero', role: 'pc' });
  store.activeActorId = a1.id;
  createActor(compiled, store, { id: 'a2', name: 'Villain', role: 'pc' });
  store.decks.tarot = { drawPile: ['Sun', 'Moon'], discardPile: [] };

  // When default/empty, onlyWhenNonDefault sections stay hidden
  const emptyText = collectText(renderPlayTab(compiled, store)).join(' ');
  assert.ok(emptyText.includes('My Attrs'));
  assert.ok(emptyText.includes('My Derived'));
  assert.ok(emptyText.includes('My Decks'));
  assert.ok(!emptyText.includes('My Restraints'));
  assert.ok(!emptyText.includes('My Zones'));
  assert.ok(!emptyText.includes('My Skills'));
  assert.ok(!emptyText.includes('My Rels'));
  assert.ok(!emptyText.includes('My Conds'));

  // Populate all non-default sections
  a1.activeRestraints = [{ key: 'rope', durability: 50, tightness: 1, progress: 0 }];
  a1.bodyPartHp = { legs: 3 };
  a1.skillState = { stealth: { level: 2, marks: 0, trained: true } };
  a1.conditions = [{ key: 'blinded', remaining: 2 }];
  store.relationships.push({ edgeType: 'rival', from: 'a1', to: 'a2', value: 4 });

  const fullText = collectText(renderPlayTab(compiled, store)).join(' ');
  assert.ok(fullText.includes('My Restraints'));
  assert.ok(fullText.includes('rope'));
  assert.ok(fullText.includes('My Zones'));
  assert.ok(fullText.includes('legs: 3 HP'));
  assert.ok(fullText.includes('My Skills'));
  assert.ok(fullText.includes('Stealth: 2'));
  assert.ok(!fullText.includes('Arcana:'));
  assert.ok(fullText.includes('Tarot Deck (2)'));
  assert.ok(fullText.includes('My Rels'));
  assert.ok(fullText.includes('Villain · rival: 4'));
  assert.ok(fullText.includes('My Conds'));
  assert.ok(fullText.includes('blinded (2)'));
});
