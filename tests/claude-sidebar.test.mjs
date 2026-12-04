import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  detectPackageManager,
  goalsFromSections,
  inspectGitChanges,
  isProjectServer,
  readSettings,
  readWorkspaceScripts,
  updateSettings,
} from '../plugins/claude-sidebar/sidecars/workspace/main.mjs';
import { buildCustomAssets } from '../scripts/build-custom.mjs';

function makeTempDir(prefix = 'anti-pro-max-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('detectPackageManager recognizes pnpm, yarn, bun, and defaults to npm', (t) => {
  const base = makeTempDir();
  t.after(() => rmSync(base, { recursive: true, force: true }));

  const dNpm = join(base, 'npm-proj');
  mkdirSync(dNpm);
  assert.equal(detectPackageManager(dNpm), 'npm');

  const dPnpm = join(base, 'pnpm-proj');
  mkdirSync(dPnpm);
  writeFileSync(join(dPnpm, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
  assert.equal(detectPackageManager(dPnpm), 'pnpm');

  const dYarn = join(base, 'yarn-proj');
  mkdirSync(dYarn);
  writeFileSync(join(dYarn, 'yarn.lock'), '');
  assert.equal(detectPackageManager(dYarn), 'yarn');

  const dBun = join(base, 'bun-proj');
  mkdirSync(dBun);
  writeFileSync(join(dBun, 'bun.lockb'), '');
  assert.equal(detectPackageManager(dBun), 'bun');
});

test('readWorkspaceScripts parses package.json, pyproject.toml (uv/poetry), and Makefile', (t) => {
  const ws = makeTempDir('ws-scripts-');
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  writeFileSync(join(ws, 'pnpm-lock.yaml'), '');
  writeFileSync(
    join(ws, 'package.json'),
    JSON.stringify({ scripts: { dev: 'vite', build: 'vite build' } })
  );
  writeFileSync(join(ws, 'uv.lock'), '');
  writeFileSync(
    join(ws, 'pyproject.toml'),
    `[project]\nname = "demo"\n\n[project.scripts]\nserve = "demo.cli:main"\n`
  );
  writeFileSync(
    join(ws, 'Makefile'),
    `.PHONY: test\ntest:\n\tpytest\nlint:\n\truff check .\n`
  );

  const scripts = readWorkspaceScripts(ws);
  assert.deepEqual(
    scripts.map((s) => `${s.runner}:${s.name}`),
    ['pnpm:dev', 'pnpm:build', 'uv:serve', 'make:test', 'make:lint']
  );
});

test('readSettings and updateSettings handle standalone and theme-patch modes safely', (t) => {
  const dir = makeTempDir('settings-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const settingsPath = join(dir, 'plugins', 'claude-sidebar', 'settings.json');
  const themeConfigPath = join(dir, 'theme-patch', 'user', 'config.json');

  // 1. Standalone mode (no theme-patch config)
  const initial = readSettings({ settingsPath, themeConfigPath });
  assert.equal(initial.ok, true);
  assert.equal(initial.sidebar.lang, 'auto');
  assert.equal(initial.themePatch.installed, false);

  const afterStandalone = updateSettings(
    { sidebar: { lang: 'en', handoffLang: 'zh-CN', terminal: 'wt', injectedField: 'bad' } },
    { settingsPath, themeConfigPath }
  );
  assert.equal(afterStandalone.sidebar.lang, 'en');
  assert.equal(afterStandalone.sidebar.handoffLang, 'zh-CN');
  assert.equal(afterStandalone.sidebar.terminal, 'wt');
  assert.equal('injectedField' in afterStandalone.sidebar, false);

  // 2. Theme Patch installed mode (preserves unrelated keys)
  mkdirSync(join(dir, 'theme-patch', 'user'), { recursive: true });
  writeFileSync(
    themeConfigPath,
    JSON.stringify({
      enabled: true,
      preset: 'absolutely',
      darkPreset: 'claude-warm',
      installedLocale: 'zh-CN',
      contextLimit: 256000,
      modules: { i18n: true, metrics: true, customCss: true, customJs: true },
      themeVars: { '--custom': '1px' },
    })
  );

  const updated = updateSettings(
    {
      themePatch: {
        preset: 'morandi',
        installedLocale: 'en',
        userModules: { quotaBar: false, clawdMascot: true, soundAlerts: false },
        turnTiming: { enabled: true, format: ' YYYY/MM/DD hh:mm A ' },
      },
    },
    { settingsPath, themeConfigPath }
  );

  assert.equal(updated.themePatch.installed, true);
  assert.equal(updated.themePatch.config.preset, 'morandi');
  assert.equal(updated.themePatch.config.installedLocale, 'en');
  assert.equal(updated.themePatch.config.modules.i18n, false);
  assert.equal(updated.themePatch.config.userModules.quotaBar, false);
  assert.equal(updated.themePatch.config.userModules.clawdMascot, true);
  assert.equal(updated.themePatch.config.userModules.soundAlerts, false);
  assert.deepEqual(updated.themePatch.config.turnTiming, { enabled: true, format: 'YYYY/MM/DD hh:mm A' });
  const disabled = updateSettings({ themePatch: { turnTiming: { enabled: false, format: 'A'.repeat(65) } } }, { settingsPath, themeConfigPath });
  assert.deepEqual(disabled.themePatch.config.turnTiming, { enabled: false, format: 'YYYY/MM/DD hh:mm A' });

  const rawTheme = JSON.parse(readFileSync(themeConfigPath, 'utf8'));
  assert.equal(rawTheme.contextLimit, 256000);
  assert.deepEqual(rawTheme.themeVars, { '--custom': '1px' });
  assert.equal(rawTheme.modules.quotaBar, false);
  assert.equal(rawTheme.modules.clawdMascot, true);
  assert.equal(rawTheme.modules.soundAlerts, false);

  const presetUpdated = updateSettings(
    { themePatch: { preset: 'claude-desktop-purewhite', darkPreset: 'onyx' } },
    { settingsPath, themeConfigPath }
  );
  assert.equal(presetUpdated.themePatch.config.preset, 'claude-desktop-purewhite');
  assert.equal(presetUpdated.themePatch.config.darkPreset, 'onyx');

  const presetIgnored = updateSettings(
    { themePatch: { preset: 'onyx', darkPreset: 'morandi' } },
    { settingsPath, themeConfigPath }
  );
  assert.equal(presetIgnored.themePatch.config.preset, 'claude-desktop-purewhite');
  assert.equal(presetIgnored.themePatch.config.darkPreset, 'onyx');

  const cursorUpdated = updateSettings(
    { themePatch: { preset: 'cursor' } },
    { settingsPath, themeConfigPath }
  );
  assert.equal(cursorUpdated.themePatch.config.preset, 'cursor');

  const notionUpdated = updateSettings(
    { themePatch: { preset: 'notion' } },
    { settingsPath, themeConfigPath }
  );
  assert.equal(notionUpdated.themePatch.config.preset, 'notion');

  const appleUpdated = updateSettings(
    { themePatch: { preset: 'apple' } },
    { settingsPath, themeConfigPath }
  );
  assert.equal(appleUpdated.themePatch.config.preset, 'apple');
});

test('goalsFromSections formats active and completed goal items cleanly', () => {
  const goals = goalsFromSections([
    {
      key: 'goals',
      title: 'Goals',
      items: [
        { value: { '@type': 'type.googleapis.com/exa.GoalState', goalText: 'Build module bundler', state: 'STATE_ACTIVE' } },
        { value: { '@type': 'type.googleapis.com/exa.GoalState', goalText: 'Finish setup', state: 'STATE_COMPLETED' } },
      ],
    },
  ]);

  assert.equal(goals.length, 2);
  assert.equal(goals[0].text, 'Build module bundler');
  assert.equal(goals[0].status, '进行中');
  assert.equal(goals[1].text, 'Finish setup');
  assert.equal(goals[1].status, '已完成');
});

test('inspectGitChanges reports branch, untracked, and modified files on a temp git repo', async (t) => {
  const repo = makeTempDir('git-repo-');
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  execFileSync('git', ['init'], { cwd: repo });
  execFileSync('git', ['config', 'user.email', 'ci@example.com'], { cwd: repo });
  execFileSync('git', ['config', 'user.name', 'CI Bot'], { cwd: repo });

  writeFileSync(join(repo, 'app.txt'), 'hello\n');
  execFileSync('git', ['add', 'app.txt'], { cwd: repo });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repo });

  writeFileSync(join(repo, 'app.txt'), 'hello\nworld\n');
  writeFileSync(join(repo, 'new.txt'), 'untracked\n');

  const res = await inspectGitChanges(repo);
  assert.equal(res.isRepo, true);
  assert.equal(res.fileCount, 2);
  assert.ok(res.additions >= 1);
  assert.equal(res.files.some((f) => f.path === 'app.txt' && f.status === 'M'), true);
  assert.equal(res.files.some((f) => f.path === 'new.txt' && f.status === 'U'), true);
});

