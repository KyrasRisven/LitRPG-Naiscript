import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as nodeModule from 'node:module';
import {
  extractNaiscriptVersion,
  normalizeNaiscriptBody,
  parseVersionCliFlags,
  resolveNextVersion,
  sha256,
  syncSourceVersionFile,
} from './lib/versioning.mjs';
import { syncManifestSchemaVersion } from './check_manifest_reference.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'src');
const OUT_DIR = path.join(ROOT, 'dist');
const OUT_FILE = path.join(OUT_DIR, 'ttrpg_interpreter.naiscript');
const PKG_FILE = path.join(ROOT, 'package.json');
const LIMITS_FILE = path.join(SRC_DIR, 'core', 'limits.ts');

const PKG = JSON.parse(fs.readFileSync(PKG_FILE, 'utf8'));
const { explicitBump, noBump } = parseVersionCliFlags();
const SCRIPT_ID = '9a4d7c1e-3f2b-48a6-91c0-5e7b2d4f8a10';
const NOW = Date.now();
const MAX_BUNDLE_BYTES = 1024 * 1024 * 2; // 2 MB source sanity ceiling for 8 MB runtime

/** Ordered module list (Layer 0 -> Layer 7). */
const MODULE_ORDER = [
  'core/limits.ts',
  'core/types.ts',
  'core/appearanceSlots.ts',
  'core/rng.ts',
  'expr/parser.ts',
  'expr/evaluator.ts',
  'expr/deps.ts',
  'manifest/merge.ts',
  'manifest/validator.ts',
  'manifest/compiler.ts',
  'manifest/rolesClasses.ts',
  'manifest/itemEffects.ts',
  'state/store.ts',
  'state/cache.ts',
  'state/snapshots.ts',
  'engine/settings.ts',
  'engine/tablesDecks.ts',
  'engine/hooks.ts',
  'engine/transactions.ts',
  'engine/resolution.ts',
  'engine/bodyGear.ts',
  'engine/speechGag.ts',
  'engine/tracksSocial.ts',
  'engine/chargen.ts',
  'engine/timeAndSafety.ts',
  'engine/turns.ts',
  'engine/stage.ts',
  'engine/actorGenerator.ts',
  'engine/achievements.ts',
  'engine/targeting.ts',
  'engine/itemsFacilities.ts',
  'engine/homebrew.ts',
  'engine/aiTurn.ts',
  'narrative/spoilerFirewall.ts',
  'narrative/appearance.ts',
  'narrative/prompts.ts',
  'narrative/contextBuilder.ts',
  'narrative/observer.ts',
  'engine/storyStart.ts',
  'ui/primitives.ts',
  'ui/tabs/playTab.ts',
  'ui/tabs/rollTab.ts',
  'ui/tabs/sheetTab.ts',
  'ui/tabs/bodyTab.ts',
  'ui/tabs/systemTab.ts',
  'ui/headerAndBar.ts',
  'ui/dispatcher.ts',
  'presets/emptyShell.ts',
  'host/lorebook.ts',
  'host/characterLorebook.ts',
  'host/companions.ts',
  'host/entry.ts',
];

function walkTsFiles(dir, base = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsFiles(full, rel));
    else if (entry.name.endsWith('.ts')) out.push(rel);
  }
  return out;
}

// Completeness guard: ensure every src/**/*.ts file is accounted for in MODULE_ORDER.
const allSrcFiles = walkTsFiles(SRC_DIR).sort();
const missingFromOrder = allSrcFiles.filter((f) => !MODULE_ORDER.includes(f));
if (missingFromOrder.length > 0) {
  throw new Error(`src/ files missing from MODULE_ORDER in scripts/build.mjs: ${missingFromOrder.join(', ')}`);
}

function stripImportsExports(code) {
  return code
    .replace(/^\s*import\s+(?:type\s+)?[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\b)/gm, '')
    .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, '');
}

