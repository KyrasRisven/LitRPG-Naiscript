import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUNDLE_PATH = path.join(ROOT, 'dist', 'ttrpg_interpreter.naiscript');
const PKG_PATH = path.join(ROOT, 'package.json');
const LIMITS_PATH = path.join(ROOT, 'src', 'core', 'limits.ts');

test('built naiscript bundle exists with valid header, clean spacing, all layers, and zero eval', () => {
  assert.ok(fs.existsSync(BUNDLE_PATH), 'dist/ttrpg_interpreter.naiscript should exist');
  const src = fs.readFileSync(BUNDLE_PATH, 'utf8');
  assert.match(src, /^\/\*---[\s\S]*compatibilityVersion:\s*naiscript-1\.0[\s\S]*memoryLimit:\s*8[\s\S]*---\*\//);
  assert.doesNotMatch(src, /\beval\s*\(/, 'bundle must not use eval()');
  assert.doesNotMatch(src, /\bnew\s+Function\s*\(/, 'bundle must not use new Function()');

  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'package.json version must be valid semver');
  const limitsSrc = fs.readFileSync(LIMITS_PATH, 'utf8');
  const limitsVer = limitsSrc.match(/export\s+const\s+INTERPRETER_VERSION\s*=\s*['"]([^'"]+)['"]/)?.[1];
  const headerVer = src.match(/^\/\*---[\s\S]*?^\s*version:\s*(\S+)\s*$/m)?.[1];
  const bundledVer = src.match(/const\s+INTERPRETER_VERSION\s*=\s*['"]([^'"]+)['"]/)?.[1];
  assert.equal(limitsVer, pkg.version, 'src/core/limits.ts INTERPRETER_VERSION must match package.json');
  assert.equal(headerVer, pkg.version, 'bundle header version must match package.json');
  assert.equal(bundledVer, pkg.version, 'bundle INTERPRETER_VERSION must match package.json');

  // Ensure stripTypeScriptTypes didn't leave huge blank-line gaps
  const maxBlankRun = Math.max(
    ...(src.match(/(\r?\n[ \t]*){2,}/g) || ['']).map((m) => m.split(/\r?\n/).length - 1)
  );
  assert.ok(maxBlankRun <= 2, `Expected max consecutive blank lines <= 2, got ${maxBlankRun}`);

  // Confirm key symbols from every architectural layer are bundled
  for (const sym of [
    'createRng',
    'parseExpr',
    'evalExpr',
    'compileRuleset',
    'applyResourceDelta',
    'runCheck',
    'rollTable',
    'applyRestraint',
    'runChargen',
    'startChargenWizard',
    'generateStage',
    'resolveAiPrompt',
    'deserializeStoreFromStorage',
    'mergeManagedContextBlock',
    'projectStorytellerView',
    'buildAuthorNoteBlock',
    'renderSidebarPanel',
    'EMPTY_SHELL_MANIFEST',
    'registerInterpreterHost',
  ]) {
    assert.ok(src.includes(sym), `Bundle missing expected symbol: ${sym}`);
  }
  assert.ok(!src.includes('DEFAULT_DND55_MANIFEST'), 'Bundle must not include built-in D&D 5.5 preset');
});

test('built naiscript bundle executes cleanly in sandbox and auto-boots UI', async () => {
  const src = fs.readFileSync(BUNDLE_PATH, 'utf8');
  const mock = createMockApi();
  vm.runInNewContext(src, { api: mock.api, console, Math, Date, JSON, Map, Set, WeakMap, Number, String, Boolean, Array, Object, Error, RegExp, Promise });
  await new Promise((r) => setTimeout(r, 15));
  await mock.triggerHook('onScriptsLoaded');
  assert.ok(mock.state.uiUpdates.length >= 1, 'onScriptsLoaded should render UI');
  const lastExt = mock.state.uiUpdates[mock.state.uiUpdates.length - 1];
  assert.ok(Array.isArray(lastExt) && lastExt.length >= 2);
  for (const node of collectUiNodes(lastExt)) {
    assert.ok(VALID_NAISCRIPT_WIDGETS.has(node.type), `Invalid widget in bundle UI: ${node.type}`);
  }
});
