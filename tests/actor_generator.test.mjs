import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = process.cwd();
const TRI_LB_PATH = path.join(ROOT, 'lorebooks', 'tri_state_core.lorebook');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');

async function loadLorebook(lbPath) {
  const lb = JSON.parse(fs.readFileSync(lbPath, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, loaded.errors.join('; '));
  return { loaded, mock };
}

test('Tri-State compositional generation: Civilian Child, Elite Large Young Apex, Mindless Construct, and Lv.6 Courtier', async () => {
  const { loaded } = await loadLorebook(TRI_LB_PATH);
  const { generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { getEffectiveResources } = await loadSrc('manifest/rolesClasses.ts');
  const { getActorComputed } = await loadSrc('state/cache.ts');
  const { computeSkillMod } = await loadSrc('engine/tracksSocial.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });

  // 1. Civilian Child: mortal age deltas, allowIntimate === 0, 1 trained skill
  const child = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Pip',
      role: 'npc',
      axisValues: { roleTemplate: 'civilian', ageCurve: 'child', size: 'small', susceptibility: 'vulnerable' },
    },
    { rng: createRng(1), commit: true, switchTo: false }
  );
  assert.equal(child.ok, true);
  assert.equal(child.actor.attr.might, 5, 'Child might should be 10 - 5');
  assert.equal(child.actor.attr.vigor, 7, 'Child vigor should be 10 - 3');
  assert.equal(child.actor.flags.allowIntimate, 0);
  const childSkills = Object.keys(child.actor.skillState).filter((k) => child.actor.skillState[k].pts > 0);
  assert.equal(childSkills.length, 1, `Expected 1 trained skill for civilian, got ${childSkills.length}`);

  // 2. Lv.9 Elite Large Young Apex creature: stacked HP mult, ward shield, naturalArmor+evasionMod, stealthMod, reachFt
  const apex = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Drakefang',
      role: 'creature',
      axisValues: { roleTemplate: 'elite', apexAge: 'young', size: 'large', susceptibility: 'stoic' },
    },
    { rng: createRng(2), commit: true, switchTo: false }
  );
  assert.equal(apex.actor.level, 9, 'Young Apex should auto-set level to targetLevel 9');
  assert.equal(apex.actor.flags.reachFt, 10);
  assert.ok(apex.actor.shields?.ward && apex.actor.shields.ward.max > 0, 'Elite should receive a ward shield');
  const apexComp = getActorComputed(loaded.compiled, store, apex.actor.id);
  // evasionMod (-1) + naturalArmor (+3) = +2
  assert.equal(apex.actor.profileMods?.derivedMods?.evasion, 2);
  assert.equal(apex.actor.profileMods?.skillMods?.stealth, -2);
  assert.ok(apexComp.derived.evasion >= 10);
  assert.equal(computeSkillMod(loaded.compiled, store, apex.actor.id, 'stealth'), apexComp.mod.grace - 2);

  // 3. Immune (Mindless) creature: composure & arousal omitted
  const ooze = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Slime Cube',
      role: 'creature',
      axisValues: { roleTemplate: 'minion', apexAge: 'none', size: 'medium', susceptibility: 'immune' },
    },
    { rng: createRng(3), commit: true, switchTo: false }
  );
  const oozeRes = getEffectiveResources(loaded.compiled, ooze.actor).map((r) => r.key);
  assert.ok(!oozeRes.includes('composure'), 'Mindless should omit composure');
  assert.ok(!oozeRes.includes('arousal'), 'Mindless should omit arousal');
  assert.equal(ooze.actor.res.composure, undefined);
  assert.equal(ooze.actor.res.arousal, undefined);

  // 4. Lv.6 Standard Courtier: even-level bumps, T2 gearTier, starter items, skills
  const courtier = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Lady Vivienne',
      role: 'npc',
      level: 6,
      archetype: 'courtier',
      axisValues: { roleTemplate: 'standard', ageCurve: 'adult', size: 'medium', susceptibility: 'standard' },
    },
    { rng: createRng(4), commit: true, switchTo: true }
  );
  assert.equal(courtier.actor.level, 6);
  assert.equal(courtier.actor.flags.gearTier, 'T2');
  assert.ok(courtier.actor.attr.allure >= 15, `Lv.6 Courtier allure should scale above base 14, got ${courtier.actor.attr.allure}`);
  assert.ok(courtier.actor.inventory.some((i) => i.key === 'formal_outfit'));
});

