import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAID_LB_PATH = path.join(ROOT, 'lorebooks', 'maid_rpg.lorebook');

test('table subOptions: equal-weighted second roll resolves Angel/Devil, Relationship/Perversion, Vase/Bottle/Pot, and matrix Transparent/Rainbow', async () => {
  const lb = JSON.parse(fs.readFileSync(MAID_LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { rollTable, resolveMatrixCellSubOption } = await loadSrc('engine/tablesDecks.ts');
  const { buildCharacterAppearance } = await loadSrc('narrative/appearance.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Errors: ${loaded.errors.join('; ')}`);
  const compiled = loaded.compiled;
  const store = createInitialStore(compiled, { actorName: 'Sora' });
  store.actors[store.activeActorId].role = 'maid';

  // 1. Angel/Devil (roll 36) produces only Angel or Devil with ~50/50 split
  const adCounts = { Angel: 0, Devil: 0 };
  for (let seed = 1; seed <= 200; seed++) {
    const r = await rollTable(compiled, store, 'maid_special_qualities', { fixedRoll: 36 }, { rng: createRng(seed) });
    assert.ok(r.label === 'Angel' || r.label === 'Devil', `Unexpected Angel/Devil result: ${r.label}`);
    assert.ok(r.subRoll === 1 || r.subRoll === 2);
    assert.equal(r.subTotal, 2);
    adCounts[r.label]++;
  }
  assert.ok(adCounts.Angel > 60 && adCounts.Devil > 60, `Expected roughly 50/50 split, got ${JSON.stringify(adCounts)}`);

  // 2. Distinct appearance prose & NAI V5 tags for Angel vs Devil
  const actor = store.actors[store.activeActorId];
  actor.traits = ['Angel'];
  const angelApp = buildCharacterAppearance(compiled, store);
  assert.ok(angelApp.imageTags.includes('angel wings') && angelApp.imageTags.includes('halo'));
  assert.ok(!angelApp.imageTags.includes('devil horns'));

  actor.traits = ['Devil'];
  const devilApp = buildCharacterAppearance(compiled, store);
  assert.ok(devilApp.imageTags.includes('devil horns') && devilApp.imageTags.includes('demon tail'));
  assert.ok(!devilApp.imageTags.includes('halo'));

  // 3. Relationship/Perversion (roll 51) branches equally to sq_relationship / sq_perversion
  const relLabels = new Set(compiled.manifest.tables.sq_relationship.entries.flatMap((e) => (e.subOptions ? e.subOptions.map((s) => s.label) : [e.label])));
  const pervLabels = new Set(compiled.manifest.tables.sq_perversion.entries.map((e) => e.label));
  let hitRel = 0;
  let hitPerv = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const r = await rollTable(compiled, store, 'maid_special_qualities', { fixedRoll: 51 }, { rng: createRng(seed) });
    if (relLabels.has(r.label)) hitRel++;
    else if (pervLabels.has(r.label)) hitPerv++;
    else assert.fail(`Unexpected Relationship/Perversion label: ${r.label}`);
  }
  assert.ok(hitRel > 60 && hitPerv > 60, `Expected balanced branch split, got rel=${hitRel} perv=${hitPerv}`);

  // 4. sq_relationship roll 5 (Ex-Lover/Love Rival) resolves concrete sub-option
  const exCounts = { 'Ex-Lover': 0, 'Love Rival': 0 };
  for (let seed = 1; seed <= 100; seed++) {
    const r = await rollTable(compiled, store, 'sq_relationship', { fixedRoll: 5 }, { rng: createRng(seed) });
    assert.ok(r.label === 'Ex-Lover' || r.label === 'Love Rival', `Unexpected label: ${r.label}`);
    exCounts[r.label]++;
  }
  assert.ok(exCounts['Ex-Lover'] > 25 && exCounts['Love Rival'] > 25);

  // 5. Three-way weapon subOptions (Vase/Bottle/Pot, roll 15) ~1/3 each
  const wpCounts = { Vase: 0, Bottle: 0, Pot: 0 };
  for (let seed = 1; seed <= 300; seed++) {
    const r = await rollTable(compiled, store, 'maid_weapons', { fixedRoll: 15 }, { rng: createRng(seed) });
    assert.ok(r.label in wpCounts, `Unexpected weapon label: ${r.label}`);
    assert.equal(r.subTotal, 3);
    wpCounts[r.label]++;
  }
  assert.ok(wpCounts.Vase > 60 && wpCounts.Bottle > 60 && wpCounts.Pot > 60, `Expected ~1/3 split, got ${JSON.stringify(wpCounts)}`);

  // Both concrete rolled weapon ('Mop') and legacy ('Mop/Broom') match appearanceTemplate
  actor.traits = [];
  actor.flags.weapons = ['Mop'];
  assert.ok(buildCharacterAppearance(compiled, store).imageTags.includes('holding mop'));
  actor.flags.weapons = ['Mop/Broom'];
  assert.ok(buildCharacterAppearance(compiled, store).imageTags.includes('holding mop/broom'));

  // 6. matrix_2d cellSubOptions resolves Transparent/Rainbow -> Transparent or Rainbow
  const colCounts = { Transparent: 0, Rainbow: 0 };
  for (let seed = 1; seed <= 100; seed++) {
    const c = resolveMatrixCellSubOption(compiled.manifest.tables.maid_colors, 'Transparent/Rainbow', createRng(seed));
    assert.ok(c === 'Transparent' || c === 'Rainbow', `Unexpected color: ${c}`);
    colCounts[c]++;
  }
  assert.ok(colCounts.Transparent > 25 && colCounts.Rainbow > 25);

  actor.flags.colors = ['Transparent', 'Rainbow', 'Black'];
  const colApp = buildCharacterAppearance(compiled, store);
  assert.ok(colApp.prose.includes('transparent eyes') && colApp.prose.includes('rainbow hair'));

  // 7. Validator rejects malformed subOptions
  const badManifest = {
    ...compiled.manifest,
    tables: {
      ...compiled.manifest.tables,
      bad_tbl: {
        id: 'bad_tbl',
        label: 'Bad',
        kind: 'list_1d',
        dice: '1d2',
        entries: [
          {
            range: '1',
            label: 'A/B',
            subOptions: [
              { label: '' },
              { label: 'B', subtableRef: 'missing_sub', appearance: { prose: 'x', when: '1 + * 2' } },
            ],
          },
        ],
      },
    },
  };
  const vReport = validateManifest(badManifest);
  assert.equal(vReport.ok, false);
  assert.ok(vReport.errors.some((e) => e.includes('subOptions[0].label')));
  assert.ok(vReport.errors.some((e) => e.includes('subOptions[1].subtableRef')));
  assert.ok(vReport.errors.some((e) => e.includes('subOptions[1].appearance.when')));
});
