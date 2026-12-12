/* __AG_PLUGIN_CLAUDE_MOTION_START__ */
((ctx) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.top !== window || window.location?.protocol === 'plugin:') return;
  if (ctx?.config?.enabled === false) return;

  if (typeof window.__ag_teardown_claude_motion_fn === 'function') {
    try { window.__ag_teardown_claude_motion_fn(); } catch {}
  }
  if (ctx?.modules?.claudeMotion === false || ctx?.config?.userModules?.claudeMotion === false) return;

  const VIEW_SELECTOR = '[data-testid="conversation-view"], [data-testid="side-question-tab-conversation"], [data-testid="subagent-tab-conversation"]';
  const MAIN_VIEW_SELECTOR = '[data-testid="conversation-view"]';
  const COMPOSER_SELECTOR = '[data-testid="agent-input-box"], .surface-composer, [id="antigravity.agentSidePanelInputBox"]';
  const STATUS_SELECTOR = '[data-testid="ephemeral-tool-status"], [data-testid="thinking-indicator"]';
  const STRUCTURE = `${VIEW_SELECTOR}, ${COMPOSER_SELECTOR}, ${STATUS_SELECTOR}, [data-ag-turn-activity-bar]`;
  const JUMP_THRESHOLD_PX = 140;

  const enhancedStatusNodes = new Set();

  let activeMainView = null;
  let mainScrollEl = null;
  let mainScrollHandler = null;
  let activeComposerEl = null;
  let composerRo = null;
  let cachedComposerRect = null;
  let lastPillLeft = '';
  let lastPillTop = '';

  let jumpPill = null;
  let rafId = 0;
  let scrollRafId = 0;
  let scanTimer = 0;

  function isEnglish() {
    const lang = window.__ag_runtime_ui_lang || ctx?.config?.installedLocale || document.documentElement?.lang || 'zh';
    return String(lang).toLowerCase().startsWith('en') || ctx?.modules?.i18n === false;
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  }

  function isVisible(el) {
    if (!el || !el.isConnected || el.hidden) return false;
    return typeof el.getClientRects !== 'function' || el.getClientRects().length > 0;
  }

  function isScrollableElement(el) {
    if (!el || !el.isConnected || typeof window.getComputedStyle !== 'function') return false;
    if (el.scrollHeight <= el.clientHeight + 8) return false;
    const cs = window.getComputedStyle(el);
    return cs.overflowY === 'auto' || cs.overflowY === 'scroll' || cs.overflowY === 'overlay';
  }

  function findMainConversationView() {
    const views = document.querySelectorAll(MAIN_VIEW_SELECTOR);
    for (const v of views) {
      if (!v.closest('[data-testid="subagent-tab-conversation"]') && isVisible(v)) return v;
    }
    return null;
  }

  function findChatScrollContainer(view) {
    if (!view) return null;
    if (isScrollableElement(view)) return view;
    let cur = view.parentElement;
    for (let depth = 0; cur && cur !== document.body && depth < 12; depth++, cur = cur.parentElement) {
      if (isScrollableElement(cur)) return cur;
    }
    return view.scrollHeight > view.clientHeight + 8 ? view : null;
  }

  function findActiveComposer() {
    const candidates = document.querySelectorAll(COMPOSER_SELECTOR);
    for (const el of candidates) {
      if (!el.closest('[data-testid="subagent-tab-conversation"]') && isVisible(el)) return el;
    }
    return null;
  }

  function isConversationRunning(composer) {
    if (!composer) return false;
    const btns = composer.querySelectorAll('button[aria-label], button[title], button[data-testid]');
    for (const btn of btns) {
      const tid = String(btn.getAttribute('data-testid') || '').toLowerCase();
      const label = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''}`;
      if (tid.includes('stop') || tid.includes('cancel') || /\b(stop|cancel|abort)\b|停止|取消|中断/i.test(label)) {
        if (isVisible(btn)) return true;
      }
    }
    return false;
  }

  function clearStatusEnhancements() {
    for (const el of enhancedStatusNodes) {
      if (el.isConnected) el.classList.remove('cds-shimmer-text-shine');
    }
    enhancedStatusNodes.clear();
  }

  function findTextTarget(root) {
    if (!root || !isVisible(root)) return null;
    if (root.matches('span, div, p') && root.children.length === 0 && root.textContent?.trim()) {
      return root;
    }
    const leaves = root.querySelectorAll('span, div, p');
    for (const el of leaves) {
      if (el.children.length > 0 || el.closest('button, input, textarea, pre, code')) continue;
      if (el.textContent?.trim() && isVisible(el)) return el;
    }
    return null;
  }

  function syncActiveStatusIndicators() {
    const activeNodes = new Set();
    const running = isConversationRunning(activeComposerEl);

    document.querySelectorAll(VIEW_SELECTOR).forEach((view) => {
      if (!isVisible(view)) return;
      view.querySelectorAll(STATUS_SELECTOR).forEach((node) => {
        if (!isVisible(node) || node.closest('[data-ag-turn-activity-fold]')) return;
        const textTarget = findTextTarget(node);
        if (!textTarget) return;
        activeNodes.add(textTarget);
        if (!textTarget.classList.contains('cds-shimmer-text-shine')) {
          textTarget.classList.add('cds-shimmer-text-shine');
          enhancedStatusNodes.add(textTarget);
        }
      });

      if (running) {
        view.querySelectorAll('[data-ag-turn-activity-bar] [data-ag-turn-running="1"]').forEach((btn) => {
          const caption = btn.querySelector('[data-ag-turn-caption]') || findTextTarget(btn);
          if (caption && isVisible(caption)) {
            activeNodes.add(caption);
            if (!caption.classList.contains('cds-shimmer-text-shine')) {
              caption.classList.add('cds-shimmer-text-shine');
              enhancedStatusNodes.add(caption);
            }
          }
        });
      }
    });

    for (const el of enhancedStatusNodes) {
      if (!el.isConnected || !activeNodes.has(el)) {
        el.classList.remove('cds-shimmer-text-shine');
        enhancedStatusNodes.delete(el);
      }
    }
  }

  function ensureJumpPill() {
    if (jumpPill && jumpPill.isConnected) return jumpPill;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cds-jump-bottom-pill cds-pill-pop-up';
    btn.hidden = true;

    const icon = document.createElement('span');
    icon.className = 'cds-jump-bottom-pill__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M8 3.25v9.5M4.25 9.25 8 13l3.75-3.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const label = document.createElement('span');
    label.className = 'cds-jump-bottom-pill__label';

    btn.append(icon, label);
    btn.addEventListener('click', () => {
      const target = mainScrollEl && mainScrollEl.isConnected
        ? mainScrollEl
        : findChatScrollContainer(findMainConversationView());
      if (!target) return;
      target.scrollTo({
        top: target.scrollHeight,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    });

    document.body.appendChild(btn);
    jumpPill = btn;
    return btn;
  }

  function applyPillPosition(pill, rect) {
    if (!rect) return;
    const centerX = `${Math.round(rect.left + rect.width / 2)}px`;
    const topY = `${Math.round(Math.max(16, rect.top - 42))}px`;
    if (lastPillLeft !== centerX) {
      pill.style.left = centerX;
      lastPillLeft = centerX;
    }
    if (lastPillTop !== topY) {
      pill.style.top = topY;
      lastPillTop = topY;
    }
  }

  function syncJumpPill(forceMeasureComposer = false) {
    const pill = ensureJumpPill();
    const labelText = isEnglish() ? 'Jump to bottom' : '回到底部';
    if (pill.getAttribute('aria-label') !== labelText) {
      pill.setAttribute('aria-label', labelText);
    }
    const labelNode = pill.querySelector('.cds-jump-bottom-pill__label');
    if (labelNode && labelNode.textContent !== labelText) labelNode.textContent = labelText;

    const scroller = mainScrollEl && mainScrollEl.isConnected ? mainScrollEl : null;
    const composer = activeComposerEl && activeComposerEl.isConnected ? activeComposerEl : null;
    if (!scroller || !composer || !isVisible(scroller)) {
      if (!pill.hidden) pill.hidden = true;
      return;
    }

    const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (distanceFromBottom <= JUMP_THRESHOLD_PX) {
      if (!pill.hidden) pill.hidden = true;
      return;
    }

    const wasHidden = pill.hidden;
    if (forceMeasureComposer || wasHidden || !cachedComposerRect) {
      cachedComposerRect = composer.getBoundingClientRect();
    }
    applyPillPosition(pill, cachedComposerRect);
    if (wasHidden) {
      pill.hidden = false;
    }
  }

  function scheduleScrollSync() {
    if (document.hidden || rafId || scrollRafId) return;
    scrollRafId = window.requestAnimationFrame(() => {
      scrollRafId = 0;
      if (!document.hidden) syncJumpPill(false);
    });
  }

  function detachMainScroller() {
    if (mainScrollEl && mainScrollHandler) {
      mainScrollEl.removeEventListener('scroll', mainScrollHandler);
    }
    mainScrollEl = null;
    mainScrollHandler = null;
  }

  function detachComposerObserver() {
    if (composerRo) {
      composerRo.disconnect();
      composerRo = null;
    }
    activeComposerEl = null;
    cachedComposerRect = null;
  }

  function syncMainScrollerAndComposer() {
    const view = findMainConversationView();
    if (!view) {
      activeMainView = null;
      detachMainScroller();
    } else if (view !== activeMainView || !mainScrollEl || !mainScrollEl.isConnected) {
      activeMainView = view;
      const nextScroller = findChatScrollContainer(view);
      if (nextScroller !== mainScrollEl) {
        detachMainScroller();
        if (nextScroller) {
          mainScrollEl = nextScroller;
          mainScrollHandler = () => scheduleScrollSync();
          mainScrollEl.addEventListener('scroll', mainScrollHandler, { passive: true });
        }
      }
    }

    const nextComposer = findActiveComposer();
    if (nextComposer !== activeComposerEl) {
      detachComposerObserver();
      if (nextComposer) {
        activeComposerEl = nextComposer;
        if (typeof ResizeObserver === 'function') {
          composerRo = new ResizeObserver(() => {
            cachedComposerRect = null;
            if (!document.hidden) syncJumpPill(true);
          });
          composerRo.observe(activeComposerEl);
        }
      }
    }
  }

  function updateMotionPauseState() {
    document.documentElement.setAttribute('data-cds-motion-paused', document.hidden ? 'true' : 'false');
  }

  function runTick() {
    rafId = 0;
    if (document.hidden) return;
    syncMainScrollerAndComposer();
    syncJumpPill(false);
    syncActiveStatusIndicators();
  }

  function scheduleTick(forceMeasureComposer = false) {
    if (forceMeasureComposer) cachedComposerRect = null;
    if (document.hidden || rafId) return;
    rafId = window.requestAnimationFrame(runTick);
  }

  function scheduleScan() {
    if (document.hidden || scanTimer) return;
    scanTimer = window.setTimeout(() => {
      scanTimer = 0;
      scheduleTick(false);
    }, 250);
  }

  function needsScan(record) {
    const target = record.target;
    if (record.type === 'attributes') return true;
    if (target.closest?.('.cds-jump-bottom-pill, [data-ag-turn-activity-bar]')) return false;
    if (target.closest?.(STATUS_SELECTOR)) return true;
    const inComposer = target.closest?.(COMPOSER_SELECTOR);
    for (const nodes of [record.addedNodes, record.removedNodes]) {
      for (const node of nodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches(STRUCTURE) || (node.firstElementChild && node.querySelector(STRUCTURE))) return true;
        if (inComposer &&
            (node.matches('button') || (node.firstElementChild && node.querySelector('button')))) return true;
      }
    }
    return false;
  }

  const observer = new MutationObserver((records) => {
    if (document.hidden || scanTimer) return;
    if (records.some(needsScan)) {
      scheduleScan();
    } else if (records.some(r => activeMainView?.contains(r.target) &&
        !r.target.closest?.('[data-ag-turn-activity-bar]'))) {
      // Content growth only needs a distance check once a scroll container exists.
      if (mainScrollEl?.isConnected) scheduleScrollSync();
      else scheduleScan();
    }
  });

  const onVisibilityChange = () => {
    updateMotionPauseState();
    if (!document.hidden) scheduleTick(true);
  };

  const onResize = () => scheduleTick(true);

  observer.observe(document.documentElement, { childList: true, subtree: true,
    attributes: true, attributeFilter: ['data-ag-turn-running', 'data-ag-lang', 'data-cascade-id'] });
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', onResize, { passive: true });

  function cleanup() {
    observer.disconnect();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('resize', onResize);
    if (rafId) window.cancelAnimationFrame(rafId);
    if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
    if (scanTimer) window.clearTimeout(scanTimer);
    rafId = 0;
    scrollRafId = 0;
    scanTimer = 0;
    clearStatusEnhancements();
    detachMainScroller();
    detachComposerObserver();
    activeMainView = null;
    lastPillLeft = '';
    lastPillTop = '';
    if (jumpPill) {
      jumpPill.remove();
      jumpPill = null;
    }
    document.documentElement.removeAttribute('data-cds-motion-paused');
    if (window.__ag_teardown_claude_motion_fn === cleanup) {
      delete window.__ag_teardown_claude_motion_fn;
    }
  }

  window.__ag_teardown_claude_motion_fn = cleanup;
  ctx?.onCleanup?.(cleanup);

  updateMotionPauseState();
  scheduleTick(true);
})(typeof ctx !== 'undefined' ? ctx : undefined);
/* __AG_PLUGIN_CLAUDE_MOTION_END__ */
