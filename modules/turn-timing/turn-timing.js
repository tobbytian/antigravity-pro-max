/* __AG_PLUGIN_TURN_TIMING_START__ */
((ctx) => {
  if (typeof window === 'undefined' || window.top !== window || window.location.protocol === 'plugin:') return;
  const config = ctx?.modules?.turnTiming;
  if (ctx?.config?.enabled === false || config?.enabled !== true) return;

  const format = typeof config.format === 'string' && config.format.trim()
    ? config.format.trim().slice(0, 64)
    : 'MM-DD HH:mm:ss';
  const userSelector = '[data-testid="user-input-step"]';
  const responseSelector = '[data-testid="agent-response"]';
  const viewSelector = '[data-testid="conversation-view"], [data-testid="side-question-tab-conversation"], [data-testid="subagent-tab-conversation"]';
  const labelClass = 'ag-turn-timing';
  const excludedActionAncestors = '[role="dialog"], [data-testid="changed-files-card"], [data-testid="turn-cards-container"], [data-testid="step-plan"], [data-testid="step-plan-chip"], [data-ag-turn-activity-bar]';
  const failedStepStatuses = new Set(['canceled', 'error', 'interrupted']);
  const labels = new Map();
  const turns = agNativeTurn.watch(anchor => {
    // Streamed tokens do not change a completion timestamp.
    if (labels.has(anchor) || !agNativeTurn.read(anchor)?.state.running) schedule();
  });
  const userTimeCache = new WeakMap();
  const { findProps } = agNativeTurn;

  function timestamp(value) {
    if (typeof value === 'string') return Date.parse(value);
    if (value instanceof Date) return value.getTime();
    if (value?.seconds == null) return NaN;
    return Number(value.seconds) * 1000 + Math.floor(Number(value.nanos || 0) / 1e6);
  }

  function formatTime(ms) {
    const date = new Date(ms);
    const pad = number => String(number).padStart(2, '0');
    const fields = {
      YYYY: String(date.getFullYear()).padStart(4, '0'),
      YY: pad(date.getFullYear() % 100),
      MM: pad(date.getMonth() + 1),
      DD: pad(date.getDate()),
      HH: pad(date.getHours()),
      hh: pad(date.getHours() % 12 || 12),
      mm: pad(date.getMinutes()),
      ss: pad(date.getSeconds()),
      A: date.getHours() < 12 ? 'AM' : 'PM',
    };
    return format.replace(/\[([^\]]*)\]|YYYY|YY|MM|DD|HH|hh|mm|ss|A/g, (token, literal) => literal ?? fields[token]);
  }

  function formatDuration(ms, english) {
    const seconds = Math.floor(ms / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    if (english) {
      if (seconds === 0) return '<1s';
      return [hours && `${hours}h`, (hours || minutes) ? `${minutes}m` : '', `${seconds % 60}s`]
        .filter(Boolean).join(' ');
    }
    if (seconds === 0) return '<1秒';
    return [hours && `${hours}小时`, (hours || minutes) ? `${minutes}分` : '', `${seconds % 60}秒`]
      .filter(Boolean).join('');
  }

  function stepKind(step) {
    return step?.step?.case || step?.type;
  }

  function completedTurn({ container, state, continuesIntoNextTurn }) {
    if (state.status !== 'idle' || continuesIntoNextTurn) return null;
    let sentAt = NaN;
    let answerAt = NaN;
    let hasUser = false;
    for (const step of container.steps) {
      const kind = stepKind(step);
      if (agNativeTurn.isUser(step)) {
        if (hasUser) break;
        hasUser = true;
        sentAt = timestamp(step.metadata?.createdAt);
      } else if (kind === 'plannerResponse' || kind === 15 || kind === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE') {
        const answer = step.step?.value || step.plannerResponse;
        if (agNativeTurn.statusOf(step) !== 'done') {
          answerAt = NaN;
          continue;
        }
        if (answer?.response || answer?.modifiedResponse || answer?.media?.length) {
          answerAt = timestamp(step.metadata?.completedAt ?? step.metadata?.finishedGeneratingAt);
        }
      } else if (failedStepStatuses.has(agNativeTurn.statusOf(step))) {
        answerAt = NaN;
      }
    }
    return Number.isFinite(sentAt) && answerAt >= sentAt ? { sentAt, answerAt } : null;
  }

  function isVisible(el) {
    if (!el || el.hidden) return false;
    return typeof el.getClientRects !== 'function' || el.getClientRects().length > 0;
  }

  function isHorizontalFlex(el) {
    if (!el || typeof window.getComputedStyle !== 'function') return false;
    try {
      const style = window.getComputedStyle(el);
      return Boolean(style?.display?.includes('flex') && style.flexDirection !== 'column' && style.flexDirection !== 'column-reverse');
    } catch { return false; }
  }

  function isActionButton(btn) {
    if (!btn || btn.tagName?.toLowerCase?.() !== 'button' || !isVisible(btn)) return false;
    if (btn.closest(excludedActionAncestors) || btn.closest(`.${labelClass}`)) return false;
    return Boolean(btn.querySelector('svg') || btn.getAttribute('aria-label') || btn.getAttribute('title'));
  }

  function hasInlineTimeNode(container, excludeEl) {
    return [...(container?.children || [])].some(child =>
      child !== excludeEl && !child.classList?.contains(labelClass) && !child.querySelector('button') &&
      Boolean(child.textContent?.trim()));
  }

  function actionRowIn(root) {
    if (!root || !isVisible(root) || root.matches?.(excludedActionAncestors)) return null;
    const buttons = [...root.querySelectorAll('button')].filter(isActionButton);
    if (buttons.length < 2 || buttons.length > 8) return null;
    const candidates = [root, ...root.querySelectorAll('div, footer')].filter(el => {
      if (el.matches?.(excludedActionAncestors) || el.closest?.(`.${labelClass}`) || !isVisible(el)) return false;
      return buttons.every(btn => el.contains(btn));
    });
    const inner = candidates[candidates.length - 1] || null;
    if (!inner) return null;
    const parent = inner.parentElement;
    if (parent && root.contains(parent) && parent !== root.parentElement && isHorizontalFlex(parent) && hasInlineTimeNode(parent, inner)) {
      return parent;
    }
    return inner;
  }

  function findNativeActionRow(anchor) {
    let sib = anchor.nextElementSibling;
    for (let steps = 0; sib && steps < 6; sib = sib.nextElementSibling, steps++) {
      if (sib.classList?.contains(labelClass)) continue;
      if (sib.matches?.(`${userSelector}, ${responseSelector}`)) break;
      const row = actionRowIn(sib);
      if (row) return row;
    }
    return null;
  }

  function syncNativeTextStyle(label, actionRow) {
    if (!actionRow || typeof window.getComputedStyle !== 'function') return;
    const sample = [...actionRow.querySelectorAll('time, span, div')].find(el =>
      !el.classList?.contains(labelClass) && !el.closest(`.${labelClass}`) &&
      !el.querySelector('button, svg') && el.tagName?.toLowerCase?.() !== 'button' &&
      Boolean(el.textContent?.trim()) && isVisible(el));
    if (!sample) return;
    try {
      const cs = window.getComputedStyle(sample);
      if (cs.fontFamily) label.style.fontFamily = cs.fontFamily;
      if (cs.fontSize) label.style.fontSize = cs.fontSize;
      if (cs.fontWeight) label.style.fontWeight = cs.fontWeight;
      if (cs.lineHeight) label.style.lineHeight = cs.lineHeight;
      if (cs.letterSpacing) label.style.letterSpacing = cs.letterSpacing;
      if (cs.color) label.style.color = cs.color;
      const rowCs = window.getComputedStyle(actionRow);
      const rowGap = parseFloat(rowCs?.columnGap || rowCs?.gap) || 0;
      const sampleMargin = parseFloat(cs.marginInlineStart || cs.marginLeft) || 0;
      if (rowGap > 0) {
        label.style.marginInlineStart = '0px';
        label.style.gap = `${rowGap}px`;
      } else if (sampleMargin > 0) {
        label.style.marginInlineStart = `${sampleMargin}px`;
        label.style.gap = `${sampleMargin}px`;
      }
    } catch {}
  }

  const syncedRows = new WeakSet();

  function renderLabel(anchor, at, duration, english, targetRow = null) {
    if (!Number.isFinite(at) || Math.abs(at) > 8.64e15) return false;
    const previous = labels.get(anchor);
    const inline = duration != null && Boolean(targetRow);
    const label = previous?.element || document.createElement(inline ? 'span' : 'div');
    const nextClass = duration == null
      ? `${labelClass} ${labelClass}--sent`
      : `${labelClass} ${labelClass}--inline`;
    if (label.className !== nextClass) label.className = nextClass;
    const changed = previous?.at !== at || previous?.duration !== duration || previous?.english !== english;
    if (changed) {
      const time = document.createElement('time');
      time.dateTime = new Date(at).toISOString();
      time.textContent = formatTime(at);
      const fullTime = new Date(at).toLocaleString(english ? 'en' : 'zh-CN');
      if (duration == null) {
        time.title = `${english ? 'Sent at' : '发送时间'} ${fullTime}`;
        label.replaceChildren(time);
      } else {
        time.title = `${english ? 'Finished at' : '完成时间'} ${fullTime}`;
        label.replaceChildren(`${english ? 'Took' : '用时'} ${formatDuration(duration, english)}`, time);
      }
      labels.set(anchor, { element: label, at, duration, english });
    }
    if (duration == null) {
      if (label.parentElement !== anchor) anchor.append(label);
    } else if (targetRow) {
      if (changed || !syncedRows.has(targetRow) || label.parentElement !== targetRow) {
        syncNativeTextStyle(label, targetRow);
        syncedRows.add(targetRow);
      }
      if (label.parentElement !== targetRow || targetRow.lastElementChild !== label) targetRow.append(label);
    }
    return true;
  }

  function render() {
    if (document.hidden) return;
    const agLang = String(document.documentElement?.getAttribute?.('data-ag-lang') || '').trim().toLowerCase();
    const nativeLang = String(document.documentElement?.lang || '').trim().toLowerCase();
    const english = agLang
      ? agLang === 'en'
      : !(nativeLang.startsWith('zh') || nativeLang.startsWith('ja')) &&
        ((window.__ag_runtime_ui_lang || ctx.config.installedLocale) === 'en' || ctx.config.installedLocale === 'none');
    const seen = new Set();
    const responses = new Set();
    document.querySelectorAll(`${userSelector}, ${responseSelector}`).forEach(anchor => {
      if (!anchor.closest(viewSelector)) return;
      if (anchor.matches(userSelector)) {
        let sentAt = userTimeCache.get(anchor);
        if (sentAt === undefined) {
          const props = findProps(anchor, p => p.userStep || (p.step?.$typeName?.endsWith('UserInput') && p.metadata));
          const step = props?.userStep;
          if (props?.sendError || (step?.step?.value || props?.step)?.isQueuedMessage) return;
          sentAt = timestamp((step?.metadata || props?.metadata)?.createdAt);
          if (Number.isFinite(sentAt)) userTimeCache.set(anchor, sentAt);
        }
        if (renderLabel(anchor, sentAt, null, english)) seen.add(anchor);
      } else {
        const props = agNativeTurn.read(anchor);
        responses.add(anchor);
        turns.sync(anchor, props);
        if (!props || props.state.running) return;
        const actionRow = findNativeActionRow(anchor);
        if (!actionRow) return;
        const turn = completedTurn(props);
        if (turn && renderLabel(anchor, turn.answerAt, turn.answerAt - turn.sentAt, english, actionRow)) seen.add(anchor);
      }
    });
    turns.prune(responses);
    for (const [anchor, { element }] of labels) {
      if (!seen.has(anchor)) {
        element.remove();
        labels.delete(anchor);
      }
    }
  }

  let timer = 0;
  function schedule() {
    if (timer || document.hidden) return;
    timer = window.setTimeout(() => {
      timer = 0;
      render();
    }, 100);
  }
  const observer = new MutationObserver(records => {
    if (records.some(record => !record.target.closest?.(`.${labelClass}, [data-ag-turn-activity-bar]`) &&
      [...record.addedNodes, ...record.removedNodes].some(node => !node.classList?.contains(labelClass)))) schedule();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('visibilitychange', schedule);
  // A native status update can commit without changing the chat DOM.
  const refreshTimer = window.setInterval(() => { if (!document.hidden) turns.poll(); }, 1000);
  ctx.onCleanup(() => {
    turns.prune();
    observer.disconnect();
    window.clearTimeout(timer);
    window.clearInterval(refreshTimer);
    document.removeEventListener('visibilitychange', schedule);
    for (const { element } of labels.values()) element.remove();
    labels.clear();
  });
  render();
})(typeof ctx !== 'undefined' ? ctx : undefined);
/* __AG_PLUGIN_TURN_TIMING_END__ */
