import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const load = file => readFileSync(new URL(`../modules/turn-activity/${file}`, import.meta.url), 'utf8');
const source = readFileSync(new URL('../modules/shared/native-turn.js', import.meta.url), 'utf8') + '\n' + `${load('corner-dots.js')}\n${load('turn-activity-model.js')}\n${load('turn-activity.js')}`;
const folded = 'data-ag-turn-activity-fold';
const marked = 'data-ag-turn-activity-row';
const managed = 'data-ag-turn-activity-managed';
const panel = 'data-ag-turn-activity-container';

function mount({ running = true, trailingPlan = false, hostedNarration = false, answerInGroup = false, turnActivity = true, nowIso = '2026-12-05T09:00:19Z', toolMedia = [], proseImages = [], domToolImages = [], barWidth = 600, runArgs = null, readArgs = null, runDone = false, phases = [], focusStatus = '', withRaf = false } = {}) {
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
      this.style = {};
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
    appendChild(n) { this.append(n); return n; }
    prepend(n) { n.remove(); n.parentElement = this; this.children.unshift(n); }
    after(n) { const p = this.parentElement; n.remove(); n.parentElement = p; p.children.splice(p.children.indexOf(this) + 1, 0, n); }
    before(n) { const p = this.parentElement; n.remove(); n.parentElement = p; p.children.splice(p.children.indexOf(this), 0, n); }
    get previousElementSibling() { const p = this.parentElement; if (!p) return null; const i = p.children.indexOf(this); return i > 0 ? p.children[i - 1] : null; }
    compareDocumentPosition(el) {
      const order = root.querySelectorAll('*');
      return el === this ? 0 : order.indexOf(this) < order.indexOf(el) ? 4 : 2;
    }
    contains(el) { return el === this || Boolean(el?.parentElement && this.contains(el.parentElement)); }
    simple(selector) {
      const tag = selector.match(/^[a-z]+/)?.[0]; if (tag && this.tag !== tag) return false;
      for (const [, cls] of selector.matchAll(/\.([\w-]+)/g)) {
        if (!this.classList.contains(cls)) return false;
      }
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
  const prose = new El('div', { 'data-step-index': String(hostedNarration ? 5 : 4) });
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
    createElementNS: (_ns, tag) => new El(tag),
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
    ...(withRaf ? { requestAnimationFrame(fn) { timers.set(++nextTimer, fn); return nextTimer; }, cancelAnimationFrame: id => timers.delete(id) } : {}),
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
    codeBlock, flush, observe: recs => observe(recs), env, tick: () => { tick(); flush([]); }, cleanup: () => clean(), nativeClicks: () => nativeClicks,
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
  assert.equal(ui.summary().children[1].textContent, '19秒');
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
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'false');
  assert.ok(ui.summary().children[0].textContent.includes('已运行 1 条命令'));
  assert.equal(ui.nativeClicks(), 0);
  ui.summary().click();
  ui.flush();
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'true');
  assert.ok(ui.readRow.hasAttribute(marked));
  assert.equal(ui.nativeClicks(), 1);
  ui.cleanup();
  assert.equal(ui.summary(), null);
  for (const el of [ui.body, ui.shell, ui.readRow, ui.nativeButton]) assert.ok(![folded, marked, managed, panel].some(a => el.hasAttribute(a)));
});

test('a completed, closed native group hides its plan chip and only opens after the summary is clicked', () => {
  const ui = mount({ running: false, trailingPlan: true });
  assert.ok(ui.summary());
  assert.equal(ui.nativeClicks(), 0);
  assert.ok(ui.nativeButton.hasAttribute(managed));
  assert.ok(ui.plan.hasAttribute(folded) && ui.chip.hasAttribute(folded) && !ui.shell.hasAttribute(folded));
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

test('an explicit waiting step keeps prior routine steps folded in quiet waiting mode and never clicks an approval target', () => {
  const ui = mount();
  assert.ok(ui.shell.hasAttribute(folded));
  ui.waiting();
  assert.ok(ui.summary());
  assert.equal(ui.summary().getAttribute('data-ag-turn-waiting'), '1');
  assert.ok(ui.summary().children[0].textContent.includes('等待输入'));
  assert.ok(ui.shell.hasAttribute(folded));
  assert.equal(ui.nativeClicks(), 0);
});

test('disabling turnActivity leaves the native conversation layout untouched', () => {
  const ui = mount({ running: false, turnActivity: false });
  assert.equal(ui.summary(), null);
  assert.ok(!ui.shell.hasAttribute(folded));
  assert.ok(!ui.nativeButton.hasAttribute(managed));
});

test('summary moves below step-plan when the checklist mounts later or collapses to its chip', () => {
  const ui = mount({ running: true, trailingPlan: true });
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
  assert.equal(ui.summary().children[1].textContent, '1分15秒');
  ui.env.window.__ag_runtime_ui_lang = 'en';
  ui.flush([{ type: 'attributes', target: ui.env.document.documentElement, attributeName: 'data-ag-lang', addedNodes: [], removedNodes: [] }]);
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
  assert.ok(ui.summary());
  assert.equal(ui.summary().getAttribute('data-ag-turn-waiting'), '1');
  assert.ok(ui.summary().children[0].textContent.includes('等待输入'));
  assert.ok(ui.shell.hasAttribute(folded));

  // Once the user answers and the floating overlay unmounts, running mode resumes automatically.
  floatingPrompt.remove();
  ui.flush();
  assert.ok(ui.summary());
  assert.equal(ui.summary().getAttribute('data-ag-turn-waiting'), '0');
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

test('standalone intermediate narration folds when collapsed, expands with narration attr, and spares final answer or image/control rows', () => {
  const ui = mount({ running: false });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const runStep = { ...props.container.steps[1], status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 20 }, toolCall: { name: 'run_command', id: 'c20' } } };
  const readStep = { ...props.container.steps[2], status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 30 }, toolCall: { name: 'read_file', id: 'r30' } } };
  const narr1 = { step: { case: 'plannerResponse', value: { response: 'First inspecting config.' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 10 } } };
  const narr2 = { step: { case: 'plannerResponse', value: { response: 'Now checking styles.' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 25 } } };
  const narrImg = { step: { case: 'plannerResponse', value: { response: 'Image narration' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 35 } } };
  const finalAns = { step: { case: 'plannerResponse', value: { response: 'Final summary.' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 40 } } };
  props.container.steps = [userStep, narr1, runStep, narr2, readStep, narrImg, finalAns];

  ui.shell.remove();
  ui.prose.setAttribute('data-step-index', '40');
  const row1 = new ui.El('div', { 'data-step-index': '10' });
  row1.textContent = 'First inspecting config.';
  const rowRun = new ui.El('div', { 'data-step-index': '20' });
  const row2 = new ui.El('div', { 'data-step-index': '25' });
  row2.textContent = 'Now checking styles.';
  const rowRead = new ui.El('div', { 'data-step-index': '30' });
  const rowImg = new ui.El('div', { 'data-step-index': '35' });
  const bigImg = new ui.El('img', { src: 'https://example.test/diagram.png', width: '400', height: '240' });
  bigImg.src = 'https://example.test/diagram.png';
  rowImg.append(bigImg);
  ui.prose.remove();
  ui.list.append(row1, rowRun, row2, rowRead, rowImg, ui.prose);
  ui.flush();

  assert.ok(ui.summary());
  assert.ok(row1.hasAttribute(folded));
  assert.ok(row2.hasAttribute(folded));
  assert.ok(!rowImg.hasAttribute(folded));
  assert.ok(!ui.prose.hasAttribute(folded));

  ui.summary().click();
  ui.flush();
  assert.ok(!row1.hasAttribute(folded));
  assert.ok(row1.hasAttribute(marked));
  assert.ok(row1.hasAttribute('data-ag-turn-activity-narration'));
  assert.ok(row2.hasAttribute(marked));
  assert.ok(row2.hasAttribute('data-ag-turn-activity-narration'));
  assert.ok(!rowRun.hasAttribute('data-ag-turn-activity-narration'));
  assert.ok(!ui.prose.hasAttribute('data-ag-turn-activity-narration'));
  ui.cleanup();
});

test('during a running turn, opening prose stays pinned at tier 0 while trailing prose after the last tool stays visible and both fold on completion', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const runStep = { ...props.container.steps[1], metadata: { sourceTrajectoryStepInfo: { stepIndex: 20 }, toolCall: { name: 'run_command', id: 'c20' } } };
  const readStep = { ...props.container.steps[2], metadata: { sourceTrajectoryStepInfo: { stepIndex: 30 }, toolCall: { name: 'read_file', id: 'r30' } } };
  const earlyNarr = { step: { case: 'plannerResponse', value: { response: 'Starting inspection.' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 10 } } };
  const trailingNarr = { step: { case: 'plannerResponse', value: { response: 'Latest status update.' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 40 } } };
  const finalAnswer = { step: { case: 'plannerResponse', value: { response: 'Visible final Markdown' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 50 } } };
  props.container.steps = [userStep, earlyNarr, runStep, readStep, trailingNarr];

  ui.shell.remove();
  const rowEarly = new ui.El('div', { 'data-step-index': '10' });
  rowEarly.textContent = 'Starting inspection.';
  const rowRun = new ui.El('div', { 'data-step-index': '20' });
  const rowRead = new ui.El('div', { 'data-step-index': '30' });
  const rowTrailing = new ui.El('div', { 'data-step-index': '40' });
  rowTrailing.textContent = 'Latest status update.';
  ui.prose.remove();
  ui.list.append(rowEarly, rowRun, rowRead, rowTrailing, ui.prose);
  ui.flush();

  assert.ok(!rowEarly.hasAttribute(folded));
  assert.ok(rowEarly.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(!rowTrailing.hasAttribute(folded));

  runStep.status = 3;
  props.container.steps = [userStep, earlyNarr, runStep, readStep, trailingNarr, finalAnswer];
  ui.complete();
  assert.ok(rowEarly.hasAttribute(folded));
  assert.ok(rowTrailing.hasAttribute(folded));
  assert.ok(!ui.prose.hasAttribute(folded));
  ui.cleanup();
});

