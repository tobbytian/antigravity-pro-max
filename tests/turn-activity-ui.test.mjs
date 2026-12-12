import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const load = file => readFileSync(new URL(`../modules/turn-activity/${file}`, import.meta.url), 'utf8');
const source = `${load('turn-activity-model.js')}\n${load('turn-activity.js')}`;
const folded = 'data-ag-turn-activity-fold';
const marked = 'data-ag-turn-activity-row';
const managed = 'data-ag-turn-activity-managed';
const panel = 'data-ag-turn-activity-container';

function mount({ running = true, trailingPlan = false, hostedNarration = false, answerInGroup = false, turnActivity = true, nowIso = '2026-12-05T09:00:19Z', toolMedia = [], proseImages = [], domToolImages = [], barWidth = 600, runArgs = null, readArgs = null, runDone = false, phases = [], focusStatus = '' } = {}) {
  let observe, tick;
  let clean;
  let nextTimer = 0;
  const timers = new Map();
  const listeners = new Map();
  const info = (index) => ({ sourceTrajectoryStepInfo: { stepIndex: index } });
  const user = { step: { case: 'userInput' }, metadata: { ...info(1), createdAt: '2026-12-05T09:00:00Z' } };
  const phaseSteps = phases.map((text, idx) => ({
    step: { case: 'generic' }, status: 3,
    metadata: { ...info(100 + idx), toolCall: { name: 'update_focus', id: `focus-${idx}`, argumentsJson: JSON.stringify({ focus: text }) } },
  }));
  const run = { step: { case: 'generic' }, status: running && !runDone ? 2 : 3, metadata: { ...info(2), toolCall: { name: 'run_command', id: 'cmd', ...(runArgs ? { argumentsJson: JSON.stringify(runArgs) } : {}) } } };
  const read = { step: { case: 'generic' }, status: 3, metadata: { ...info(3), toolCall: { name: 'read_file', id: 'read', ...(readArgs ? { argumentsJson: JSON.stringify(readArgs) } : {}) } } };
  const shot = toolMedia.length ? { step: { case: 'generic', value: { result: { media: toolMedia } } }, status: 3, metadata: { ...info(10), toolCall: { name: 'browser', id: 'shot' } } } : null;
  const answer = { step: { case: 'plannerResponse', value: { response: 'Visible final Markdown' } }, status: 3, metadata: info(hostedNarration ? 5 : 4) };
  const narration = { step: { case: 'plannerResponse', value: { response: 'Progress recorded in the native work group' } }, status: 3, metadata: info(4) };
  const steps = [user, ...phaseSteps, run, read, ...(shot ? [shot] : []), ...(hostedNarration ? [narration] : []), answer];
  class El {
    constructor(tag, attrs = {}) {
      this.tag = tag; this.attrs = new Map(Object.entries(attrs)); this.children = []; this.handlers = new Map();
      this.classList = new Set((attrs.class || '').split(' '));
      this.classList.contains = this.classList.has.bind(this.classList);
    }
    nodeType = 1;
    hidden = false;
    textContent = '';
    parentElement = null;
    clientWidth = 0;
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      const siblings = this.parentElement?.children;
      if (!siblings) return null;
      const idx = siblings.indexOf(this);
      return idx >= 0 ? (siblings[idx + 1] || null) : null;
    }
    get isConnected() { return this === root || Boolean(this.parentElement?.isConnected); }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    addEventListener(k, cb) { this.handlers.set(k, cb); }
    click() {
      let stopped = false;
      const ev = { target: this, stopPropagation() { stopped = true; }, preventDefault() {} };
      const cap = listeners.get('click:capture');
      if (cap) cap(ev);
      this.handlers.get('click')?.(ev);
      if (!stopped) listeners.get('click')?.(ev);
    }
    focus() { document.activeElement = this; }
    getClientRects() { return this.hidden || !this.isConnected ? [] : [{}]; }
    remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); this.parentElement = null; }
    append(...nodes) { for (const n of nodes) { n.remove(); n.parentElement = this; this.children.push(n); } }
    prepend(n) { n.remove(); n.parentElement = this; this.children.unshift(n); }
    after(n) { const p = this.parentElement; n.remove(); n.parentElement = p; p.children.splice(p.children.indexOf(this) + 1, 0, n); }
    contains(el) { return el === this || Boolean(el?.parentElement && this.contains(el.parentElement)); }
    simple(selector) {
      const tag = selector.match(/^[a-z]+/)?.[0]; if (tag && this.tag !== tag) return false;
      for (const [, key, op, value] of selector.matchAll(/\[([\w-]+)(?:(=|\*=)"([^"]+)")?\]/g)) {
        const real = this.getAttribute(key);
        if (real == null || op === '=' && real !== value || op === '*=' && !real.includes(value)) return false;
      }
      return true;
    }
    matches(selectors) { return selectors.split(',').some(sel => {
      const parts = sel.trim().split(/\s+/);
      if (!this.simple(parts.pop())) return false;
      let p = this.parentElement;
      while (parts.length) { const s = parts.pop(); while (p && !p.simple(s)) p = p.parentElement; if (!p) return false; p = p.parentElement; }
      return true;
    }); }
    closest(s) { for (let el = this; el; el = el.parentElement) if (el.matches(s)) return el; return null; }
    querySelectorAll(s) { return this.children.flatMap(el => [...el.matches(s) ? [el] : [], ...el.querySelectorAll(s)]); }
    querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
  }
  const root = new El('html');
  const docBody = new El('body');
  root.append(docBody);
  const view = new El('section', { 'data-testid': 'conversation-view', 'data-cascade-id': 'qa-conversation' });
  const response = new El('div', { 'data-testid': 'agent-response' });
  const props = { container: { steps, isLatest: true }, isRunning: running };
  response.__reactFiber$fixture = { memoizedProps: props };
  const list = new El('div', { 'data-step-list': '' });
  const plan = new El('div', { 'data-testid': 'step-plan' });
  const prose = new El('div', { 'data-step-index': '4' });
  prose.textContent = answer.step.value.response;
  const shell = new El('div', { class: 'relative' });
  const nativeButton = new El('button', { 'data-testid': 'worked-for-collapsible', 'aria-expanded': String(running) });
  const grouping = {
    dataTestId: 'worked-for-collapsible', isActive: running, triggerVisible: !running,
    children: { props: { node: { groups: [
      { type: 'toolGroupCollapsible', steps: [run, read] },
      ...(hostedNarration ? [{ type: 'step', step: narration }] : []),
      ...(answerInGroup ? [{ type: 'step', step: answer }] : []),
    ] } } },
  };
  nativeButton.__reactFiber$fixture = { memoizedProps: grouping };
  const body = new El('div', { class: 'bleed-contain' });
  const rows = new El('div', { 'data-step-rows': '' });
  const commandRow = new El('div', { 'data-step-index': '2' });
  const readRow = new El('div', { 'data-step-index': '3' });
  const readTrigger = new El('button', { 'aria-expanded': 'false' });
  const codeBlock = new El('pre');
  codeBlock.textContent = 'export const answer = 42;';
  let nativeClicks = 0;
  readTrigger.addEventListener('click', () => {
    readTrigger.setAttribute('aria-expanded', 'true');
    readRow.append(codeBlock);
  });
  nativeButton.addEventListener('click', () => {
    nativeClicks++;
    nativeButton.setAttribute('aria-expanded', 'true');
    shell.append(body);
  });
  readRow.append(readTrigger);
  rows.append(commandRow, readRow);
  body.append(rows);
  let chip;
  if (trailingPlan) {
    const header = new El('div');
    chip = new El('button', { 'data-testid': 'step-plan-chip' });
    header.append(nativeButton, chip); shell.append(header, plan);
    grouping.trailing = {};
  } else shell.append(nativeButton);
  if (running) shell.append(body);
  if (!trailingPlan) list.append(plan);
  list.append(shell, prose); response.append(list); view.append(response); docBody.append(view);
  if (focusStatus) {
    const statusEl = new El('div', { 'data-testid': 'ephemeral-tool-status' });
    statusEl.textContent = focusStatus;
    list.append(statusEl);
  }
  for (const [idx, src] of proseImages.entries()) {
    const img = new El('img', { src, alt: `prose-${idx + 1}` });
    img.src = src;
    prose.append(img);
  }
  for (const [idx, src] of domToolImages.entries()) {
    const img = new El('img', { src, alt: `tool-${idx + 1}` });
    img.src = src;
    readRow.append(img);
  }

  const document = {
    hidden: false, documentElement: root, body: docBody, activeElement: root, querySelectorAll: s => root.querySelectorAll(s),
    createElement: tag => {
      const el = new El(tag);
      if (tag === 'div') el.clientWidth = barWidth;
      return el;
    },
    addEventListener: (type, listener, capture) => listeners.set(capture ? `${type}:capture` : type, listener),
    removeEventListener: (type, _listener, capture) => listeners.delete(capture ? `${type}:capture` : type),
  };
  const env = {
    URL, document, location: { protocol: 'https:', pathname: '/c/qa' },
    Date: class extends Date { static now() { return Date.parse(nowIso); } },
    ctx: { config: { installedLocale: 'zh-CN' }, modules: { turnActivity }, onCleanup: f => clean = f },
    MutationObserver: class { constructor(f) { observe = f; } observe() {} disconnect() {} },
    setInterval: fn => { tick = fn; return 1; }, clearInterval() {},
    setTimeout(fn) { timers.set(++nextTimer, fn); return nextTimer; }, clearTimeout: id => timers.delete(id),
  };
  env.window = env.top = env;
  runInNewContext(source, env);
  function flush(records = [{ type: 'childList', target: list, addedNodes: [shell], removedNodes: [] }]) {
    if (records.length) observe(records);
    for (const [id, fn] of timers) { timers.delete(id); fn(); }
  }
  return {
    summary: () => response.querySelector('[data-ag-turn-activity-ui]'),
    bar: () => response.querySelector('[data-ag-turn-activity-bar]'),
    spotlights: () => response.querySelector('[data-ag-turn-activity-spotlights]'),
    lightbox: () => docBody.querySelector('[data-ag-turn-activity-lightbox]'),
    El, view, response, list, shell, nativeButton, body, chip, readTrigger, readRow, commandRow, plan, prose,
    codeBlock, flush, env, tick: () => { tick(); flush([]); }, cleanup: () => clean(), nativeClicks: () => nativeClicks,
    diff({ index = 4, conversation = 'qa-conversation' } = {}) {
      const card = new El('div', { 'data-testid': 'changed-files-card' });
      card.__reactFiber$fixture = { memoizedProps: { turnDiff: { fileDiffs: {
        'real-file': { additions: 24, deletions: 4 }, 'artifact': { isArtifactFile: true, additions: 100, deletions: 80 },
      } } }, return: { memoizedProps: { conversationId: conversation, lastStepIndex: index } } };
      response.append(card); flush(); return card;
    },
    waiting() { run.status = 9; flush(); },
    complete() { props.isRunning = false; run.status = 3; grouping.triggerVisible = true; grouping.isActive = false; nativeButton.setAttribute('aria-expanded', 'false'); body.remove(); flush(); flush(); },
  };
}

