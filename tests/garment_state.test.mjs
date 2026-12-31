import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';
import { DND55_MANIFEST as dndFixture } from './helpers/fixtures.mjs';

function makeGarmentManifest(overrides = {}) {
  const base = structuredClone(dndFixture);
  return {
    ...base,
    id: 'garment_state_test',
    name: 'Garment State Test',
    equipment: {
      layers: [
        { id: 'underwear', label: 'Underwear', order: 1 },
        { id: 'clothing', label: 'Clothing', order: 2, occludesLower: true },
        { id: 'outer', label: 'Outerwear', order: 3, occludesLower: true },
      ],
      slotGroups: [
        {
          id: 'uniform',
          label: 'Outfit',
          penaltiesApplyTo: 'dieMod',
          memorySummaryWhenIntact: 'wearing her neat outfit',
          slots: [
            { key: 'top', label: 'Top', missingPenalty: -1 },
            { key: 'bra', label: 'Bra', missingPenalty: 0 },
          ],
        },
      ],
    },
    items: {
      blouse: {
        key: 'blouse',
        name: 'White Blouse',
        kind: 'equipment',
        slot: 'top',
        layerId: 'clothing',
        summary: 'A fitted white blouse.',
        appearance: {
          slot: 'top',
          prose: 'white blouse',
          imageTags: 'white shirt',
        },
        disheveledAppearance: {
          slot: 'top',
          prose: 'unbuttoned white blouse',
          imageTags: 'unbuttoned shirt, disheveled',
        },
      },
      skirt: {
        key: 'skirt',
        name: 'Pleated Skirt',
        kind: 'equipment',
        slot: 'bottom',
        layerId: 'clothing',
        summary: 'A dark pleated skirt.',
        appearance: {
          slot: 'bottom',
          prose: 'pleated skirt',
          imageTags: 'pleated skirt',
        },
      },
      bra: {
        key: 'bra',
        name: 'Lace Bra',
        kind: 'equipment',
        slot: 'bra',
        layerId: 'underwear',
        summary: 'Delicate lace bra.',
        appearance: {
          slot: 'underwear_top',
          prose: 'lace bra',
          imageTags: 'lace bra',
        },
      },
      coat: {
        key: 'coat',
        name: 'Heavy Coat',
        kind: 'equipment',
        slot: 'coat',
        layerId: 'outer',
        summary: 'A heavy outer coat.',
        appearance: {
          slot: 'outerwear',
          prose: 'heavy coat',
          imageTags: 'coat',
        },
      },
    },
    restraints: {
      enforceOuterLayerOcclusion: true,
      restraints: {},
    },
    sceneModes: {
      social: {
        label: 'Social',
        observer: { trackClothingState: false },
      },
      intimate: {
        label: 'Intimate',
        observer: { trackClothingState: true },
      },
    },
    defaultSceneMode: 'intimate',
    observer: {
      trackedResources: [],
      trackClothingState: true,
      extraJsonFields: {},
      promptRules: [],
      doIntentCategories: [],
    },
    ...overrides,
  };
}

test('Stage 4 validator checks disheveledAppearance, shiftedAppearance, and trackClothingState', async () => {
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  assert.equal(validateManifest(makeGarmentManifest()).ok, true);

  const bad = makeGarmentManifest();
  bad.items.blouse.shiftedAppearance = { slot: 'not_a_real_slot', prose: 'bad' };
  bad.observer.trackClothingState = 'yes';
  const rep = validateManifest(bad);
  assert.equal(rep.ok, false);
  assert.ok(rep.errors.some((e) => e.includes('shiftedAppearance.slot')));
  assert.ok(rep.errors.some((e) => e.includes('observer.trackClothingState')));
});

