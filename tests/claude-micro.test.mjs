import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildCustomAssets, MODULE_ORDER, MODULE_REGISTRY, REPO_ROOT } from '../scripts/build-custom.mjs';

const microJs = readFileSync(join(REPO_ROOT, 'modules/claude-micro/claude-micro.js'), 'utf8');
const microCss = readFileSync(join(REPO_ROOT, 'modules/claude-micro/claude-micro.css'), 'utf8');

function createHarness(ctxOverrides = {}) {
  const cleanups = [];
  const docAttrs = new Map();
  const docListeners = new Map();
  const timers = new Map();
  let nextTimer = 0;
  let now = 1_000_000;
  const observers = [];

  class El {
    constructor(tag, attrs = {}) {
      this.tagName = tag.toUpperCase();
      this.attrs = new Map(Object.entries(attrs));
      this.children = [];
      this.parentElement = null;
      this.textContent = '';
      this.disabled = false;
      this.hidden = false;
      this.className = attrs.class || '';
      const cls = new Set(this.className.split(/\s+/).filter(Boolean));
      this.classList = {
        add: (...names) => names.forEach((n) => cls.add(n)),
        remove: (...names) => names.forEach((n) => cls.delete(n)),
        contains: (n) => cls.has(n),
      };
    }
    nodeType = 1;
    get isConnected() { return this === docEl || Boolean(this.parentElement?.isConnected); }
    get nextElementSibling() {
      const sibs = this.parentElement?.children;
      if (!sibs) return null;
      const idx = sibs.indexOf(this);
      return idx >= 0 ? (sibs[idx + 1] || null) : null;
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
    contains(el) { return el === this || Boolean(el?.parentElement && this.contains(el.parentElement)); }
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      }
      this.parentElement = null;
    }
    getClientRects() { return this.hidden ? [] : [{}]; }
    simple(sel) {
      const tag = sel.match(/^[a-z]+/i)?.[0];
      if (tag && this.tagName !== tag.toUpperCase()) return false;
      if (sel.startsWith('.')) {
        const clsName = sel.slice(1);
        return this.classList.contains(clsName) || String(this.className || '').split(/\s+/).includes(clsName);
      }
      for (const [, k, op, v] of sel.matchAll(/\[([\w-]+)(?:(=)"([^"]+)")?\]/g)) {
        const real = this.getAttribute(k);
        if (real == null || (op === '=' && real !== v)) return false;
      }
      return true;
    }
    matches(selectors) {
      return selectors.split(',').some((s) => this.simple(s.trim()));
    }
    closest(sel) {
      for (let el = this; el; el = el.parentElement) {
        if (el.matches(sel)) return el;
      }
      return null;
    }
    querySelectorAll(sel) {
      return this.children.flatMap((c) => [...(c.matches(sel) ? [c] : []), ...c.querySelectorAll(sel)]);
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  }

  const docEl = new El('html');
  docEl.setAttribute = (k, v) => docAttrs.set(k, String(v));
  docEl.getAttribute = (k) => docAttrs.get(k) ?? null;
  docEl.hasAttribute = (k) => docAttrs.has(k);
  docEl.removeAttribute = (k) => docAttrs.delete(k);

  const view = new El('section', { 'data-testid': 'conversation-view', 'data-cascade-id': 'conv-1' });
  const initialUser = new El('div', { 'data-testid': 'user-input-step' });
  const bar = new El('button', { 'data-ag-turn-running': '1' });
  const caption = new El('span', { 'data-ag-turn-caption': '' });
  caption.textContent = '正在读取文件';
  bar.appendChild(caption);
  const response = new El('div', { 'data-testid': 'agent-response' });
  const actionRow = new El('div');
  const copyBtn = new El('button', { 'aria-label': 'Copy response' });
  const likeBtn = new El('button', { 'aria-label': 'Good response' });
  actionRow.appendChild(copyBtn);
  actionRow.appendChild(likeBtn);
  view.appendChild(initialUser);
  view.appendChild(bar);
  view.appendChild(response);
  view.appendChild(actionRow);
  docEl.appendChild(view);

  const document = {
    hidden: false,
    documentElement: docEl,
    querySelectorAll: (sel) => docEl.querySelectorAll(sel),
    createElement: (tag) => new El(tag),
    createElementNS: (_ns, tag) => new El(tag),
    addEventListener: (t, fn, cap) => docListeners.set(cap ? `${t}:capture` : t, fn),
    removeEventListener: (t, _fn, cap) => docListeners.delete(cap ? `${t}:capture` : t),
  };

  const env = {
    document,
    Date: class extends Date { static now() { return now; } },
    MutationObserver: class {
      constructor(cb) { this.cb = cb; this.target = null; observers.push(this); }
      observe(target) { this.target = target; }
      disconnect() { this.target = null; }
    },
    matchMedia: () => ({ matches: false }),
    setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
    ctx: {
      config: { enabled: true, userModules: { claudeMicro: true } },
      modules: { claudeMicro: true },
      onCleanup: (fn) => cleanups.push(fn),
      ...ctxOverrides,
    },
  };
  env.window = env.top = env;
  env.location = { protocol: 'https:' };

  runInNewContext(microJs, env);

  return {
    El, docAttrs, view, initialUser, bar, caption, actionRow, copyBtn, timers,
    advanceTime: (ms) => { now += ms; },
    flushTimers: () => {
      for (const [id, entry] of [...timers]) {
        timers.delete(id);
        entry.fn();
      }
    },
    mutate: (records) => {
      for (const obs of [...observers]) {
        if (!obs.target) continue;
        const matched = records.filter((r) => obs.target.contains?.(r.target) || obs.target === r.target);
        if (matched.length) obs.cb(matched);
      }
    },
    clickCopy: () => docListeners.get('click:capture')?.({ target: copyBtn }),
    cleanup: () => cleanups.forEach((fn) => fn()),
  };
}

test('build-custom registers claude-micro and bundles both JS and CSS', () => {
  assert.ok(MODULE_ORDER.includes('claude-micro'));
  assert.deepEqual(MODULE_REGISTRY['claude-micro'], {
    js: ['modules/claude-micro/claude-micro.js'],
    css: ['modules/claude-micro/claude-micro.css'],
  });
  assert.ok(microCss.includes('--cds-btn-spring'));
  assert.ok(microCss.includes('cds-micro-roll-in'));
  assert.ok(microCss.includes('cds-micro-um-enter'));
  assert.ok(microCss.includes('cds-micro-resolve-square'));
  const res = buildCustomAssets({ modules: ['claude-micro'] });
  assert.deepEqual(res.modules, ['claude-micro']);
  buildCustomAssets({ modules: ['all'] });
});

test('claude-micro honors master disable and granular per-feature flags', () => {
  const disabled = createHarness({ modules: { claudeMicro: false } });
  assert.equal(disabled.docAttrs.size, 0);

  const partial = createHarness({
    config: {
      enabled: true,
      userModules: { claudeMicro: true },
      claudeMicro: { captionRoll: false, buttonSpring: true, userBubbleEnter: false },
    },
  });
  assert.equal(partial.docAttrs.get('data-ag-micro-caption-roll'), undefined);
  assert.equal(partial.docAttrs.get('data-ag-micro-btn-spring'), '1');
  assert.equal(partial.docAttrs.get('data-ag-micro-user-enter'), undefined);
  assert.equal(partial.docAttrs.get('data-ag-micro-chip-enter'), '1');
  assert.equal(partial.docAttrs.get('data-ag-micro-action-reveal'), '1');
  partial.cleanup();
  assert.equal(partial.docAttrs.size, 0);
});

test('caption roll, new user bubble entrance, action bar marking, and copy resolve overlay work and clean up', () => {
  const h = createHarness();
  assert.equal(h.initialUser.hasAttribute('data-cds-um-enter'), false);
  assert.equal(h.actionRow.getAttribute('data-cds-action-row'), '1');
  assert.equal(h.view.getAttribute('data-cds-action-host'), '1');

  // Caption change while running triggers vertical roll immediately (zero-reflow) and clears after timer.
  h.caption.textContent = '正在编辑文件';
  h.mutate([{ type: 'characterData', target: h.caption, addedNodes: [], removedNodes: [] }]);
  assert.equal(h.caption.getAttribute('data-cds-roll-from'), '正在读取文件');
  assert.equal(h.caption.classList.contains('cds-micro-roll'), true);
  h.flushTimers();
  assert.equal(h.caption.classList.contains('cds-micro-roll'), false);
  assert.equal(h.caption.getAttribute('data-cds-roll-from'), null);

  // New user bubble stays static by default (userBubbleEnter is opt-in).
  h.advanceTime(1000);
  const nextUser = new h.El('div', { 'data-testid': 'user-input-step' });
  h.view.appendChild(nextUser);
  h.mutate([{ type: 'childList', target: h.view, addedNodes: [nextUser], removedNodes: [] }]);
  h.flushTimers();
  assert.equal(nextUser.hasAttribute('data-cds-um-enter'), false);
  h.flushTimers();
  assert.equal(nextUser.hasAttribute('data-cds-um-enter'), false);

  // Clicking copy mounts resolve checkmark overlay and clears on cleanup.
  h.clickCopy();
  assert.equal(h.copyBtn.getAttribute('data-cds-resolving'), '1');
  assert.ok(h.copyBtn.querySelector('.cds-micro-resolve-overlay'));

  h.cleanup();
  assert.equal(h.copyBtn.hasAttribute('data-cds-resolving'), false);
  assert.equal(h.copyBtn.querySelector('.cds-micro-resolve-overlay'), null);
  assert.equal(h.actionRow.hasAttribute('data-cds-action-row'), false);
  assert.equal(h.view.hasAttribute('data-cds-action-host'), false);
});

test('main and side conversations animate new user bubbles independently without cross-view suppression', () => {
  const h = createHarness({
    config: {
      enabled: true,
      userModules: { claudeMicro: true },
      claudeMicro: { userBubbleEnter: true },
    },
  });
  const sideView = new h.El('section', { 'data-testid': 'side-question-tab-conversation', 'data-cascade-id': 'side-1' });
  h.view.parentElement.appendChild(sideView);

  h.advanceTime(1000);
  h.mutate([{ type: 'childList', target: h.view.parentElement, addedNodes: [sideView], removedNodes: [] }]);
  h.flushTimers();

  // Adding a new user bubble to main view right after side view mounts still animates main view.
  const mainUser = new h.El('div', { 'data-testid': 'user-input-step' });
  h.view.appendChild(mainUser);
  h.mutate([{ type: 'childList', target: h.view, addedNodes: [mainUser], removedNodes: [] }]);
  h.flushTimers();
  assert.equal(mainUser.getAttribute('data-cds-um-enter'), 'pending');
  h.flushTimers();
  assert.equal(mainUser.getAttribute('data-cds-um-enter'), '1');

  // After side view hydration window passes, side view new user bubble also animates independently.
  h.advanceTime(1000);
  const sideUser = new h.El('div', { 'data-testid': 'user-input-step' });
  sideView.appendChild(sideUser);
  h.mutate([{ type: 'childList', target: sideView, addedNodes: [sideUser], removedNodes: [] }]);
  h.flushTimers();
  assert.equal(sideUser.getAttribute('data-cds-um-enter'), 'pending');
  h.flushTimers();
  assert.equal(sideUser.getAttribute('data-cds-um-enter'), '1');

  h.cleanup();
});

test('sidebar relative timestamps (20h, 3d) are tagged for hiding without touching titles', () => {
  const h = createHarness();
  assert.equal(h.docAttrs.get('data-ag-micro-hide-sidebar-time'), '1');

  const sidebar = new h.El('aside', { 'data-testid': 'conversation-list-sidebar' });
  const row1 = new h.El('div', { 'data-testid': 'conversation-row-sidebar' });
  const title1 = new h.El('span', { class: 'truncate' });
  title1.textContent = '3d';
  const time1 = new h.El('span');
  time1.textContent = '20h';
  row1.appendChild(title1);
  row1.appendChild(time1);

  const row2 = new h.El('div', { 'data-testid': 'conversation-row-sidebar' });
  const title2 = new h.El('span', { class: 'truncate' });
  title2.textContent = '优化侧栏产物图标样式';
  const time2 = new h.El('span');
  time2.textContent = '3d';
  row2.appendChild(title2);
  row2.appendChild(time2);

  sidebar.appendChild(row1);
  sidebar.appendChild(row2);
  h.view.parentElement.appendChild(sidebar);
  h.mutate([{ type: 'childList', target: h.view.parentElement, addedNodes: [sidebar], removedNodes: [] }]);
  h.flushTimers();

  assert.equal(title1.hasAttribute('data-cds-sidebar-time'), false);
  assert.equal(time1.getAttribute('data-cds-sidebar-time'), '1');
  assert.equal(title2.hasAttribute('data-cds-sidebar-time'), false);
  assert.equal(time2.getAttribute('data-cds-sidebar-time'), '1');

  h.cleanup();
  assert.equal(time1.hasAttribute('data-cds-sidebar-time'), false);
  assert.equal(time2.hasAttribute('data-cds-sidebar-time'), false);
});

test('sidebar conversation rows and show-more button flush-align with project header', () => {
  const h = createHarness();
  assert.equal(h.docAttrs.get('data-ag-micro-flush-sidebar'), '1');

  const sidebar = new h.El('aside', { 'data-testid': 'conversation-list-sidebar' });
  const group = new h.El('div', { class: 'project-group' });
  const headerBtn = new h.El('button', { 'data-testid': 'project-header' });
  const listWrap = new h.El('div', { class: 'pl-4' });
  const row = new h.El('div', { 'data-testid': 'conversation-row-sidebar' });
  const footerWrap = new h.El('div', { class: 'pl-4' });
  const showMoreBtn = new h.El('button');
  showMoreBtn.textContent = '查看全部 (25)';

  listWrap.appendChild(row);
  footerWrap.appendChild(showMoreBtn);
  group.appendChild(headerBtn);
  group.appendChild(listWrap);
  group.appendChild(footerWrap);
  sidebar.appendChild(group);
  h.view.parentElement.appendChild(sidebar);
  h.mutate([{ type: 'childList', target: h.view.parentElement, addedNodes: [sidebar], removedNodes: [] }]);

  assert.equal(listWrap.getAttribute('data-cds-sidebar-flush'), '1');
  assert.equal(footerWrap.getAttribute('data-cds-sidebar-flush'), '1');
  assert.equal(row.getAttribute('data-cds-sidebar-flush-row'), '1');
  assert.equal(showMoreBtn.getAttribute('data-cds-sidebar-flush-row'), '1');
  assert.equal(headerBtn.hasAttribute('data-cds-sidebar-flush-row'), false);

  h.cleanup();
  assert.equal(listWrap.hasAttribute('data-cds-sidebar-flush'), false);
  assert.equal(footerWrap.hasAttribute('data-cds-sidebar-flush'), false);
  assert.equal(row.hasAttribute('data-cds-sidebar-flush-row'), false);
  assert.equal(showMoreBtn.hasAttribute('data-cds-sidebar-flush-row'), false);
});
