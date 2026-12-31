import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const THIS_FILE = fileURLToPath(import.meta.url);
const DEFAULT_ROOT = path.resolve(path.dirname(THIS_FILE), '..');

const IGNORED_INTERFACES = new Set(['PendingTurnPlan', 'ChargenManualFieldPrompt']);

function walkTsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsFiles(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

function readGitShow(root, spec) {
  try {
    return execFileSync('git', ['show', spec], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function getStagedFiles(root) {
  try {
    const out = execFileSync('git', ['diff', '--cached', '--name-only'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split(/\r?\n/).map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean);
  } catch {
    return [];
  }
}

export function extractSchemaVersionFromSource(limitsText, typesText) {
  if (limitsText) {
    const lm = limitsText.match(/export\s+const\s+MANIFEST_SCHEMA_VERSION\s*=\s*(\d+)\s*;/);
    if (lm) return Number(lm[1]);
  }
  if (typesText) {
    const tm = typesText.match(/export\s+interface\s+RulesetManifest(?:\s+extends\s+[\w,\s]+)?\s*\{[\s\S]*?\bschemaVersion:\s*(\d+)\s*;/);
    if (tm) return Number(tm[1]);
  }
  return null;
}

function extractSchemaVersionFromDoc(docText) {
  const m = docText.match(/Schema Version:\*\*\s*`(\d+)`/);
  return m ? Number(m[1]) : null;
}

function extractSchemaFingerprintFromDoc(docText) {
  const m = docText.match(/Schema Fingerprint:\*\*\s*`([a-f0-9]+)`/);
  return m ? m[1] : null;
}

function stripTsComments(text) {
  return String(text || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

function normalizeWs(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

export function computeManifestSchemaFingerprint({ typesText, slotsText, hooksText }) {
  const cutoff = String(typesText || '').indexOf('// ---- Runtime Types ----');
  const section = stripTsComments(cutoff >= 0 ? typesText.slice(0, cutoff) : typesText);

  const types = [];
  for (const m of section.matchAll(/^export\s+type\s+(\w+)\s*=\s*([\s\S]*?);/gm)) {
    types.push(`${m[1]}=${normalizeWs(m[2])}`);
  }
  types.sort();

  const interfaces = [];
  const lines = section.split(/\r?\n/);
  let curName = null;
  let curLines = [];
  let depth = 0;
  for (const line of lines) {
    if (!curName) {
      const m = line.match(/^export\s+interface\s+(\w+)(?:\s+extends\s+[\w,\s]+)?\s*\{/);
      if (m) {
        curName = IGNORED_INTERFACES.has(m[1]) ? '__IGNORED__' : m[1];
        curLines = [line];
        const open = (line.match(/\{/g) || []).length;
        const close = (line.match(/\}/g) || []).length;
        depth = open - close;
        if (depth <= 0) {
          if (curName !== '__IGNORED__') {
            interfaces.push(`${curName}:${normalizeWs(curLines.join(' '))}`);
          }
          curName = null;
          curLines = [];
        }
      }
      continue;
    }
    curLines.push(line);
    const open = (line.match(/\{/g) || []).length;
    const close = (line.match(/\}/g) || []).length;
    depth += open - close;
    if (depth <= 0) {
      if (curName !== '__IGNORED__') {
        let body = normalizeWs(curLines.join(' '));
        if (curName === 'RulesetManifest') {
          body = body.replace(/schemaVersion:\s*[^;]+;/, 'schemaVersion: <SCHEMA_VERSION>;');
        }
        interfaces.push(`${curName}:${body}`);
      }
      curName = null;
      curLines = [];
      depth = 0;
    }
  }
  interfaces.sort();

  const strippedSlots = stripTsComments(slotsText);
  const slotDefsMatch = strippedSlots.match(/APPEARANCE_SLOT_DEFS[\s\S]*?=\s*\[([\s\S]*?)\];/);
  const slots = slotDefsMatch ? normalizeWs(slotDefsMatch[1]) : '';
  const hookOps = extractHookOps(hooksText).sort();

  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ types, interfaces, slots, hookOps }), 'utf8')
    .digest('hex')
    .slice(0, 16);
}

function extractManifestInterfacesAndProps(typesText) {
  const cutoff = typesText.indexOf('// ---- Runtime Types ----');
  const section = cutoff >= 0 ? typesText.slice(0, cutoff) : typesText;
  const lines = section.split(/\r?\n/);

  const interfaces = new Map();
  let curName = null;
  let depth = 0;

  for (const line of lines) {
    if (!curName) {
      const m = line.match(/^export\s+interface\s+(\w+)(?:\s+extends\s+[\w,\s]+)?\s*\{/);
      if (m) {
        const name = m[1];
        if (!IGNORED_INTERFACES.has(name)) {
          curName = name;
          interfaces.set(name, []);
        } else {
          curName = '__IGNORED__';
        }
        depth = 1;
        // Account for any additional braces on the opening line
        const open = (line.match(/\{/g) || []).length;
        const close = (line.match(/\}/g) || []).length;
        depth = open - close;
        if (depth <= 0) curName = null;
      }
      continue;
    }

    if (depth === 1 && curName !== '__IGNORED__') {
      const propMatch = line.match(/^\s{2}([A-Za-z_]\w*)\??\s*:/);
      if (propMatch) {
        interfaces.get(curName).push(propMatch[1]);
      }
    }

    const open = (line.match(/\{/g) || []).length;
    const close = (line.match(/\}/g) || []).length;
    depth += open - close;
    if (depth <= 0) {
      curName = null;
      depth = 0;
    }
  }

  return interfaces;
}

function extractAppearanceSlots(slotsText) {
  const slots = [];
  for (const m of slotsText.matchAll(/\{\s*id:\s*'([^']+)'/g)) {
    slots.push(m[1]);
  }
  return slots;
}

function extractHookOps(hooksText) {
  const start = hooksText.indexOf('export function executeHookActions');
  const body = start >= 0 ? hooksText.slice(start) : hooksText;
  const switchStart = body.indexOf('switch (act.op)');
  const switchEnd = body.indexOf('export function dispatchHooks');
  const slice = switchStart >= 0 ? body.slice(switchStart, switchEnd > switchStart ? switchEnd : undefined) : body;
  const ops = [];
  for (const m of slice.matchAll(/^\s*case\s+'([^']+)'\s*:/gm)) {
    if (!ops.includes(m[1])) ops.push(m[1]);
  }
  return ops;
}

function extractFiredTriggers(srcDir) {
  const triggers = new Set();
  for (const file of walkTsFiles(srcDir)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/dispatchHooks\([^,]+,\s*[^,]+,\s*'([^']+)'/g)) {
      triggers.add(m[1]);
    }
  }
  return [...triggers].sort();
}

function extractChargenKinds(typesText) {
  const m = typesText.match(/export\s+interface\s+ChargenStepDef\s*\{[\s\S]*?\bkind:\s*([^;]+);/);
  if (!m) return [];
  return [...m[1].matchAll(/'([^']+)'/g)].map((hit) => hit[1]);
}

function hasBacktickToken(docText, token) {
  return docText.includes(`\`${token}\``);
}

export function syncManifestSchemaVersion({ root = DEFAULT_ROOT, noBump = false } = {}) {
  const docPath = path.join(root, 'docs', 'rules_manifest_reference.md');
  const limitsPath = path.join(root, 'src', 'core', 'limits.ts');
  const typesPath = path.join(root, 'src', 'core', 'types.ts');
  const slotsPath = path.join(root, 'src', 'core', 'appearanceSlots.ts');
  const hooksPath = path.join(root, 'src', 'engine', 'hooks.ts');

  const limitsText = fs.readFileSync(limitsPath, 'utf8');
  const typesText = fs.readFileSync(typesPath, 'utf8');
  const slotsText = fs.readFileSync(slotsPath, 'utf8');
  const hooksText = fs.readFileSync(hooksPath, 'utf8');
  const docText = fs.existsSync(docPath) ? fs.readFileSync(docPath, 'utf8') : '';

  const currentVer = extractSchemaVersionFromSource(limitsText, typesText) ?? 1;
  const currentFingerprint = computeManifestSchemaFingerprint({ typesText, slotsText, hooksText });
  const docFingerprint = extractSchemaFingerprintFromDoc(docText);

  const headLimits = readGitShow(root, 'HEAD:src/core/limits.ts');
  const headTypes = readGitShow(root, 'HEAD:src/core/types.ts');
  const headVer = headLimits || headTypes ? extractSchemaVersionFromSource(headLimits, headTypes) : null;

  let nextVer = currentVer;
  if (docFingerprint !== currentFingerprint) {
    if (!noBump && !(headVer !== null && currentVer > headVer)) {
      nextVer = currentVer + 1;
    }

    if (nextVer !== currentVer) {
      const updatedLimits = limitsText.replace(
        /(export\s+const\s+MANIFEST_SCHEMA_VERSION\s*=\s*)\d+(\s*;)/,
        `$1${nextVer}$2`
      );
      if (updatedLimits !== limitsText) {
        fs.writeFileSync(limitsPath, updatedLimits, 'utf8');
      }
      const schemaTargets = [
        'src/presets/dnd55.ts',
        'scripts/build_maid_rpg_lorebook.mjs',
        'scripts/build_dnd_srd_lorebook.mjs',
        'scripts/build_velvet_labyrinth_lorebook.mjs',
        'scripts/build_tri_state_core_lorebook.mjs',
        'scripts/build_tri_state_fantasy_lorebook.mjs',
      ];
      for (const rel of schemaTargets) {
        const full = path.join(root, rel);
        if (!fs.existsSync(full)) continue;
        const src = fs.readFileSync(full, 'utf8');
        const next = src.replace(/(\bschemaVersion:\s*)\d+(,)/, `$1${nextVer}$2`);
        if (next !== src) fs.writeFileSync(full, next, 'utf8');
      }
    }

    if (docText) {
      let nextDoc = docText.replace(
        /(>\s*\*\*Schema Version:\*\*\s*`)\d+(`)/,
        `$1${nextVer}$2`
      );
      if (/Schema Fingerprint:\*\*\s*`[a-f0-9]+`/.test(nextDoc)) {
        nextDoc = nextDoc.replace(
          /(>\s*\*\*Schema Fingerprint:\*\*\s*`)[a-f0-9]+(`)/,
          `$1${currentFingerprint}$2`
        );
      } else {
        nextDoc = nextDoc.replace(
          /(>\s*\*\*Schema Version:\*\*\s*`\d+`[^\r\n]*)/,
          `$1\n> **Schema Fingerprint:** \`${currentFingerprint}\``
        );
      }
      if (nextDoc !== docText) {
        fs.writeFileSync(docPath, nextDoc, 'utf8');
      }
    }
  }

  return {
    bumped: nextVer !== currentVer,
    from: currentVer,
    version: nextVer,
    fingerprint: currentFingerprint,
    prevFingerprint: docFingerprint,
  };
}

export function checkManifestReference({
  root = DEFAULT_ROOT,
  staged = false,
  docTextOverride,
  limitsTextOverride,
  typesTextOverride,
  slotsTextOverride,
  hooksTextOverride,
  headSnapshotOverride,
} = {}) {
  const errors = [];
  const docPath = path.join(root, 'docs', 'rules_manifest_reference.md');
  const limitsPath = path.join(root, 'src', 'core', 'limits.ts');
  const typesPath = path.join(root, 'src', 'core', 'types.ts');
  const slotsPath = path.join(root, 'src', 'core', 'appearanceSlots.ts');
  const hooksPath = path.join(root, 'src', 'engine', 'hooks.ts');
  const srcDir = path.join(root, 'src');

  if (docTextOverride === undefined && !fs.existsSync(docPath)) {
    return {
      ok: false,
      errors: [`Missing ${path.relative(root, docPath)}`],
      summary: {},
    };
  }

  const docText = docTextOverride ?? fs.readFileSync(docPath, 'utf8');
  const limitsText = limitsTextOverride ?? (fs.existsSync(limitsPath) ? fs.readFileSync(limitsPath, 'utf8') : '');
  const typesText = typesTextOverride ?? fs.readFileSync(typesPath, 'utf8');
  const slotsText = slotsTextOverride ?? fs.readFileSync(slotsPath, 'utf8');
  const hooksText = hooksTextOverride ?? fs.readFileSync(hooksPath, 'utf8');

  // 1. Schema version & fingerprint sync
  const typesSchemaVer = extractSchemaVersionFromSource(limitsText, typesText);
  const docSchemaVer = extractSchemaVersionFromDoc(docText);
  const currentFingerprint = computeManifestSchemaFingerprint({ typesText, slotsText, hooksText });
  const docFingerprint = extractSchemaFingerprintFromDoc(docText);
  if (typesSchemaVer === null) {
    errors.push('Could not parse MANIFEST_SCHEMA_VERSION from src/core/limits.ts or RulesetManifest.schemaVersion from src/core/types.ts.');
  } else if (docSchemaVer === null) {
    errors.push('Could not parse "> **Schema Version:** `<n>`" from docs/rules_manifest_reference.md.');
  } else if (typesSchemaVer !== docSchemaVer) {
    errors.push(
      `Schema version mismatch: source schemaVersion=${typesSchemaVer} != docs/rules_manifest_reference.md Schema Version=${docSchemaVer}.`
    );
  }
  if (!docFingerprint || docFingerprint !== currentFingerprint) {
    errors.push(
      `Schema fingerprint mismatch: docs/rules_manifest_reference.md fingerprint=${docFingerprint ?? 'missing'} != computed=${currentFingerprint}. Run \`node scripts/build.mjs\` and update docs/rules_manifest_reference.md.`
    );
  }

  // 2. Interfaces & top-level properties
  const interfaces = extractManifestInterfacesAndProps(typesText);
  let totalProps = 0;
  for (const [iface, props] of interfaces.entries()) {
    if (!hasBacktickToken(docText, iface)) {
      errors.push(`Missing interface \`${iface}\` in docs/rules_manifest_reference.md.`);
    }
    for (const prop of props) {
      totalProps++;
      if (!hasBacktickToken(docText, prop)) {
        errors.push(`Missing property \`${prop}\` (from \`${iface}\`) in docs/rules_manifest_reference.md.`);
      }
    }
  }

  // 3. Appearance slots
  const slots = extractAppearanceSlots(slotsText);
  for (const slot of slots) {
    if (!hasBacktickToken(docText, slot)) {
      errors.push(`Missing appearance slot \`${slot}\` in docs/rules_manifest_reference.md.`);
    }
  }

  // 4. Hook ops & fired triggers
  const hookOps = extractHookOps(hooksText);
  for (const op of hookOps) {
    if (!hasBacktickToken(docText, op)) {
      errors.push(`Missing HookAction op \`${op}\` in docs/rules_manifest_reference.md.`);
    }
  }
  const firedTriggers = extractFiredTriggers(srcDir);
  for (const trg of firedTriggers) {
    if (!hasBacktickToken(docText, trg)) {
      errors.push(`Missing fired hook trigger \`${trg}\` in docs/rules_manifest_reference.md.`);
    }
  }

  // 5. Chargen step kinds
  const chargenKinds = extractChargenKinds(typesText);
  for (const kind of chargenKinds) {
    if (!hasBacktickToken(docText, kind)) {
      errors.push(`Missing chargen step kind \`${kind}\` in docs/rules_manifest_reference.md.`);
    }
  }

  // 6. Staged / HEAD snapshot guard: enforce schemaVersion bump on schema changes
  if ((staged || headSnapshotOverride) && typesSchemaVer !== null) {
    const headLimits = headSnapshotOverride?.limitsText ?? readGitShow(root, 'HEAD:src/core/limits.ts');
    const headTypes = headSnapshotOverride?.typesText ?? readGitShow(root, 'HEAD:src/core/types.ts');
    const headSlots = headSnapshotOverride?.slotsText ?? readGitShow(root, 'HEAD:src/core/appearanceSlots.ts');
    const headHooks = headSnapshotOverride?.hooksText ?? readGitShow(root, 'HEAD:src/engine/hooks.ts');

    const headSchemaVer = headLimits || headTypes ? extractSchemaVersionFromSource(headLimits, headTypes) : null;
    const headFingerprint =
      headTypes && headSlots && headHooks
        ? computeManifestSchemaFingerprint({ typesText: headTypes, slotsText: headSlots, hooksText: headHooks })
        : null;

    if (headFingerprint && headFingerprint !== currentFingerprint && headSchemaVer !== null && typesSchemaVer <= headSchemaVer) {
      errors.push(
        `Manifest schema changed (properties/types/slots/hook ops added, changed, or removed) since HEAD (fingerprint ${headFingerprint} -> ${currentFingerprint}), but schemaVersion is still ${typesSchemaVer} (HEAD=${headSchemaVer}). Run \`node scripts/build.mjs\` to bump MANIFEST_SCHEMA_VERSION and update docs/rules_manifest_reference.md.`
      );
    }

    if (staged) {
      const stagedFiles = getStagedFiles(root);
      if (headSchemaVer !== null && headSchemaVer !== typesSchemaVer && !stagedFiles.includes('docs/rules_manifest_reference.md')) {
        errors.push(
          `MANIFEST_SCHEMA_VERSION changed (${headSchemaVer} -> ${typesSchemaVer}); docs/rules_manifest_reference.md must also be updated and staged.`
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    summary: {
      schemaVersion: typesSchemaVer,
      schemaFingerprint: currentFingerprint,
      interfaces: interfaces.size,
      properties: totalProps,
      appearanceSlots: slots.length,
      hookOps: hookOps.length,
      firedTriggers: firedTriggers.length,
      chargenKinds: chargenKinds.length,
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  const staged = process.argv.includes('--staged');
  const res = checkManifestReference({ root: DEFAULT_ROOT, staged });
  if (!res.ok) {
    console.error('[check_manifest_reference] ERROR:');
    for (const err of res.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  const s = res.summary;
  console.log(
    `[check_manifest_reference] OK — schema v${s.schemaVersion} (${s.interfaces} interfaces, ${s.properties} props, ${s.appearanceSlots} slots, ${s.hookOps} hook ops, ${s.firedTriggers} triggers, ${s.chargenKinds} chargen kinds).`
  );
}