test('running summary mounts WorkingMark corner-dots SVG on the left, tracks tool/thinking states, pauses when hidden, and cleans up', () => {
  const ui = mount({ running: true });
  const mark = ui.summary().querySelector('[data-cds="WorkingMark"]');
  assert.ok(mark);
  assert.equal(mark.hidden, false);
  assert.equal(mark.getAttribute('data-ag-dot-state'), 'code');
  const svg = mark.querySelector('svg');
  assert.ok(svg);
  assert.equal(svg.getAttribute('viewBox'), '0 0 48 48');
  assert.equal(svg.getAttribute('width'), '16');
  assert.equal(svg.getAttribute('height'), '16');
  assert.equal(svg.getAttribute('aria-hidden'), 'true');
  assert.equal(svg.querySelectorAll('ellipse').length, 4);

  // Switch active step to thinking -> mark transitions to think state.
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  props.container.steps[1].status = 3;
  props.container.steps.splice(2, 0, {
    step: { case: 'plannerResponse', value: { thinking: 'Checking next step...' } },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 12 } },
  });
  ui.flush();
  assert.equal(mark.getAttribute('data-ag-dot-state'), 'think');

  // Complete turn -> mark hides and drops data-ag-dot-state.
  props.container.steps[2].status = 3;
  ui.complete();
  assert.equal(mark.hidden, true);
  assert.equal(mark.getAttribute('data-ag-dot-state'), null);

  ui.cleanup();
  assert.equal(ui.summary(), null);
});

test('agCornerDots CornerDots supports seam-aware hub transitions and reduced motion', () => {
  const createEl = (tag) => {
    const el = {
      tag, attrs: new Map(), children: [], style: {},
      setAttribute(k, v) { this.attrs.set(k, String(v)); },
      getAttribute(k) { return this.attrs.get(k) ?? null; },
      appendChild(child) { this.children.push(child); return child; },
      remove() {},
    };
    return el;
  };
  const { CornerDots } = runInNewContext(`${load('corner-dots.js')}\nagCornerDots`, {
    document: { createElementNS: (_ns, tag) => createEl(tag) },
  });
  const host = createEl('span');
  const loader = new CornerDots(host, { state: 'default', size: 20, respectReducedMotion: false });
  loader.stop();
  assert.equal(loader.getState(), 'default');
  assert.equal(loader.getTransitionPhase(), 'loop');
  loader.setState('code');
  assert.equal(loader.getQueuedState(), 'code');
  loader.step(0.75);
  assert.ok(['out', 'in', 'loop'].includes(loader.getTransitionPhase()));
  loader.step(0.6);
  assert.equal(loader.getState(), 'code');
  assert.equal(loader.getTransitionPhase(), 'loop');
  loader.destroy();
});

test('pending "正在工作" before activity uses the normal activity bar with 16px corner-dots + elapsed seconds while leaving "正在思考" untouched', () => {
  const ui = mount({ running: true, nowIso: '2026-12-05T09:00:03Z', focusStatus: '正在工作' });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  // Clear tool steps and prose so turn-activity bar enters pre-activity pending mode immediately.
  const userStep = props.container.steps[0];
  props.container.steps = [userStep];
  ui.shell.remove();
  ui.prose.remove();
  const workingNode = ui.response.querySelector('[data-testid="ephemeral-tool-status"]');
  ui.flush();

  const bar = ui.bar();
  const btn = ui.summary();
  assert.ok(bar && btn);
  assert.equal(btn.getAttribute('data-ag-turn-pending'), '1');
  assert.equal(btn.getAttribute('data-ag-turn-running'), '1');
  assert.equal(btn.children[0].hidden, true);
  assert.equal(btn.children[0].textContent, '');
  assert.equal(btn.children[1].textContent, '3秒');
  assert.equal(btn.children[4].hidden, true);
  const svg = btn.querySelector('[data-cds="WorkingMark"] svg');
  assert.ok(svg);
  assert.equal(svg.getAttribute('width'), '16');
  assert.equal(svg.getAttribute('height'), '16');
  assert.ok(workingNode.hasAttribute(folded));

  // Verify stability across ticks (no blinking / recreation).
  ui.tick();
  assert.equal(ui.bar(), bar);
  assert.equal(btn.getAttribute('data-ag-turn-pending'), '1');

  // Even without a "正在工作" node, Stage 1 mounts immediately on a running turn.
  workingNode.remove();
  ui.flush();
  assert.equal(ui.summary().getAttribute('data-ag-turn-pending'), '1');

  // Early DOM thinking-indicator ("正在思考 4秒") leaves the indicator untouched and promotes the bar to "思考" + think 3D ring.
  const thinkingNode = new ui.El('div', { 'data-testid': 'thinking-indicator' });
  thinkingNode.textContent = '正在思考 4秒';
  ui.list.append(thinkingNode);
  ui.flush();
  assert.ok(!thinkingNode.hasAttribute(folded));
  assert.equal(btn.getAttribute('data-ag-turn-pending'), '0');
  assert.equal(btn.children[0].textContent, '思考');
  assert.equal(btn.querySelector('[data-cds="WorkingMark"]').getAttribute('data-ag-dot-state'), 'think');

  // Stage 2: initial thinking before any tool transitions the same bar to "思考" + think 3D ring.
  props.container.steps = [userStep, {
    step: { case: 'plannerResponse', value: { thinking: 'Analyzing request...' } },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 11 } },
  }];
  ui.flush();
  assert.equal(btn.getAttribute('data-ag-turn-pending'), '0');
  assert.equal(btn.children[0].hidden, false);
  assert.equal(btn.children[0].textContent, '思考');
  assert.equal(btn.querySelector('[data-cds="WorkingMark"]').getAttribute('data-ag-dot-state'), 'think');
  assert.equal(btn.children[4].hidden, true);
  // Once the thinking-block detail mounts, the chevron becomes visible and folds the block.
  const thinkingBlock = new ui.El('div', { 'data-testid': 'thinking-block' });
  thinkingBlock.textContent = 'Analyzing request...';
  ui.list.append(thinkingBlock);
  ui.flush();
  assert.equal(btn.children[4].hidden, false);
  assert.ok(thinkingBlock.hasAttribute(folded));

  ui.cleanup();
  assert.equal(ui.bar(), null);
});

