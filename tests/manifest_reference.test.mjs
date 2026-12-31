import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkManifestReference } from '../scripts/check_manifest_reference.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC_PATH = path.join(ROOT, 'docs', 'rules_manifest_reference.md');

test('checkManifestReference passes on the live repository with expected counts', () => {
  const res = checkManifestReference({ root: ROOT });
  assert.equal(res.ok, true, `Errors: ${res.errors.join('\n')}`);
  assert.equal(res.errors.length, 0);
  assert.ok(res.summary.schemaVersion >= 2);
  assert.match(res.summary.schemaFingerprint, /^[a-f0-9]{16}$/);
  assert.equal(res.summary.appearanceSlots, 64);
  assert.equal(res.summary.hookOps, 36);
  assert.equal(res.summary.firedTriggers, 12);
  assert.equal(res.summary.chargenKinds, 12);
});

test('checkManifestReference detects schemaVersion drift, fingerprint mismatch, and missing tokens', () => {
  const realDoc = fs.readFileSync(DOC_PATH, 'utf8');

  const wrongVerDoc = realDoc.replace(/> \*\*Schema Version:\*\* `\d+`/, '> **Schema Version:** `99`');
  const verRes = checkManifestReference({ root: ROOT, docTextOverride: wrongVerDoc });
  assert.equal(verRes.ok, false);
  assert.ok(verRes.errors.some((e) => e.includes('Schema version mismatch')));

  const wrongFpDoc = realDoc.replace(/> \*\*Schema Fingerprint:\*\* `[a-f0-9]+`/, '> **Schema Fingerprint:** `0000000000000000`');
  const fpRes = checkManifestReference({ root: ROOT, docTextOverride: wrongFpDoc });
  assert.equal(fpRes.ok, false);
  assert.ok(fpRes.errors.some((e) => e.includes('Schema fingerprint mismatch')));

  const missingTokensDoc = realDoc
    .replaceAll('`pelvis_gear`', 'pelvis_gear_removed')
    .replaceAll('`swap_bodies`', 'swap_bodies_removed')
    .replaceAll('`throughImageTags`', 'throughImageTags_removed');
  const missRes = checkManifestReference({ root: ROOT, docTextOverride: missingTokensDoc });
  assert.equal(missRes.ok, false);
  assert.ok(missRes.errors.some((e) => e.includes('pelvis_gear')));
  assert.ok(missRes.errors.some((e) => e.includes('swap_bodies')));
  assert.ok(missRes.errors.some((e) => e.includes('throughImageTags')));
});

test('checkManifestReference enforces schemaVersion bump when manifest schema changes vs HEAD', () => {
  const limitsText = fs.readFileSync(path.join(ROOT, 'src', 'core', 'limits.ts'), 'utf8');
  const typesText = fs.readFileSync(path.join(ROOT, 'src', 'core', 'types.ts'), 'utf8');
  const slotsText = fs.readFileSync(path.join(ROOT, 'src', 'core', 'appearanceSlots.ts'), 'utf8');
  const hooksText = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'hooks.ts'), 'utf8');

  const changedHeadTypes = typesText.replace(
    'description: string;',
    'description: string;\n  removedLegacyProp?: boolean;'
  );

  // Same schemaVersion as HEAD with changed schema -> MUST FAIL
  const failRes = checkManifestReference({
    root: ROOT,
    headSnapshotOverride: {
      limitsText,
      typesText: changedHeadTypes,
      slotsText,
      hooksText,
    },
  });
  assert.equal(failRes.ok, false);
  assert.ok(failRes.errors.some((e) => e.includes('Manifest schema changed') && e.includes('still')));

  // Higher schemaVersion than HEAD with changed schema -> MUST PASS
  const olderHeadLimits = limitsText.replace(
    /export const MANIFEST_SCHEMA_VERSION = \d+;/,
    'export const MANIFEST_SCHEMA_VERSION = 1;'
  );
  const passRes = checkManifestReference({
    root: ROOT,
    headSnapshotOverride: {
      limitsText: olderHeadLimits,
      typesText: changedHeadTypes,
      slotsText,
      hooksText,
    },
  });
  assert.equal(passRes.ok, true, `Errors: ${passRes.errors.join('\n')}`);
});
