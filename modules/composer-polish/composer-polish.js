/* __AG_PLUGIN_COMPOSER_POLISH_START__ */
((ctx) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.top !== window || window.location?.protocol === 'plugin:') return;
  if (ctx?.config?.enabled === false) return;

  if (typeof window.__ag_teardown_composer_polish_fn === 'function') {
    try { window.__ag_teardown_composer_polish_fn(); } catch {}
  }
  if (ctx?.modules?.composerPolish === false || ctx?.config?.userModules?.composerPolish === false) return;

  const VIEW_SELECTOR = '[data-testid="conversation-view"], [data-testid="side-question-tab-conversation"], [data-testid="subagent-tab-conversation"]';
  const COMPOSER_SELECTOR = '[data-testid="agent-input-box"], .surface-composer, [id="antigravity.agentSidePanelInputBox"]';
  const THINKING_SELECTOR = '[data-testid="thinking-block"]';
  const RELEVANT_SELECTOR = `${VIEW_SELECTOR}, ${COMPOSER_SELECTOR}, ${THINKING_SELECTOR}`;
  const BADGE_CLASS = 'cds-thinking-duration';

  const composerCleanups = new Map();
  const thinkingBadges = new Map();
  const resolvedDurations = new WeakMap();
  const observedTiming = new WeakMap();
  let scanTimer = 0;

  function isEnglish() {
    const lang = window.__ag_runtime_ui_lang || ctx?.config?.installedLocale || document.documentElement?.lang || 'zh';
    return String(lang).toLowerCase().startsWith('en') || ctx?.modules?.i18n === false;
  }

  function isVisible(el) {
    if (!el || !el.isConnected || el.hidden) return false;
    return typeof el.getClientRects !== 'function' || el.getClientRects().length > 0;
  }

  function timestampMs(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') return Date.parse(value);
    if (value instanceof Date) return value.getTime();
    if (value?.seconds == null) return NaN;
    return Number(value.seconds) * 1000 + Math.floor(Number(value.nanos || 0) / 1e6);
  }

  function findReactProps(element, matches) {
    if (!element) return null;
    const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'));
    let fiber = key && element[key];
    for (let depth = 0; fiber && depth < 30; depth++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (props && matches(props)) return props;
    }
    return null;
  }

  function formatThinkingDuration(ms, english) {
    const totalSec = Math.max(0, Math.round(ms / 1000));
    if (totalSec < 1) return english ? 'Thought for <1s' : '思考了 <1 秒';
    if (totalSec < 60) return english ? `Thought for ${totalSec}s` : `思考了 ${totalSec} 秒`;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (english) {
      return secs > 0 ? `Thought for ${mins}m ${secs}s` : `Thought for ${mins}m`;
    }
    return secs > 0 ? `思考了 ${mins} 分 ${secs} 秒` : `思考了 ${mins} 分`;
  }

  function resolveComposerVisualTarget(composer) {
    const card = composer.querySelector('.surface-composer-card');
    return card && isVisible(card) ? card : composer;
  }

  function bindComposerDragGlow(composer) {
    if (!composer || composerCleanups.has(composer)) return;
    let dragDepth = 0;

    const setDragActive = (active) => {
      const target = resolveComposerVisualTarget(composer);
      if (active) {
        target.setAttribute('data-cds-drag-active', 'true');
      } else {
        target.removeAttribute('data-cds-drag-active');
        composer.removeAttribute('data-cds-drag-active');
      }
    };

    const onDragEnter = (e) => {
      if (!e?.dataTransfer) return;
      dragDepth += 1;
      if (dragDepth > 0) setDragActive(true);
    };

    const onDragLeave = () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setDragActive(false);
    };

    const onDragReset = () => {
      dragDepth = 0;
      setDragActive(false);
    };

    composer.addEventListener('dragenter', onDragEnter, { passive: true });
    composer.addEventListener('dragleave', onDragLeave, { passive: true });
    composer.addEventListener('drop', onDragReset, { passive: true });
    composer.addEventListener('dragend', onDragReset, { passive: true });

    composerCleanups.set(composer, () => {
      composer.removeEventListener('dragenter', onDragEnter);
      composer.removeEventListener('dragleave', onDragLeave);
      composer.removeEventListener('drop', onDragReset);
      composer.removeEventListener('dragend', onDragReset);
      setDragActive(false);
    });
  }

  function syncComposers() {
    const active = new Set();
    document.querySelectorAll(COMPOSER_SELECTOR).forEach((el) => {
      if (isVisible(el)) {
        active.add(el);
        bindComposerDragGlow(el);
      }
    });
    for (const [el, teardown] of composerCleanups) {
      if (!el.isConnected || !active.has(el)) {
        teardown();
        composerCleanups.delete(el);
      }
    }
  }

  function findThinkingToggle(block) {
    if (!block) return null;
    const expandedBtn = block.querySelector('button[aria-expanded]');
    if (expandedBtn && isVisible(expandedBtn)) return expandedBtn;
    const anyBtn = block.querySelector('button');
    if (anyBtn && isVisible(anyBtn)) return anyBtn;
    return null;
  }

  function extractThinkingDurationMs(block) {
    const stepProps = findReactProps(block, (p) => p.step || p.thinkingDurationMs != null || p.durationMs != null);
    if (stepProps) {
      const explicitMs = Number(stepProps.thinkingDurationMs ?? stepProps.durationMs);
      if (Number.isFinite(explicitMs) && explicitMs >= 0) return explicitMs;
      const meta = stepProps.step?.metadata || stepProps.metadata;
      const start = timestampMs(meta?.createdAt);
      const end = timestampMs(meta?.completedAt ?? meta?.finishedGeneratingAt);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) return end - start;
    }

    const response = block.closest('[data-testid="agent-response"]');
    const turnProps = response && findReactProps(response, (p) => Array.isArray(p.container?.steps));
    if (turnProps) {
      for (const step of turnProps.container.steps) {
        const kind = step?.step?.case || step?.type;
        if (kind === 'plannerResponse' || kind === 15 || kind === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE') {
          const val = step.step?.value || step.plannerResponse;
          if (val?.thinking || val?.thought) {
            const start = timestampMs(step.metadata?.createdAt);
            const end = timestampMs(step.metadata?.completedAt ?? step.metadata?.finishedGeneratingAt);
            if (Number.isFinite(start) && Number.isFinite(end) && end >= start) return end - start;
          }
        }
      }
    }

    // Fallback: track live observation window if collapsed without metadata timestamps
    const toggle = findThinkingToggle(block);
    const isCollapsed = toggle?.getAttribute('aria-expanded') === 'false';
    let rec = observedTiming.get(block);
    if (!rec) {
      rec = { startAt: Date.now(), endAt: isCollapsed ? Date.now() : NaN };
      observedTiming.set(block, rec);
    } else if (isCollapsed && !Number.isFinite(rec.endAt)) {
      rec.endAt = Date.now();
    }
    if (Number.isFinite(rec.endAt) && rec.endAt >= rec.startAt) {
      return rec.endAt - rec.startAt;
    }
    return NaN;
  }

  function nativeTextAlreadyHasDuration(toggle) {
    if (!toggle) return false;
    let raw = '';
    for (const node of toggle.childNodes) {
      if (node.nodeType === 1 && node.classList?.contains(BADGE_CLASS)) continue;
      raw += ` ${node.textContent || ''}`;
    }
    return /\b\d+\s*(s|sec|seconds?|m|min|minutes?)\b|\d+\s*(秒|分)/i.test(raw);
  }

  function syncThinkingBlocks() {
    const english = isEnglish();
    const seen = new Set();

    document.querySelectorAll(VIEW_SELECTOR).forEach((view) => {
      if (!isVisible(view)) return;
      view.querySelectorAll(THINKING_SELECTOR).forEach((block) => {
        if (!isVisible(block)) return;
        const toggle = findThinkingToggle(block);
        if (!toggle || toggle.getAttribute('aria-expanded') !== 'false') return;

        let badge = thinkingBadges.get(block);
        let durationMs;
        if (resolvedDurations.has(block)) {
          durationMs = resolvedDurations.get(block);
          if (durationMs === null) return;
        } else {
          if (nativeTextAlreadyHasDuration(toggle)) {
            resolvedDurations.set(block, null);
            return;
          }
          durationMs = extractThinkingDurationMs(block);
          if (!Number.isFinite(durationMs)) return;
          resolvedDurations.set(block, durationMs);
        }

        seen.add(block);
        const text = formatThinkingDuration(durationMs, english);
        if (!badge || !badge.isConnected) {
          badge = document.createElement('span');
          badge.className = BADGE_CLASS;
          thinkingBadges.set(block, badge);
        }
        if (badge.textContent !== text) badge.textContent = text;
        if (badge.parentElement !== toggle) toggle.appendChild(badge);
      });
    });

    for (const [block, badge] of thinkingBadges) {
      if (!block.isConnected || !seen.has(block)) {
        badge.remove();
        thinkingBadges.delete(block);
      }
    }
  }

  function render() {
    if (document.hidden) return;
    syncComposers();
    syncThinkingBlocks();
  }

  function schedule() {
    if (document.hidden || scanTimer) return;
    scanTimer = window.setTimeout(() => {
      scanTimer = 0;
      render();
    }, 250);
  }

  function isRelevantMutation(r) {
    if (r.attributeName === 'data-ag-lang') return true;
    const target = r.target;
    if (target.closest?.('.' + BADGE_CLASS)) return false;
    if (r.type === 'attributes') return Boolean(target.closest?.(THINKING_SELECTOR));
    // The editor's own text and streamed Markdown do not change drag bindings.
    for (const nodes of [r.addedNodes, r.removedNodes]) {
      for (const node of nodes) {
        if (node.nodeType !== 1 || node.classList?.contains(BADGE_CLASS)) continue;
        if (target.closest?.(THINKING_SELECTOR) || node.matches(RELEVANT_SELECTOR) ||
            (node.firstElementChild && node.querySelector(RELEVANT_SELECTOR))) return true;
      }
    }
    return false;
  }

  const observer = new MutationObserver((records) => {
    if (document.hidden) return;
    if (!scanTimer && records.some(isRelevantMutation)) schedule();
  });

  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'data-ag-lang'] });
  document.addEventListener('visibilitychange', schedule);

  function cleanup() {
    observer.disconnect();
    document.removeEventListener('visibilitychange', schedule);
    if (scanTimer) window.clearTimeout(scanTimer);
    scanTimer = 0;
    for (const teardown of composerCleanups.values()) {
      try { teardown(); } catch {}
    }
    composerCleanups.clear();
    for (const badge of thinkingBadges.values()) {
      badge.remove();
    }
    thinkingBadges.clear();
    if (window.__ag_teardown_composer_polish_fn === cleanup) {
      delete window.__ag_teardown_composer_polish_fn;
    }
  }

  window.__ag_teardown_composer_polish_fn = cleanup;
  ctx?.onCleanup?.(cleanup);

  render();
})(typeof ctx !== 'undefined' ? ctx : undefined);
/* __AG_PLUGIN_COMPOSER_POLISH_END__ */
