import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import {
  classifyTrajectoryStatus,
  collectConversationEdits,
  collectStepBackgroundTasks,
  getFilePreview,
  detectPackageManager,
  goalsFromSections,
  inspectGitChanges,
  isProjectServer,
  readSettings,
  readWorkspaceScripts,
  selectProjectTasks,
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
  assert.deepEqual(fullRes.modules, ['quota-bar', 'clawd-mascot', 'i18n-supplement', 'sidebar-bridge', 'turn-timing', 'turn-activity', 'claude-motion', 'composer-polish', 'sound-alerts']);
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

test('sidebar-bridge handles claude-sidebar:send-review for direct send, input insert, and frame validation', async () => {
  const bridgeSrc = readFileSync(join(process.cwd(), 'modules/sidebar-bridge/sidebar-bridge.js'), 'utf8');
  const messageListeners = [];
  const replies = [];
  let sendClicked = 0;
  let injectedText = '';

  const sidecarWin = {
    postMessage(payload, origin) { replies.push({ payload, origin }); },
  };
  const frameEl = {
    src: 'plugin://claude-sidebar--workspace-1/?token=abc&conversationId=conv-1',
    contentWindow: sidecarWin,
    getClientRects() { return [{ width: 320, height: 600 }]; },
    closest(sel) {
      if (sel === '[hidden],[inert]') return null;
      if (sel === '[data-pane-id]') return paneEl;
      return null;
    },
  };
  const sendBtn = {
    tagName: 'BUTTON',
    type: 'submit',
    dataset: { testid: 'send-button' },
    getClientRects() { return [{ width: 28, height: 28 }]; },
    getAttribute(attr) { return attr === 'data-testid' ? 'send-button' : null; },
    matches() { return false; },
    closest() { return null; },
    click() { sendClicked += 1; },
  };
  const editableEl = {
    tagName: 'DIV',
    textContent: '',
    focus() {},
    getClientRects() { return [{ width: 300, height: 40 }]; },
    matches() { return false; },
    closest() { return null; },
    dispatchEvent(ev) {
      const txt = ev?.clipboardData?.getData?.('text/plain');
      if (typeof txt === 'string') {
        this.textContent += txt;
        injectedText = this.textContent;
        ev.preventDefault();
        return false;
      }
      return true;
    },
  };
  const insertedBefore = [];
  const composerChildren = [];
  const docKeydownListeners = [];
  const styleNodes = new Map();

  function makeMockNode(tagName) {
    const attrs = {};
    const children = [];
    const node = {
      tagName: String(tagName || 'DIV').toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      isConnected: true,
      children,
      firstChild: null,
      parentElement: null,
      nextElementSibling: null,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      append(...nodes) {
        for (const n of nodes) {
          if (n && typeof n === 'object') { n.parentElement = node; children.push(n); }
        }
        node.firstChild = children[0] || null;
      },
      appendChild(n) { node.append(n); return n; },
      addEventListener() {},
      querySelector(sel) {
        if (sel === '.ag-srp-text') return children.flatMap(c => [c, ...(c.children || [])]).find(c => c.className === 'ag-srp-text') || null;
        if (sel === '.ag-srp-send') return children.find(c => c.className === 'ag-srp-send') || null;
        if (sel === '.ag-srp-clear') return children.find(c => c.className === 'ag-srp-clear') || null;
        return null;
      },
      remove() {
        node.isConnected = false;
        node.parentElement = null;
      },
    };
    return node;
  }

  const composerEl = {
    getClientRects() { return [{ width: 400, height: 100 }]; },
    matches() { return false; },
    closest() { return null; },
    contains(n) { return n === editableEl || n === sendBtn; },
    firstChild: null,
    insertBefore(newNode, refNode) {
      newNode.parentElement = composerEl;
      newNode.isConnected = true;
      composerEl.firstChild = newNode;
      composerChildren.unshift(newNode);
      insertedBefore.push({ newNode, refNode });
      return newNode;
    },
    querySelectorAll(sel) {
      if (sel.includes('data-lexical-editor')) return [editableEl];
      if (sel.includes('send-button')) return [sendBtn];
      return [];
    },
  };
  const paneEl = {
    querySelectorAll(sel) {
      if (sel.includes('agent-input-box')) return [composerEl];
      return [];
    },
  };

  class MockDataTransfer {
    constructor() { this.map = new Map(); }
    setData(k, v) { this.map.set(k, v); }
    getData(k) { return this.map.get(k) || ''; }
  }
  class MockClipboardEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.clipboardData = init.clipboardData;
      this.defaultPrevented = false;
    }
    preventDefault() { this.defaultPrevented = true; }
  }
  class MockPointerEvent { constructor(type, init) { this.type = type; Object.assign(this, init); } }

  class MockURL extends URL {
    get origin() {
      return this.protocol === 'plugin:' ? `${this.protocol}//${this.host}` : super.origin;
    }
  }

  const document = {
    documentElement: { lang: 'en', appendChild(n) { if (n?.id) styleNodes.set(n.id, n); } },
    head: { appendChild(n) { if (n?.id) styleNodes.set(n.id, n); } },
    getElementById(id) { return styleNodes.get(id) || null; },
    createElement(tag) { return makeMockNode(tag); },
    querySelectorAll(sel) {
      if (sel.includes('sidecar-iframe')) return [frameEl];
      if (sel.includes('agent-input-box')) return [composerEl];
      return [];
    },
    addEventListener(type, fn) { if (type === 'keydown') docKeydownListeners.push(fn); },
    removeEventListener() {},
  };
  const cleanups = [];
  const windowObj = {
    document,
    DataTransfer: MockDataTransfer,
    ClipboardEvent: MockClipboardEvent,
    PointerEvent: MockPointerEvent,
    performance,
    URL: MockURL,
    setTimeout,
    clearTimeout,
    addEventListener(type, fn) { if (type === 'message') messageListeners.push(fn); },
    removeEventListener() {},
  };
  windowObj.window = windowObj;
  windowObj.top = windowObj;

  runInNewContext(bridgeSrc, {
    ...windowObj,
    ctx: { onCleanup(fn) { cleanups.push(fn); } },
  });
  assert.ok(messageListeners.length >= 1);
  const onMsg = messageListeners[0];

  // Untrusted origin / wrong source is ignored
  await onMsg({
    source: {},
    origin: 'https://evil.example',
    data: { type: 'claude-sidebar:send-review', requestId: 'req-bad', text: 'bad', submit: true },
  });
  assert.equal(replies.length, 0);

  // Insert into input without submitting
  await onMsg({
    source: sidecarWin,
    origin: 'plugin://claude-sidebar--workspace-1',
    data: { type: 'claude-sidebar:send-review', requestId: 'req-insert', text: 'Review note 1', submit: false },
  });
  assert.equal(injectedText, 'Review note 1');
  assert.equal(sendClicked, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(replies[0])), {
    payload: { type: 'claude-sidebar:send-review-result', requestId: 'req-insert', ok: true, submitted: false },
    origin: 'plugin://claude-sidebar--workspace-1',
  });

  // Direct send appends & clicks send button
  await onMsg({
    source: sidecarWin,
    origin: 'plugin://claude-sidebar--workspace-1',
    data: { type: 'claude-sidebar:send-review', requestId: 'req-send', text: 'Review note 2', submit: true },
  });
  assert.equal(injectedText, 'Review note 1\n\nReview note 2');
  assert.equal(sendClicked, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(replies[1])), {
    payload: { type: 'claude-sidebar:send-review-result', requestId: 'req-send', ok: true, submitted: true },
    origin: 'plugin://claude-sidebar--workspace-1',
  });

  // Sync review stage renders "1 comment" pill above composer and attaches on Enter
  await onMsg({
    source: sidecarWin,
    origin: 'plugin://claude-sidebar--workspace-1',
    data: {
      type: 'claude-sidebar:sync-review-stage',
      count: 1,
      fileCount: 1,
      markdown: '### `app.js`\n- **L10**:\n  > fix typo',
      summary: 'app.js:L10',
    },
  });
  assert.equal(insertedBefore.length, 1);
  assert.equal(composerChildren[0].getAttribute('data-ag-sidebar-review-pill'), '1');
  assert.equal(composerChildren[0].querySelector('.ag-srp-text').textContent, '1 comment');

  let enterPrevented = false;
  assert.ok(docKeydownListeners.length >= 1);
  docKeydownListeners[0]({
    key: 'Enter',
    target: editableEl,
    preventDefault() { enterPrevented = true; },
    stopImmediatePropagation() {},
  });
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(enterPrevented, true);
  assert.ok(injectedText.includes('fix typo'));
  assert.equal(sendClicked, 2);
  assert.equal(composerChildren[0].isConnected, false);
  assert.deepEqual(JSON.parse(JSON.stringify(replies[2])), {
    payload: { type: 'claude-sidebar:clear-staged-review' },
    origin: 'plugin://claude-sidebar--workspace-1',
  });

  for (const fn of cleanups) fn();
});