test('running details start folded and open into one row stack without moving the native answer or checklist', () => {
  const ui = mount();
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'false');
  assert.ok(ui.summary().children[0].textContent.includes('正在运行'));
  assert.equal(ui.summary().children[1].textContent, '19s');
  assert.ok(ui.shell.hasAttribute(folded));
  assert.ok(!ui.plan.hasAttribute(folded));
  assert.ok(!ui.prose.hasAttribute(folded));
  ui.summary().click();
  assert.ok(ui.body.hasAttribute(panel));
  assert.ok(ui.commandRow.hasAttribute(marked) && ui.readRow.hasAttribute(marked));
  assert.equal(ui.readTrigger.getAttribute('aria-expanded'), 'false');
  ui.readTrigger.click();
  assert.equal(ui.codeBlock.parentElement, ui.readRow);
  ui.complete();
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'true');
  assert.ok(ui.summary().children[0].textContent.includes('已运行 1 条命令'));
  assert.ok(ui.readRow.hasAttribute(marked));
  assert.equal(ui.nativeClicks(), 1);
  ui.cleanup();
  assert.equal(ui.summary(), null);
  for (const el of [ui.body, ui.shell, ui.readRow, ui.nativeButton]) assert.ok(![folded, marked, managed, panel].some(a => el.hasAttribute(a)));
});

