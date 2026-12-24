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
  const THINKING_SELECTOR = '[data-testid="thinking-block"], [data-testid="thinking-collapsible-trigger"]';
  const TABLE_SELECTOR = '[data-markdown-root] table, .prose table, .markdown table, [data-testid="conversation-view"] table';
  const FILE_CELL_SELECTOR = '[data-markdown-root] td, .prose td, .markdown td, [data-testid="conversation-view"] table td';
  const EXCLUDED_CELL_ANCESTOR = '[role="dialog"], #ag-token-analytics-panel, [data-ag-token-ui]';
  const FILE_LINK_SELECTOR = '.inline-pill, a[href^="file:"], a[href^="vscode-"], [data-uri^="file:"], [data-uri^="vscode-"]';
  const FILE_ITEM_SELECTOR = `${FILE_LINK_SELECTOR}, code`;
  const PURE_SEP_RE = /^\s*[、,，]\s*$/;
  const SEP_FILENAME_RE = /^(\s*)([、,，])(\s*)([\w./\\-]+(?:\.[\w-]+)*)(\s*)$/;
  const RELEVANT_SELECTOR = `${VIEW_SELECTOR}, ${COMPOSER_SELECTOR}, ${THINKING_SELECTOR}, ${TABLE_SELECTOR}, ${FILE_CELL_SELECTOR}`;
  const BADGE_CLASS = 'cds-thinking-duration';

  const composerCleanups = new Map();
  const thinkingBadges = new Map();
  const resolvedDurations = new WeakMap();
  const observedTiming = new WeakMap();
  const origSepMap = new WeakMap();
  const cellWidths = new WeakMap();
  const trackedSepNodes = new Set();
  const observedCells = new Set();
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
    if (totalSec < 1) return english ? 'Thought for <1s' : '思考了 <1秒';
    if (totalSec < 60) return english ? `Thought for ${totalSec}s` : `思考了 ${totalSec}秒`;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (english) {
      return secs > 0 ? `Thought for ${mins}m ${secs}s` : `Thought for ${mins}m`;
    }
    return secs > 0 ? `思考了 ${mins}分${secs}秒` : `思考了 ${mins}分`;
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

    const onEscapeReset = (e) => {
      if (e?.key === 'Escape' && dragDepth > 0) onDragReset();
    };

    composer.addEventListener('dragenter', onDragEnter, { passive: true });
    composer.addEventListener('dragleave', onDragLeave, { passive: true });
    composer.addEventListener('drop', onDragReset, { passive: true });
    composer.addEventListener('dragend', onDragReset, { passive: true });
    window.addEventListener?.('blur', onDragReset);
    window.addEventListener?.('drop', onDragReset, true);
    window.addEventListener?.('keydown', onEscapeReset, true);

    composerCleanups.set(composer, () => {
      composer.removeEventListener('dragenter', onDragEnter);
      composer.removeEventListener('dragleave', onDragLeave);
      composer.removeEventListener('drop', onDragReset);
      composer.removeEventListener('dragend', onDragReset);
      window.removeEventListener?.('blur', onDragReset);
      window.removeEventListener?.('drop', onDragReset, true);
      window.removeEventListener?.('keydown', onEscapeReset, true);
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
    if (block.matches?.('button[data-testid="thinking-collapsible-trigger"], button[aria-expanded]') && isVisible(block)) {
      return block;
    }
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
        if (!toggle) return;
        if (toggle.getAttribute('aria-expanded') !== 'false') {
          if (!observedTiming.has(block)) {
            observedTiming.set(block, { startAt: Date.now(), endAt: NaN });
          }
          return;
        }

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

  function isHiddenSubtree(el) {
    if (!el || el.hidden) return true;
    const tag = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (tag === 'SVG' || tag === 'STYLE' || tag === 'SCRIPT') return true;
    if (typeof window.getComputedStyle === 'function') {
      try {
        const cs = window.getComputedStyle(el);
        if (cs && cs.display === 'none') return true;
      } catch {}
    }
    return false;
  }

  function collectVisibleTextNodes(root, currentItem, out) {
    if (!root || !root.childNodes) return;
    for (let i = 0; i < root.childNodes.length; i++) {
      const child = root.childNodes[i];
      if (child.nodeType === 3) {
        out.push({ node: child, itemEl: currentItem || child._itemEl || null });
      } else if (child.nodeType === 1) {
        if (isHiddenSubtree(child)) continue;
        const nextItem = child.matches?.(FILE_ITEM_SELECTOR) ? child : currentItem;
        collectVisibleTextNodes(child, nextItem, out);
      }
    }
  }

  function getEntryRects(entry) {
    if (!entry) return [];
    if (typeof document.createRange === 'function' && Array.isArray(entry.nodes) && entry.nodes.length > 0) {
      const rects = [];
      for (const node of entry.nodes) {
        const len = node.nodeValue ? node.nodeValue.length : 0;
        if (!len) continue;
        try {
          const range = document.createRange();
          range.setStart(node, 0);
          range.setEnd(node, len);
          const raw = range.getClientRects?.() || [];
          for (let i = 0; i < raw.length; i++) {
            const r = raw[i];
            if (r && r.width > 0 && r.height > 0) rects.push(r);
          }
        } catch {}
      }
      if (rects.length > 0) return rects;
    }
    const el = entry.el;
    if (!el) return [];
    const filterRects = (raw) => {
      const rects = [];
      for (let i = 0; i < (raw?.length || 0); i++) {
        const r = raw[i];
        if (r && r.width > 0 && r.height > 0) rects.push(r);
      }
      return rects;
    };
    if (el.tagName === 'BUTTON') {
      const selectSpan = el.querySelector?.('.select-text');
      if (selectSpan && typeof selectSpan.getClientRects === 'function') {
        const r = filterRects(selectSpan.getClientRects());
        if (r.length > 0) return r;
      }
      const spans = el.querySelectorAll?.('span') || [];
      for (let i = 0; i < spans.length; i++) {
        if (typeof spans[i].getClientRects === 'function') {
          const r = filterRects(spans[i].getClientRects());
          if (r.length > 0) return r;
        }
      }
      if (typeof el.querySelector === 'function') {
        const single = el.querySelector(':scope > span');
        if (single && typeof single.getClientRects === 'function') {
          const r = filterRects(single.getClientRects());
          if (r.length > 0) return r;
        }
      }
    }
    return typeof el.getClientRects === 'function' ? filterRects(el.getClientRects()) : [];
  }

  function getTextRangeRect(node, start, end) {
    if (typeof document.createRange !== 'function') return null;
    try {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      const rects = range.getClientRects?.();
      if (!rects || rects.length === 0) return null;
      return rects[0];
    } catch {
      return null;
    }
  }

  const cellSigCache = new WeakMap();
  const dirtyResizeCells = new Set();
  let cellResizeRaf = 0;

  function polishFileListCell(td) {
    if (!td || !td.isConnected) return false;
    if (td.closest?.(EXCLUDED_CELL_ANCESTOR)) return false;
    const width = Number(td.clientWidth) || 0;
    const textSig = `${width}|${td.childNodes?.length || 0}|${td.textContent || ''}`;
    if (cellSigCache.get(td) === textSig) return true;

    const textEntries = [];
    collectVisibleTextNodes(td, null, textEntries);
    if (textEntries.length === 0) {
      cellSigCache.set(td, textSig);
      return false;
    }

    const tokens = [];
    let lastItemEl = null;

    for (let i = 0; i < textEntries.length; i++) {
      const { node, itemEl } = textEntries[i];
      if (itemEl) {
        if (itemEl !== lastItemEl) {
          tokens.push({
            kind: 'item',
            el: itemEl,
            isLink: Boolean(itemEl.matches?.(FILE_LINK_SELECTOR)),
            nodes: [node],
          });
          lastItemEl = itemEl;
        } else {
          tokens[tokens.length - 1].nodes.push(node);
        }
        continue;
      }

      lastItemEl = null;
      const orig = origSepMap.has(node) ? origSepMap.get(node) : (node.nodeValue || '');
      if (!orig.trim()) continue;
      if (PURE_SEP_RE.test(orig)) {
        tokens.push({ kind: 'pure', node, orig });
      } else {
        const m = orig.match(SEP_FILENAME_RE);
        if (m) {
          tokens.push({ kind: 'filename', node, orig, match: m });
        } else {
          tokens.push({ kind: 'other' });
        }
      }
    }

    const pairs = [];
    for (let i = 0; i < tokens.length; i++) {
      const cur = tokens[i];
      const prev = tokens[i - 1];
      if (!prev || prev.kind !== 'item') continue;

      if (cur.kind === 'pure') {
        const next = tokens[i + 1];
        if (next && next.kind === 'item' && (prev.isLink || next.isLink)) {
          pairs.push({ kind: 'pure', node: cur.node, orig: cur.orig, prev, next });
        }
      } else if (cur.kind === 'filename' && prev.isLink) {
        pairs.push({ kind: 'filename', node: cur.node, orig: cur.orig, match: cur.match, prev });
      }
    }

    if (pairs.length === 0) {
      cellSigCache.set(td, textSig);
      return false;
    }

    for (const pair of pairs) {
      if (!origSepMap.has(pair.node)) origSepMap.set(pair.node, pair.orig);
      trackedSepNodes.add(pair.node);
      if (pair.node.nodeValue !== pair.orig) pair.node.nodeValue = pair.orig;
    }

    const pendingWrites = [];
    for (const pair of pairs) {
      const prevRects = getEntryRects(pair.prev);
      if (prevRects.length === 0) continue;
      const prevLast = prevRects[prevRects.length - 1];

      if (pair.kind === 'pure') {
        const nextRects = getEntryRects(pair.next);
        if (nextRects.length === 0) continue;
        if (Math.abs(nextRects[0].top - prevLast.top) >= 6) {
          pendingWrites.push({ pair, nextVal: ' ', prevLast });
        }
      } else {
        const m = pair.match;
        const tokenStart = m[1].length + m[2].length + m[3].length;
        const tokenEnd = tokenStart + m[4].length;
        const tokenRect = getTextRangeRect(pair.node, tokenStart, tokenEnd);
        if (!tokenRect) continue;
        if (Math.abs(tokenRect.top - prevLast.top) >= 6) {
          pendingWrites.push({ pair, nextVal: ' ' + m[4] + m[5], prevLast });
        }
      }
    }

    for (const item of pendingWrites) {
      item.pair.node.nodeValue = item.nextVal;
    }
    for (const item of pendingWrites) {
      const { pair, prevLast } = item;
      if (pair.kind === 'pure') {
        const afterRects = getEntryRects(pair.next);
        if (afterRects.length > 0 && Math.abs(afterRects[0].top - prevLast.top) < 6) {
          pair.node.nodeValue = pair.orig;
        }
      } else {
        const m = pair.match;
        const afterRect = getTextRangeRect(pair.node, 1, 1 + m[4].length);
        if (afterRect && Math.abs(afterRect.top - prevLast.top) < 6) {
          pair.node.nodeValue = pair.orig;
        }
      }
    }
    cellSigCache.set(td, `${width}|${td.childNodes?.length || 0}|${td.textContent || ''}`);
    return true;
  }

  function flushDirtyResizeCells() {
    cellResizeRaf = 0;
    for (const td of dirtyResizeCells) {
      if (!td.isConnected) continue;
      const width = td.clientWidth;
      if (cellWidths.get(td) === width) continue;
      cellWidths.set(td, width);
      polishFileListCell(td);
    }
    dirtyResizeCells.clear();
  }

  const cellResizeObserver = typeof window.ResizeObserver === 'function'
    ? new window.ResizeObserver((entries) => {
        for (const entry of entries) {
          const td = entry.target;
          if (!td || !td.isConnected) continue;
          dirtyResizeCells.add(td);
        }
        if (typeof window.requestAnimationFrame === 'function') {
          if (!cellResizeRaf) cellResizeRaf = window.requestAnimationFrame(flushDirtyResizeCells);
        } else {
          flushDirtyResizeCells();
        }
      })
    : null;

  function syncFileListCells() {
    const cells = document.querySelectorAll(FILE_CELL_SELECTOR);
    const active = new Set();
    cells.forEach((td) => {
      if (!isVisible(td)) return;
      if (polishFileListCell(td)) {
        active.add(td);
        cellWidths.set(td, td.clientWidth);
        if (cellResizeObserver && !observedCells.has(td)) {
          observedCells.add(td);
          cellResizeObserver.observe(td);
        }
      }
    });
    for (const td of observedCells) {
      if (!td.isConnected || !active.has(td)) {
        cellResizeObserver?.unobserve(td);
        observedCells.delete(td);
      }
    }
    for (const node of trackedSepNodes) {
      if (!node.isConnected) trackedSepNodes.delete(node);
    }
  }

  function render() {
    if (document.hidden) return;
    syncComposers();
    syncThinkingBlocks();
    syncFileListCells();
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
    if (target.closest?.('td, table')) return true;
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

  let thinkingSyncRaf = 0;
  function scheduleThinkingSyncImmediate() {
    if (document.hidden) return;
    if (typeof window.requestAnimationFrame === 'function') {
      if (thinkingSyncRaf) return;
      thinkingSyncRaf = window.requestAnimationFrame(() => {
        thinkingSyncRaf = 0;
        if (!document.hidden) syncThinkingBlocks();
      });
    } else {
      syncThinkingBlocks();
    }
  }

  const observer = new MutationObserver((records) => {
    if (document.hidden) return;
    if (records.some((r) => r.type === 'attributes' && r.attributeName === 'aria-expanded' && r.target?.closest?.(THINKING_SELECTOR))) {
      scheduleThinkingSyncImmediate();
    }
    if (!scanTimer && records.some(isRelevantMutation)) schedule();
  });

  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'data-ag-lang'] });
  document.addEventListener('visibilitychange', schedule);
  try { document.fonts?.ready?.then?.(() => schedule()); } catch {}

  function cleanup() {
    observer.disconnect();
    cellResizeObserver?.disconnect();
    observedCells.clear();
    for (const node of trackedSepNodes) {
      const orig = origSepMap.get(node);
      if (orig !== undefined && node.isConnected) {
        node.nodeValue = orig;
      }
    }
    trackedSepNodes.clear();
    document.removeEventListener('visibilitychange', schedule);
    if (scanTimer) window.clearTimeout(scanTimer);
    scanTimer = 0;
    if (cellResizeRaf && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(cellResizeRaf);
      cellResizeRaf = 0;
    }
    if (thinkingSyncRaf && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(thinkingSyncRaf);
      thinkingSyncRaf = 0;
    }
    dirtyResizeCells.clear();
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
