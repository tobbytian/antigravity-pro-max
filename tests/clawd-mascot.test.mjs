import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../modules/clawd-mascot/clawd-mascot.js', import.meta.url), 'utf8');

function mountMascot({ motion, reduced = true, enabled = true, setupDom } = {}) {
  let now = 0;
  let timerId = 0;
  let sync;
  const timers = new Map();
  const playbacks = [];
  const docListeners = new Map();
  class Element {
    children = [];
    attributes = new Map();
    events = new Map();
    style = { setProperty() {} };
    hidden = false;
    isConnected = true;
    textContent = '';
    className = '';
    rect = { left: 0, width: 48, height: 24 };
    constructor(tag = 'div', attrs = {}) {
      this.tagName = tag.toUpperCase();
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'textContent') this.textContent = v;
        else if (k === 'className') this.className = v;
        else if (k === 'hidden') this.hidden = v;
        else if (k === 'rect') this.rect = v;
        else if (k.startsWith('__reactFiber$')) this[k] = v;
        else this.attributes.set(k, String(v));
      }
    }
    appendChild(child) {
      this.children.push(child);
      child.parentElement = this;
      return child;
    }
    setAttribute(key, value) { this.attributes.set(key, String(value)); }
    getAttribute(key) { return this.attributes.has(key) ? this.attributes.get(key) : null; }
    hasAttribute(key) { return this.attributes.has(key); }
    removeAttribute(key) { this.attributes.delete(key); }
    addEventListener(type, listener) { this.events.set(type, listener); }
    getBoundingClientRect() { return this.rect; }
    contains(target) {
      if (!target) return false;
      if (target === this) return true;
      return this.children.some((c) => c.contains(target));
    }
    matches(selector) {
      return String(selector).split(',').some((raw) => {
        const s = raw.trim();
        if (!s) return false;
        if (s.startsWith('.')) return this.className.split(/\s+/).includes(s.slice(1));
        if (/^[a-z]+$/i.test(s)) return this.tagName === s.toUpperCase();
        const mExact = s.match(/^(?:[a-z]+)?\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
        if (mExact) return this.getAttribute(mExact[1]) === mExact[2];
        const mSub = s.match(/^(?:[a-z]+)?\[([a-zA-Z0-9_-]+)\*="([^"]*)"(?:\s*i)?\]$/);
        if (mSub) return String(this.getAttribute(mSub[1]) || '').toLowerCase().includes(mSub[2].toLowerCase());
        const mHas = s.match(/^(?:[a-z]+)?\[([a-zA-Z0-9_-]+)\]$/);
        if (mHas) return this.hasAttribute(mHas[1]);
        return false;
      });
    }
    closest(selector) {
      for (let cur = this; cur; cur = cur.parentElement) {
        if (cur.matches(selector)) return cur;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    animate(frames, options) {
      playbacks.push({ frames, options });
      return { cancel() {}, finished: new Promise(() => {}) };
    }
  }
  const inputBox = new Element('div', { 'data-testid': 'agent-input-box' });
  const card = new Element('div', { className: 'surface-composer' });
  const composerInput = new Element('textarea');
  card.appendChild(composerInput);
  inputBox.appendChild(card);
  const convView = new Element('div', { 'data-testid': 'conversation-view', 'data-cascade-id': 'conv-1' });
  const domRoot = new Element('div');
  domRoot.appendChild(convView);
  domRoot.appendChild(inputBox);
  if (typeof setupDom === 'function') setupDom({ Element, domRoot, convView, inputBox, card, composerInput });

  const ctx = { modules: { clawdMascot: enabled, clawdMascotMotion: motion } };
  const env = {
    ctx,
    Node: Element,
    document: {
      hidden: false,
      querySelector: (selector) => domRoot.querySelector(selector),
      querySelectorAll: (selector) => domRoot.querySelectorAll(selector),
      createElement: (tag) => new Element(tag),
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        docListeners.get(type)?.delete(fn);
      },
    },
    Date: { now: () => now },
    Math: Object.assign(Object.create(Math), { random: () => 0 }),
    location: { protocol: 'vscode-file:', pathname: '/c/conv-1', hash: '' },
    matchMedia: () => ({ matches: reduced }),
    setInterval: (fn) => { sync = fn; },
    clearInterval: () => {},
    setTimeout: (fn, delay) => timers.set(++timerId, { fn, at: now + delay }) && timerId,
    clearTimeout: (id) => timers.delete(id),
  };
  env.window = env.top = env;
  runInNewContext(source, env);

  const root = card.children.find((c) => c.className === 'ag-cs-crab');
  return {
    root,
    card,
    inputBox,
    convView,
    composerInput,
    Element,
    playbacks,
    key: () => root.attributes.get('data-animation'),
    strip: root?.children[0].children[0],
    still(key) {
      const { CRAB_SHEETS, CRAB_GUTTER } = env.__agCsCrabAssets;
      const sheet = CRAB_SHEETS[key];
      return env.__agCsMascotCore.frameOffset(sheet, sheet.still, CRAB_GUTTER);
    },
    core: env.__agCsMascotCore,
    setMetrics(metrics) {
      ctx.metrics = metrics;
      sync();
    },
    tick() {
      sync();
    },
    dispatchDoc(type, ev) {
      for (const fn of docListeners.get(type) || []) fn(ev);
    },
    advance(ms) {
      const end = now + ms;
      for (let i = 0; i < 100; i++) {
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) {
          now = end;
          return;
        }
        const [id, timer] = next;
        now = timer.at;
        timers.delete(id);
        timer.fn();
      }
      assert.fail('Mascot timers did not settle');
    },
    pointer(type, x) {
      root.children[1].events.get(type)({ button: 0, pointerId: 1, clientX: x, clientY: 15 });
    },
  };
}

