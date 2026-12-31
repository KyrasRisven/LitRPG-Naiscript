import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');
const DND_LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');

test('chargen: Maid RPG generates Maid, Butler, Master, and Apprentice Maid accurately', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runChargen } = await loadSrc('engine/chargen.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);

  // Maid
  const maidStore = createInitialStore(loaded.compiled, { actorName: 'Sakuya' });
  await runChargen(loaded.compiled, maidStore, maidStore.activeActorId, { role: 'maid', rng: createRng(101) });
  const maid = maidStore.actors[maidStore.activeActorId];
  assert.equal(maid.role, 'maid');
  assert.equal(maid.archetypes.length, 2);
  assert.equal(maid.flags.colors.length, 4);
  assert.ok(maid.traits.length >= 1 && maid.traits.length <= 2);
  assert.ok(maid.flags.age >= 16 && maid.flags.age <= 26);
  assert.ok(maid.flags.roots);
  assert.ok(maid.flags.stressExplosion);
  assert.ok(maid.flags.powers.length >= 1 && maid.flags.powers.length <= 2);
  assert.equal(maid.flags.weapons.length, 1);
  assert.equal(maid.inventory.length, 7);
  assert.ok(maid.inventory.some((i) => i.key === 'costume_change_kit'));
  assert.equal(maid.res.stress, 0);
  assert.equal(maid.resMax.stress, maid.attr.Will * 10);
  assert.equal(maid.res.favor, maid.attr.Affection * 2);
  assert.equal(maid.flags.chargenComplete, true);
  for (const k of ['Athletics', 'Affection', 'Skill', 'Cunning', 'Luck', 'Will']) {
    assert.ok(maid.attr[k] >= 0, `Maid attr ${k} must be >= 0`);
  }

  // Butler
  const butlerStore = createInitialStore(loaded.compiled, { actorName: 'Sebastian' });
  await runChargen(loaded.compiled, butlerStore, butlerStore.activeActorId, { role: 'butler', rng: createRng(202) });
  const butler = butlerStore.actors[butlerStore.activeActorId];
  assert.equal(butler.role, 'butler');
  assert.equal(butler.archetypes.length, 2);
  assert.equal(butler.flags.powers.length, 2);
  assert.equal(butler.flags.weapons.length, 2);
  assert.equal(butler.flags.stressExplosion, undefined);
  assert.ok(butler.inventory.some((i) => i.key === 'butler_suit'));

  // Master
  const masterStore = createInitialStore(loaded.compiled, { actorName: 'Kamiya' });
  await runChargen(loaded.compiled, masterStore, masterStore.activeActorId, { role: 'master', rng: createRng(303) });
  const master = masterStore.actors[masterStore.activeActorId];
  assert.equal(master.role, 'master');
  assert.equal(master.attr.Will, 2);
  assert.equal(master.resMax.stress, 20);
  assert.equal(master.res.powerSources, 2);
  assert.equal(master.flags.roots, undefined);
  assert.equal(master.flags.weapons, undefined);

  // Apprentice Maid
  const appStore = createInitialStore(loaded.compiled, { actorName: 'Mina' });
  await runChargen(loaded.compiled, appStore, appStore.activeActorId, { role: 'apprentice_maid', rng: createRng(404) });
  const app = appStore.actors[appStore.activeActorId];
  assert.equal(app.role, 'apprentice_maid');
  assert.equal(app.archetypes.length, 1);
  assert.ok(['Lolita', 'Pure', 'Heroine'].includes(app.archetypes[0]));
  assert.equal(app.flags.powers, undefined);
});

