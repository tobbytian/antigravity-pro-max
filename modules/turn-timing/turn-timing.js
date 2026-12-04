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
  const failedStepStatuses = new Set([6, 7, 12, 'CORTEX_STEP_STATUS_CANCELED', 'CORTEX_STEP_STATUS_ERROR', 'CORTEX_STEP_STATUS_INTERRUPTED']);
  const labels = new Map();
  const userTimeCache = new WeakMap();
  const turnTimeCache = new WeakMap();

  // Antigravity attaches the rendered step and turn to the React ancestors of these two rows.
  function findProps(element, matches) {
    const key = Object.keys(element).find(name => name.startsWith('__reactFiber$'));
    let fiber = key && element[key];
    for (let depth = 0; fiber && depth < 30; depth++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (props && matches(props)) return props;
    }
    return null;
  }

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

  function formatDuration(ms) {
    const seconds = Math.floor(ms / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    if (seconds === 0) return '<1s';
    return [hours && `${hours}h`, (hours || minutes) ? `${minutes}m` : '', `${seconds % 60}s`]
      .filter(Boolean).join(' ');
  }

  function stepKind(step) {
    return step?.step?.case || step?.type;
  }

  function completedTurn({ container, isRunning, continuesIntoNextTurn }) {
    if ((container.isLatest && isRunning) || continuesIntoNextTurn) return null;
    let sentAt = NaN;
    let answerAt = NaN;
    let hasUser = false;
    for (const step of container.steps) {
      const kind = stepKind(step);
      if (kind === 'userInput' || kind === 14 || kind === 'CORTEX_STEP_TYPE_USER_INPUT') {
        if (hasUser) break;
        hasUser = true;
        sentAt = timestamp(step.metadata?.createdAt);
      } else if (kind === 'plannerResponse' || kind === 15 || kind === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE') {
        const answer = step.step?.value || step.plannerResponse;
        if (step.status !== 3 && step.status !== 'CORTEX_STEP_STATUS_DONE') {
          answerAt = NaN;
          continue;
        }
        if (answer?.response || answer?.modifiedResponse || answer?.media?.length) {
          answerAt = timestamp(step.metadata?.completedAt ?? step.metadata?.finishedGeneratingAt);
        }
      } else if (failedStepStatuses.has(step?.status)) {
        answerAt = NaN;
      }
    }
    return Number.isFinite(sentAt) && answerAt >= sentAt ? { sentAt, answerAt } : null;
  }

  function renderLabel(anchor, at, duration, english) {
    if (!Number.isFinite(at) || Math.abs(at) > 8.64e15) return false;
    const previous = labels.get(anchor);
    const label = previous?.element || document.createElement('div');
    if (!previous) label.className = duration == null ? `${labelClass} ${labelClass}--sent` : labelClass;
    if (previous?.at !== at || previous?.duration !== duration || previous?.english !== english) {
      const time = document.createElement('time');
      time.dateTime = new Date(at).toISOString();
      time.textContent = formatTime(at);
      const fullTime = new Date(at).toLocaleString(english ? 'en' : 'zh-CN');
      if (duration == null) {
        time.title = `${english ? 'Sent at' : '发送时间'} ${fullTime}`;
        label.replaceChildren(time);
      } else {
        time.title = `${english ? 'Finished at' : '完成时间'} ${fullTime}`;
        const sep = document.createElement('span');
        sep.className = 'ag-turn-timing__sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '·';
        label.replaceChildren(`${english ? 'Took' : '用时'} ${formatDuration(duration)}`, sep, time);
      }
      labels.set(anchor, { element: label, at, duration, english });
    }
    if (duration == null && label.parentElement !== anchor) anchor.append(label);
    if (duration != null && anchor.nextElementSibling !== label) anchor.after(label);
    return true;
  }

  function render() {
    if (document.hidden) return;
    const english = (window.__ag_runtime_ui_lang || ctx.config.installedLocale) === 'en' || ctx.modules?.i18n === false;
    const seen = new Set();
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
        let turn = turnTimeCache.get(anchor);
        if (!turn) {
          const props = findProps(anchor, p => Array.isArray(p.container?.steps) && typeof p.isRunning === 'boolean');
          turn = props && completedTurn(props);
          if (turn) turnTimeCache.set(anchor, turn);
        }
        if (turn && renderLabel(anchor, turn.answerAt, turn.answerAt - turn.sentAt, english)) seen.add(anchor);
      }
    });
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
    if (records.some(record => !record.target.closest?.(`.${labelClass}`) &&
      [...record.addedNodes, ...record.removedNodes].some(node => !node.classList?.contains(labelClass)))) schedule();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('visibilitychange', schedule);
  // A native status update can commit without changing the chat DOM.
  const refreshTimer = window.setInterval(render, 1000);
  ctx.onCleanup(() => {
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