test('a completed, closed native group keeps its plan chip and only opens after the summary is clicked', () => {
  const ui = mount({ running: false, trailingPlan: true });
  assert.ok(ui.summary());
  assert.equal(ui.nativeClicks(), 0);
  assert.ok(ui.nativeButton.hasAttribute(managed));
  assert.ok(!ui.plan.hasAttribute(folded) && !ui.chip.hasAttribute(folded) && !ui.shell.hasAttribute(folded));
  ui.summary().click(); ui.flush();
  assert.equal(ui.nativeClicks(), 1);
  assert.ok(ui.readRow.hasAttribute(marked));
  assert.equal(ui.readTrigger.getAttribute('aria-expanded'), 'false');
});

test('native work-group narration folds, but any group containing the final answer remains native', () => {
  const safe = mount({ running: false, hostedNarration: true });
  assert.ok(safe.summary());
  assert.ok(safe.shell.hasAttribute(folded));
  assert.ok(!safe.prose.hasAttribute(folded));
  const unsafe = mount({ running: false, hostedNarration: true, answerInGroup: true });
  assert.equal(unsafe.summary(), null);
  assert.ok(!unsafe.shell.hasAttribute(folded));
});

test('native change totals are accepted only for the current turn and preserve the review card', () => {
  const good = mount({ running: false });
  const card = good.diff();
  assert.ok(good.summary().children[0].textContent.includes('已编辑 1 个文件'));
  assert.equal(good.summary().children[2].textContent, '+24');
  assert.equal(good.summary().children[3].textContent, '−4');
  assert.ok(!card.hasAttribute(folded));
  const other = mount({ running: false });
  other.diff({ index: 11 });
  assert.equal(other.summary().children[2].textContent, '');
});