test('chargen: D&D 5.5 SRD supports standard array, 4d6kh3, point buy, caster spells, and gear', async () => {
  const lb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runChargen } = await loadSrc('engine/chargen.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);

  // Wizard with standard_array
  const wizStore = createInitialStore(loaded.compiled, { actorName: 'Lyra' });
  await runChargen(loaded.compiled, wizStore, wizStore.activeActorId, {
    choices: { class: 'Wizard', abilities: 'standard_array', background: 'Sage' },
    rng: createRng(11),
  });
  const wiz = wizStore.actors[wizStore.activeActorId];
  assert.deepEqual(wiz.archetypes, ['Wizard']);
  assert.ok(wiz.attr.INT >= 17, `Expected Wizard INT >= 17 (15 + 2 Sage), got ${wiz.attr.INT}`);
  assert.equal(wiz.flags.background, 'Sage');
  assert.ok(wiz.traits.includes('Magic Initiate (Wizard)'));
  assert.ok(Object.keys(wiz.skillState).length >= 2);
  assert.ok(Array.isArray(wiz.flags.spells) && wiz.flags.spells.length === 3);
  assert.ok(wiz.inventory.some((i) => i.key === 'spellbook'));
  assert.equal(wiz.res.hp, wiz.resMax.hp);
  assert.equal(wiz.res.hitDice, 1);

  // Fighter with 4d6kh3
  const ftrStore = createInitialStore(loaded.compiled, { actorName: 'Garrett' });
  await runChargen(loaded.compiled, ftrStore, ftrStore.activeActorId, {
    choices: { class: 'Fighter', abilities: 'roll_4d6kh3', background: 'Soldier' },
    rng: createRng(22),
  });
  const ftr = ftrStore.actors[ftrStore.activeActorId];
  assert.deepEqual(ftr.archetypes, ['Fighter']);
  assert.equal(ftr.flags.spells, undefined);
  assert.ok(ftr.inventory.some((i) => i.key === 'chain_mail'));
  for (const k of ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']) {
    assert.ok(ftr.attr[k] >= 3 && ftr.attr[k] <= 20, `Fighter ${k}=${ftr.attr[k]} out of 3..20`);
  }

  // Point buy
  const pbStore = createInitialStore(loaded.compiled, { actorName: 'Tali' });
  await runChargen(loaded.compiled, pbStore, pbStore.activeActorId, {
    choices: { class: 'Cleric', abilities: 'point_buy' },
    rng: createRng(33),
  });
  const pb = pbStore.actors[pbStore.activeActorId];
  const cost = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
  let spent = 0;
  for (const k of ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']) {
    spent += cost[pb.attr[k]] ?? 0;
  }
  assert.ok(pb.attr.WIS >= 14, `Expected Cleric WIS boosted under point_buy, got ${pb.attr.WIS}`);
});

test('chargen: wizard UI stays within 120 nodes and /chargen slash commands work', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { startChargenWizard, advanceChargenStep, finishChargenWizard } = await loadSrc('engine/chargen.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const store = createInitialStore(loaded.compiled, { actorName: 'Aoi' });

  const prompt = startChargenWizard(loaded.compiled, store, store.activeActorId);
  assert.ok(prompt && prompt.kind === 'pick_role');
  assert.equal(store.ui.activeTab, 'sheet');

  const panel = renderSidebarPanel(loaded.compiled, store, {});
  const nodes = collectUiNodes(panel);
  assert.ok(nodes.length <= 120, `Sheet tab with wizard exceeded 120 nodes: ${nodes.length}`);
  for (const n of nodes) {
    assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }

  const step1 = await advanceChargenStep(loaded.compiled, store, 'head_maid', { rng: createRng(55) });
  assert.equal(step1.done, false);
  assert.equal(store.actors[store.activeActorId].role, 'head_maid');

  await finishChargenWizard(loaded.compiled, store, { rng: createRng(56) });
  assert.equal(store.ui.pendingDecision, null);
  assert.equal(store.actors[store.activeActorId].flags.chargenComplete, true);

  // Slash commands
  const cmdButler = await runSlashCommand(loaded.compiled, store, '/chargen butler');
  assert.equal(cmdButler.ok, true);
  assert.equal(store.actors[store.activeActorId].role, 'butler');

  const cmdWiz = await runSlashCommand(loaded.compiled, store, '/chargen wizard');
  assert.equal(cmdWiz.ok, true);
  assert.equal(store.ui.pendingDecision?.kind, 'chargen');
});

