import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildCustomAssets, MODULE_ORDER, MODULE_REGISTRY, REPO_ROOT } from '../scripts/build-custom.mjs';

function makeMockEnv() {
  const listeners = new Map();
  const cleanups = [];
  const docEl = {
    lang: 'en',
    attributes: {},
    setAttribute(k, v) { this.attributes[k] = v; },
    removeAttribute(k) { delete this.attributes[k]; },
  };
  const composerCard = {
    attributes: {},
    isConnected: true,
    hidden: false,
    getClientRects() { return [{ width: 400, height: 80 }]; },
    getBoundingClientRect() { return { width: 400, height: 80 }; },
    setAttribute(k, v) { this.attributes[k] = v; },
    removeAttribute(k) { delete this.attributes[k]; },
  };
  const composer = {
    isConnected: true,
    hidden: false,
    handlers: {},
    attributes: {},
    getClientRects() { return [{ width: 400, height: 100 }]; },
    getBoundingClientRect() { return { width: 400, height: 100 }; },
    querySelector(sel) { return sel === '.surface-composer-card' ? composerCard : null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    setAttribute(k, v) { this.attributes[k] = v; },
    removeAttribute(k) { delete this.attributes[k]; },
    addEventListener(type, fn) { this.handlers[type] = fn; },
    removeEventListener(type, fn) { if (this.handlers[type] === fn) delete this.handlers[type]; },
  };

  const document = {
    hidden: false,
    documentElement: docEl,
    body: { appendChild() {} },
    querySelectorAll(sel) {
      if (sel.includes('agent-input-box')) return [composer];
      return [];
    },
    querySelector() { return null; },
    createElement() {
      return {
        className: '',
        attributes: {},
        style: {},
        setAttribute(k, v) { this.attributes[k] = v; },
        addEventListener() {},
        removeEventListener() {},
        remove() {},
      };
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
  };

  let notify;
  class MockMutationObserver {
    constructor(cb) { this.cb = notify = cb; }
    observe() {}
    disconnect() {}
  }

  const window = {
    location: { protocol: 'vscode-file:' },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    getComputedStyle() { return { overflowY: 'visible' }; },
    requestAnimationFrame(fn) { return setTimeout(fn, 0); },
    cancelAnimationFrame(id) { clearTimeout(id); },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    addEventListener() {},
    removeEventListener() {},
  };
  window.top = window;
  window.window = window;
  window.document = document;
  window.MutationObserver = MockMutationObserver;

  return {
    window,
    document,
    composer,
    composerCard,
    cleanups,
    mutate(records) { notify(records); },
    makeCtx(overrides = {}) {
      return {
        config: { enabled: true, installedLocale: 'en', userModules: { claudeMotion: true, composerPolish: true } },
        modules: { claudeMotion: true, composerPolish: true, i18n: false },
        onCleanup(fn) { cleanups.push(fn); },
        ...overrides,
      };
    },
  };
}

test('build-custom registers claude-motion and composer-polish and bundles them', () => {
  assert.ok(MODULE_ORDER.includes('claude-motion'));
  assert.ok(MODULE_ORDER.includes('composer-polish'));
  assert.ok(MODULE_REGISTRY['claude-motion']?.js?.length > 0);
  assert.ok(MODULE_REGISTRY['claude-motion']?.css?.length > 0);
  assert.ok(MODULE_REGISTRY['composer-polish']?.js?.length > 0);
  assert.ok(MODULE_REGISTRY['composer-polish']?.css?.length > 0);

  const tmpOut = mkdtempSync(join(tmpdir(), 'anti-pro-max-build-'));
  try {
    const res = buildCustomAssets({ modules: ['all'], outDir: tmpOut });
    assert.ok(res.modules.includes('claude-motion'));
    assert.ok(res.modules.includes('composer-polish'));
    const js = readFileSync(res.jsPath, 'utf8');
    const css = readFileSync(res.cssPath, 'utf8');
    assert.ok(js.includes('__AG_PLUGIN_CLAUDE_MOTION_START__'));
    assert.ok(js.includes('__AG_PLUGIN_COMPOSER_POLISH_START__'));
    assert.ok(css.includes('.cds-working-dot-halo'));
    assert.ok(css.includes('data-cds-drag-active'));
  } finally {
    rmSync(tmpOut, { recursive: true, force: true });
  }
});

test('claude-motion honors module disable flags and registers cleanup when enabled', () => {
  const src = readFileSync(join(REPO_ROOT, 'modules/claude-motion/claude-motion.js'), 'utf8');
  const css = readFileSync(join(REPO_ROOT, 'modules/claude-motion/claude-motion.css'), 'utf8');

  assert.ok(css.includes('.cds-working-dot-halo'));
  assert.ok(css.includes('.cds-shimmer-text-shine'));
  assert.ok(css.includes('.cds-scroll-fade-top'));
  assert.ok(css.includes('.cds-scroll-fade-bottom'));
  assert.ok(css.includes('.cds-pill-pop-up'));
  assert.ok(css.includes('prefers-reduced-motion: reduce'));

  const envDisabled = makeMockEnv();
  const sandboxDisabled = {
    ...envDisabled.window,
    ctx: envDisabled.makeCtx({ modules: { claudeMotion: false } }),
  };
  runInNewContext(`const fn = (ctx) => { ${src} }; fn(ctx);`, sandboxDisabled);
  assert.equal(envDisabled.cleanups.length, 0);

  const envEnabled = makeMockEnv();
  const sandboxEnabled = {
    ...envEnabled.window,
    ctx: envEnabled.makeCtx(),
  };
  runInNewContext(`const fn = (ctx) => { ${src} }; fn(ctx);`, sandboxEnabled);
  assert.ok(envEnabled.cleanups.length > 0);
  for (const fn of envEnabled.cleanups) fn();
});

test('composer-polish honors disable flags, handles drag glow, and cleans up', () => {
  const src = readFileSync(join(REPO_ROOT, 'modules/composer-polish/composer-polish.js'), 'utf8');
  const css = readFileSync(join(REPO_ROOT, 'modules/composer-polish/composer-polish.css'), 'utf8');

  assert.ok(css.includes('[data-cds-drag-active="true"]'));
  assert.ok(css.includes('2px'));
  assert.ok(css.includes('24px'));
  assert.ok(css.includes('.cds-thinking-duration'));

  const envDisabled = makeMockEnv();
  const sandboxDisabled = {
    ...envDisabled.window,
    ctx: envDisabled.makeCtx({ config: { enabled: true, userModules: { composerPolish: false } } }),
  };
  runInNewContext(`const fn = (ctx) => { ${src} }; fn(ctx);`, sandboxDisabled);
  assert.equal(envDisabled.cleanups.length, 0);

  const envEnabled = makeMockEnv();
  const sandboxEnabled = {
    ...envEnabled.window,
    ctx: envEnabled.makeCtx(),
  };
  runInNewContext(`const fn = (ctx) => { ${src} }; fn(ctx);`, sandboxEnabled);
  assert.ok(envEnabled.cleanups.length > 0);
  assert.equal(typeof envEnabled.composer.handlers.dragenter, 'function');

  envEnabled.composer.handlers.dragenter({ dataTransfer: {} });
  assert.equal(envEnabled.composerCard.attributes['data-cds-drag-active'], 'true');
  envEnabled.composer.handlers.drop({});
  assert.equal(envEnabled.composerCard.attributes['data-cds-drag-active'], undefined);

  for (const fn of envEnabled.cleanups) fn();
  assert.equal(envEnabled.composer.handlers.dragenter, undefined);
});

for (const name of ['claude-motion', 'composer-polish']) {
  test(name + ' ignores unrelated streamed markup but responds to structural changes', () => {
    const env = makeMockEnv();
    let timers = 0;
    env.window.setTimeout = () => ++timers;
    env.window.requestAnimationFrame = () => 1;
    const code = readFileSync(join(REPO_ROOT, 'modules', name, name + '.js'), 'utf8');
    runInNewContext(code, { ...env.window, ctx: env.makeCtx() });
    const target = { nodeType: 1, closest: sel => sel.includes('conversation-view') ? target : null };
    const add = node => env.mutate([{ type: 'childList', target, addedNodes: [node], removedNodes: [] }]);
    add({ nodeType: 1, matches: () => false });
    assert.equal(timers, 0);
    const status = name === 'claude-motion' ? 'thinking-indicator' : 'thinking-block';
    add({ nodeType: 1, matches: s => s.includes(status) });
    add({ nodeType: 1, matches: s => s.includes(status) });
    assert.equal(timers, 1);
    for (const dispose of env.cleanups) dispose();
  });
}

test('claude-migration-pack has valid manifest, persona rules, and plan-review skill', () => {
  const packDir = join(REPO_ROOT, 'plugins/claude-migration-pack');
  const manifest = JSON.parse(readFileSync(join(packDir, 'plugin.json'), 'utf8'));
  assert.equal(manifest.name, 'claude-migration-pack');
  assert.ok(typeof manifest.displayName === 'string' && manifest.displayName.length > 0);
  assert.ok(typeof manifest.description === 'string' && manifest.description.length > 0);
  assert.ok(typeof manifest.version === 'string' && manifest.version.length > 0);

  const agentsPath = join(packDir, 'rules/AGENTS.md');
  const skillPath = join(packDir, 'skills/plan-review/SKILL.md');
  assert.ok(existsSync(agentsPath));
  assert.ok(existsSync(skillPath));
  assert.ok(readFileSync(agentsPath, 'utf8').trim().length > 0);
  assert.ok(readFileSync(skillPath, 'utf8').includes('name: plan-review'));
});

test('claude-native presets, settings flags, and core manifest hashes are consistent', () => {
  const themeCss = readFileSync(join(REPO_ROOT, 'theme-patch/core/theme.css'), 'utf8');
  assert.ok(themeCss.includes('data-ag-preset="claude-native"'));
  assert.ok(themeCss.includes('data-ag-dark-preset="claude-native-dark"'));
  assert.ok(themeCss.includes('--cds-surface-1: #f5f5f5'));
  assert.ok(!themeCss.includes('color-mix(in srgb, #6ba4b8'));
  assert.ok(themeCss.includes('#141413'));
  assert.ok(themeCss.includes('#d97757'));
  assert.ok(themeCss.includes('--cds-dur-fast: 60ms'));
  assert.ok(themeCss.includes('--cds-ease-out: cubic-bezier(.165, .84, .44, 1)'));
  assert.ok(themeCss.includes('data-ag-serif-voice="on"'));

  const runtimeJs = readFileSync(join(REPO_ROOT, 'theme-patch/core/runtime.js'), 'utf8');
  assert.ok(runtimeJs.includes("CLAUDE_NATIVE: 'claude-native'"));
  assert.ok(runtimeJs.includes("CLAUDE_NATIVE_DARK: 'claude-native-dark'"));
  assert.ok(runtimeJs.includes('claudeMotion'));
  assert.ok(runtimeJs.includes('composerPolish'));
  assert.ok(runtimeJs.includes('serifVoice'));
  assert.ok(runtimeJs.includes("!ch.hasAttribute('data-ag-claude-native-btn')"));
  assert.ok(runtimeJs.includes("!ch.hasAttribute('data-ag-claude-native-dark-btn')"));
  assert.ok(runtimeJs.includes('button[data-ag-claude-native-btn], button[data-ag-claude-native-dark-btn]'));

  const i18n = JSON.parse(readFileSync(join(REPO_ROOT, 'theme-patch/core/i18n.json'), 'utf8'));
  assert.ok(i18n && typeof i18n === 'object');

  const userCfg = JSON.parse(readFileSync(join(REPO_ROOT, 'theme-patch/user/config.json'), 'utf8'));
  assert.equal(userCfg.modules.claudeMotion, true);
  assert.equal(userCfg.modules.composerPolish, true);
  assert.equal(userCfg.modules.serifVoice, false);

  const manifest = JSON.parse(readFileSync(join(REPO_ROOT, 'theme-patch/core/manifest.json'), 'utf8'));
  assert.ok(manifest.files && typeof manifest.files === 'object');
  for (const [relName, meta] of Object.entries(manifest.files)) {
    const buf = readFileSync(join(REPO_ROOT, 'theme-patch/core', relName));
    const actualSha = createHash('sha256').update(buf).digest('hex');
    assert.equal(actualSha, meta.sha256, `sha256 mismatch for ${relName}`);
    assert.equal(buf.length, meta.bytes, `bytes mismatch for ${relName}`);
  }
});

test('turn-activity-model extracts concrete targets and turn-activity formats named captions', () => {
  const modelCode = readFileSync(new URL('../modules/shared/native-turn.js', import.meta.url), 'utf8') + '\n' + readFileSync(join(REPO_ROOT, 'modules/turn-activity/turn-activity-model.js'), 'utf8');
  const modelCtx = {};
  runInNewContext(`${modelCode}; this.agTurnActivityModel = agTurnActivityModel;`, modelCtx);
  const { describeTurn } = modelCtx.agTurnActivityModel;

  const runningTurn = describeTurn({
    isRunning: true,
    container: {
      isLatest: true,
      steps: [
        { type: 14, metadata: { sourceTrajectoryStepInfo: { stepIndex: 0 }, createdAt: '2026-12-10T00:00:00Z' } },
        {
          type: 'CORTEX_STEP_TYPE_TOOL_CALL',
          status: 2,
          metadata: {
            sourceTrajectoryStepInfo: { stepIndex: 1 },
            toolCall: { id: 'c1', name: 'read_file', argumentsJson: JSON.stringify({ Path: 'C:\\repo\\daemon.mjs' }) },
          },
        },
      ],
    },
  });
  assert.equal(runningTurn.current?.target, 'daemon.mjs');

  const doneTurn = describeTurn({
    isRunning: false,
    container: {
      isLatest: true,
      steps: [
        { type: 14, metadata: { sourceTrajectoryStepInfo: { stepIndex: 0 }, createdAt: '2026-12-10T00:00:00Z' } },
        {
          type: 'CORTEX_STEP_TYPE_TOOL_CALL',
          status: 3,
          metadata: {
            sourceTrajectoryStepInfo: { stepIndex: 1 },
            toolCall: { id: 'c1', name: 'read_file', argumentsJson: JSON.stringify({ Path: 'C:\\repo\\daemon.mjs' }) },
          },
        },
        {
          type: 'CORTEX_STEP_TYPE_TOOL_CALL',
          status: 3,
          metadata: {
            sourceTrajectoryStepInfo: { stepIndex: 2 },
            toolCall: { id: 'c2', name: 'grep_search', argumentsJson: JSON.stringify({ Query: 'claude-native' }) },
          },
        },
        {
          type: 'CORTEX_STEP_TYPE_TOOL_CALL',
          status: 3,
          metadata: {
            sourceTrajectoryStepInfo: { stepIndex: 3 },
            toolCall: { id: 'c3', name: 'run_command', argumentsJson: JSON.stringify({ CommandLine: 'npm test && echo ok' }) },
          },
        },
      ],
    },
  });
  assert.deepEqual([...doneTurn.readFiles], ['daemon.mjs']);
  assert.deepEqual([...doneTurn.searchTerms], ['claude-native']);
  assert.deepEqual([...doneTurn.commands], ['npm test']);

  const activityJs = readFileSync(join(REPO_ROOT, 'modules/turn-activity/turn-activity.js'), 'utf8');
  assert.ok(activityJs.includes('正在读取 ${item.target}'));
  assert.ok(activityJs.includes('读取 ${singleRead}'));
  assert.ok(activityJs.includes('已搜索 ${singleSearch}'));
  assert.ok(activityJs.includes('已运行 ${singleCmd}'));
  assert.ok(activityJs.includes('domConcreteStepCaption'));

  const nestedTurn = describeTurn({
    isRunning: true,
    container: {
      isLatest: true,
      steps: [
        { type: 14, metadata: { sourceTrajectoryStepInfo: { stepIndex: 0 }, createdAt: '2026-12-10T00:00:00Z' } },
        {
          type: 'CORTEX_STEP_TYPE_TOOL_CALL',
          status: 2,
          step: { case: 'viewFile', value: { viewFile: { absolutePath: 'C:\\repo\\theme-patch\\core\\theme.css' } } },
          metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 }, toolCall: { id: 'n1', name: 'view_file' } },
        },
      ],
    },
  });
  assert.equal(nestedTurn.current?.target, 'theme.css');
});

