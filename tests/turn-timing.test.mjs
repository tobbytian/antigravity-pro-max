import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../modules/shared/native-turn.js', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../modules/turn-timing/turn-timing.js', import.meta.url), 'utf8');

function mount({ isRunning = false, isLatest = true, mountActionRow = true, wrapActionButtons = false } = {}) {
  let clean;
  let observe;
  const timers = new Map();
  let nextTimer = 0;

  class El {
    constructor(tag, attrs = {}, text = '') {
      this.tagName = tag.toUpperCase();
      this.attrs = new Map(Object.entries(attrs));
      this.children = [];
      this.style = {};
      this.classList = new Set((attrs.class || '').split(' ').filter(Boolean));
      this.classList.contains = this.classList.has.bind(this.classList);
      this._text = text;
    }
    nodeType = 1;
    hidden = false;
    parentElement = null;
    get textContent() { return this._text || this.children.map(c => typeof c === 'string' ? c : c.textContent).join(''); }
    set textContent(v) { this._text = String(v); this.children = []; }
    get className() { return [...this.classList].join(' '); }
    set className(v) { this.classList = new Set(String(v).split(' ').filter(Boolean)); this.classList.contains = this.classList.has.bind(this.classList); }
    get nextElementSibling() {
      const s = this.parentElement?.children;
      if (!s) return null;
      const idx = s.indexOf(this);
      return idx >= 0 ? (s[idx + 1] || null) : null;
    }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get isConnected() { return this === root || Boolean(this.parentElement?.isConnected); }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    getClientRects() { return this.hidden || !this.isConnected ? [] : [{}]; }
    remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(c => c !== this); this.parentElement = null; }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') this.children.push(n);
        else { n.remove(); n.parentElement = this; this.children.push(n); }
      }
    }
    after(n) {
      const p = this.parentElement;
      n.remove();
      n.parentElement = p;
      p.children.splice(p.children.indexOf(this) + 1, 0, n);
    }
    replaceChildren(...nodes) {
      for (const c of this.children) if (typeof c !== 'string') c.parentElement = null;
      this.children = [];
      this._text = '';
      this.append(...nodes);
    }
    contains(el) { return el === this || Boolean(el?.parentElement && this.contains(el.parentElement)); }
    simple(selector) {
      const tag = selector.match(/^[a-z]+/)?.[0];
      if (tag && this.tagName.toLowerCase() !== tag) return false;
      for (const [, cls] of selector.matchAll(/\.([\w-]+)/g)) if (!this.classList.has(cls)) return false;
      for (const [, key, op, value] of selector.matchAll(/\[([\w-]+)(?:(=|\*=)"([^"]+)")?\]/g)) {
        const real = this.getAttribute(key);
        if (real == null || op === '=' && real !== value || op === '*=' && !real.includes(value)) return false;
      }
      return true;
    }
    matches(selectors) {
      return selectors.split(',').some(sel => {
        const parts = sel.trim().split(/\s+/);
        if (!this.simple(parts.pop())) return false;
        let p = this.parentElement;
        while (parts.length) {
          const s = parts.pop();
          while (p && !p.simple(s)) p = p.parentElement;
          if (!p) return false;
          p = p.parentElement;
        }
        return true;
      });
    }
    closest(s) { for (let el = this; el; el = el.parentElement) if (el.matches(s)) return el; return null; }
    querySelectorAll(s) {
      return this.children.flatMap(el => typeof el === 'string' ? [] : [...el.matches(s) ? [el] : [], ...el.querySelectorAll(s)]);
    }
    querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
  }

  const root = new El('html');
  const body = new El('body');
  root.append(body);
  const view = new El('section', { 'data-testid': 'conversation-view' });
  const userEl = new El('div', { 'data-testid': 'user-input-step' });
  const userStep = {
    step: { case: 'userInput' },
    metadata: { createdAt: '2026-12-06T01:55:00Z' },
  };
  userEl.__reactFiber$test = { memoizedProps: { userStep } };

  const responseEl = new El('div', { 'data-testid': 'agent-response' });
  const answerStep = {
    step: { case: 'plannerResponse', value: { response: 'Done' } },
    status: 3,
    metadata: { completedAt: '2026-12-06T02:00:19Z' },
  };
  responseEl.__reactFiber$test = {
    memoizedProps: {
      container: { isLatest, steps: [userStep, answerStep] },
      isRunning,
      continuesIntoNextTurn: false,
    },
  };

  const footer = new El('div', { class: 'flex items-center' });
  footer._computedStyle = { display: 'flex', flexDirection: 'row', columnGap: '8px' };
  const btnGroup = wrapActionButtons ? new El('div', { class: 'flex items-center' }) : footer;
  if (wrapActionButtons) btnGroup._computedStyle = { display: 'flex', flexDirection: 'row' };
  for (const label of ['Copy', 'Branch', 'Thumbs up', 'Thumbs down']) {
    const b = new El('button', { 'aria-label': label });
    b.append(new El('svg'));
    btnGroup.append(b);
  }
  const nativeAge = new El('span', {}, '3 分钟前');
  nativeAge._computedStyle = {
    fontFamily: 'Inter, sans-serif',
    fontSize: '12px',
    fontWeight: '400',
    lineHeight: '16px',
    letterSpacing: '0px',
    color: 'rgb(110, 110, 110)',
  };
  if (wrapActionButtons) footer.append(btnGroup, nativeAge);
  else footer.append(nativeAge);

  view.append(userEl, responseEl);
  if (mountActionRow) view.append(footer);
  body.append(view);

  const document = {
    hidden: false,
    documentElement: root,
    body,
    querySelectorAll: s => root.querySelectorAll(s),
    createElement: tag => new El(tag),
    addEventListener() {},
    removeEventListener() {},
  };
  const env = {
    document,
    location: { protocol: 'https:' },
    getComputedStyle: el => el._computedStyle || {},
    ctx: {
      config: { enabled: true, installedLocale: 'zh-CN' },
      modules: { turnTiming: { enabled: true, format: 'MM-DD HH:mm:ss' } },
      onCleanup: f => clean = f,
    },
    MutationObserver: class { constructor(f) { observe = f; } observe() {} disconnect() {} },
    setInterval: () => 1,
    clearInterval() {},
    setTimeout(fn) { timers.set(++nextTimer, fn); return nextTimer; },
    clearTimeout: id => timers.delete(id),
  };
  env.window = env.top = env;
  runInNewContext(source, env);

  return {
    view,
    userEl,
    responseEl,
    footer,
    btnGroup,
    nativeAge,
    flush() {
      observe([{ target: view, addedNodes: [footer], removedNodes: [] }]);
      for (const [id, fn] of timers) { timers.delete(id); fn(); }
    },
    cleanup: () => clean?.(),
  };
}

