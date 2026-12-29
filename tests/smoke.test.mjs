import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUNDLE_PATH = path.join(ROOT, 'dist', 'ttrpg_interpreter.naiscript');

test('built naiscript bundle exists with valid header and zero eval', () => {
  assert.ok(fs.existsSync(BUNDLE_PATH), 'dist/ttrpg_interpreter.naiscript should exist');
  const src = fs.readFileSync(BUNDLE_PATH, 'utf8');
  assert.match(src, /^\/\*---[\s\S]*compatibilityVersion:\s*naiscript-1\.0[\s\S]*memoryLimit:\s*8[\s\S]*---\*\//);
  assert.doesNotMatch(src, /\beval\s*\(/, 'bundle must not use eval()');
  assert.doesNotMatch(src, /\bnew\s+Function\s*\(/, 'bundle must not use new Function()');
});