test('an explicit waiting step restores native visibility and never clicks an approval target', () => {
  const ui = mount();
  assert.ok(ui.shell.hasAttribute(folded));
  ui.waiting();
  assert.equal(ui.summary(), null);
  assert.ok(!ui.shell.hasAttribute(folded));
  assert.ok(!ui.nativeButton.hasAttribute(managed));
  assert.equal(ui.nativeClicks(), 0);
});

test('disabling turnActivity leaves the native conversation layout untouched', () => {
  const ui = mount({ running: false, turnActivity: false });
  assert.equal(ui.summary(), null);
  assert.ok(!ui.shell.hasAttribute(folded));
  assert.ok(!ui.nativeButton.hasAttribute(managed));
});

test('summary moves below step-plan when the checklist mounts later or collapses to its chip', () => {
  const ui = mount({ running: false, trailingPlan: true });
  assert.equal(ui.plan.nextElementSibling, ui.bar());
  // Collapse checklist so only the step-plan chip header remains visible
  ui.plan.remove();
  ui.flush();
  assert.equal(ui.chip.parentElement.nextElementSibling, ui.bar());
  // Re-expand checklist after summary is already mounted
  ui.chip.parentElement.after(ui.plan);
  ui.flush();
  assert.equal(ui.plan.nextElementSibling, ui.bar());
});

test('running elapsed time is precise to the second above one minute', () => {
  const ui = mount({ running: true, nowIso: '2026-12-05T09:01:15Z' });
  assert.equal(ui.summary().children[1].textContent, '1m 15s');
});

test('tool-result images spotlight their step row with responsive thumbs, deduplicate bar thumbs, and fold away when expanded', () => {
  const urls = [1, 2, 3, 4, 5].map(n => `https://example.test/shot-${n}.png`);
  const media = urls.map((url, idx) => ({ mimeType: 'image/png', url, alt: `shot-${idx + 1}` }));
  const ui = mount({
    running: false,
    toolMedia: media,
    proseImages: ['https://example.test/final-prose-image.png'],
    domToolImages: [urls[4]],
    barWidth: 600,
  });
  // Wide collapsed: spotlights stay hidden and bar thumbs show +2 + latest 3 thumbnails.
  const spotlights = ui.spotlights();
  assert.equal(spotlights.hidden, true);
  const barThumbs = ui.bar().children[1];
  assert.equal(barThumbs.hidden, false);
  assert.equal(barThumbs.children.length, 4);
  assert.equal(barThumbs.children[0].textContent, '+2');
  assert.equal(barThumbs.children[1].children[0].src, urls[2]);
  // Clicking +2 opens the earliest hidden image (index 0) without toggling expand.
  barThumbs.children[0].click();
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'false');
  assert.equal(ui.lightbox().querySelector('img').src, urls[0]);
  // Prev/next arrow buttons step through all 5 images and wrap cleanly.
  const stage = ui.lightbox().children[0];
  const prevBtn = stage.children[0];
  const nextBtn = stage.children[2];
  assert.equal(nextBtn.hidden, false);
  assert.equal(prevBtn.hidden, false);
  nextBtn.click();
  assert.equal(ui.lightbox().querySelector('img').src, urls[1]);
  prevBtn.click();
  assert.equal(ui.lightbox().querySelector('img').src, urls[0]);
  prevBtn.click();
  assert.equal(ui.lightbox().querySelector('img').src, urls[4]);
  // Clicking a thumbnail opens that exact image.
  barThumbs.children[2].click();
  assert.equal(ui.lightbox().querySelector('img').src, urls[3]);

  // Narrow container (< 420px): bar thumbs show 1 latest thumbnail + +4.
  ui.bar().clientWidth = 320;
  ui.flush();
  assert.equal(barThumbs.children.length, 2);
  assert.equal(barThumbs.children[0].textContent, '+4');
  assert.equal(barThumbs.children[1].children[0].src, urls[4]);

  // Expanded: spotlights stay hidden and bar thumbs show remaining non-DOM-visible images (urls[4] omitted because visible in readRow).
  ui.bar().clientWidth = 600;
  ui.summary().click();
  ui.flush();
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'true');
  assert.equal(spotlights.hidden, true);
  assert.equal(barThumbs.hidden, false);
  assert.equal(barThumbs.children[0].textContent, '+1');
  assert.equal(barThumbs.children[3].children[0].src, urls[3]);

  ui.cleanup();
  assert.equal(ui.lightbox(), null);
});