test('bar mounts once in host with 4-tier CSS order attributes regardless of prose or step-plan position', () => {
  const ui = mount({ running: true, trailingPlan: false });
  const bar = ui.bar();
  assert.ok(bar);
  assert.ok(ui.list.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(ui.shell.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(!ui.plan.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(!ui.prose.hasAttribute('data-ag-turn-activity-detail'));

  // Removing step-plan or prepending prose never moves bar out of host
  ui.plan.remove();
  ui.list.prepend(ui.prose);
  ui.flush();
  assert.equal(bar.parentElement, ui.list);
  assert.ok(ui.shell.hasAttribute('data-ag-turn-activity-detail'));

  ui.list.append(ui.prose);
  ui.complete();
  assert.equal(bar.parentElement, ui.list);
  assert.ok(ui.list.hasAttribute('data-ag-turn-activity-host'));
  ui.cleanup();
  assert.ok(!ui.list.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(!ui.shell.hasAttribute('data-ag-turn-activity-detail'));
});

test('sub-1s elapsed timer is hidden, real ephemeral statuses and early DOM thinking surface cleanly, nested thinking blocks fold, and no Expand all button mounts', () => {
  const ui = mount({ running: true, nowIso: '2026-12-05T09:00:00Z' });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  props.container.steps = [userStep];
  ui.shell.remove();
  ui.prose.remove();

  // < 1s hides age completely
  const statusEl = new ui.El('div', { 'data-testid': 'ephemeral-tool-status' });
  statusEl.textContent = '网关没有响应 · 正在重试 (3/10)';
  ui.list.append(statusEl);
  ui.flush();
  assert.equal(ui.summary().children[1].hidden, true);
  assert.equal(ui.summary().children[1].textContent, '');
  // Meaningful ephemeral status surfaces instead of blank pendingOnly
  assert.equal(ui.summary().getAttribute('data-ag-turn-pending'), '0');
  assert.equal(ui.summary().children[0].textContent, '网关没有响应 · 正在重试 (3/10)');

  // Early DOM "正在思考 2秒" switches to 思考 + think dot state
  statusEl.textContent = '正在思考 2秒';
  ui.flush();
  assert.equal(ui.summary().children[0].textContent, '思考');
  assert.equal(ui.summary().querySelector('[data-cds="WorkingMark"]').getAttribute('data-ag-dot-state'), 'think');

  // Nested thinking blocks inside prose steps and standalone 已思考 buttons fold when collapsed
  const proseStep = new ui.El('div', { 'data-step-index': '4' });
  const nestedThinking = new ui.El('div', { 'data-testid': 'thinking-block' });
  nestedThinking.textContent = '已思考 54秒';
  const standaloneBtn = new ui.El('button', { 'aria-expanded': 'false' });
  standaloneBtn.textContent = '已思考 22秒';
  proseStep.append(nestedThinking);
  ui.list.append(proseStep, standaloneBtn);
  ui.flush();
  assert.ok(!proseStep.hasAttribute(folded));
  assert.ok(nestedThinking.hasAttribute(folded));
  assert.ok(standaloneBtn.hasAttribute(folded));

  // Expanding shows thinking blocks and never mounts any "展开全部" toggle button on overflowing <pre>
  const bigPre = new ui.El('pre');
  bigPre.scrollHeight = 1200;
  bigPre.clientHeight = 400;
  nestedThinking.append(bigPre);
  ui.summary().click();
  ui.flush();
  assert.ok(nestedThinking.hasAttribute(marked));
  assert.equal(ui.response.querySelector('[data-ag-turn-activity-output-toggle]'), null);
  ui.cleanup();
});

test('side-question-tab-conversation gets the same turn-activity bar and corner-dots animation while subagent-tab-conversation stays excluded', () => {
  const ui = mount({ running: true });
  const sideView = new ui.El('section', { 'data-testid': 'side-question-tab-conversation', 'data-cascade-id': 'side-1' });
  const sideResp = new ui.El('div', { 'data-testid': 'agent-response' });
  const sideProps = structuredClone(ui.response.__reactFiber$fixture.memoizedProps);
  sideResp.__reactFiber$fixture = { memoizedProps: sideProps };
  const sideList = new ui.El('div', { 'data-step-list': '' });
  const sideShell = new ui.El('div', { class: 'relative' });
  const sideBtn = new ui.El('button', { 'data-testid': 'worked-for-collapsible', 'aria-expanded': 'true' });
  sideBtn.__reactFiber$fixture = { memoizedProps: ui.nativeButton.__reactFiber$fixture.memoizedProps };
  const sideBody = new ui.El('div', { class: 'bleed-contain' });
  sideShell.append(sideBtn, sideBody);
  sideList.append(sideShell);
  sideResp.append(sideList);
  sideView.append(sideResp);

  const subView = new ui.El('section', { 'data-testid': 'subagent-tab-conversation', 'data-cascade-id': 'sub-1' });
  const subResp = new ui.El('div', { 'data-testid': 'agent-response' });
  subResp.__reactFiber$fixture = { memoizedProps: structuredClone(sideProps) };
  const subShell = new ui.El('div', { class: 'relative' });
  const subBtn = new ui.El('button', { 'data-testid': 'worked-for-collapsible', 'aria-expanded': 'true' });
  subBtn.__reactFiber$fixture = { memoizedProps: ui.nativeButton.__reactFiber$fixture.memoizedProps };
  subShell.append(subBtn);
  subResp.append(subShell);
  subView.append(subResp);

  ui.view.parentElement.append(sideView, subView);
  ui.flush([{ type: 'childList', target: ui.view.parentElement, addedNodes: [sideView, subView], removedNodes: [] }]);

  const sideBar = sideResp.querySelector('[data-ag-turn-activity-bar]');
  assert.ok(sideBar);
  const sideMark = sideBar.querySelector('[data-cds="WorkingMark"] svg');
  assert.ok(sideMark);
  assert.equal(sideMark.getAttribute('width'), '16');
  assert.equal(subResp.querySelector('[data-ag-turn-activity-bar]'), null);

  ui.cleanup();
  assert.equal(sideResp.querySelector('[data-ag-turn-activity-bar]'), null);
});

test('pending bar auto-promotes to "思考" + think 3D ring after 5 seconds without real steps (matching Claude Yu=5000ms)', () => {
  const ui = mount({ running: true, nowIso: '2026-12-05T09:00:06Z' });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  props.container.steps = [userStep];
  ui.shell.remove();
  ui.prose.remove();
  ui.flush();

  const btn = ui.summary();
  assert.ok(btn);
  assert.equal(btn.getAttribute('data-ag-turn-pending'), '0');
  assert.equal(btn.children[0].hidden, false);
  assert.equal(btn.children[0].textContent, '思考');
  assert.equal(btn.children[1].textContent, '6秒');
  assert.equal(btn.children[4].hidden, true);
  assert.equal(btn.querySelector('[data-cds="WorkingMark"]').getAttribute('data-ag-dot-state'), 'think');
  ui.cleanup();
});

test('fixed 4-tier layout keeps bar mounted once and tags all detail shells even when step-plan moves mid-list or to bottom', () => {
  const ui = mount({ running: true });
  const bar = ui.bar();
  assert.ok(bar);
  assert.ok(ui.list.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(ui.shell.hasAttribute('data-ag-turn-activity-detail'));

  // Move step-plan to bottom and add a second work shell
  ui.list.append(ui.plan);
  const shell2 = new ui.El('div', { class: 'relative' });
  const btn2 = new ui.El('button', { 'data-testid': 'worked-for-collapsible', 'aria-expanded': 'false' });
  btn2.__reactFiber$fixture = { memoizedProps: { ...ui.nativeButton.__reactFiber$fixture.memoizedProps, triggerVisible: true } };
  const body2 = new ui.El('div', { class: 'bleed-contain' });
  shell2.append(btn2, body2);
  ui.list.append(shell2);
  ui.flush([{ type: 'childList', target: ui.list, addedNodes: [shell2], removedNodes: [] }]);

  assert.equal(ui.response.querySelectorAll('[data-ag-turn-activity-bar]').length, 1);
  assert.equal(ui.list.firstElementChild, bar);
  assert.ok(ui.shell.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(shell2.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(!ui.plan.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(!ui.prose.hasAttribute('data-ag-turn-activity-detail'));

  ui.summary().click();
  ui.flush();
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'true');
  assert.equal(ui.list.firstElementChild, bar);

  ui.cleanup();
  assert.ok(!ui.list.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(!ui.shell.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(!shell2.hasAttribute('data-ag-turn-activity-detail'));
});

test('single worked-for-collapsible with step-plan and nested tool-group-collapsible stays in single-summary mode without dual bars', () => {
  const ui = mount({ running: true, phases: ['全面排查布局与折叠隐患'] });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  // Simulate a single work group that also contains an unknown/control item (e.g. step-plan) so groupFor() rejects it
  ui.nativeButton.__reactFiber$fixture.memoizedProps.children.props.node.groups.push({ type: 'unknownControl' });
  const nestedToolBtn = new ui.El('button', { 'data-testid': 'tool-group-collapsible', 'aria-expanded': 'false' });
  nestedToolBtn.textContent = '全面排查布局与折叠隐患 1m 32s';
  nestedToolBtn.__reactFiber$fixture = {
    memoizedProps: {
      dataTestId: 'tool-group-collapsible',
      isActive: true,
      isRunning: true,
      triggerVisible: true,
      steps: [props.container.steps[2], props.container.steps[3]],
    },
  };
  const nestedShell = new ui.El('div', { class: 'relative' });
  nestedShell.append(nestedToolBtn);
  ui.shell.append(nestedShell);
  ui.flush();

  const segBars = ui.response.querySelectorAll('[data-ag-turn-activity-segment="1"]');
  assert.equal(segBars.length, 0);
  const allBars = ui.response.querySelectorAll('[data-ag-turn-activity-bar]');
  assert.equal(allBars.length, 1);
  assert.equal(ui.summary().children[0].textContent, '全面排查布局与折叠隐患');
  assert.ok(nestedShell.hasAttribute('data-ag-turn-activity-fold'));
  ui.cleanup();
});

test('wrapped step-plan gets data-ag-turn-activity-plan, protobuf absolutePathUri shows filename, and live thinking beats targetless latest', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const planWrapOuter = new ui.El('div');
  const planWrapInner = new ui.El('div');
  ui.plan.remove();
  planWrapInner.append(ui.plan);
  planWrapOuter.append(planWrapInner);
  ui.list.append(planWrapOuter);

  const pbRead = {
    step: { case: 'viewFile' },
    viewFile: { absolutePathUri: 'file:///repo/modules/turn-activity/turn-activity.js' },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } },
  };
  props.container.steps = [props.container.steps[0], pbRead];
  ui.flush();

  assert.equal(ui.bar().parentElement, ui.list);
  assert.ok(ui.list.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(planWrapOuter.hasAttribute('data-ag-turn-activity-plan'));
  assert.ok(!planWrapOuter.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(ui.shell.hasAttribute('data-ag-turn-activity-detail'));
  assert.equal(ui.summary().children[0].textContent, '正在读取 turn-activity.js');

  // Targetless completed step + live thinking indicator -> shows "思考" instead of "正在读取文件"
  const bareRead = {
    step: { case: 'viewFile' },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } },
  };
  const thinkStep = {
    step: { case: 'plannerResponse' },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 } },
  };
  props.container.steps = [props.container.steps[0], bareRead, thinkStep];
  ui.flush();
  assert.equal(ui.summary().children[0].textContent, '思考');
  assert.equal(ui.summary().querySelector('[data-cds="WorkingMark"]').getAttribute('data-ag-dot-state'), 'think');

  ui.cleanup();
  assert.ok(!planWrapOuter.hasAttribute('data-ag-turn-activity-plan'));
});

test('real Antigravity wrapper without data-step-list becomes host so step-plan stays order:1 above bar and details stay below bar', () => {
  const ui = mount({ running: true });
  const wrapper = new ui.El('div');
  const thinkingBlock = new ui.El('div', { 'data-testid': 'thinking-block' });
  thinkingBlock.textContent = '已思考 15秒';
  ui.list.remove();
  wrapper.append(thinkingBlock, ui.shell, ui.plan, ui.prose);
  ui.response.append(wrapper);
  ui.flush([{ type: 'childList', target: ui.response, addedNodes: [wrapper], removedNodes: [] }]);

  const bar = ui.bar();
  assert.ok(bar);
  assert.equal(bar.parentElement, wrapper);
  assert.ok(wrapper.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(!ui.response.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(ui.plan.hasAttribute('data-ag-turn-activity-plan'));
  assert.ok(!ui.plan.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(thinkingBlock.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(ui.shell.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(!ui.prose.hasAttribute('data-ag-turn-activity-plan'));
  assert.ok(!ui.prose.hasAttribute('data-ag-turn-activity-detail'));

  ui.cleanup();
  assert.ok(!wrapper.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(!ui.plan.hasAttribute('data-ag-turn-activity-plan'));
  assert.ok(!thinkingBlock.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(!ui.shell.hasAttribute('data-ag-turn-activity-detail'));
});

test('mid-turn "正在工作" leaf stays folded during real activity and nested step-plan + opening prose follow 5-tier order', () => {
  const ui = mount({ running: true, trailingPlan: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const openingProse = new ui.El('div', { 'data-step-index': '0' });
  openingProse.textContent = '收到，我先排查相关逻辑。';
  ui.list.prepend(openingProse);

  const midWorking = new ui.El('span');
  midWorking.textContent = '正在工作';
  ui.list.append(midWorking);
  const trailingWorking = new ui.El('div');
  const trailingLeaf = new ui.El('span');
  trailingLeaf.textContent = '正在工作';
  trailingWorking.append(trailingLeaf);
  ui.response.after(trailingWorking);
  ui.flush();

  assert.ok(midWorking.hasAttribute('data-ag-turn-activity-fold'));
  assert.ok(trailingLeaf.hasAttribute('data-ag-turn-activity-fold'));
  assert.ok(openingProse.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(ui.list.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(ui.shell.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(ui.shell.hasAttribute('data-ag-turn-activity-plan'));
  assert.ok(ui.plan.hasAttribute('data-ag-turn-activity-plan'));
  assert.equal(ui.bar().parentElement, ui.shell);
  assert.ok(ui.body.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(!ui.prose.hasAttribute('data-ag-turn-activity-detail'));

  ui.complete();
  assert.ok(ui.plan.hasAttribute('data-ag-turn-activity-fold'));
  assert.ok(!ui.prose.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(!ui.prose.hasAttribute('data-ag-turn-activity-detail'));
  ui.cleanup();
});

test('opening prose in container.steps stays pinned at tier 0 while running and intermediate milestone prose folds once next tool starts', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const openingStep = {
    step: { case: 'plannerResponse', value: { response: '我先只读检查三个文件。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } },
  };
  const steps1 = {
    step: { case: 'generic' },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 }, toolCall: { name: 'update_steps', id: 's1' } },
  };
  const readStep = {
    step: { case: 'generic' },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 }, toolCall: { name: 'read_file', id: 'r1' } },
  };
  const steps2 = {
    step: { case: 'generic' },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 5 }, toolCall: { name: 'update_steps', id: 's2' } },
  };
  const milestoneStep = {
    step: { case: 'plannerResponse', value: { response: '正在运行单元测试。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 6 } },
  };
  const cmdStep = {
    step: { case: 'generic' },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 7 }, toolCall: { name: 'run_command', id: 'c1' } },
  };
  const finalStep = {
    step: { case: 'plannerResponse', value: { response: '全部完成。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 8 } },
  };
  props.container.steps = [userStep, openingStep, steps1, readStep];
  ui.readRow.setAttribute('data-step-index', '4');
  ui.nativeButton.__reactFiber$fixture.memoizedProps.children.props.node.groups = [
    { type: 'toolGroupCollapsible', steps: [readStep] },
  ];

  const openingEl = new ui.El('div', { 'data-step-index': '2' });
  openingEl.textContent = '我先只读检查三个文件。';
  ui.list.prepend(openingEl);
  ui.flush();

  assert.ok(openingEl.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(!openingEl.hasAttribute(folded));

  const milestoneEl = new ui.El('div', { 'data-step-index': '6' });
  milestoneEl.textContent = '正在运行单元测试。';
  ui.list.append(milestoneEl);
  props.container.steps = [userStep, openingStep, steps1, { ...readStep, status: 3 }, steps2, milestoneStep, cmdStep];
  ui.flush();

  assert.ok(openingEl.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(!openingEl.hasAttribute(folded));
  assert.ok(!milestoneEl.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(milestoneEl.hasAttribute(folded));

  props.container.steps = [userStep, openingStep, steps1, { ...readStep, status: 3 }, steps2, milestoneStep, { ...cmdStep, status: 3 }, finalStep];
  ui.complete();

  assert.ok(!openingEl.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(openingEl.hasAttribute(folded));
  assert.ok(milestoneEl.hasAttribute(folded));
  ui.cleanup();
});

test('worked-for-collapsible containing settled ask_question and update_steps folds during running and preserves summary on completion, while open_artifact stays native', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const readStep = props.container.steps[2];
  const runStep = props.container.steps[1];
  const askStep = {
    step: { case: 'generic' },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 }, toolCall: { name: 'ask_question', id: 'ask-1' } },
  };
  const stepsTool = {
    step: { case: 'generic' },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 5 }, toolCall: { name: 'update_steps', id: 'steps-1' } },
  };
  const silentPlanner = {
    step: { case: 'plannerResponse', value: {} },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 6 } },
  };
  const answerStep = {
    step: { case: 'plannerResponse', value: { response: 'Done.' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 7 } },
  };
  props.container.steps = [userStep, runStep, readStep, askStep, stepsTool, silentPlanner];

  const workProps = ui.nativeButton.__reactFiber$fixture.memoizedProps;
  workProps.triggerVisible = true;
  workProps.children.props.node.groups = [
    { type: 'toolGroupCollapsible', steps: [runStep, readStep] },
    { type: 'step', step: askStep },
    { type: 'step', step: stepsTool },
    { type: 'step', step: silentPlanner },
  ];
  ui.flush();

  assert.ok(ui.summary());
  assert.ok(ui.shell.hasAttribute(folded));

  props.container.steps = [userStep, runStep, readStep, askStep, stepsTool, silentPlanner, answerStep];
  ui.complete();
  assert.ok(ui.summary());
  assert.ok(ui.shell.hasAttribute(folded));

  const artifactStep = {
    step: { case: 'generic' },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 8 }, toolCall: { name: 'open_artifact', id: 'art-1' } },
  };
  props.container.steps = [userStep, runStep, readStep, askStep, stepsTool, silentPlanner, artifactStep, answerStep];
  workProps.children.props.node.groups.push({ type: 'step', step: artifactStep });
  ui.flush();

  assert.ok(!ui.shell.hasAttribute(folded));
  ui.cleanup();
});

test('opening prose inside nested barHost stays pinned at tier 0 while running and folds on completion', () => {
  const ui = mount({ running: true, trailingPlan: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const openingStep = {
    step: { case: 'plannerResponse', value: { response: '我先排查原因。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } },
  };
  const steps1 = {
    step: { case: 'generic' },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 }, toolCall: { name: 'update_steps', id: 's1' } },
  };
  const readStep = {
    step: { case: 'generic' },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 }, toolCall: { name: 'read_file', id: 'r1' } },
  };
  const steps2 = {
    step: { case: 'generic' },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 5 }, toolCall: { name: 'update_steps', id: 's2' } },
  };
  const finalStep = {
    step: { case: 'plannerResponse', value: { response: '已完成。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 6 } },
  };
  props.container.steps = [userStep, openingStep, steps1, readStep];
  ui.readRow.setAttribute('data-step-index', '4');
  ui.nativeButton.__reactFiber$fixture.memoizedProps.children.props.node.groups = [
    { type: 'toolGroupCollapsible', steps: [readStep] },
  ];

  const openingEl = new ui.El('div', { 'data-step-index': '2' });
  openingEl.textContent = '我先排查原因。';
  ui.shell.prepend(openingEl);
  ui.flush();

  assert.equal(ui.bar().parentElement, ui.shell);
  assert.ok(ui.shell.hasAttribute('data-ag-turn-activity-host'));
  assert.ok(openingEl.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(!openingEl.hasAttribute(folded));

  props.container.steps = [userStep, openingStep, steps1, readStep, steps2];
  ui.flush();

  assert.ok(openingEl.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(!openingEl.hasAttribute(folded));

  props.container.steps = [userStep, openingStep, steps1, { ...readStep, status: 3 }, steps2, finalStep];
  ui.complete();

  assert.ok(!openingEl.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(openingEl.hasAttribute(folded));
  ui.cleanup();
});

test('prose step containing nested thinking-block stays pinned at tier 0 while nested thinking-block folds', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const openingStep = {
    step: { case: 'plannerResponse', value: { response: '收到，我先只读排查。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } },
  };
  const readStep = {
    step: { case: 'generic' },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 }, toolCall: { name: 'read_file', id: 'r1' } },
  };
  props.container.steps = [userStep, openingStep, readStep];
  ui.readRow.setAttribute('data-step-index', '3');
  ui.nativeButton.__reactFiber$fixture.memoizedProps.children.props.node.groups = [
    { type: 'toolGroupCollapsible', steps: [readStep] },
  ];

  const proseWrap = new ui.El('div', { 'data-step-index': '2' });
  proseWrap.textContent = '收到，我先只读排查。';
  const nestedThink = new ui.El('div', { 'data-testid': 'thinking-block' });
  nestedThink.textContent = '正在思考';
  proseWrap.append(nestedThink);
  ui.list.prepend(proseWrap);
  ui.flush();

  assert.ok(proseWrap.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(!proseWrap.hasAttribute('data-ag-turn-activity-detail'));
  assert.ok(nestedThink.hasAttribute(folded));

  ui.summary().click();
  ui.flush();
  assert.ok(nestedThink.hasAttribute(folded));
  ui.cleanup();
});

test('domConcreteStepCaption ignores pending checklist titles inside step-plan', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const bareTool = {
    step: { case: 'generic' },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 }, toolCall: { name: 'custom_wait_tool', id: 'w1' } },
  };
  props.container.steps = [userStep, bareTool];
  ui.shell.remove();
  ui.prose.remove();

  const planItem = new ui.El('div', { 'data-testid': 'step-plan-item' });
  const planTitle = new ui.El('span', { class: 'truncate' });
  planTitle.textContent = '运行 claude-micro 单元测试';
  planItem.append(planTitle);
  ui.plan.append(planItem);

  const bareRow = new ui.El('div', { 'data-step-index': '2' });
  ui.list.append(bareRow);
  ui.flush();

  const caption = ui.summary().children[0].textContent;
  assert.ok(!caption.includes('claude-micro'));
  ui.cleanup();
});

test('read-only phaseLogs container stays hidden in Step 1, renders phase summary + milestone prose in Step 2, and hides on completion', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const openingStep = {
    step: { case: 'plannerResponse', value: { response: '我先只读排查。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } },
  };
  const readStep = {
    step: { case: 'generic' },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 }, toolCall: { name: 'read_file', id: 'r1', argumentsJson: JSON.stringify({ Path: 'a.js' }) } },
  };
  const milestoneStep = {
    step: { case: 'plannerResponse', value: { response: '已完成读取，正在运行测试。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 } },
  };
  const cmdStep = {
    step: { case: 'generic' },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 5 }, toolCall: { name: 'run_command', id: 'c1', argumentsJson: JSON.stringify({ CommandLine: 'node --test' }) } },
  };
  const finalStep = {
    step: { case: 'plannerResponse', value: { response: '全部完成。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 6 } },
  };

  props.container.steps = [userStep, openingStep, readStep];
  ui.readRow.setAttribute('data-step-index', '3');
  ui.nativeButton.__reactFiber$fixture.memoizedProps.children.props.node.groups = [
    { type: 'toolGroupCollapsible', steps: [readStep] },
  ];
  const openingEl = new ui.El('div', { 'data-step-index': '2' });
  openingEl.textContent = '我先只读排查。';
  ui.list.prepend(openingEl);
  ui.flush();

  assert.equal(ui.response.querySelector('[data-ag-turn-activity-phases]'), null);

  const milestoneEl = new ui.El('div', { 'data-step-index': '4' });
  milestoneEl.textContent = '已完成读取，正在运行测试。';
  ui.list.append(milestoneEl);
  props.container.steps = [userStep, openingStep, readStep, milestoneStep, cmdStep];
  ui.flush();

  const phasesEl = ui.response.querySelector('[data-ag-turn-activity-phases]');
  assert.ok(phasesEl);
  assert.equal(phasesEl.hidden, false);
  assert.equal(phasesEl.parentElement, ui.list);
  assert.equal(phasesEl.children.length, 2);
  assert.equal(phasesEl.children[0].className, 'ag-turn-activity-phase-summary');
  assert.ok(phasesEl.children[0].textContent.includes('a.js'));
  assert.equal(phasesEl.children[1].className, 'ag-turn-activity-phase-prose');
  assert.equal(phasesEl.children[1].textContent, '已完成读取，正在运行测试。');

  props.container.steps = [userStep, openingStep, readStep, milestoneStep, { ...cmdStep, status: 3 }, finalStep];
  ui.complete();
  assert.equal(phasesEl.hidden, true);
  ui.cleanup();
});

test('settled worked-for-collapsible containing thinkingIndicator with non-thinking narration before answer folds cleanly, while final answer thinkingIndicator stays native', () => {
  const ui = mount({ running: false });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const runStep = { ...props.container.steps[1], status: 3 };
  const readStep = props.container.steps[2];
  const openingStep = {
    step: { case: 'plannerResponse', value: { response: '我先只读检查三个文件。', thinking: 'Reasoning...' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } },
  };
  userStep.metadata.sourceTrajectoryStepInfo.stepIndex = 0;
  const answerStep = props.container.steps[3];
  props.container.steps = [userStep, openingStep, runStep, readStep, answerStep];

  const workProps = ui.nativeButton.__reactFiber$fixture.memoizedProps;
  workProps.children.props.node.groups = [
    { type: 'thinkingIndicator', stepHasNonThinkingContent: true, step: openingStep },
    { type: 'toolGroupCollapsible', steps: [runStep, readStep] },
  ];
  ui.flush();

  assert.ok(ui.summary());
  assert.ok(ui.shell.hasAttribute(folded));

  workProps.children.props.node.groups = [
    { type: 'thinkingIndicator', stepHasNonThinkingContent: true, step: answerStep },
    { type: 'toolGroupCollapsible', steps: [runStep, readStep] },
  ];
  ui.flush();

  assert.ok(ui.summary());
  assert.ok(ui.shell.hasAttribute(folded));
  ui.cleanup();
});

test('settled collapsed worked-for-collapsible with step-plan inside bleed-contain folds without leaving native worked-for button visible', () => {
  const ui = mount({ running: false });
  ui.plan.remove();
  // Remove step-index rows from body to simulate a collapsed native body that only contains step-plan.
  while (ui.body.firstElementChild) ui.body.firstElementChild.remove();
  ui.body.append(ui.plan);
  ui.shell.append(ui.body);
  ui.flush();

  assert.ok(ui.summary());
  assert.ok(ui.shell.hasAttribute(folded) || ui.nativeButton.hasAttribute('data-ag-turn-activity-managed'));
  assert.ok(ui.plan.hasAttribute(folded));
  ui.cleanup();
});

test('settled worked-for-collapsible with array disclosure.children and settled stepPlan group item folds cleanly while unknownControl stays native', () => {
  const ui = mount({ running: false });
  const workProps = ui.nativeButton.__reactFiber$fixture.memoizedProps;
  const origGroups = workProps.children.props.node.groups;
  workProps.children = [
    { type: 'div', props: { 'data-testid': 'step-plan-wrapper' } },
    { props: { node: { groups: [...origGroups, { type: 'stepPlan' }] } } },
  ];
  ui.flush();

  assert.ok(ui.summary());
  assert.ok(ui.shell.hasAttribute(folded));

  workProps.children[1].props.node.groups.push({ type: 'unknownControl' });
  ui.flush();

  assert.ok(!ui.shell.hasAttribute(folded));
  ui.cleanup();
});
test('CSS uses strict non-colliding order slots so phaseLogs and step-plan never swap', () => {
  const css = load('turn-activity.css');
  assert.match(css, /\[data-ag-turn-has-anchor\]\s*>\s*\[data-ag-turn-activity-phases\]\s*\{\s*order:\s*1;/);
  assert.match(css, /\[data-ag-turn-activity-plan\]\s*\{\s*order:\s*2;/);
  assert.match(css, /\[data-ag-turn-activity-spotlights\]\s*\{\s*order:\s*3;/);
  assert.match(css, /\[data-ag-turn-activity-detail\]\s*\{\s*order:\s*4;/);
  assert.match(css, /\[data-ag-turn-activity-host\]\s*>\s*\*\s*\{\s*order:\s*5;/);
});

test('complex multi-round ask_question keeps anchor locked in waiting state, preserves step-plan, and holds monotonic phase timer', () => {
  const ui = mount({ running: true, nowIso: '2026-12-19T09:05:10Z' });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const read1 = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 }, createdAt: '2026-12-19T09:00:02Z', toolCall: { name: 'read_file', id: 'r1', argumentsJson: JSON.stringify({ Path: 'a.js' }) } } };
  const ask1Done = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 }, createdAt: '2026-12-19T09:01:00Z', toolCall: { name: 'ask_question', id: 'q1' } } };
  const read2 = { step: { case: 'generic' }, status: 2, metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 }, createdAt: '2026-12-19T09:05:00Z', toolCall: { name: 'read_file', id: 'r2', argumentsJson: JSON.stringify({ Path: 'b.js' }) } } };
  const ask2Wait = { step: { case: 'generic' }, status: 9, metadata: { sourceTrajectoryStepInfo: { stepIndex: 5 }, createdAt: '2026-12-19T09:05:05Z', toolCall: { name: 'ask_question', id: 'q2' } } };

  const ask1El = new ui.El('div', { 'data-step-index': '3', 'data-testid': 'ask-question-card' });
  const ask2El = new ui.El('div', { 'data-step-index': '5', 'data-testid': 'ask-question-card' });
  ui.list.prepend(ask1El);
  props.container.steps = [userStep, read1, ask1Done, read2];
  ui.flush();

  assert.ok(ui.list.hasAttribute('data-ag-turn-has-anchor'));
  assert.ok(ask1El.hasAttribute('data-ag-turn-activity-prose'));
  assert.equal(ui.summary().children[1].textContent, '10秒', 'timer locks to phase resume start instead of 310s turn start');

  // When entering waiting on ask2, anchor remains locked and step-plan stays visible.
  ui.list.append(ask2El);
  props.container.steps = [userStep, read1, ask1Done, read2, ask2Wait];
  ui.flush();

  assert.ok(ui.list.hasAttribute('data-ag-turn-has-anchor'));
  assert.ok(ask1El.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(ask2El.hasAttribute('data-ag-turn-activity-prose'));
  assert.ok(!ui.plan.hasAttribute(folded), 'step-plan stays visible while awaiting user input');
  assert.equal(ui.summary().getAttribute('data-ag-turn-waiting'), '1');
  ui.cleanup();
});

test('settled prior worked-for-collapsible folds cleanly while turn is still running', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const oldRead = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 }, toolCall: { name: 'read_file', id: 'r-old', argumentsJson: JSON.stringify({ Path: 'old.js' }) } } };
  const activeEdit = { step: { case: 'generic' }, status: 2, metadata: { sourceTrajectoryStepInfo: { stepIndex: 6 }, toolCall: { name: 'edit_file', id: 'e-live', argumentsJson: JSON.stringify({ TargetFile: 'AndroidManifest.xml' }) } } };
  props.container.steps = [userStep, oldRead, activeEdit];

  const oldShell = new ui.El('div', { class: 'relative' });
  const oldBtn = new ui.El('button', { 'data-testid': 'worked-for-collapsible', 'aria-expanded': 'false' });
  oldBtn.textContent = '已工作 44秒';
  oldBtn.__reactFiber$fixture = {
    memoizedProps: {
      dataTestId: 'worked-for-collapsible',
      isActive: false,
      triggerVisible: true,
      children: { props: { node: { groups: [
        { type: 'stepPlan' },
        { type: 'thinkingIndicator', stepHasNonThinkingContent: true },
        { type: 'toolGroupCollapsible', steps: [oldRead] },
      ] } } },
    },
  };
  oldShell.append(oldBtn);
  ui.list.prepend(oldShell);
  ui.flush();

  assert.ok(ui.summary());
  assert.ok(oldShell.hasAttribute(folded), 'settled prior worked-for-collapsible must fold instead of rendering alongside the activity bar');
  ui.cleanup();
});

test('collapsed running turn synchronously folds newly inserted non-markdown status nodes before paint', () => {
  const ui = mount({ running: true, withRaf: true });
  const wrapper = new ui.El('div');
  wrapper.textContent = '正在工作...';
  ui.list.append(wrapper);
  ui.observe([{ type: 'childList', target: ui.list, addedNodes: [wrapper], removedNodes: [] }]);
  assert.ok(wrapper.hasAttribute(folded), 'non-markdown pending wrapper folds synchronously before paint');
  ui.cleanup();
});

test('stale worked-for-collapsible isRunning=true settles automatically when steps are done and final reply finished', () => {
  const ui = mount({ running: false });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  // Simulate Antigravity 2.42 leaving a stale isRunning=true on the collapsed worked-for fiber after reply finishes.
  delete props.isRunning;
  const wfFiber = ui.nativeButton.__reactFiber$fixture.memoizedProps;
  wfFiber.isRunning = true;
  ui.flush();

  assert.ok(ui.summary());
  assert.equal(ui.summary().getAttribute('data-ag-turn-running'), '0');
  const mark = ui.summary().querySelector('[data-cds="WorkingMark"]');
  assert.equal(mark?.hidden, true, 'CornerDots must stop and hide when final answer is already done');
  assert.ok(ui.summary().children[0].textContent.includes('已运行 1 条命令'));
  ui.cleanup();
});

test('streaming final answer immediately stops CornerDots and switches bar to settled summary', () => {
  const ui = mount({ running: true, runDone: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const streamReply = {
    step: { case: 'plannerResponse', value: { response: '### 总结\n\n已全部完成。' } },
    status: 8,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 10 } },
  };
  props.container.steps = [...props.container.steps.slice(0, -1), streamReply];
  ui.flush();

  assert.ok(ui.summary());
  assert.equal(ui.summary().getAttribute('data-ag-turn-running'), '0');
  const mark = ui.summary().querySelector('[data-cds="WorkingMark"]');
  assert.equal(mark?.hidden, true, 'CornerDots stops as soon as final answer starts streaming');
  assert.ok(ui.summary().children[0].textContent.includes('已运行 1 条命令'));
  ui.cleanup();
});

test('running intermediate substantive prose inside expanded worked-for-collapsible hides duplicate button and pins above bar', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const oldRead = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 }, toolCall: { name: 'read_file', id: 'r1' } } };
  const listProse = {
    step: { case: 'plannerResponse', value: { response: '现场根因：\n1. 第一个问题。\n2. 第二个问题。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 } },
  };
  const activeEdit = { step: { case: 'generic' }, status: 2, metadata: { sourceTrajectoryStepInfo: { stepIndex: 6 }, toolCall: { name: 'edit_file', id: 'e-live', argumentsJson: JSON.stringify({ TargetFile: 'PenBridgeHook.java' }) } } };
  props.container.steps = [userStep, oldRead, listProse, activeEdit];

  const proseShell = new ui.El('div', { class: 'relative' });
  const proseBtn = new ui.El('button', { 'data-testid': 'worked-for-collapsible', 'aria-expanded': 'true' });
  proseBtn.textContent = '已工作 40秒';
  proseBtn.__reactFiber$fixture = {
    memoizedProps: {
      dataTestId: 'worked-for-collapsible',
      isActive: false,
      triggerVisible: true,
      children: { props: { node: { groups: [{ type: 'step', step: listProse }] } } },
    },
  };
  const proseBody = new ui.El('div', { class: 'bleed-contain' });
  const proseStepEl = new ui.El('div', { 'data-step-index': '3' });
  const md = new ui.El('div', { 'data-markdown-root': '' });
  md.textContent = '现场根因：1. 第一个问题。2. 第二个问题。';
  proseStepEl.append(md);
  proseBody.append(proseStepEl);
  proseShell.append(proseBtn, proseBody);
  ui.list.append(proseShell);
  ui.flush();

  assert.ok(proseBtn.hasAttribute(managed), 'duplicate 已工作 button hides cleanly');
  assert.ok(!proseBody.hasAttribute(folded) && !proseStepEl.hasAttribute(folded), 'substantive intermediate prose stays visible');
  assert.ok(proseShell.hasAttribute('data-ag-turn-activity-prose'), 'intermediate prose pins above bar at order:0');
  assert.ok(!proseShell.hasAttribute('data-ag-turn-activity-detail'), 'intermediate prose is not pushed below bar as detail');
  ui.cleanup();
});

test('settled turn folds worked-for-collapsible containing long bulleted intermediate narration without deadlocking toggle', () => {
  const ui = mount({ running: false });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const oldRead = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 }, toolCall: { name: 'read_file', id: 'r1' } } };
  const longText = `排查分析：\n${'• 原因细节说明非常详细。\n'.repeat(30)}`;
  const longNarration = {
    step: { case: 'plannerResponse', value: { response: longText } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 } },
  };
  const finalReply = {
    step: { case: 'plannerResponse', value: { response: '最终回复在外部。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 } },
  };
  props.container.steps = [userStep, oldRead, longNarration, finalReply];

  const workProps = ui.nativeButton.__reactFiber$fixture.memoizedProps;
  workProps.children.props.node.groups = [
    { type: 'toolGroupCollapsible', steps: [oldRead] },
    { type: 'step', step: longNarration },
  ];
  ui.flush();

  assert.ok(ui.summary());
  assert.ok(ui.shell.hasAttribute(folded), 'settled worked-for-collapsible containing long intermediate prose must fold completely');
  ui.summary().click();
  ui.flush();
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'true');
  ui.summary().click();
  ui.flush();
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'false');
  assert.ok(ui.shell.hasAttribute(folded));
  ui.cleanup();
});

