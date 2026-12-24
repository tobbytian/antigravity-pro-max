/* __AG_PLUGIN_CLAUDE_MICRO_START__ */
((ctx) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.top !== window || window.location?.protocol === 'plugin:') return;
  if (ctx?.config?.enabled === false) return;

  if (typeof window.__ag_teardown_claude_micro_fn === 'function') {
    try { window.__ag_teardown_claude_micro_fn(); } catch {}
  }
  if (ctx?.modules?.claudeMicro === false || ctx?.config?.userModules?.claudeMicro === false) return;

  const VIEW_SELECTOR = '[data-testid="conversation-view"], [data-testid="side-question-tab-conversation"], [data-testid="subagent-tab-conversation"]';
  const USER_SELECTOR = '[data-testid="user-input-step"]';
  const RESPONSE_SELECTOR = '[data-testid="agent-response"]';
  const CAPTION_SELECTOR = '[data-ag-turn-caption]';
  const EXCLUDED_ACTION_ANCESTORS = '[role="dialog"], [data-testid="changed-files-card"], [data-testid="turn-cards-container"], [data-testid="step-plan"], [data-testid="step-plan-chip"], [data-ag-turn-activity-bar]';
  const SIDEBAR_ROOT_SELECTOR = '[data-testid="conversation-list-sidebar"]';
  const SIDEBAR_ROW_SELECTOR = '[data-testid="conversation-row-sidebar"], .agy-sidebar-row';
  const SIDEBAR_SHOW_MORE_RE = /^(?:查看全部|显示全部|展开全部|收起|show\s+(?:all|more|less)|see\s+(?:all|more|less))/i;
  const RELATIVE_TIME_RE = /^(?:now|just\s*now|today|yesterday|刚刚|今天|昨天|\d+\s*(?:s|sec|secs|m|min|mins|h|hr|hrs|d|w|wk|wks|mo|mos|y|yr|yrs)(?:\s*ago)?|\d+\s*(?:秒|分钟?|小时|时|天|周|个月|月|年)(?:前)?)$/i;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const rawSub = (typeof ctx?.config?.claudeMicro === 'object' && ctx.config.claudeMicro) ||
    (typeof ctx?.modules?.claudeMicro === 'object' && ctx.modules.claudeMicro) ||
    {};
  const flags = {
    captionRoll: rawSub.captionRoll !== false,
    buttonSpring: rawSub.buttonSpring !== false,
    userBubbleEnter: rawSub.userBubbleEnter === true,
    chipAndStepEnter: rawSub.chipAndStepEnter !== false,
    actionRevealAndResolve: rawSub.actionRevealAndResolve !== false,
    hideSidebarTime: rawSub.hideSidebarTime !== false,
    flushSidebarIndent: rawSub.flushSidebarIndent !== false,
  };

  const FLAG_ATTRS = [
    ['data-ag-micro-caption-roll', flags.captionRoll],
    ['data-ag-micro-btn-spring', flags.buttonSpring],
    ['data-ag-micro-user-enter', flags.userBubbleEnter],
    ['data-ag-micro-chip-enter', flags.chipAndStepEnter],
    ['data-ag-micro-action-reveal', flags.actionRevealAndResolve],
    ['data-ag-micro-hide-sidebar-time', flags.hideSidebarTime],
    ['data-ag-micro-flush-sidebar', flags.flushSidebarIndent],
  ];

  const docEl = document.documentElement;
  for (const [attr, enabled] of FLAG_ATTRS) {
    if (enabled) docEl.setAttribute(attr, '1');
    else docEl.removeAttribute(attr);
  }

  const captionState = new WeakMap();
  const captionObservers = new Map();
  const seenUserSteps = new WeakSet();
  const scannedAnchors = new WeakSet();
  const viewState = new WeakMap();
  const userEnterTimers = new Map();
  const resolveTimers = new Map();
  const markedActionNodes = new Set();
  const markedHosts = new Set();
  const markedSidebarTimes = new Set();
  const markedSidebarFlush = new Set();
  const markedSidebarFlushRows = new Set();
  const markedSidebarRoots = new Set();
  let scanTimer = 0;
  let rafHandle = 0;
  let deferActionScanUntil = 0;
  let deferredActionTimer = 0;
  const bootSuppressUntil = Date.now() + 700;

  function prefersReducedMotion() {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  }

  function isVisible(el) {
    if (!el || !el.isConnected || el.hidden) return false;
    return typeof el.getClientRects !== 'function' || el.getClientRects().length > 0;
  }

  function scheduleDomWrite(fn) {
    if (typeof window.requestAnimationFrame === 'function') {
      return window.requestAnimationFrame(fn);
    }
    fn();
    return 0;
  }

  function clearCaptionRoll(el) {
    const state = captionState.get(el);
    if (state?.timer) {
      window.clearTimeout(state.timer);
      state.timer = 0;
    }
    if (state?.onEnd) {
      el.removeEventListener?.('animationend', state.onEnd);
      state.onEnd = null;
    }
    el.classList?.remove('cds-micro-roll', 'cds-micro-roll-a', 'cds-micro-roll-b');
    el.removeAttribute?.('data-cds-roll-from');
  }

  function syncCaptionElement(el) {
    if (!flags.captionRoll || !el || !el.isConnected || document.hidden || prefersReducedMotion()) return;
    const text = (el.textContent || '').trim();
    const running = el.closest?.('[data-ag-turn-running="1"]');
    const prev = captionState.get(el);
    if (!prev) {
      captionState.set(el, { text, timer: 0, phase: false });
      return;
    }
    if (!running || !text || text === prev.text) {
      prev.text = text;
      return;
    }
    const oldText = prev.text;
    prev.text = text;
    if (!oldText) return;
    if (prev.timer) window.clearTimeout(prev.timer);
    if (prev.onEnd) {
      el.removeEventListener?.('animationend', prev.onEnd);
      prev.onEnd = null;
    }
    prev.phase = !prev.phase;
    const activeCls = prev.phase ? 'cds-micro-roll-a' : 'cds-micro-roll-b';
    const inactiveCls = prev.phase ? 'cds-micro-roll-b' : 'cds-micro-roll-a';
    el.classList?.remove(inactiveCls);
    el.setAttribute('data-cds-roll-from', oldText);
    el.classList?.add('cds-micro-roll', activeCls);
    const finishRoll = () => {
      if (prev.timer) {
        window.clearTimeout(prev.timer);
        prev.timer = 0;
      }
      if (prev.onEnd) {
        el.removeEventListener?.('animationend', prev.onEnd);
        prev.onEnd = null;
      }
      if (el.isConnected) {
        el.classList?.remove('cds-micro-roll', 'cds-micro-roll-a', 'cds-micro-roll-b');
        el.removeAttribute('data-cds-roll-from');
      }
    };
    if (typeof el.addEventListener === 'function') {
      const onEnd = (ev) => {
        if (!ev || ev.target !== el || (ev.animationName && !ev.animationName.startsWith('cds-micro-roll-in'))) return;
        finishRoll();
      };
      prev.onEnd = onEnd;
      el.addEventListener('animationend', onEnd);
    }
    prev.timer = window.setTimeout(finishRoll, 220);
  }

  function bindCaptionObservers() {
    if (!flags.captionRoll) return;
    for (const [el, obs] of captionObservers) {
      if (!el.isConnected || !el.closest?.('[data-ag-turn-running="1"]')) {
        obs.disconnect();
        captionObservers.delete(el);
      }
    }
    document.querySelectorAll(CAPTION_SELECTOR).forEach((el) => {
      if (!el.isConnected) return;
      syncCaptionElement(el);
      if (!el.closest?.('[data-ag-turn-running="1"]')) return;
      if (!captionObservers.has(el)) {
        const obs = new MutationObserver(() => syncCaptionElement(el));
        obs.observe(el, { characterData: true, childList: true, subtree: true });
        captionObservers.set(el, obs);
      }
    });
  }

  function resolveUserBubbleTarget(stepEl) {
    if (!stepEl || typeof stepEl.querySelectorAll !== 'function') return stepEl;
    const candidates = stepEl.querySelectorAll('[class*="rounded"]');
    for (const el of candidates) {
      if (!el || !el.isConnected || el === stepEl) continue;
      if (el.closest?.('button, svg, [role="button"]')) continue;
      if ((el.textContent || '').trim() || el.querySelector?.('img, pre, p, span')) {
        return el;
      }
    }
    return stepEl;
  }

  function syncUserEntrances(initial = false) {
    if (!flags.userBubbleEnter) return;
    const nowMs = Date.now();
    document.querySelectorAll(VIEW_SELECTOR).forEach((v) => {
      const cid = v.getAttribute?.('data-cascade-id') || null;
      let st = viewState.get(v);
      if (!st) {
        st = { cascadeId: cid, suppressUntil: nowMs + 700 };
        viewState.set(v, st);
      } else if (cid && cid !== st.cascadeId) {
        st.cascadeId = cid;
        st.suppressUntil = nowMs + 700;
      }
    });
    const baseSuppress = initial || nowMs < bootSuppressUntil || document.hidden || prefersReducedMotion();
    document.querySelectorAll(USER_SELECTOR).forEach((el) => {
      if (seenUserSteps.has(el)) return;
      seenUserSteps.add(el);
      const ownerView = el.closest?.(VIEW_SELECTOR);
      const viewSuppress = ownerView ? nowMs < (viewState.get(ownerView)?.suppressUntil || 0) : false;
      if (baseSuppress || viewSuppress) return;
      deferActionScanUntil = Date.now() + 520;
      const target = resolveUserBubbleTarget(el);
      target.setAttribute('data-cds-um-enter', 'pending');
      const prevEntry = userEnterTimers.get(target);
      if (prevEntry) {
        if (prevEntry.raf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(prevEntry.raf);
        if (prevEntry.timer) window.clearTimeout(prevEntry.timer);
      }
      const entry = { raf: 0, timer: 0 };
      const startMotion = () => {
        entry.raf = 0;
        entry.timer = 0;
        if (!target.isConnected) return;
        target.setAttribute('data-cds-um-enter', '1');
        entry.timer = window.setTimeout(() => {
          userEnterTimers.delete(target);
          if (target.isConnected) target.removeAttribute('data-cds-um-enter');
        }, 280);
      };
      entry.timer = window.setTimeout(startMotion, 180);
      userEnterTimers.set(target, entry);
    });
  }

  function isActionButton(btn) {
    if (!btn || btn.tagName?.toLowerCase?.() !== 'button' || !isVisible(btn)) return false;
    if (btn.closest?.(EXCLUDED_ACTION_ANCESTORS)) return false;
    return Boolean(btn.querySelector?.('svg') || btn.getAttribute?.('aria-label') || btn.getAttribute?.('title'));
  }

  function findActionRow(container) {
    if (!container || !isVisible(container) || container.matches?.(EXCLUDED_ACTION_ANCESTORS)) return null;
    const buttons = [...container.querySelectorAll('button')].filter(isActionButton);
    if (buttons.length < 2 || buttons.length > 8) return null;
    const candidates = [container, ...container.querySelectorAll('div, footer')].filter((el) => {
      if (el.matches?.(EXCLUDED_ACTION_ANCESTORS) || !isVisible(el)) return false;
      return buttons.every((btn) => el.contains(btn));
    });
    return candidates[candidates.length - 1] || null;
  }

  function syncActionRows() {
    if (!flags.actionRevealAndResolve) return;
    const nowMs = Date.now();
    if (nowMs < deferActionScanUntil) {
      if (!deferredActionTimer) {
        deferredActionTimer = window.setTimeout(() => {
          deferredActionTimer = 0;
          if (!document.hidden) syncActionRows();
        }, Math.max(40, deferActionScanUntil - nowMs + 20));
      }
      return;
    }
    document.querySelectorAll(`${RESPONSE_SELECTOR}, ${USER_SELECTOR}`).forEach((anchor) => {
      if (scannedAnchors.has(anchor)) return;
      if (anchor.querySelector?.('[data-ag-turn-running="1"]')) return;
      let sib = anchor.nextElementSibling;
      for (let steps = 0; sib && steps < 4; sib = sib.nextElementSibling, steps++) {
        if (sib.matches?.(`${USER_SELECTOR}, ${RESPONSE_SELECTOR}`)) break;
        const row = findActionRow(sib);
        if (!row) continue;
        scannedAnchors.add(anchor);
        if (!row.hasAttribute('data-cds-action-row')) {
          row.setAttribute('data-cds-action-row', '1');
          markedActionNodes.add(row);
        }
        const host = anchor.parentElement;
        if (host && !host.hasAttribute('data-cds-action-host')) {
          host.setAttribute('data-cds-action-host', '1');
          markedHosts.add(host);
        }
        break;
      }
    });
  }

  function clearResolve(btn) {
    const entry = resolveTimers.get(btn);
    if (entry) {
      window.clearTimeout(entry.timer);
      entry.overlay?.remove?.();
      resolveTimers.delete(btn);
    }
    btn.removeAttribute?.('data-cds-resolving');
  }

  function mountResolveCheckmark(btn) {
    if (!btn || !btn.isConnected || typeof document.createElementNS !== 'function') return;
    clearResolve(btn);
    btn.setAttribute('data-cds-resolving', '1');
    const overlay = document.createElement('span');
    overlay.className = 'cds-micro-resolve-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('class', 'cds-micro-resolve-rect');
    rect.setAttribute('x', '1.5');
    rect.setAttribute('y', '1.5');
    rect.setAttribute('width', '13');
    rect.setAttribute('height', '13');
    rect.setAttribute('rx', '3.5');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', 'cds-micro-resolve-check');
    path.setAttribute('d', 'M4.5 8.3l2.3 2.3 4.7-5');
    svg.appendChild(rect);
    svg.appendChild(path);
    overlay.appendChild(svg);
    btn.appendChild(overlay);
    const timer = window.setTimeout(() => clearResolve(btn), 900);
    resolveTimers.set(btn, { timer, overlay });
  }

  function onDocumentClick(ev) {
    if (!flags.actionRevealAndResolve || prefersReducedMotion()) return;
    const target = ev?.target?.nodeType === 1 ? ev.target : ev?.target?.parentElement;
    const btn = target?.closest?.('button');
    if (!btn || btn.disabled || !btn.closest?.(VIEW_SELECTOR)) return;
    if (btn.closest?.(EXCLUDED_ACTION_ANCESTORS)) return;
    const hint = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''} ${btn.getAttribute('data-testid') || ''}`;
    if (!/copy|复制/i.test(hint)) return;
    mountResolveCheckmark(btn);
  }

  function syncSidebarTimestamps() {
    if (!flags.hideSidebarTime) return;
    for (const el of [...markedSidebarTimes]) {
      const txt = (el.textContent || '').trim();
      if (!el.isConnected || !txt || txt.length > 16 || !RELATIVE_TIME_RE.test(txt)) {
        el.removeAttribute?.('data-cds-sidebar-time');
        markedSidebarTimes.delete(el);
      }
    }
    const rows = document.querySelectorAll(SIDEBAR_ROW_SELECTOR);
    const containers = rows.length > 0 ? rows : document.querySelectorAll(SIDEBAR_ROOT_SELECTOR);
    containers.forEach((container) => {
      container.querySelectorAll('span, div, time').forEach((el) => {
        if (el.tagName !== 'TIME' && (el.children?.length || 0) > 0) return;
        if (el.classList?.contains('truncate')) return;
        if (el.closest?.('h1, h2, h3, [data-testid="project-header"], [data-project-card="true"], [role="dialog"], [role="menu"], [role="tooltip"]')) return;
        const text = (el.textContent || '').trim();
        if (!text || text.length > 16 || !RELATIVE_TIME_RE.test(text)) return;
        if (!el.hasAttribute('data-cds-sidebar-time')) {
          el.setAttribute('data-cds-sidebar-time', '1');
        }
        markedSidebarTimes.add(el);
      });
    });
  }

  function syncSidebarAlignment() {
    if (!flags.flushSidebarIndent) return;
    for (const el of [...markedSidebarFlush]) {
      if (!el.isConnected) markedSidebarFlush.delete(el);
    }
    for (const el of [...markedSidebarFlushRows]) {
      if (!el.isConnected) markedSidebarFlushRows.delete(el);
    }
    for (const el of [...markedSidebarRoots]) {
      if (!el.isConnected) markedSidebarRoots.delete(el);
    }
    const rows = document.querySelectorAll(SIDEBAR_ROW_SELECTOR);
    const seenLists = new Set();
    const seenGroups = new Set();
    const plans = [];

    // Phase 1: Batch all layout reads before any DOM/style writes
    rows.forEach((row) => {
      const listEl = row.parentElement;
      if (!listEl || seenLists.has(listEl)) return;
      seenLists.add(listEl);

      let group = null;
      let headerBtn = null;
      let cur = listEl.parentElement;
      for (let depth = 0; cur && depth < 6; depth += 1) {
        if (cur === document.body || cur === document.documentElement) break;
        const hit = cur.querySelector?.('button[data-testid="project-header"]');
        if (hit) {
          group = cur;
          headerBtn = hit;
          break;
        }
        if (cur.matches?.(SIDEBAR_ROOT_SELECTOR)) break;
        cur = cur.parentElement;
      }
      if (!group || !headerBtn) return;

      let ml = 0;
      let pl = 8;
      if (typeof headerBtn.getBoundingClientRect === 'function' && typeof group.getBoundingClientRect === 'function') {
        const hr = headerBtn.getBoundingClientRect();
        const gr = group.getBoundingClientRect();
        if (hr.width > 0 && gr.width > 0) {
          ml = Math.max(0, Math.round(hr.left - gr.left));
        }
      }
      if (typeof window.getComputedStyle === 'function') {
        const computedPl = parseFloat(window.getComputedStyle(headerBtn).paddingLeft);
        if (Number.isFinite(computedPl) && computedPl >= 0) {
          pl = Math.round(computedPl);
        }
      }

      const showMoreBtns = [];
      if (!seenGroups.has(group)) {
        seenGroups.add(group);
        group.querySelectorAll('button, [role="button"]').forEach((btn) => {
          if (btn === headerBtn || btn.closest?.(SIDEBAR_ROW_SELECTOR)) return;
          const text = (btn.textContent || '').trim();
          if (text && SIDEBAR_SHOW_MORE_RE.test(text)) showMoreBtns.push(btn);
        });
      }

      plans.push({
        listEl,
        group,
        headerBtn,
        sidebarRoot: group.closest?.(SIDEBAR_ROOT_SELECTOR) || null,
        mlPx: `${ml}px`,
        plPx: `${pl}px`,
        showMoreBtns,
      });
    });

    // Phase 2: Apply attribute & CSS variable writes only when changed
    const setVarIfChanged = (el, name, val) => {
      if (!el?.style || typeof el.style.setProperty !== 'function') return;
      if (typeof el.style.getPropertyValue === 'function' && el.style.getPropertyValue(name) === val) return;
      el.style.setProperty(name, val);
    };

    for (const plan of plans) {
      const { listEl, group, headerBtn, sidebarRoot, mlPx, plPx, showMoreBtns } = plan;
      for (let anc = listEl; anc && anc !== group; anc = anc.parentElement) {
        if (anc.getAttribute?.('data-cds-sidebar-flush') !== '1') {
          anc.setAttribute('data-cds-sidebar-flush', '1');
        }
        markedSidebarFlush.add(anc);
      }

      if (sidebarRoot) {
        setVarIfChanged(sidebarRoot, '--cds-sidebar-row-ml', mlPx);
        setVarIfChanged(sidebarRoot, '--cds-sidebar-row-pl', plPx);
        markedSidebarRoots.add(sidebarRoot);
      }

      for (const child of listEl.children || []) {
        if (child === headerBtn) continue;
        const tag = child.tagName?.toUpperCase?.();
        if (tag === 'SVG' || tag === 'STYLE') continue;
        if (child.getAttribute?.('data-cds-sidebar-flush-row') !== '1') {
          child.setAttribute('data-cds-sidebar-flush-row', '1');
        }
        setVarIfChanged(child, '--cds-sidebar-row-ml', mlPx);
        setVarIfChanged(child, '--cds-sidebar-row-pl', plPx);
        markedSidebarFlushRows.add(child);
      }

      for (const btn of showMoreBtns) {
        for (let anc = btn.parentElement; anc && anc !== group; anc = anc.parentElement) {
          if (anc.getAttribute?.('data-cds-sidebar-flush') !== '1') {
            anc.setAttribute('data-cds-sidebar-flush', '1');
          }
          markedSidebarFlush.add(anc);
        }
        if (btn.getAttribute?.('data-cds-sidebar-flush-row') !== '1') {
          btn.setAttribute('data-cds-sidebar-flush-row', '1');
        }
        setVarIfChanged(btn, '--cds-sidebar-row-ml', mlPx);
        setVarIfChanged(btn, '--cds-sidebar-row-pl', plPx);
        markedSidebarFlushRows.add(btn);
      }
    }
  }

  function runScan(initial = false) {
    scanTimer = 0;
    if (document.hidden) return;
    const flush = () => {
      rafHandle = 0;
      if (document.hidden) return;
      bindCaptionObservers();
      syncUserEntrances(initial);
      syncActionRows();
      syncSidebarTimestamps();
      syncSidebarAlignment();
    };
    if (initial) {
      flush();
    } else {
      if (rafHandle && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafHandle);
      }
      rafHandle = scheduleDomWrite(flush);
    }
  }

  function scheduleScan() {
    if (document.hidden || scanTimer) return;
    scanTimer = window.setTimeout(() => runScan(false), 140);
  }

  function isRelevantMutation(record) {
    const target = record.target?.nodeType === 1 ? record.target : record.target?.parentElement;
    if (!target) return false;
    if (target.closest?.('.cds-micro-resolve-overlay')) return false;
    if (target.closest?.(`${SIDEBAR_ROOT_SELECTOR}, ${SIDEBAR_ROW_SELECTOR}`)) return true;
    if (record.type === 'attributes') {
      return record.attributeName === 'data-cascade-id' || record.attributeName === 'data-ag-turn-running';
    }
    for (const list of [record.addedNodes, record.removedNodes]) {
      for (const node of list) {
        if (node.nodeType !== 1) continue;
        if (node.matches?.('.cds-micro-resolve-overlay')) continue;
        if (node.matches?.(`${USER_SELECTOR}, ${RESPONSE_SELECTOR}, ${CAPTION_SELECTOR}, ${VIEW_SELECTOR}, ${SIDEBAR_ROOT_SELECTOR}, ${SIDEBAR_ROW_SELECTOR}, button`) ||
            node.querySelector?.(`${USER_SELECTOR}, ${RESPONSE_SELECTOR}, ${CAPTION_SELECTOR}, ${SIDEBAR_ROOT_SELECTOR}, ${SIDEBAR_ROW_SELECTOR}`)) {
          return true;
        }
      }
    }
    return false;
  }

  function isSidebarMutation(record) {
    const target = record.target?.nodeType === 1 ? record.target : record.target?.parentElement;
    if (target?.closest?.(`${SIDEBAR_ROOT_SELECTOR}, ${SIDEBAR_ROW_SELECTOR}`)) return true;
    for (const list of [record.addedNodes, record.removedNodes]) {
      for (const node of list) {
        if (node.nodeType !== 1) continue;
        if (node.matches?.(`${SIDEBAR_ROOT_SELECTOR}, ${SIDEBAR_ROW_SELECTOR}`) ||
            node.querySelector?.(`${SIDEBAR_ROOT_SELECTOR}, ${SIDEBAR_ROW_SELECTOR}`)) {
          return true;
        }
      }
    }
    return false;
  }

  let sidebarRafHandle = 0;

  function scheduleSidebarSync() {
    if (document.hidden) return;
    const run = () => {
      sidebarRafHandle = 0;
      if (document.hidden) return;
      syncSidebarTimestamps();
      syncSidebarAlignment();
    };
    if (typeof window.requestAnimationFrame === 'function') {
      if (sidebarRafHandle) return;
      sidebarRafHandle = window.requestAnimationFrame(run);
    } else {
      run();
    }
  }

  const observer = new MutationObserver((records) => {
    if (document.hidden) return;
    if (records.some(isSidebarMutation)) {
      scheduleSidebarSync();
      return;
    }
    if (!scanTimer && records.some(isRelevantMutation)) scheduleScan();
  });

  observer.observe(docEl, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-cascade-id', 'data-ag-turn-running'],
  });
  document.addEventListener('click', onDocumentClick, true);

  function cleanup() {
    observer.disconnect();
    for (const obs of captionObservers.values()) obs.disconnect();
    captionObservers.clear();
    document.removeEventListener('click', onDocumentClick, true);
    if (scanTimer) {
      window.clearTimeout(scanTimer);
      scanTimer = 0;
    }
    if (rafHandle && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafHandle);
      rafHandle = 0;
    }
    if (sidebarRafHandle && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(sidebarRafHandle);
      sidebarRafHandle = 0;
    }
    if (deferredActionTimer) {
      window.clearTimeout(deferredActionTimer);
      deferredActionTimer = 0;
    }
    for (const [attr] of FLAG_ATTRS) docEl.removeAttribute(attr);
    for (const [el, entry] of userEnterTimers) {
      if (entry.raf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(entry.raf);
      if (entry.timer) window.clearTimeout(entry.timer);
      el.removeAttribute?.('data-cds-um-enter');
    }
    userEnterTimers.clear();
    for (const btn of [...resolveTimers.keys()]) clearResolve(btn);
    document.querySelectorAll?.(CAPTION_SELECTOR)?.forEach(clearCaptionRoll);
    for (const row of markedActionNodes) row.removeAttribute?.('data-cds-action-row');
    for (const host of markedHosts) host.removeAttribute?.('data-cds-action-host');
    for (const timeEl of markedSidebarTimes) timeEl.removeAttribute?.('data-cds-sidebar-time');
    for (const flushEl of markedSidebarFlush) flushEl.removeAttribute?.('data-cds-sidebar-flush');
    for (const flushRow of markedSidebarFlushRows) {
      flushRow.removeAttribute?.('data-cds-sidebar-flush-row');
      if (flushRow.style && typeof flushRow.style.removeProperty === 'function') {
        flushRow.style.removeProperty('--cds-sidebar-row-ml');
        flushRow.style.removeProperty('--cds-sidebar-row-pl');
      }
    }
    for (const rootEl of markedSidebarRoots) {
      if (rootEl.style && typeof rootEl.style.removeProperty === 'function') {
        rootEl.style.removeProperty('--cds-sidebar-row-ml');
        rootEl.style.removeProperty('--cds-sidebar-row-pl');
      }
    }
    markedActionNodes.clear();
    markedHosts.clear();
    markedSidebarTimes.clear();
    markedSidebarFlush.clear();
    markedSidebarFlushRows.clear();
    markedSidebarRoots.clear();
    if (window.__ag_teardown_claude_micro_fn === cleanup) {
      delete window.__ag_teardown_claude_micro_fn;
    }
  }

  window.__ag_teardown_claude_micro_fn = cleanup;
  ctx?.onCleanup?.(cleanup);
  runScan(true);
})(typeof ctx !== 'undefined' ? ctx : undefined);
/* __AG_PLUGIN_CLAUDE_MICRO_END__ */
