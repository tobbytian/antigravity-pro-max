/* 环境侧栏：打开原生侧边提问与官方审查跳转 */
(function(ctx) {
  if (window !== window.top || !document.documentElement) return;
  const names = {
    add: /^(New Tab|Add Tab|新标签页|新建标签页|添加标签页)$/i,
    ask: /^(Side Question|New Side Question|侧边提问|新建侧边提问|支线提问|新建支线提问)$/i,
    reviewTab: /^(Review|Review Changes|Changes|Diff|审阅|审查|审阅更改|审查更改|更改|变更)$/i,
    reviewTrigger: /^(Review Changes|审阅更改|审查更改)$/i,
    stagedScope: /^(Staged Changes|Staged|已暂存的更改|已暂存变更|已暂存)$/i,
    allChangesScope: /^(Changes|All Changes|Working Tree|更改|全部更改|工作区更改)$/i,
    diffToggle: /^(Open Diff|Toggle file diff|Show Diff|Diff|打开差异对比|切换文件差异视图|查看差异|差异对比|差异)$/i,
    previewStudioToggle: /Preview\s*Studio/i,
    nativeSourceToggle: /^(Code|Source|Raw|Text|Editor|Native|File View|源码|源代码|代码|纯文本|原生视图|默认视图)$/i,
    viewSwitcherMenu: /^(Open with|View as|Viewer|Switch view|打开方式|切换视图|查看器)$/i,
    noDiffText: /(No file diff available|Binary file\s*[—-]\s*cannot display diff|No file changes|暂无文件差异对比|二进制文件\s*[—-]\s*无法显示差异对比|无文件变更)/i,
  };
  const OFFICE_BINARY_EXT_RE = /\.(docx|xlsx|xls|pptx)$/i;
  const CLOSE_RE = /^(close\b|关闭)/i;
  const CLAUDE_TAB_ID_RE = /^sidecar__claude-sidebar\//i;
  const REVIEW_TAB_ID_RE = /(review|changes|git[_-]?diff|file[_-]?diff)/i;
  const nameOf = (node) => [node.getAttribute('aria-label'), node.getAttribute('title'), node.textContent]
    .some(label => label && names.add.test(label.trim()));
  const visible = (node) => Boolean(node && node.getClientRects?.().length && !node.closest?.('[hidden],[inert]'));
  const isEnabled = (node) => Boolean(node && !node.matches?.(':disabled,[aria-disabled="true"],[data-disabled]'));
  const labelTextsOf = (node) => [
    node.getAttribute?.('aria-label'),
    node.getAttribute?.('title'),
    node.textContent,
    ...[...(node.querySelectorAll?.('span') || [])].map(span => span.textContent),
  ].filter(Boolean).map(s => String(s).trim()).filter(Boolean);
  let working = false;
  let reviewWorking = false;

  function panelFrame(event, requireVisible = true) {
    return [...document.querySelectorAll('iframe[data-testid="sidecar-iframe"]')].find((frame) => {
      if (frame.contentWindow !== event.source) return false;
      if (requireVisible && !visible(frame)) return false;
      try {
        const url = new URL(frame.src);
        return url.origin === event.origin && url.protocol === 'plugin:' &&
          /^claude-sidebar--workspace-\d+$/.test(url.hostname) &&
          url.searchParams.has('token') && url.searchParams.has('conversationId');
      } catch { return false; }
    });
  }

  function hostPaneOf(frame) {
    return frame?.closest?.('[data-pane-id]') || document;
  }

  function stripsFor(frame) {
    const hostedPane = frame?.closest?.('[data-pane-id]');
    const matching = hostedPane ? [...hostedPane.querySelectorAll('[data-side-panel-strip]')].filter(visible) : [];
    return matching.length ? matching : [...document.querySelectorAll('[data-side-panel-strip]')].filter(visible);
  }

  function addButtonFor(frame) {
    const strips = stripsFor(frame);
    const controlsIn = (elements) => [...new Set(elements.flatMap(element =>
      element ? [...element.querySelectorAll('button,[role="button"]')] : []))]
      .filter(button => visible(button) && isEnabled(button) &&
        (button.dataset?.testid === 'side-panel-new-tab-button' || nameOf(button)));
    const direct = controlsIn(strips);
    const controls = direct.length ? direct : controlsIn(strips.map(strip => strip.parentElement));
    return controls.length === 1 ? controls[0] : null;
  }

  function openMenuButton(button, hasOpenItem) {
    if (!button) return;
    if (button.getAttribute('aria-expanded') === 'true') return;
    if (button.getAttribute('aria-haspopup') === 'menu') {
      button.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, isPrimary: true,
      }));
      if (button.getAttribute('aria-expanded') !== 'true' && !hasOpenItem()) button.click();
    } else {
      button.click();
    }
  }

  function waitUntil(fn, timeoutMs = 900, intervalMs = 60) {
    return new Promise(resolve => {
      const start = performance.now();
      let settled = false;
      let timerId = 0;
      let mo = null;
      const done = (val) => {
        if (settled) return;
        settled = true;
        if (timerId) clearTimeout(timerId);
        mo?.disconnect?.();
        resolve(val || null);
      };
      const look = () => {
        if (settled) return;
        let hit = null;
        try { hit = fn(); } catch {}
        if (hit || performance.now() - start > timeoutMs) {
          done(hit);
          return;
        }
        if (timerId) clearTimeout(timerId);
        timerId = setTimeout(look, Math.max(45, intervalMs));
      };
      if (typeof MutationObserver === 'function' && document?.documentElement) {
        try {
          mo = new MutationObserver(() => {
            if (!settled) look();
          });
          mo.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true });
        } catch {}
      }
      look();
    });
  }

  function findAskItem() {
    const card = [...document.querySelectorAll('[data-testid="new-tab-card-side-question"]')]
      .find(item => visible(item) && isEnabled(item));
    if (card) return card;
    const candidates = [...document.querySelectorAll('[role="menuitem"],[role="menu"] button,[data-radix-popper-content-wrapper] button')];
    return candidates.find(item => visible(item) && isEnabled(item) &&
      labelTextsOf(item).some(label => names.ask.test(label)));
  }

  function waitForAskItem() {
    return waitUntil(findAskItem, 750, 25);
  }

  function normPath(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (/^file:\/\//i.test(s)) {
      try {
        const u = new URL(s);
        s = decodeURIComponent(u.pathname || '');
      } catch {
        s = s.replace(/^file:\/\//i, '');
      }
    }
    s = s.replace(/\\/g, '/').replace(/^\/([A-Za-z]:\/)/, '$1').replace(/^\.\//, '');
    if (/^[A-Za-z]:\//.test(s)) s = s.toLowerCase();
    return s;
  }

  function buildTargetSpec(data) {
    const full = normPath(data?.filePath || data?.fileUri || '');
    const rel = normPath(data?.relPath || '');
    const parts = (rel || full).split('/').filter(Boolean);
    const base = parts[parts.length - 1] || '';
    const parent = parts.length >= 2 ? parts[parts.length - 2] : '';
    const uri = String(data?.fileUri || '').trim();
    return {
      full,
      fullLower: full.toLowerCase(),
      rel,
      relLower: rel.toLowerCase(),
      base,
      baseLower: base.toLowerCase(),
      parent,
      parentLower: parent.toLowerCase(),
      uriLower: uri.toLowerCase(),
      staged: Boolean(data?.staged),
    };
  }

  function isActiveTabReview(frame) {
    for (const strip of stripsFor(frame)) {
      const activeId = String(strip.getAttribute?.('data-active-tab-id') || '');
      if (!activeId || CLAUDE_TAB_ID_RE.test(activeId) || activeId.startsWith('file__')) continue;
      if (REVIEW_TAB_ID_RE.test(activeId)) return true;
      const activeTab = [...strip.querySelectorAll('button,[role="tab"]')]
        .find(el => visible(el) && (
          el.getAttribute('aria-selected') === 'true' ||
          el.getAttribute('data-state') === 'active' ||
          el.getAttribute('data-active') === 'true'
        ));
      if (activeTab && !CLAUDE_TAB_ID_RE.test(String(activeTab.getAttribute('data-tab-id') || ''))) {
        if (labelTextsOf(activeTab).some(label => names.reviewTab.test(label))) return true;
      }
    }
    return false;
  }

  function findExistingReviewTab(frame) {
    for (const strip of stripsFor(frame)) {
      const tabs = [...strip.querySelectorAll('button,[role="tab"],[role="button"]')];
      const hit = tabs.find(el => {
        if (!visible(el) || !isEnabled(el)) return false;
        const aria = String(el.getAttribute('aria-label') || '').trim();
        if (CLOSE_RE.test(aria)) return false;
        const tabId = String(el.getAttribute('data-tab-id') || el.dataset?.testid || '');
        if (CLAUDE_TAB_ID_RE.test(tabId) || tabId.startsWith('file__')) return false;
        if (REVIEW_TAB_ID_RE.test(tabId)) return true;
        return labelTextsOf(el).some(label => names.reviewTab.test(label));
      });
      if (hit) return hit;
    }
    return null;
  }

  function findReviewTriggerButton(pane) {
    const scope = pane || document;
    const direct = [...scope.querySelectorAll('[data-testid*="review-changes"],[data-testid*="open-review"],[data-testid*="changes-review"]')]
      .find(el => visible(el) && isEnabled(el) && !el.closest('[data-testid="conversation-view"]'));
    if (direct) return direct;
    return [...scope.querySelectorAll('button,[role="button"]')]
      .find(el => visible(el) && isEnabled(el) &&
        !el.closest('[data-testid="conversation-view"],[data-side-panel-strip]') &&
        labelTextsOf(el).some(label => names.reviewTrigger.test(label))) || null;
  }

  function findReviewMenuItem() {
    const cards = [...document.querySelectorAll(
      '[data-testid="new-tab-card-review"],[data-testid="new-tab-card-changes"],[data-testid="new-tab-card-review-changes"],[data-testid="new-tab-card-diff"],[data-testid="new-tab-card-git-changes"]'
    )].find(el => visible(el) && isEnabled(el));
    if (cards) return cards;
    const candidates = [...document.querySelectorAll('[data-testid^="new-tab-card-"],[role="menuitem"],[role="menu"] button,[data-radix-popper-content-wrapper] button')];
    return candidates.find(el => {
      if (!visible(el) || !isEnabled(el)) return false;
      const aria = String(el.getAttribute('aria-label') || '').trim();
      if (CLOSE_RE.test(aria)) return false;
      const tid = String(el.dataset?.testid || '');
      if (CLAUDE_TAB_ID_RE.test(tid) || /claude-sidebar/i.test(tid)) return false;
      return labelTextsOf(el).some(label => names.reviewTab.test(label));
    }) || null;
  }

  async function ensureReviewPanelOpen(frame) {
    const pane = hostPaneOf(frame);
    if (isActiveTabReview(frame)) return true;

    const existingTab = findExistingReviewTab(frame);
    if (existingTab) {
      existingTab.click();
      await waitUntil(() => isActiveTabReview(frame) || !visible(frame), 900, 30);
      return true;
    }

    const triggerBtn = findReviewTriggerButton(pane);
    if (triggerBtn) {
      triggerBtn.click();
      await waitUntil(() => isActiveTabReview(frame) || !visible(frame), 900, 30);
      return true;
    }

    const addBtn = addButtonFor(frame);
    if (!addBtn) return false;
    const existingItem = findReviewMenuItem();
    if (!existingItem) openMenuButton(addBtn, () => Boolean(findReviewMenuItem()));
    const menuItem = existingItem || await waitUntil(findReviewMenuItem, 900, 25);
    if (!menuItem) return false;
    menuItem.click();
    await waitUntil(() => isActiveTabReview(frame) || !visible(frame), 1100, 30);
    return true;
  }

  function reviewSearchRoots(frame) {
    const pane = hostPaneOf(frame);
    const auxSplit = pane.querySelector?.('[data-testid="aux-pane-split"]') || document.querySelector?.('[data-testid="aux-pane-split"]');
    const roots = [];
    if (auxSplit && visible(auxSplit)) roots.push(auxSplit);
    if (pane && pane !== document && !roots.includes(pane)) roots.push(pane);
    if (!roots.length) roots.push(document);
    return roots;
  }

  function scoreFileRow(el, target) {
    if (!el || !visible(el)) return 0;
    if (el.closest?.('[data-side-panel-strip],[data-testid="conversation-view"],[data-testid="file-view"]')) return 0;
    const attrs = [
      el.getAttribute?.('data-uri'),
      el.getAttribute?.('data-file-uri'),
      el.getAttribute?.('data-path'),
      el.getAttribute?.('data-file-path'),
      el.getAttribute?.('title'),
      el.getAttribute?.('aria-label'),
      el.getAttribute?.('href'),
    ].filter(Boolean).map(normPath);

    for (const a of attrs) {
      const al = a.toLowerCase();
      if (target.fullLower && (al === target.fullLower || al.endsWith('/' + target.fullLower))) return 4;
      if (target.relLower && (al === target.relLower || al.endsWith('/' + target.relLower))) return 3;
    }

    const rawText = String(el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!rawText || rawText.length > 260) return 0;
    const normText = rawText.replace(/\\/g, '/').toLowerCase();
    if (target.relLower && normText.includes(target.relLower)) return 3;
    if (target.baseLower) {
      const escaped = target.baseLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const baseRe = new RegExp(`(?:^|[\\s/\\\\:])${escaped}(?:$|[\\s/\\\\:·(])`, 'i');
      if (baseRe.test(normText)) {
        if (target.parentLower && normText.includes(target.parentLower)) return 2;
        return 1;
      }
    }
    return 0;
  }

  function findReviewFileTarget(frame, target) {
    const roots = reviewSearchRoots(frame);
    const selector = [
      '[data-file-path]',
      '[data-path]',
      '[data-file-uri]',
      '[data-uri]',
      '[role="treeitem"]',
      '[role="option"]',
      '[role="listitem"] button',
      '[role="listitem"]',
      'button[aria-expanded]',
      '[data-testid*="diff-file"]',
      '[data-testid*="review-file"]',
      '[data-testid*="change-file"]',
      'button',
    ].join(',');

    const scored = [];
    const seen = new Set();
    for (const root of roots) {
      for (const el of root.querySelectorAll(selector)) {
        if (seen.has(el)) continue;
        seen.add(el);
        const score = scoreFileRow(el, target);
        if (score > 0) scored.push({ el, score });
      }
      if (scored.length) break;
    }
    if (!scored.length) return null;
    scored.sort((a, b) => b.score - a.score);
    const topScore = scored[0].score;
    const topMatches = scored.filter(item => item.score === topScore);
    if (topScore === 1 && topMatches.length > 1) return null;
    return topMatches[0].el;
  }

  function switchReviewScopeIfNeeded(frame, target) {
    const scopeRe = target.staged ? names.stagedScope : names.allChangesScope;
    for (const root of reviewSearchRoots(frame)) {
      const btn = [...root.querySelectorAll('button,[role="tab"],[role="menuitem"]')]
        .find(el => visible(el) && isEnabled(el) &&
          !el.closest('[data-side-panel-strip],[data-testid="conversation-view"]') &&
          el.getAttribute('aria-selected') !== 'true' &&
          el.getAttribute('data-state') !== 'active' &&
          labelTextsOf(el).some(label => scopeRe.test(label)));
      if (btn) {
        btn.click();
        return true;
      }
    }
    return false;
  }

  function activateReviewFileElement(el) {
    try { el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); } catch {}
    const expandable = el.getAttribute?.('aria-expanded') === 'false' || el.getAttribute?.('data-state') === 'closed';
    const selectable = el.matches?.('button,[role="button"],[role="treeitem"],[role="option"],a');
    if (expandable || selectable) {
      el.click();
      return;
    }
    const innerBtn = el.querySelector?.('button,[role="button"]');
    if (innerBtn && visible(innerBtn) && isEnabled(innerBtn)) innerBtn.click();
    else el.click?.();
  }

  function findActiveFileView(frame, target) {
    const pane = hostPaneOf(frame);
    const candidates = [
      ...(pane.querySelectorAll?.('[data-testid="file-view"]') || []),
      ...(document.querySelectorAll?.('[data-testid="file-view"]') || []),
    ].filter((el, idx, arr) => arr.indexOf(el) === idx && visible(el));
    if (!candidates.length) return null;
    if (candidates.length === 1) return candidates[0];
    const matched = candidates.find(fv => {
      const probe = fv.querySelector?.('[data-uri^="file://"], a[href^="file://"], [data-file-path]');
      const raw = probe?.getAttribute?.('data-uri') || probe?.getAttribute?.('href') || probe?.getAttribute?.('data-file-path') || '';
      const np = normPath(raw).toLowerCase();
      return (target.fullLower && np === target.fullLower) || (target.relLower && np.endsWith('/' + target.relLower));
    });
    return matched || candidates[0];
  }

  function findDiffToggleInFileView(fileView) {
    if (!fileView) return null;
    const direct = [...fileView.querySelectorAll('button,[role="button"]')]
      .find(el => visible(el) && isEnabled(el) && /diff/i.test(String(el.dataset?.testid || '')));
    if (direct) return direct;
    return [...fileView.querySelectorAll('button,[role="button"]')]
      .find(el => visible(el) && isEnabled(el) && labelTextsOf(el).some(label => names.diffToggle.test(label))) || null;
  }

  function isDiffActiveInFileView(fileView, toggleBtn) {
    if (!fileView) return false;
    const diffEditor = fileView.querySelector?.('.monaco-diff-editor');
    if (diffEditor && visible(diffEditor)) return true;
    if (toggleBtn && (
      toggleBtn.getAttribute('aria-pressed') === 'true' ||
      toggleBtn.getAttribute('aria-selected') === 'true' ||
      toggleBtn.getAttribute('data-state') === 'on' ||
      toggleBtn.getAttribute('data-active') === 'true'
    )) return true;
    return false;
  }

  function hasNoDiffNotice(fileView) {
    if (!fileView) return false;
    const text = String(fileView.textContent || '');
    return names.noDiffText.test(text);
  }

  function isToggleActive(el) {
    if (!el) return false;
    return el.getAttribute?.('aria-pressed') === 'true' ||
      el.getAttribute?.('aria-selected') === 'true' ||
      el.getAttribute?.('data-state') === 'on' ||
      el.getAttribute?.('data-state') === 'active' ||
      el.getAttribute?.('data-active') === 'true';
  }

  function findPreviewStudioToggleInFileView(fileView) {
    if (!fileView) return null;
    const direct = [...fileView.querySelectorAll('button,[role="button"],[role="tab"]')]
      .find(el => visible(el) && isEnabled(el) && (
        /preview[_-]?studio|html[_-]?viewer/i.test(String(el.dataset?.testid || '')) ||
        labelTextsOf(el).some(label => names.previewStudioToggle.test(label))
      ));
    if (direct) return direct;
    return [...document.querySelectorAll('[role="menuitem"],[role="option"],[data-radix-popper-content-wrapper] button')]
      .find(el => visible(el) && isEnabled(el) && labelTextsOf(el).some(label => names.previewStudioToggle.test(label))) || null;
  }

  function findNativeSourceToggleInFileView(fileView) {
    if (!fileView) return null;
    const direct = [...fileView.querySelectorAll('button,[role="button"],[role="tab"]')]
      .find(el => visible(el) && isEnabled(el) &&
        !/diff/i.test(String(el.dataset?.testid || '')) &&
        !labelTextsOf(el).some(label => names.diffToggle.test(label) || names.previewStudioToggle.test(label)) &&
        labelTextsOf(el).some(label => names.nativeSourceToggle.test(label)));
    if (direct) return direct;
    return [...document.querySelectorAll('[role="menuitem"],[role="option"],[data-radix-popper-content-wrapper] button')]
      .find(el => visible(el) && isEnabled(el) && labelTextsOf(el).some(label => names.nativeSourceToggle.test(label))) || null;
  }

  function findViewSwitcherMenuInFileView(fileView) {
    if (!fileView) return null;
    return [...fileView.querySelectorAll('button,[role="button"]')]
      .find(el => visible(el) && isEnabled(el) && (
        /open[_-]?with|view[_-]?switch|viewer/i.test(String(el.dataset?.testid || '')) ||
        labelTextsOf(el).some(label => names.viewSwitcherMenu.test(label))
      )) || null;
  }

  function isPreviewStudioRenderedInFileView(fileView) {
    if (!fileView) return false;
    const toggle = findPreviewStudioToggleInFileView(fileView);
    if (toggle && isToggleActive(toggle)) return true;
    const embedded = fileView.querySelector?.('iframe,[data-testid*="mcp-app"],[data-testid*="custom-viewer"]');
    if (embedded && visible(embedded)) return true;
    return false;
  }

  async function switchFileViewMode(fileView, targetMode) {
    const finder = targetMode === 'preview-studio' ? findPreviewStudioToggleInFileView : findNativeSourceToggleInFileView;
    let btn = finder(fileView);
    if (!btn) {
      const menuBtn = findViewSwitcherMenuInFileView(fileView);
      if (menuBtn) {
        openMenuButton(menuBtn, () => Boolean(finder(fileView)));
        btn = await waitUntil(() => finder(fileView), 500, 25);
      }
    }
    if (!btn) return false;
    if (!isToggleActive(btn)) btn.click();
    return true;
  }

  async function onOpenReviewRequest(event) {
    if (typeof event.data?.requestId !== 'string' || event.data.requestId.length > 80) return;
    const frame = panelFrame(event);
    if (!frame) return;
    const requestId = event.data.requestId;
    event.source.postMessage({ type: 'claude-sidebar:open-review-ack', requestId }, event.origin);

    const reply = (ok, extra = {}) => event.source.postMessage({
      type: 'claude-sidebar:open-review-result', requestId, ok, ...extra,
    }, event.origin);

    const target = buildTargetSpec(event.data);
    if (!target.full && !target.rel) return reply(false, { reason: 'invalid-target' });
    if (reviewWorking) return reply(false, { reason: 'busy' });
    reviewWorking = true;
    try {
      const opened = await ensureReviewPanelOpen(frame);
      if (!opened) return reply(false, { reason: 'no-review-panel' });

      let match = await waitUntil(() => findReviewFileTarget(frame, target), 950, 35);
      if (!match && switchReviewScopeIfNeeded(frame, target)) {
        match = await waitUntil(() => findReviewFileTarget(frame, target), 650, 35);
      }
      if (!match) return reply(false, { reason: 'not-in-review' });

      activateReviewFileElement(match);
      return reply(true, { mode: 'review' });
    } catch {
      return reply(false, { reason: 'error' });
    } finally {
      reviewWorking = false;
    }
  }

  async function onOpenFileDiffRequest(event) {
    if (typeof event.data?.requestId !== 'string' || event.data.requestId.length > 80) return;
    const frame = panelFrame(event, false);
    if (!frame) return;
    const requestId = event.data.requestId;
    event.source.postMessage({ type: 'claude-sidebar:open-file-diff-ack', requestId }, event.origin);

    const reply = (ok, extra = {}) => event.source.postMessage({
      type: 'claude-sidebar:open-file-diff-result', requestId, ok, ...extra,
    }, event.origin);

    const target = buildTargetSpec(event.data);
    const isOfficeBinary = Boolean(event.data?.isOfficeBinary) || OFFICE_BINARY_EXT_RE.test(target.full || target.rel);
    const previewStudioInstalled = Boolean(event.data?.previewStudioInstalled);

    try {
      const fileView = await waitUntil(() => findActiveFileView(frame, target), 1400, 35);
      if (!fileView) return reply(false, { reason: 'no-file-view' });

      // Office binary formats have no text diff — hand off cleanly to Preview Studio when available
      if (isOfficeBinary && (previewStudioInstalled || isPreviewStudioRenderedInFileView(fileView))) {
        if (!isPreviewStudioRenderedInFileView(fileView)) {
          await switchFileViewMode(fileView, 'preview-studio');
        }
        return reply(true, { mode: 'preview-studio-office' });
      }

      let toggleBtn = await waitUntil(() => findDiffToggleInFileView(fileView), 450, 30);
      // Text formats taken over by Preview Studio: try switching back to native file view first so Diff is reachable
      if (!toggleBtn && isPreviewStudioRenderedInFileView(fileView)) {
        const switched = await switchFileViewMode(fileView, 'source');
        if (switched) {
          toggleBtn = await waitUntil(() => findDiffToggleInFileView(fileView), 650, 30);
        }
      }

      if (isDiffActiveInFileView(fileView, toggleBtn)) {
        if (hasNoDiffNotice(fileView)) {
          if (toggleBtn && isEnabled(toggleBtn)) toggleBtn.click();
          return reply(false, { reason: 'no-diff' });
        }
        return reply(true, { mode: 'file-diff' });
      }
      if (!toggleBtn) return reply(false, { reason: 'no-diff' });

      toggleBtn.click();
      const outcome = await waitUntil(() => {
        if (hasNoDiffNotice(fileView)) return 'no-diff';
        if (isDiffActiveInFileView(fileView, toggleBtn)) return 'diff-on';
        return null;
      }, 750, 30);

      if (outcome === 'diff-on' && !hasNoDiffNotice(fileView)) {
        return reply(true, { mode: 'file-diff' });
      }
      if (outcome === 'no-diff' && toggleBtn && isEnabled(toggleBtn) && isDiffActiveInFileView(fileView, toggleBtn)) {
        toggleBtn.click();
      }
      return reply(false, { reason: 'no-diff' });
    } catch {
      return reply(false, { reason: 'error' });
    }
  }

  async function onSetFileViewModeRequest(event) {
    if (typeof event.data?.requestId !== 'string' || event.data.requestId.length > 80) return;
    const frame = panelFrame(event, false);
    if (!frame) return;
    const requestId = event.data.requestId;
    event.source.postMessage({ type: 'claude-sidebar:set-file-view-mode-ack', requestId }, event.origin);

    const reply = (ok, extra = {}) => event.source.postMessage({
      type: 'claude-sidebar:set-file-view-mode-result', requestId, ok, ...extra,
    }, event.origin);

    const mode = event.data?.mode === 'source' ? 'source' : 'preview-studio';
    const target = buildTargetSpec(event.data);
    try {
      const fileView = await waitUntil(() => findActiveFileView(frame, target), 1400, 35);
      if (!fileView) return reply(false, { reason: 'no-file-view' });

      if (mode === 'preview-studio') {
        if (isPreviewStudioRenderedInFileView(fileView)) return reply(true, { mode });
        const switched = await switchFileViewMode(fileView, 'preview-studio');
        if (!switched) return reply(false, { reason: 'no-preview-studio-toggle' });
        await waitUntil(() => isPreviewStudioRenderedInFileView(fileView), 700, 30);
        return reply(true, { mode });
      }

      // mode === 'source'
      if (isPreviewStudioRenderedInFileView(fileView)) {
        const switched = await switchFileViewMode(fileView, 'source');
        if (!switched) return reply(false, { reason: 'no-source-toggle' });
        await waitUntil(() => !isPreviewStudioRenderedInFileView(fileView), 700, 30);
      }
      const diffBtn = findDiffToggleInFileView(fileView);
      if (diffBtn && isDiffActiveInFileView(fileView, diffBtn) && isEnabled(diffBtn)) {
        diffBtn.click();
      }
      return reply(true, { mode });
    } catch {
      return reply(false, { reason: 'error' });
    }
  }

  async function onRequest(event) {
    const type = event.data?.type;
    if (type === 'claude-sidebar:open-review') return void onOpenReviewRequest(event);
    if (type === 'claude-sidebar:open-file-diff') return void onOpenFileDiffRequest(event);
    if (type === 'claude-sidebar:set-file-view-mode') return void onSetFileViewModeRequest(event);
    if (type !== 'claude-sidebar:open-side-question') return;
    if (typeof event.data?.requestId !== 'string' || event.data.requestId.length > 80) return;
    const frame = panelFrame(event);
    if (!frame) return;
    const reply = (ok) => event.source.postMessage({
      type: 'claude-sidebar:side-question-result', requestId: event.data.requestId, ok,
    }, event.origin);
    if (working) return reply(false);
    working = true;
    try {
      const button = addButtonFor(frame);
      if (!button) return reply(false);
      const existing = findAskItem();
      if (!existing) openMenuButton(button, () => Boolean(findAskItem()));
      const item = existing || await waitForAskItem();
      if (!item) return reply(false);
      item.click();
      reply(true);
    } catch {
      reply(false);
    } finally {
      working = false;
    }
  }

  const dispose = () => {
    window.removeEventListener('message', onRequest);
  };
  window.__claudeSidebarSideQuestionCleanup?.();
  window.__claudeSidebarSideQuestionCleanup = dispose;
  window.addEventListener('message', onRequest);
  ctx?.onCleanup?.(dispose);
})(typeof ctx !== "undefined" ? ctx : undefined);