function cleanWhitespace(code) {
  return code
    .replace(/^\/\/#\s*sourceURL=.*$/gm, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function transpileTs(tsSource, fileLabel) {
  if (typeof nodeModule.stripTypeScriptTypes === 'function') {
    return nodeModule.stripTypeScriptTypes(tsSource, {
      mode: 'strip',
      sourceUrl: fileLabel,
    });
  }
  throw new Error(
    `Node ${process.version} lacks module.stripTypeScriptTypes (requires Node >=22.6.0).`
  );
}

const schemaSync = syncManifestSchemaVersion({ root: ROOT, noBump });
if (schemaSync.bumped) {
  console.log(`Manifest schema version bumped: ${schemaSync.from} -> ${schemaSync.version} (fingerprint ${schemaSync.prevFingerprint || 'none'} -> ${schemaSync.fingerprint})`);
} else if (schemaSync.prevFingerprint !== schemaSync.fingerprint) {
  console.log(`Manifest schema fingerprint synced: ${schemaSync.fingerprint} (schema v${schemaSync.version})`);
}

const chunks = [];
let runtimeModules = 0;
for (const rel of MODULE_ORDER) {
  const fullPath = path.join(SRC_DIR, rel);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing source module: ${fullPath}`);
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  const stripped = transpileTs(raw, rel);
  const cleaned = cleanWhitespace(stripImportsExports(stripped));
  if (!cleaned) {
    chunks.push(`// ---- ${rel} (types-only, stripped) ----`);
    continue;
  }
  runtimeModules++;
  chunks.push(`// ---- ${rel} ----\n${cleaned}`);
}

const rawBody = `(function () {\n'use strict';\n\n${chunks.join('\n\n')}\n\n})();\n`;
const prevBundle = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : null;
const prevVersion = prevBundle ? extractNaiscriptVersion(prevBundle) : null;
const prevHash = prevBundle ? sha256(normalizeNaiscriptBody(prevBundle)) : null;
const nextHash = sha256(normalizeNaiscriptBody(rawBody));

const verResult = resolveNextVersion({
  pkgVersion: PKG.version,
  prevVersion,
  prevHash,
  nextHash,
  explicitBump,
  noBump,
});
const targetVersion = verResult.version;

if (targetVersion !== PKG.version) {
  PKG.version = targetVersion;
  fs.writeFileSync(PKG_FILE, `${JSON.stringify(PKG, null, 2)}\n`, 'utf8');
}
syncSourceVersionFile(
  LIMITS_FILE,
  /(export\s+const\s+INTERPRETER_VERSION\s*=\s*)['"][^'"]+['"]/,
  `$1'${targetVersion}'`
);

const syncedBody = rawBody.replace(
  /(const\s+INTERPRETER_VERSION\s*=\s*)['"][^'"]+['"]/,
  `$1'${targetVersion}'`
);

const header = `/*---
compatibilityVersion: naiscript-1.0
id: ${SCRIPT_ID}
name: LitRPG-Naiscript TTRPG Interpreter
version: ${targetVersion}
author: KyrasRisven
memoryLimit: 8
createdAt: 1798498800000
updatedAt: ${NOW}
---*/`;

const bundle = `${header}\n\n${syncedBody}`;

// Parse-check the generated JS (build-time only; zero eval inside output bundle).
new Function(bundle);

const bytes = Buffer.byteLength(bundle, 'utf8');
if (bytes > MAX_BUNDLE_BYTES) {
  throw new Error(`Bundle size ${bytes} bytes exceeds sanity ceiling ${MAX_BUNDLE_BYTES} bytes.`);
}

const lineCount = bundle.split('\n').length;
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, bundle, 'utf8');
if (verResult.bumped) {
  console.log(`Version bumped: ${verResult.from} -> ${targetVersion}`);
}
console.log(`Built ${path.relative(ROOT, OUT_FILE)} v${targetVersion} (${bytes} bytes, ${lineCount} lines, ${runtimeModules}/${MODULE_ORDER.length} runtime modules)`);