test('workspace index.html includes multi-line diff selection and direct agent delivery hooks', () => {
  const html = readFileSync(join(process.cwd(), 'plugins/claude-sidebar/sidecars/workspace/index.html'), 'utf8');
  assert.ok(html.includes('is-range-selected'));
  assert.ok(html.includes('openRangeComment'));
  assert.ok(html.includes('deliverReviewToAgent'));
  assert.ok(html.includes('claude-sidebar:send-review'));
  assert.ok(html.includes('claude-sidebar:sync-review-stage'));
  assert.ok(html.includes('claude-sidebar:clear-staged-review'));
  assert.ok(html.includes('btn-preview-insert-review'));
  assert.ok(html.includes('btn-changes-insert-review'));
  assert.ok(html.includes('data-comment-action="send-now"'));
  assert.ok(html.includes('openConversationTab'));
  assert.ok(html.includes('toggleConversation'));
  assert.ok(html.includes('data-open-conversation'));
  assert.ok(html.includes('taskStatusCompleted'));
});

test('collectStepBackgroundTasks extracts daemon commands, schedule, and workflow steps while ignoring sync commands', () => {
  const items = collectStepBackgroundTasks([
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: {
        createdAt: '2026-12-10T01:00:00Z',
        completedAt: '2026-12-10T01:00:02Z',
        toolCall: { id: 'c1', name: 'run_command', argumentsJson: JSON.stringify({ CommandLine: 'git status', IsDaemon: false }) },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: {
        createdAt: '2026-12-10T01:01:00Z',
        completedAt: '2026-12-10T01:01:05Z',
        toolCall: { id: 'c2', name: 'run_command', argumentsJson: JSON.stringify({ CommandLine: 'npm run dev', IsDaemon: true, toolSummary: 'Dev server startup' }) },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_GENERIC',
      status: 'CORTEX_STEP_STATUS_RUNNING',
      metadata: {
        createdAt: '2026-12-10T01:02:00Z',
        toolCall: { id: 'c3', name: 'schedule', argumentsJson: JSON.stringify({ Prompt: 'Check build status' }) },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_GENERIC',
      status: 'CORTEX_STEP_STATUS_DONE',
      error: { message: 'boom' },
      metadata: {
        createdAt: '2026-12-10T01:03:00Z',
        toolCall: { id: 'c4', name: 'run_workflow', argumentsJson: JSON.stringify({ Description: 'Batch lint check' }) },
      },
    },
  ], 'conv-main');

  assert.equal(items.length, 3);
  assert.equal(items[0].title, 'Dev server startup');
  assert.equal(items[0].status, 'completed');
  assert.equal(items[1].title, 'Check build status');
  assert.equal(items[1].status, 'running');
  assert.equal(items[2].title, 'Batch lint check');
  assert.equal(items[2].status, 'failed');
});

test('selectProjectTasks merges live tasks, subagents/swarm workers, and completed step tasks with running-first ordering', () => {
  const summaries = {
    'conv-root': {
      status: 'CASCADE_RUN_STATUS_IDLE',
      stepCount: 20,
      annotations: { title: 'Main Session' },
      trajectoryMetadata: { rootConversationId: 'conv-root', projectId: 'proj-1' },
    },
    'conv-sub-run': {
      status: 'CASCADE_RUN_STATUS_RUNNING',
      stepCount: 8,
      createdTime: '2026-12-10T01:05:00Z',
      lastModifiedTime: '2026-12-10T01:06:00Z',
      trajectoryMetadata: {
        rootConversationId: 'conv-root',
        parentConversationId: 'conv-root',
        projectId: 'proj-1',
        subagentSpec: { typeName: 'research', role: 'Codebase Researcher' },
      },
    },
    'conv-swarm-done': {
      status: 'CASCADE_RUN_STATUS_IDLE',
      stepCount: 42,
      createdTime: '2026-12-10T01:00:00Z',
      lastModifiedTime: '2026-12-10T01:03:00Z',
      trajectoryMetadata: {
        rootConversationId: 'conv-root',
        parentConversationId: 'conv-root',
        projectId: 'proj-1',
        subagentSpec: { typeName: 'worker', role: 'Swarm Worker (turn-activity)' },
      },
    },
    'conv-sub-failed': {
      status: 'CASCADE_RUN_STATUS_ERROR',
      stepCount: 5,
      createdTime: '2026-12-10T00:50:00Z',
      lastModifiedTime: '2026-12-10T00:55:00Z',
      trajectoryMetadata: {
        rootConversationId: 'conv-root',
        parentConversationId: 'conv-root',
        projectId: 'proj-1',
        subagentSpec: { typeName: 'research', role: 'Broken Reviewer' },
      },
    },
    'conv-other-proj': {
      status: 'CASCADE_RUN_STATUS_RUNNING',
      stepCount: 10,
      trajectoryMetadata: { rootConversationId: 'conv-other-proj', projectId: 'proj-2' },
    },
  };

  const liveTasks = [
    { conversationId: 'conv-root', task: { taskId: 't1', description: 'Dev server startup', startTime: '2026-12-10T01:07:00Z' } },
  ];
  const stepTasks = [
    { id: 'step:dup', kind: 'task', status: 'completed', title: 'Dev server startup', conversationId: 'conv-root', startTime: '2026-12-10T01:07:00Z', updatedAt: '2026-12-10T01:07:00Z', canOpen: false },
    { id: 'step:done', kind: 'task', status: 'completed', title: 'Run unit tests', conversationId: 'conv-root', startTime: '2026-12-10T01:01:00Z', updatedAt: '2026-12-10T01:02:00Z', canOpen: false },
  ];

  const items = selectProjectTasks(liveTasks, summaries, {
    conversationId: 'conv-root',
    stepTasks,
  });

  // Running items come first (live task + running subagent), then completed/failed items
  assert.equal(items.length, 5);
  assert.equal(items[0].status, 'running');
  assert.equal(items[1].status, 'running');
  assert.equal(items[0].title, 'Dev server startup');
  assert.equal(items[1].title, 'Codebase Researcher');
  assert.equal(items[1].canOpen, true);
  assert.equal(items[1].conversationId, 'conv-sub-run');

  const swarmItem = items.find((i) => i.conversationId === 'conv-swarm-done');
  assert.equal(swarmItem.kind, 'swarm');
  assert.equal(swarmItem.status, 'completed');
  assert.equal(swarmItem.canOpen, true);
  assert.equal(swarmItem.stepCount, 42);

  const failedItem = items.find((i) => i.conversationId === 'conv-sub-failed');
  assert.equal(failedItem.status, 'failed');
  assert.equal(classifyTrajectoryStatus({ status: 'CASCADE_RUN_STATUS_CANCELLED', stepCount: 2 }), 'stopped');
});