/* __AG_PLUGIN_CLAUDE_SIDEBAR_ENTRY_START__ */
;(function (ctx) {
  const TAB_RE = /^(environment|workspace|环境|工作台|工作区|claude\s*sidebar|claude\s*工作台侧边栏|工作台侧边栏)$/i;
  const MENU_RE = /claude\s*(sidebar|工作台侧边栏)|工作台侧边栏|environment|^workspace$|^环境$|^工作台$|^工作区$/i;
  const PLUGINS_RE = /^(插件|plugins?)$/i;
  const ADD_RE = /^(add tab|new tab|新建标签页?|新标签页|添加标签页?|\+)$/i;
  const COMPOSER_SELECTOR = '[data-testid="agent-input-box"], .surface-composer, [id="antigravity.agentSidePanelInputBox"]';
  const SUB_CONV_SELECTOR = '[data-testid="subagent-tab-conversation"], [data-testid="side-question-tab-conversation"]';
  const SEND_BTN_RE = /(send|submit|发送|提交)/i;
  const NON_SEND_BTN_RE = /(stop|cancel|abort|attach|upload|mic|voice|record|停止|取消|中止|附件|上传|语音|麦克风)/i;

  const visible = (node) => Boolean(node && node.getClientRects().length && !node.closest('[hidden],[inert]'));
  const isEnabled = (node) => Boolean(node && !node.matches(':disabled,[aria-disabled="true"],[data-disabled]'));

  function findMainConversationView(scope) {
    const root = scope || document;
    return [...root.querySelectorAll('[data-testid="conversation-view"]')]
      .find((v) => !v.closest(SUB_CONV_SELECTOR) && visible(v)) || null;
  }

  function findToggleAuxBtn(scope) {
    const root = scope || document;
    const hit = [...root.querySelectorAll('button[data-testid="toggle-aux-sidebar"]')]
      .find((btn) => visible(btn) && isEnabled(btn));
    if (hit || root === document) return hit || null;
    return [...document.querySelectorAll('button[data-testid="toggle-aux-sidebar"]')]
      .find((btn) => visible(btn) && isEnabled(btn)) || null;
  }

  function isNewEmptyConversation(pane) {
    return !findMainConversationView(pane) || !findToggleAuxBtn(pane);
  }

  function isSendButton(btn) {
    if (!btn || !visible(btn) || !isEnabled(btn)) return false;
    if (!btn.closest(COMPOSER_SELECTOR) || btn.closest(SUB_CONV_SELECTOR)) return false;
    if (btn.type === 'submit') return true;
    const hints = [
      btn.dataset?.testid,
      btn.getAttribute('aria-label'),
      btn.getAttribute('title'),
      btn.textContent,
    ].filter(Boolean).map((s) => s.trim());
    if (hints.some((s) => NON_SEND_BTN_RE.test(s))) return false;
    return hints.some((s) => SEND_BTN_RE.test(s));
  }

  function composerHasPayload(composer) {
    if (!composer) return false;
    if ((composer.innerText || composer.value || '').trim().length > 0) return true;
    return Boolean(composer.querySelector('img,[data-testid*="attachment"],[data-testid*="chip"]'));
  }

  function isStripOpen(strip) {
    if (!strip || !visible(strip)) return false;
    const r = strip.getBoundingClientRect();
    return r.width > 60 && r.left < window.innerWidth - 40;
  }

  function findOpenStrip(pane) {
    if (pane && pane !== document) {
      const localHit = [...pane.querySelectorAll('[data-side-panel-strip]')].find(isStripOpen);
      if (localHit) return localHit;
    }
    return [...document.querySelectorAll('[data-side-panel-strip]')].find(isStripOpen) || null;
  }

  function isClaudeSidebarActive(pane, strip) {
    if (strip?.getAttribute('data-active-tab-id') === 'sidecar__claude-sidebar/workspace__/') return true;
    const scope = pane || document;
    return [...scope.querySelectorAll('iframe[data-testid="sidecar-iframe"]')].some((frame) => {
      if (!visible(frame)) return false;
      const r = frame.getBoundingClientRect();
      if (r.width < 60 || r.left >= window.innerWidth - 20) return false;
      try {
        const u = new URL(frame.src);
        return u.protocol === 'plugin:' && /^claude-sidebar--workspace-\d+$/.test(u.hostname);
      } catch { return false; }
    });
  }

  function findNewTabButton(strip) {
    if (!strip) return null;
    const scope = strip.parentElement || strip;
    return [...scope.querySelectorAll('button,[role="button"]')].find((btn) => {
      if (!visible(btn) || !isEnabled(btn)) return false;
      if (btn.dataset.testid === 'side-panel-new-tab-button') return true;
      return [btn.getAttribute('aria-label'), btn.getAttribute('title'), btn.textContent]
        .some((t) => t && ADD_RE.test(t.trim()));
    }) || null;
  }

  function findExistingTab(strip) {
    if (!strip) return null;
    return [...strip.querySelectorAll('button,[role="tab"],[role="button"]')].find((el) => {
      if (!visible(el)) return false;
      if (/^close\b|关闭/i.test(el.getAttribute('aria-label') || '')) return false;
      return [el.getAttribute('aria-label'), el.getAttribute('title'), el.textContent]
        .some((t) => t && TAB_RE.test(t.trim()));
    }) || null;
  }

  function findPluginsRow() {
    const candidates = [...document.querySelectorAll('[data-testid^="new-tab-card-"],[data-testid*="plugin"],button,[role="button"],[role="menuitem"]')];
    return candidates.find((el) => {
      if (!visible(el) || !isEnabled(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.left < window.innerWidth * 0.5 || r.left >= window.innerWidth - 20 || r.top < 40) return false;
      const texts = [
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
        el.textContent,
        ...[...el.querySelectorAll('span,div,p')].map((n) => n.textContent),
      ];
      return texts.some((t) => t && PLUGINS_RE.test(t.trim()));
    }) || null;
  }

  function findMenuTarget() {
    const direct = [...document.querySelectorAll('[data-testid*="claude-sidebar"],[data-testid*="environment"]')]
      .find((el) => visible(el) && isEnabled(el) && el.matches('button,[role="menuitem"],[role="button"],div[tabindex]'));
    if (direct) return direct;
    const items = [...document.querySelectorAll('[data-testid^="new-tab-card-"],[role="menuitem"],[role="menu"] button,[data-radix-popper-content-wrapper] button,button,[role="button"]')];
    return items.find((el) => {
      if (!visible(el) || !isEnabled(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.left < window.innerWidth * 0.5 || r.left >= window.innerWidth - 20 || r.top < 40) return false;
      if (/^close\b|关闭/i.test(el.getAttribute('aria-label') || '')) return false;
      const texts = [
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
        el.textContent,
        ...[...el.querySelectorAll('span,div,p')].map((n) => n.textContent),
      ];
      return texts.some((t) => t && MENU_RE.test(t.trim()));
    }) || null;
  }

  async function pickClaudeSidebarFromNewTab() {
    let target = findMenuTarget();
    if (target) {
      target.click();
      return true;
    }
    const pluginsRow = await waitFor(findPluginsRow, 1400);
    if (pluginsRow) {
      pluginsRow.click();
      target = await waitFor(findMenuTarget, 1800);
      if (target) {
        target.click();
        return true;
      }
    }
    return false;
  }

  function waitFor(fn, timeoutMs = 1200) {
    return new Promise((resolve) => {
      const start = performance.now();
      let settled = false;
      let timerId = 0;
      let mo = null;
      const done = (val) => {
        if (settled) return;
        settled = true;
        if (timerId) clearTimeout(timerId);
        mo?.disconnect?.();
        resolve(val);
      };
      const tick = () => {
        if (settled) return;
        let hit = null;
        try { hit = fn(); } catch {}
        if (hit || performance.now() - start > timeoutMs) {
          done(hit);
          return;
        }
        if (timerId) clearTimeout(timerId);
        timerId = setTimeout(tick, 60);
      };
      if (typeof MutationObserver === 'function' && document?.documentElement) {
        try {
          mo = new MutationObserver(() => {
            if (!settled) tick();
          });
          mo.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true });
        } catch {}
      }
      tick();
    });
  }

  const EMPTY_TAB_ID_RE = /^(newTab__empty|new[_-]?tab|empty)$/i;

  function hasValidActiveContentTab(pane, strip) {
    if (!strip) return false;
    const activeId = String(strip.getAttribute?.('data-active-tab-id') || '').trim();
    if (activeId && !EMPTY_TAB_ID_RE.test(activeId)) return true;
    const activeTab = [...(strip.querySelectorAll?.('button,[role="tab"]') || [])].find((el) => {
      if (!visible(el)) return false;
      const selected = el.getAttribute?.('aria-selected') === 'true' ||
        el.getAttribute?.('data-state') === 'active' ||
        el.getAttribute?.('data-active') === 'true';
      if (!selected) return false;
      const tid = String(el.getAttribute?.('data-tab-id') || '').trim();
      if (tid && !EMPTY_TAB_ID_RE.test(tid)) return true;
      const label = String(el.textContent || el.getAttribute?.('aria-label') || '').trim();
      return Boolean(label && !ADD_RE.test(label));
    });
    if (activeTab) return true;
    const scope = pane || document;
    const auxContent = scope.querySelector?.('[data-testid="file-view"],[data-testid="side-question-tab-conversation"],[data-testid="subagent-tab-conversation"],iframe[data-testid="sidecar-iframe"],iframe[data-testid*="mcp"],.monaco-diff-editor');
    return Boolean(auxContent && visible(auxContent));
  }

  let busy = false;
  let autoOpening = false;

  async function ensureClaudeSidebarOpen(pane, options = {}) {
    if (busy) return;
    busy = true;
    const respectExistingTab = Boolean(options?.respectExistingTab);
    try {
      const strip = await waitFor(() => findOpenStrip(pane), 2400);
      if (!strip) return;
      const activePane = strip.closest('[data-pane-id]') || pane || document;
      if (isClaudeSidebarActive(activePane, strip)) return;
      if (respectExistingTab) {
        await new Promise((r) => setTimeout(r, 90));
        if (isClaudeSidebarActive(activePane, strip) || hasValidActiveContentTab(activePane, strip)) return;
      }

      // Wait until either an existing tab, a new-tab entry/plugins row, or the '+' button is rendered
      await waitFor(() => findExistingTab(strip) || findMenuTarget() || findPluginsRow() || findNewTabButton(strip), 1800);
      if (respectExistingTab && hasValidActiveContentTab(activePane, strip)) return;

      // 1. Existing '环境 / Environment' tab in strip
      const existingTab = findExistingTab(strip);
      if (existingTab) {
        existingTab.click();
        return;
      }

      // 2. Direct card or inside '插件 >' on the newTab__empty page
      if (await pickClaudeSidebarFromNewTab()) return;

      // 3. Otherwise click '+' new tab button, then pick from new tab / '插件 >'
      const addBtn = findNewTabButton(strip);
      if (!addBtn) return;
      if (addBtn.getAttribute('aria-haspopup') === 'menu') {
        addBtn.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, isPrimary: true,
        }));
        if (addBtn.getAttribute('aria-expanded') !== 'true' && !findMenuTarget() && !findPluginsRow()) addBtn.click();
      } else {
        addBtn.click();
      }
      await waitFor(() => findMenuTarget() || findPluginsRow(), 1800);
      await pickClaudeSidebarFromNewTab();
    } finally {
      setTimeout(() => { busy = false; }, 220);
    }
  }

  async function scheduleAutoOpenForNewChat(pane) {
    if (autoOpening || busy) return;
    autoOpening = true;
    try {
      const ready = await waitFor(() => {
        const view = findMainConversationView(pane) || findMainConversationView(document);
        const toggleBtn = findToggleAuxBtn(pane);
        return view && toggleBtn ? toggleBtn : null;
      }, 6000);
      if (!ready) return;
      const activePane = ready.closest('[data-pane-id]') || pane || document;
      const openStrip = findOpenStrip(activePane);
      if (openStrip) {
        if (!isClaudeSidebarActive(activePane, openStrip)) {
          await ensureClaudeSidebarOpen(activePane);
        }
        return;
      }
      ready.click();
      await new Promise((r) => setTimeout(r, 80));
      await ensureClaudeSidebarOpen(activePane);
    } finally {
      setTimeout(() => { autoOpening = false; }, 300);
    }
  }

  function onCaptureClick(event) {
    if (!event.isTrusted || busy) return;
    const btn = event.target?.closest?.('button[data-testid="toggle-aux-sidebar"]');
    if (btn) {
      const pane = btn.closest('[data-pane-id]') || document;
      const wasOpen = Boolean(findOpenStrip(pane));
      if (!wasOpen) {
        setTimeout(() => void ensureClaudeSidebarOpen(pane, { respectExistingTab: true }), 60);
      }
      return;
    }
    if (autoOpening) return;
    const sendBtn = event.target?.closest?.('button,[role="button"]');
    if (!isSendButton(sendBtn)) return;
    const pane = sendBtn.closest('[data-pane-id]') || document;
    if (isNewEmptyConversation(pane)) {
      void scheduleAutoOpenForNewChat(pane);
    }
  }

  function onCaptureKeydown(event) {
    if (!event.isTrusted || busy || autoOpening) return;
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const composer = event.target?.closest?.(COMPOSER_SELECTOR);
    if (!composer || event.target?.closest?.(SUB_CONV_SELECTOR)) return;
    if (!composerHasPayload(composer)) return;
    const pane = composer.closest('[data-pane-id]') || document;
    if (isNewEmptyConversation(pane)) {
      void scheduleAutoOpenForNewChat(pane);
    }
  }

  const dispose = () => {
    document.removeEventListener('click', onCaptureClick, true);
    document.removeEventListener('keydown', onCaptureKeydown, true);
  };

  window.__agClaudeSidebarEntryCleanup?.();
  window.__agClaudeSidebarEntryCleanup = dispose;
  ctx?.onCleanup?.(dispose);
  document.addEventListener('click', onCaptureClick, true);
  document.addEventListener('keydown', onCaptureKeydown, true);
})(typeof ctx !== 'undefined' ? ctx : undefined);
/* __AG_PLUGIN_CLAUDE_SIDEBAR_ENTRY_END__ */