test('follow system holds a still frame and skips the idle extra when motion is reduced', () => {
  for (const motion of [undefined, 'system', 'unknown']) {
    const pet = mountMascot({ motion });
    assert.equal(pet.key(), 'idle');
    assert.equal(pet.strip.style.transform, pet.still('idle'));
    assert.equal(pet.playbacks.length, 0);
    pet.advance(20_000);
    assert.equal(pet.key(), 'idle');
    pet.advance(40_000);
    assert.equal(pet.key(), 'sleeping');
    assert.equal(pet.playbacks.length, 0);
  }
});

test('always animate overrides reduced motion; follow system loops when motion is allowed', () => {
  for (const pet of [mountMascot({ motion: 'always' }), mountMascot({ motion: 'system', reduced: false })]) {
    assert.equal(pet.key(), 'idle');
    assert.equal(pet.playbacks.at(-1).options.iterations, Infinity);
    pet.advance(20_000);
    assert.equal(pet.key(), 'idle-look');
    assert.equal(pet.playbacks.at(-1).options.iterations, 1);
    pet.advance(2_480);
    assert.equal(pet.key(), 'idle');
    assert.equal(pet.playbacks.at(-1).options.iterations, Infinity);
  }
});

test('gentle mode shows each new state once, settles on its pose, and keeps idle extras', () => {
  const pet = mountMascot({ motion: 'gentle' });
  pet.setMetrics({ streaming: true, ttftMs: 0 });
  assert.equal(pet.key(), 'thinking');
  const thinking = pet.playbacks.at(-1);
  assert.equal(thinking.options.iterations, 1);
  assert.equal(thinking.options.fill, 'forwards');
  assert.equal(thinking.frames.at(-1).transform, pet.still('thinking'));
  const playbackCount = pet.playbacks.length;
  pet.advance(10_000);
  pet.setMetrics({ streaming: true, ttftMs: 0 });
  assert.equal(pet.key(), 'thinking');
  assert.equal(pet.playbacks.length, playbackCount);
  pet.setMetrics({ streaming: true });
  assert.equal(pet.key(), 'typing');
  assert.equal(pet.playbacks.at(-1).options.iterations, 1);

  const idlePet = mountMascot({ motion: 'gentle' });
  idlePet.advance(20_000);
  assert.equal(idlePet.key(), 'idle-look');
  assert.equal(idlePet.playbacks.at(-1).options.iterations, 1);
  idlePet.advance(40_000);
  assert.equal(idlePet.key(), 'sleeping');
  assert.equal(idlePet.playbacks.at(-1).options.iterations, 1);
  assert.equal(idlePet.playbacks.at(-1).frames.at(-1).transform, idlePet.still('sleeping'));
});

test('gentle mode still plays pointer reactions and does not override the pet power switch', () => {
  assert.equal(mountMascot({ motion: 'gentle', enabled: false }).root, undefined);
  const pet = mountMascot({ motion: 'gentle' });
  pet.pointer('pointerdown', 5);
  pet.pointer('pointerup', 5);
  assert.equal(pet.key(), 'poke-left');
  assert.equal(pet.playbacks.at(-1).options.iterations, 1);
  pet.pointer('pointerdown', 5);
  pet.pointer('pointermove', 10);
  assert.equal(pet.key(), 'drag');
  assert.equal(pet.playbacks.at(-1).options.iterations, Infinity);
  pet.pointer('pointerup', 10);
  assert.equal(pet.key(), 'idle');
  assert.equal(pet.playbacks.at(-1).options.iterations, 1);
});

