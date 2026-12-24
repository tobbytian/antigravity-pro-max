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
        const actionRow = findNativeActionRow(anchor);
        if (!actionRow) return;
        let turn = turnTimeCache.get(anchor);
        if (!turn) {
          const resolveTurnProps = (el) => {
            if (!el) return null;
            const legacy = findProps(el, p => Array.isArray(p.container?.steps) && typeof p.isRunning === 'boolean');
            if (legacy) return legacy;
            const base =
              findProps(el, p => Array.isArray(p.container?.steps) && Object.hasOwn(p, 'continuesIntoNextTurn')) ||
              findProps(el, p => Array.isArray(p.container?.steps));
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
          const props = resolveTurnProps(anchor);
          turn = props && completedTurn(props);
          if (turn) turnTimeCache.set(anchor, turn);
        }
        if (turn && renderLabel(anchor, turn.answerAt, turn.answerAt - turn.sentAt, english, actionRow)) seen.add(anchor);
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
