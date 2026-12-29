import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LB_PATH = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');

test('D&D 5.5 SRD lorebook uses a single D&D category and keeps all entries disabled', () => {
  assert.ok(fs.existsSync(LB_PATH), 'lorebooks/dnd55_srd.lorebook should exist');
  const lb = JSON.parse(fs.readFileSync(LB_PATH, 'utf8'));
  assert.equal(lb.lorebookVersion, 5);
  assert.equal(lb.categories.length, 1);
  assert.match(lb.categories[0].name, /D&D/i);
  const catId = lb.categories[0].id;
  assert.equal(lb.entries.length, 39);
  for (const e of lb.entries) {
    assert.equal(e.category, catId, `Entry ${e.displayName} must belong to ${catId}`);
    assert.equal(e.enabled, false, `Entry ${e.displayName} must remain disabled`);
  }
});

test('D&D 5.5 SRD lorebook manifest validates, compiles, resolves checks, and renders UI cleanly', async () => {
  const lb = JSON.parse(fs.readFileSync(LB_PATH, 'utf8'));
  const mock = createMockApi({ categories: lb.categories, entries: lb.entries });
  const { loadManifestFromLorebook } = await loadSrc('host/lorebook.ts');
  const { createInitialStore } = await loadSrc('state/store.ts');
  const { runCheck } = await loadSrc('engine/resolution.ts');
  const { buildAuthorNoteBlock, buildMemoryBlock } = await loadSrc('narrative/contextBuilder.ts');
  const { renderSidebarPanel } = await loadSrc('ui/dispatcher.ts');
  const { createRng } = await loadSrc('core/rng.ts');

  const loaded = await loadManifestFromLorebook(mock.api, {});
  assert.equal(loaded.ok, true, `Validation errors: ${loaded.errors.join('; ')}`);
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.compiled.id, 'dnd55_srd');
  assert.equal(Object.keys(loaded.compiled.manifest.skills.skills).length, 18);
  assert.equal(Object.keys(loaded.compiled.manifest.conditions).length, 15);

  const store = createInitialStore(loaded.compiled, { actorName: 'Eldrin' });
  const chk = runCheck(loaded.compiled, store, 'attack', { attr: 'STR', dc: 14 }, { rng: createRng(42) });
  assert.ok(['crit', 'fumble', 'hit', 'miss'].includes(chk.outcomeId));

  const an = buildAuthorNoteBlock(loaded.compiled, store);
  const mem = buildMemoryBlock(loaded.compiled, store);
  assert.ok(an.includes('HP:'));
  assert.ok(mem.includes('D&D 5.5'));

  const panel = renderSidebarPanel(loaded.compiled, store, {});
  const nodes = collectUiNodes(panel);
  assert.ok(nodes.length <= 120);
  for (const n of nodes) {
    assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type), `Invalid widget: ${n.type}`);
  }
});