test('running caption keeps previous concrete task label during thinking gaps instead of showing Thinking', () => {
  const ui = mount({
    running: true,
    runDone: true,
    readArgs: { toolSummary: '执行全量单元测试' },
  });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const thinkingStep = {
    step: { case: 'plannerResponse', value: { thinking: 'Checking results...' } },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 9 } },
  };
  props.container.steps.splice(2, 0, thinkingStep);
  ui.flush();
  const caption = ui.summary().children[0].textContent;
  assert.equal(caption, '执行全量单元测试');
  assert.ok(!/思考|thinking/i.test(caption));
});

test('running caption follows phase -> toolSummary -> generic label priority and clears on finish', () => {
  // 1. Confirmed phase wins over temporary tool calls in the same phase.
  const phased = mount({
    running: true,
    phases: ['补充测试、构建并热重载'],
    runArgs: { toolSummary: '执行全量单元测试' },
  });
  assert.equal(phased.summary().children[0].textContent, '补充测试、构建并热重载');

  // 2. Next update_focus replaces the previous phase title.
  const nextPhase = mount({
    running: true,
    phases: ['补充测试、构建并热重载', '验证真实窗口回归'],
    runArgs: { toolSummary: '执行全量单元测试' },
  });
  assert.equal(nextPhase.summary().children[0].textContent, '验证真实窗口回归');

  // 3. Without a valid phase, toolSummary is shown directly without redundant verb prefix.
  const summaryOnly = mount({
    running: true,
    runArgs: { toolSummary: '执行全量单元测试' },
  });
  assert.equal(summaryOnly.summary().children[0].textContent, '执行全量单元测试');

  // 4. Without phase or toolSummary, falls back to generic action label.
  const genericOnly = mount({ running: true });
  assert.equal(genericOnly.summary().children[0].textContent, '正在运行命令');

  // 5. Settled turn never carries over the running phase phrase.
  const settled = mount({
    running: false,
    phases: ['验证热重载'],
  });
  assert.ok(!settled.summary().children[0].textContent.includes('验证热重载'));
  assert.ok(settled.summary().children[0].textContent.includes('已运行 1 条命令'));
});

test('answered ask-question cards in previous or current turns do not disable folding, while floating overlays still pause folding', () => {
  const ui = mount({ running: true });
  // Simulate an earlier settled turn in the same view that retains a visible answered ask-question card.
  const prevResponse = new ui.El('div', { 'data-testid': 'agent-response' });
  const prevCard = new ui.El('div', { 'data-testid': 'ask-question-card' });
  prevResponse.append(prevCard);
  ui.view.prepend(prevResponse);
  // Also simulate an answered ask-question card inside the current running turn (after waiting cleared).
  const inTurnCard = new ui.El('div', { 'data-testid': 'ask-question-card' });
  ui.list.append(inTurnCard);
  ui.flush();
  assert.ok(ui.summary(), 'running turn should still show folded summary after answered ask-question cards');
  assert.ok(ui.shell.hasAttribute(folded));
  assert.ok(!inTurnCard.hasAttribute(folded), 'answered card itself must remain visible');

  // A floating ask-question overlay outside any agent-response pauses folding while active.
  const floatingPrompt = new ui.El('div', { 'data-testid': 'ask-question-overlay' });
  ui.view.append(floatingPrompt);
  ui.flush();
  assert.equal(ui.summary(), null);
  assert.ok(!ui.shell.hasAttribute(folded));

  // Once the user answers and the floating overlay unmounts, folding resumes automatically.
  floatingPrompt.remove();
  ui.flush();
  assert.ok(ui.summary());
  assert.ok(ui.shell.hasAttribute(folded));
});