test('claude-native CSS uses neutral cool-light gray surfaces, terracotta switches, blue links, and opaque popovers', () => {
  const themeCss = readFileSync(join(REPO_ROOT, 'theme-patch/core/theme.css'), 'utf8');
  assert.ok(themeCss.includes('--cds-surface-0: #ffffff;'));
  assert.ok(themeCss.includes('--cds-surface-1: #f5f5f5;'));
  assert.ok(themeCss.includes('--link: #1F4E79 !important;'));
  assert.ok(themeCss.includes('color: #1F4E79 !important;'));
  assert.ok(themeCss.includes('background-color: transparent !important;'));
  assert.ok(themeCss.includes(':is(svg, img, .codicon, [class*="file-icon"], [class*="icon"])'));
  assert.ok(themeCss.includes('html:is([data-ag-preset="absolutely"], [data-ag-preset="claude-native"]) [role="switch"]'));
  assert.ok(themeCss.includes('html:is([data-ag-dark-preset="claude-warm"], [data-ag-dark-preset="claude-native-dark"])'));
  assert.ok(themeCss.includes('z-index: 80 !important;'));
  assert.ok(themeCss.includes('line-break: strict;'));
  assert.ok(themeCss.includes('display: contents !important;'));
  assert.ok(themeCss.includes(':is(button.inline-pill[data-uri^="file:"], button.inline-pill[data-uri^="vscode-"], button.inline-pill):has(> span)'));
  assert.ok(themeCss.includes('box-decoration-break: clone;'));
  assert.ok(themeCss.includes(':is(div, span):has(svg, img, .codicon):not(:has(.select-text))'));
  assert.ok(themeCss.includes(':is(div, span):empty'));
  assert.ok(themeCss.includes('> :not(span):not(svg):not(img):not(.codicon):not([class*="file-icon"]):not([class*="icon"])'));
  assert.ok(themeCss.includes('a.inline-pill:is([href^="file:"], [href^="vscode-"]) > :is(div, span)'));
  assert.ok(themeCss.includes('word-break: normal !important;'));
  assert.ok(themeCss.includes('overflow-wrap: anywhere !important;'));
  assert.ok(themeCss.includes('font-size: 0.96em !important;'));
  assert.ok(themeCss.includes('vertical-align: top !important;'));
  assert.ok(themeCss.includes('tr > :is(th, td):first-child:nth-last-child(2)'));
  assert.ok(themeCss.includes('max-width: none !important;'));
  assert.ok(themeCss.includes(':not(:empty):not([hidden]):not([aria-hidden="true"]):not([data-state="closed"])'));
  assert.ok(themeCss.includes('background-color: rgba(0, 0, 0, 0.032) !important;'));
  assert.ok(themeCss.includes('a:not(.inline-pill):not([href^="file:"]):not([href^="vscode-"])'));
  assert.ok(themeCss.includes('font-weight: 600 !important;'));
  assert.ok(themeCss.includes('color: #111110 !important;'));
  const turnActivityCss = readFileSync(join(REPO_ROOT, 'modules/turn-activity/turn-activity.css'), 'utf8');
  assert.ok(turnActivityCss.includes('font-size: var(--ag-chat-font-size, 14px) !important;'));
  assert.ok(turnActivityCss.includes('margin-block: 8px 10px;'));
  assert.ok(themeCss.includes('--ag-chat-font-size: 14px;'));
  assert.ok(themeCss.includes('font-size: var(--ag-chat-font-size, 14px) !important;'));
  const runtimeJs = readFileSync(join(REPO_ROOT, 'theme-patch/core/runtime.js'), 'utf8');
  const daemonMjs = readFileSync(join(REPO_ROOT, 'theme-patch/core/daemon.mjs'), 'utf8');
  assert.ok(runtimeJs.includes('applyChatFontSize'));
  assert.ok(runtimeJs.includes("addSegRow('chatFontSize'"));
  assert.ok(daemonMjs.includes("'chatFontSize'"));
  assert.ok(daemonMjs.includes('sanitizeChatFontSize'));
});