test('Stage 4 setSlotGarmentState enforces occlusion, curse, and lock guardrails and tidyActorClothing resets safely', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { equipItem, getItemGarmentState, setSlotGarmentState, tidyActorClothing } = await loadSrc('engine/bodyGear.ts');

  const compiled = compileRuleset(makeGarmentManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];

  equipItem(compiled, store, a.id, { key: 'bra', name: 'Lace Bra', slot: 'bra', layerId: 'underwear' });
  equipItem(compiled, store, a.id, { key: 'blouse', name: 'White Blouse', slot: 'top', layerId: 'clothing' });
  equipItem(compiled, store, a.id, { key: 'skirt', name: 'Pleated Skirt', slot: 'bottom', layerId: 'clothing' });
  equipItem(compiled, store, a.id, { key: 'collar', name: 'Locked Collar', slot: 'neck', layerId: 'clothing', locked: true });
  equipItem(compiled, store, a.id, {
    key: 'cursed_top',
    name: 'Cursed Ribbon',
    slot: 'ribbon',
    layerId: 'clothing',
    curse: { bindOnEquip: true, removalRules: [] },
  });

  // Bra is occluded by blouse (clothing layer > underwear layer with occludesLower: true)
  const occRes = setSlotGarmentState(compiled, store, a.id, 'bra', 'shifted');
  assert.equal(occRes.ok, false);
  assert.equal(occRes.reason, 'occluded');

  // Locked item cannot shift or be removed
  const lockRes = setSlotGarmentState(compiled, store, a.id, 'neck', 'removed');
  assert.equal(lockRes.ok, false);
  assert.equal(lockRes.reason, 'locked');

  // Cursed item cannot be removed
  const curseRes = setSlotGarmentState(compiled, store, a.id, 'ribbon', 'removed');
  assert.equal(curseRes.ok, false);
  assert.equal(curseRes.reason, 'cursed');

  // Blouse can be disheveled, skirt shifted, then removed
  assert.equal(setSlotGarmentState(compiled, store, a.id, 'top', 'disheveled').ok, true);
  assert.equal(setSlotGarmentState(compiled, store, a.id, 'bottom', 'shifted').ok, true);
  const blouse = a.inventory.find((i) => i.slot === 'top');
  const skirt = a.inventory.find((i) => i.slot === 'bottom');
  assert.equal(getItemGarmentState(blouse), 'disheveled');
  assert.equal(getItemGarmentState(skirt), 'shifted');

  // Damaged disheveled item is skipped by tidyActorClothing
  blouse.damaged = true;
  const tidy1 = tidyActorClothing(compiled, store, a.id);
  assert.deepEqual(tidy1.tidied, ['Pleated Skirt']);
  assert.deepEqual(tidy1.skipped, ['White Blouse']);
  assert.equal(getItemGarmentState(skirt), 'intact');
  assert.equal(getItemGarmentState(blouse), 'disheveled');

  // Removing skirt and calling tidy with includeRemoved: true restores it
  assert.equal(setSlotGarmentState(compiled, store, a.id, 'bottom', 'removed').ok, true);
  assert.equal(skirt.equipped, false);
  const tidy2 = tidyActorClothing(compiled, store, a.id, { includeRemoved: true });
  assert.deepEqual(tidy2.tidied, ['Pleated Skirt']);
  assert.equal(skirt.equipped, true);
  assert.equal(getItemGarmentState(skirt), 'intact');
});

test('Stage 4 appearance and contextBuilder reflect disheveled/shifted states and reveal underlayers', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { equipItem, setSlotGarmentState } = await loadSrc('engine/bodyGear.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');

  const compiled = compileRuleset(makeGarmentManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];

  equipItem(compiled, store, a.id, { key: 'bra', name: 'Lace Bra', slot: 'bra', layerId: 'underwear' });
  equipItem(compiled, store, a.id, { key: 'blouse', name: 'White Blouse', slot: 'top', layerId: 'clothing' });

  // Intact: blouse occludes bra and memory collapses to intact summary
  let app = buildCharacterAppearance(compiled, store, { actorId: a.id });
  assert.ok(app.prose.includes('white blouse'));
  assert.ok(!app.prose.includes('lace bra'));
  assert.ok(buildMemoryBlock(compiled, store).includes('wearing her neat outfit'));

  // Disheveled: uses custom disheveledAppearance and stops collapsing intact summary
  setSlotGarmentState(compiled, store, a.id, 'top', 'disheveled');
  app = buildCharacterAppearance(compiled, store, { actorId: a.id });
  assert.ok(app.prose.includes('unbuttoned white blouse'));
  assert.ok(app.imageTags.includes('disheveled'));
  const dishMem = buildMemoryBlock(compiled, store);
  assert.ok(!dishMem.includes('wearing her neat outfit'));
  assert.ok(dishMem.includes('White Blouse (disheveled)'));

  // Shifted: reveals underlayer (lace bra) via showBeneath: true and appends default cues
  setSlotGarmentState(compiled, store, a.id, 'top', 'shifted');
  app = buildCharacterAppearance(compiled, store, { actorId: a.id });
  assert.ok(app.prose.includes('white blouse (shifted aside)'));
  assert.ok(app.prose.includes('lace bra'), 'Shifted blouse should reveal lace bra beneath');
  assert.ok(app.imageTags.includes('clothes pull'));
  assert.ok(app.imageTags.includes('lace bra'));
});

