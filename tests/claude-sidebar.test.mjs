import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

import {
  collectConversationEdits,
  getFilePreview,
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

test('workspace preferences persist independently and preserve older sidebar settings', (t) => {
  const dir = makeTempDir('settings-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const settingsPath = join(dir, 'sidebar.json');
  const options = { settingsPath, themeConfigPath: join(dir, 'theme.json') };
  assert.deepEqual(readSettings(options), {
    ok: true, sidebar: { lang: 'auto', handoffLang: 'auto', terminal: 'auto', autoRefresh: true }, hostLocale: null,
  });
  assert.equal(existsSync(settingsPath), false);
  writeFileSync(settingsPath, JSON.stringify({ lang: 'en', terminal: 'wt', futureKey: 'retained' }));
  assert.equal(readSettings(options).sidebar.autoRefresh, true);
  const updated = updateSettings({ sidebar: { terminal: 'pwsh', handoffLang: 'zh-CN', autoRefresh: false, lang: 'zh-CN', injected: true } }, options);
  assert.deepEqual(updated.sidebar, { lang: 'en', terminal: 'pwsh', handoffLang: 'zh-CN', autoRefresh: false });
  assert.equal(JSON.parse(readFileSync(settingsPath, 'utf8')).futureKey, 'retained');
  const saved = readFileSync(settingsPath, 'utf8');
  updateSettings({ sidebar: { terminal: 'invalid', handoffLang: 'invalid', autoRefresh: 'true' } }, options);
  assert.equal(readFileSync(settingsPath, 'utf8'), saved);
});

test('the sidebar follows the host language without writing global settings', (t) => {
  const dir = makeTempDir('settings-readonly-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const settingsPath = join(dir, 'sidebar.json');
  const themeConfigPath = join(dir, 'theme.json');
  const options = { settingsPath, themeConfigPath };
  const initial = JSON.stringify({ preset: 'apple', modules: { i18n: true, soundAlerts: true } });
  writeFileSync(themeConfigPath, initial);
  assert.equal(readSettings(options).hostLocale, 'zh-CN');
  assert.equal(updateSettings({ themePatch: { preset: 'morandi', modules: { i18n: false } } }, options).ok, true);
  assert.equal(existsSync(settingsPath), false);
  updateSettings({ sidebar: { terminal: 'powershell' }, themePatch: { installedLocale: 'en' } }, options);
  assert.equal(readFileSync(themeConfigPath, 'utf8'), initial);
  writeFileSync(themeConfigPath, JSON.stringify({ modules: { i18n: false } }));
  assert.equal(readSettings(options).hostLocale, 'en');
  writeFileSync(themeConfigPath, JSON.stringify({ enabled: false, modules: { i18n: true } }));
  assert.equal(readSettings(options).hostLocale, null);
});

test('conversation edits omit pending and failed steps and count each confirmed file once', (t) => {
  const dir = makeTempDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const step = (name, status, lines, error) => ({
    type: 'CORTEX_STEP_TYPE_CODE_ACTION', status, error,
    codeAction: {
      actionSpec: { editFile: { path: { absoluteUri: pathToFileURL(join(dir, name)).href } } },
      actionResult: { edit: { diff: { unifiedDiff: { lines } } } },
    },
  });
  const diff = [{ type: 'UNIFIED_DIFF_LINE_TYPE_INSERT', text: 'confirmed change' }];
  const { files, diffMap } = collectConversationEdits([
    step('pending.js', 'CORTEX_STEP_STATUS_PENDING', diff),
    step('cancelled.js', 6, diff),
    step('failed.js', 3, diff, { message: 'failed' }),
    step('unknown.js', undefined, []),
    step('confirmed.js', 'CORTEX_STEP_STATUS_DONE', diff),
    step('confirmed.js', undefined, diff),
  ]);
  assert.deepEqual(files.map(({ name, editCount }) => [name, editCount]), [['confirmed.js', 2]]);
  assert.deepEqual([...diffMap.values()], [[{ type: 'add', text: 'confirmed change' }]]);
});

test('a preview fallback identifies the Git working tree rather than an Agent edit', async (t) => {
  const dir = makeTempDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init');
  const target = join(dir, 'example.js');
  writeFileSync(target, 'before\n');
  git('add', '--', 'example.js');
  writeFileSync(target, 'after\n');
  const preview = await getFilePreview({ filePath: target, conversationId: 'unrelated-session' });
  assert.equal(preview.diffSource, 'working-tree');
  assert.ok(preview.diffLines.some(line => line.type === 'add' && line.text === 'after'));
  git('add', '--', 'example.js');
  const staged = await getFilePreview({ filePath: target, staged: true });
  assert.equal(staged.diffSource, 'git-index');
  assert.ok(staged.diffLines.some(line => line.type === 'add' && line.text === 'after'));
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
  assert.deepEqual(fullRes.modules, ['quota-bar', 'clawd-mascot', 'i18n-supplement', 'sidebar-bridge', 'turn-timing', 'turn-activity', 'sound-alerts']);
  assert.equal(existsSync(fullRes.jsPath), true);
  assert.equal(existsSync(fullRes.cssPath), true);

  const fullJs = readFileSync(fullRes.jsPath, 'utf8');
  assert.match(fullJs, /__AG_PLUGIN_QUOTA_BAR_START__/);
  assert.match(fullJs, /__AG_PLUGIN_CLAWD_MASCOT_START__/);
  assert.match(fullJs, /__AG_PLUGIN_CLAUDE_SIDEBAR_ENTRY_START__/);
  assert.match(fullJs, /__AG_PLUGIN_TURN_TIMING_START__/);
  assert.match(fullJs, /__AG_PLUGIN_TURN_ACTIVITY_MODEL_START__[\s\S]*__AG_PLUGIN_TURN_ACTIVITY_START__/);
  assert.match(readFileSync(fullRes.cssPath, 'utf8'), /__AG_PLUGIN_TURN_ACTIVITY_CSS_START__/);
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