test('assistant timing waits until native action row mounts and renders inline at the end of that row', () => {
  const ui = mount({ isRunning: false, mountActionRow: false });
  assert.equal(ui.view.querySelector('.ag-turn-timing--inline'), null, 'must not appear before native action row');
  assert.ok(ui.userEl.querySelector('.ag-turn-timing--sent'), 'user sent timestamp still renders');

  ui.view.append(ui.footer);
  ui.flush();

  const inline = ui.footer.querySelector('.ag-turn-timing--inline');
  assert.ok(inline, 'appears once native action row mounts');
  assert.equal(ui.footer.lastElementChild, inline, 'placed at the end of the native action row');
  assert.ok(inline.textContent.includes('用时 5分19秒'));
  assert.ok(!inline.textContent.includes('·'), 'must not include middle dot separator');
  assert.equal(inline.style.fontSize, '12px');
  assert.equal(inline.style.fontWeight, '400');
  assert.equal(inline.style.lineHeight, '16px');
  assert.equal(inline.style.color, 'rgb(110, 110, 110)');
  assert.equal(inline.style.marginInlineStart, '0px');
  assert.equal(inline.style.gap, '8px');

  ui.cleanup();
  assert.equal(ui.view.querySelector('.ag-turn-timing'), null);
});

test('assistant timing appends to outer horizontal flex row when buttons are wrapped separately from native time', () => {
  const ui = mount({ isRunning: false, mountActionRow: true, wrapActionButtons: true });
  const inline = ui.footer.querySelector('.ag-turn-timing--inline');
  assert.ok(inline);
  assert.equal(inline.parentElement, ui.footer);
  assert.equal(ui.footer.lastElementChild, inline);
  assert.equal(ui.btnGroup.querySelector('.ag-turn-timing--inline'), null);
});

test('Antigravity 2.42.0 assistant timing mounts when parent Fiber omits isRunning', () => {
  const ui = mount({ isRunning: false, mountActionRow: true });
  delete ui.view.querySelector('[data-testid="agent-response"]').__reactFiber$test.memoizedProps.isRunning;
  ui.flush();
  const inline = ui.footer.querySelector('.ag-turn-timing--inline');
  assert.ok(inline, 'timing should render even without parent isRunning');
  assert.ok(inline.textContent.includes('用时 5分19秒'));
  ui.cleanup();
});

test('timing follows the native provider even if a previous completion used the same DOM', () => {
  const ui = mount();
  assert.ok(ui.footer.querySelector('.ag-turn-timing--inline'));
  const f = ui.responseEl.__reactFiber$test;
  const steps = f.memoizedProps.container.steps;
  const state = { status: 2, steps, trajectoryLength: steps.length };
  let listener;
  f.return = { memoizedProps: { value: {
    getState: () => state,
    onDidChange(cb) { listener = cb; return { dispose() { listener = null; } }; },
  } } };
  ui.flush();
  assert.equal(ui.footer.querySelector('.ag-turn-timing--inline'), null);
  steps.unshift({ status: 9 });
  steps.push({ type: 141, status: 9 });
  state.status = 1;
  listener();
  ui.flush();
  assert.ok(ui.footer.querySelector('.ag-turn-timing--inline'));
  ui.cleanup();
  assert.equal(listener, null);
});
