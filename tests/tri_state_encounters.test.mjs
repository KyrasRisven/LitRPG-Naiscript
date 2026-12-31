import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = process.cwd();
const TRI_LB_PATH = path.join(ROOT, 'lorebooks', 'tri_state_core.lorebook');

async function loadTriState() {
  const lb = JSON.parse(fs.readFileSync(TRI_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, loaded.errors.join('; '));
  return loaded;
}

test('Weapon-driven attack damage, Velvet Whip composure+snared, and unarmed fallback when unequipped or weapon_use blocked', async () => {
  const loaded = await loadTriState();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const hero = store.actors[store.activeActorId];
  hero.role = 'pc';
  hero.faction = 'party';
  hero.attr.might = 16; // +3
  hero.attr.vigor = 14; // +2 -> force +4
  hero.attr.grace = 14; // +2
  hero.attr.allure = 16; // +3 -> magnetism +4
  hero.inventory = [{ key: 'balanced_blade', name: 'Balanced Blade', slot: 'held_main', equipped: true, wear: 100 }];

  const target = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Dummy', role: 'creature', faction: 'hostile', level: 1, axisValues: { roleTemplate: 'standard', apexAge: 'none', size: 'medium', susceptibility: 'standard' } },
    { rng: createRng(1), commit: true, switchTo: false }
  ).actor;
  const startHp = target.res.hp;

  // Balanced Blade hit reduces HP
  const bladeRes = runCheck(
    loaded.compiled,
    store,
    'attack',
    { actorId: hero.id, defenderId: target.id, fixedRoll: 18 },
    { rng: createRng(2) }
  );
  assert.equal(bladeRes.weaponName, 'Balanced Blade');
  assert.ok(bladeRes.outcomeId === 'hit' || bladeRes.outcomeId === 'crit');
  assert.ok(target.res.hp < startHp, `Expected HP drop from Balanced Blade (${startHp} -> ${target.res.hp})`);

  // Velvet Whip drains composure & applies snared
  const startCmp = target.res.composure;
  hero.inventory = [{ key: 'velvet_whip', name: 'Velvet Whip', slot: 'held_main', equipped: true, wear: 100 }];
  const whipRes = runCheck(
    loaded.compiled,
    store,
    'attack',
    { actorId: hero.id, defenderId: target.id, fixedRoll: 18 },
    { rng: createRng(3) }
  );
  assert.equal(whipRes.weaponName, 'Velvet Whip');
  assert.ok(target.res.composure < startCmp, `Expected composure drop from Velvet Whip (${startCmp} -> ${target.res.composure})`);
  assert.ok(target.conditions.some((c) => c.key === 'snared'), 'Velvet Whip should apply snared on hit');

  // Unarmed fallback when weapon_use is blocked by Hoof Mittens
  const hpBeforeUnarmed = target.res.hp;
  hero.inventory = [
    { key: 'balanced_blade', name: 'Balanced Blade', slot: 'held_main', equipped: true, wear: 100 },
    { key: 'hoof_mittens', name: 'Hoof Mittens', slot: 'hands', equipped: true, wear: 100 },
  ];
  store.stateRev++;
  const unarmedRes = runCheck(
    loaded.compiled,
    store,
    'attack',
    { actorId: hero.id, defenderId: target.id, fixedRoll: 18 },
    { rng: createRng(4) }
  );
  assert.equal(unarmedRes.weaponName, 'Unarmed');
  assert.ok(target.res.hp < hpBeforeUnarmed, 'Unarmed strike should still deal HP damage');
});

test('True opposed checks roll defender opposing die, overflow target composure into arousal, and apply conditions', async () => {
  const loaded = await loadTriState();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const hero = store.actors[store.activeActorId];
  hero.faction = 'party';
  hero.attr.might = 18;
  hero.attr.allure = 18;
  hero.attr.grace = 16;

  const target = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Rival', role: 'npc', faction: 'hostile', level: 1, axisValues: { roleTemplate: 'civilian', ageCurve: 'adult', size: 'medium', susceptibility: 'vulnerable' } },
    { rng: createRng(10), commit: true, switchTo: false }
  ).actor;
  target.res.composure = 2; // Force overflow to arousal
  target.res.arousal = 0;

  // Grapple is truly opposed (defenderRoll populated)
  const grp = runCheck(
    loaded.compiled,
    store,
    'grapple',
    { actorId: hero.id, defenderId: target.id, fixedRoll: 20 },
    { rng: createRng(11) }
  );
  assert.equal(typeof grp.defenderRoll, 'number', 'Opposed check must record defenderRoll');
  assert.equal(grp.outcomeId, 'win');
  assert.ok(target.conditions.some((c) => c.key === 'grappled'));
  assert.ok(hero.conditions.some((c) => c.key === 'dominant'));

  // Tease drains target composure and overflows into target arousal (not hero)
  const heroAroBefore = hero.res.arousal;
  const tease = runCheck(
    loaded.compiled,
    store,
    'tease',
    { actorId: hero.id, defenderId: target.id, fixedRoll: 20 },
    { rng: createRng(12) }
  );
  assert.equal(typeof tease.defenderRoll, 'number');
  assert.ok(tease.outcomeId === 'win' || tease.outcomeId === 'crit');
  assert.equal(target.res.composure, 0);
  assert.ok(target.res.arousal > 0, `Target composure overflow should increase arousal, got ${target.res.arousal}`);
  assert.equal(hero.res.arousal, heroAroBefore, 'Attacker arousal should be unchanged');
});

