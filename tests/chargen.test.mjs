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
  assert.equal(maid.flags.colors.length, 3);
  assert.equal(maid.traits.length, 2);
  assert.ok(maid.flags.roots);
  assert.ok(maid.flags.stressExplosion);
  assert.ok(maid.flags.powers.length >= 1 && maid.flags.powers.length <= 2);
  assert.equal(maid.flags.weapons.length, 1);
  assert.equal(maid.inventory.length, 6);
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