test('mixed group keeps interactive preview row visible while still folding sibling routine rows', () => {
  const ui = mount({ running: true });
  const previewFrame = new ui.El('iframe', { src: 'https://example.test/stitch-preview' });
  ui.readRow.append(previewFrame);
  ui.flush();
  assert.ok(ui.summary(), 'summary bar should still mount for mixed group');
  assert.ok(!ui.shell.hasAttribute(folded), 'shell stays visible so the preview row can remain exposed');
  assert.ok(!ui.body.hasAttribute(folded), 'body stays visible so only routine rows are folded');
  assert.ok(ui.commandRow.hasAttribute(folded), 'sibling routine command row should still be folded');
  assert.ok(!ui.readRow.hasAttribute(folded), 'row containing iframe preview must stay visible');
});

test('summary caption shows skill and MCP names while running and after completion', () => {
  const ui = mount({
    running: true,
    readArgs: { Path: 'C:/Users/test/.agents/skills/ui-ux-pro-max/SKILL.md' },
  });
  // Inject a running StitchMCP call into the same turn.
  const mcpStep = {
    step: { case: 'mcpTool', value: { serverName: 'StitchMCP' } },
    status: 2,
    metadata: { toolCall: { name: 'generate_variants', id: 'mcp-live' }, sourceTrajectoryStepInfo: { stepIndex: 8 } },
  };
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  // Mark run as done so mcpStep is the active step.
  props.container.steps[1].status = 3;
  props.container.steps.splice(3, 0, mcpStep);
  ui.flush();
  assert.equal(ui.summary().children[0].textContent, '正在调用 StitchMCP · generate_variants');

  // Complete the turn and verify both skill and MCP names surface in the settled overview.
  mcpStep.status = 3;
  ui.complete();
  const text = ui.summary().children[0].textContent;
  assert.ok(text.includes('已使用技能 ui-ux-pro-max'), `expected skill name in: ${text}`);
  assert.ok(text.includes('已调用 StitchMCP'), `expected MCP name in: ${text}`);
});

test('nested scroll viewports get native-scrollbar and offset marks without removing host-owned attributes', () => {
  const ui = mount({ running: true });
  const listScroll = 'data-ag-turn-activity-list-scroll';
  const previewScroll = 'data-ag-turn-activity-preview-scroll';
  const nativeScrollbar = 'data-native-scrollbar';

  // Make the mid-layer body scrollable (3-layer scenario) and add two expanded long outputs.
  ui.body.classList.add('overflow-y-auto');
  const cmdWrap = new ui.El('div', { class: 'overflow-y-auto' });
  const cmdPre = new ui.El('pre', { class: 'overflow-y-auto' });
  cmdPre.textContent = 'line\n'.repeat(80);
  cmdWrap.append(cmdPre);
  ui.commandRow.append(cmdWrap);

  // Second preview already has host-owned data-native-scrollbar.
  const hostPre = new ui.El('pre', { class: 'overflow-y-auto', [nativeScrollbar]: '' });
  hostPre.textContent = 'code\n'.repeat(80);
  ui.readRow.append(hostPre);

  // Expand the activity summary.
  ui.summary().click();
  ui.flush();

  // Main conversation view remains untouched.
  assert.ok(!ui.view.hasAttribute(nativeScrollbar));
  assert.ok(!ui.view.hasAttribute(listScroll));
  assert.ok(!ui.view.hasAttribute(previewScroll));

  // Mid-layer scrollable list gets listScroll + nativeScrollbar.
  assert.ok(ui.body.hasAttribute(listScroll));
  assert.ok(ui.body.hasAttribute(nativeScrollbar));

  // Innermost preview <pre> gets previewScroll + nativeScrollbar; outer wrapper is not double-marked.
  assert.ok(!cmdWrap.hasAttribute(previewScroll));
  assert.ok(cmdPre.hasAttribute(previewScroll));
  assert.ok(cmdPre.hasAttribute(nativeScrollbar));

  // Host-owned nativeScrollbar preview gets previewScroll and keeps nativeScrollbar.
  assert.ok(hostPre.hasAttribute(previewScroll));
  assert.ok(hostPre.hasAttribute(nativeScrollbar));

  // Collapse the activity summary: module-added marks are cleaned up, host-owned nativeScrollbar is preserved.
  ui.summary().click();
  ui.flush();
  assert.ok(!ui.body.hasAttribute(listScroll));
  assert.ok(!ui.body.hasAttribute(nativeScrollbar));
  assert.ok(!cmdPre.hasAttribute(previewScroll));
  assert.ok(!cmdPre.hasAttribute(nativeScrollbar));
  assert.ok(!hostPre.hasAttribute(previewScroll));
  assert.ok(hostPre.hasAttribute(nativeScrollbar), 'host-owned data-native-scrollbar must be preserved on collapse');

  // Re-expand and then cleanup (hot-reload/disable): same preservation guarantee.
  ui.summary().click();
  ui.flush();
  assert.ok(cmdPre.hasAttribute(previewScroll));
  assert.ok(cmdPre.hasAttribute(nativeScrollbar));
  ui.cleanup();
  assert.ok(!ui.body.hasAttribute(listScroll));
  assert.ok(!ui.body.hasAttribute(nativeScrollbar));
  assert.ok(!cmdPre.hasAttribute(previewScroll));
  assert.ok(!cmdPre.hasAttribute(nativeScrollbar));
  assert.ok(!hostPre.hasAttribute(previewScroll));
  assert.ok(hostPre.hasAttribute(nativeScrollbar), 'host-owned data-native-scrollbar must be preserved on cleanup');
});

