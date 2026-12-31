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
  assert.ok(prompt.systemPrompt.includes('Captain Vane'));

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
