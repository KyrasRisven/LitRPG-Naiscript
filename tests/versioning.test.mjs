import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  bumpSemver,
  compareSemver,
  extractLorebookManifestVersion,
  normalizeLorebookForHash,
  normalizeNaiscriptBody,
  parseSemver,
  resolveNextVersion,
} from '../scripts/lib/versioning.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('semver helpers parse, compare, bump, and reject invalid versions', () => {
  assert.deepEqual(parseSemver('1.2.3'), { major: 1, minor: 2, patch: 3 });
  assert.throws(() => parseSemver('1.2'), /Invalid semver/);
  assert.throws(() => parseSemver('v1.2.3'), /Invalid semver/);
  assert.equal(compareSemver('0.1.0', '0.1.1'), -1);
  assert.equal(compareSemver('1.2.0', '1.2.0'), 0);
  assert.equal(compareSemver('2.0.0', '1.9.9'), 1);
  assert.equal(bumpSemver('0.1.0', 'patch'), '0.1.1');
  assert.equal(bumpSemver('0.1.5', 'minor'), '0.2.0');
  assert.equal(bumpSemver('1.4.2', 'major'), '2.0.0');
});

test('normalizeNaiscriptBody ignores header updatedAt and INTERPRETER_VERSION literal', () => {
  const a = `/*---\nversion: 0.1.0\nupdatedAt: 100\n---*/\n\nconst INTERPRETER_VERSION = '0.1.0';\nconst x = 1;`;
  const b = `/*---\nversion: 0.1.1\nupdatedAt: 999\n---*/\n\nconst INTERPRETER_VERSION = '0.1.1';\nconst x = 1;`;
  const c = `/*---\nversion: 0.1.1\nupdatedAt: 999\n---*/\n\nconst INTERPRETER_VERSION = '0.1.1';\nconst x = 2;`;
  assert.equal(normalizeNaiscriptBody(a), normalizeNaiscriptBody(b));
  assert.notEqual(normalizeNaiscriptBody(b), normalizeNaiscriptBody(c));
});

test('resolveNextVersion auto-bumps on change, stays idempotent, and honors manual/explicit bumps', () => {
  // Code changed, pkg not yet bumped -> auto-bump patch
  assert.deepEqual(
    resolveNextVersion({ pkgVersion: '0.1.0', prevVersion: '0.1.0', prevHash: 'h1', nextHash: 'h2' }),
    { version: '0.1.1', bumped: true, from: '0.1.0' }
  );
  // No code change -> idempotent
  assert.deepEqual(
    resolveNextVersion({ pkgVersion: '0.1.1', prevVersion: '0.1.1', prevHash: 'h2', nextHash: 'h2' }),
    { version: '0.1.1', bumped: false, from: '0.1.1' }
  );
  // Manual bump already ahead of previous bundle -> don't double bump
  assert.deepEqual(
    resolveNextVersion({ pkgVersion: '0.2.0', prevVersion: '0.1.1', prevHash: 'h1', nextHash: 'h2' }),
    { version: '0.2.0', bumped: false, from: '0.2.0' }
  );
  // Explicit bump always bumps from highest version
  assert.deepEqual(
    resolveNextVersion({ pkgVersion: '0.1.1', prevVersion: '0.1.2', prevHash: 'h1', nextHash: 'h1', explicitBump: 'minor' }),
    { version: '0.2.0', bumped: true, from: '0.1.2' }
  );
  // --no-bump keeps pkgVersion
  assert.deepEqual(
    resolveNextVersion({ pkgVersion: '0.1.1', prevVersion: '0.1.1', prevHash: 'h1', nextHash: 'h2', noBump: true }),
    { version: '0.1.1', bumped: false, from: '0.1.1' }
  );
});

test('lorebook normalization ignores manifest version changes but detects real content changes', () => {
  const makeLb = (ver, label) => ({
    lorebookVersion: 5,
    entries: [
      {
        displayName: 'Manifest',
        text: `##<!-- LITRPG_LB_RULESET_MANIFEST -->\n<!-- LITRPG_DATA_START -->\n${JSON.stringify({ id: 'x', version: ver, name: label }, null, 2)}\n<!-- LITRPG_DATA_END -->`,
      },
    ],
  });
  const lb1 = makeLb('1.5.0', 'Alpha');
  const lb2 = makeLb('1.5.1', 'Alpha');
  const lb3 = makeLb('1.5.1', 'Beta');
  assert.equal(extractLorebookManifestVersion(lb1), '1.5.0');
  assert.equal(extractLorebookManifestVersion(lb2), '1.5.1');
  assert.equal(normalizeLorebookForHash(lb1), normalizeLorebookForHash(lb2));
  assert.notEqual(normalizeLorebookForHash(lb2), normalizeLorebookForHash(lb3));
});

test('scripts/check_version.mjs exits 0 when repo versions are in sync', () => {
  const out = execFileSync(process.execPath, ['scripts/check_version.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /\[check_version\] OK/);
});
