import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as nodeModule from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'src');
const OUT_DIR = path.join(ROOT, 'dist');
const OUT_FILE = path.join(OUT_DIR, 'ttrpg_interpreter.naiscript');

const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const SCRIPT_ID = '9a4d7c1e-3f2b-48a6-91c0-5e7b2d4f8a10';
const NOW = Date.now();
const MAX_BUNDLE_BYTES = 1024 * 1024 * 2; // 2 MB source sanity ceiling for 8 MB runtime

/** Ordered module list (Layer 0 -> Layer 7). */
const MODULE_ORDER = [
  'core/limits.ts',
  'core/types.ts',
  'core/rng.ts',
  'expr/parser.ts',
  'expr/evaluator.ts',
  'expr/deps.ts',
  'manifest/merge.ts',
  'manifest/validator.ts',
  'manifest/compiler.ts',
  'state/store.ts',
  'state/cache.ts',
  'state/snapshots.ts',
  'engine/tablesDecks.ts',
  'engine/hooks.ts',
  'engine/transactions.ts',
  'engine/resolution.ts',
  'engine/bodyGear.ts',
  'engine/tracksSocial.ts',
  'engine/chargen.ts',
  'engine/timeAndSafety.ts',
  'engine/stage.ts',
  'narrative/spoilerFirewall.ts',
  'narrative/prompts.ts',
  'narrative/contextBuilder.ts',
  'narrative/observer.ts',
  'ui/primitives.ts',
  'ui/tabs/playTab.ts',
  'ui/tabs/rollTab.ts',
  'ui/tabs/sheetTab.ts',
  'ui/tabs/bodyTab.ts',
  'ui/tabs/systemTab.ts',
  'ui/headerAndBar.ts',
  'ui/dispatcher.ts',
  'presets/dnd55.ts',
  'host/lorebook.ts',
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

const header = `/*---
compatibilityVersion: naiscript-1.0
id: ${SCRIPT_ID}
name: LitRPG-Naiscript TTRPG Interpreter
version: ${PKG.version}
author: KyrasRisven
memoryLimit: 8
createdAt: 1798498800000
updatedAt: ${NOW}
---*/`;

const bundle = `${header}\n\n(function () {\n'use strict';\n\n${chunks.join('\n\n')}\n\n})();\n`;

// Parse-check the generated JS (build-time only; zero eval inside output bundle).
new Function(bundle);

const bytes = Buffer.byteLength(bundle, 'utf8');
if (bytes > MAX_BUNDLE_BYTES) {
  throw new Error(`Bundle size ${bytes} bytes exceeds sanity ceiling ${MAX_BUNDLE_BYTES} bytes.`);
}

const lineCount = bundle.split('\n').length;
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, bundle, 'utf8');
console.log(`Built ${path.relative(ROOT, OUT_FILE)} (${bytes} bytes, ${lineCount} lines, ${runtimeModules}/${MODULE_ORDER.length} runtime modules)`);