test('buildCustomAssets generates valid full and subset bundles', (t) => {
  const outAll = makeTempDir('build-all-');
  const outSub = makeTempDir('build-sub-');
  t.after(() => {
    rmSync(outAll, { recursive: true, force: true });
    rmSync(outSub, { recursive: true, force: true });
  });

  const fullRes = buildCustomAssets({ modules: ['all'], outDir: outAll });
  assert.deepEqual(fullRes.modules, ['quota-bar', 'clawd-mascot', 'i18n-supplement', 'sidebar-bridge', 'turn-timing', 'sound-alerts']);
  assert.equal(existsSync(fullRes.jsPath), true);
  assert.equal(existsSync(fullRes.cssPath), true);

  const fullJs = readFileSync(fullRes.jsPath, 'utf8');
  assert.match(fullJs, /__AG_PLUGIN_QUOTA_BAR_START__/);
  assert.match(fullJs, /__AG_PLUGIN_CLAWD_MASCOT_START__/);
  assert.match(fullJs, /__AG_PLUGIN_CLAUDE_SIDEBAR_ENTRY_START__/);
  assert.match(fullJs, /__AG_PLUGIN_TURN_TIMING_START__/);
  assert.match(fullJs, /__AG_PLUGIN_SOUND_ALERTS_START__/);

  const subRes = buildCustomAssets({ modules: ['quota-bar'], outDir: outSub });
  assert.deepEqual(subRes.modules, ['quota-bar']);
  const subJs = readFileSync(subRes.jsPath, 'utf8');
  assert.match(subJs, /__AG_PLUGIN_QUOTA_BAR_START__/);
  assert.doesNotMatch(subJs, /__AG_PLUGIN_CLAWD_MASCOT_START__/);
});

test('isProjectServer matches workspace path boundaries in cmd or exe', () => {
  const ws = 'C:\\Users\\Demo\\repo';
  assert.equal(isProjectServer({ cmd: '"node.exe" "C:\\Users\\Demo\\repo\\server.js"' }, ws), true);
  assert.equal(isProjectServer({ exe: 'C:\\Users\\Demo\\repo\\.venv\\Scripts\\python.exe', cmd: 'python -m app' }, ws), true);
  assert.equal(isProjectServer({ cmd: 'vite --root=C:/Users/Demo/repo' }, ws), true);
  assert.equal(isProjectServer({ cmd: '"node.exe" "C:\\Users\\Demo\\repo-other\\server.js"' }, ws), false);
  assert.equal(isProjectServer({ cmd: '"D:\\Program Files\\ZCode\\ZCode.exe"' }, ws), false);
  assert.equal(isProjectServer({ cmd: '"node.exe" "C:\\Users\\Demo\\repo\\server.js"' }, ''), false);
});
