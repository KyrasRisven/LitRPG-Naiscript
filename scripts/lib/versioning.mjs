import crypto from 'node:crypto';
import fs from 'node:fs';

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const MANIFEST_MARKER = 'LITRPG_LB_RULESET_MANIFEST';
const DATA_START = '<!-- LITRPG_DATA_START -->';
const DATA_END = '<!-- LITRPG_DATA_END -->';

export function parseSemver(v) {
  const m = String(v || '').trim().match(SEMVER_RE);
  if (!m) {
    throw new Error(`Invalid semver version: '${String(v)}' (expected MAJOR.MINOR.PATCH)`);
  }
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function isValidSemver(v) {
  return SEMVER_RE.test(String(v || '').trim());
}

export function formatSemver({ major, minor, patch }) {
  return `${major}.${minor}.${patch}`;
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  return 0;
}

export function bumpSemver(v, level = 'patch') {
  const p = parseSemver(v);
  if (level === 'major') return formatSemver({ major: p.major + 1, minor: 0, patch: 0 });
  if (level === 'minor') return formatSemver({ major: p.major, minor: p.minor + 1, patch: 0 });
  if (level === 'patch') return formatSemver({ major: p.major, minor: p.minor, patch: p.patch + 1 });
  throw new Error(`Invalid bump level: '${level}' (expected patch, minor, or major)`);
}

export function sha256(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

export function extractNaiscriptVersion(bundleText) {
  const headerMatch = String(bundleText || '').match(/^\/\*---([\s\S]*?)---\*\//);
  if (!headerMatch) return null;
  const verMatch = headerMatch[1].match(/^\s*version:\s*(\S+)\s*$/m);
  return verMatch ? verMatch[1].trim() : null;
}

export function extractBundledInterpreterVersion(bundleText) {
  const m = String(bundleText || '').match(/const\s+INTERPRETER_VERSION\s*=\s*['"]([^'"]+)['"]/);
  return m ? m[1].trim() : null;
}

export function normalizeNaiscriptBody(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/^\/\*---[\s\S]*?---\*\/\s*/, '')
    .replace(/(?:export\s+)?const\s+INTERPRETER_VERSION\s*=\s*['"][^'"]+['"]/g, "const INTERPRETER_VERSION = '__VERSION__'")
    .trim();
}

export function resolveNextVersion({ pkgVersion, prevVersion, prevHash, nextHash, explicitBump, noBump }) {
  const safePkg = formatSemver(parseSemver(pkgVersion));
  const hasValidPrev = prevVersion && isValidSemver(prevVersion);
  const base = hasValidPrev && compareSemver(prevVersion, safePkg) > 0 ? prevVersion : safePkg;

  if (explicitBump) {
    return { version: bumpSemver(base, explicitBump), bumped: true, from: base };
  }
  if (noBump) {
    return { version: safePkg, bumped: false, from: safePkg };
  }
  if (prevHash && prevHash !== nextHash) {
    if (hasValidPrev && compareSemver(safePkg, prevVersion) > 0) {
      return { version: safePkg, bumped: false, from: safePkg };
    }
    return { version: bumpSemver(base, 'patch'), bumped: true, from: base };
  }
  return { version: base, bumped: base !== safePkg, from: safePkg };
}

function findManifestEntry(lbObj) {
  if (!lbObj || !Array.isArray(lbObj.entries)) return null;
  return lbObj.entries.find((e) => typeof e?.text === 'string' && e.text.includes(MANIFEST_MARKER)) || null;
}

function parseManifestFromEntryText(text) {
  const startIdx = text.indexOf(DATA_START);
  const endIdx = text.indexOf(DATA_END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return null;
  const jsonStart = startIdx + DATA_START.length;
  const rawJson = text.slice(jsonStart, endIdx).trim();
  return {
    manifest: JSON.parse(rawJson),
    prefix: text.slice(0, jsonStart),
    suffix: text.slice(endIdx),
  };
}

export function extractLorebookManifestVersion(lbObj) {
  const entry = findManifestEntry(lbObj);
  if (!entry) return null;
  const parsed = parseManifestFromEntryText(entry.text);
  return parsed?.manifest?.version ? String(parsed.manifest.version).trim() : null;
}

export function normalizeLorebookForHash(lbObj) {
  const clone = structuredClone(lbObj);
  const entry = findManifestEntry(clone);
  if (entry) {
    const parsed = parseManifestFromEntryText(entry.text);
    if (parsed?.manifest && typeof parsed.manifest === 'object') {
      parsed.manifest.version = '__VERSION__';
      entry.text = `${parsed.prefix}\n${JSON.stringify(parsed.manifest, null, 2)}\n${parsed.suffix}`;
    }
  }
  return JSON.stringify(clone);
}

export function syncSourceVersionFile(filePath, pattern, replacement) {
  if (!fs.existsSync(filePath)) return false;
  const cur = fs.readFileSync(filePath, 'utf8');
  const next = cur.replace(pattern, replacement);
  if (next === cur) return false;
  fs.writeFileSync(filePath, next, 'utf8');
  return true;
}

export function parseVersionCliFlags(argv = process.argv.slice(2)) {
  let explicitBump = null;
  let noBump = false;
  for (const arg of argv) {
    if (arg === '--no-bump') {
      noBump = true;
    } else if (arg.startsWith('--bump=')) {
      const level = arg.slice('--bump='.length).trim().toLowerCase();
      if (!['patch', 'minor', 'major'].includes(level)) {
        throw new Error(`Invalid --bump value: '${level}' (expected patch, minor, or major)`);
      }
      explicitBump = level;
    }
  }
  return { explicitBump, noBump };
}