test('bare "正在查看" / "Exploring" placeholders stay quiet while pending and never override thinking', () => {
  const ui = mount({ running: true, nowIso: '2026-12-05T09:00:00Z' });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  props.container.steps = [userStep];
  ui.shell.remove();
  ui.prose.remove();

  const statusEl = new ui.El('div', { 'data-testid': 'ephemeral-tool-status' });
  const statusText = new ui.El('span', { class: 'truncate' });
  statusText.textContent = '正在查看';
  statusEl.append(statusText);
  ui.list.append(statusEl);
  ui.flush();

  assert.equal(ui.summary().getAttribute('data-ag-turn-pending'), '1');
  assert.equal(ui.summary().children[0].textContent, '');
  assert.equal(ui.summary().children[4].hidden, true);

  // Even when a native disclosure button or thinking step appears, "正在查看" / "Exploring" never overrides "思考"
  const nativeBtn = new ui.El('button', { 'data-testid': 'tool-group-collapsible', 'aria-label': '正在查看' });
  nativeBtn.textContent = '正在查看';
  ui.list.append(nativeBtn);
  props.container.steps = [
    userStep,
    { step: { case: 'plannerResponse', value: { thinking: 'checking...' } }, status: 2, metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } } },
  ];
  ui.flush();

  assert.equal(ui.summary().getAttribute('data-ag-turn-pending'), '0');
  assert.equal(ui.summary().children[0].textContent, '思考');
  assert.equal(ui.summary().querySelector('[data-cds="WorkingMark"]').getAttribute('data-ag-dot-state'), 'think');

  // English "Exploring" is also filtered and never cached as a concrete caption
  statusText.textContent = 'Exploring';
  nativeBtn.setAttribute('aria-label', 'Exploring');
  nativeBtn.textContent = 'Exploring';
  ui.flush();
  assert.equal(ui.summary().children[0].textContent, '思考');
  ui.cleanup();
});