test('AI Actor prompt & parser sanitize roles, axes, attributes, items, and appearance slots', async () => {
  const { loaded } = await loadLorebook(TRI_LB_PATH);
  const { buildAiActorPrompt, parseAiActorJson, generateActorFromSpec } = await loadSrc('engine/actorGenerator.ts');
  const { APPEARANCE_SLOT_DEFS } = await loadSrc('core/appearanceSlots.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const prompt = buildAiActorPrompt(loaded.compiled, store, {
    concept: 'Stern tavern keeper who smuggles relics',
    roleHint: 'npc',
    levelHint: 3,
  });
  assert.ok(prompt.systemPrompt.includes(`Valid appearance slots (all ${APPEARANCE_SLOT_DEFS.length}):`));
  assert.ok(prompt.systemPrompt.includes('roleTemplate'));
  assert.ok(prompt.systemPrompt.includes('Captain Henrik Hale'));

  const raw = '```json\n{"name":"Bram","role":"invalid_role","level":4,"archetype":"vanguard","axisValues":{"roleTemplate":"elite","size":"bogus_size","susceptibility":"stoic"},"attrPriorities":["MIGHT","fake_attr"],"grantItems":["balanced_blade","missing_item"],"appearance":[{"slot":"not_a_slot","prose":"scarred brow","imageTags":"scar, beard"}],"aiBehaviorHint":"Watches every exit."}\n```';
  const parsed = parseAiActorJson(raw, loaded.compiled, { role: 'npc' });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.spec.role, 'npc');
  assert.equal(parsed.spec.axisValues.size, 'medium');
  assert.deepEqual(parsed.spec.attrPriorities, ['might']);
  assert.deepEqual(parsed.spec.grantItems, ['balanced_blade']);
  assert.equal(parsed.spec.extraAppearance[0].slot, 'other');

  const gen = generateActorFromSpec(loaded.compiled, store, parsed.spec, { commit: true, switchTo: true });
  const app = buildCharacterAppearance(loaded.compiled, store, { actorId: gen.actor.id });
  assert.ok(app.prose.includes('scarred brow'), app.prose);
  assert.ok(app.imageTags.includes('scar'), app.imageTags);
});