test('d66/1d66/1D66 parsing produces valid base-6 tens and ones digits', async () => {
  const { evalExpr } = await loadSrc('expr/evaluator.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  for (const expr of ['d66', '1d66', '1D66']) {
    const rng = createRng(101);
    for (let i = 0; i < 60; i++) {
      const val = evalExpr(expr, {}, { rng }).value;
      assert.equal(typeof val, 'number');
      const tens = Math.floor(val / 10);
      const ones = val % 10;
      assert.ok(tens >= 1 && tens <= 6, `${expr} tens out of 1..6: ${val}`);
      assert.ok(ones >= 1 && ones <= 6, `${expr} ones out of 1..6: ${val}`);
    }
  }

  const rng2 = createRng(202);
  for (let i = 0; i < 40; i++) {
    const val = evalExpr('d66 + 10', {}, { rng: rng2 }).value;
    const base = val - 10;
    const tens = Math.floor(base / 10);
    const ones = base % 10;
    assert.ok(tens >= 1 && tens <= 6 && ones >= 1 && ones <= 6, `d66 + 10 invalid: ${val}`);
  }
});

test('Maid RPG Master & Maid age rolling, /age command, /class set recluse, Memory Age, and Mascara Bomb', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runChargen } = await loadSrc('engine/chargen.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { useItemAction } = await loadSrc('engine/itemsFacilities.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const manifest = loaded.compiled.manifest;

  // Clean labels and ageExpr on master_types
  const mt = manifest.tables.master_types;
  assert.ok(mt && mt.entries.length === 6);
  for (const e of mt.entries) {
    assert.ok(!e.label.includes('(Age'), `master_types label should not contain '(Age': ${e.label}`);
    assert.equal(typeof e.values?.ageExpr, 'string');
  }
  assert.ok(manifest.classes.recluse && !manifest.classes.hero_master);
  assert.ok(manifest.roles.master.allowedClasses.includes('recluse'));
  assert.ok(!manifest.roles.master.allowedClasses.includes('hero_master'));

  // Test each Master Type age formula range
  const expectations = [
    ['Small Child', (v) => v >= 2 && v <= 12],
    ['Legitimate Child', (v) => v >= 7 && v <= 17],
    ['Layman', (v) => v >= 10 && v <= 20],
    ['Natural Born', (v) => v >= 14 && v <= 24],
    ['Aristocrat', (v) => { const t = Math.floor(v / 10); const o = v % 10; return t >= 1 && t <= 6 && o >= 1 && o <= 6; }],
    ['Recluse', (v) => { const b = v - 10; const t = Math.floor(b / 10); const o = b % 10; return t >= 1 && t <= 6 && o >= 1 && o <= 6; }],
  ];
  for (const [label, check] of expectations) {
    const store = createInitialStore(loaded.compiled, { actorName: 'Master' });
    await runChargen(loaded.compiled, store, store.activeActorId, {
      role: 'master',
      choices: { types: label },
      rng: createRng(777),
    });
    const actor = store.actors[store.activeActorId];
    assert.ok(check(actor.flags.age), `${label} age out of range: ${actor.flags.age}`);
    const mem = buildMemoryBlock(loaded.compiled, store, { actorId: actor.id });
    assert.ok(mem.includes(`Age: ${actor.flags.age}`), `Memory should include Age: ${actor.flags.age}`);
  }

  // Maid age roll + /age set/roll + /class set recluse + Mascara Bomb
  const store = createInitialStore(loaded.compiled, { actorName: 'Kuro' });
  await runChargen(loaded.compiled, store, store.activeActorId, { role: 'maid', rng: createRng(888) });
  const maid = store.actors[store.activeActorId];
  assert.ok(maid.flags.age >= 16 && maid.flags.age <= 26, `Maid age out of range: ${maid.flags.age}`);

  const setRes = await runSlashCommand(loaded.compiled, store, '/age 21');
  assert.equal(setRes.ok, true);
  assert.equal(maid.flags.age, 21);

  const rollRes = await runSlashCommand(loaded.compiled, store, '/age roll', { rng: createRng(999) });
  assert.equal(rollRes.ok, true);
  assert.ok(maid.flags.age >= 16 && maid.flags.age <= 26);

  // Mascara Bomb (#342): raises age <= 15 to 16, leaves > 15 unchanged
  maid.flags.age = 13;
  maid.archetypes = ['Lolita'];
  maid.inventory.push({ key: '342', name: 'Mascara Bomb', qty: 1 });
  const mb1 = useItemAction(loaded.compiled, store, maid.id, '342', 'apply', { rng: createRng(111) });
  assert.equal(mb1.ok, true);
  assert.equal(maid.flags.age, 16);

  maid.flags.age = 22;
  maid.inventory.push({ key: '342', name: 'Mascara Bomb', qty: 1 });
  const mb2 = useItemAction(loaded.compiled, store, maid.id, '342', 'apply', { rng: createRng(112) });
  assert.equal(mb2.ok, true);
  assert.equal(maid.flags.age, 22);

  // /class set recluse re-rolls age with d66 + 10
  await runSlashCommand(loaded.compiled, store, '/actor role master', { rng: createRng(113) });
  const clsRes = await runSlashCommand(loaded.compiled, store, '/class set recluse', { rng: createRng(114) });
  assert.equal(clsRes.ok, true);
  const base = maid.flags.age - 10;
  assert.ok(Math.floor(base / 10) >= 1 && Math.floor(base / 10) <= 6);
  assert.ok(base % 10 >= 1 && base % 10 <= 6);
});