test('priority order ensures conducting, building, thinking, notification, compacting, and error are never masked by typing', () => {
  const { core } = mountMascot({ motion: 'gentle' });
  assert.equal(core.levelFromActiveInfo({ isRunning: true, isVoiceActive: true }).state, 'typing');
  assert.equal(core.levelFromActiveInfo({ isVoiceActive: true }).state, 'music');
  assert.equal(core.levelFromActiveInfo({ isRunning: true, isThinking: true }).state, 'thinking');
  assert.equal(core.levelFromActiveInfo({ isRunning: true, isBuilding: true, isThinking: true }).state, 'building');
  assert.equal(core.levelFromActiveInfo({ isRunning: true, hasBackgroundTasks: true }).state, 'building');
  assert.equal(core.levelFromActiveInfo({ isRunning: true, isBuilding: true, isConducting: true }).state, 'conducting');
  assert.equal(core.levelFromActiveInfo({ isRunning: true, isConducting: true, isCompacting: true }).state, 'compacting');
  assert.equal(core.levelFromActiveInfo({ isRunning: true, isCompacting: true, needsAttention: true }).state, 'notification');
  assert.equal(core.levelFromActiveInfo({ isRunning: true, needsAttention: true, hasError: true }).state, 'error');
});

test('inspects React fiber turn steps for thinking, building, conducting, typing, notification, and normal completion happy', () => {
  let userProps;
  let replyProps;
  const pet = mountMascot({
    motion: 'gentle',
    setupDom({ Element, convView }) {
      userProps = {
        userStep: { metadata: { createdAt: { seconds: 1, nanos: 0 } } },
      };
      replyProps = {
        isRunning: false,
        continuesIntoNextTurn: false,
        container: { isLatest: true, steps: [] },
      };
      convView.appendChild(new Element('div', { 'data-testid': 'user-input-step', __reactFiber$t: { memoizedProps: userProps } }));
      convView.appendChild(new Element('div', { 'data-testid': 'agent-response', __reactFiber$t: { memoizedProps: replyProps } }));
    },
  });

  assert.equal(pet.key(), 'idle');

  // Start running: reading a file -> thinking
  pet.advance(1000);
  replyProps.isRunning = true;
  replyProps.container.steps = [
    { type: 14, metadata: { createdAt: { seconds: 1, nanos: 0 } } },
    { status: 2, metadata: { toolCall: { name: 'read_file' } } },
  ];
  pet.tick();
  assert.equal(pet.key(), 'thinking');

  // Running a command -> building
  pet.advance(1100);
  replyProps.container.steps.push({ status: 2, metadata: { toolCall: { name: 'run_command' } } });
  pet.tick();
  assert.equal(pet.key(), 'building');

  // Invoking subagent -> conducting
  pet.advance(1100);
  replyProps.container.steps.push({ status: 2, metadata: { toolCall: { name: 'invoke_subagent' } } });
  pet.tick();
  assert.equal(pet.key(), 'conducting');

  // Streaming planner response text -> typing
  pet.advance(1100);
  replyProps.container.steps.push({ type: 15, status: 8, plannerResponse: { response: 'Done...' } });
  pet.tick();
  assert.equal(pet.key(), 'typing');

  // Waiting for approval -> notification
  pet.advance(1100);
  replyProps.container.steps.push({ status: 9, metadata: { toolCall: { name: 'ask_question' } } });
  pet.tick();
  assert.equal(pet.key(), 'notification');

  // Complete normally -> happy
  pet.advance(1100);
  replyProps.isRunning = false;
  replyProps.container.steps = [
    { type: 14, metadata: { createdAt: { seconds: 1, nanos: 0 } } },
    { type: 15, status: 3, plannerResponse: { response: 'All done.' }, metadata: { completedAt: { seconds: 5, nanos: 0 } } },
  ];
  pet.tick();
  assert.equal(pet.key(), 'happy');
});