test('Antigravity 2.43+ agent-loading inside and outside agent-response folds cleanly and feeds live caption', () => {
  const ui = mount({ running: true, nowIso: '2026-12-05T09:00:00Z' });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  props.container.steps = [userStep];
  // Simulate 2.43+ Fiber without explicit isRunning boolean
  delete props.isRunning;
  props.continuesIntoNextTurn = false;
  ui.shell.remove();
  ui.prose.remove();

  // Sibling agent-loading rendered by Fxd right after agent-response in the turn wrapper
  const siblingLoading = new ui.El('div', { 'data-testid': 'agent-loading' });
  siblingLoading.textContent = '正在处理';
  ui.response.parentElement.append(siblingLoading);
  ui.flush();

  assert.ok(ui.summary(), 'summary bar mounts when sibling agent-loading signals active turn');
  assert.equal(ui.summary().getAttribute('data-ag-turn-pending'), '1');
  assert.equal(ui.summary().children[0].textContent, '');
  assert.ok(siblingLoading.hasAttribute(folded), 'sibling agent-loading "正在处理" must be folded');

  // "正在操作" and "正在探索" also stay folded and generic
  siblingLoading.textContent = '正在操作';
  ui.flush();
  assert.equal(ui.summary().getAttribute('data-ag-turn-pending'), '1');
  assert.ok(siblingLoading.hasAttribute(folded));

  siblingLoading.textContent = '正在探索';
  ui.flush();
  assert.equal(ui.summary().getAttribute('data-ag-turn-pending'), '1');
  assert.ok(siblingLoading.hasAttribute(folded));

  // Concrete text inside agent-loading (e.g. compacting or focus status) surfaces in our bar while staying folded
  siblingLoading.textContent = '正在压缩';
  ui.flush();
  assert.equal(ui.summary().getAttribute('data-ag-turn-pending'), '0');
  assert.equal(ui.summary().children[0].textContent, '正在压缩');
  assert.ok(siblingLoading.hasAttribute(folded));

  // Inline agent-loading inside agent-response also folds cleanly
  const inlineLoading = new ui.El('div', { 'data-testid': 'agent-loading' });
  inlineLoading.textContent = '正在运行命令';
  ui.list.append(inlineLoading);
  ui.flush();
  assert.ok(inlineLoading.hasAttribute(folded));
  ui.cleanup();
});

