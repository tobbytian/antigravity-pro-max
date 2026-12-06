#!/usr/bin/env node
/**
 * Package a clean Windows one-click installer ZIP for GitHub Releases.
 * Usage: node scripts/pack-release.mjs [--version 1.0.0]
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const REPO_ROOT = resolve(__dirname, '..');

function getArg(flag, fallback = null) {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(flag + '=')) return args[i].slice(flag.length + 1);
  }
  return fallback;
}

const version = String(getArg('--version', '1.0.0')).replace(/^v/i, '');
const distDir = join(REPO_ROOT, 'dist');
mkdirSync(distDir, { recursive: true });

// 1. Rebuild custom bundles and theme-patch manifest
execFileSync(process.execPath, [join(REPO_ROOT, 'scripts', 'build-custom.mjs'), '--all'], {
  cwd: REPO_ROOT,
  stdio: 'inherit',
});
execFileSync(process.execPath, [join(REPO_ROOT, 'theme-patch', 'install.mjs'), 'build-manifest'], {
  cwd: REPO_ROOT,
  stdio: 'inherit',
});

// 2. Stage clean release directory
const stageRoot = mkdtempSync(join(tmpdir(), 'antigravity-pro-max-release-'));
const bundleName = `antigravity-pro-max-v${version}`;
const stageDir = join(stageRoot, bundleName);
mkdirSync(stageDir, { recursive: true });

const rootFiles = [
  'install.bat',
  'uninstall.bat',
  'README.md',
  'README.en.md',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
];
for (const file of rootFiles) {
  const src = join(REPO_ROOT, file);
  if (existsSync(src)) cpSync(src, join(stageDir, file));
}

const EXCLUDE_NAMES = new Set([
  '.git',
  '.cache',
  'dist',
  'node_modules',
  '.DS_Store',
  'Thumbs.db',
  'AntigravityThemeDaemon.vbs',
  'GEMINI_TASK.md',
  'settings.json',
]);

function copyFiltered(srcDir, dstDir) {
  mkdirSync(dstDir, { recursive: true });
  for (const ent of readdirSync(srcDir, { withFileTypes: true })) {
    if (EXCLUDE_NAMES.has(ent.name) || ent.name.endsWith('.log')) continue;
    const src = join(srcDir, ent.name);
    const dst = join(dstDir, ent.name);
    if (ent.isDirectory()) {
      copyFiltered(src, dst);
    } else if (ent.isFile()) {
      cpSync(src, dst);
    }
  }
}

for (const dir of ['modules', 'plugins', 'rules', 'scripts', 'theme-patch']) {
  const src = join(REPO_ROOT, dir);
  if (existsSync(src)) copyFiltered(src, join(stageDir, dir));
}

// 3. Compress into dist/antigravity-pro-max-v<version>-windows.zip
const zipName = `${bundleName}-windows.zip`;
const zipPath = join(distDir, zipName);
if (existsSync(zipPath)) rmSync(zipPath, { force: true });

const psCmd = `Compress-Archive -Path '${stageDir.replace(/'/g, "''")}' -DestinationPath '${zipPath.replace(/'/g, "''")}' -CompressionLevel Optimal -Force`;
const res = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCmd], {
  stdio: 'inherit',
  windowsHide: true,
});
rmSync(stageRoot, { recursive: true, force: true });

if (res.status !== 0 || !existsSync(zipPath)) {
  console.error('Failed to build release ZIP.');
  process.exit(res.status || 1);
}

const bytes = statSync(zipPath).size;
const sha256 = createHash('sha256').update(readFileSync(zipPath)).digest('hex');
console.log(JSON.stringify({ ok: true, version, zipPath, bytes, sha256 }, null, 2));
