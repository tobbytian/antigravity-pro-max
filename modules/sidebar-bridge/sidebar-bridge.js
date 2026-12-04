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

  async function onRequest(event) {
    if (event.data?.type !== 'claude-sidebar:open-side-question' ||
        typeof event.data.requestId !== 'string' || event.data.requestId.length > 80) return;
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

  const dispose = () => window.removeEventListener('message', onRequest);
  window.__claudeSidebarSideQuestionCleanup?.();
  window.__claudeSidebarSideQuestionCleanup = dispose;
  window.addEventListener('message', onRequest);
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
