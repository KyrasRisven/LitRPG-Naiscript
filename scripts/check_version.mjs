import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as nodeModule from 'node:module';
import {
  compareSemver,
  extractBundledInterpreterVersion,
  extractLorebookManifestVersion,
  extractNaiscriptVersion,
  isValidSemver,
  normalizeLorebookForHash,
  normalizeNaiscriptBody,
  sha256,
} from './lib/versioning.mjs';
import { checkManifestReference } from './check_manifest_reference.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG_FILE = path.join(ROOT, 'package.json');
const LIMITS_FILE = path.join(ROOT, 'src', 'core', 'limits.ts');
const BUNDLE_FILE = path.join(ROOT, 'dist', 'ttrpg_interpreter.naiscript');
const BUILD_SCRIPT = path.join(ROOT, 'scripts', 'build.mjs');
const CHECK_STAGED = process.argv.includes('--staged');

function fail(msg) {
  console.error(`[check_version] ERROR: ${msg}`);
  process.exit(1);
}

function readGitShow(spec) {
  try {
    return execFileSync('git', ['show', spec], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

function getStagedFiles() {
  try {
    const out = execFileSync('git', ['diff', '--cached', '--name-only'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split(/\r?\n/).map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean);
  } catch {
    return [];
  }
}

function readModuleOrderFromBuild() {
  const src = fs.readFileSync(BUILD_SCRIPT, 'utf8');
  const m = src.match(/const\s+MODULE_ORDER\s*=\s*\[([\s\S]*?)\];/);
  if (!m) fail('Could not parse MODULE_ORDER from scripts/build.mjs');
  return [...m[1].matchAll(/'([^']+)'/g)].map((hit) => hit[1]);
}

function assembleNormalizedSrcBody() {
  const order = readModuleOrderFromBuild();
  const chunks = [];
  for (const rel of order) {
    const fullPath = path.join(ROOT, 'src', rel);
    if (!fs.existsSync(fullPath)) fail(`Missing source module: ${rel}`);
    const raw = fs.readFileSync(fullPath, 'utf8');
    const stripped = nodeModule.stripTypeScriptTypes(raw, { mode: 'strip', sourceUrl: rel });
    const cleaned = stripped
      .replace(/^\s*import\s+(?:type\s+)?[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
      .replace(/^\s*export\s+(?=(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\b)/gm, '')
      .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, '')
      .replace(/^\/\/#\s*sourceURL=.*$/gm, '')
      .split(/\r?\n/)
      .map((line) => line.replace(/[ \t]+$/, ''))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!cleaned) {
      chunks.push(`// ---- ${rel} (types-only, stripped) ----`);
    } else {
      chunks.push(`// ---- ${rel} ----\n${cleaned}`);
    }
  }
  const body = `(function () {\n'use strict';\n\n${chunks.join('\n\n')}\n\n})();\n`;
  return normalizeNaiscriptBody(body);
}

// 1. Validate package.json, src/core/limits.ts, and dist/ttrpg_interpreter.naiscript
const pkg = JSON.parse(fs.readFileSync(PKG_FILE, 'utf8'));
if (!isValidSemver(pkg.version)) {
  fail(`package.json version '${pkg.version}' is not valid semver (MAJOR.MINOR.PATCH).`);
}

const limitsSrc = fs.readFileSync(LIMITS_FILE, 'utf8');
const limitsMatch = limitsSrc.match(/export\s+const\s+INTERPRETER_VERSION\s*=\s*['"]([^'"]+)['"]/);
const limitsVer = limitsMatch ? limitsMatch[1].trim() : null;
if (limitsVer !== pkg.version) {
  fail(`Version mismatch: src/core/limits.ts INTERPRETER_VERSION='${limitsVer}' != package.json version='${pkg.version}'. Run: node scripts/build.mjs`);
}

if (!fs.existsSync(BUNDLE_FILE)) {
  fail(`Missing bundle ${path.relative(ROOT, BUNDLE_FILE)}. Run: node scripts/build.mjs`);
}
const bundleText = fs.readFileSync(BUNDLE_FILE, 'utf8');
const headerVer = extractNaiscriptVersion(bundleText);
if (headerVer !== pkg.version) {
  fail(`Version mismatch: bundle header version='${headerVer}' != package.json version='${pkg.version}'. Run: node scripts/build.mjs`);
}
const bundledVer = extractBundledInterpreterVersion(bundleText);
if (bundledVer !== pkg.version) {
  fail(`Version mismatch: bundle INTERPRETER_VERSION='${bundledVer}' != package.json version='${pkg.version}'. Run: node scripts/build.mjs`);
}

const srcHash = sha256(assembleNormalizedSrcBody());
const bundleHash = sha256(normalizeNaiscriptBody(bundleText));
if (srcHash !== bundleHash) {
  fail(`Bundle dist/ttrpg_interpreter.naiscript is out of date with src/. Run: node scripts/build.mjs`);
}

// 2. When --staged is passed, ensure version bumped compared to HEAD if code or lorebooks changed
if (CHECK_STAGED) {
  const staged = getStagedFiles();
  const codeChanged = staged.some(
    (f) => (f.startsWith('src/') && f !== 'src/core/limits.ts') || f === 'scripts/build.mjs'
  );
  if (codeChanged) {
    const headPkgRaw = readGitShow('HEAD:package.json');
    if (headPkgRaw) {
      const headPkg = JSON.parse(headPkgRaw);
      if (isValidSemver(headPkg.version) && compareSemver(pkg.version, headPkg.version) <= 0) {
        fail(
          `Staged code changes require a version bump above HEAD (${headPkg.version}), but package.json is still ${pkg.version}. ` +
          `Run \`node scripts/build.mjs\` and stage package.json, src/core/limits.ts, and dist/ttrpg_interpreter.naiscript.`
        );
      }
    }
  }

  for (const [builderRel, lbRel, label] of [
    ['scripts/build_maid_rpg_lorebook.mjs', 'lorebooks/maid_rpg.lorebook', 'Maid RPG'],
    ['scripts/build_dnd_srd_lorebook.mjs', 'lorebooks/dnd55_srd.lorebook', 'D&D 5.5 SRD'],
    ['scripts/build_velvet_labyrinth_lorebook.mjs', 'lorebooks/velvet_labyrinth.lorebook', 'Velvet Labyrinth'],
    ['scripts/build_tri_state_core_lorebook.mjs', 'lorebooks/tri_state_core.lorebook', 'Tri-State Core'],
    ['scripts/build_tri_state_fantasy_lorebook.mjs', 'lorebooks/tri_state_fantasy.lorebook', 'Tri-State Fantasy'],
  ]) {
    if (!staged.includes(builderRel) && !staged.includes(lbRel)) continue;
    const lbFull = path.join(ROOT, lbRel);
    if (!fs.existsSync(lbFull)) continue;
    const headLbRaw = readGitShow(`HEAD:${lbRel}`);
    if (!headLbRaw) continue;
    const curLb = JSON.parse(fs.readFileSync(lbFull, 'utf8'));
    const headLb = JSON.parse(headLbRaw);
    const curHash = sha256(normalizeLorebookForHash(curLb));
    const headHash = sha256(normalizeLorebookForHash(headLb));
    if (curHash !== headHash) {
      const curVer = extractLorebookManifestVersion(curLb);
      const headVer = extractLorebookManifestVersion(headLb);
      if (curVer && headVer && isValidSemver(curVer) && isValidSemver(headVer) && compareSemver(curVer, headVer) <= 0) {
        fail(
          `Staged ${label} lorebook changes require a manifest version bump above HEAD (${headVer}), but ${lbRel} is still ${curVer}. ` +
          `Run \`node ${builderRel}\` and stage the updated builder and lorebook.`
        );
      }
    }
  }
}

const refCheck = checkManifestReference({ root: ROOT, staged: CHECK_STAGED });
if (!refCheck.ok) {
  fail(`docs/rules_manifest_reference.md is out of sync:\n  - ${refCheck.errors.join('\n  - ')}`);
}

console.log(`[check_version] OK — interpreter v${pkg.version} in sync${CHECK_STAGED ? ' (staged check passed)' : ''}.`);
