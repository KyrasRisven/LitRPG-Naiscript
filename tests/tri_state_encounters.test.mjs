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

test('spawnEncounter scales counts, average level, and boss HP/ward with partySize and honors partyScaling setting', async () => {
  const loaded = await loadTriState();
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { spawnEncounter, getActivePartyMetrics } = await loadSrc('engine/actorGenerator.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const makePartyStore = (count, level = 3) => {
    const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
    const hero = store.actors[store.activeActorId];
    hero.role = 'pc';
    hero.faction = 'party';
    hero.level = level;
    hero.playerControlled = true;
    for (let i = 1; i < count; i++) {
      const comp = createInitialActor(loaded.compiled, `comp_${i}`, `Ally ${i}`, {
        role: 'companion',
        faction: 'party',
        playerControlled: false,
        seed: 10 + i,
      });
      comp.level = level;
      store.actors[comp.id] = comp;
    }
    return store;
  };

  // Solo: rival_duel spawns only the Elite rival (0 bodyguards)
  const soloStore = makePartyStore(1, 3);
  assert.deepEqual(getActivePartyMetrics(soloStore), { partySize: 1, partyAvgLevel: 3 });
  const soloDuel = spawnEncounter(loaded.compiled, soloStore, 'rival_duel', { rng: createRng(3) });
  assert.equal(soloDuel.spawned.length, 1);

  // Solo: apex_hunt boss baseline HP/ward
  const soloApexStore = makePartyStore(1, 4);
  const soloApex = spawnEncounter(loaded.compiled, soloApexStore, 'apex_hunt', { rng: createRng(4) });
  const soloBoss = soloApex.spawned.find((a) => a.flags.roleTemplate === 'boss');
  assert.equal(soloApex.spawned.length, 2); // 1 boss + 1 escort

  // 4-person party: rival_duel spawns 1 rival + 3 bodyguards
  const party4DuelStore = makePartyStore(4, 3);
  assert.deepEqual(getActivePartyMetrics(party4DuelStore), { partySize: 4, partyAvgLevel: 3 });
  const party4Duel = spawnEncounter(loaded.compiled, party4DuelStore, 'rival_duel', { rng: createRng(3) });
  assert.equal(party4Duel.spawned.length, 4);

  // 4-person party: skirmish_minions scales up (partySize + 1d2 -> 5..6)
  const party4Skirmish = spawnEncounter(loaded.compiled, makePartyStore(4, 3), 'skirmish_minions', { rng: createRng(5) });
  assert.ok(party4Skirmish.spawned.length >= 5 && party4Skirmish.spawned.length <= 6, `got ${party4Skirmish.spawned.length}`);

  // 4-person party: apex_hunt scales escorts to 3 and boss HP/ward by 1.5x
  const party4ApexStore = makePartyStore(4, 4);
  const party4Apex = spawnEncounter(loaded.compiled, party4ApexStore, 'apex_hunt', { rng: createRng(4) });
  const party4Boss = party4Apex.spawned.find((a) => a.flags.roleTemplate === 'boss');
  assert.equal(party4Apex.spawned.length, 4); // 1 boss + 3 escorts
  assert.ok(party4Boss.resMax.hp > soloBoss.resMax.hp, `Expected scaled boss HP (${party4Boss.resMax.hp}) > solo (${soloBoss.resMax.hp})`);
  assert.ok(party4Boss.shields.ward.max > soloBoss.shields.ward.max, `Expected scaled ward (${party4Boss.shields.ward.max}) > solo (${soloBoss.shields.ward.max})`);

  // partyScaling: false disables scaling
  const disabledStore = makePartyStore(4, 3);
  disabledStore.settings = { ...(disabledStore.settings || {}), partyScaling: false };
  const unscaledDuel = spawnEncounter(loaded.compiled, disabledStore, 'rival_duel', { rng: createRng(3) });
  assert.equal(unscaledDuel.spawned.length, 1);
});

