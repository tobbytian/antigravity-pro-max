/* __AG_PLUGIN_SOUND_ALERTS_START__ */
((ctx) => {
  if (typeof window === 'undefined' || window.top !== window || window.location.protocol === 'plugin:') return;
  if (typeof window.__ag_teardown_sound_alerts_fn === 'function') {
    try { window.__ag_teardown_sound_alerts_fn(); } catch {}
  }
  if (ctx?.config?.enabled === false || ctx?.modules?.soundAlerts === false || ctx?.config?.userModules?.soundAlerts === false) return;

  const PREFS_KEY = 'ag_sound_alerts_prefs_v1';
  const COOLDOWN_MS = 2500;
  const POLL_MS = 800;
  const COMPLETION_GRACE_MS = 3 * POLL_MS;
  const STOP_SELECTOR = 'button[aria-label*="Stop" i], button[aria-label*="Cancel" i], button[aria-label*="停止" i], button[aria-label*="取消" i], [data-testid="stop-button"]';
  const SIDE_CONVERSATION_SELECTOR = '[data-testid="subagent-tab-conversation"], [data-testid="side-question-tab-conversation"]';
  const FAILED_STEP_STATUSES = new Set([6, 7, 12, 'CORTEX_STEP_STATUS_CANCELED', 'CORTEX_STEP_STATUS_CANCELLED', 'CORTEX_STEP_STATUS_ERROR', 'CORTEX_STEP_STATUS_INTERRUPTED', 'CORTEX_STEP_STATUS_FAILED']);
  const DEFAULT_PREFS = Object.freeze({
    v: 2,
    mode: 'background',
    scope: 'all',
    pack: 'codex',
    volume: 'medium',
    nativeVolumePct: 100,
    minDurationSec: 3,
  });
  const VALID_MODES = new Set(['off', 'background', 'always']);
  const VALID_SCOPES = new Set(['all', 'approval', 'done']);
  const VALID_PACKS = new Set(['codex', 'soft', 'crisp', 'retro']);
  const VOLUME_GAIN = { low: 0.18, medium: 0.38, high: 0.65 };

  let destroyed = false;
  let audioCtx = null;
  let settingsTimer = 0;
  const lastPlayedAt = { done: 0, approval: 0, error: 0 };
  const state = {
    convKey: '',
    view: null,
    baselineReady: false,
    wasRunning: false,
    run: null,
    wasApproval: false,
    lastErrorSig: '',
  };

  function normalizePrefs(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const pct = src.v === 2 ? Number(src.nativeVolumePct) : DEFAULT_PREFS.nativeVolumePct;
    return {
      v: 2,
      mode: VALID_MODES.has(src.mode) ? src.mode : DEFAULT_PREFS.mode,
      scope: VALID_SCOPES.has(src.scope) ? src.scope : DEFAULT_PREFS.scope,
      pack: VALID_PACKS.has(src.pack) ? src.pack : DEFAULT_PREFS.pack,
      volume: Object.prototype.hasOwnProperty.call(VOLUME_GAIN, src.volume) ? src.volume : DEFAULT_PREFS.volume,
      nativeVolumePct: Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : DEFAULT_PREFS.nativeVolumePct,
      minDurationSec: Number.isFinite(Number(src.minDurationSec)) && Number(src.minDurationSec) >= 0
        ? Number(src.minDurationSec)
        : DEFAULT_PREFS.minDurationSec,
    };
  }

  function readCookie(name) {
    try {
      const prefix = `${name}=`;
      const parts = String(document.cookie || '').split(';');
      for (const part of parts) {
        const trimmed = part.trim();
        if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
      }
    } catch {}
    return '';
  }

  function writeCookie(name, value) {
    try {
      document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${365 * 86400}; path=/; SameSite=Lax`;
    } catch {}
  }

  function loadPrefs() {
    try {
      const ls = window.localStorage?.getItem(PREFS_KEY);
      if (ls) return normalizePrefs(JSON.parse(ls));
    } catch {}
    try {
      const ck = readCookie(PREFS_KEY);
      if (ck) return normalizePrefs(JSON.parse(ck));
    } catch {}
    return { ...DEFAULT_PREFS };
  }

  let prefs = loadPrefs();

  function savePrefs(patch) {
    prefs = normalizePrefs({ ...prefs, ...(patch || {}) });
    const serialized = JSON.stringify(prefs);
    try { window.localStorage?.setItem(PREFS_KEY, serialized); } catch {}
    writeCookie(PREFS_KEY, serialized);
    syncSettingsRows();
  }

  function ensureAudioCtx() {
    if (audioCtx) return audioCtx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      audioCtx = new AudioCtx();
    } catch {
      audioCtx = null;
    }
    return audioCtx;
  }

  function unlockAudio() {
    const ac = ensureAudioCtx();
    if (ac && ac.state === 'suspended') {
      ac.resume().catch(() => {});
    }
  }

  function playToneSequence(ac, notes, gainLevel) {
    const baseTime = ac.currentTime + 0.01;
    for (const [freq, offsetMs, durMs, wave] of notes) {
      const start = baseTime + offsetMs / 1000;
      const dur = durMs / 1000;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = wave || 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(gainLevel, start + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(start);
      osc.stop(start + dur + 0.015);
    }
  }

  const SOUND_PACKS = {
    codex: {
      done: [
        [523.25, 0, 130, 'sine'],
        [783.99, 110, 220, 'sine'],
      ],
      approval: [
        [659.25, 0, 110, 'triangle'],
        [659.25, 150, 140, 'triangle'],
      ],
      error: [
        [293.66, 0, 140, 'triangle'],
        [220.00, 130, 240, 'triangle'],
      ],
    },
    soft: {
      done: [
        [392.00, 0, 160, 'sine'],
        [587.33, 130, 260, 'sine'],
      ],
      approval: [
        [440.00, 0, 130, 'sine'],
        [440.00, 170, 160, 'sine'],
      ],
      error: [
        [329.63, 0, 160, 'sine'],
        [246.94, 150, 260, 'sine'],
      ],
    },
    crisp: {
      done: [
        [659.25, 0, 90, 'sine'],
        [987.77, 85, 170, 'sine'],
      ],
      approval: [
        [783.99, 0, 85, 'triangle'],
        [783.99, 125, 110, 'triangle'],
      ],
      error: [
        [349.23, 0, 110, 'triangle'],
        [261.63, 100, 190, 'triangle'],
      ],
    },
    retro: {
      done: [
        [523.25, 0, 75, 'square'],
        [659.25, 70, 75, 'square'],
        [783.99, 140, 150, 'square'],
      ],
      approval: [
        [440.00, 0, 90, 'square'],
        [659.25, 110, 120, 'square'],
      ],
      error: [
        [196.00, 0, 120, 'square'],
        [146.83, 120, 200, 'square'],
      ],
    },
  };

  function playSound(kind, { force = false } = {}) {
    const pack = SOUND_PACKS[prefs.pack] || SOUND_PACKS.codex;
    const notes = pack[kind];
    if (destroyed || !notes) return;
    if (!force) {
      if (prefs.mode === 'off') return;
      if (prefs.mode === 'background' && !(document.hidden || !document.hasFocus())) return;
      const now = Date.now();
      if (now - (lastPlayedAt[kind] || 0) < COOLDOWN_MS) return;
      lastPlayedAt[kind] = now;
    }
    const ac = ensureAudioCtx();
    if (!ac) return;
    const baseGain = VOLUME_GAIN[prefs.volume] ?? VOLUME_GAIN.medium;
    const scale = Math.max(0, Math.min(1, (prefs.nativeVolumePct ?? 100) / 100));
    const gainLevel = Math.max(0.0002, baseGain * scale);
    if (scale <= 0 && !force) return;
    const doneContext = !force && kind === 'done' ? { key: state.convKey, view: state.view } : null;
    const trigger = () => {
      if (destroyed) return;
      if (doneContext) {
        const view = getMainConversationView();
        if (view !== doneContext.view || getConversationKey(view) !== doneContext.key) return;
      }
      try {
        playToneSequence(ac, notes, gainLevel);
      } catch {}
    };
    if (ac.state === 'suspended') {
      ac.resume().then(trigger).catch(() => {});
    } else {
      trigger();
    }
  }

  function isVisibleEl(el) {
    if (!el || !(el instanceof Element) || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isIgnoredTextContainer(el) {
    return Boolean(el.closest('[data-markdown-root], .prose, .markdown, code, pre, [data-testid="user-message-content"], .agy-user-bubble'));
  }

  function getMainConversationView() {
    const views = document.querySelectorAll('[data-testid="conversation-view"]');
    for (const v of views) {
      if (!v.closest(SIDE_CONVERSATION_SELECTOR)) return v;
    }
    return null;
  }

  function getMainInputBox() {
    const boxes = document.querySelectorAll('[data-testid="agent-input-box"]');
    for (const b of boxes) {
      if (!b.closest(SIDE_CONVERSATION_SELECTOR)) return b;
    }
    return null;
  }

  function detectApproval() {
    const cards = document.querySelectorAll('[data-testid="interaction-takeover-card"]');
    for (const card of cards) {
      if (!card.closest(SIDE_CONVERSATION_SELECTOR) && isVisibleEl(card)) return true;
    }
    const panels = document.querySelectorAll('[data-testid="running-items-panel"], [data-testid="running-items-card"]');
    for (const panel of panels) {
      if (panel.closest(SIDE_CONVERSATION_SELECTOR) || !isVisibleEl(panel)) continue;
      const text = String(panel.textContent || '');
      if (/\bblocked\b|受阻|waiting on you|等待您处理|waiting for your approval|等待您的批准/i.test(text)) return true;
    }
    return false;
  }

  const ERROR_CONTROL_RE = /^(Full Error|完整错误信息|Copy error messages|复制错误信息|Agent terminated due to error|Agent 因错误而终止运行)$/i;

  function detectErrorSig() {
    const convView = getMainConversationView();
    if (!convView) return '';
    const children = convView.children || [];
    const tailStart = Math.max(0, children.length - 8);
    const errorTexts = [];
    for (let i = tailStart; i < children.length; i++) {
      const block = children[i];
      const alerts = block.querySelectorAll('[role="alert"]');
      for (const el of alerts) {
        if (isIgnoredTextContainer(el)) continue;
        const t = String(el.textContent || '').trim();
        if (t && /error|failed|terminated|错误|失败|终止|中断/i.test(t) && isVisibleEl(el)) errorTexts.push(t);
      }
      const controls = block.querySelectorAll('button, span, div, p');
      for (const el of controls) {
        if (el.children.length > 1 || isIgnoredTextContainer(el)) continue;
        const t = String(el.textContent || '').trim();
        if (t && ERROR_CONTROL_RE.test(t) && isVisibleEl(el)) errorTexts.push(t);
      }
    }
    return errorTexts.length > 0 ? `${errorTexts.length}|${errorTexts[errorTexts.length - 1].slice(0, 80)}` : '';
  }

  function findNativeProps(el, matches) {
    const key = el && Object.keys(el).find(name => name.startsWith('__reactFiber$'));
    for (let fiber = key && el[key], depth = 0; fiber && depth < 30; fiber = fiber.return, depth++) {
      if (fiber.memoizedProps && matches(fiber.memoizedProps)) return fiber.memoizedProps;
    }
    return null;
  }

  function timestamp(value) {
    if (typeof value === 'string') return Date.parse(value);
    if (value instanceof Date) return value.getTime();
    return value?.seconds == null ? NaN : Number(value.seconds) * 1000 + Math.floor(Number(value.nanos || 0) / 1e6);
  }

  function stepKind(step) {
    return step?.step?.case || step?.type;
  }

  function latestReplyCompletedAt(view) {
    // The native step metadata also feeds turn-timing. Missing props never imply success.
    const latest = (selector) => Array.from(view.querySelectorAll(selector)).reverse()
      .find(el => !el.closest(SIDE_CONVERSATION_SELECTOR));
    const user = findNativeProps(latest('[data-testid="user-input-step"]'), p =>
      p.userStep || (p.step?.$typeName?.endsWith('UserInput') && p.metadata));
    const sentAt = timestamp((user?.userStep?.metadata || user?.metadata)?.createdAt);
    if (!Number.isFinite(sentAt) || user?.sendError || (user?.userStep?.step?.value || user?.step)?.isQueuedMessage) return NaN;
    const replyEl = latest('[data-testid="agent-response"]');
    const resolveTurnProps = (el) => {
      if (!el) return null;
      const legacy = findNativeProps(el, p => Array.isArray(p.container?.steps) && typeof p.isRunning === 'boolean');
      if (legacy) return legacy;
      const base =
        findNativeProps(el, p => Array.isArray(p.container?.steps) && Object.hasOwn(p, 'continuesIntoNextTurn')) ||
        findNativeProps(el, p => Array.isArray(p.container?.steps));
      if (!base) return null;
      let isRunning = false;
      if (base.container.isLatest !== false) {
        let resolved = null;
        const wf = typeof el.querySelector === 'function' ? el.querySelector('button[data-testid="worked-for-collapsible"]') : null;
        if (wf) {
          const wKey = Object.keys(wf).find(name => name.startsWith('__reactFiber$'));
          let wfFiber = wKey && wf[wKey];
          for (let depth = 0; wfFiber && depth < 10; depth++, wfFiber = wfFiber.return) {
            if (typeof wfFiber.memoizedProps?.isRunning === 'boolean') {
              resolved = wfFiber.memoizedProps.isRunning;
              break;
            }
          }
        }
        if (resolved === null) {
          const rKey = Object.keys(el).find(name => name.startsWith('__reactFiber$'));
          let rFiber = rKey && el[rKey];
          for (let depth = 0; rFiber && depth < 20; depth++, rFiber = rFiber.return) {
            const p = rFiber.memoizedProps;
            if (p && !Array.isArray(p.container?.steps) && p.status !== undefined) {
              if (p.status === 2 || p.status === 'CASCADE_RUN_STATUS_RUNNING' || p.status === 'RUNNING') {
                resolved = true;
              }
              break;
            }
          }
        }
        if (resolved === null) {
          resolved = base.container.steps.some(s =>
            [1, 2, 8, 11].includes(s?.status) ||
            /^(?:CORTEX_STEP_STATUS_)?(?:PENDING|RUNNING|GENERATING|QUEUED)$/i.test(String(s?.status || ''))
          );
        }
        isRunning = Boolean(resolved);
      }
      return { ...base, isRunning };
    };
    const reply = resolveTurnProps(replyEl);
    if (!reply || reply.isRunning || reply.container.isLatest === false || reply.continuesIntoNextTurn) return NaN;
    const steps = reply.container.steps;
    const userIndex = steps.findLastIndex(step => ['userInput', 14, 'CORTEX_STEP_TYPE_USER_INPUT'].includes(stepKind(step)));
    if (userIndex < 0 || timestamp(steps[userIndex].metadata?.createdAt) !== sentAt) return NaN;
    const replySteps = steps.slice(userIndex + 1);
    if (replySteps.some(step => step?.error || FAILED_STEP_STATUSES.has(step?.status ?? step?.metadata?.status))) return NaN;
    const final = replySteps.at(-1);
    if (!['plannerResponse', 15, 'CORTEX_STEP_TYPE_PLANNER_RESPONSE'].includes(stepKind(final))) return NaN;
    const status = final.status ?? final.metadata?.status;
    const answer = final.step?.value || final.plannerResponse;
    if (status !== 3 && status !== 'CORTEX_STEP_STATUS_DONE') return NaN;
    if (!(answer?.response || answer?.modifiedResponse || answer?.media?.length)) return NaN;
    const completedAt = timestamp(final.metadata?.completedAt ?? final.metadata?.finishedGeneratingAt);
    return completedAt >= sentAt ? completedAt : NaN;
  }

  function getConversationKey(view) {
    return `${window.location.pathname}|${window.location.hash}|${view?.getAttribute('data-cascade-id') || ''}`;
  }

  function pollSignals() {
    if (destroyed) return;
    if (prefs.mode === 'off' && state.baselineReady) {
      state.wasRunning = false;
      state.run = null;
      state.wasApproval = false;
      state.lastErrorSig = '';
      return;
    }
    const view = getMainConversationView();
    const convKey = getConversationKey(view);
    if (state.convKey !== convKey || state.view !== view) {
      state.convKey = convKey;
      state.view = view;
      state.baselineReady = false;
      state.wasRunning = false;
      state.run = null;
      state.wasApproval = false;
      state.lastErrorSig = '';
    }

    const isRunning = Boolean(ctx?.metrics?.streaming || getMainInputBox()?.querySelector(STOP_SELECTOR));
    const hasApproval = detectApproval();
    const errorSig = (prefs.scope === 'all' || !state.baselineReady) ? detectErrorSig() : '';
    const now = Date.now();

    if (!state.baselineReady) {
      state.baselineReady = true;
      state.wasRunning = isRunning;
      state.wasApproval = hasApproval;
      state.lastErrorSig = errorSig;
      return;
    }

    if (!state.wasRunning && isRunning && view) state.run = { startedAt: now, endedAt: null };
    const hasNewError = Boolean(errorSig && errorSig !== state.lastErrorSig);
    if (hasNewError) {
      state.run = null;
      if (prefs.scope === 'all') playSound('error');
    } else if (!state.wasApproval && hasApproval) {
      if (prefs.scope === 'all' || prefs.scope === 'approval') playSound('approval');
    }
    if (!isRunning && state.run) {
      const run = state.run;
      run.endedAt ??= now;
      if (!view || hasApproval || run.endedAt - run.startedAt < prefs.minDurationSec * 1000 ||
          now - run.endedAt > COMPLETION_GRACE_MS) {
        state.run = null;
      } else if (latestReplyCompletedAt(view) >= run.startedAt) {
        state.run = null;
        if (prefs.scope === 'all' || prefs.scope === 'done') playSound('done');
      }
    }

    state.wasRunning = isRunning;
    state.wasApproval = hasApproval;
    state.lastErrorSig = errorSig;
  }

  function onStopClick(event) {
    const button = event.target?.closest?.(STOP_SELECTOR);
    if (button && getMainInputBox()?.contains(button)) state.run = null;
  }

  function isZhLang() {
    const lang = String(
      document.documentElement.getAttribute('data-ag-lang') ||
      window.__ag_runtime_ui_lang ||
      ctx?.config?.installedLocale ||
      'en'
    ).toLowerCase();
    return lang.startsWith('zh');
  }

  function getStrings() {
    const zh = isZhLang();
    return zh
      ? {
          modeLabel: '触发时机',
          modeDesc: '选择智能体在后台或当前窗口运行时是否播放提示音。',
          modeOff: '关',
          modeBackground: '仅后台',
          modeAlways: '始终',
          scopeLabel: '提示音事件',
          scopeDesc: '指定触发提示音的任务状态事件类型。',
          scopeAll: '全部',
          scopeApproval: '仅审批',
          scopeDone: '仅完成',
          packLabel: '提示音效',
          packDesc: '选择提示音的音色风格，并可点击右侧按钮试听。',
          packCodex: '经典',
          packSoft: '柔和',
          packCrisp: '清脆',
          packRetro: '像素',
          testBtn: '试听',
        }
      : {
          modeLabel: 'Trigger Timing',
          modeDesc: 'Choose whether to play alerts only in background or always.',
          modeOff: 'Off',
          modeBackground: 'Background',
          modeAlways: 'Always',
          scopeLabel: 'Alert Events',
          scopeDesc: 'Specify which agent task events trigger a sound alert.',
          scopeAll: 'All',
          scopeApproval: 'Approval',
          scopeDone: 'Done',
          packLabel: 'Sound Pack',
          packDesc: 'Choose the alert sound style and preview it on the right.',
          packCodex: 'Classic',
          packSoft: 'Soft',
          packCrisp: 'Crisp',
          packRetro: 'Retro',
          testBtn: 'Test',
        };
  }

  function ensureSoundAlertStyle() {
    let style = document.getElementById('ag-sound-alerts-style');
    if (style) return;
    style = document.createElement('style');
    style.id = 'ag-sound-alerts-style';
    style.setAttribute('data-ag-sound-alerts-ui', '1');
    style.textContent = `
      .ag-sa-row {
        display: flex !important;
        flex-direction: row !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 16px !important;
        width: 100% !important;
        background: transparent !important;
        box-sizing: border-box !important;
      }
      .ag-sa-left {
        flex: 1 1 auto !important;
        min-width: 0 !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 2px !important;
      }
      .ag-sa-right {
        flex: 0 0 auto !important;
        display: flex !important;
        align-items: center !important;
        gap: 8px !important;
      }
      .ag-sa-row button {
        pointer-events: auto !important;
      }
      [data-slot="toggle-group"][data-ag-sa-group="1"] {
        display: inline-flex !important;
        align-items: center !important;
        gap: 2px !important;
        padding: 3px !important;
        border-radius: 9999px !important;
        background-color: var(--muted, rgba(128, 128, 128, 0.11)) !important;
        border: 0.5px solid var(--border, rgba(0, 0, 0, 0.08)) !important;
      }
      [data-slot="toggle-group"][data-ag-sa-group="1"] > button[data-ag-sa-opt] {
        min-width: 34px !important;
        height: 26px !important;
        padding: 0 10px !important;
        border: 0 !important;
        border-radius: 9999px !important;
        background-color: transparent !important;
        box-shadow: none !important;
        font-size: 12px !important;
        font-weight: 500 !important;
        line-height: 1 !important;
        white-space: nowrap !important;
        cursor: pointer !important;
        color: var(--secondary-foreground, #686259) !important;
        transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease !important;
      }
      [data-slot="toggle-group"][data-ag-sa-group="1"] > button[data-ag-sa-opt]:hover {
        color: var(--foreground, #1F1E1D) !important;
      }
      body[data-agy-theme] [data-slot="toggle-group"][data-ag-sa-group="1"] > button[data-ag-sa-opt][aria-pressed="true"],
      [data-slot="toggle-group"][data-ag-sa-group="1"] > button[data-ag-sa-opt][aria-pressed="true"] {
        background-color: var(--onyx-raised, var(--card, #FFFFFF)) !important;
        color: var(--foreground, #1F1E1D) !important;
        font-weight: 600 !important;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 0 0 0.5px var(--border, rgba(0, 0, 0, 0.12)) !important;
      }
      html:not([data-ag-preset="native"]):not([data-ag-preset="absolutely"]):not([data-ag-preset="claude-desktop-purewhite"]) [data-slot="toggle-group"][data-ag-sa-group="1"] > button[data-ag-sa-opt][aria-pressed="true"] {
        color: #3F6E7A !important;
      }
      html:is([data-ag-preset="absolutely"], [data-ag-preset="claude-desktop-purewhite"]) [data-slot="toggle-group"][data-ag-sa-group="1"] > button[data-ag-sa-opt][aria-pressed="true"] {
        color: #D97757 !important;
      }
      :is(html[data-ag-theme-mode="dark"] body, html.dark body, body.dark):is(*, [data-agy-theme]) [data-slot="toggle-group"][data-ag-sa-group="1"] > button[data-ag-sa-opt][aria-pressed="true"] {
        background-color: var(--onyx-selected, #252E34) !important;
        color: #86B0BC !important;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09), 0 1px 3px rgba(0, 0, 0, 0.36) !important;
      }
      button[data-ag-sa-test="1"] {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        height: 30px !important;
        padding: 0 12px !important;
        border-radius: 9999px !important;
        border: 0.5px solid var(--border, rgba(0, 0, 0, 0.14)) !important;
        background-color: var(--onyx-raised, var(--card, #FFFFFF)) !important;
        color: var(--foreground, #1F1E1D) !important;
        font-size: 12px !important;
        font-weight: 500 !important;
        line-height: 1 !important;
        white-space: nowrap !important;
        cursor: pointer !important;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06) !important;
        transition: background-color 140ms ease, transform 80ms ease, box-shadow 140ms ease !important;
      }
      button[data-ag-sa-test="1"]:hover {
        background-color: var(--muted, rgba(128, 128, 128, 0.12)) !important;
      }
      button[data-ag-sa-test="1"]:active {
        transform: scale(0.96) !important;
      }
      :is(html[data-ag-theme-mode="dark"] body, html.dark body, body.dark) button[data-ag-sa-test="1"] {
        background-color: var(--onyx-selected, #252E34) !important;
        color: var(--foreground, #FFFFFF) !important;
        border-color: rgba(255, 255, 255, 0.12) !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function findSoundSettingsCard() {
    const modal = document.querySelector('.settings-modal-container');
    if (!modal) return null;
    const cards = modal.querySelectorAll('.agy-card');
    for (const card of cards) {
      const txt = String(card.textContent || '');
      if (/Enable sounds for agent|启用\s*Agent\s*提示音|启用.*提示音/i.test(txt) && /Volume|音量/i.test(txt)) {
        return card;
      }
    }
    return null;
  }

  function syncNativeVolumeFromCard(card) {
    if (!card) return;
    const slider = card.querySelector('[role="slider"], input[type="range"]');
    if (!slider) return;
    const readPct = () => {
      const min = Number(slider.getAttribute('aria-valuemin') ?? slider.min ?? 0);
      const max = Number(slider.getAttribute('aria-valuemax') ?? slider.max ?? 100);
      const raw = slider.getAttribute('aria-valuenow') ?? slider.value;
      const num = Number(raw);
      if (Number.isFinite(num) && Number.isFinite(min) && Number.isFinite(max) && max > min) {
        const pct = Math.max(0, Math.min(100, Math.round(((num - min) / (max - min)) * 100)));
        if (pct !== prefs.nativeVolumePct) {
          prefs = normalizePrefs({ ...prefs, nativeVolumePct: pct });
          const serialized = JSON.stringify(prefs);
          try { window.localStorage?.setItem(PREFS_KEY, serialized); } catch {}
          writeCookie(PREFS_KEY, serialized);
        }
      }
    };
    readPct();
    if (slider.getAttribute('data-ag-sa-vol-bound') !== '1') {
      slider.setAttribute('data-ag-sa-vol-bound', '1');
      slider.addEventListener('pointerup', () => window.setTimeout(readPct, 30));
      slider.addEventListener('change', readPct);
      slider.addEventListener('keyup', readPct);
    }
  }

  function findNativeTypography(card) {
    let titleEl = null;
    let descEl = null;
    const candidates = card.querySelectorAll('span, div, p, label');
    for (const el of candidates) {
      if (el.closest('[data-ag-sound-alerts-ui="1"]')) continue;
      if (el.children.length > 0) continue;
      const t = String(el.textContent || '').trim();
      if (!t) continue;
      if (!titleEl && /^(Enable sounds for agent|启用\s*Agent\s*提示音|Volume|音量|提示音量)$/i.test(t)) {
        titleEl = el;
      } else if (!descEl && /(Play a sound when|当需要您的操作|Set the volume|设置智能体提示音)/i.test(t)) {
        descEl = el;
      }
      if (titleEl && descEl) break;
    }
    const readStyle = (el, fallback) => {
      if (!el) return fallback;
      const cs = window.getComputedStyle(el);
      return {
        className: el.className || fallback.className,
        fontSize: cs.fontSize || fallback.fontSize,
        fontWeight: cs.fontWeight || fallback.fontWeight,
        lineHeight: cs.lineHeight || fallback.lineHeight,
        color: cs.color || fallback.color,
      };
    };
    return {
      title: readStyle(titleEl, {
        className: 'text-sm font-medium',
        fontSize: '14px',
        fontWeight: '500',
        lineHeight: '20px',
        color: 'var(--ag-dialog-item-fg, var(--foreground, inherit))',
      }),
      desc: readStyle(descEl, {
        className: 'text-xs text-muted-foreground',
        fontSize: '12px',
        fontWeight: '400',
        lineHeight: '16px',
        color: 'var(--muted-foreground, rgba(128, 128, 128, 0.85))',
      }),
    };
  }

  function syncSettingsRows() {
    const s = getStrings();
    const rowSpecs = [
      {
        rowAttr: 'data-ag-sound-mode-row',
        label: s.modeLabel,
        desc: s.modeDesc,
        cur: prefs.mode,
        opts: { off: s.modeOff, background: s.modeBackground, always: s.modeAlways },
      },
      {
        rowAttr: 'data-ag-sound-scope-row',
        label: s.scopeLabel,
        desc: s.scopeDesc,
        cur: prefs.scope,
        opts: { all: s.scopeAll, approval: s.scopeApproval, done: s.scopeDone },
      },
      {
        rowAttr: 'data-ag-sound-pack-row',
        label: s.packLabel,
        desc: s.packDesc,
        cur: prefs.pack,
        opts: { codex: s.packCodex, soft: s.packSoft, crisp: s.packCrisp, retro: s.packRetro },
      },
    ];
    for (const spec of rowSpecs) {
      const rows = document.querySelectorAll(`[${spec.rowAttr}="1"]`);
      for (const row of rows) {
        const lbl = row.querySelector('[data-ag-sa-label="1"]');
        if (lbl && lbl.textContent !== spec.label) lbl.textContent = spec.label;
        const desc = row.querySelector('[data-ag-sa-desc="1"]');
        if (desc && desc.textContent !== spec.desc) desc.textContent = spec.desc;
        const grp = row.querySelector('[data-slot="toggle-group"]');
        if (grp) {
          if (grp.getAttribute('data-ag-active-val') !== spec.cur) grp.setAttribute('data-ag-active-val', spec.cur);
          const btns = grp.querySelectorAll('button[data-ag-sa-opt]');
          for (const b of btns) {
            const val = b.getAttribute('data-ag-sa-opt');
            const on = val === spec.cur;
            if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
            const txt = spec.opts[val];
            if (txt && b.textContent !== txt) b.textContent = txt;
          }
        }
        const testBtn = row.querySelector('button[data-ag-sa-test="1"]');
        if (testBtn && testBtn.textContent !== s.testBtn) testBtn.textContent = s.testBtn;
      }
    }
  }

  function ensureSettingsRows() {
    if (destroyed || !document.querySelector('.settings-modal-container')) return;
    const card = findSoundSettingsCard();
    if (!card) return;

    syncNativeVolumeFromCard(card);
    ensureSoundAlertStyle();

    const firstRow = card.firstElementChild;
    const firstRowCs = firstRow ? window.getComputedStyle(firstRow) : null;
    const padInline = firstRowCs && parseFloat(firstRowCs.paddingLeft) > 0 ? firstRowCs.paddingLeft : '14px';
    const padBlock = firstRowCs && parseFloat(firstRowCs.paddingTop) > 0 ? firstRowCs.paddingTop : '10px';
    const typo = findNativeTypography(card);
    const s = getStrings();

    const mkSegRow = (rowAttr, initVal, initLabel, initDesc, options, onSelect, extraRightEl) => {
      const row = document.createElement('div');
      row.setAttribute(rowAttr, '1');
      row.setAttribute('data-ag-sound-alerts-ui', '1');
      row.className = 'ag-sa-row py-2 px-3 w-full bg-transparent flex justify-between gap-4 items-center';
      row.style.padding = `${padBlock} ${padInline}`;

      const leftCol = document.createElement('div');
      leftCol.className = 'ag-sa-left';
      const labelSpan = document.createElement('span');
      labelSpan.setAttribute('data-ag-sa-label', '1');
      labelSpan.className = typo.title.className;
      labelSpan.style.fontSize = typo.title.fontSize;
      labelSpan.style.fontWeight = typo.title.fontWeight;
      labelSpan.style.lineHeight = typo.title.lineHeight;
      labelSpan.style.color = typo.title.color;
      labelSpan.textContent = initLabel;
      leftCol.appendChild(labelSpan);

      const descSpan = document.createElement('span');
      descSpan.setAttribute('data-ag-sa-desc', '1');
      descSpan.className = typo.desc.className;
      descSpan.style.fontSize = typo.desc.fontSize;
      descSpan.style.fontWeight = typo.desc.fontWeight;
      descSpan.style.lineHeight = typo.desc.lineHeight;
      descSpan.style.color = typo.desc.color;
      descSpan.textContent = initDesc;
      leftCol.appendChild(descSpan);

      const rightCol = document.createElement('div');
      rightCol.className = 'ag-sa-right';
      const segGroup = document.createElement('div');
      segGroup.setAttribute('data-orientation', 'horizontal');
      segGroup.setAttribute('aria-orientation', 'horizontal');
      segGroup.setAttribute('role', 'group');
      segGroup.setAttribute('data-slot', 'toggle-group');
      segGroup.setAttribute('data-ag-theme-toggle-group', '0');
      segGroup.setAttribute('data-ag-sa-group', '1');
      segGroup.setAttribute('data-ag-active-val', initVal);

      for (const opt of options) {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('data-ag-sa-opt', opt.val);
        b.setAttribute('aria-pressed', String(initVal === opt.val));
        b.textContent = opt.label;
        b.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          onSelect(opt.val);
        });
        segGroup.appendChild(b);
      }

      rightCol.appendChild(segGroup);
      if (extraRightEl) rightCol.appendChild(extraRightEl);
      row.appendChild(leftCol);
      row.appendChild(rightCol);
      return row;
    };

    if (!card.querySelector('[data-ag-sound-mode-row="1"]')) {
      card.appendChild(mkSegRow(
        'data-ag-sound-mode-row',
        prefs.mode,
        s.modeLabel,
        s.modeDesc,
        [
          { val: 'off', label: s.modeOff },
          { val: 'background', label: s.modeBackground },
          { val: 'always', label: s.modeAlways },
        ],
        (val) => savePrefs({ mode: val })
      ));
    }

    if (!card.querySelector('[data-ag-sound-scope-row="1"]')) {
      card.appendChild(mkSegRow(
        'data-ag-sound-scope-row',
        prefs.scope,
        s.scopeLabel,
        s.scopeDesc,
        [
          { val: 'all', label: s.scopeAll },
          { val: 'approval', label: s.scopeApproval },
          { val: 'done', label: s.scopeDone },
        ],
        (val) => savePrefs({ scope: val })
      ));
    }

    if (!card.querySelector('[data-ag-sound-pack-row="1"]')) {
      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.setAttribute('data-ag-sa-test', '1');
      testBtn.textContent = s.testBtn;
      testBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        playSound('done', { force: true });
      });

      card.appendChild(mkSegRow(
        'data-ag-sound-pack-row',
        prefs.pack,
        s.packLabel,
        s.packDesc,
        [
          { val: 'codex', label: s.packCodex },
          { val: 'soft', label: s.packSoft },
          { val: 'crisp', label: s.packCrisp },
          { val: 'retro', label: s.packRetro },
        ],
        (val) => {
          savePrefs({ pack: val });
          playSound('done', { force: true });
        },
        testBtn
      ));
    }

    syncSettingsRows();
  }

  function scheduleSettingsSync() {
    if (destroyed || settingsTimer) return;
    settingsTimer = window.setTimeout(() => {
      settingsTimer = 0;
      ensureSettingsRows();
    }, 120);
  }

  const onStorage = (ev) => {
    if (ev.key !== PREFS_KEY) return;
    prefs = loadPrefs();
    syncSettingsRows();
  };

  const settingsObserver = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes' && r.attributeName === 'data-ag-lang') {
        syncSettingsRows();
        return;
      }
      if (r.type !== 'childList' || settingsTimer) continue;
      if (r.target.closest?.('[data-testid="conversation-view"], [data-markdown-root]')) continue;
      // Only the settings panel can mount or replace the sound controls.
      const modal = '.settings-modal-container';
      if (r.target.closest?.(modal) || Array.prototype.some.call(r.addedNodes, node =>
        node.nodeType === 1 && (node.matches(modal) || (node.firstElementChild && node.querySelector(modal))))) {
        scheduleSettingsSync();
        return;
      }
    }
  });
  settingsObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-ag-lang'],
    childList: true,
    subtree: true,
  });

  window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
  window.addEventListener('keydown', unlockAudio, { capture: true, passive: true });
  window.addEventListener('click', onStopClick, true);
  window.addEventListener('storage', onStorage);

  const pollTimer = window.setInterval(pollSignals, POLL_MS);
  pollSignals();
  ensureSettingsRows();

  const teardown = () => {
    destroyed = true;
    window.clearInterval(pollTimer);
    if (settingsTimer) {
      window.clearTimeout(settingsTimer);
      settingsTimer = 0;
    }
    settingsObserver.disconnect();
    window.removeEventListener('pointerdown', unlockAudio, true);
    window.removeEventListener('keydown', unlockAudio, true);
    window.removeEventListener('click', onStopClick, true);
    window.removeEventListener('storage', onStorage);
    document.querySelectorAll('[data-ag-sound-alerts-ui="1"]').forEach((el) => el.remove());
    if (audioCtx && typeof audioCtx.close === 'function') {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };
  window.__ag_teardown_sound_alerts_fn = teardown;
  if (typeof ctx?.onCleanup === 'function') ctx.onCleanup(teardown);
})(typeof ctx !== 'undefined' ? ctx : (typeof boot !== 'undefined' ? boot : {}));
/* __AG_PLUGIN_SOUND_ALERTS_END__ */