test('settled worked-for-collapsible without userInput (startIndex null) folds substantive intermediate prose', () => {
  const ui = mount({ running: false });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const oldCmd = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 210 }, toolCall: { name: 'run_command', id: 'c1' } } };
  const midProse = {
    step: { case: 'plannerResponse', value: { response: '阶段分析说明：'.repeat(60) } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 230 } },
  };
  const finalReply = {
    step: { case: 'plannerResponse', value: { response: '最终完成总结。' } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 258 } },
  };
  // Antigravity 2.43+ can omit userInput from container.steps so startIndex === null
  props.container.steps = [oldCmd, midProse, finalReply];

  const workProps = ui.nativeButton.__reactFiber$fixture.memoizedProps;
  workProps.children.props.node.groups = [
    { type: 'toolGroupCollapsible', steps: [oldCmd] },
    { type: 'step', step: midProse },
    { type: 'progressUpdatesCollapsible', items: [{ step: midProse }] },
  ];
  ui.flush();

  assert.ok(ui.summary());
  assert.ok(ui.shell.hasAttribute(folded), 'settled worked-for-collapsible with startIndex=null must fold cleanly');
  ui.cleanup();
});

test('tool-group-collapsible containing silent plannerResponse with toolCalls folds cleanly', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const cmd1 = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 }, toolCall: { name: 'run_command', id: 'c1' } } };
  const silentPlanner = {
    step: { case: 'plannerResponse', value: { toolCalls: [{ name: 'read_file' }] } },
    status: 3,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 } },
  };
  const read1 = { step: { case: 'generic' }, status: 2, metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 }, toolCall: { name: 'read_file', id: 'r1' } } };
  props.container.steps = [userStep, cmd1, silentPlanner, read1];

  const toolShell = new ui.El('div', { class: 'relative' });
  const toolBtn = new ui.El('button', { 'data-testid': 'tool-group-collapsible', 'aria-expanded': 'false' });
  toolBtn.textContent = '已查看文件、已运行命令';
  toolBtn.__reactFiber$fixture = {
    memoizedProps: { dataTestId: 'tool-group-collapsible', isActive: false, triggerVisible: true },
    return: {
      memoizedProps: { steps: [cmd1, silentPlanner, read1], isRunning: true },
    },
  };
  toolShell.append(toolBtn);
  ui.list.append(toolShell);
  ui.flush();

  assert.ok(toolShell.hasAttribute(folded), 'tool-group-collapsible with silent plannerResponse must fold cleanly');
  ui.cleanup();
});