test('Deplete-pool Ward Shield absorbs incoming HP damage before HP drops and breaks cleanly at 0', async () => {
  const loaded = await loadTriState();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { applyResourceDelta } = await loadSrc('engine/transactions.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const boss = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Warden', role: 'creature', faction: 'hostile', level: 4, axisValues: { roleTemplate: 'boss', apexAge: 'none', size: 'medium', susceptibility: 'standard' } },
    { commit: true, switchTo: false }
  ).actor;
  const startHp = boss.res.hp;
  const startShield = boss.shields.ward.cur;
  assert.ok(startShield > 0);

  // Hit smaller than shield -> HP untouched
  applyResourceDelta(loaded.compiled, store, { targetId: boss.id, resource: 'hp', delta: -Math.min(2, startShield - 1) });
  assert.equal(boss.res.hp, startHp);
  assert.ok(boss.shields.ward.cur < startShield);

  // Hit larger than remaining shield -> breaks shield, remainder hits HP
  const remShield = boss.shields.ward.cur;
  applyResourceDelta(loaded.compiled, store, { targetId: boss.id, resource: 'hp', delta: -(remShield + 5) });
  assert.equal(boss.shields.ward, undefined, 'Shield should be deleted when broken');
  assert.equal(boss.res.hp, startHp - 5);
});

test('spawnEncounter scales enemies, starts combat/turns, AI turn targets party, endEncounter cleans up, UI <= 120 nodes', async () => {
  const loaded = await loadTriState();
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { spawnEncounter, endEncounter } = await loadSrc('engine/actorGenerator.ts');
  const { runAiTurnAction } = await loadSrc('engine/aiTurn.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const hero = store.actors[store.activeActorId];
  hero.role = 'pc';
  hero.faction = 'party';
  hero.level = 3;
  hero.playerControlled = true;

  const enc = spawnEncounter(loaded.compiled, store, 'skirmish_minions', { rng: createRng(5) });
  assert.equal(enc.ok, true, enc.message);
  assert.ok(enc.spawned.length >= 2);
  assert.equal(store.stage.mode, 'combat');
  assert.equal(store.turns.active, true);
  assert.equal(enc.spawned[0].faction, 'hostile');
  assert.equal(enc.spawned[0].level, 3);

  // AI turn action runs from enemy perspective targeting party
  store.activeActorId = enc.spawned[0].id;
  const aiRes = await runAiTurnAction(loaded.compiled, store, { rng: createRng(6) });
  assert.equal(aiRes.ok, true, aiRes.message);

  // Play and Roll tabs stay <= 120 nodes with target picker + turn tracker
  store.activeActorId = hero.id;
  for (const tab of ['play', 'roll', 'sheet']) {
    store.ui.activeTab = tab;
    const panel = renderSidebarPanel(loaded.compiled, store, {});
    const nodes = collectUiNodes(panel);
    assert.ok(nodes.length <= 120, `tab=${tab} exceeded 120 nodes: ${nodes.length}`);
    for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }

  // Defeat one hostile, then endEncounter clears it and returns to social
  enc.spawned[0].res.hp = 0;
  const endRes = endEncounter(loaded.compiled, store, { removeDefeated: true });
  assert.equal(endRes.ok, true);
  assert.equal(endRes.removedCount, 1);
  assert.equal(store.turns.active, false);
  assert.equal(store.stage.mode, 'social');

  // Slash command check
  const listRes = await runSlashCommand(loaded.compiled, store, '/encounter list');
  assert.equal(listRes.ok, true);
  assert.ok(listRes.message.includes('skirmish_minions'));
});