test('Observer auto-suggests new NPCs, skips existing cast, and renders compact header banner', async () => {
  const { loaded } = await loadLorebook(TRI_LB_PATH);
  const { buildObserverPrompt, parseAndClampObserverJson, applyObserverResult } = await loadSrc('narrative/observer.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { renderSidebarHeader } = await loadSrc('ui/headerAndBar.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Hero' });
  const prompt = buildObserverPrompt(loaded.compiled, store, '', 'A tall merchant named Marcus steps forward.');
  assert.ok(prompt.systemPrompt.includes('newNpc'));

  const parsedNew = parseAndClampObserverJson(
    loaded.compiled,
    store,
    JSON.stringify({ actorDeltas: {}, newNpc: { name: 'Marcus', role: 'npc', concept: 'A cautious relic merchant.' } })
  );
  assert.deepEqual(parsedNew.suggestedNpc, { name: 'Marcus', role: 'npc', concept: 'A cautious relic merchant.' });
  const applied = applyObserverResult(loaded.compiled, store, parsedNew);
  assert.ok(applied.summary.includes('Marcus'));
  assert.equal(store.ui.suggestedNpc.name, 'Marcus');

  const headerNodes = collectUiNodes({ type: 'column', props: {}, children: renderSidebarHeader(loaded.compiled, store, {}) });
  assert.ok(JSON.stringify(headerNodes).includes('Track Marcus?'));

  // Existing cast member should not be re-suggested
  const parsedExisting = parseAndClampObserverJson(
    loaded.compiled,
    store,
    JSON.stringify({ actorDeltas: {}, newNpc: { name: 'Hero', role: 'pc', concept: 'Already tracked.' } })
  );
  assert.equal(parsedExisting.suggestedNpc, null);
});

test('Actor Studio modal views and Cast Roster stay <= 120 nodes on Tri-State and Maid RPG; /npc and /actor commands work', async () => {
  for (const lbPath of [TRI_LB_PATH, MAID_LB_PATH]) {
    const { loaded } = await loadLorebook(lbPath);
    const { createActorGenDraft, buildActorPreview, buildSpecFromDraft } = await loadSrc('engine/actorGenerator.ts');
    const { createInitialStore } = await loadSrc('state/store.ts');
    const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');
    const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');

    const store = createInitialStore(loaded.compiled, { actorName: 'Lead' });
    store.ui.activeTab = 'sheet';

    for (const mode of ['pick_mode', 'npc_builder', 'ai', 'preview']) {
      const draft = createActorGenDraft(loaded.compiled, { mode });
      if (mode === 'preview') {
        draft.preview = buildActorPreview(loaded.compiled, store, buildSpecFromDraft(draft), buildCharacterAppearance);
      }
      store.ui.pendingDecision = { kind: 'actor_gen', prompt: 'Actor Studio', draft };
      const panel = renderSidebarPanel(loaded.compiled, store, {});
      const nodes = collectUiNodes(panel);
      assert.ok(nodes.length <= 120, `${loaded.compiled.id} mode=${mode} exceeded 120 nodes: ${nodes.length}`);
      for (const n of nodes) {
        assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
      }
    }

    // Normal sheet + Cast Roster also stays <= 120
    store.ui.pendingDecision = null;
    const sheetNodes = collectUiNodes(renderSidebarPanel(loaded.compiled, store, {}));
    assert.ok(sheetNodes.length <= 120, `${loaded.compiled.id} sheet exceeded 120 nodes: ${sheetNodes.length}`);

    if (loaded.compiled.id === 'tri_state_core') {
      const presetRes = await runSlashCommand(loaded.compiled, store, '/npc preset apex_boss');
      assert.equal(presetRes.ok, true, presetRes.message);
      const boss = store.actors[store.activeActorId];
      assert.equal(boss.role, 'creature');
      assert.equal(boss.level, 9);

      const genRes = await runSlashCommand(loaded.compiled, store, '/npc gen npc lv=3 template=elite size=small age=mature name=Old_Scout');
      assert.equal(genRes.ok, true, genRes.message);
      assert.equal(store.actors[store.activeActorId].name, 'Old Scout');

      const offRes = await runSlashCommand(loaded.compiled, store, '/actor scene Old Scout off');
      assert.equal(offRes.ok, true, offRes.message);
      assert.equal(store.actors[store.activeActorId].inScene, false);

      const rmRes = await runSlashCommand(loaded.compiled, store, '/actor remove Old Scout');
      assert.equal(rmRes.ok, true, rmRes.message);
      assert.ok(!Object.values(store.actors).some((a) => a.name === 'Old Scout'));
    }
  }
});

test('Generated actors get consistent slot-keyed baseAppearance with Option-1 anatomy occlusion, zero toy collision, and strict juvenile safety gate', async () => {
  const { loaded } = await loadLorebook(TRI_LB_PATH);
  const { generateActorFromSpec, parseAiActorJson } = await loadSrc('engine/actorGenerator.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { grantCatalogItem } = await loadSrc('engine/itemsFacilities.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const store = createInitialStore(loaded.compiled, { actorName: 'Lead' });

  // 1. Adult NPC receives all 8 frozen base appearance entries (including Option-1 anatomy_* slots)
  const adult = generateActorFromSpec(
    loaded.compiled,
    store,
    {
      name: 'Lyra',
      role: 'npc',
      level: 2,
      axisValues: { roleTemplate: 'standard', ageCurve: 'adult', size: 'medium', susceptibility: 'standard' },
      extraAppearance: [{ slot: 'hair_color', prose: 'indigo hair', imageTags: 'indigo hair', priority: 35 }],
    },
    { rng: createRng(7), commit: true, switchTo: true }
  );
  const entries = adult.actor.profileMods?.appearanceEntries || [];
  const bySlot = new Map(entries.map((e) => [e.slot, e]));
  for (const s of ['build', 'skin', 'hair_color', 'hair_style', 'eye_color', 'anatomy_chest', 'anatomy_front', 'anatomy_rear']) {
    assert.ok(bySlot.has(s), `Missing generated base appearance slot '${s}'`);
  }
  assert.equal(bySlot.get('hair_color').prose, 'indigo hair', 'Explicit extraAppearance should override pool roll');

  // 2. While clothed in everyday_top + everyday_bottom, anatomy_* stays occluded while identity shows
  grantCatalogItem(loaded.compiled, store, adult.actor.id, 'everyday_top', { autoEquip: true });
  grantCatalogItem(loaded.compiled, store, adult.actor.id, 'everyday_bottom', { autoEquip: true });
  const clothedApp = buildCharacterAppearance(loaded.compiled, store, { actorId: adult.actor.id });
  assert.ok(clothedApp.prose.includes('indigo hair'), clothedApp.prose);
  assert.ok(clothedApp.prose.includes(bySlot.get('eye_color').prose), clothedApp.prose);
  assert.ok(!clothedApp.prose.includes(bySlot.get('anatomy_chest').prose), `Clothed should occlude anatomy_chest: ${clothedApp.prose}`);
  assert.ok(!clothedApp.prose.includes(bySlot.get('anatomy_front').prose), `Clothed should occlude anatomy_front: ${clothedApp.prose}`);
  assert.ok(!clothedApp.prose.includes(bySlot.get('anatomy_rear').prose), `Clothed should occlude anatomy_rear: ${clothedApp.prose}`);

  // 3. Unclothed + wearing plugs (intimate_front / intimate_rear): ZERO slot collision!
  for (const inv of adult.actor.inventory) inv.equipped = false;
  grantCatalogItem(loaded.compiled, store, adult.actor.id, 'vibrating_insert', { autoEquip: true });
  grantCatalogItem(loaded.compiled, store, adult.actor.id, 'tail_plug', { autoEquip: true });
  store.stateRev++;
  const nudeWithToys = buildCharacterAppearance(loaded.compiled, store, { actorId: adult.actor.id });
  assert.ok(nudeWithToys.prose.includes(bySlot.get('anatomy_chest').prose), nudeWithToys.prose);
  assert.ok(nudeWithToys.prose.includes(bySlot.get('anatomy_front').prose), `Missing anatomy_front alongside vibrating_insert: ${nudeWithToys.prose}`);
  assert.ok(nudeWithToys.prose.includes(bySlot.get('anatomy_rear').prose), `Missing anatomy_rear alongside tail_plug: ${nudeWithToys.prose}`);
  assert.ok(nudeWithToys.prose.includes('pulsing insert'), `Missing vibrating_insert prose: ${nudeWithToys.prose}`);
  assert.ok(nudeWithToys.prose.includes('tail plug'), `Missing tail_plug prose: ${nudeWithToys.prose}`);

  // 4. Equipping pelvis_gear (chastity_lock_belt) occludes anatomy_front, anatomy_rear, and both inserts together
  grantCatalogItem(loaded.compiled, store, adult.actor.id, 'chastity_lock_belt', { autoEquip: true });
  store.stateRev++;
  const lockedApp = buildCharacterAppearance(loaded.compiled, store, { actorId: adult.actor.id });
  assert.ok(lockedApp.prose.includes('chastity belt'), lockedApp.prose);
  assert.ok(!lockedApp.prose.includes(bySlot.get('anatomy_front').prose), lockedApp.prose);
  assert.ok(!lockedApp.prose.includes(bySlot.get('anatomy_rear').prose), lockedApp.prose);
  assert.ok(!lockedApp.prose.includes('pulsing insert'), lockedApp.prose);
  assert.ok(!lockedApp.prose.includes('tail plug'), lockedApp.prose);

  // 5. Hard juvenile safety gate: child/teen NEVER receive anatomy_* or intimate_* slots even if injected
  for (const ageCurve of ['child', 'teen']) {
    const parsedJuv = parseAiActorJson(
      JSON.stringify({
        name: `Young ${ageCurve}`,
        role: 'npc',
        axisValues: { roleTemplate: 'civilian', ageCurve, size: ageCurve === 'child' ? 'small' : 'medium' },
        appearance: [
          { slot: 'eye_color', prose: 'bright hazel eyes' },
          { slot: 'anatomy_chest', prose: 'SHOULD BE BLOCKED' },
          { slot: 'anatomy_front', prose: 'SHOULD BE BLOCKED' },
          { slot: 'intimate_front', prose: 'SHOULD BE BLOCKED' },
        ],
      }),
      loaded.compiled,
      { role: 'npc' }
    );
    assert.equal(parsedJuv.ok, true);
    assert.ok(parsedJuv.spec.extraAppearance.every((e) => e.slot === 'eye_color'), `parseAiActorJson leaked adult slot for ${ageCurve}`);

    const juv = generateActorFromSpec(
      loaded.compiled,
      store,
      {
        name: `Gen ${ageCurve}`,
        role: 'npc',
        axisValues: { roleTemplate: 'civilian', ageCurve, size: ageCurve === 'child' ? 'small' : 'medium' },
        extraAppearance: [
          { slot: 'anatomy_chest', prose: 'SHOULD BE BLOCKED' },
          { slot: 'intimate_rear', prose: 'SHOULD BE BLOCKED' },
        ],
      },
      { rng: createRng(11), commit: false }
    );
    const juvSlots = (juv.actor.profileMods?.appearanceEntries || []).map((e) => e.slot);
    assert.ok(juvSlots.includes('hair_color') && juvSlots.includes('eye_color'));
    for (const forbidden of ['anatomy_chest', 'anatomy_front', 'anatomy_rear', 'chest_under', 'intimate_front', 'intimate_rear']) {
      assert.ok(!juvSlots.includes(forbidden), `Juvenile '${ageCurve}' must never receive slot '${forbidden}'`);
    }
  }

  // 6. Creatures do not receive humanoid appearancePools
  const creature = generateActorFromSpec(
    loaded.compiled,
    store,
    { name: 'Bog Drake', role: 'creature', axisValues: { roleTemplate: 'minion', apexAge: 'none', size: 'large', susceptibility: 'standard' } },
    { rng: createRng(13), commit: false }
  );
  const cSlots = (creature.actor.profileMods?.appearanceEntries || []).map((e) => e.slot);
  assert.ok(!cSlots.includes('hair_color') && !cSlots.includes('anatomy_chest'), `Creature should skip humanoid pools: ${cSlots}`);
});

test('Adult appearance gate is lorebook-agnostic via axis flag projection and custom manifest expressions', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const {
    createActorGenDraft,
    isDraftAdultAppearanceAllowed,
    pruneDraftAppearance,
    parseAiActorJson,
    generateActorFromSpec,
  } = await loadSrc('engine/actorGenerator.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const customManifest = {
    schemaVersion: 21,
    id: 'custom_gate_test',
    name: 'Custom Gate Test',
    version: '1.0.0',
    attributes: [{ key: 'body', label: 'Body', shortLabel: 'BDY', min: 1, max: 20, defaultValue: 10, modExpr: 'val - 10' }],
    resources: [{ key: 'hp', label: 'HP', kind: 'pool', maxExpr: '10', startExpr: 'max' }],
    roles: { npc: { label: 'NPC', defaultPlayerControlled: false } },
    tables: {
      origin_tbl: {
        id: 'origin_tbl',
        label: 'Origin',
        kind: 'list_1d',
        dice: '1d3',
        entries: [
          { range: '1', label: 'Adult Human', values: { key: 'adult_human', isConstruct: 0, underage: 0 } },
          { range: '2', label: 'Automaton', values: { key: 'automaton', isConstruct: 1, underage: 0 } },
          { range: '3', label: 'Apprentice', values: { key: 'apprentice', isConstruct: 0, underage: 1 } },
        ],
      },
      pool_eye: {
        id: 'pool_eye',
        label: 'Eyes',
        kind: 'list_1d',
        dice: '1d1',
        entries: [{ range: '1', label: 'Blue', values: { key: 'blue', prose: 'blue eyes' } }],
      },
      pool_mark: {
        id: 'pool_mark',
        label: 'Markings',
        kind: 'list_1d',
        dice: '1d1',
        entries: [{ range: '1', label: 'Sigil', values: { key: 'sigil', prose: 'glowing sigil' } }],
      },
    },
    appearanceConfig: {
      adultOnlySlots: ['markings'],
    },
    actorGenerator: {
      enabled: true,
      juvenileWhenExpr: 'flags.underage == 1',
      suppressAdultAppearanceWhenExpr: 'flags.isConstruct > 0',
      axes: [
        {
          key: 'origin',
          label: 'Origin',
          tableId: 'origin_tbl',
          defaultEntryKey: 'adult_human',
          effects: { flagKeys: ['isConstruct', 'underage'] },
        },
      ],
      appearancePools: [
        { slot: 'eye_color', tableId: 'pool_eye', priority: 30 },
        { slot: 'markings', tableId: 'pool_mark', adultOnly: true, priority: 30 },
      ],
    },
  };

  const compiled = compileRuleset(customManifest);
  const store = createInitialStore(compiled, { actorName: 'Lead' });

  // Adult human allows custom adultOnly slot ('markings')
  const adultDraft = createActorGenDraft(compiled, { role: 'npc', axisValues: { origin: 'adult_human' } });
  assert.equal(isDraftAdultAppearanceAllowed(compiled, adultDraft), true);

  // Automaton projects isConstruct=1 -> suppresses adultOnly pool without Tri-State 'mindless' or 'susceptibility'
  const botDraft = createActorGenDraft(compiled, {
    role: 'npc',
    axisValues: { origin: 'automaton' },
    appearanceSelections: { eye_color: 'blue', markings: 'sigil' },
  });
  assert.equal(isDraftAdultAppearanceAllowed(compiled, botDraft), false);
  pruneDraftAppearance(compiled, botDraft);
  assert.equal(botDraft.appearanceSelections.eye_color, 'blue');
  assert.equal(botDraft.appearanceSelections.markings, undefined);

  // Apprentice projects underage=1 -> parseAiActorJson and generateActorFromSpec strip custom adultOnlySlots ('markings')
  const parsedApp = parseAiActorJson(
    JSON.stringify({
      name: 'Pip',
      role: 'npc',
      axisValues: { origin: 'apprentice' },
      appearance: [
        { slot: 'eye_color', prose: 'green eyes' },
        { slot: 'markings', prose: 'BLOCKED' },
      ],
    }),
    compiled,
    { role: 'npc' }
  );
  assert.equal(parsedApp.ok, true);
  assert.deepEqual(parsedApp.spec.extraAppearance.map((e) => e.slot), ['eye_color']);

  const genApp = generateActorFromSpec(compiled, store, parsedApp.spec, { rng: createRng(1), commit: false }).actor;
  assert.ok(!(genApp.profileMods?.appearanceEntries || []).some((e) => e.slot === 'markings'));

  // Minimal fallback when lorebook omits suppressAdultAppearanceWhenExpr & juvenileWhenExpr
  const fallbackCompiled = compileRuleset({
    ...customManifest,
    actorGenerator: {
      ...customManifest.actorGenerator,
      juvenileWhenExpr: undefined,
      suppressAdultAppearanceWhenExpr: undefined,
    },
  });
  const susDraft = createActorGenDraft(fallbackCompiled, {
    role: 'npc',
    axisValues: { origin: 'adult_human', susceptibility: 'immune' },
  });
  assert.equal(isDraftAdultAppearanceAllowed(fallbackCompiled, susDraft), true, 'Omitting suppressAdultAppearanceWhenExpr must not hardcode susceptibility=immune');
  const underageFallback = createActorGenDraft(fallbackCompiled, { role: 'npc', age: 15, axisValues: { origin: 'adult_human' } });
  assert.equal(isDraftAdultAppearanceAllowed(fallbackCompiled, underageFallback), false, 'Omitting juvenileWhenExpr must keep generic age < 18 floor');
});
