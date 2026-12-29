import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cache = new Map();

/**
 * Lazily loads a TypeScript/JS module under src/ so every node:test case
 * registers individually and fails cleanly during the TDD red phase.
 */
export async function loadSrc(relPath) {
  if (cache.has(relPath)) return cache.get(relPath);
  const fullPath = path.join(ROOT, 'src', relPath);
  if (!fs.existsSync(fullPath)) {
    assert.fail(`Module not implemented yet: src/${relPath}`);
  }
  const mod = await import(pathToFileURL(fullPath).href);
  cache.set(relPath, mod);
  return mod;
}
