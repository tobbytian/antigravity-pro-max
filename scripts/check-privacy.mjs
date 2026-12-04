/**
 * Scan repository files for accidental personal paths, machine-specific wrappers, or leaked tokens.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const REPO_ROOT = resolve(__dirname, '..');

const IGNORE_DIRS = new Set(['.git', 'node_modules', '.cache', '__pycache__', '.pytest_cache']);
const TEXT_EXTS = new Set(['.js', '.mjs', '.cjs', '.css', '.html', '.json', '.md', '.ps1', '.yml', '.yaml', '.txt']);

const FORBIDDEN_FILES = new Set(['AntigravityThemeDaemon.vbs']);

const PLACEHOLDER_USERS = new Set(['<user>', 'user', 'username', 'yourname', 'example', 'demo', 'runneradmin', 'administrator']);

const WIN_USER_RE = /([A-Za-z]:\\\\?Users\\\\?([^\\/"'`\s<>|]+))/g;
const SECRET_RE = /\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,})\b/g;

export function scanPrivacy(rootDir = REPO_ROOT) {
  const findings = [];

  function walk(dir) {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (IGNORE_DIRS.has(ent.name)) continue;
      const full = join(dir, ent.name);
      const rel = relative(rootDir, full).replace(/\\/g, '/');

      if (ent.isDirectory()) {
        walk(full);
        continue;
      }

      if (FORBIDDEN_FILES.has(ent.name)) {
        findings.push({ file: rel, line: 0, reason: `Forbidden machine-specific file: ${ent.name}` });
        continue;
      }

      const ext = extname(ent.name).toLowerCase();
      if (!TEXT_EXTS.has(ext)) continue;

      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.size > 2 * 1024 * 1024) continue;

      const text = readFileSync(full, 'utf8');
      const lines = text.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (rel === 'scripts/check-privacy.mjs') return;

        for (const m of line.matchAll(WIN_USER_RE)) {
          const userSeg = String(m[2] || '').trim().toLowerCase();
          if (!PLACEHOLDER_USERS.has(userSeg)) {
            findings.push({
              file: rel,
              line: idx + 1,
              reason: `Hardcoded Windows user path segment (${m[1]})`,
            });
          }
        }
        for (const m of line.matchAll(SECRET_RE)) {
          findings.push({
            file: rel,
            line: idx + 1,
            reason: `Potential secret/token match (${m[1].slice(0, 8)}...)`,
          });
        }
      });
    }
  }

  walk(rootDir);
  return findings;
}

const isEntry =
  process.argv[1] &&
  resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isEntry) {
  const findings = scanPrivacy(REPO_ROOT);
  if (findings.length > 0) {
    console.error(`Privacy check failed (${findings.length} finding(s)):`);
    for (const f of findings) {
      console.error(`  - ${f.file}:${f.line} -> ${f.reason}`);
    }
    process.exit(1);
  }
  console.log('Privacy check passed: 0 findings.');
}
