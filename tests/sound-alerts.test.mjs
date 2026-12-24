import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../modules/sound-alerts/sound-alerts.js', import.meta.url), 'utf8');

function mountAlerts() {
  let now = 10_000;
  let poll, observe, queries = 0, timers = 0;
  let running = false;
  let userSentAt = now;
  let userRow = null;
  let responseRow = null;
  let approval = false;
  let runningCard = null;
  let conversationId = 'first';
  const frequencies = [];
  const listeners = new Map();
  const fiber = (props) => ({ memoizedProps: props });
  const iso = (ms) => new Date(ms).toISOString();
  const userStep = () => ({ type: 14, metadata: { createdAt: iso(userSentAt) } });
  const attributes = { getAttribute: () => conversationId, closest: () => null };
  const stopButton = { closest: () => stopButton };
  const composer = { closest: () => null, contains: el => el === stopButton, querySelector: () => running ? stopButton : null };
  class Element {
    isConnected = true;
    closest() { return null; }
    getBoundingClientRect() { return { width: 1, height: 1 }; }
  }
  const card = new Element();
  const view = {
    ...attributes,
    children: [],
    querySelectorAll(selector) {
      if (selector === '[data-testid="user-input-step"]') return userRow ? [userRow] : [];
      if (selector === '[data-testid="agent-response"]') return responseRow ? [responseRow] : [];
      return [];
    },
  };
  const env = {
    Date: class extends Date { static now() { return now; } },
    Element,
    location: { protocol: 'vscode-file:', pathname: '/', hash: '' },
    document: {
      hidden: true,
      documentElement: {},
      querySelector() { queries++; return null; },
      querySelectorAll(selector) {
        if (selector === '[data-testid="conversation-view"]') return [view];
        if (selector === '[data-testid="agent-input-box"]') return [composer];
        if (selector === '[data-testid="interaction-takeover-card"]' && approval) return [card];
        if (selector.includes('running-items-card') && runningCard) return [runningCard];
        return [];
      },
    },
    MutationObserver: class { constructor(fn) { observe = fn; } observe() {} disconnect() {} },
    setTimeout: () => ++timers,
    AudioContext: class {
      state = 'running';
      currentTime = 0;
      createOscillator() { return { frequency: { setValueAtTime: n => frequencies.push(n) }, connect() {}, start() {}, stop() {} }; }
      createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: type => listeners.delete(type),
    getComputedStyle: () => ({}),
    hasFocus: () => false,
    setInterval: (fn) => { poll = fn; return 1; },
    clearInterval() {},
  };
  env.window = env.top = env;
  runInNewContext(source, env);
  return {
    frequencies,
    observe, queries: () => queries, timers: () => timers,
    start() {
      userSentAt = now;
      userRow = { ...attributes, __reactFiber$test: fiber({ userStep: userStep() }) };
      running = true;
      poll();
    },
    tick(ms, isRunning = running) {
      now += ms;
      running = isRunning;
      poll();
    },
    reply({ priorSteps = [], status = 3, when = now, omitIsRunning = false } = {}) {
      const props = {
        container: {
          isLatest: true,
          steps: [userStep(), ...priorSteps, {
            type: 15, status, plannerResponse: { response: 'A final reply' }, metadata: { completedAt: iso(when) },
          }],
        },
      };
      if (!omitIsRunning) props.isRunning = false;
      responseRow = {
        ...attributes,
        __reactFiber$test: fiber(props),
      };
    },
    setApproval(value) { approval = value; },
    setRunningCard(text) { runningCard = text ? Object.assign(new Element(), { textContent: text }) : null; },
    stop() { listeners.get('click')({ target: stopButton }); },
    switchConversation() { conversationId = 'other'; },
  };
}

test('settings observer avoids document searches during streaming and detects a new modal', () => {
  const ui = mountAlerts();
  const before = ui.queries();
  const event = matches => ({ type: 'childList', target: { closest: () => null }, addedNodes: [{ nodeType: 1, matches }] });
  ui.observe(Array.from({ length: 100 }, () => event(() => false)));
  assert.equal(ui.queries(), before);
  assert.equal(ui.timers(), 0);
  ui.observe([event(s => s === '.settings-modal-container')]);
  assert.equal(ui.timers(), 1);
});

test('unused historical replies and a reply finishing late trigger no duplicates', () => {
  const alerts = mountAlerts();
  alerts.start();
  alerts.tick(4_000);
  alerts.reply();
  alerts.tick(1, false);
  assert.deepEqual(alerts.frequencies, [523.25, 783.99]);
  alerts.tick(3_000);
  assert.equal(alerts.frequencies.length, 2);
  alerts.start();
  alerts.tick(4_000, false);
  assert.equal(alerts.frequencies.length, 2);
  alerts.reply();
  alerts.tick(800);
  assert.equal(alerts.frequencies.length, 4);
});

test('idle with unknown status, failed or cancelled steps does not play a completion sound', () => {
  for (const status of [undefined, 6, 'CORTEX_STEP_STATUS_ERROR']) {
    const alerts = mountAlerts();
    alerts.start();
    alerts.tick(4_000);
    if (status) alerts.reply({ priorSteps: [{ type: 7, status }] });
    alerts.tick(1, false);
    alerts.tick(4_000);
    assert.deepEqual(alerts.frequencies, []);
  }
});

test('stopping or switching does not announce a run even if a reply is visible', () => {
  for (const action of ['stop', 'switchConversation']) {
    const alerts = mountAlerts();
    alerts.start();
    alerts.tick(4_000);
    alerts[action]();
    alerts.reply();
    alerts.tick(1, false);
    assert.deepEqual(alerts.frequencies, []);
  }
});

test('short runs are silent and approval plays only its own tone', () => {
  const alerts = mountAlerts();
  alerts.start();
  alerts.tick(1_000);
  alerts.reply();
  alerts.tick(1, false);
  alerts.tick(3_000);
  assert.deepEqual(alerts.frequencies, []);
  alerts.start();
  alerts.tick(4_000);
  alerts.setApproval(true);
  alerts.tick(800, false);
  alerts.tick(3_000);
  assert.deepEqual(alerts.frequencies, [659.25, 659.25]);
});

test('Antigravity 2.42.0 running-items-card blocked state triggers approval tone', () => {
  const alerts = mountAlerts();
  alerts.start();
  alerts.tick(4_000);
  alerts.setRunningCard('Waiting for your approval');
  alerts.tick(800, false);
  alerts.tick(3_000);
  assert.deepEqual(alerts.frequencies, [659.25, 659.25]);
});

test('Antigravity 2.42.0 reply without parent isRunning triggers completion sound', () => {
  const alerts = mountAlerts();
  alerts.start();
  alerts.tick(4_000);
  alerts.reply({ omitIsRunning: true });
  alerts.tick(1, false);
  assert.deepEqual(alerts.frequencies, [523.25, 783.99]);
});
