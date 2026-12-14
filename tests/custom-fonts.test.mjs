import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CORE_DIR = path.join(REPO_ROOT, 'theme-patch', 'core');

const GENERIC_FONT_FAMILIES = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
]);

function sanitizeFontInputValue(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[\u0000-\u001f\u007f;{}<>\\"]/g, '').slice(0, 160).trim();
}

function buildCustomFontStack(raw, kind = 'sans') {
  const cleaned = sanitizeFontInputValue(raw);
  if (!cleaned) return '';
  const parts = cleaned
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, '').trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  const formatted = parts.map((name) => {
    const lower = name.toLowerCase();
    if (GENERIC_FONT_FAMILIES.has(lower)) return lower;
    if (/^[a-zA-Z0-9_-]+$/.test(name)) return name;
    return `'${name.replace(/'/g, '')}'`;
  });
  const fallback =
    kind === 'mono'
      ? "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      : "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei UI', sans-serif";
  return `${formatted.join(', ')}, ${fallback}`;
}

test('custom font stack formatter quotes spaced names, keeps generics unquoted, and strips unsafe chars', () => {
  assert.equal(buildCustomFontStack('', 'sans'), '');
  assert.equal(buildCustomFontStack('   ', 'mono'), '');
  assert.equal(
    buildCustomFontStack('Microsoft YaHei UI', 'sans'),
    "'Microsoft YaHei UI', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei UI', sans-serif"
  );
  assert.equal(
    buildCustomFontStack('Inter, PingFang SC, sans-serif', 'sans'),
    "Inter, 'PingFang SC', sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei UI', sans-serif"
  );
  assert.equal(
    buildCustomFontStack('JetBrains Mono; color: red{}<>\\"', 'mono'),
    "'JetBrains Mono color: red', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
  );
});

test('core manifest.json matches sha256 and byte lengths of core files', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(CORE_DIR, 'manifest.json'), 'utf8'));
  for (const [name, meta] of Object.entries(manifest.files)) {
    const buf = fs.readFileSync(path.join(CORE_DIR, name));
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    assert.equal(buf.length, meta.bytes, `${name} byte length mismatch`);
    assert.equal(sha, meta.sha256, `${name} sha256 mismatch`);
  }
});

test('daemon.mjs and runtime.js pass syntax checks and include system font hooks', () => {
  execFileSync(process.execPath, ['--check', path.join(CORE_DIR, 'daemon.mjs')]);
  execFileSync(process.execPath, ['--check', path.join(CORE_DIR, 'runtime.js')]);

  const daemonSrc = fs.readFileSync(path.join(CORE_DIR, 'daemon.mjs'), 'utf8');
  const runtimeSrc = fs.readFileSync(path.join(CORE_DIR, 'runtime.js'), 'utf8');
  const themeCss = fs.readFileSync(path.join(CORE_DIR, 'theme.css'), 'utf8');

  assert.match(daemonSrc, /__agRequestSystemFonts/);
  assert.match(daemonSrc, /enumerateSystemFonts/);
  assert.match(daemonSrc, /customFontSans/);
  assert.match(daemonSrc, /customFontMono/);
  assert.match(daemonSrc, /customFontComposer/);
  assert.match(runtimeSrc, /applyCustomFontOverride/);
  assert.match(runtimeSrc, /CURATED_FONT_PRESETS/);
  assert.match(runtimeSrc, /ag-workbench-font-select/);
  assert.match(runtimeSrc, /Noto Serif SC/);
  assert.match(runtimeSrc, /Anthropic Serif Web Text/);
  assert.match(runtimeSrc, /Sarasa UI SC/);
  assert.match(runtimeSrc, /Microsoft YaHei UI/);
  assert.match(runtimeSrc, /Anthropic Mono Web/);
  assert.match(runtimeSrc, /Cascadia Code/);
  assert.match(runtimeSrc, /addFontRow\('customFontSans', 'sans'\)/);
  assert.match(runtimeSrc, /addFontRow\('customFontMono', 'mono'\)/);
  assert.match(runtimeSrc, /addFontRow\('customFontComposer', 'composer'\)/);
  assert.match(runtimeSrc, /__sans__/);
  assert.match(themeCss, /\.ag-workbench-font-controls/);
  assert.match(themeCss, /\.ag-workbench-font-select/);
});

test('Windows system font enumeration returns installed font families', { skip: process.platform !== 'win32' }, () => {
  const psScript = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Drawing',
    '(New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name } | Sort-Object -Unique',
  ].join('; ');
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 20000,
  });
  const fonts = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  assert.ok(fonts.length > 0, 'Expected at least one installed Windows font');
});
