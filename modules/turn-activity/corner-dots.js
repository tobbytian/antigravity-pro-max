/* __AG_PLUGIN_CORNER_DOTS_START__ */
/**
 * corner-dots: Zero-dependency, pure-SVG, continuous-time semantic loader
 * built from analytical parametric equations, with seam-aware hub transitions.
 * Adapted from https://github.com/sentacraft/corner-dots (MIT License).
 */
const agCornerDots = (() => {
  const STATE_CONFIGS = {
    default: { period: 1.3333, seams: [0, 0.5],             dots: 3 },
    search:  { period: 0.6667, seams: [0, 0.5],             dots: 3 },
    write:   { period: 2.0000, seams: [0, 0.333, 0.667],    dots: 3 },
    read:    { period: 2.0000, seams: [0, 0.5],             dots: 3 },
    code:    { period: 2.5000, seams: [0, 0.25, 0.5, 0.75], dots: 4 },
    think:   { period: 3.6667, seams: [0, 0.25, 0.5, 0.75], dots: 3 },
  };

  const HUB = Object.freeze({
    cx: 24,
    cy: 24,
    rx: 4.1,
    ry: 4.1,
    opacity: 1,
  });

  function normalizeState(state) {
    if (state === 'idle') return 'default';
    if (!Object.hasOwn(STATE_CONFIGS, state)) {
      throw new RangeError(`Unknown CornerDots state: "${String(state)}"`);
    }
    return state;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TAU = 2 * Math.PI;

  function lerp(a, b, t) {
    return (1 - t) * a + t * b;
  }

  function dot(cx, cy, rx, ry = rx) {
    return { cx, cy, rx, ry, opacity: 1 };
  }

  const MODELS = {
    // Depth breath: the outer dots glide inward and shrink while the center dot grows
    default(u) {
      let w = 0.5 - 0.5 * Math.cos(TAU * u);
      w = w * w * (3 - 2 * w);
      const spread = lerp(16.2, 11.2, w);
      const r = lerp(4.2, 2.85, w);
      return [dot(24 - spread, 24, r), dot(24, 24, lerp(2.85, 4.15, w)), dot(24 + spread, 24, r)];
    },

    // Carousel: one large dot sweeps right in front while two small ones return behind
    search(u) {
      return [0, 2 / 3, 1 / 3].map((offset) => {
        const a = TAU * (u / 3 + offset);
        const orbit =
          a + (Math.PI / 6) * (1 - Math.cos(a)) + (Math.PI / (6 * Math.sqrt(3))) * Math.sin(a);
        const back = (1 - Math.sin(orbit)) / 2;
        return dot(24 - 15.8 * Math.cos(orbit), 24, 4.15 - 2 * back ** 3);
      });
    },

    // Keycaps: tight left-to-right double-hop ripple with mid-air stretch and landing squash
    write(u) {
      const r0 = 4.34;
      const floor = 28.65;
      const t1 = 0.345;
      const t2 = 0.686;
      return [0, 1, 2].map((k) => {
        const x = 6.95 + 17.05 * k;
        const t = (u + 0.026 - k / 12 + 1) % 1;
        if (t < t1) {
          const q = t / t1;
          const s = Math.sin(Math.PI * q);
          const sq = Math.max(0, (q - 0.72) / 0.28);
          return dot(x, floor - 15.48 * Math.pow(s, 1.35), r0, r0 + 1.29 * s - 1.09 * sq * sq);
        }
        if (t < t2) {
          const q = (t - t1) / (t2 - t1);
          const s = Math.sin(Math.PI * q);
          const sq = Math.max(0, (0.22 - q) / 0.22);
          return dot(x, floor - 13.5 * Math.pow(s, 1.35), r0, r0 + 1.24 * s - 1.09 * sq * sq);
        }
        return dot(x, floor, r0, r0);
      });
    },

    // Star: three dots swing along axes 60 degrees apart, shrinking sharply through the center
    read(u) {
      return [30, 90, -30].map((degrees, k) => {
        const th = TAU * (u + 0.67 - k / 6);
        const swing = Math.sin(th);
        const axis = (degrees * Math.PI) / 180;
        const rad = 0.7 + 4.18 * Math.abs(Math.sin(th + 0.134));
        return dot(24 + 15.24 * swing * Math.cos(axis), 24 + 15.24 * swing * Math.sin(axis), rad);
      });
    },

    // Square: four beats, each swapping one diagonal pair along bowed arcs while the other rests
    code(u) {
      const beat = Math.floor(u * 4);
      const t = Math.min(1, Math.max(0, u * 4 - beat));
      const eased = t * t * t * (t * (6 * t - 15) + 10);
      const corners = [[-11.73, -11.9], [11.73, -11.9], [11.73, 11.9], [-11.73, 11.9]];
      return corners.map(([x, y], k) => {
        const pair = k % 2;
        const done = Math.floor((beat + 1 - pair) / 2);
        const sign = done % 2 === 1 ? -1 : 1;
        const sx = x * sign;
        const sy = y * sign;
        const theta = beat % 2 === pair ? Math.PI * eased : 0;
        const rot = pair === 0 ? -1 : 1;
        const ca = Math.cos(theta);
        const sa = Math.sin(theta);
        return dot(
          24 + sx * ca - rot * 0.1 * sy * sa,
          24 + sy * ca + rot * 0.81 * sx * sa,
          4.4 + 0.34 * sa * sa
        );
      });
    },

    // Gyroscope ring: three dots 120 degrees apart on one 3D ring
    think(u) {
      const R = 16.26;
      const d = 64.27;
      const r0 = 3.62;
      const half = u < 0.5 ? 0 : 1;
      const s = (u * 2) % 1;
      const spin = 2.475 - TAU * (half + s - (0.383 * Math.sin(TAU * s)) / TAU);
      const bell = Math.sin(Math.PI * s) ** 2 * Math.exp(-0.5 * ((s - 0.365) / 0.182) ** 2);
      const alpha = ((half === 0 ? -37.37 : 32.05) * Math.PI * bell) / 180;
      const sa = Math.sin(alpha);
      const ca = Math.cos(alpha);
      return [0, 1, 2].map((k) => {
        const ph = spin + (k * TAU) / 3;
        const X = R * Math.cos(ph);
        const Zp = R * Math.sin(ph);
        const Y = -Zp * sa;
        const Z = Zp * ca;
        const sc = d / (d - Z);
        return dot(24 + X * sc, 24 + Y * sc, r0 * sc);
      });
    },
  };

  function identityLoops(state) {
    return state === 'search' ? 3 : 1;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function lerpSample(a, b, t) {
    return {
      cx: lerp(a.cx, b.cx, t),
      cy: lerp(a.cy, b.cy, t),
      rx: lerp(a.rx, b.rx, t),
      ry: lerp(a.ry, b.ry, t),
      opacity: lerp(a.opacity, b.opacity, t),
    };
  }

  function evaluateState(state, u) {
    const name = normalizeState(state);
    const loops = identityLoops(name);
    return MODELS[name](u - Math.floor(u / loops) * loops);
  }

  function evaluateHubTransition(state, direction, progress, seamPhase = 0) {
    const t = Math.min(1, Math.max(0, progress));
    if (direction === 'out') {
      const e = easeInOutCubic(t);
      return evaluateState(state, seamPhase).map((pose) => lerpSample(pose, HUB, e));
    }
    const e = easeOutCubic(t);
    return evaluateState(state, 0).map((pose) => lerpSample(HUB, pose, e));
  }

  function nextSeamAfter(phase, seams) {
    let best = Infinity;
    for (const seam of seams) {
      const candidate = Math.floor(phase - seam + 1e-9) + 1 + seam;
      if (candidate < best) best = candidate;
    }
    return best;
  }

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function scheduleFrame(fn) {
    return typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : null;
  }

  function cancelFrameHandle(id) {
    if (id != null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
  }

  function sampleLoopFrames(state, steps = 48) {
    const loops = identityLoops(state);
    const frames = [[], [], [], []];
    for (let k = 0; k <= steps; k++) {
      const u = (k / steps) * loops;
      const pose = evaluateState(state, u);
      const unused = 4 - pose.length;
      for (let i = 0; i < 4; i++) {
        if (i < unused) {
          frames[i].push({
            offset: k / steps,
            transform: 'translate(24px, 24px) scale(0, 0)',
            opacity: '0',
          });
        } else {
          const p = pose[i - unused];
          frames[i].push({
            offset: k / steps,
            transform: `translate(${p.cx.toFixed(2)}px, ${p.cy.toFixed(2)}px) scale(${(p.rx / 4).toFixed(3)}, ${(p.ry / 4).toFixed(3)})`,
            opacity: p.opacity.toFixed(3),
          });
        }
      }
    }
    return frames;
  }

  function poseToKeyframes(fromPose, toPose, ease = 'ease-in-out') {
    const out = [[], [], [], []];
    const unusedFrom = 4 - fromPose.length;
    const unusedTo = 4 - toPose.length;
    for (let i = 0; i < 4; i++) {
      const a = i < unusedFrom ? { ...HUB, rx: 0, ry: 0, opacity: 0 } : fromPose[i - unusedFrom];
      const b = i < unusedTo ? { ...HUB, rx: 0, ry: 0, opacity: 0 } : toPose[i - unusedTo];
      out[i].push(
        {
          transform: `translate(${a.cx.toFixed(2)}px, ${a.cy.toFixed(2)}px) scale(${(a.rx / 4).toFixed(3)}, ${(a.ry / 4).toFixed(3)})`,
          opacity: a.opacity.toFixed(3),
          easing: ease,
        },
        {
          transform: `translate(${b.cx.toFixed(2)}px, ${b.cy.toFixed(2)}px) scale(${(b.rx / 4).toFixed(3)}, ${(b.ry / 4).toFixed(3)})`,
          opacity: b.opacity.toFixed(3),
        }
      );
    }
    return out;
  }

  class CornerDots {
    constructor(container, options = {}) {
      this.currentState = normalizeState(options.state ?? 'default');
      this.queuedState = null;
      this.queuedImmediate = false;
      this.speed = 1;
      this.setSpeed(options.speed ?? 1);
      this.transitionMode = options.transitionMode ?? 'hub';
      this.outDuration = Math.max(0, options.outDuration ?? 0.18);
      this.inDuration = Math.max(0, options.inDuration ?? 0.22);
      this.reducedMotion = false;
      this.motionQuery = undefined;
      this.onStateChange = options.onStateChange;
      this.onPhaseChange = options.onPhaseChange;
      this.ariaHidden = options.ariaHidden === true;

      this.phase = 0;
      this.transitionPhase = 'loop';
      this.elapsed = 0;
      this.rafId = null;
      this.lastTs = 0;
      this.stopped = false;
      this.destroyed = false;
      this.dotEls = [];
      this.lastRendered = [];
      this.waapiAnims = [];
      this.waapiGen = 0;

      const color = options.color ?? 'currentColor';
      const size = options.size ?? 48;
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 48 48');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      if (this.ariaHidden) {
        svg.setAttribute('aria-hidden', 'true');
      } else {
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', `Loading: ${this.currentState}`);
      }
      if (svg.style) {
        svg.style.overflow = 'hidden';
        svg.style.display = 'block';
      }
      this.svg = svg;

      for (let i = 0; i < 4; i++) {
        const el = document.createElementNS(SVG_NS, 'ellipse');
        el.setAttribute('fill', color);
        if (typeof el.animate === 'function') {
          el.setAttribute('cx', '0');
          el.setAttribute('cy', '0');
          el.setAttribute('rx', '4');
          el.setAttribute('ry', '4');
          if (el.style) {
            el.style.transformOrigin = '0 0';
            el.style.willChange = 'transform, opacity';
          }
        }
        svg.appendChild(el);
        this.dotEls.push(el);
        this.lastRendered.push({ cx: '', cy: '', rx: '', ry: '', opacity: '' });
      }
      this.useWaapi = typeof this.dotEls[0]?.animate === 'function';

      container.appendChild(svg);

      this.onMotionChange = (event) => {
        this.reducedMotion = Boolean(event?.matches);
        if (!this.reducedMotion) {
          if (!this.stopped) this.start();
        } else if (this.rafId !== null || this.waapiAnims.length > 0) {
          this.cancelFrame();
          this.cancelWaapi();
          this.showStatic(this.queuedState ?? this.currentState);
        }
      };

      if ((options.respectReducedMotion ?? true) && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.motionQuery?.addEventListener?.('change', this.onMotionChange);
        this.reducedMotion = this.motionQuery?.matches === true;
      }

      if (this.reducedMotion || !this.useWaapi) this.render();
      if (!this.reducedMotion) this.start();
    }

    setState(next, immediate = false) {
      const state = normalizeState(next);

      if (this.reducedMotion && this.rafId === null && this.waapiAnims.length === 0) {
        this.showStatic(state);
        return;
      }

      if (this.useWaapi) {
        if (state === this.currentState && this.queuedState === null) return;
        this.queuedState = state === this.currentState ? null : state;
        if (this.stopped || this.destroyed || this.queuedState === null) return;
        if (this.transitionMode === 'cut') {
          this.currentState = this.queuedState;
          this.queuedState = null;
          this.announceState();
          this.startWaapiLoop();
          return;
        }
        const gen = ++this.waapiGen;
        const fromPose = evaluateState(this.currentState, 0);
        const hubPose = Array.from({ length: STATE_CONFIGS[this.currentState].dots }, () => HUB);
        const toPose = evaluateState(state, 0);
        const targetState = state;
        this.cancelWaapi();
        this.transitionPhase = 'out';
        this.onPhaseChange?.('out');
        const outMs = Math.max(40, Math.round(this.outDuration * 1000));
        const inMs = Math.max(40, Math.round(this.inDuration * 1000));
        const outFrames = poseToKeyframes(fromPose, hubPose, 'cubic-bezier(0.65, 0, 0.35, 1)');
        const outAnims = this.dotEls.map((el, i) => el.animate(outFrames[i], { duration: outMs, fill: 'forwards' }));
        this.waapiAnims = outAnims;
        outAnims[0]?.finished?.then(() => {
          if (this.destroyed || this.stopped || this.waapiGen !== gen) return;
          this.currentState = targetState;
          this.queuedState = null;
          this.transitionPhase = 'in';
          this.announceState();
          this.onPhaseChange?.('in');
          const inFrames = poseToKeyframes(hubPose, toPose, 'cubic-bezier(0.22, 1, 0.36, 1)');
          const inAnims = this.dotEls.map((el, i) => el.animate(inFrames[i], { duration: inMs, fill: 'forwards' }));
          this.waapiAnims = inAnims;
          inAnims[0]?.finished?.then(() => {
            if (this.destroyed || this.stopped || this.waapiGen !== gen) return;
            this.transitionPhase = 'loop';
            this.onPhaseChange?.('loop');
            this.startWaapiLoop();
          }, () => {});
        }, () => {});
        return;
      }

      this.queuedState = state === this.currentState ? null : state;
      this.queuedImmediate = immediate && this.queuedState !== null;

      if (this.queuedImmediate && this.transitionPhase === 'loop') {
        this.beginTransition();
        this.render();
      }
    }

    setSpeed(speed) {
      if (!Number.isFinite(speed)) return;
      this.speed = Math.max(0.05, speed);
    }

    setTransitionMode(mode) {
      this.transitionMode = mode;
    }

    setSize(size) {
      this.svg.setAttribute('width', String(size));
      this.svg.setAttribute('height', String(size));
    }

    setColor(color) {
      for (const el of this.dotEls) el.setAttribute('fill', color);
    }

    getState() {
      return this.currentState;
    }

    getQueuedState() {
      return this.queuedState;
    }

    getPhase() {
      return this.phase - Math.floor(this.phase);
    }

    getTransitionPhase() {
      return this.transitionPhase;
    }

    cancelWaapi() {
      for (const anim of this.waapiAnims) {
        try { anim.cancel(); } catch {}
      }
      this.waapiAnims = [];
    }

    startWaapiLoop() {
      if (this.destroyed || this.stopped || this.reducedMotion || !this.useWaapi) return;
      this.cancelWaapi();
      const state = this.currentState;
      const duration = Math.max(100, Math.round((STATE_CONFIGS[state].period * identityLoops(state) * 1000) / this.speed));
      const frames = sampleLoopFrames(state);
      this.waapiAnims = this.dotEls.map((el, i) =>
        el.animate(frames[i], { duration, iterations: Infinity, easing: 'linear' })
      );
    }

    start() {
      if (this.destroyed) return;
      this.stopped = false;
      if (this.reducedMotion) return;
      if (this.useWaapi) {
        if (this.waapiAnims.length === 0) this.startWaapiLoop();
        return;
      }
      if (this.rafId !== null) return;
      this.lastTs = nowMs();
      const tick = (now) => {
        if (this.destroyed || this.stopped) {
          this.rafId = null;
          return;
        }
        this.rafId = scheduleFrame(tick);
        const raw = Number.isFinite(now) ? now : nowMs();
        const dt = Math.min(0.1, Math.max(0, (raw - this.lastTs) / 1000));
        this.lastTs = raw;
        this.step(dt);
      };
      this.rafId = scheduleFrame(tick);
    }

    stop() {
      this.stopped = true;
      this.waapiGen++;
      this.cancelFrame();
      this.cancelWaapi();
    }

    destroy() {
      this.destroyed = true;
      this.stop();
      this.motionQuery?.removeEventListener?.('change', this.onMotionChange);
      this.svg.remove();
    }

    step(dt) {
      let remaining = Number.isFinite(dt) ? Math.max(0, dt) * this.speed : 0;

      for (;;) {
        if (this.transitionPhase === 'loop') {
          const { period, seams } = STATE_CONFIGS[this.currentState];
          const end = this.phase + remaining / period;
          if (this.queuedState === null) {
            this.phase = end;
            break;
          }
          const start = this.queuedImmediate ? this.phase : nextSeamAfter(this.phase, seams);
          if (start > end + 1e-9) {
            this.phase = end;
            break;
          }
          remaining = Math.max(0, remaining - (start - this.phase) * period);
          this.phase = start;
          const cut = this.transitionMode === 'cut';
          this.beginTransition();
          if (cut) break;
        } else {
          const duration = this.transitionPhase === 'out' ? this.outDuration : this.inDuration;
          const left = duration - this.elapsed;
          if (remaining < left) {
            this.elapsed += remaining;
            break;
          }
          remaining -= left;
          if (this.transitionPhase === 'out') this.enterIn();
          else this.enterLoop();
        }
      }

      this.render();
    }

    cancelFrame() {
      if (this.rafId !== null) {
        cancelFrameHandle(this.rafId);
        this.rafId = null;
      }
    }

    beginTransition() {
      const next = this.queuedState;
      if (next === null) return;
      this.queuedImmediate = false;

      if (this.transitionMode === 'cut') {
        this.queuedState = null;
        this.currentState = next;
        this.phase = 0;
        this.announceState();
        return;
      }

      this.elapsed = 0;
      this.transitionPhase = 'out';
      this.onPhaseChange?.('out');
    }

    enterIn() {
      const next = this.queuedState ?? this.currentState;
      const changed = next !== this.currentState;
      this.currentState = next;
      this.queuedState = null;
      this.queuedImmediate = false;
      this.phase = 0;
      this.elapsed = 0;
      this.transitionPhase = 'in';
      if (changed) this.announceState();
      this.onPhaseChange?.('in');
    }

    enterLoop() {
      this.phase = 0;
      this.elapsed = 0;
      this.transitionPhase = 'loop';
      this.onPhaseChange?.('loop');
    }

    showStatic(state) {
      const changed = state !== this.currentState;
      const wasTransitioning = this.transitionPhase !== 'loop';
      this.currentState = state;
      this.queuedState = null;
      this.queuedImmediate = false;
      this.phase = 0;
      this.elapsed = 0;
      this.transitionPhase = 'loop';
      if (this.useWaapi) {
        this.cancelWaapi();
        const pose = evaluateState(this.currentState, 0);
        const unused = this.dotEls.length - pose.length;
        for (let i = 0; i < this.dotEls.length; i++) {
          const el = this.dotEls[i];
          if (!el?.style) continue;
          if (i < unused) {
            el.style.transform = 'translate(24px, 24px) scale(0, 0)';
            el.style.opacity = '0';
          } else {
            const p = pose[i - unused];
            el.style.transform = `translate(${p.cx.toFixed(2)}px, ${p.cy.toFixed(2)}px) scale(${(p.rx / 4).toFixed(3)}, ${(p.ry / 4).toFixed(3)})`;
            el.style.opacity = p.opacity.toFixed(3);
          }
        }
      } else {
        this.render();
      }
      if (changed) this.announceState();
      if (wasTransitioning) this.onPhaseChange?.('loop');
    }

    announceState() {
      if (!this.ariaHidden) {
        this.svg.setAttribute('aria-label', `Loading: ${this.currentState}`);
      }
      this.onStateChange?.(this.currentState);
    }

    currentPose() {
      if (this.transitionPhase === 'loop') {
        return evaluateState(this.currentState, this.phase);
      }
      const duration = this.transitionPhase === 'out' ? this.outDuration : this.inDuration;
      const progress = duration > 0 ? this.elapsed / duration : 1;
      return evaluateHubTransition(this.currentState, this.transitionPhase, progress, this.phase);
    }

    render() {
      const pose = this.currentPose().sort((a, b) => a.rx - b.rx);
      const unused = this.dotEls.length - pose.length;

      for (let i = 0; i < this.dotEls.length; i++) {
        const el = this.dotEls[i];
        const prev = this.lastRendered[i];
        const sample = i < unused ? { ...HUB, rx: 0, ry: 0, opacity: 0 } : pose[i - unused];
        const cx = sample.cx.toFixed(2);
        const cy = sample.cy.toFixed(2);
        const rx = sample.rx.toFixed(2);
        const ry = sample.ry.toFixed(2);
        const opacity = sample.opacity.toFixed(3);
        if (prev.cx !== cx) { el.setAttribute('cx', cx); prev.cx = cx; }
        if (prev.cy !== cy) { el.setAttribute('cy', cy); prev.cy = cy; }
        if (prev.rx !== rx) { el.setAttribute('rx', rx); prev.rx = rx; }
        if (prev.ry !== ry) { el.setAttribute('ry', ry); prev.ry = ry; }
        if (prev.opacity !== opacity) { el.setAttribute('opacity', opacity); prev.opacity = opacity; }
      }
    }
  }

  return {
    CornerDots,
    HUB,
    STATE_CONFIGS,
    evaluateHubTransition,
    evaluateState,
    nextSeamAfter,
    normalizeState,
  };
})();
/* __AG_PLUGIN_CORNER_DOTS_END__ */