test('boss gets 2 spaced initiative passes vs partySize >= 3, decrements turn conditions once, and avoids duplicate wave batching', async () => {
  const loaded = await loadTriState();
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { startTurnTracker, advanceTurn, getConsecutiveAiTurnActorIds } = await loadSrc('engine/turns.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  // Solo: boss gets 1 pass
  const soloStore = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  soloStore.actors[soloStore.activeActorId].faction = 'party';
  const soloBoss = createInitialActor(loaded.compiled, 'boss_1', 'Warlord', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 2 });
  soloBoss.flags.roleTemplate = 'boss';
  soloStore.actors[soloBoss.id] = soloBoss;
  const soloStart = startTurnTracker(loaded.compiled, soloStore, { rng: createRng(10) });
  assert.equal(soloStart.order.filter((e) => e.actorId === soloBoss.id).length, 1);

  // 3-person party: boss gets 2 spaced passes (P1 & P2)
  const partyStore = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  partyStore.actors[partyStore.activeActorId].faction = 'party';
  for (let i = 1; i <= 2; i++) {
    const comp = createInitialActor(loaded.compiled, `comp_${i}`, `Ally ${i}`, { role: 'companion', faction: 'party', playerControlled: false, seed: 20 + i });
    partyStore.actors[comp.id] = comp;
  }
  const boss = createInitialActor(loaded.compiled, 'boss_2', 'Dread Lord', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 3 });
  boss.flags.roleTemplate = 'boss';
  partyStore.actors[boss.id] = boss;
  const partyStart = startTurnTracker(loaded.compiled, partyStore, { rng: createRng(10) });
  const bossPasses = partyStart.order.filter((e) => e.actorId === boss.id);
  assert.equal(bossPasses.length, 2);
  assert.ok(bossPasses[0].init >= bossPasses[1].init + 10);
  assert.ok(partyStart.message.includes('P2'), `Expected P2 annotation in: ${partyStart.message}`);

  // Pass 2 ending does NOT decrement turn-based conditions; Pass 1 ending DOES
  boss.conditions = [{ key: 'distracted', remaining: 2, unit: 'turns' }];
  const p2Idx = partyStore.turns.order.findIndex((e) => e.actorId === boss.id && e.pass === 2);
  partyStore.turns.index = p2Idx;
  advanceTurn(loaded.compiled, partyStore, { rng: createRng(11) });
  assert.equal(boss.conditions[0].remaining, 2, 'Pass 2 should not decrement turn-duration conditions');

  const p1Idx = partyStore.turns.order.findIndex((e) => e.actorId === boss.id && e.pass === 1);
  partyStore.turns.index = p1Idx;
  advanceTurn(loaded.compiled, partyStore, { rng: createRng(12) });
  assert.equal(boss.conditions[0].remaining, 1, 'Pass 1 should decrement turn-duration conditions once');

  // getConsecutiveAiTurnActorIds stops before duplicating the same actor in one wave
  partyStore.turns.order = [
    { actorId: boss.id, pass: 1, init: 20 },
    { actorId: boss.id, pass: 2, init: 10 },
    { actorId: 'comp_1', pass: 1, init: 5 },
  ];
  partyStore.turns.index = 0;
  const wave = getConsecutiveAiTurnActorIds(loaded.compiled, partyStore, 4);
  assert.deepEqual(wave, [boss.id], 'Adjacent passes for the same boss must not batch together');
});

test('strict faction targeting prevents party and hostile AI from targeting neutral bystanders', async () => {
  const loaded = await loadTriState();
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { getEligibleAiTurnActions, runAiTurnAction } = await loadSrc('engine/aiTurn.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const hero = store.actors[store.activeActorId];
  hero.faction = 'party';
  const bystander = createInitialActor(loaded.compiled, 'npc_bystander', 'Innkeeper', { role: 'npc', faction: 'neutral', playerControlled: false, seed: 5 });
  store.actors[bystander.id] = bystander;

  // With only a neutral bystander in scene, party companion has no enemy-targeted combat actions
  const ally = createInitialActor(loaded.compiled, 'comp_ally', 'Sera', { role: 'companion', faction: 'party', playerControlled: false, seed: 6 });
  store.actors[ally.id] = ally;
  const allyNoEnemy = getEligibleAiTurnActions(loaded.compiled, store, ally, createRng(1));
  assert.ok(!allyNoEnemy.some((x) => x.def.id === 'ai_strike'), 'Party AI must not target neutral bystander');

  // Neutral actor itself has no enemy-targeted actions
  const neutralActs = getEligibleAiTurnActions(loaded.compiled, store, bystander, createRng(1));
  assert.ok(!neutralActs.some((x) => x.def.id === 'ai_strike'), 'Neutral AI must not initiate enemy strikes');

  // Once a hostile enters, both party and hostile fight each other while leaving bystander untouched
  const raider = createInitialActor(loaded.compiled, 'cr_raider', 'Raider', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 7 });
  store.actors[raider.id] = raider;
  const bystanderStartHp = bystander.res.hp;
  for (let i = 0; i < 6; i++) {
    store.activeActorId = raider.id;
    await runAiTurnAction(loaded.compiled, store, { rng: createRng(100 + i) });
    store.activeActorId = ally.id;
    await runAiTurnAction(loaded.compiled, store, { rng: createRng(200 + i) });
  }
  assert.equal(bystander.res.hp, bystanderStartHp, 'Neutral bystander HP must remain untouched');
});