test('tool-group-collapsible containing manage_task or systemMessage folds cleanly without leaking English summary', () => {
  const ui = mount({ running: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const userStep = props.container.steps[0];
  const cmd1 = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 }, toolCall: { name: 'run_command', id: 'c1' } } };
  const read1 = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 }, toolCall: { name: 'read_file', id: 'r1' } } };
  const manageTask = { step: { case: 'generic' }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 }, toolCall: { name: 'manage_task', id: 'm1' } } };
  const sysMsg = { step: { case: 'systemMessage' }, type: 101, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 5 } } };
  const activeRun = { step: { case: 'generic' }, status: 2, metadata: { sourceTrajectoryStepInfo: { stepIndex: 6 }, toolCall: { name: 'run_command', id: 'c2' } } };
  props.container.steps = [userStep, cmd1, read1, manageTask, sysMsg, activeRun];

  const makeToolGroup = (label, steps) => {
    const s = new ui.El('div', { class: 'relative' });
    const b = new ui.El('button', { 'data-testid': 'tool-group-collapsible', 'aria-expanded': 'false' });
    b.textContent = label;
    b.__reactFiber$fixture = {
      memoizedProps: { dataTestId: 'tool-group-collapsible', isActive: false, triggerVisible: true },
      return: { memoizedProps: { steps, isRunning: false } },
    };
    s.append(b);
    return s;
  };

  const g1 = makeToolGroup('Explored file, ran command', [cmd1, read1, manageTask]);
  const g2 = makeToolGroup('Explored file, ran commands', [cmd1, read1, sysMsg]);
  ui.list.append(g1, g2);
  ui.flush();

  assert.ok(g1.hasAttribute(folded), 'tool-group-collapsible with manage_task must fold');
  assert.ok(g2.hasAttribute(folded), 'tool-group-collapsible with systemMessage must fold');
  ui.cleanup();
});

test('streaming prose followed by a tool keeps the plan, disclosure and bar until native completion', () => {
  const ui = mount({ runDone: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const steps = props.container.steps;
  const tail = steps.at(-1);
  tail.status = 8;
  tail.step.value = { thinking: 'planning' };
  ui.flush();
  ui.summary().click();
  const bar = ui.bar();
  const assertOpen = () => {
    assert.equal(ui.bar(), bar);
    assert.equal(ui.summary().getAttribute('aria-expanded'), 'true');
    assert.equal(ui.plan.hasAttribute(folded), false);
    assert.equal(ui.nativeClicks(), 0);
  };
  assertOpen();
  tail.step.value.response = '我先看一下。';
  ui.flush();
  assertOpen();
  assert.equal(ui.summary().getAttribute('data-ag-turn-running'), '0');
  tail.step.value.toolCalls = [{ name: 'read_file' }];
  ui.flush();
  assertOpen();
  assert.equal(ui.summary().getAttribute('data-ag-turn-running'), '1');
  tail.status = 3;
  steps.push({ status: 2, step: { case: 'generic' },
    metadata: { toolCall: { name: 'read_file', id: 'again' }, sourceTrajectoryStepInfo: { stepIndex: 5 } } });
  ui.flush();
  assertOpen();
  steps.at(-1).status = 3;
  steps.push({ status: 3, step: { case: 'plannerResponse', value: { response: '完成。' } },
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 6 } } });
  props.isRunning = false;
  ui.flush();
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'false');
  assert.ok(ui.plan.hasAttribute(folded));
  ui.cleanup();
});

test('native cascade events outrank stale steps and clocks only update elapsed text', () => {
  const ui = mount();
  const f = ui.response.__reactFiber$fixture;
  delete f.memoizedProps.isRunning;
  const steps = f.memoizedProps.container.steps;
  const state = { steps, status: 2, trajectoryLength: steps.length };
  let reads = 0;
  const listeners = new Set();
  const value = {
    getState() { reads++; return state; },
    onDidChange(cb) { listeners.add(cb); return { dispose: () => listeners.delete(cb) }; },
  };
  f.return = { memoizedProps: { status: 1 }, return: { memoizedProps: { value } } };
  const emit = () => { for (const cb of listeners) cb(state); ui.flush([]); };
  ui.flush();
  assert.equal(listeners.size, 1);
  const initialReads = reads;
  ui.env.Date.now = () => Date.parse('2026-12-05T09:00:20Z');
  ui.tick();
  assert.equal(ui.summary().children[1].textContent, '20秒');
  assert.equal(reads, initialReads);
  state.status = 1;
  steps[1].status = 9;
  emit();
  assert.equal(ui.summary().getAttribute('data-ag-turn-waiting'), '1');
  steps[1].status = 2;
  emit();
  assert.equal(ui.summary().getAttribute('data-ag-turn-running'), '0');
  state.status = 2;
  emit();
  assert.equal(ui.summary().getAttribute('data-ag-turn-running'), '1');
  for (const status of [3, 4]) {
    state.status = status;
    emit();
    assert.equal(ui.summary(), null);
    assert.equal(ui.shell.hasAttribute(folded), false);
  }
  state.status = 1;
  emit();
  assert.ok(ui.summary());
  f.memoizedProps.container.isLatest = false;
  steps[1].status = 9;
  emit();
  assert.equal(ui.summary().getAttribute('data-ag-turn-waiting'), '0');
  assert.equal(listeners.size, 0);
  f.memoizedProps.container.isLatest = true;
  ui.flush();
  assert.equal(listeners.size, 1);
  ui.cleanup();
  assert.equal(listeners.size, 0);
});

test('a normal refresh never reopens a native disclosure closed by React', () => {
  const ui = mount({ running: false });
  ui.summary().click();
  ui.flush();
  assert.equal(ui.nativeClicks(), 1);
  ui.nativeButton.setAttribute('aria-expanded', 'false');
  ui.body.remove();
  ui.flush();
  assert.equal(ui.nativeClicks(), 1);
  ui.cleanup();
});

