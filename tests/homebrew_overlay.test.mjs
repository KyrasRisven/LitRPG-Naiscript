import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = process.cwd();
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');
const DND_LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');

test('Maid RPG: custom Costume created via wizard draft persists to Lorebook overlay, hot-recompiles without clearing characters, and equips with V5 tags', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook, saveLorebookOverlay } = await loadSrc('host/lorebook.ts');
  const { createHomebrewDraft, buildDefFromHomebrewDraft, upsertOverlayEntry, createEmptyOverlay } = await loadSrc('engine/homebrew.ts');
  const { validateOverlayEntryAgainstBase } = await loadSrc('manifest/validator.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { equipCostume } = await loadSrc('engine/itemsFacilities.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, loaded.errors.join('; '));

  const types = loaded.compiled.manifest.contentCreator.types;
  const costumeType = types.find((t) => t.id === 'costume');
  assert.ok(costumeType, 'Maid RPG must declare costume contentCreator type');

  const draft = createHomebrewDraft(loaded.baseManifest, costumeType);
  draft.name = 'Idol Dress';
  draft.summary = 'Sparkly stage costume (+1 die on action).';
  draft.costExpr = '12';
  draft.slot = 'full_outfit';
  draft.prose = 'wearing a sparkling frilled idol stage dress';
  draft.imageTags = 'idol dress, star ornaments, microphone';
  draft.checkId = 'action';
  draft.dieMod = 1;

  const built = buildDefFromHomebrewDraft(loaded.baseManifest, draft);
  assert.equal(built.key, 'hb_idol_dress');
  assert.equal(built.section, 'items');

  const rep = validateOverlayEntryAgainstBase(loaded.baseManifest, null, built.section, built.key, built.def);
  assert.equal(rep.ok, true, rep.errors.join('; '));

  const overlay = upsertOverlayEntry(createEmptyOverlay('maid_rpg'), 'maid_rpg', built.section, built.key, built.def, 'costume');
  const saved = await saveLorebookOverlay(mock.api, {
    categoryId: loaded.activeCategoryId,
    rulesetId: 'maid_rpg',
    rulesetName: loaded.baseManifest.name,
    overlay,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.persistedTo, 'lorebook');

  const ovEntry = mock.state.entries.find((e) => e.text.includes('LITRPG_LB_RULESET_OVERLAY'));
  assert.ok(ovEntry, 'Overlay entry must be created in Lorebook');
  assert.equal(ovEntry.enabled, false, 'Overlay entry must stay disabled');
  assert.equal(ovEntry.category, loaded.activeCategoryId);

  // Reload from Lorebook -> automatically merges overlay
  const reloaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(reloaded.ok, true, reloaded.errors.join('; '));
  assert.ok(reloaded.compiled.manifest.items.hb_idol_dress, 'Reloaded manifest must include custom costume');

  const store = createInitialStore(reloaded.compiled, { actorName: 'Mina' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  maid.res.favor = 30;
  const eq = equipCostume(reloaded.compiled, store, maid.id, 'hb_idol_dress');
  assert.equal(eq.ok, true, eq.message);
  assert.equal(maid.res.favor, 18, 'Custom costume should deduct its 12 Favor cost');

  const app = buildCharacterAppearance(reloaded.compiled, store, { actorId: maid.id });
  assert.ok(app.imageTags.includes('idol dress'), `Missing custom costume tags: ${app.imageTags}`);
});

test('D&D 5.5: custom Weapon & Feat (via powers + /feat alias), tableAdditions, and strict stock-override protection', async () => {
  const lb = JSON.parse(fs.readFileSync(DND_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook, saveLorebookOverlay } = await loadSrc('host/lorebook.ts');
  const { createHomebrewDraft, buildDefFromHomebrewDraft, upsertOverlayEntry, removeOverlayEntry, createEmptyOverlay } = await loadSrc('engine/homebrew.ts');
  const { validateOverlayEntryAgainstBase } = await loadSrc('manifest/validator.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');
  const { rollTable } = await loadSrc('engine/tablesDecks.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, loaded.errors.join('; '));

  // Strict new-entries-only guard rejects overriding stock keys
  const stockItemKey = Object.keys(loaded.baseManifest.items)[0];
  const badStock = validateOverlayEntryAgainstBase(loaded.baseManifest, null, 'items', stockItemKey, { name: 'Hacked', summary: 'Nope' });
  assert.equal(badStock.ok, false);
  assert.ok(badStock.errors.some((e) => e.includes('stock base entry')));

  // Build custom Weapon + Feat (power)
  const types = loaded.compiled.manifest.contentCreator.types;
  const featType = types.find((t) => t.id === 'feat');
  const featDraft = createHomebrewDraft(loaded.baseManifest, featType);
  featDraft.name = 'Alertness Plus';
  featDraft.summary = '+2 to checks and heightened vigilance.';
  featDraft.statMods = { WIS: 2 };
  featDraft.hasActiveAction = true;
  featDraft.actionLabel = 'Scan Room';
  const builtFeat = buildDefFromHomebrewDraft(loaded.baseManifest, featDraft);
  assert.equal(builtFeat.section, 'powers');
  assert.equal(builtFeat.def.powerCategory, 'feat');

  // Build table addition
  const tblId = Object.keys(loaded.baseManifest.tables).find((tid) => loaded.baseManifest.tables[tid].kind === 'list_1d');
  assert.ok(tblId);
  const origCount = loaded.baseManifest.tables[tblId].entries.length;
  let ov = upsertOverlayEntry(createEmptyOverlay('dnd55_srd'), 'dnd55_srd', 'powers', builtFeat.key, builtFeat.def, 'feat');
  ov = upsertOverlayEntry(ov, 'dnd55_srd', 'tableAdditions', tblId, { id: 'hb_custom_row', label: 'A glowing homebrew relic appears!' }, 'table_entry');

  // Save & update (verifies no duplicate overlay entries created)
  const s1 = await saveLorebookOverlay(mock.api, { categoryId: loaded.activeCategoryId, rulesetId: 'dnd55_srd', rulesetName: loaded.baseManifest.name, overlay: ov });
  const s2 = await saveLorebookOverlay(mock.api, { categoryId: loaded.activeCategoryId, rulesetId: 'dnd55_srd', rulesetName: loaded.baseManifest.name, overlay: ov, existingEntryId: s1.entryId });
  assert.equal(s1.entryId, s2.entryId);
  assert.equal(mock.state.entries.filter((e) => e.text.includes('LITRPG_LB_RULESET_OVERLAY')).length, 1);

  const reloaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(reloaded.ok, true);
  assert.equal(reloaded.compiled.manifest.tables[tblId].entries.length, origCount + 1);
  const store = createInitialStore(reloaded.compiled, { actorName: 'Elara' });
  const pc = store.actors[store.activeActorId];
  pc.flags.powers = ['Alertness Plus'];
  store.stateRev++;

  const featList = await runSlashCommand(reloaded.compiled, store, '/feat list');
  assert.equal(featList.ok, true);
  assert.ok(featList.message.includes('Alertness Plus'), featList.message);

  const featUse = await runSlashCommand(reloaded.compiled, store, '/feat use Alertness Plus');
  assert.equal(featUse.ok, false); // spaces split args; check by key
  const featUseKey = await runSlashCommand(reloaded.compiled, store, `/feat use ${builtFeat.key}`);
  assert.equal(featUseKey.ok, true, featUseKey.message);

  const rolled = await rollTable(reloaded.compiled, store, tblId, { fixedRoll: origCount + 1 }, { rng: createRng(1) });
  assert.ok(rolled.label.includes('homebrew relic'));

  // Delete removes only custom entry
  const trimmed = removeOverlayEntry(ov, 'powers', builtFeat.key);
  assert.equal(Object.keys(trimmed.powers).length, 0);
  assert.equal(Object.keys(trimmed.tableAdditions).length, 1);
});

test('AI Draft parses valid JSON, sanitizes colliding stock keys, rejects malformed JSON, and Homebrew Studio UI stays <= 120 nodes', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({
    categories: lb.categories,
    entries: lb.entries,
    onGenerate: async () => ({
      text: '```json\n{"key":"c1_15","def":{"name":"Silk Nightgown","summary":"Comfy sheer gown (+1 AFF).","kind":"costume","costumeCategory":"primary","equipCostResource":"favor","equipCostExpr":"8","statMods":{"Affection":1},"appearance":{"slot":"invalid_slot_xyz","prose":"wearing a silk nightgown","imageTags":"nightgown, lace","imageRating":"sensitive"}}}\n```',
    }),
  });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { parseAiHomebrewDraftJson, buildAiHomebrewDraftPrompt, createHomebrewDraft } = await loadSrc('engine/homebrew.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const costumeType = loaded.compiled.manifest.contentCreator.types.find((t) => t.id === 'costume');
  const prompt = buildAiHomebrewDraftPrompt(loaded.baseManifest, costumeType, 'A silky sheer nightgown');
  assert.ok(prompt.systemPrompt.includes('valid JSON'));
  assert.ok(prompt.systemPrompt.includes('favor'));

  // Colliding stock key c1_15 should be sanitized to hb_c1_15 and invalid slot repaired to type default ('full_outfit')
  const aiResp = await mock.api.v1.generate([{ role: 'system', content: prompt.systemPrompt }, { role: 'user', content: prompt.userPrompt }]);
  const parsed = parseAiHomebrewDraftJson(aiResp.text, loaded.baseManifest, null, costumeType);
  assert.equal(parsed.ok, true, parsed.error);
  assert.ok(parsed.key.startsWith('hb_'));
  assert.equal(parsed.def.appearance.slot, 'full_outfit');
  assert.equal(parsed.def.appearance.priority, 82);
  assert.equal(parsed.def.appearance.imageRating, 'sensitive');
  assert.equal(parsed.def.slot, 'primary_costume');
  assert.equal(parsed.def.layerId, 'costume');
  assert.ok(parsed.def.tags.includes('costume'));
  assert.ok(parsed.def.narrative?.proseCue);

  // Malformed JSON fails gracefully
  const bad = parseAiHomebrewDraftJson('not json at all', loaded.baseManifest, null, costumeType);
  assert.equal(bad.ok, false);

  // Every Homebrew Studio view renders valid widgets within <= 120 nodes
  const store = createInitialStore(loaded.compiled, { actorName: 'Sora' });
  store.ui.activeTab = 'system';
  for (const [mode, step] of [
    ['pick_type', 0],
    ['ai', 0],
    ['json', 0],
    ['wizard', 1],
    ['wizard', 2],
    ['preview', 3],
    ['manage', 0],
  ]) {
    const draft = createHomebrewDraft(loaded.compiled.manifest, costumeType);
    draft.mode = mode;
    draft.step = step;
    draft.builtKey = parsed.key;
    draft.builtDef = parsed.def;
    store.ui.pendingDecision = { kind: 'homebrew', draft };
    const panel = renderSidebarPanel(loaded.compiled, store, {});
    const nodes = collectUiNodes(panel);
    assert.ok(nodes.length <= 120, `Homebrew mode=${mode} step=${step} exceeded 120 nodes: ${nodes.length}`);
    for (const n of nodes) {
      assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
    }
  }
});

test('saveLorebookOverlay falls back gracefully to storage_fallback when Lorebook write API is absent', async () => {
  const { saveLorebookOverlay } = await loadSrc('host/lorebook.ts');
  const { createEmptyOverlay } = await loadSrc('engine/homebrew.ts');
  const res = await saveLorebookOverlay({ v1: {} }, {
    categoryId: null,
    rulesetId: 'maid_rpg',
    rulesetName: 'Maid RPG',
    overlay: createEmptyOverlay('maid_rpg'),
  });
  assert.equal(res.ok, true);
  assert.equal(res.persistedTo, 'storage_fallback');
});

test('AI Draft prompt includes all 64 slots, schema hints, aiPromptHint/aiExample, and parser normalizes costumes & prime_cue', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook, saveLorebookOverlay } = await loadSrc('host/lorebook.ts');
  const { buildAiHomebrewDraftPrompt, parseAiHomebrewDraftJson, upsertOverlayEntry, createEmptyOverlay } = await loadSrc('engine/homebrew.ts');
  const { APPEARANCE_SLOT_DEFS } = await loadSrc('core/appearanceSlots.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { equipCostume } = await loadSrc('engine/itemsFacilities.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  const costumeType = loaded.compiled.manifest.contentCreator.types.find((t) => t.id === 'costume');
  assert.ok(costumeType.aiPromptHint, 'Maid RPG costume should define aiPromptHint');
  assert.ok(costumeType.aiExample, 'Maid RPG costume should define aiExample');

  const prompt = buildAiHomebrewDraftPrompt(loaded.baseManifest, costumeType, 'A celestial ribbon gown');
  assert.ok(prompt.systemPrompt.includes(`Valid appearance slots (all ${APPEARANCE_SLOT_DEFS.length}):`));
  for (const def of APPEARANCE_SLOT_DEFS) {
    assert.ok(prompt.systemPrompt.includes(def.id), `Missing slot ${def.id} in AI prompt`);
  }
  assert.ok(prompt.systemPrompt.includes('Costume fields (when kind="costume"):'));
  assert.ok(prompt.systemPrompt.includes('Ruleset guidance:'));
  assert.ok(prompt.systemPrompt.includes('Example valid JSON:'));
  assert.ok(prompt.systemPrompt.includes('hb_starlight_idol_dress'));

  // Primary costume missing slot/layerId/tags/narrative, case-mismatched statMods, invalid occludesSlots/coversSlots, bare prime_cue
  const rawPrimary = JSON.stringify({
    key: 'celestial_gown',
    def: {
      name: 'Celestial Ribbon Gown',
      summary: 'Shimmering night-sky dress.',
      kind: 'costume',
      statMods: { affection: 1, SKILL: 0, Will: 2 },
      appearance: {
        slot: 'full_outfit',
        prose: 'wearing a celestial ribbon gown',
        imageTags: 'starry dress, ribbons',
        occludesSlots: ['outfit_color', 'not_a_real_slot'],
        coversSlots: ['bad_slot'],
      },
      activeActions: [{
        id: 'twirl',
        label: 'Starlight Twirl',
        actions: [{ op: 'prime_cue', textExpr: 'A shower of sparkles swirls around the room.' }],
      }],
    },
  });
  const parsedPrimary = parseAiHomebrewDraftJson(rawPrimary, loaded.baseManifest, null, costumeType);
  assert.equal(parsedPrimary.ok, true, parsedPrimary.error);
  assert.equal(parsedPrimary.def.slot, 'primary_costume');
  assert.equal(parsedPrimary.def.layerId, 'costume');
  assert.deepEqual(parsedPrimary.def.tags, ['costume']);
  assert.deepEqual(parsedPrimary.def.statMods, { Affection: 1, Will: 2 });
  assert.equal(parsedPrimary.def.appearance.priority, 82);
  assert.deepEqual(parsedPrimary.def.appearance.occludesSlots, ['outfit_color']);
  assert.equal(parsedPrimary.def.appearance.coversSlots, undefined);
  assert.equal(parsedPrimary.def.narrative.exposeTo, 'an');
  assert.equal(parsedPrimary.def.activeActions[0].actions[0].textExpr, '"A shower of sparkles swirls around the room."');

  // Accessory costume gets accessory_costume slot & priority 79
  const rawAcc = JSON.stringify({
    key: 'hb_fox_ear_band',
    def: {
      name: 'Fox Ear Headband',
      summary: 'Fluffy ears (+1 Cunning).',
      kind: 'costume',
      costumeCategory: 'accessory',
      statMods: { cunning: 1 },
      appearance: { slot: 'headwear', prose: 'wearing fluffy fox ears', imageTags: 'fox ears' },
    },
  });
  const parsedAcc = parseAiHomebrewDraftJson(rawAcc, loaded.baseManifest, null, costumeType);
  assert.equal(parsedAcc.ok, true, parsedAcc.error);
  assert.equal(parsedAcc.def.slot, 'accessory_costume');
  assert.equal(parsedAcc.def.appearance.priority, 79);
  assert.deepEqual(parsedAcc.def.statMods, { Cunning: 1 });

  // Save AI-drafted costume to overlay, reload, and equip cleanly
  const overlay = upsertOverlayEntry(createEmptyOverlay('maid_rpg'), 'maid_rpg', parsedPrimary.section, parsedPrimary.key, parsedPrimary.def, 'costume');
  await saveLorebookOverlay(mock.api, {
    categoryId: loaded.activeCategoryId,
    rulesetId: 'maid_rpg',
    rulesetName: loaded.baseManifest.name,
    overlay,
  });
  const reloaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(reloaded.ok, true, reloaded.errors.join('; '));
  const store = createInitialStore(reloaded.compiled, { actorName: 'Yuki' });
  const maid = store.actors[store.activeActorId];
  maid.role = 'maid';
  maid.res.favor = 25;
  const eq = equipCostume(reloaded.compiled, store, maid.id, parsedPrimary.key);
  assert.equal(eq.ok, true, eq.message);
  assert.equal(maid.res.favor, 15);
});