test('non-scrollable mid-layer list does not get list-scroll mark while scrollable item preview still does', () => {
  const ui = mount({ running: true });
  const listScroll = 'data-ag-turn-activity-list-scroll';
  const previewScroll = 'data-ag-turn-activity-preview-scroll';
  const nativeScrollbar = 'data-native-scrollbar';

  const cmdPre = new ui.El('pre', { class: 'overflow-y-auto' });
  cmdPre.textContent = 'output\n'.repeat(60);
  ui.commandRow.append(cmdPre);

  ui.summary().click();
  ui.flush();

  assert.ok(!ui.body.hasAttribute(listScroll));
  assert.ok(!ui.body.hasAttribute(nativeScrollbar));
  assert.ok(cmdPre.hasAttribute(previewScroll));
  assert.ok(cmdPre.hasAttribute(nativeScrollbar));
});

test('file-type and small UI icons inside tool steps are excluded from activity thumbnails', () => {
  const ui = mount({ running: true });
  const iconByClass = new ui.El('img', { src: 'https://example.test/kotlin.png', class: 'w-4 h-4 shrink-0' });
  iconByClass.src = 'https://example.test/kotlin.png';
  const iconByNaturalSize = new ui.El('img', { src: 'https://example.test/file.png' });
  iconByNaturalSize.src = 'https://example.test/file.png';
  iconByNaturalSize.naturalWidth = 32;
  iconByNaturalSize.naturalHeight = 32;
  const iconByPath = new ui.El('img', { src: 'vscode-file://vscode-app/resources/icons/kotlin.png' });
  iconByPath.src = 'vscode-file://vscode-app/resources/icons/kotlin.png';
  ui.readRow.append(iconByClass, iconByNaturalSize, iconByPath);

  ui.flush();
  const thumbs = ui.bar().children[1];
  assert.equal(thumbs.hidden, true);
  assert.equal(thumbs.children.length, 0);
});

test('expanding a detail row reveals its bottom inside the viewport without jumping on collapse', () => {
  const ui = mount({ running: true });
  const calls = [];
  ui.readRow.scrollIntoView = opts => calls.push(opts);
  ui.readRow.getBoundingClientRect = () => ({ height: 240 });
  ui.codeBlock.scrollTop = 420;

  // Expand main activity summary first so readRow is marked and interactive.
  ui.summary().click();
  ui.flush();
  assert.equal(calls.length, 0);

  // Clicking the collapsed disclosure inside readRow reveals the expanded row and resets code scroll to top.
  ui.readTrigger.click();
  ui.flush();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ block: 'nearest', behavior: 'smooth' }]);
  assert.equal(ui.codeBlock.scrollTop, 0);

  // Collapsing an already-expanded disclosure does not trigger extra scrolling.
  ui.readTrigger.click();
  ui.flush();
  assert.equal(calls.length, 1);

  // Command rows rendered as <div role="button" aria-expanded="false"> also reset internal scrollTop to 0.
  const cmdDivTrigger = new ui.El('div', { role: 'button', 'aria-expanded': 'false' });
  const cmdPre = new ui.El('pre');
  cmdPre.scrollTop = 980;
  cmdDivTrigger.addEventListener('click', () => {
    cmdDivTrigger.setAttribute('aria-expanded', 'true');
    ui.commandRow.append(cmdPre);
  });
  ui.commandRow.append(cmdDivTrigger);
  cmdDivTrigger.click();
  ui.flush();
  assert.equal(cmdPre.scrollTop, 0);
});

