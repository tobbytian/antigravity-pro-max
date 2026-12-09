/* __AG_PLUGIN_TURN_ACTIVITY_START__ */
((ctx, model) => {
  if (typeof window === 'undefined' || window.top !== window || window.location.protocol === 'plugin' || !model ||
      ctx?.config?.enabled === false || ctx?.modules?.customCss === false || ctx?.modules?.turnActivity === false) return;
  const VIEW = '[data-testid="conversation-view"]';
  const RESPONSE = '[data-testid="agent-response"]';
  const AUX = '[data-testid="side-question-tab-conversation"], [data-testid="subagent-tab-conversation"]';
  const WORK = 'worked-for-collapsible';
  const TOOLS = 'tool-group-collapsible';
  const WORK_BUTTON = `button[data-testid="${WORK}"]`;
  const TOOL_BUTTON = `button[data-testid="${TOOLS}"]`;
  const DISCLOSURES = `${WORK_BUTTON}, ${TOOL_BUTTON}`;
  const NATIVE_STATUS = '[data-testid="ephemeral-tool-status"]';
  const CONTROL = '[data-testid="step-plan"], [data-testid="step-plan-chip"], [data-testid="running-items-panel"], [data-testid="interaction-takeover-card"], [data-testid*="ask-question"], [data-testid*="user-question"], [data-testid*="approval"], [data-testid="changed-files-card"], [data-testid="turn-cards-container"], [data-testid*="artifact"], [data-testid*="mcp-app"], [data-testid*="preview"], [data-testid*="widget"], [role="alert"], [role="alertdialog"], [role="dialog"], iframe, video, audio, canvas, form, input, textarea, select';
  const TAKEOVER = '[data-testid="interaction-takeover-card"]';
  const ATTENTION = `${TAKEOVER}, [data-testid*="ask-question"], [data-testid*="user-question"], [data-testid*="approval"]`;
  const UI = '[data-ag-turn-activity-bar], [data-ag-turn-activity-spotlights], [data-ag-turn-activity-ui], [data-ag-turn-activity-lightbox]';
  const ROW = 'data-ag-turn-activity-row';
  const FOLD = 'data-ag-turn-activity-fold';
  const CONTAINER = 'data-ag-turn-activity-container';
  const USED = 'data-ag-turn-activity-managed';
  const LIST_SCROLL = 'data-ag-turn-activity-list-scroll';
  const PREVIEW_SCROLL = 'data-ag-turn-activity-preview-scroll';
  const NATIVE_SCROLLBAR = 'data-native-scrollbar';
  const TERMINAL_PROMPT = '[class~="group/terminal-card"] > .font-mono > span.whitespace-pre-wrap.break-all';
  const summaries = new Map();
  const preferences = new Map();
  const viewKeys = new WeakMap();
  let nextView = 0;
  let touched = new Map();
  let disposed = false;
  let timer = null;
  let timerIsRaf = false;
  let runningVisible = false;
  let lightbox = null;
  const resizeObservers = new Map();
  const resolvedImages = new Map();
  const pendingImages = new Map();
  const resolvedTurnMedia = new Map();
  const pendingTurnMedia = new Map();
  let nextImageReq = 0;

  window.__ag_on_turn_image = (id, dataUrl) => {
    const uri = pendingImages.get(id);
    if (!uri) return;
    pendingImages.delete(id);
    resolvedImages.set(uri, typeof dataUrl === 'string' && dataUrl.startsWith('data:image/') ? dataUrl : '');
    if (resolvedImages.size > 60) resolvedImages.delete(resolvedImages.keys().next().value);
    schedule();
  };

  window.__ag_on_turn_images = (id, items) => {
    const cacheKey = pendingTurnMedia.get(id);
    if (!cacheKey) return;
    pendingTurnMedia.delete(id);
    resolvedTurnMedia.set(cacheKey, Array.isArray(items) ? items : []);
    if (resolvedTurnMedia.size > 80) resolvedTurnMedia.delete(resolvedTurnMedia.keys().next().value);
    schedule();
  };

  function resolveTurnStepMedia(view, turn) {
    if (typeof window.__agResolveTurnImages !== 'function' || !turn?.toolSteps?.size) return [];
    const cascadeId = view?.getAttribute?.('data-cascade-id');
    if (!cascadeId) return [];
    const indices = [...turn.toolSteps].sort((a, b) => a - b);
    const cacheKey = `${cascadeId}:${indices.join(',')}`;
    if (resolvedTurnMedia.has(cacheKey)) return resolvedTurnMedia.get(cacheKey);
    if (![...pendingTurnMedia.values()].includes(cacheKey)) {
      const id = `tm-${++nextImageReq}`;
      pendingTurnMedia.set(id, cacheKey);
      try { window.__agResolveTurnImages(JSON.stringify({ id, cascadeId, stepIndices: indices })); }
      catch { pendingTurnMedia.delete(id); resolvedTurnMedia.set(cacheKey, []); }
    }
    return [];
  }

  function resolveImageSrc(src) {
    if (!/^file:\/\//i.test(src)) return src;
    if (resolvedImages.has(src)) return resolvedImages.get(src) || '';
    if (typeof window.__agResolveTurnImage === 'function') {
      if (![...pendingImages.values()].includes(src)) {
        const id = `ti-${++nextImageReq}`;
        pendingImages.set(id, src);
        try { window.__agResolveTurnImage(JSON.stringify({ id, uri: src })); }
        catch { pendingImages.delete(id); resolvedImages.set(src, ''); }
      }
      return '';
    }
    if (window.location?.protocol === 'vscode-file:') {
      return src.replace(/^file:\/\//i, 'vscode-file://vscode-app');
    }
    return src;
  }

  const ownSteps = (response, selector) => [...response.querySelectorAll(selector)]
    .filter(el => el.closest(RESPONSE) === response && !el.closest(AUX) && !el.closest(UI));
  const hasControl = node => Boolean(node.matches(CONTROL) || node.querySelector(CONTROL));

  function nativeProps(el, predicate) {
    const key = Object.keys(el).find(name => name.startsWith('__reactFiber$'));
    for (let fiber = key && el[key], depth = 0; fiber && depth < 30; fiber = fiber.return, depth++) {
      const props = fiber.memoizedProps;
      if (props && predicate(props)) return props;
    }
    return null;
  }

  function groupFor(button, turn) {
    const type = button.getAttribute('data-testid');
    const disclosure = nativeProps(button, props => props.dataTestId === type && typeof props.isActive === 'boolean');
    if (!disclosure) return null;
    const header = button.parentElement;
    const shell = header?.classList.contains('relative') ? header : header?.parentElement;
    if (!shell?.classList.contains('relative') || header.firstElementChild !== button ||
        (shell !== header && shell.firstElementChild !== header)) return null;
    const body = [...shell.children].find(el => el.classList.contains('bleed-contain')) || null;
    const bodyHasControl = Boolean(body && hasControl(body));
    const safeStep = step => turn.activity.has(model.indexOfStep(step)) && Boolean(model.classify(step));
    const safeSteps = steps => Array.isArray(steps) && steps.length > 0 && steps.every(safeStep);
    const hasFoldableRowInBody = () => Boolean(body && [...body.querySelectorAll('div[data-step-index]')].some(row => {
      const idx = Number(row.getAttribute('data-step-index'));
      return Boolean(row.getAttribute('data-step-index')?.trim()) && turn.activity.has(idx) && !hasControl(row) && !row.querySelector(DISCLOSURES);
    }));
    let partial = bodyHasControl;
    if (type === WORK) {
      const groups = disclosure.children?.props?.node?.groups;
      // Only host-grouped prose strictly before a separate, identified final answer is treated as narration.
      const workNarration = step => {
        const index = model.indexOfStep(step);
        const value = step?.step?.value ?? step?.plannerResponse;
        return !turn.running && turn.startIndex != null && turn.answerIndex != null && index != null &&
          index > turn.startIndex && index < turn.answerIndex &&
          (step.step?.case === 'plannerResponse' || step.type === 15 || step.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE') &&
          model.statusOf(step) === 'done' && Boolean(value?.response?.trim?.() || value?.modifiedResponse?.trim?.()) &&
          !step.error && !step.attachments?.length && !value?.media?.length && !value?.citations?.length && !step.citations?.length;
      };
      if (!Array.isArray(groups) || !groups.length || !groups.every(item => item?.type === 'step' ? safeStep(item.step) || workNarration(item.step) :
        item?.type === 'toolGroupCollapsible' ? safeSteps(item.steps) : item?.type === 'thinkingIndicator' && !item.stepHasNonThinkingContent)) return null;
    } else {
      const props = nativeProps(button, p => Array.isArray(p.steps) && typeof p.isRunning === 'boolean');
      if (!safeSteps(props?.steps)) {
        if (body && Array.isArray(props?.steps) && props.steps.some(safeStep)) partial = true;
        else return null;
      }
    }
    if (partial && !hasFoldableRowInBody()) return null;
    // A plan chip or expanded native checklist can be a sibling of the work body.
    const standalone = !partial && shell === header && !disclosure.trailing && !disclosure.belowTrigger && !hasControl(shell);
    const visible = disclosure.triggerVisible !== false && !button.hidden && !button.classList.contains('hidden');
    if (!visible && !body) return null;
    return { button, shell, body, standalone, partial, visible };
  }

  function rowsFor(response, turn) {
    return ownSteps(response, 'div[data-step-index]').filter(row => {
      const index = Number(row.getAttribute('data-step-index'));
      if (!row.getAttribute('data-step-index')?.trim() || !turn.activity.has(index) || hasControl(row) || row.querySelector(DISCLOSURES)) return false;
      const ancestor = row.parentElement?.closest('div[data-step-index]');
      return !ancestor || ancestor.getAttribute('data-step-index') !== row.getAttribute('data-step-index');
    });
  }

  function turnKey(view, turn) {
    const cascade = view.getAttribute('data-cascade-id');
    if (cascade) return `${cascade}:${turn.identity}`;
    if (!viewKeys.has(view)) viewKeys.set(view, ++nextView);
    return `${window.location.pathname}:${viewKeys.get(view)}:${turn.identity}`;
  }

  function isEnglish() {
    return window.__ag_runtime_ui_lang === 'en' || ctx?.modules?.i18n === false ||
      (!window.__ag_runtime_ui_lang && ctx?.config?.installedLocale === 'en');
  }

  function elapsed(ms) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    if (seconds < 1) return '<1s';
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m ${seconds % 60}s`;
  }

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.cleanup();
    lightbox = null;
  }

  function openLightbox(images, startIndex = 0) {
    if (!Array.isArray(images) || !images.length || !document.body) return;
    closeLightbox();
    let index = Math.max(0, Math.min(startIndex, images.length - 1));
    const overlay = document.createElement('div');
    overlay.setAttribute('data-ag-turn-activity-lightbox', '');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    const stage = document.createElement('div');
    stage.className = 'ag-turn-activity-lightbox-stage';
    const img = document.createElement('img');
    img.className = 'ag-turn-activity-lightbox-img';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ag-turn-activity-lightbox-close';
    closeBtn.setAttribute('aria-label', isEnglish() ? 'Close image preview' : '关闭图片预览');
    closeBtn.textContent = '×';
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'ag-turn-activity-lightbox-nav ag-turn-activity-lightbox-prev';
    prevBtn.setAttribute('aria-label', isEnglish() ? 'Previous image' : '上一张');
    prevBtn.textContent = '‹';
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'ag-turn-activity-lightbox-nav ag-turn-activity-lightbox-next';
    nextBtn.setAttribute('aria-label', isEnglish() ? 'Next image' : '下一张');
    nextBtn.textContent = '›';
    const meta = document.createElement('div');
    meta.className = 'ag-turn-activity-lightbox-meta';
    const sync = () => {
      const item = images[index];
      img.src = item.src;
      img.alt = item.alt || '';
      const multi = images.length > 1;
      prevBtn.hidden = !multi;
      nextBtn.hidden = !multi;
      meta.textContent = multi ? `${index + 1} / ${images.length}${item.alt ? ` · ${item.alt}` : ''}` : (item.alt || '');
      meta.hidden = !meta.textContent;
    };
    const step = delta => { index = (index + delta + images.length) % images.length; sync(); };
    const onKey = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); closeLightbox(); }
      else if (ev.key === 'ArrowLeft' && images.length > 1) { ev.preventDefault(); step(-1); }
      else if (ev.key === 'ArrowRight' && images.length > 1) { ev.preventDefault(); step(1); }
    };
    closeBtn.addEventListener('click', closeLightbox);
    prevBtn.addEventListener('click', ev => { ev.stopPropagation(); step(-1); });
    nextBtn.addEventListener('click', ev => { ev.stopPropagation(); step(1); });
    overlay.addEventListener('click', ev => { if (ev.target === overlay) closeLightbox(); });
    document.addEventListener('keydown', onKey);
    stage.append(prevBtn, img, nextBtn, closeBtn, meta);
    overlay.append(stage);
    document.body.append(overlay);
    sync();
    closeBtn.focus?.({ preventScroll: true });
    lightbox = {
      overlay,
      cleanup() {
        document.removeEventListener('keydown', onKey);
        overlay.remove();
      },
    };
  }

  function toolStepElements(response, turn) {
    if (!turn?.toolSteps?.size) return [];
    return ownSteps(response, 'div[data-step-index]').filter(el => {
      const raw = el.getAttribute('data-step-index')?.trim();
      if (!raw) return false;
      const idx = Number(raw);
      return Number.isSafeInteger(idx) && turn.toolSteps.has(idx);
    });
  }

  function isDecorativeOrIconImage(img, src) {
    if (img.getAttribute('aria-hidden') === 'true' || img.getAttribute('role') === 'presentation') return true;
    if (img.naturalWidth > 0 && img.naturalWidth <= 48 && img.naturalHeight > 0 && img.naturalHeight <= 48) return true;
    const attrW = Number(img.getAttribute('width'));
    const attrH = Number(img.getAttribute('height'));
    if ((attrW > 0 && attrW <= 36) || (attrH > 0 && attrH <= 36)) return true;
    const rect = typeof img.getBoundingClientRect === 'function' ? img.getBoundingClientRect() : null;
    if (rect && ((rect.width > 0 && rect.width <= 36) || (rect.height > 0 && rect.height <= 36))) return true;
    const cls = typeof img.className === 'string' ? img.className : (img.getAttribute('class') || '');
    if (/\b(icon|file-icon|avatar|emoji|badge|w-[1-8](?:\.5)?|h-[1-8](?:\.5)?|size-[1-8](?:\.5)?)\b/i.test(cls)) return true;
    if (/\/(icons?|fileicons?|codicons?|assets\/icons)\//i.test(src) || /\b(file_type_|vscode-icon)\b/i.test(src)) return true;
    return false;
  }

  function collectImages(response, view, turn) {
    const out = [];
    const seen = new Set();
    const push = (src, alt = '', meta = {}) => {
      if (typeof src !== 'string') return;
      const clean = src.trim();
      if (!clean || seen.has(clean) || /^data:image\/svg\+xml/i.test(clean) || out.length >= 20) return;
      seen.add(clean);
      out.push({
        src: clean,
        alt: String(alt || '').slice(0, 120),
        turnId: meta.turnId ?? turn.identity,
        stepIndex: meta.stepIndex ?? null,
        callId: meta.callId ?? null,
        order: meta.order ?? out.length,
      });
    };
    if (Array.isArray(turn.images)) {
      for (const item of turn.images) {
        const resolved = resolveImageSrc(item.src);
        if (resolved) push(resolved, item.alt, item);
      }
    }
    for (const item of resolveTurnStepMedia(view, turn)) {
      push(item.src, item.alt, { turnId: turn.identity, stepIndex: item.stepIndex, order: item.order });
    }
    // DOM fallback strictly scoped to verified tool steps of this turn (never user input or final prose).
    for (const stepEl of toolStepElements(response, turn)) {
      const stepIndex = Number(stepEl.getAttribute('data-step-index'));
      let order = 0;
      for (const img of stepEl.querySelectorAll('img')) {
        if (img.closest(UI) || img.closest(AUX)) continue;
        const src = img.currentSrc || img.getAttribute('src') || img.src || '';
        if (!src || isDecorativeOrIconImage(img, src)) continue;
        push(src, img.getAttribute('alt') || img.alt || '', { turnId: turn.identity, stepIndex, order: order++ });
      }
    }
    return out;
  }

  function visibleToolImageSrcs(response, turn) {
    const visible = new Set();
    for (const stepEl of toolStepElements(response, turn)) {
      if (stepEl.closest(`[${FOLD}]`)) continue;
      for (const img of stepEl.querySelectorAll('img')) {
        if (img.closest(UI) || img.closest(AUX) || img.closest(`[${FOLD}]`)) continue;
        if (img.getClientRects().length === 0) continue;
        const src = (img.currentSrc || img.getAttribute('src') || img.src || '').trim();
        if (src) visible.add(src);
      }
    }
    return visible;
  }

  function renderThumbButtons(container, eligible, allImages, { maxVisible, english, onRestoreFocus }) {
    const shown = eligible.slice(-maxVisible);
    const hiddenCount = eligible.length - shown.length;
    const hadThumbFocus = container.contains(document.activeElement);
    while (container.firstElementChild) container.firstElementChild.remove();
    container.hidden = !eligible.length;
    if (!eligible.length) {
      if (hadThumbFocus) onRestoreFocus?.();
      return;
    }
    if (hiddenCount > 0) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'ag-turn-activity-thumbs-more';
      more.textContent = `+${hiddenCount}`;
      more.setAttribute('aria-label', english ? `View all ${allImages.length} images` : `查看全部 ${allImages.length} 张图片`);
      const firstHiddenSrc = eligible[0]?.src;
      more.addEventListener('click', ev => {
        ev.stopPropagation();
        const startIdx = Math.max(0, allImages.findIndex(item => item.src === firstHiddenSrc));
        openLightbox(allImages, startIdx);
      });
      container.append(more);
    }
    shown.forEach((item, idx) => {
      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'ag-turn-activity-thumb';
      thumbBtn.setAttribute('aria-label', item.alt || (english ? `Preview image ${hiddenCount + idx + 1}` : `预览第 ${hiddenCount + idx + 1} 张图片`));
      const img = document.createElement('img');
      img.src = item.src;
      img.alt = item.alt || '';
      img.loading = 'lazy';
      img.addEventListener?.('error', () => {
        if (/^file:\/\//i.test(img.src) && window.location?.protocol === 'vscode-file:' && !img.dataset?.agRetried) {
          if (img.dataset) img.dataset.agRetried = '1';
          img.src = img.src.replace(/^file:\/\//i, 'vscode-file://vscode-app');
        }
      });
      thumbBtn.append(img);
      thumbBtn.addEventListener('click', ev => {
        ev.stopPropagation();
        const startIdx = Math.max(0, allImages.findIndex(entry => entry.src === item.src));
        openLightbox(allImages, startIdx);
      });
      container.append(thumbBtn);
    });
    if (hadThumbFocus) onRestoreFocus?.();
  }

  function syncThumbs(record, images, { english, visibleSrcs }) {
    const eligible = visibleSrcs?.size ? images.filter(item => !visibleSrcs.has(item.src)) : images;
    const width = Number(record.bar.clientWidth) || 0;
    const maxVisible = width > 0 && width < 420 ? 1 : 3;
    const shown = eligible.slice(-maxVisible);
    const hiddenCount = eligible.length - shown.length;
    const sig = `${maxVisible}|${hiddenCount}|${shown.map(item => item.src).join('\n')}`;
    record.images = images;
    if (record.thumbSig === sig) return;
    record.thumbSig = sig;
    renderThumbButtons(record.thumbs, eligible, images, {
      maxVisible,
      english,
      onRestoreFocus: () => record.button.focus?.({ preventScroll: true }),
    });
  }

  function spotlightLabel(stepIndex, groupImages, turn, english) {
    const meta = turn.stepMeta?.get(stepIndex);
    if (meta?.summary) return meta.summary;
    if (meta?.mcp) {
      const target = meta.mcp.server && meta.mcp.tool
        ? `${meta.mcp.server} · ${meta.mcp.tool}`
        : (meta.mcp.server || meta.mcp.tool);
      if (target) return target;
    }
    const name = meta?.name || '';
    if (name === 'browser' || /screenshot|capture/i.test(name)) {
      return english ? 'Browser screenshot' : '浏览器截图预览';
    }
    if (name === 'image_generator' || /image|render|preview|stitch/i.test(name)) {
      return english ? 'Visual preview' : '生成图片预览';
    }
    const firstAlt = groupImages.find(item => item.alt?.trim())?.alt?.trim();
    if (firstAlt) return firstAlt.slice(0, 80);
    if (name) return name;
    return english ? 'Visual preview' : '界面验证预览';
  }

  function syncSpotlights(record, turn, images, { open, english }) {
    const spotlitSrcs = new Set();
    if (open) {
      if (record.spotlightSig !== '' || !record.spotlights.hidden) {
        record.spotlightSig = '';
        while (record.spotlights.firstElementChild) record.spotlights.firstElementChild.remove();
        record.spotlights.hidden = true;
      }
      return spotlitSrcs;
    }
    const byStep = new Map();
    for (const item of images) {
      if (item.stepIndex == null) continue;
      let list = byStep.get(item.stepIndex);
      if (!list) byStep.set(item.stepIndex, list = []);
      list.push(item);
    }
    const groups = [...byStep.entries()].slice(-4);
    if (!groups.length) {
      if (record.spotlightSig !== '' || !record.spotlights.hidden) {
        record.spotlightSig = '';
        while (record.spotlights.firstElementChild) record.spotlights.firstElementChild.remove();
        record.spotlights.hidden = true;
      }
      return spotlitSrcs;
    }
    const width = Number(record.bar.clientWidth) || 0;
    const maxVisible = width > 0 && width < 420 ? 1 : 3;
    for (const [, list] of groups) {
      for (const item of list) spotlitSrcs.add(item.src);
    }
    const sig = `${maxVisible}|${groups.map(([stepIdx, list]) => {
      const label = spotlightLabel(stepIdx, list, turn, english);
      return `${stepIdx}:${label}:${list.map(i => i.src).join(',')}`;
    }).join('|')}`;
    record.images = images;
    if (record.spotlightSig === sig) return spotlitSrcs;
    record.spotlightSig = sig;
    while (record.spotlights.firstElementChild) record.spotlights.firstElementChild.remove();
    record.spotlights.hidden = false;
    for (const [stepIdx, list] of groups) {
      const row = document.createElement('div');
      row.className = 'ag-turn-activity-spotlight';
      const labelBtn = document.createElement('button');
      labelBtn.type = 'button';
      labelBtn.className = 'ag-turn-activity-spotlight-label';
      labelBtn.textContent = spotlightLabel(stepIdx, list, turn, english);
      labelBtn.addEventListener('click', () => record.button.click());
      const thumbs = document.createElement('div');
      thumbs.className = 'ag-turn-activity-thumbs';
      renderThumbButtons(thumbs, list, images, {
        maxVisible,
        english,
        onRestoreFocus: () => labelBtn.focus?.({ preventScroll: true }),
      });
      row.append(labelBtn, thumbs);
      record.spotlights.append(row);
    }
    return spotlitSrcs;
  }

  function genericActionLabel(kind, english) {
    const table = english
      ? { edit: 'Editing files', read: 'Reading files', search: 'Searching', command: 'Running a command', mcp: 'Calling MCP', skill: 'Using skill' }
      : { edit: '正在编辑文件', read: '正在读取文件', search: '正在搜索', command: '正在运行命令', mcp: '正在调用 MCP', skill: '正在使用技能' };
    return table[kind] || (english ? 'Working' : '正在处理');
  }

  function actionLabel(item, english) {
    if (item?.kind === 'skill' && item.skill) {
      return english ? `Using skill ${item.skill}` : `正在使用技能 ${item.skill}`;
    }
    if (item?.kind === 'mcp') {
      const target = item.server && item.tool ? `${item.server} · ${item.tool}` : (item.server || item.tool);
      if (target) return english ? `Calling ${target}` : `正在调用 ${target}`;
    }
    return genericActionLabel(item?.kind, english);
  }

  function liveCaption(response, turn, english) {
    let caption = '';
    // 1. Confirmed phase phrase scoped to this turn and current phase.
    if (turn.phase?.text) {
      caption = turn.phase.text;
    // 2. Active concrete tool summary or action label.
    } else if (turn.current?.summary) {
      caption = turn.current.summary;
    } else if (turn.current?.kind) {
      caption = actionLabel(turn.current, english);
    // 3. During thinking gaps, keep showing the latest concrete task summary/label instead of "Thinking".
    } else if (turn.latest?.summary) {
      caption = turn.latest.summary;
    } else if (turn.latest?.kind) {
      caption = actionLabel(turn.latest, english);
    } else {
      const active = ownSteps(response, TOOL_BUTTON).find(button => nativeProps(button, p => Array.isArray(p.steps) && p.isRunning === true));
      const nativeLabel = active?.getAttribute('aria-label')?.trim() || '';
      const filteredNative = /^(?:thinking|thought|正在思考|已思考|思考)/i.test(nativeLabel) ? '' : nativeLabel;
      caption = filteredNative || (english ? 'Working' : '正在处理');
    }
    return caption.replace(/\s+/g, ' ').slice(0, 140);
  }

  function nativeDiffFor(response, view, turn) {
    if (turn.lastIndex == null) return null;
    const diffs = ownSteps(response, '[data-testid="changed-files-card"]');
    if (diffs.length !== 1) return null;
    const card = diffs[0];
    const bound = nativeProps(card, p => typeof p.conversationId === 'string' && Number.isSafeInteger(p.lastStepIndex));
    const cascade = view.getAttribute('data-cascade-id');
    if (!bound || bound.lastStepIndex !== turn.lastIndex || (cascade && bound.conversationId !== cascade)) return null;
    const source = nativeProps(card, p => p.turnDiff?.fileDiffs && typeof p.turnDiff.fileDiffs === 'object');
    if (!source || Array.isArray(source.turnDiff.fileDiffs)) return null;
    const files = Object.values(source.turnDiff.fileDiffs).filter(file => file && !file.isArtifactFile);
    if (!files.length) return null;
    const known = files.every(file => Number.isSafeInteger(file.additions) && file.additions >= 0 &&
      Number.isSafeInteger(file.deletions) && file.deletions >= 0);
    return { files: files.length, patch: known ? {
      added: files.reduce((sum, file) => sum + file.additions, 0),
      removed: files.reduce((sum, file) => sum + file.deletions, 0),
    } : null };
  }

  function formatNameList(names, en) {
    if (!Array.isArray(names) || !names.length) return '';
    if (names.length === 1) return names[0];
    if (names.length === 2) return en ? `${names[0]}, ${names[1]}` : `${names[0]}、${names[1]}`;
    return en ? `${names[0]}, ${names[1]} +${names.length - 2}` : `${names[0]}、${names[1]} 等 ${names.length} 个`;
  }

  function finishedCaption(turn, en, nativeDiff) {
    const { counts: n, files, unknownEdits, mcps, skills } = turn;
    const count = nativeDiff?.files ?? (unknownEdits ? null : files);
    const edits = n.edit || nativeDiff ? [n.edit || count, en ? count == null ? `${n.edit} ${n.edit === 1 ? 'edit' : 'edits'}` : `Edited ${count} ${count === 1 ? 'file' : 'files'}` :
      count == null ? `进行了 ${n.edit} 次编辑` : `已编辑 ${count} 个文件`] : null;
    const skillPart = n.skill ? [n.skill, en
      ? (skills?.length ? `Used skill ${formatNameList(skills, true)}` : `Used ${n.skill} ${n.skill === 1 ? 'skill' : 'skills'}`)
      : (skills?.length ? `已使用技能 ${formatNameList(skills, false)}` : `已使用 ${n.skill} 个技能`)] : null;
    const mcpPart = n.mcp ? [n.mcp, en
      ? (mcps?.length ? `Called ${formatNameList(mcps, true)}` : `Called ${n.mcp} MCP`)
      : (mcps?.length ? `已调用 ${formatNameList(mcps, false)}` : `已调用 ${n.mcp} 次 MCP`)] : null;
    const listed = [edits, skillPart, mcpPart, n.search ? [n.search, en ? 'Searched' : '已搜索'] : null,
      n.command ? [n.command, en ? `Ran ${n.command} ${n.command === 1 ? 'command' : 'commands'}` : `已运行 ${n.command} 条命令`] : null,
      n.read ? [n.read, en ? `${n.read} ${n.read === 1 ? 'read' : 'reads'}` : `读取 ${n.read} 次`] : null].filter(Boolean);
    const parts = listed.slice(0, 4).map(([, label]) => label);
    const extra = listed.slice(4).reduce((sum, [c]) => sum + c, 0) + n.other;
    if (extra) parts.push(en ? `${parts.length ? 'and ' : ''}${extra} ${extra === 1 ? 'action' : 'actions'}` : `${parts.length ? '另有 ' : ''}${extra} 项操作`);
    if (n.failed) parts.push(en ? `${n.failed} failed` : `${n.failed} 项失败`);
    if (n.stopped) parts.push(en ? `${n.stopped} stopped` : `${n.stopped} 项已停止`);
    return parts.join(en ? ', ' : '，');
  }

  function setAttr(el, key, value) {
    if (el.getAttribute(key) !== value) el.setAttribute(key, value);
  }

  function field(el, text) {
    const value = text || '';
    if (el.textContent !== value) el.textContent = value;
    el.hidden = !value;
  }

  function placeSummary(response, bar, spotlights, groups) {
    const visibleControl = selector => ownSteps(response, selector)
      .find(el => !el.closest('[role="dialog"]') && !el.closest(`[${FOLD}]`) && el.getClientRects().length > 0);
    const plan = visibleControl('[data-testid="step-plan"]');
    const chip = !plan ? visibleControl('[data-testid="step-plan-chip"]') : null;
    const chipHeader = chip
      ? groups.find(g => g.button.parentElement !== g.shell && g.button.parentElement?.contains(chip))?.button.parentElement
      : null;
    const anchor = plan || chipHeader || chip;
    const focused = bar.contains(document.activeElement)
      ? document.activeElement
      : (spotlights?.contains(document.activeElement) ? document.activeElement : null);
    if (anchor) {
      if (anchor.nextElementSibling !== bar) {
        anchor.after(bar);
        focused?.focus?.({ preventScroll: true });
      }
    } else {
      const host = ownSteps(response, '[data-step-list]')[0] || ownSteps(response, '[data-step-rows]')[0] || response;
      if (host.firstElementChild !== bar) {
        host.prepend(bar);
        focused?.focus?.({ preventScroll: true });
      }
    }
    if (spotlights && bar.nextElementSibling !== spotlights) {
      bar.after(spotlights);
      focused?.focus?.({ preventScroll: true });
    }
  }

  function ensureSummary(response, key, groups) {
    let record = summaries.get(response);
    if (record?.key === key && record.bar.isConnected) {
      placeSummary(response, record.bar, record.spotlights, groups);
      return record;
    }
    record?.bar.remove();
    record?.spotlights?.remove();
    const bar = document.createElement('div');
    bar.setAttribute('data-ag-turn-activity-bar', '');
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('data-ag-turn-activity-ui', '');
    const make = (name, cls) => {
      const el = document.createElement(name);
      el.className = `ag-turn-activity-${cls}`;
      return el;
    };
    const caption = make('span', 'caption');
    const age = make('span', 'age');
    const added = make('span', 'added');
    const removed = make('span', 'removed');
    const icon = make('span', 'chevron');
    icon.setAttribute('aria-hidden', 'true');
    button.append(caption, age, added, removed, icon);
    const thumbs = make('div', 'thumbs');
    thumbs.hidden = true;
    bar.append(button, thumbs);
    const spotlights = document.createElement('div');
    spotlights.setAttribute('data-ag-turn-activity-spotlights', '');
    spotlights.hidden = true;
    record = { key, bar, spotlights, button, thumbs, caption, age, added, removed, images: [], thumbSig: '', spotlightSig: '', attempted: new WeakSet() };
    // The native checklist sometimes sits inside the detail body. Preserve it rather than moving React nodes.
    placeSummary(response, bar, spotlights, groups);
    summaries.set(response, record);
    if (typeof ResizeObserver === 'function') {
      resizeObservers.get(response)?.disconnect();
      const ro = new ResizeObserver(() => schedule());
      ro.observe(bar);
      resizeObservers.set(response, ro);
    }
    button.addEventListener('click', () => {
      const open = !preferences.get(key);
      preferences.set(key, open);
      if (preferences.size > 180) preferences.delete(preferences.keys().next().value);
      record.attempted = new WeakSet();
      render();
    });
    return record;
  }

  function applyMarks(next) {
    for (const [el, attrs] of touched) {
      for (const attr of attrs) if (!next.get(el)?.has(attr)) el.removeAttribute(attr);
    }
    for (const [el, attrs] of next) {
      for (const attr of attrs) if (!touched.get(el)?.has(attr) || !el.hasAttribute(attr)) el.setAttribute(attr, '');
    }
    touched = next;
  }

  function isVerticalScrollViewport(el) {
    if (!el || el.nodeType !== 1 || el.matches(CONTROL) || el.matches(UI) || el.closest(CONTROL) || el.closest(UI) || el.closest(AUX)) return false;
    try { if (el.matches(TERMINAL_PROMPT)) return false; } catch {}
    const cls = el.classList;
    const hasScrollClass = cls && (cls.contains('overflow-y-auto') || cls.contains('overflow-y-scroll') ||
      cls.contains('overflow-auto') || cls.contains('overflow-scroll'));
    let oy = el.style?.overflowY || el.style?.overflow || '';
    if (!oy && typeof window.getComputedStyle === 'function') {
      try { oy = window.getComputedStyle(el)?.overflowY || ''; } catch {}
    }
    if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return true;
    if (hasScrollClass) return true;
    const sh = Number(el.scrollHeight) || 0;
    const ch = Number(el.clientHeight) || 0;
    if (ch > 0 && sh > ch + 1 && oy !== 'hidden' && oy !== 'clip') return true;
    return false;
  }

  function markNativeScrollbar(el, mark) {
    if (!el.hasAttribute(NATIVE_SCROLLBAR) || touched.get(el)?.has(NATIVE_SCROLLBAR)) {
      mark(el, NATIVE_SCROLLBAR);
    }
  }

  function markPreviewScrolls(scope, mark, skipSet) {
    if (!scope || scope.nodeType !== 1) return;
    const candidates = [...scope.querySelectorAll('pre, div, code, section')].filter(el =>
      !skipSet.has(el) && isVerticalScrollViewport(el));
    if (!candidates.length) return;
    const selected = candidates.filter(el => !candidates.some(other => other !== el && el.contains(other)));
    for (const el of selected) {
      mark(el, PREVIEW_SCROLL);
      markNativeScrollbar(el, mark);
    }
  }

  function render() {
    if (disposed || document.hidden) return;
    const desired = new Map();
    const seen = new Set();
    const nativeToOpen = [];
    const mark = (el, flag) => {
      let flags = desired.get(el);
      if (!flags) desired.set(el, flags = new Set());
      flags.add(flag);
    };
    runningVisible = false;
    const english = isEnglish();
    const visibleAttention = [...document.querySelectorAll(ATTENTION)].filter(el => !el.closest(AUX) && el.getClientRects().length > 0);
    const hasBlockingAttention = view => visibleAttention.some(el => {
      const ownerView = el.closest(VIEW);
      if (ownerView && view && ownerView !== view) return false;
      return el.matches(TAKEOVER) || !el.closest(RESPONSE);
    });
    for (const response of document.querySelectorAll(`${VIEW} ${RESPONSE}`)) {
      if (response.closest(AUX) || response.parentElement?.closest(RESPONSE)) continue;
      const view = response.closest(VIEW);
      const props = nativeProps(response, p => Array.isArray(p.container?.steps) && typeof p.isRunning === 'boolean');
      const turn = model.describeTurn(props);
      if (!turn || turn.waiting || !turn.activity.size || (turn.running ? hasBlockingAttention(view) : !turn.hasAnswer) || response.querySelector(TAKEOVER)) continue;
      const key = turnKey(view, turn);
      const open = preferences.get(key) === true;
      const groups = ownSteps(response, DISCLOSURES).map(button => groupFor(button, turn)).filter(Boolean);
      const rows = rowsFor(response, turn);
      const thinking = ownSteps(response, '[data-testid="thinking-block"]').filter(row => !hasControl(row) && !row.closest('div[data-step-index]'));
      if (!groups.length && !rows.length && !thinking.length) continue;
      const nativeDiff = turn.running ? null : nativeDiffFor(response, view, turn);
      const patch = nativeDiff?.patch ?? turn.patch;
      const caption = turn.running ? liveCaption(response, turn, english) : finishedCaption(turn, english, nativeDiff);
      if (!caption) continue;
      const entry = ensureSummary(response, key, groups);
      seen.add(response);
      setAttr(entry.button, 'aria-expanded', String(open));
      setAttr(entry.button, 'data-ag-turn-running', turn.running ? '1' : '0');
      field(entry.caption, caption);
      field(entry.age, turn.running && Number.isFinite(turn.sentAt) ? elapsed(Date.now() - turn.sentAt) : '');
      field(entry.added, !turn.running && patch ? `+${patch.added}` : '');
      field(entry.removed, !turn.running && patch ? `−${patch.removed}` : '');
      const images = collectImages(response, view, turn);
      const spotlitSrcs = syncSpotlights(entry, turn, images, { open, english });
      const visibleSrcs = open ? visibleToolImageSrcs(response, turn) : spotlitSrcs;
      syncThumbs(entry, images, { english, visibleSrcs });
      runningVisible ||= turn.running && Number.isFinite(turn.sentAt);
      if (turn.running) {
        for (const native of ownSteps(response, NATIVE_STATUS)) if (!hasControl(native)) mark(native, FOLD);
      }
      for (const { button, shell, body, standalone, partial, visible } of groups) {
        if (!open) {
          if (standalone) mark(shell, FOLD);
          else {
            mark(button, USED);
            if (body && !partial) mark(body, FOLD);
          }
          continue;
        }
        if (button.getAttribute('aria-expanded') === 'true') {
          mark(button, USED);
          if (body) mark(body, CONTAINER);
          entry.attempted.delete(button);
        } else if (visible && !entry.attempted.has(button)) {
          entry.attempted.add(button);
          nativeToOpen.push(button);
        }
      }
      for (const row of [...rows, ...thinking]) mark(row, open ? ROW : FOLD);
      if (open) {
        const listScopes = new Set();
        for (const { button, body } of groups) {
          if (body && button.getAttribute('aria-expanded') === 'true') listScopes.add(body);
        }
        for (const parent of new Set(rows.map(row => row.parentElement))) {
          if (parent.children.length > 1 && [...parent.children].every(child => desired.get(child)?.has(ROW))) {
            mark(parent, CONTAINER);
            listScopes.add(parent);
          }
        }
        const skipPreview = new Set();
        for (const scope of listScopes) {
          if (isVerticalScrollViewport(scope)) {
            mark(scope, LIST_SCROLL);
            markNativeScrollbar(scope, mark);
            skipPreview.add(scope);
          }
        }
        for (const row of [...rows, ...thinking]) markPreviewScrolls(row, mark, skipPreview);
        for (const scope of listScopes) markPreviewScrolls(scope, mark, skipPreview);
      } else if (response.contains(document.activeElement) && [...desired.entries()].some(([el, flags]) => flags.has(FOLD) && el.contains(document.activeElement))) {
        entry.button.focus({ preventScroll: true });
      }
    }
    for (const [response, entry] of summaries) {
      if (!seen.has(response)) {
        resizeObservers.get(response)?.disconnect();
        resizeObservers.delete(response);
        entry.bar.remove();
        entry.spotlights?.remove();
        summaries.delete(response);
      }
    }
    applyMarks(desired);
    // Only the verified parent disclosures are opened, and only after the user expands this turn.
    for (const button of nativeToOpen) {
      if (button.isConnected && button.getAttribute('aria-expanded') === 'false') button.click();
    }
  }

  function schedule() {
    if (disposed || document.hidden || timer != null) return;
    if (typeof window.requestAnimationFrame === 'function') {
      timerIsRaf = true;
      timer = window.requestAnimationFrame(() => { timer = null; timerIsRaf = false; render(); });
    } else {
      timerIsRaf = false;
      timer = window.setTimeout(() => { timer = null; render(); }, 16);
    }
  }

  function relevant(record) {
    const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
    if (target?.closest(UI)) return false;
    if (record.type === 'attributes') return record.attributeName === 'data-ag-lang' || Boolean(target?.closest(VIEW) || target?.matches(ATTENTION));
    const changes = [...record.addedNodes, ...record.removedNodes];
    return changes.some(node => node.nodeType === 1 && !node.matches(UI) &&
      (target?.closest(VIEW) || node.matches(`${VIEW}, ${ATTENTION}`) || node.querySelector(`${VIEW}, ${ATTENTION}`)));
  }

  function resetRowScrollTop(row) {
    if (!row || !row.isConnected) return;
    for (const el of row.querySelectorAll('pre, [data-ag-turn-activity-preview-scroll]')) {
      if (typeof el.scrollTop === 'number' && el.scrollTop !== 0) el.scrollTop = 0;
    }
  }

  function revealExpandedRow(row) {
    if (disposed || !row || !row.isConnected) return;
    resetRowScrollTop(row);
    if (typeof row.scrollIntoView !== 'function') return;
    const vh = Number(window.innerHeight) || Number(document.documentElement?.clientHeight) || 0;
    const height = typeof row.getBoundingClientRect === 'function' ? Number(row.getBoundingClientRect()?.height) || 0 : 0;
    const block = vh > 0 && height > vh * 0.85 ? 'start' : 'nearest';
    try { row.scrollIntoView({ block, behavior: 'smooth' }); }
    catch { row.scrollIntoView(block === 'start'); }
  }

  let revealTimer = null;
  let revealTimerIsRaf = false;
  let resetTimer = null;
  let resetTimer2 = null;
  function clearRevealTimers() {
    if (revealTimer != null) {
      if (revealTimerIsRaf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(revealTimer);
      else window.clearTimeout(revealTimer);
      revealTimer = null;
    }
    if (resetTimer != null) {
      window.clearTimeout(resetTimer);
      resetTimer = null;
    }
    if (resetTimer2 != null) {
      window.clearTimeout(resetTimer2);
      resetTimer2 = null;
    }
  }
  function onRowDisclosureClick(ev) {
    const target = ev?.target?.nodeType === 1 ? ev.target : ev?.target?.parentElement;
    const btn = target?.closest?.('[aria-expanded]');
    if (!btn || btn.closest(UI)) return;
    const row = btn.closest(`[${ROW}]`);
    if (!row || btn.getAttribute('aria-expanded') !== 'false') return;
    clearRevealTimers();
    const check = () => {
      revealTimer = null;
      revealTimerIsRaf = false;
      if (disposed || !row.isConnected) return;
      if (btn.getAttribute('aria-expanded') !== 'false') {
        revealExpandedRow(row);
        resetTimer = window.setTimeout(() => { resetTimer = null; resetRowScrollTop(row); }, 80);
        resetTimer2 = window.setTimeout(() => { resetTimer2 = null; resetRowScrollTop(row); }, 180);
      }
    };
    if (typeof window.requestAnimationFrame === 'function') {
      revealTimerIsRaf = true;
      revealTimer = window.requestAnimationFrame(check);
    } else {
      revealTimerIsRaf = false;
      revealTimer = window.setTimeout(check, 32);
    }
  }

  const observer = new MutationObserver(records => { if (records.some(relevant)) schedule(); });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['aria-expanded', 'data-status', 'data-cascade-id', 'data-ag-lang'] });
  document.addEventListener('visibilitychange', schedule);
  document.addEventListener('click', onRowDisclosureClick, true);
  const tick = window.setInterval(() => { if (runningVisible) schedule(); }, 1000);
  ctx?.onCleanup?.(() => {
    disposed = true;
    observer.disconnect();
    if (timer != null) {
      if (timerIsRaf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(timer);
      else window.clearTimeout(timer);
      timer = null;
    }
    clearRevealTimers();
    window.clearInterval(tick);
    document.removeEventListener('visibilitychange', schedule);
    document.removeEventListener('click', onRowDisclosureClick, true);
    closeLightbox();
    for (const ro of resizeObservers.values()) ro.disconnect();
    resizeObservers.clear();
    resolvedImages.clear();
    pendingImages.clear();
    resolvedTurnMedia.clear();
    pendingTurnMedia.clear();
    delete window.__ag_on_turn_image;
    delete window.__ag_on_turn_images;
    for (const { bar, spotlights } of summaries.values()) { bar.remove(); spotlights?.remove(); }
    summaries.clear();
    preferences.clear();
    applyMarks(new Map());
  });
  render();
})(typeof ctx !== 'undefined' ? ctx : undefined, typeof agTurnActivityModel !== 'undefined' ? agTurnActivityModel : null);
/* __AG_PLUGIN_TURN_ACTIVITY_END__ */
