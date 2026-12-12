/* 环境侧栏：打开原生侧边提问 */
(function(ctx) {
  if (window !== window.top || !document.documentElement) return;
  const names = {
    add: /^(New Tab|Add Tab|新标签页|新建标签页|添加标签页)$/i,
    ask: /^(Side Question|New Side Question|侧边提问|新建侧边提问|支线提问|新建支线提问)$/i,
  };
  const nameOf = (node) => [node.getAttribute('aria-label'), node.getAttribute('title'), node.textContent]
    .some(label => label && names.add.test(label.trim()));
  const visible = (node) => node.getClientRects().length && !node.closest('[hidden],[inert]');
  const isEnabled = (node) => !node.matches(':disabled,[aria-disabled="true"],[data-disabled]');
  let working = false;

  function panelFrame(event) {
    return [...document.querySelectorAll('iframe[data-testid="sidecar-iframe"]')].find((frame) => {
      if (frame.contentWindow !== event.source || !visible(frame)) return false;
      try {
        const url = new URL(frame.src);
        return url.origin === event.origin && url.protocol === 'plugin:' &&
          /^claude-sidebar--workspace-\d+$/.test(url.hostname) &&
          url.searchParams.has('token') && url.searchParams.has('conversationId');
      } catch { return false; }
    });
  }

  function addButtonFor(frame) {
    const hostedPane = frame.closest('[data-pane-id]');
    const matching = hostedPane ? [...hostedPane.querySelectorAll('[data-side-panel-strip]')].filter(visible) : [];
    const strips = matching.length ? matching : [...document.querySelectorAll('[data-side-panel-strip]')].filter(visible);
    const controlsIn = (elements) => [...new Set(elements.flatMap(element =>
      element ? [...element.querySelectorAll('button,[role="button"]')] : []))]
      .filter(button => visible(button) && isEnabled(button) &&
        (button.dataset.testid === 'side-panel-new-tab-button' || nameOf(button)));
    const direct = controlsIn(strips);
    const controls = direct.length ? direct : controlsIn(strips.map(strip => strip.parentElement));
    return controls.length === 1 ? controls[0] : null;
  }

  function findAskItem() {
    const card = [...document.querySelectorAll('[data-testid="new-tab-card-side-question"]')]
      .find(item => visible(item) && isEnabled(item));
    if (card) return card;
    const candidates = [...document.querySelectorAll('[role="menuitem"],[role="menu"] button,[data-radix-popper-content-wrapper] button')];
    return candidates.find(item => visible(item) && isEnabled(item) &&
      [item.getAttribute('aria-label'), item.getAttribute('title'), item.textContent,
        ...[...item.querySelectorAll('span')].map(span => span.textContent)]
        .some(label => label && names.ask.test(label.trim())));
  }

  function waitForAskItem() {
    return new Promise(resolve => {
      const start = performance.now();
      const look = () => {
        const item = findAskItem();
        if (item || performance.now() - start > 750) resolve(item);
        else setTimeout(look, 25);
      };
      look();
    });
  }

  const COMPOSER_SEL = '[data-testid="agent-input-box"], .surface-composer, [id="antigravity.agentSidePanelInputBox"]';
  const EDITABLE_SEL = '[data-lexical-editor="true"], [contenteditable="true"], textarea';

  function findTargetComposer(frame) {
    const hostedPane = frame.closest?.('[data-pane-id]');
    const scopes = hostedPane ? [hostedPane, document] : [document];
    for (const scope of scopes) {
      const candidates = [...scope.querySelectorAll(COMPOSER_SEL)]
        .filter((el) => !el.closest?.('[data-testid="subagent-tab-conversation"]') && visible(el));
      for (const composer of candidates) {
        const editable = [...composer.querySelectorAll(EDITABLE_SEL)].find(visible);
        if (editable) return { composer, editable };
      }
    }
    return null;
  }

  function injectTextIntoEditable(editable, rawText) {
    try { editable.focus?.({ preventScroll: false }); } catch {}
    const tag = String(editable.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      const cur = String(editable.value || '');
      const nextVal = cur + (cur.trim() ? '\n\n' : '') + rawText;
      const proto = tag === 'TEXTAREA' ? window.HTMLTextAreaElement?.prototype : window.HTMLInputElement?.prototype;
      const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(editable, nextVal);
      else editable.value = nextVal;
      try { editable.setSelectionRange?.(nextVal.length, nextVal.length); } catch {}
      try { editable.dispatchEvent(new Event('input', { bubbles: true })); } catch {}
      return true;
    }

    const existing = String(editable.textContent || '').trim();
    const payload = existing ? `\n\n${rawText}` : rawText;
    const beforeLen = String(editable.textContent || '').length;

    if (typeof document.createRange === 'function' && typeof window.getSelection === 'function') {
      try {
        const range = document.createRange();
        range.selectNodeContents(editable);
        range.collapse(false);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
      } catch {}
    }

    let handled = false;
    try {
      if (typeof DataTransfer === 'function' && typeof ClipboardEvent === 'function') {
        const dt = new DataTransfer();
        dt.setData('text/plain', payload);
        const ev = new ClipboardEvent('paste', {
          clipboardData: dt,
          bubbles: true,
          cancelable: true,
        });
        const dispatched = editable.dispatchEvent(ev);
        handled = !dispatched || ev.defaultPrevented || String(editable.textContent || '').length > beforeLen;
      }
    } catch {}

    if (!handled && typeof document.execCommand === 'function') {
      try {
        handled = Boolean(document.execCommand('insertText', false, payload));
      } catch {}
    }

    return handled || String(editable.textContent || '').length > beforeLen;
  }

  function findEnabledSendButton(composer) {
    if (!composer) return null;
    const buttons = [...composer.querySelectorAll('button[data-testid="send-button"], button[type="submit"], button[aria-label], button[title]')];
    for (const btn of buttons) {
      if (!visible(btn) || !isEnabled(btn)) continue;
      const tid = String(btn.dataset?.testid || '').toLowerCase();
      const label = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''}`;
      if (tid.includes('stop') || tid.includes('cancel') || tid.includes('abort') ||
          /\b(stop|cancel|abort)\b|停止|取消|中断/i.test(label)) {
        continue;
      }
      if (tid === 'send-button' || btn.type === 'submit' || /\bsend\b|发送|submit/i.test(label)) {
        return btn;
      }
    }
    return null;
  }

  function waitForSendButton(composer, timeoutMs = 300) {
    return new Promise((resolve) => {
      const start = performance.now();
      const poll = () => {
        const btn = findEnabledSendButton(composer);
        if (btn || performance.now() - start >= timeoutMs) resolve(btn || null);
        else setTimeout(poll, 40);
      };
      setTimeout(poll, 80);
    });
  }

  async function handleSendReview(event, frame) {
    const requestId = event.data.requestId;
    const text = event.data.text;
    const reply = (ok, submitted = false) => event.source.postMessage({
      type: 'claude-sidebar:send-review-result', requestId, ok, submitted,
    }, event.origin);
    if (typeof text !== 'string' || !text.trim() || text.length > 60000) return reply(false, false);
    if (working) return reply(false, false);
    working = true;
    try {
      const target = findTargetComposer(frame);
      if (!target) return reply(false, false);
      const ok = injectTextIntoEditable(target.editable, text);
      if (!ok) return reply(false, false);
      if (event.data.submit === true) {
        const sendBtn = await waitForSendButton(target.composer, 300);
        if (sendBtn) {
          sendBtn.click();
          return reply(true, true);
        }
      }
      return reply(true, false);
    } catch {
      return reply(false, false);
    } finally {
      working = false;
    }
  }

  let stagedReview = null;
  let stagePillEl = null;
  let attachingOnSend = false;

  function isEnglishUi() {
    const lang = window.__ag_runtime_ui_lang || document.documentElement?.lang || 'zh';
    return String(lang).toLowerCase().startsWith('en');
  }

  function ensureStageStyle() {
    if (typeof document.createElement !== 'function' || document.getElementById?.('ag-sidebar-review-stage-style')) return;
    const style = document.createElement('style');
    style.id = 'ag-sidebar-review-stage-style';
    style.textContent = `
      [data-ag-sidebar-review-pill="1"] {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin: 0 0 6px 2px;
        padding: 3px 8px 3px 9px;
        border-radius: 999px;
        border: 1px solid color-mix(in srgb, var(--cds-clay, #d97757) 38%, var(--border, rgba(128,128,128,0.28)));
        background: color-mix(in srgb, var(--cds-clay, #d97757) 10%, var(--card, rgba(252,252,251,0.96)));
        color: var(--foreground, inherit);
        font-size: 11.5px;
        line-height: 1.35;
        max-width: 100%;
        user-select: none;
      }
      [data-ag-sidebar-review-pill="1"] .ag-srp-main {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        font-weight: 500;
        padding: 0;
        cursor: pointer;
      }
      [data-ag-sidebar-review-pill="1"] .ag-srp-dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: var(--cds-clay, #d97757);
        flex-shrink: 0;
      }
      [data-ag-sidebar-review-pill="1"] .ag-srp-send {
        border: 0;
        border-radius: 999px;
        padding: 1px 7px;
        background: color-mix(in srgb, var(--cds-clay, #d97757) 18%, transparent);
        color: var(--cds-clay, #d97757);
        font: inherit;
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
      }
      [data-ag-sidebar-review-pill="1"] .ag-srp-send:hover {
        background: color-mix(in srgb, var(--cds-clay, #d97757) 28%, transparent);
      }
      [data-ag-sidebar-review-pill="1"] .ag-srp-clear {
        border: 0;
        background: transparent;
        color: var(--muted-foreground, currentColor);
        opacity: 0.72;
        font-size: 13px;
        line-height: 1;
        padding: 0 2px;
        cursor: pointer;
      }
      [data-ag-sidebar-review-pill="1"] .ag-srp-clear:hover {
        opacity: 1;
      }
    `;
    (document.head || document.documentElement)?.appendChild?.(style);
  }

  function removeStagePill() {
    if (stagePillEl) {
      try { stagePillEl.remove?.(); } catch {}
      stagePillEl = null;
    }
  }

  function clearStagedReview(notifySidebar = false) {
    const prev = stagedReview;
    stagedReview = null;
    removeStagePill();
    if (notifySidebar && prev?.sourceWin) {
      try {
        prev.sourceWin.postMessage({ type: 'claude-sidebar:clear-staged-review' }, prev.sourceOrigin);
      } catch {}
    }
  }

  async function flushStagedAndSubmit(targetOverride = null) {
    if (!stagedReview || attachingOnSend) return false;
    attachingOnSend = true;
    const pending = stagedReview;
    try {
      const target = targetOverride || findTargetComposer(pending.frame);
      if (!target) return false;
      clearStagedReview(true);
      const ok = injectTextIntoEditable(target.editable, pending.markdown);
      if (!ok) return false;
      const sendBtn = await waitForSendButton(target.composer, 300);
      if (sendBtn) sendBtn.click();
      return Boolean(sendBtn);
    } finally {
      attachingOnSend = false;
    }
  }

  function renderStagePill() {
    if (!stagedReview || stagedReview.count <= 0) {
      removeStagePill();
      return;
    }
    const target = findTargetComposer(stagedReview.frame);
    if (!target?.composer || typeof document.createElement !== 'function') return;
    ensureStageStyle();
    const en = isEnglishUi();
    const count = stagedReview.count;
    const labelText = en
      ? (count === 1 ? '1 comment' : `${count} comments`)
      : `${count} 条批注`;
    const sendText = en ? 'Send' : '直接发送';
    const clearTitle = en ? 'Clear staged comments' : '清空暂存批注';

    if (!stagePillEl || !stagePillEl.isConnected) {
      const pill = document.createElement('div');
      pill.setAttribute('data-ag-sidebar-review-pill', '1');

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'ag-srp-main';
      const dot = document.createElement('span');
      dot.className = 'ag-srp-dot';
      const txt = document.createElement('span');
      txt.className = 'ag-srp-text';
      mainBtn.append?.(dot, txt);
      mainBtn.addEventListener?.('click', () => {
        const curTarget = findTargetComposer(stagedReview?.frame);
        if (!curTarget) return;
        const hasDraft = Boolean(String(curTarget.editable.value ?? curTarget.editable.textContent ?? '').trim());
        if (hasDraft) void flushStagedAndSubmit(curTarget);
        else curTarget.editable.focus?.({ preventScroll: false });
      });

      const sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.className = 'ag-srp-send';
      sendBtn.addEventListener?.('click', () => void flushStagedAndSubmit());

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'ag-srp-clear';
      clearBtn.textContent = '×';
      clearBtn.addEventListener?.('click', () => clearStagedReview(true));

      pill.append?.(mainBtn, sendBtn, clearBtn);
      stagePillEl = pill;
    }

    const txtNode = stagePillEl.querySelector?.('.ag-srp-text');
    if (txtNode) txtNode.textContent = labelText;
    const sendNode = stagePillEl.querySelector?.('.ag-srp-send');
    if (sendNode) sendNode.textContent = sendText;
    const clearNode = stagePillEl.querySelector?.('.ag-srp-clear');
    if (clearNode) {
      clearNode.setAttribute('title', clearTitle);
      clearNode.setAttribute('aria-label', clearTitle);
    }
    if (stagedReview.summary) stagePillEl.setAttribute('title', stagedReview.summary);

    const parent = target.composer.parentElement;
    if (parent && typeof parent.insertBefore === 'function') {
      if (stagePillEl.parentElement !== parent || stagePillEl.nextElementSibling !== target.composer) {
        parent.insertBefore(stagePillEl, target.composer);
      }
    } else if (typeof target.composer.insertBefore === 'function') {
      if (stagePillEl.parentElement !== target.composer || target.composer.firstChild !== stagePillEl) {
        target.composer.insertBefore(stagePillEl, target.composer.firstChild || null);
      }
    } else if (typeof target.composer.appendChild === 'function' && stagePillEl.parentElement !== target.composer) {
      target.composer.appendChild(stagePillEl);
    }
  }

  function handleSyncReviewStage(event, frame) {
    const count = Number(event.data?.count || 0);
    const markdown = typeof event.data?.markdown === 'string' ? event.data.markdown : '';
    if (count <= 0 || !markdown.trim()) {
      stagedReview = null;
      removeStagePill();
      return;
    }
    stagedReview = {
      count,
      fileCount: Number(event.data?.fileCount || 1),
      markdown,
      summary: typeof event.data?.summary === 'string' ? event.data.summary : '',
      sourceWin: event.source,
      sourceOrigin: event.origin,
      frame,
    };
    renderStagePill();
  }

  function onComposerKeyDown(e) {
    if (!stagedReview || attachingOnSend) return;
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const target = findTargetComposer(stagedReview.frame);
    if (!target) return;
    if (e.target !== target.editable && !target.editable.contains?.(e.target)) return;
    e.preventDefault?.();
    e.stopImmediatePropagation?.();
    void flushStagedAndSubmit(target);
  }

  function onComposerClick(e) {
    if (!stagedReview || attachingOnSend || e.isTrusted === false) return;
    const btn = e.target?.closest?.('button');
    if (!btn) return;
    const target = findTargetComposer(stagedReview.frame);
    if (!target || !target.composer.contains?.(btn)) return;
    const sendBtn = findEnabledSendButton(target.composer);
    if (sendBtn !== btn) return;
    e.preventDefault?.();
    e.stopImmediatePropagation?.();
    void flushStagedAndSubmit(target);
  }

  async function onRequest(event) {
    const msgType = event.data?.type;
    if (msgType === 'claude-sidebar:sync-review-stage') {
      const frame = panelFrame(event);
      if (frame) handleSyncReviewStage(event, frame);
      return;
    }
    if (typeof event.data?.requestId !== 'string' || event.data.requestId.length > 80) return;
    if (msgType !== 'claude-sidebar:open-side-question' && msgType !== 'claude-sidebar:send-review') return;
    const frame = panelFrame(event);
    if (!frame) return;
    if (msgType === 'claude-sidebar:send-review') {
      await handleSendReview(event, frame);
      return;
    }
    const reply = (ok) => event.source.postMessage({
      type: 'claude-sidebar:side-question-result', requestId: event.data.requestId, ok,
    }, event.origin);
    if (working) return reply(false);
    working = true;
    try {
      const button = addButtonFor(frame);
      if (!button) return reply(false);
      const existing = findAskItem();
      if (!existing && button.getAttribute('aria-expanded') !== 'true') {
        if (button.getAttribute('aria-haspopup') === 'menu') {
          button.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, isPrimary: true,
          }));
          if (button.getAttribute('aria-expanded') !== 'true' && !findAskItem()) button.click();
        } else button.click();
      }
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
    document.removeEventListener('keydown', onComposerKeyDown, true);
    document.removeEventListener('click', onComposerClick, true);
    removeStagePill();
    document.getElementById?.('ag-sidebar-review-stage-style')?.remove?.();
    stagedReview = null;
  };
  window.__claudeSidebarSideQuestionCleanup?.();
  window.__claudeSidebarSideQuestionCleanup = dispose;
  window.addEventListener('message', onRequest);
  document.addEventListener('keydown', onComposerKeyDown, true);
  document.addEventListener('click', onComposerClick, true);
  ctx?.onCleanup?.(dispose);
})(typeof ctx !== "undefined" ? ctx : undefined);

/* __AG_PLUGIN_CLAUDE_SIDEBAR_ENTRY_START__ */
;(function (ctx) {
  const TAB_RE = /^(environment|workspace|环境|工作台|工作区|claude\s*sidebar)$/i;
  const MENU_RE = /claude\s*sidebar|environment|^workspace$|^环境$|^工作台$|^工作区$/i;
  const PLUGINS_RE = /^(插件|plugins?)$/i;
  const ADD_RE = /^(add tab|new tab|新建标签页?|新标签页|添加标签页?|\+)$/i;

  const visible = (node) => Boolean(node && node.getClientRects().length && !node.closest('[hidden],[inert]'));
  const isEnabled = (node) => Boolean(node && !node.matches(':disabled,[aria-disabled="true"],[data-disabled]'));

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
      const tick = () => {
        const hit = fn();
        if (hit || performance.now() - start > timeoutMs) resolve(hit);
        else setTimeout(tick, 30);
      };
      tick();
    });
  }

  let busy = false;
  async function ensureClaudeSidebarOpen(pane) {
    if (busy) return;
    busy = true;
    try {
      const strip = await waitFor(() => findOpenStrip(pane), 2400);
      if (!strip) return;
      const activePane = strip.closest('[data-pane-id]') || pane || document;
      if (isClaudeSidebarActive(activePane, strip)) return;

      // Wait until either an existing tab, a new-tab entry/plugins row, or the '+' button is rendered
      await waitFor(() => findExistingTab(strip) || findMenuTarget() || findPluginsRow() || findNewTabButton(strip), 1800);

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

  function onCaptureClick(event) {
    if (!event.isTrusted || busy) return;
    const btn = event.target?.closest?.('button[data-testid="toggle-aux-sidebar"]');
    if (!btn) return;
    const pane = btn.closest('[data-pane-id]') || document;
    const wasOpen = Boolean(findOpenStrip(pane));
    if (!wasOpen) {
      setTimeout(() => void ensureClaudeSidebarOpen(pane), 60);
    }
  }

  const dispose = () => {
    document.removeEventListener('click', onCaptureClick, true);
  };

  window.__agClaudeSidebarEntryCleanup?.();
  window.__agClaudeSidebarEntryCleanup = dispose;
  ctx?.onCleanup?.(dispose);
  document.addEventListener('click', onCaptureClick, true);
})(typeof ctx !== 'undefined' ? ctx : undefined);
/* __AG_PLUGIN_CLAUDE_SIDEBAR_ENTRY_END__ */