test('header splits enemies into a separate Foes sub-bar and displays a non-clickable combat Turn Order bar', async () => {
  const loaded = await loadTriState();
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { startTurnTracker } = await loadSrc('engine/turns.ts');
  const { renderSidebarHeader } = await loadSrc('ui/headerAndBar.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const hero = store.actors[store.activeActorId];
  hero.faction = 'party';
  const ally = createInitialActor(loaded.compiled, 'comp_sera', 'Sera', { role: 'companion', faction: 'party', playerControlled: false, seed: 2 });
  store.actors[ally.id] = ally;

  // Without enemies: no Foes sub-bar
  const quietHeader = renderSidebarHeader(loaded.compiled, store, {});
  const quietRows = quietHeader.filter((n) => n.type === 'row');
  assert.ok(!quietRows.some((r) => (r.content || []).some((c) => c.type === 'text' && c.text === 'Foes:')), 'No Foes bar when no enemies in scene');

  // Add 2 hostile enemies (including a 2-pass boss vs 3-person party)
  const ally2 = createInitialActor(loaded.compiled, 'comp_bram', 'Bram', { role: 'companion', faction: 'party', playerControlled: false, seed: 3 });
  store.actors[ally2.id] = ally2;
  const goblin = createInitialActor(loaded.compiled, 'foe_gob', 'Goblin', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 4 });
  const boss = createInitialActor(loaded.compiled, 'foe_boss', 'Warlord', { role: 'creature', faction: 'hostile', playerControlled: false, seed: 5 });
  boss.flags.roleTemplate = 'boss';
  store.actors[goblin.id] = goblin;
  store.actors[boss.id] = boss;

  const headerNoTurns = renderSidebarHeader(loaded.compiled, store, {});
  const rows = headerNoTurns.filter((n) => n.type === 'row');
  const partyRow = rows.find((r) => (r.content || []).some((c) => c.type === 'button' && c.text.includes('Hero')));
  const foeRow = rows.find((r) => (r.content || []).some((c) => c.type === 'text' && c.text === 'Foes:'));
  assert.ok(partyRow, 'Expected party switcher row');
  assert.ok(foeRow, 'Expected separate Foes sub-bar row');
  assert.ok(partyRow !== foeRow, 'Party and Foes must be separate rows');
  const partyTexts = partyRow.content.map((c) => c.text || '').join('|');
  const foeTexts = foeRow.content.map((c) => c.text || '').join('|');
  assert.ok(partyTexts.includes('Sera') && partyTexts.includes('Bram'));
  assert.ok(!partyTexts.includes('Goblin') && !partyTexts.includes('Warlord'), `Enemies leaked into party bar: ${partyTexts}`);
  assert.ok(foeTexts.includes('Goblin') && foeTexts.includes('Warlord'));
  assert.ok(!foeTexts.includes('Hero') && !foeTexts.includes('Sera'), `Party leaked into foes bar: ${foeTexts}`);

  // Start combat turns: non-clickable Turn Order bar appears across tabs
  startTurnTracker(loaded.compiled, store, { rng: createRng(12) });
  for (const tab of ['play', 'roll', 'sheet']) {
    store.ui.activeTab = tab;
    const panel = renderSidebarPanel(loaded.compiled, store, {});
    const allNodes = collectUiNodes(panel);
    assert.ok(allNodes.length <= 120, `tab=${tab} exceeded 120 nodes: ${allNodes.length}`);
    for (const n of allNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);

    const hdr = renderSidebarHeader(loaded.compiled, store, {});
    const orderBox = hdr.find((n) => n.type === 'container' && (n.content || []).some((c) => c.type === 'text' && String(c.text).startsWith('Turn Order (R')));
    assert.ok(orderBox, `tab=${tab} missing Turn Order box`);
    assert.equal(orderBox.content.length, 1);
    assert.equal(orderBox.content[0].type, 'text');
    assert.equal(orderBox.content[0].callback, undefined);
    assert.equal(orderBox.callback, undefined);
    const txt = orderBox.content[0].text;
    assert.ok(txt.includes('▶') && txt.includes('→'), `Unexpected turn order text: ${txt}`);
    assert.ok(txt.includes('(P2)'), `Expected multi-pass boss (P2) in Turn Order: ${txt}`);
  }
});