test('unrelated text equal to a focus caption remains visible', () => {
  const ui = mount({ phases: ['运行检查'] });
  const leaf = new ui.El('span');
  leaf.textContent = '运行检查';
  ui.list.append(leaf);
  ui.flush();
  assert.equal(leaf.hasAttribute(folded), false);
  ui.cleanup();
});

test('the response can still point to the previous Fiber after a React commit', () => {
  const ui = mount();
  const old = ui.response.__reactFiber$fixture;
  const current = { memoizedProps: { ...old.memoizedProps, isRunning: false, container: {
    ...old.memoizedProps.container, isLatest: false,
  } } };
  const root = { stateNode: { current } };
  root.alternate = current;
  old.return = root;
  old.alternate = current;
  ui.flush();
  assert.equal(ui.summary().getAttribute('data-ag-turn-running'), '0');
  ui.cleanup();
});

test('a nested read-only answer separates prior work from the new plan and preserves native content', () => {
  const ui = mount();
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const [user, cmd, read, reply] = props.container.steps;
  const info = stepIndex => ({ sourceTrajectoryStepInfo: { stepIndex } });
  const question = { step: { case: 'generic' }, status: 3,
    metadata: { ...info(6), toolCall: { name: 'default_api:ask_question' } } };
  const resumed = { status: 2, step: { case: 'generic' },
    metadata: { ...info(7), createdAt: '2026-12-05T09:00:16Z', toolCall: { name: 'grep_search', id: 'new' } } };
  cmd.status = 3;
  const stepRow = index => new ui.El('div', { 'data-step-index': String(index) });
  const old = stepRow(2), explanation = stepRow(4), row = stepRow(6), current = stepRow(7);
  const wrapper = new ui.El('div'), card = new ui.El('div'), list = new ui.El('div');
  const entry = new ui.El('div', { 'data-testid': 'ask-question-entry-readonly' });
  const answer = new ui.El('div');
  answer.textContent = '切换到新域名';
  entry.append(new ui.El('div'), answer);
  list.append(entry);
  card.append(new ui.El('div'), list);
  row.append(card);
  wrapper.append(explanation, row);
  ui.shell.remove();
  ui.prose.remove();
  ui.list.append(old, wrapper, current);
  props.container.steps = [user, cmd, read, reply, question, resumed];
  ui.flush();
  const toggle = row.querySelector('[data-ag-turn-history-toggle="answer"]');
  assert.ok(toggle.textContent.includes('切换到新域名'));
  assert.ok(wrapper.hasAttribute('data-ag-turn-history'));
  assert.ok(old.hasAttribute('data-ag-turn-history-fold'));
  assert.ok(card.hasAttribute('data-ag-turn-history-fold'));
  assert.equal(ui.summary().children[1].textContent, '3秒');
  assert.ok(!ui.plan.hasAttribute('data-ag-turn-history'));
  assert.equal(ui.plan.hasAttribute(folded), false);
  toggle.click();
  ui.flush();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(card.hasAttribute('data-ag-turn-history-fold'), false);
  assert.equal(card.parentElement, row);
  ui.summary().click();
  assert.equal(old.hasAttribute('data-ag-turn-history-fold'), true);
  assert.equal(current.hasAttribute(marked), true);
  resumed.status = 3;
  props.isRunning = false;
  props.container.steps.push({ ...reply, metadata: info(8) });
  ui.list.append(stepRow(8));
  ui.flush();
  assert.ok(ui.summary().children[0].textContent.includes('搜索'));
  assert.ok(!ui.summary().children[0].textContent.includes('运行'));
  assert.ok(ui.plan.hasAttribute(folded));
  assert.ok(wrapper.hasAttribute('data-ag-turn-history'));
  ui.cleanup();
  assert.equal(old.hasAttribute('data-ag-turn-history-fold'), false);
  assert.equal(toggle.isConnected, false);
  assert.equal(wrapper.hasAttribute('data-ag-turn-history'), false);
});

test('waiting prompt follows the explanation without duplicate wait text and becomes history on reply', () => {
  const ui = mount({ runDone: true });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const ask = { step: { case: 'askQuestion' }, status: 9,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 5 } } };
  const row = new ui.El('div', { 'data-step-index': '5', 'data-testid': 'ask-question-card' });
  const input = new ui.El('input');
  row.append(input);
  props.container.steps.push(ask);
  ui.list.append(row);
  ui.flush();
  assert.equal(ui.summary().getAttribute('data-ag-turn-waiting'), '1');
  assert.equal(ui.summary().children[1].textContent, '');
  assert.ok(!ui.summary().children[0].textContent.includes('等待输入'));
  assert.ok(row.hasAttribute('data-ag-turn-prompt'));
  assert.ok(!row.hasAttribute(folded) && !row.hasAttribute('data-ag-turn-history-fold'));
  assert.ok(!ui.prose.hasAttribute(folded));
  ask.status = 3;
  ui.flush();
  assert.ok(row.hasAttribute('data-ag-turn-history'));
  assert.equal(ui.summary().children[1].textContent, '', 'waiting time must not leak into the new segment');
  assert.equal(ui.summary().getAttribute('data-ag-turn-pending'), '1');
  assert.ok(!row.hasAttribute('data-ag-turn-prompt'));
  assert.ok(!ui.plan.hasAttribute(folded));
  ui.cleanup();
});

test('one pre-question summary covers three thinking rows and two collapsed groups with no mounted tools', () => {
  const ui = mount({ running: false });
  const props = ui.response.__reactFiber$fixture.memoizedProps;
  const [user, cmd] = props.container.steps;
  const info = stepIndex => ({ sourceTrajectoryStepInfo: { stepIndex } });
  const planner = (index, response) => ({
    step: { case: 'plannerResponse', value: { thinking: 'checking', response } },
    metadata: info(index), status: 3,
  });
  const command = index => ({ ...cmd, metadata: { ...info(index), toolCall: { name: 'run_command', id: 'cmd-' + index } } });
  const ask = index => ({ metadata: info(index), status: 3, step: { case: 'askQuestion' } });
  const makeRow = (index, testId) => new ui.El('div', { 'data-step-index': String(index), ...(testId ? { 'data-testid': testId } : {}) });
  const makeProse = (index, seconds) => {
    const row = makeRow(index);
    const thinking = new ui.El('div', { class: 'relative' });
    const btn = new ui.El('button', { 'data-testid': 'thinking-collapsible-trigger', 'aria-expanded': 'false' });
    btn.textContent = '思考了 ' + seconds + ' 秒';
    const text = new ui.El('div', { 'data-markdown-root': '1' });
    text.textContent = 'Step ' + index;
    thinking.append(btn);
    row.append(thinking, text);
    return { row, thinking, text };
  };
  const start = makeProse(2, 19), mid = makeProse(4, 9), end = makeProse(6, 11);
  const cmd1 = command(3), cmd2 = command(5);
  ui.nativeButton.__reactFiber$fixture.memoizedProps.children.props.node.groups = [
    { type: 'toolGroupCollapsible', steps: [cmd1] }
  ];
  const shell2 = new ui.El('div', { class: 'relative' });
  const native2 = new ui.El('button', { 'data-testid': 'tool-group-collapsible', 'aria-expanded': 'false' });
  native2.textContent = 'Ran commands';
  native2.__reactFiber$fixture = { memoizedProps: { dataTestId: 'tool-group-collapsible', isActive: false, isRunning: false, steps: [cmd2] } };
  shell2.append(native2);
  ui.prose.remove();
  const q1 = makeRow(7, 'ask-question-card'), active = makeRow(8);
  ui.list.append(start.row, ui.shell, mid.row, shell2, end.row, q1, active);
  props.container.steps = [user, planner(2, '我先检查。'), cmd1, planner(4, '再检查一次。'), cmd2,
    planner(6, '请问选哪一种？'), ask(7), { ...command(8), status: 2 }];
  props.isRunning = true;
  ui.flush();
  const selector = '[data-ag-turn-history-toggle="activity"]';
  const history = ui.list.querySelector(selector);
  const hidden = 'data-ag-turn-history-fold';
  assert.equal(ui.list.querySelectorAll(selector).length, 1);
  assert.equal(history.children[0].textContent, '已运行 2 条命令');
  assert.equal(history.nextElementSibling, start.row);
  const details = [start.row, ui.shell, mid.row, shell2, end.thinking];
  assert.ok(details.every(node => node.hasAttribute(hidden)));
  assert.ok([end.row, end.text, q1, ui.plan, active].every(node => !node.hasAttribute(hidden)));
  assert.equal(ui.summary().getAttribute('data-ag-turn-running'), '1');
  history.click();
  ui.flush();
  assert.ok(details.every(node => !node.hasAttribute(hidden)));
  assert.equal(ui.nativeClicks(), 0);
  assert.equal(ui.summary().getAttribute('aria-expanded'), 'false');
  history.click();
  props.container.steps.at(-1).status = 3;
  props.container.steps.push(planner(9, '还要继续吗？'), ask(10), { ...command(11), status: 2 });
  ui.list.append(makeRow(9), makeRow(10, 'ask-question-card'), makeRow(11));
  ui.flush();
  const summaries = ui.list.querySelectorAll(selector);
  assert.equal(summaries.length, 2);
  assert.equal(summaries[1].children[0].textContent, '已运行 1 条命令');
  summaries[1].click();
  assert.ok(!active.hasAttribute(hidden));
  assert.ok(details.every(node => node.hasAttribute(hidden)));
  ui.cleanup();
  assert.ok(details.every(node => !node.hasAttribute(hidden)));
  assert.equal(ui.list.querySelectorAll(selector).length, 0);
});