function historyTurn(ui, index) {
  const prior = new ui.El('article', { 'data-testid': 'agent-response' });
  const props = structuredClone(ui.response.__reactFiber$fixture.memoizedProps);
  props.container.isLatest = props.isRunning = false;
  for (const step of props.container.steps) {
    step.metadata.sourceTrajectoryStepInfo.stepIndex += index * 10;
    step.status = 3;
  }
  let reads = 0;
  prior.__reactFiber$fixture = { get memoizedProps() { reads++; return props; } };
  const row = new ui.El('div', { 'data-step-index': String(index * 10 + 2) });
  prior.append(row);
  ui.view.prepend(prior);
  return { prior, row, reads: () => reads };
}

const change = (target, addedNodes, removedNodes = []) => ({ type: 'childList', target, addedNodes, removedNodes });

test('a stream burst and a clock tick leave completed history untouched', () => {
  const ui = mount();
  const history = Array.from({ length: 20 }, (_, i) => historyTurn(ui, i + 1));
  ui.flush([change(ui.view, history.map(h => h.prior))]);
  const previous = history.map(h => h.reads());
  assert.ok(history.every(h => h.row.hasAttribute(folded) && h.reads() > 0));
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  let reads = 0;
  ui.response.__reactFiber$fixture = { get memoizedProps() { reads++; return props; } };
  ui.flush(Array.from({ length: 40 }, () => change(ui.prose, [new ui.El('span')])));
  assert.equal(reads, 1);
  ui.tick();
  assert.equal(reads, 2);
  assert.deepEqual(history.map(h => h.reads()), previous);
  assert.ok(history.every(h => h.row.hasAttribute(folded)));
  ui.cleanup();
  assert.ok(history.every(h => !h.row.hasAttribute(folded)));
});

test('one batch can update two turns, then drop the removed turn and its marks', () => {
  const ui = mount();
  const a = historyTurn(ui, 1), b = historyTurn(ui, 2);
  ui.flush([change(ui.view, [a.prior, b.prior])]);
  const approval = new ui.El('div', { 'data-testid': 'approval-card' });
  a.row.append(approval);
  const preview = new ui.El('iframe');
  b.row.append(preview);
  ui.flush([change(a.row, [approval]), change(b.row, [preview])]);
  assert.ok(!a.row.hasAttribute(folded) && !b.row.hasAttribute(folded));
  approval.remove();
  ui.flush([change(a.row, [], [approval])]);
  assert.ok(a.row.hasAttribute(folded));
  a.prior.remove();
  ui.flush([change(ui.list, [ui.shell]), change(ui.view, [], [a.prior])]);
  assert.ok(!a.row.hasAttribute(folded));
  assert.equal(a.prior.querySelector('[data-ag-turn-activity-bar]'), null);
  assert.ok(ui.summary());
  ui.cleanup();
});

test('media replies only refresh their owning summary and ignore empty results', () => {
  const ui = mount();
  const requests = [];
  ui.env.__agResolveTurnImages = raw => requests.push(JSON.parse(raw));
  const h = historyTurn(ui, 1);
  ui.flush([change(ui.view, [h.prior])]);
  const priorReads = h.reads();
  assert.equal(requests.length, 2);
  for (const {id, stepIndices} of requests) {
    ui.env.__ag_on_turn_images(id, stepIndices.includes(2) ? [{ src: 'https://example.test/screen.png', stepIndex: 2 }] : []);
  }
  ui.flush([]);
  assert.equal(h.reads(), priorReads);
  assert.equal(ui.spotlights().hidden, true);
  assert.equal(ui.bar().children[1].hidden, false);
  assert.equal(requests.length, 2);
  ui.cleanup();
});

test('a timer catches completion with no new DOM elements and stops rescanning', () => {
  const ui = mount();
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  props.isRunning = false;
  props.container.steps[1].status = 3;
  ui.tick();
  assert.equal(ui.summary().getAttribute('data-ag-turn-running'), '0');
  ui.response.__reactFiber$fixture = { get memoizedProps() { assert.fail('idle response was read'); } };
  ui.tick();
  ui.cleanup();
});