test('Stage 4 observer trackClothingState respects mode overrides and guardrails', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { equipItem, getItemGarmentState } = await loadSrc('engine/bodyGear.ts');
  const { setSceneMode } = await loadSrc('engine/stage.ts');
  const { buildObserverPrompt, parseAndClampObserverJson, applyObserverResult } = await loadSrc('narrative/observer.ts');

  const compiled = compileRuleset(makeGarmentManifest());
  const store = createInitialStore(compiled, { actorName: 'Aria' });
  const a = store.actors[store.activeActorId];
  equipItem(compiled, store, a.id, { key: 'bra', name: 'Lace Bra', slot: 'bra', layerId: 'underwear' });
  equipItem(compiled, store, a.id, { key: 'blouse', name: 'White Blouse', slot: 'top', layerId: 'clothing' });

  // Intimate mode has trackClothingState: true
  const intPrompt = buildObserverPrompt(compiled, store, '', 'She unbuttons her blouse.');
  assert.ok(intPrompt.systemPrompt.includes('clothingChanges'));

  const parsed = parseAndClampObserverJson(
    compiled,
    store,
    JSON.stringify({
      clothingChanges: [
        { actor: 'Aria', slot: 'top', state: 'disheveled' },
        { actor: 'Aria', slot: 'bra', state: 'removed' }, // occluded -> blocked on apply
        { actor: 'Aria', slot: 'nonexistent', state: 'shifted' }, // invalid slot -> filtered
        { actor: 'Aria', slot: 'top', state: 'vaporized' }, // invalid state -> filtered
      ],
    })
  );
  assert.equal(parsed.clothingChanges.length, 2);

  const res = applyObserverResult(compiled, store, parsed);
  assert.equal(getItemGarmentState(a.inventory.find((i) => i.slot === 'top')), 'disheveled');
  assert.equal(getItemGarmentState(a.inventory.find((i) => i.slot === 'bra')), 'intact', 'Occluded bra must stay intact');
  assert.ok(res.summary.includes('Aria top → disheveled'));

  // Social mode overrides trackClothingState: false
  setSceneMode(compiled, store, 'social');
  const socPrompt = buildObserverPrompt(compiled, store, '', 'They talk over tea.');
  assert.ok(!socPrompt.systemPrompt.includes('clothingChanges'));
});

test('Stage 4 /garment, /tidy, /redress CLI and bodyTab Tidy / Redress button work cleanly', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { equipItem, getItemGarmentState } = await loadSrc('engine/bodyGear.ts');
  const { renderSidebarPanel, runSlashCommand } = await loadSrc('ui/dispatcher.ts');

  const mock = createMockApi();
  const host = await registerInterpreterHost(mock.api, { defaultManifest: makeGarmentManifest() });
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();
  const a = store.actors[store.activeActorId];
  equipItem(compiled, store, a.id, { key: 'blouse', name: 'White Blouse', slot: 'top', layerId: 'clothing' });
  equipItem(compiled, store, a.id, { key: 'skirt', name: 'Pleated Skirt', slot: 'bottom', layerId: 'clothing' });

  // Clean outfit -> no Tidy / Redress button in Body tab
  store.ui.activeTab = 'body';
  let nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(!nodes.some((n) => n.type === 'button' && n.text === 'Tidy / Redress'));

  // Mess up via /garment
  const gRes = await runSlashCommand(compiled, store, '/garment top shifted');
  assert.equal(gRes.ok, true);
  assert.equal(getItemGarmentState(a.inventory.find((i) => i.slot === 'top')), 'shifted');

  // Remove skirt via /clothing
  const cRes = await runSlashCommand(compiled, store, '/clothing bottom removed');
  assert.equal(cRes.ok, true);
  assert.equal(a.inventory.find((i) => i.slot === 'bottom').equipped, false);

  // Body tab now shows Tidy / Redress button and respects node budget
  nodes = collectUiNodes(renderSidebarPanel(compiled, store, {}));
  assert.ok(nodes.length <= 120);
  for (const n of nodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
  assert.ok(nodes.some((n) => n.type === 'button' && n.text === 'Tidy / Redress'));
  assert.ok(nodes.some((n) => typeof n.text === 'string' && n.text.includes('(shifted)')));

  // /tidy fixes shifted top; /redress restores removed skirt
  assert.equal((await runSlashCommand(compiled, store, '/tidy')).ok, true);
  assert.equal(getItemGarmentState(a.inventory.find((i) => i.slot === 'top')), 'intact');
  assert.equal(a.inventory.find((i) => i.slot === 'bottom').equipped, false);

  assert.equal((await runSlashCommand(compiled, store, '/redress')).ok, true);
  assert.equal(a.inventory.find((i) => i.slot === 'bottom').equipped, true);
  assert.equal(getItemGarmentState(a.inventory.find((i) => i.slot === 'bottom')), 'intact');
});
