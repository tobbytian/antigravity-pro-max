import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../modules/clawd-mascot/clawd-mascot.js', import.meta.url), 'utf8');

function mountMascot({ motion, reduced = true, enabled = true } = {}) {
  let now = 0;
  let timerId = 0;
  let sync;
  const timers = new Map();
  const playbacks = [];
  class Element {
    children = [];
    attributes = new Map();
    events = new Map();
    style = { setProperty() {} };
    appendChild(child) {
      this.children.push(child);
      child.parentElement = this;
    }
    setAttribute(key, value) { this.attributes.set(key, value); }
    hasAttribute(key) { return this.attributes.has(key); }
    addEventListener(type, listener) { this.events.set(type, listener); }
    getBoundingClientRect() { return { left: 0, width: 48 }; }
    closest() { return null; }
    animate(frames, options) {
      playbacks.push({ frames, options });
      return { cancel() {}, finished: new Promise(() => {}) };
    }
  }
  const card = new Element();
  const ctx = { modules: { clawdMascot: enabled, clawdMascotMotion: motion } };
  const env = {
    ctx,
    document: {
      hidden: false,
      querySelector: () => null,
      querySelectorAll: (selector) => selector === '.surface-composer' ? [card] : [],
      createElement: () => new Element(),
      addEventListener() {},
    },
    Date: { now: () => now },
    Math: Object.assign(Object.create(Math), { random: () => 0 }),
    location: { protocol: 'vscode-file:' },
    matchMedia: () => ({ matches: reduced }),
    setInterval: (fn) => { sync = fn; },
    setTimeout: (fn, delay) => timers.set(++timerId, { fn, at: now + delay }) && timerId,
    clearTimeout: (id) => timers.delete(id),
  };
  env.window = env.top = env;
  runInNewContext(source, env);

  const root = card.children[0];
  return {
    root,
    playbacks,
    key: () => root.attributes.get('data-animation'),
    strip: root?.children[0].children[0],
    still(key) {
      const { CRAB_SHEETS, CRAB_GUTTER } = env.__agCsCrabAssets;
      const sheet = CRAB_SHEETS[key];
      return env.__agCsMascotCore.frameOffset(sheet, sheet.still, CRAB_GUTTER);
    },
    setMetrics(metrics) {
      ctx.metrics = metrics;
      sync();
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