test('composer-polish hides line-end separators in wrapped file-list cells and restores them when unwrapped or cleaned up', () => {
  const src = readFileSync(join(REPO_ROOT, 'modules/composer-polish/composer-polish.js'), 'utf8');
  const cleanups = [];
  let topPositions = [10, 34, 58];
  const makeLink = (name, idx) => {
    const labelText = { nodeType: 3, nodeValue: name, isConnected: true };
    const labelSpan = {
      nodeType: 1,
      tagName: 'SPAN',
      isConnected: true,
      hidden: false,
      childNodes: [labelText],
      matches: () => false,
      getClientRects: () => [{ top: topPositions[idx], width: 120, height: 20 }],
    };
    const hiddenIcon = {
      nodeType: 1,
      tagName: 'SPAN',
      isConnected: true,
      hidden: true,
      childNodes: [],
      matches: () => false,
      getClientRects: () => [],
    };
    const btn = {
      nodeType: 1,
      tagName: 'BUTTON',
      isConnected: true,
      hidden: false,
      childNodes: [hiddenIcon, labelSpan],
      matches: (sel) => sel.includes('.inline-pill') || sel.includes('code'),
      querySelector: (sel) => (sel === '.select-text' ? labelSpan : null),
      querySelectorAll: () => [hiddenIcon, labelSpan],
      getClientRects: () => [{ top: topPositions[idx], width: 120, height: 20 }],
    };
    return {
      nodeType: 1,
      tagName: 'SPAN',
      isConnected: true,
      hidden: false,
      childNodes: [btn],
      matches: () => false,
    };
  };
  const headingText = { nodeType: 3, nodeValue: 'HUD 场景、面板与微件：', isConnected: true };
  const sep1Text = { nodeType: 3, nodeValue: '、', isConnected: true };
  const sep1 = { nodeType: 1, tagName: 'SPAN', isConnected: true, hidden: false, childNodes: [sep1Text], matches: () => false };
  const sep2 = { nodeType: 3, nodeValue: '、', isConnected: true };
  const fileCell = {
    nodeType: 1,
    tagName: 'TD',
    isConnected: true,
    hidden: false,
    clientWidth: 220,
    childNodes: [headingText, makeLink('a.cs', 0), sep1, makeLink('b.cs', 1), sep2, makeLink('c.cs', 2)],
    querySelector: () => ({}),
    getClientRects: () => [{ width: 220, height: 100 }],
  };
  const proseText = { nodeType: 3, nodeValue: '移除重复快照回调、冗余字段（C01）', isConnected: true };
  const proseCell = {
    nodeType: 1,
    tagName: 'TD',
    isConnected: true,
    hidden: false,
    clientWidth: 320,
    childNodes: [proseText],
    querySelector: () => null,
    getClientRects: () => [{ width: 320, height: 40 }],
  };

  let resizeCb = null;
  class MockResizeObserver {
    constructor(cb) { resizeCb = cb; }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  class MockMutationObserver {
    observe() {}
    disconnect() {}
  }

  const windowObj = {
    location: { protocol: 'vscode-file:' },
    ResizeObserver: MockResizeObserver,
    MutationObserver: MockMutationObserver,
    setTimeout,
    clearTimeout,
    addEventListener() {},
    removeEventListener() {},
  };
  windowObj.top = windowObj;
  windowObj.window = windowObj;
  const docObj = {
    hidden: false,
    documentElement: { lang: 'zh-CN' },
    querySelectorAll: (sel) => (sel.includes('td') ? [fileCell, proseCell] : []),
    addEventListener() {},
    removeEventListener() {},
  };
  windowObj.document = docObj;

  runInNewContext(`const fn = (ctx) => { ${src} }; fn(ctx);`, {
    ...windowObj,
    document: docObj,
    ctx: {
      config: { enabled: true, userModules: { composerPolish: true } },
      modules: { composerPolish: true },
      onCleanup: (fn) => cleanups.push(fn),
    },
  });

  // 1) One file per line -> separators hidden to space; heading and prose cell untouched
  assert.equal(headingText.nodeValue, 'HUD 场景、面板与微件：');
  assert.equal(sep1Text.nodeValue, ' ');
  assert.equal(sep2.nodeValue, ' ');
  assert.equal(proseText.nodeValue, '移除重复快照回调、冗余字段（C01）');

  // 2) Wide column: first two items share a line, third wraps -> sep1 restored, sep2 hidden
  topPositions = [10, 10, 34];
  fileCell.clientWidth = 420;
  resizeCb([{ target: fileCell }]);
  assert.equal(headingText.nodeValue, 'HUD 场景、面板与微件：');
  assert.equal(sep1Text.nodeValue, '、');
  assert.equal(sep2.nodeValue, ' ');

  // 3) Cleanup restores original separator text
  for (const fn of cleanups) fn();
  assert.equal(sep1Text.nodeValue, '、');
  assert.equal(sep2.nodeValue, '、');
});

test('theme.css includes scoped CDS prose typography rules', () => {
  const css = readFileSync(join(REPO_ROOT, 'theme-patch', 'core', 'theme.css'), 'utf8');
  const start = css.indexOf('/* __AG_CDS_PROSE_TYPOGRAPHY_START__ */');
  const end = css.indexOf('/* __AG_CDS_PROSE_TYPOGRAPHY_END__ */');
  assert.ok(start !== -1 && end > start, 'missing CDS prose typography markers');
  const block = css.slice(start, end);
  for (const token of [
    '@scope',
    '--_prose-flow',
    '--_prose-x-after-heading',
    '--_prose-x-after-table',
    'row-gap: 0 !important',
    'calc(1em + 0.125rem)',
    'padding-inline-start: 1.5em',
    'line-height: 1',
    'clamp(0px, (100% - 640px) * 0.12, 36px)',
  ]) {
    assert.ok(block.includes(token), `missing expected CDS typography token: ${token}`);
  }
});

test('Antigravity 2.42.0 selector compatibility covers thinking-collapsible, running-items-card, permissions-selector-trigger, and floating composer', () => {
  const themeCss = readFileSync(join(REPO_ROOT, 'theme-patch', 'core', 'theme.css'), 'utf8');
  assert.ok(themeCss.includes('[data-testid="thinking-collapsible-trigger"]'), 'theme.css should style thinking-collapsible-trigger');
  assert.ok(themeCss.includes('[data-testid="thinking-collapsible-content"]'), 'theme.css should style thinking-collapsible-content');
  assert.ok(themeCss.includes('.agy-floating-composer-pill.surface-composer'), 'theme.css should keep floating composer pill geometry');

  const composerCss = readFileSync(join(REPO_ROOT, 'modules', 'composer-polish', 'composer-polish.css'), 'utf8');
  assert.ok(composerCss.includes('[data-testid="permissions-selector-trigger"]'), 'composer-polish.css should style permissions-selector-trigger');
  assert.ok(composerCss.includes('[data-testid="model-selector-trigger"]'), 'composer-polish.css should style model-selector-trigger');

  const composerJs = readFileSync(join(REPO_ROOT, 'modules', 'composer-polish', 'composer-polish.js'), 'utf8');
  assert.ok(composerJs.includes('[data-testid="thinking-collapsible-trigger"]'), 'composer-polish.js should match thinking-collapsible-trigger');

  const clawdJs = readFileSync(join(REPO_ROOT, 'modules', 'clawd-mascot', 'clawd-mascot.js'), 'utf8');
  assert.ok(clawdJs.includes('[data-testid="running-items-card"]'), 'clawd-mascot.js should match running-items-card');
  assert.ok(clawdJs.includes('[data-testid="thinking-collapsible-trigger"]'), 'clawd-mascot.js should match thinking-collapsible-trigger');

  const taCss = readFileSync(join(REPO_ROOT, 'modules', 'turn-activity', 'turn-activity.css'), 'utf8');
  assert.ok(taCss.includes('[data-testid="thinking-collapsible-trigger"]'), 'turn-activity.css should include thinking-collapsible-trigger');
  assert.ok(taCss.includes('[data-testid="thinking-collapsible-content"]'), 'turn-activity.css should include thinking-collapsible-content');

  const override = JSON.parse(readFileSync(join(REPO_ROOT, 'theme-patch', 'user', 'i18n.override.json'), 'utf8'));
  const dict = override.exact && typeof override.exact === 'object' ? override.exact : override;
  assert.equal(dict['Scroll to Top'], '回到顶部');
});