test('chargen wizard: paginates steps with >6 options and resets page on step advance', async () => {
  const dndLb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { getChargenStepOptions, startChargenWizard, advanceChargenStep, setChargenOptionPage } = await loadSrc('engine/chargen.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // D&D 5.5: 12 classes -> 2 pages of 6
  const dndMock = createMockApi({ categories: dndLb.categories, entries: dndLb.entries });
  const dndCompiled = (await loadManifestFromLorebook(dndMock.api, {})).compiled;
  const dndStore = createInitialStore(dndCompiled, { actorName: 'Hero' });
  const classStep = dndCompiled.manifest.chargen.find((s) => s.kind === 'pick_or_roll_archetypes');
  const classPrompt = getChargenStepOptions(dndCompiled, dndStore, dndStore.activeActorId, classStep);
  assert.equal(classPrompt.options.length, 12, 'Should expose all 12 D&D classes for pagination');

  startChargenWizard(dndCompiled, dndStore, dndStore.activeActorId);
  dndStore.ui.pendingDecision.stepIndex = dndCompiled.manifest.chargen.indexOf(classStep);
  const p1Nodes = collectUiNodes(renderSidebarPanel(dndCompiled, dndStore, {}));
  assert.ok(p1Nodes.length <= 120, `Page 1 exceeded 120 nodes: ${p1Nodes.length}`);
  for (const n of p1Nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
  assert.ok(p1Nodes.some((n) => n.type === 'text' && String(n.text || '').includes('Page 1/2 (12)')));
  assert.ok(p1Nodes.some((n) => n.type === 'button' && n.text === 'Barbarian'));
  assert.ok(!p1Nodes.some((n) => n.type === 'button' && n.text === 'Wizard' && n.style?.marginRight === '2px'));

  setChargenOptionPage(dndStore, 1);
  const p2Nodes = collectUiNodes(renderSidebarPanel(dndCompiled, dndStore, {}));
  assert.ok(p2Nodes.length <= 120, `Page 2 exceeded 120 nodes: ${p2Nodes.length}`);
  assert.ok(p2Nodes.some((n) => n.type === 'text' && String(n.text || '').includes('Page 2/2 (12)')));
  assert.ok(p2Nodes.some((n) => n.type === 'button' && n.text === 'Rogue' || n.text === 'Sorcerer' || n.text === 'Warlock'));

  // Advancing step resets optionPage back to 0
  await advanceChargenStep(dndCompiled, dndStore, 'Fighter', { rng: createRng(1) });
  assert.equal(dndStore.ui.pendingDecision.optionPage, 0);

  // Maid RPG: Special Qualities expands Angel / Devil and exposes all concrete options
  const maidMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const maidCompiled = (await loadManifestFromLorebook(maidMock.api, {})).compiled;
  const maidStore = createInitialStore(maidCompiled, { actorName: 'Sora' });
  maidStore.actors[maidStore.activeActorId].role = 'maid';
  const sqStep = maidCompiled.manifest.chargen.find((s) => s.id === 'special_qualities');
  const sqPrompt = getChargenStepOptions(maidCompiled, maidStore, maidStore.activeActorId, sqStep);
  assert.ok(sqPrompt.options.length > 30, `Expected >30 expanded Maid special qualities, got ${sqPrompt.options.length}`);
  assert.ok(sqPrompt.options.some((o) => o.label === 'Angel'));
  assert.ok(sqPrompt.options.some((o) => o.label === 'Devil'));
});

test('evalExprBounds computes exact min/max dice bounds for Maid RPG and D&D expressions', async () => {
  const { evalExprBounds } = await loadSrc('expr/evaluator.ts');

  const cases = [
    ['floor(2d6 / 3)', 0, 4, true],
    ['max(0, floor(2d6 / 3) - 1)', 0, 3, true],
    ['floor(2d6 / 2)', 1, 6, true],
    ['floor(2d6 / 4)', 0, 3, true],
    ['2d6', 2, 12, true],
    ['4d6kh3', 3, 18, true],
    ['14 + 2d6', 16, 26, true],
    ['11 + 1d6', 12, 17, true],
    ['3d6 + 5', 8, 23, true],
    ['d66', 11, 66, true],
    ['d66 + 10', 21, 76, true],
    ['2', 2, 2, false],
  ];
  for (const [expr, expMin, expMax, expDice] of cases) {
    const b = evalExprBounds(expr, {});
    assert.equal(b.min, expMin, `${expr} min expected ${expMin}, got ${b.min}`);
    assert.equal(b.max, expMax, `${expr} max expected ${expMax}, got ${b.max}`);
    assert.equal(b.hasDice, expDice, `${expr} hasDice expected ${expDice}, got ${b.hasDice}`);
  }
});

test('chargen wizard: manual typed numbers enforce min/max dice bounds across Maid RPG and D&D 5.5', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const dndLb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const {
    applyChargenStep,
    getChargenManualFields,
    getChargenStepOptions,
    startChargenWizard,
    validateChargenManualValues,
  } = await loadSrc('engine/chargen.ts');
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // Maid RPG direct bounds + validation
  const maidMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const maidCompiled = (await loadManifestFromLorebook(maidMock.api, {})).compiled;
  const maidStore = createInitialStore(maidCompiled, { actorName: 'Ren' });
  const maid = maidStore.actors[maidStore.activeActorId];
  maid.role = 'maid';
  const attrStep = maidCompiled.manifest.chargen.find((s) => s.id === 'attrs');
  const ageStep = maidCompiled.manifest.chargen.find((s) => s.id === 'age');

  const maidAttrFields = getChargenManualFields(maidCompiled, maid, attrStep);
  assert.equal(maidAttrFields.length, 6);
  for (const f of maidAttrFields) {
    assert.equal(f.min, 0);
    assert.equal(f.max, 4);
  }
  const badHigh = validateChargenManualValues(maidAttrFields, { Athletics: '5' }, attrStep);
  assert.equal(badHigh.ok, false);
  assert.ok(badHigh.error.includes('0') && badHigh.error.includes('4'));

  const badDec = validateChargenManualValues(maidAttrFields, { Athletics: '2.5' }, attrStep);
  assert.equal(badDec.ok, false);
  assert.ok(badDec.error.includes('whole number'));

  const badEmpty = validateChargenManualValues(maidAttrFields, { Athletics: '' }, attrStep);
  assert.equal(badEmpty.ok, false);

  const okAttr = validateChargenManualValues(maidAttrFields, { Athletics: '4', Cunning: '0' }, attrStep);
  assert.equal(okAttr.ok, true);
  await applyChargenStep(maidCompiled, maidStore, maid.id, attrStep, { choice: okAttr.values, rng: createRng(1) });
  assert.equal(maid.attr.Athletics, 4);
  assert.equal(maid.attr.Cunning, 0);

  // Direct clamping on applyChargenStep
  await applyChargenStep(maidCompiled, maidStore, maid.id, attrStep, { choice: { Athletics: 99, Will: -5 }, rng: createRng(2) });
  assert.equal(maid.attr.Athletics, 4);
  assert.equal(maid.attr.Will, 0);

  // Butler Will has 2d6 -> 2..12, Luck floor(2d6/3) -> 0..4
  maid.role = 'butler';
  const butlerAttrFields = getChargenManualFields(maidCompiled, maid, attrStep);
  assert.equal(butlerAttrFields.find((f) => f.key === 'Will').min, 2);
  assert.equal(butlerAttrFields.find((f) => f.key === 'Will').max, 12);
  assert.equal(butlerAttrFields.find((f) => f.key === 'Luck').max, 4);

  // Master Small Child age -> 2d6 (2..12)
  maid.role = 'master';
  maid.flags.ageExpr = '2d6';
  const masterAgeFields = getChargenManualFields(maidCompiled, maid, ageStep);
  assert.equal(masterAgeFields[0].min, 2);
  assert.equal(masterAgeFields[0].max, 12);
  await applyChargenStep(maidCompiled, maidStore, maid.id, ageStep, { choice: 99, rng: createRng(3) });
  assert.equal(maid.flags.age, 12);
  await applyChargenStep(maidCompiled, maidStore, maid.id, ageStep, { choice: 1, rng: createRng(4) });
  assert.equal(maid.flags.age, 2);

  // Maid age -> 14 + 2d6 (16..26)
  maid.role = 'maid';
  delete maid.flags.ageExpr;
  const maidAgeFields = getChargenManualFields(maidCompiled, maid, ageStep);
  assert.equal(maidAgeFields[0].min, 16);
  assert.equal(maidAgeFields[0].max, 26);

  // Host UI flow: out-of-range manual entry warns & stays on step; valid entry advances
  const hostMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const host = await registerInterpreterHost(hostMock.api, {});
  await hostMock.triggerHook('onScriptsLoaded');
  const getActions = () => {
    const ext = hostMock.state.uiUpdates[hostMock.state.uiUpdates.length - 1];
    return collectUiNodes(ext);
  };
  const { store: hStore } = host.getState();
  startChargenWizard(host.getState().compiled, hStore, hStore.activeActorId);
  hStore.ui.pendingDecision.stepIndex = 1; // attrs step
  const stepNodes = collectUiNodes(renderSidebarPanel(host.getState().compiled, hStore, {}));
  assert.ok(stepNodes.length <= 120, `Maid attrs wizard exceeded 120 nodes: ${stepNodes.length}`);
  assert.ok(stepNodes.some((n) => n.type === 'text' && String(n.text || '').includes('Manual (0-4')));
  assert.ok(stepNodes.some((n) => n.type === 'button' && n.text === 'Apply Numbers'));

  // Test D&D 5.5 ability score bounds (4d6kh3 -> 3..18) and node budget across every step
  const dndMock = createMockApi({ categories: dndLb.categories, entries: dndLb.entries });
  const dndCompiled = (await loadManifestFromLorebook(dndMock.api, {})).compiled;
  const dndStore = createInitialStore(dndCompiled, { actorName: 'Elara' });
  const dndActor = dndStore.actors[dndStore.activeActorId];
  const dndAbilStep = dndCompiled.manifest.chargen.find((s) => s.id === 'abilities');
  const dndFields = getChargenManualFields(dndCompiled, dndActor, dndAbilStep);
  assert.equal(dndFields.length, 6);
  for (const f of dndFields) {
    assert.equal(f.min, 3);
    assert.equal(f.max, 18);
  }
  assert.equal(validateChargenManualValues(dndFields, { STR: '2' }, dndAbilStep).ok, false);
  assert.equal(validateChargenManualValues(dndFields, { STR: '19' }, dndAbilStep).ok, false);
  assert.equal(validateChargenManualValues(dndFields, { STR: '18', INT: '3' }, dndAbilStep).ok, true);

  startChargenWizard(dndCompiled, dndStore, dndActor.id);
  for (let i = 0; i < dndCompiled.manifest.chargen.length; i++) {
    dndStore.ui.pendingDecision.stepIndex = i;
    const nodes = collectUiNodes(renderSidebarPanel(dndCompiled, dndStore, {}));
    assert.ok(nodes.length <= 120, `D&D wizard step ${i} exceeded 120 nodes: ${nodes.length}`);
    for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }
});

test('Maid RPG chargen wizard: picks Eye Color, Hair Color, Primary Color 1, and Primary Color 2 with undo & roll-slot', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const maidMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const {
    advanceChargenStep,
    getChargenStepOptions,
    rollSingleChargenPick,
    startChargenWizard,
    undoChargenPick,
  } = await loadSrc('engine/chargen.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const compiled = (await loadManifestFromLorebook(maidMock.api, {})).compiled;
  const store = createInitialStore(compiled, { actorName: 'Yuki' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  const colorsIdx = compiled.manifest.chargen.findIndex((s) => s.id === 'colors');
  assert.ok(colorsIdx >= 0);

  startChargenWizard(compiled, store, maid.id);
  store.ui.pendingDecision.stepIndex = colorsIdx;

  // Check node budget across every Maid RPG wizard step
  for (let i = 0; i < compiled.manifest.chargen.length; i++) {
    store.ui.pendingDecision.stepIndex = i;
    const nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
    assert.ok(nodes.length <= 120, `Maid wizard step ${i} (${compiled.manifest.chargen[i].id}) exceeded 120 nodes: ${nodes.length}`);
    for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }
  store.ui.pendingDecision.stepIndex = colorsIdx;

  // Slot 1: Eye Color -> Blue
  const p1 = getChargenStepOptions(compiled, store, maid.id, compiled.manifest.chargen[colorsIdx]);
  assert.equal(p1.pickCount, 4);
  assert.equal(p1.pickLabel, 'Eye Color');
  const r1 = await advanceChargenStep(compiled, store, 'Blue', { rng: createRng(10) });
  assert.equal(r1.done, false);
  assert.equal(store.ui.pendingDecision.stepIndex, colorsIdx);
  assert.equal(r1.nextPrompt.pickLabel, 'Hair Color');

  // Slot 2: Hair Color -> Silver, then Undo, then re-pick White
  await advanceChargenStep(compiled, store, 'Silver', { rng: createRng(11) });
  assert.equal(store.ui.pendingDecision.picks.length, 2);
  assert.equal(undoChargenPick(store), true);
  assert.equal(store.ui.pendingDecision.picks.length, 1);
  const r2 = await advanceChargenStep(compiled, store, 'White', { rng: createRng(12) });
  assert.equal(r2.nextPrompt.pickLabel, 'Primary Color 1');

  // Slot 3: Primary Color 1 -> Navy
  const r3 = await advanceChargenStep(compiled, store, 'Navy', { rng: createRng(13) });
  assert.equal(r3.nextPrompt.pickLabel, 'Primary Color 2');

  // Slot 4: Roll Slot for Primary Color 2 -> completes step and advances to next eligible step (skips role-locked steps)
  const r4 = await rollSingleChargenPick(compiled, store, { rng: createRng(14) });
  assert.equal(r4.done, false);
  const nextStep = compiled.manifest.chargen[store.ui.pendingDecision.stepIndex];
  assert.equal(nextStep.id, 'special_qualities');
  assert.equal(maid.flags.colors.length, 4);
  assert.equal(maid.flags.colors[0], 'Blue');
  assert.equal(maid.flags.colors[1], 'White');
  assert.equal(maid.flags.colors[2], 'Navy');
  assert.ok(maid.flags.colors[3]);

  const mem = buildMemoryBlock(compiled, store, { actorId: maid.id });
  assert.ok(mem.includes(`Colors: Eyes Blue, Hair White, Primary 1 Navy, Primary 2 ${maid.flags.colors[3]}`), `Unexpected memory colors: ${mem}`);

  const app = buildCharacterAppearance(compiled, store, { actorId: maid.id });
  assert.ok(app.prose.includes('blue eyes'), `Missing eye color prose: ${app.prose}`);
  assert.ok(app.prose.includes('white hair'), `Missing hair color prose: ${app.prose}`);
  assert.ok(app.prose.includes('navy-accented outfit'), `Missing primary 1 outfit prose: ${app.prose}`);
  assert.ok(app.prose.includes(`${maid.flags.colors[3].toLowerCase()} secondary outfit trim`), `Missing primary 2 outfit prose: ${app.prose}`);
  assert.ok(app.imageTags.includes('blue eyes') && app.imageTags.includes('white hair'));
});

test('chargen wizard: drills into linked subtableRef options with Back button and exact Parent: Sublabel selection', async () => {
  const maidLb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const maidMock = createMockApi({ categories: maidLb.categories, entries: maidLb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const {
    advanceChargenStep,
    getChargenStepOptions,
    popChargenSubtable,
    runChargen,
    startChargenWizard,
  } = await loadSrc('engine/chargen.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const compiled = (await loadManifestFromLorebook(maidMock.api, {})).compiled;
  const store = createInitialStore(compiled, { actorName: 'Mio' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  const sqIdx = compiled.manifest.chargen.findIndex((s) => s.id === 'special_qualities');
  assert.ok(sqIdx >= 0);

  startChargenWizard(compiled, store, maid.id);
  store.ui.pendingDecision.stepIndex = sqIdx;

  // Main table marks Uniform and Relationship as having subtables
  const mainPrompt = getChargenStepOptions(compiled, store, maid.id, compiled.manifest.chargen[sqIdx]);
  const uniformOpt = mainPrompt.options.find((o) => o.label === 'Uniform');
  const relOpt = mainPrompt.options.find((o) => o.label === 'Relationship');
  assert.equal(uniformOpt?.hasSubtable, true);
  assert.equal(uniformOpt?.subtableRef, 'sq_uniform');
  assert.equal(relOpt?.hasSubtable, true);
  assert.equal(relOpt?.subtableRef, 'sq_relationship');

  // Clicking Uniform drills into sq_uniform without consuming the pick
  const d1 = await advanceChargenStep(compiled, store, 'Uniform', { rng: createRng(1) });
  assert.equal(d1.done, false);
  assert.equal(store.ui.pendingDecision.picks.length, 0);
  assert.equal(d1.nextPrompt.activeSubtable?.tableId, 'sq_uniform');
  assert.ok(d1.nextPrompt.options.some((o) => o.label === 'China Dress'));

  // Sheet tab with active subtable stays within 120 nodes and renders Back button
  const subNodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(subNodes.length <= 120, `Subtable wizard exceeded 120 nodes: ${subNodes.length}`);
  for (const n of subNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  assert.ok(subNodes.some((n) => n.type === 'button' && n.text === '◀ Back'));

  // Back out via popChargenSubtable
  assert.equal(popChargenSubtable(store), true);
  assert.equal(store.ui.pendingDecision.subtableStack.length, 0);

  // Drill into Relationship (a subOption with subtableRef) and back out
  const dRel = await advanceChargenStep(compiled, store, 'Relationship', { rng: createRng(2) });
  assert.equal(dRel.nextPrompt.activeSubtable?.tableId, 'sq_relationship');
  assert.ok(dRel.nextPrompt.options.some((o) => o.label === 'Ex-Lover'));
  popChargenSubtable(store);

  // Pick 1: Uniform -> China Dress
  await advanceChargenStep(compiled, store, 'Uniform', { rng: createRng(3) });
  const p1Done = await advanceChargenStep(compiled, store, 'China Dress', { rng: createRng(4) });
  assert.equal(store.ui.pendingDecision.picks.length, 1);
  assert.equal(store.ui.pendingDecision.picks[0], 'Uniform: China Dress');
  assert.equal(p1Done.nextPrompt.activeSubtable, undefined);

  // Pick 2: Shapeshifter -> Tiger completes step
  await advanceChargenStep(compiled, store, 'Shapeshifter', { rng: createRng(5) });
  const p2Done = await advanceChargenStep(compiled, store, 'Tiger', { rng: createRng(6) });
  assert.equal(store.ui.pendingDecision.stepIndex, sqIdx + 1);
  assert.deepEqual(maid.traits, ['Uniform: China Dress', 'Shapeshifter: Tiger']);

  const app = buildCharacterAppearance(compiled, store, { actorId: maid.id });
  assert.ok(app.imageTags.includes('china dress') && !app.imageTags.includes('pleated skirt'));
  assert.ok(app.imageTags.includes('tiger ears'));

  // Direct runChargen with explicit "Parent: Sublabel" choices applies verbatim
  const directStore = createInitialStore(compiled, { actorName: 'Saki' });
  await runChargen(compiled, directStore, directStore.activeActorId, {
    role: 'maid',
    choices: { special_qualities: ['Uniform: Miniskirt', 'Magic: Onmyouji'] },
    rng: createRng(99),
  });
  const saki = directStore.actors[directStore.activeActorId];
  assert.deepEqual(saki.traits, ['Uniform: Miniskirt', 'Magic: Onmyouji']);
});