test('does not false-trigger typing or happy from unrelated cancel buttons, user stop clicks, or canceled/error fiber turns', () => {
  const pet = mountMascot({ motion: 'gentle' });
  const attachCancel = new pet.Element('button', { 'aria-label': 'Cancel attachment' });
  const hiddenStop = new pet.Element('button', { 'data-testid': 'input-cancel-button', hidden: true });
  pet.inputBox.appendChild(attachCancel);
  pet.inputBox.appendChild(hiddenStop);

  pet.tick();
  assert.equal(pet.key(), 'idle');

  pet.advance(1500);
  attachCancel.hidden = true;
  pet.tick();
  assert.equal(pet.key(), 'idle');

  // Stop Voice activates music mode, not typing or happy
  const voiceStop = new pet.Element('button', { 'aria-label': 'Stop Voice' });
  pet.inputBox.appendChild(voiceStop);
  pet.tick();
  assert.equal(pet.key(), 'music');
  pet.advance(1500);
  voiceStop.hidden = true;
  pet.tick();
  assert.equal(pet.key(), 'idle');

  // Visible real stop button starts run, but clicking it cancels happy
  const realStop = new pet.Element('button', { 'data-testid': 'input-cancel-button' });
  pet.inputBox.appendChild(realStop);
  pet.tick();
  assert.equal(pet.key(), 'typing');
  pet.advance(1500);
  pet.dispatchDoc('click', { target: realStop });
  realStop.hidden = true;
  pet.tick();
  assert.equal(pet.key(), 'idle');

  // Fiber canceled turn never triggers happy
  const userProps = { userStep: { metadata: { createdAt: { seconds: 1, nanos: 0 } } } };
  const replyProps = {
    isRunning: true,
    continuesIntoNextTurn: false,
    container: { isLatest: true, steps: [{ type: 14, metadata: { createdAt: { seconds: 1, nanos: 0 } } }] },
  };
  pet.convView.appendChild(new pet.Element('div', { 'data-testid': 'user-input-step', __reactFiber$t: { memoizedProps: userProps } }));
  pet.convView.appendChild(new pet.Element('div', { 'data-testid': 'agent-response', __reactFiber$t: { memoizedProps: replyProps } }));
  pet.advance(1100);
  pet.tick();
  assert.equal(pet.key(), 'thinking');

  pet.advance(1500);
  replyProps.isRunning = false;
  replyProps.container.steps.push({ type: 15, status: 6 });
  pet.tick();
  assert.equal(pet.key(), 'idle');

  // Fiber error turn triggers error, not happy
  pet.advance(1100);
  replyProps.isRunning = true;
  replyProps.container.steps = [{ type: 14, metadata: { createdAt: { seconds: 1, nanos: 0 } } }];
  pet.tick();
  pet.advance(1500);
  replyProps.isRunning = false;
  replyProps.container.steps.push({ status: 7, error: { message: 'boom' } });
  pet.tick();
  assert.equal(pet.key(), 'error');
});

test('typing in composer keeps the mascot awake past 60s', () => {
  const pet = mountMascot({ motion: 'gentle' });
  assert.equal(pet.key(), 'idle');
  pet.advance(40_000);
  pet.dispatchDoc('input', { target: pet.composerInput });
  pet.advance(40_000);
  assert.equal(pet.key(), 'idle');
  pet.advance(20_000);
  assert.equal(pet.key(), 'sleeping');
});

test('Ctrl+M audio recording and dictation states trigger music immediately without false typing or happy', () => {
  const pet = mountMascot({ motion: 'gentle' });

  // Screen recording button should NOT trigger music
  const screenRec = new pet.Element('button', { 'aria-label': 'Screen Recording' });
  pet.inputBox.appendChild(screenRec);
  pet.tick();
  assert.equal(pet.key(), 'idle');
  screenRec.hidden = true;

  // Stop Recording / Cancel recording / 停止录制 triggers music and returns to idle without happy
  const stopRec = new pet.Element('button', { 'aria-label': '停止录制' });
  pet.inputBox.appendChild(stopRec);
  pet.dispatchDoc('keydown', { ctrlKey: true, key: 'm' });
  pet.advance(150);
  assert.equal(pet.key(), 'music');

  pet.advance(1500);
  stopRec.hidden = true;
  pet.tick();
  assert.equal(pet.key(), 'idle');

  // aria-pressed="true" mic button triggers music
  const micBtn = new pet.Element('button', { 'aria-label': '录制语音', 'aria-pressed': 'true' });
  pet.inputBox.appendChild(micBtn);
  pet.tick();
  assert.equal(pet.key(), 'music');
  micBtn.hidden = true;
  pet.advance(1500);
  pet.tick();
  assert.equal(pet.key(), 'idle');

  // Transcription finalizing text triggers music
  const statusSpan = new pet.Element('span', { textContent: '正在完成语音转写...' });
  pet.inputBox.appendChild(statusSpan);
  pet.tick();
  assert.equal(pet.key(), 'music');
  statusSpan.hidden = true;
  pet.advance(1500);
  pet.tick();
  assert.equal(pet.key(), 'idle');

  // Opening audio recording during post-turn happy overrides happy immediately with music
  pet.setMetrics({ streaming: true });
  pet.advance(1500);
  pet.setMetrics({ streaming: false });
  assert.equal(pet.key(), 'happy');
  stopRec.hidden = false;
  pet.dispatchDoc('keydown', { ctrlKey: true, key: 'm' });
  pet.advance(150);
  assert.equal(pet.key(), 'music');
});
