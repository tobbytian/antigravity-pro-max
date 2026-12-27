/* __AG_PLUGIN_TURN_ACTIVITY_START__ */
((ctx, model, cornerDotsLib) => {
  if (typeof window === 'undefined' || window.top !== window || window.location.protocol === 'plugin' || !model ||
      ctx?.config?.enabled === false || ctx?.modules?.customCss === false || ctx?.modules?.turnActivity === false) return;
  const VIEW = '[data-testid="conversation-view"], [data-testid="side-question-tab-conversation"]';
  const RESPONSE = '[data-testid="agent-response"]';
  const VIEW_RESPONSE = '[data-testid="conversation-view"] [data-testid="agent-response"], [data-testid="side-question-tab-conversation"] [data-testid="agent-response"]';
  const AUX = '[data-testid="subagent-tab-conversation"]';
  const WORK = 'worked-for-collapsible';
  const TOOLS = 'tool-group-collapsible';
  const WORK_BUTTON = `button[data-testid="${WORK}"]`;
  const TOOL_BUTTON = `button[data-testid="${TOOLS}"]`;
  const DISCLOSURES = `${WORK_BUTTON}, ${TOOL_BUTTON}`;
  const NATIVE_STATUS = '[data-testid="ephemeral-tool-status"], [data-testid="agent-loading"]';
  const THINKING_INDICATOR = '[data-testid="thinking-indicator"]';
  const THINKING_BLOCK = '[data-testid="thinking-block"]';
  const THINKING_TRIGGER = '[data-testid="thinking-collapsible-trigger"]';
  const THINKING_CONTENT = '[data-testid="thinking-collapsible-content"]';
  const DETAIL_MUTATION = `${DISCLOSURES}, ${THINKING_BLOCK}, ${THINKING_TRIGGER}, ${THINKING_CONTENT}, ${THINKING_INDICATOR}, .bleed-contain, div[data-step-index], ${NATIVE_STATUS}`;
  const PENDING_WORKING_RE = /^(?:正在工作|正在处理|正在操作|Working|Processing|Operating)\s*(?:\.{0,3}|…)?$/i;
  const PENDING_THINK_THRESHOLD_MS = 5000;
  const THINKING_CAPTION_RE = /^(?:正在思考|思考中?|Thinking(?:\b|$))/i;
  const THINKING_BUTTON_RE = /^(?:已思考|正在思考|Thought for|Thinking)(?:\s+[\d<]+.*)?$/i;
  const SUBAGENT_MSG_RE = /^(?:来自\s+.+\s+的消息|Message from\s+.+|.{1,100}\s+(?:finished|已完成)|(?:Skipped killing|已跳过终止)\s+.{1,100})(?:\s*[›>])?$/i;
  const GENERIC_EPHEMERAL_RE = /^(?:正在查看|正在探索|Exploring|Viewing)\s*(?:\.{0,3}|…)?$/i;
  const GENERIC_LIVE_CAPTION_RE = /^(?:正在处理|正在工作|正在操作|正在查看|正在探索|Working|Processing|Operating|Exploring|Viewing)\s*(?:\.{0,3}|…)?$/i;
  const PLAN_CONTROL = '[data-testid="step-plan"], [data-testid="step-plan-chip"]';
  const NON_PLAN_CONTROL = '[data-testid="running-items-panel"], [data-testid="running-items-card"], [data-testid="interaction-takeover-card"], [data-testid*="ask-question"], [data-testid*="user-question"], [data-testid*="approval"], [data-testid="changed-files-card"], [data-testid="turn-cards-container"], [data-testid*="artifact"], [data-testid*="mcp-app"], [data-testid*="preview"], [data-testid*="widget"], [role="alert"], [role="alertdialog"], [role="dialog"], iframe, video, audio, canvas, form, input, textarea, select';
  const CONTROL = `${PLAN_CONTROL}, ${NON_PLAN_CONTROL}`;
  const TAKEOVER = '[data-testid="interaction-takeover-card"]';
  const ATTENTION = `${TAKEOVER}, [data-testid*="ask-question"], [data-testid*="user-question"], [data-testid*="approval"]`;
  const READ_ONLY = '[data-testid="ask-question-entry-readonly"]';
  const QUESTION = READ_ONLY + ', [data-testid="ask-question-card"], [data-testid="user-question-card"]';
  const HISTORY_FOLD = 'data-ag-turn-history-fold';
  const HISTORY = 'data-ag-turn-history';
  const PROMPT = 'data-ag-turn-prompt';
  const UI = '[data-ag-turn-history-toggle], [data-ag-turn-activity-bar], [data-ag-turn-activity-spotlights], [data-ag-turn-activity-phases], [data-ag-turn-activity-ui], [data-ag-turn-activity-lightbox]';
  const ROW = 'data-ag-turn-activity-row';
  const NARRATION = 'data-ag-turn-activity-narration';
  const FOLD = 'data-ag-turn-activity-fold';
  const HOST = 'data-ag-turn-activity-host';
  const PROSE = 'data-ag-turn-activity-prose';
  const ANCHOR = 'data-ag-turn-has-anchor';
  const PLAN = 'data-ag-turn-activity-plan';
  const DETAIL = 'data-ag-turn-activity-detail';
  const CONTAINER = 'data-ag-turn-activity-container';
  const TIMELINE = 'data-ag-turn-activity-timeline';
  const UNCLAMP = 'data-ag-turn-activity-unclamp';
  const ROW_BOX = 'data-ag-turn-activity-row-box';
  const INSPECTED = 'data-ag-turn-activity-inspected';
  const ACTIVE_DOC_ATTR = 'data-ag-turn-activity-active';
  const JUST_SETTLED = 'data-ag-turn-just-settled';
  const USED = 'data-ag-turn-activity-managed';
  const LIST_SCROLL = 'data-ag-turn-activity-list-scroll';
  const PREVIEW_SCROLL = 'data-ag-turn-activity-preview-scroll';
  const OVERFLOW = 'data-ag-turn-activity-overflow';
  const SCROLLED_END = 'data-ag-turn-activity-scrolled-end';
  const NATIVE_SCROLLBAR = 'data-native-scrollbar';
  const TERMINAL_PROMPT = '[class~="group/terminal-card"] > .font-mono > span.whitespace-pre-wrap.break-all';
  const summaries = new Map();
  const preferences = new Map();
  const viewKeys = new WeakMap();
  let nextView = 0;
  const runningResponses = new Set();
  const turns = agNativeTurn.watch(response => schedule(response));
  const dirtyResponses = new Set();
  let fullScan = false;
  let attentionNodes = null;
  let disposed = false;
  let timer = null;
  let timerIsRaf = false;
  let lastRenderAt = 0;
  let sendSettleUntil = 0;
  let isRendering = false;
  const STREAM_THROTTLE_MS = 100;
  const visibleBars = new WeakMap();
  const barVisibilityObserver = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
        for (const item of entries) {
          const bar = item.target;
          visibleBars.set(bar, item.isIntersecting);
          const owner = [...summaries.values()].find(e => e.bar === bar);
          if (!owner?.dots) continue;
          if (!item.isIntersecting || document.hidden) owner.dots.stop();
          else if (!owner.mark.hidden) owner.dots.start();
        }
      })
    : null;
  let lightbox = null;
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
    for (const [response, entry] of summaries) {
      if (entry.pendingFiles?.has(uri)) schedule(response);
    }
  };

  window.__ag_on_turn_images = (id, items) => {
    const cacheKey = pendingTurnMedia.get(id);
    if (!cacheKey) return;
    pendingTurnMedia.delete(id);
    resolvedTurnMedia.set(cacheKey, Array.isArray(items) ? items : []);
    if (resolvedTurnMedia.size > 80) resolvedTurnMedia.delete(resolvedTurnMedia.keys().next().value);
    for (const [response, entry] of summaries) {
      if (entry.mediaKey !== cacheKey) continue;
      // Preserve this result through the next frame even when >80 turns resolve at once.
      entry.mediaResult = resolvedTurnMedia.get(cacheKey);
      if (entry.mediaResult.length) schedule(response);
    }
  };

  function resolveTurnStepMedia(view, turn, entry) {
    if (typeof window.__agResolveTurnImages !== 'function' || !turn?.toolSteps?.size) return [];
    const cascadeId = view?.getAttribute?.('data-cascade-id');
    if (!cascadeId) return [];
    const indices = [...turn.toolSteps].sort((a, b) => a - b);
    const cacheKey = `${cascadeId}:${indices.join(',')}`;
    if (entry.mediaKey === cacheKey && entry.mediaResult) return entry.mediaResult;
    entry.mediaKey = cacheKey;
    entry.mediaResult = null;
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
  // Fxd may place the loader next to agent-response under the turn wrapper.
  function turnNativeStatusNodes(response, view, running) {
    const nodes = ownSteps(response, NATIVE_STATUS);
    if (!running) return nodes;
    const wrapper = response.parentElement || view;
    for (const node of wrapper.querySelectorAll(NATIVE_STATUS)) {
      if (!node.closest(RESPONSE) && !node.closest(AUX) && !node.closest(UI) && node.closest(VIEW) === view) nodes.push(node);
    }
    return nodes;
  }
  const hasControl = node => Boolean(node.matches(CONTROL) || node.querySelector(CONTROL));
  const isActiveSubagentRow = (node, turn) => {
    if (!turn?.running || !turn?.activeSubagentSteps?.size || !node) return false;
    const ownRaw = node.getAttribute?.('data-step-index')?.trim();
    if (ownRaw && turn.activeSubagentSteps.has(Number(ownRaw))) return true;
    const nested = node.querySelectorAll?.('div[data-step-index]');
    if (!nested) return false;
    for (const el of nested) {
      const idxRaw = el.getAttribute?.('data-step-index')?.trim();
      if (idxRaw && turn.activeSubagentSteps.has(Number(idxRaw))) return true;
    }
    return false;
  };
  const hasBlockingControl = (node, turn) => turn?.running
    ? (hasControl(node) || isActiveSubagentRow(node, turn))
    : Boolean(node.matches(NON_PLAN_CONTROL) || node.querySelector(NON_PLAN_CONTROL));

  function extractWorkGroups(children, depth = 0) {
    if (!children || depth > 3) return null;
    if (Array.isArray(children)) {
      for (const child of children) {
        const found = extractWorkGroups(child, depth + 1);
        if (found) return found;
      }
      return null;
    }
    if (Array.isArray(children?.props?.node?.groups)) return children.props.node.groups;
    if (Array.isArray(children?.props?.groups)) return children.props.groups;
    if (children?.props?.children) return extractWorkGroups(children.props.children, depth + 1);
    return null;
  }

  const { findProps: nativeProps } = agNativeTurn;

  function groupFor(button, turn) {
    const type = button.getAttribute('data-testid');
    const disclosure = nativeProps(button, props => props.dataTestId === type && typeof props.isActive === 'boolean');
    if (!disclosure) return null;
    const header = button.parentElement;
    const shell = header?.classList.contains('relative') ? header : header?.parentElement;
    const isLeadingPlanOnly = () => {
      if (turn?.running || !header) return false;
      for (const child of header.children) {
        if (child === button) return true;
        if (!child.matches?.(PLAN_CONTROL)) return false;
      }
      return false;
    };
    if (!shell?.classList.contains('relative') || (header.firstElementChild !== button && !isLeadingPlanOnly()) ||
        (shell !== header && shell.firstElementChild !== header)) return null;
    const body = [...shell.children].find(el => el.classList.contains('bleed-contain')) || null;
    const bodyHasControl = Boolean(body && hasBlockingControl(body, turn));
    const safeStep = step => turn.activity.has(model.indexOfStep(step)) && Boolean(model.classify(step));
    const safeSteps = steps => Array.isArray(steps) && steps.length > 0 && steps.every(safeStep);
    const hasFoldableRowInBody = () => Boolean(body && [...body.querySelectorAll('div[data-step-index]')].some(row => {
      const idx = Number(row.getAttribute('data-step-index'));
      return Boolean(row.getAttribute('data-step-index')?.trim()) && turn.activity.has(idx) && !hasControl(row) && !row.querySelector(DISCLOSURES);
    }));
    let partial = bodyHasControl;
    const settledWorkTool = step => {
      const index = model.indexOfStep(step);
      if (index == null || !turn.toolSteps?.has(index)) return false;
      if (turn.startIndex != null && index <= turn.startIndex) return false;
      if (model.statusOf(step) !== 'done') return false;
      const value = step?.step?.value ?? step?.codeAction;
      if (step?.attachments?.length || value?.media?.length || value?.result?.media?.length) return false;
      const toolName = String(step?.metadata?.toolCall?.name || '').toLowerCase();
      if (/^(?:open_artifact|notify_user)$/.test(toolName)) return false;
      return true;
    };
    if (type === WORK) {
      const groups = extractWorkGroups(disclosure.children);
      // Only host-grouped prose strictly before a separate, identified final answer is treated as narration.
      const workNarration = step => {
        const index = model.indexOfStep(step);
        if (index != null && turn.narrationSteps?.has(index)) return true;
        const value = step?.step?.value ?? step?.plannerResponse;
        const isPlanner = step?.step?.case === 'plannerResponse' || step?.type === 15 || step?.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE';
        if (!isPlanner || model.statusOf(step) !== 'done') return false;
        if (step.error || step.attachments?.length || value?.media?.length || value?.citations?.length || step.citations?.length) return false;
        const text = (value?.response?.trim?.() || value?.modifiedResponse?.trim?.() || '').trim();
        if (!text) {
          return (turn.startIndex == null || (index != null && index > turn.startIndex)) &&
            (turn.answerIndex == null || index !== turn.answerIndex);
        }
        if (turn.running && model.isSubstantiveProse?.(text)) return false;
        return index != null && (turn.startIndex == null || index > turn.startIndex) &&
          (turn.running ? (turn.lastIndex != null && index < turn.lastIndex) : (turn.answerIndex != null && index < turn.answerIndex));
      };
      const workItemStep = step => safeStep(step) || workNarration(step) || settledWorkTool(step);
      const answerIsFinal = !turn.running || turn.lastIndex == null || turn.answerIndex == null || turn.answerIndex >= turn.lastIndex;
      const shellContainsAnswer = answerIsFinal && turn.answerIndex != null && Boolean(shell.querySelector(`div[data-step-index="${turn.answerIndex}"]`));
      const workGroupSettled = !turn.running || (!disclosure.isActive && !shellContainsAnswer && !bodyHasControl);
      const safeThinkingItem = item => {
        if (!item.stepHasNonThinkingContent) return true;
        if (item.step && workNarration(item.step)) return true;
        const idx = model.indexOfStep(item.step) ??
          model.indexOfStep(item.steps?.[0]) ??
          (Number.isSafeInteger(item.stepIndex) ? item.stepIndex :
            Number.isSafeInteger(item.originalIndex) ? item.originalIndex :
            Number.isSafeInteger(item.index) ? item.index : null);
        if (idx == null) return workGroupSettled && !shellContainsAnswer;
        return Boolean(turn.narrationSteps?.has(idx)) ||
          (workGroupSettled && (turn.startIndex == null || idx > turn.startIndex) &&
            (turn.answerIndex != null
              ? (shellContainsAnswer ? idx < turn.answerIndex : idx <= turn.answerIndex)
              : (turn.lastIndex != null && idx <= turn.lastIndex)));
      };
      const settledPlanItem = item => workGroupSettled && /^(?:stepPlan|step_plan|plan|checklist|taskList|task_list)$/i.test(String(item?.type || ''));
      const settledMessageItem = item => workGroupSettled && !shellContainsAnswer && (
        /message/i.test(String(item?.type || '')) ||
        (item?.type === 'step' && item.step && model.indexOfStep(item.step) !== turn.answerIndex &&
          !item.step?.attachments?.length && !item.step?.step?.value?.media?.length && !item.step?.step?.value?.result?.media?.length &&
          !/^(?:open_artifact|notify_user)$/i.test(String(item.step?.metadata?.toolCall?.name || '')) &&
          settledWorkTool(item.step))
      );
      const isFoldableWorkItem = item => item?.type === 'step' ? (workItemStep(item.step) || settledMessageItem(item)) :
        item?.type === 'toolGroupCollapsible' ? Array.isArray(item.steps) && item.steps.length > 0 && item.steps.every(workItemStep) :
        item?.type === 'ephemeralToolStatus' ? Array.isArray(item.steps) && item.steps.length > 0 && item.steps.every(workItemStep) :
        item?.type === 'progressUpdatesCollapsible' ? Array.isArray(item.items) && item.items.length > 0 && item.items.every(sub => sub?.step && workItemStep(sub.step)) :
        item?.type === 'thinkingIndicator' ? safeThinkingItem(item) :
        (settledPlanItem(item) || settledMessageItem(item));
      if (!Array.isArray(groups) || !groups.length) return null;
      let bodyHasIntermediateProse = false;
      if (!groups.every(isFoldableWorkItem)) {
        bodyHasIntermediateProse = Boolean(turn.running && body && !shellContainsAnswer && !bodyHasControl && body.querySelector?.('[data-markdown-root], .prose'));
        if (body && !shellContainsAnswer && (groups.some(isFoldableWorkItem) || bodyHasIntermediateProse)) partial = true;
        else return null;
      }
      var hasIntermediateProse = bodyHasIntermediateProse;
    } else {
      const props = nativeProps(button, p => Array.isArray(p.steps) && typeof p.isRunning === 'boolean');
      const isSilentPlanner = step => {
        const index = model.indexOfStep(step);
        const isPlanner = step?.step?.case === 'plannerResponse' || step?.type === 15 || step?.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE';
        if (!isPlanner || step.error || step.attachments?.length || step.citations?.length) return false;
        const value = step?.step?.value ?? step?.plannerResponse;
        if (value?.media?.length || value?.citations?.length) return false;
        if (value?.response?.trim?.() || value?.modifiedResponse?.trim?.()) return false;
        return turn.answerIndex == null || index !== turn.answerIndex;
      };
      const isInternalToolGroupStep = step => {
        if (!step || step.error) return false;
        const value = step?.step?.value ?? step?.codeAction;
        if (step.attachments?.length || value?.media?.length || value?.result?.media?.length) return false;
        const st = model.statusOf(step);
        if (st === 'waiting') return false;
        const stepCase = step?.step?.case;
        if (stepCase === 'systemMessage' || step?.type === 101 || stepCase === 'checkpoint') return true;
        const toolName = String(step?.metadata?.toolCall?.name || '').toLowerCase();
        if (toolName === 'manage_task') return true;
        if (st !== 'done') return false;
        if (/^(?:open_artifact|notify_user|ask(?:_user)?_question|request_user_input|request_approval)$/.test(toolName)) return false;
        return settledWorkTool(step);
      };
      const safeToolStep = step => safeStep(step) || isSilentPlanner(step) || isInternalToolGroupStep(step);
      const safeToolSteps = steps => Array.isArray(steps) && steps.length > 0 && steps.every(safeToolStep);
      if (!safeToolSteps(props?.steps)) {
        if (body && Array.isArray(props?.steps) && props.steps.some(safeToolStep)) partial = true;
        else return null;
      }
      var hasIntermediateProse = false;
    }
    if (partial && !hasFoldableRowInBody() && !hasIntermediateProse) return null;
    // A plan chip or expanded native checklist can be a sibling of the work body.
    const bodyHasInteractive = Boolean(body && body.querySelector?.('[data-testid*="ask-question"], [data-testid*="user-question"], [data-testid*="approval"], [data-testid="interaction-takeover-card"]'));
    if (bodyHasInteractive) partial = true;
    const standalone = !partial && shell === header && !disclosure.trailing && !disclosure.belowTrigger && !hasBlockingControl(shell, turn);
    const visible = disclosure.triggerVisible !== false && !button.hidden && !button.classList.contains('hidden');
    if (!visible && !body) return null;
    return { button, shell, body, standalone, partial, visible, hasIntermediateProse };
  }

  function rowsFor(steps, turn) {
    return steps.filter(row => {
      const index = Number(row.getAttribute('data-step-index'));
      if (!row.getAttribute('data-step-index')?.trim() || hasControl(row) || row.querySelector(DISCLOSURES)) return false;
      if (turn.running && turn.activeSubagentSteps?.has(index)) return false;
      const inActivity = turn.activity.has(index);
      const inNarration = Boolean(turn.narrationSteps?.has(index));
      const rowNoticeText = (row.querySelector?.('button')?.textContent || row.textContent || '').replace(/\s+/g, ' ').trim();
      const isSubagentMsgRow = !inActivity && !inNarration && index !== turn.answerIndex &&
        rowNoticeText.length > 0 && rowNoticeText.length <= 140 &&
        !row.querySelector?.('[data-markdown-root], .prose') &&
        SUBAGENT_MSG_RE.test(rowNoticeText);
      if (!inActivity && !inNarration && !isSubagentMsgRow) return false;
      if (inNarration && !inActivity) {
        const hasNonDecorativeImg = [...row.querySelectorAll('img')].some(img =>
          !img.closest(UI) && !img.closest(AUX) &&
          !isDecorativeOrIconImage(img, img.currentSrc || img.getAttribute('src') || img.src || ''));
        if (hasNonDecorativeImg) return false;
      }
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
    const attr = String(document.documentElement?.getAttribute?.('data-ag-lang') || '').trim().toLowerCase();
    if (attr) return attr === 'en';
    const nativeLang = String(document.documentElement?.lang || '').trim().toLowerCase();
    if (nativeLang.startsWith('zh') || nativeLang.startsWith('ja')) return false;
    return window.__ag_runtime_ui_lang === 'en' ||
      (!window.__ag_runtime_ui_lang && (ctx?.config?.installedLocale === 'en' || ctx?.config?.installedLocale === 'none'));
  }

  function elapsed(ms, english) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    if (seconds < 1) return '';
    if (english) {
      if (seconds < 60) return `${seconds}s`;
      if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
      return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m ${seconds % 60}s`;
    }
    if (seconds < 60) return `${seconds}秒`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}分${seconds % 60}秒`;
    return `${Math.floor(seconds / 3600)}小时${Math.floor(seconds % 3600 / 60)}分${seconds % 60}秒`;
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

  function toolStepElements(steps, turn) {
    if (!turn?.toolSteps?.size) return [];
    return steps.filter(el => {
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

  function collectImages(toolSteps, view, turn, entry) {
    entry.pendingFiles?.clear();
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
        else if (!resolvedImages.has(item.src)) (entry.pendingFiles ??= new Set()).add(item.src);
      }
    }
    for (const item of resolveTurnStepMedia(view, turn, entry)) {
      push(item.src, item.alt, { turnId: turn.identity, stepIndex: item.stepIndex, order: item.order });
    }
    // DOM fallback strictly scoped to verified tool steps of this turn (never user input or final prose).
    for (const stepEl of toolSteps) {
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

  function visibleToolImageSrcs(toolSteps) {
    const visible = new Set();
    for (const stepEl of toolSteps) {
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

  function syncThumbs(record, images, { english, visibleSrcs, barWidth }) {
    const eligible = visibleSrcs?.size ? images.filter(item => !visibleSrcs.has(item.src)) : images;
    const width = eligible.length ? (barWidth || Number(record.bar.clientWidth) || 0) : 0;
    const maxVisible = width > 0 && width < 420 ? 1 : 3;
    const shown = eligible.slice(-maxVisible);
    const hiddenCount = eligible.length - shown.length;
    const sig = `${english}|${maxVisible}|${hiddenCount}|${shown.map(item => item.src).join('\n')}`;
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

  function syncSpotlights(record) {
    if (record.spotlightSig !== '' || !record.spotlights.hidden) {
      record.spotlightSig = '';
      while (record.spotlights.firstElementChild) record.spotlights.firstElementChild.remove();
      record.spotlights.hidden = true;
    }
    return new Set();
  }

  function genericActionLabel(kind, english) {
    const table = english
      ? { edit: 'Editing files', read: 'Reading files', search: 'Searching', command: 'Running a command', mcp: 'Calling MCP', skill: 'Using skill', subagent: 'Running subagent' }
      : { edit: '正在编辑文件', read: '正在读取文件', search: '正在搜索', command: '正在运行命令', mcp: '正在调用 MCP', skill: '正在使用技能', subagent: '正在运行子智能体' };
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
    if (item?.kind === 'subagent' && item.label) {
      return english ? `Running subagent ${item.label}` : `正在运行子智能体 ${item.label}`;
    }
    if (item?.target) {
      if (item.kind === 'read') return english ? `Reading ${item.target}` : `正在读取 ${item.target}`;
      if (item.kind === 'edit') return english ? `Editing ${item.target}` : `正在编辑 ${item.target}`;
      if (item.kind === 'search') return english ? `Searching ${item.target}` : `正在搜索 ${item.target}`;
      if (item.kind === 'command') return english ? `Running ${item.target}` : `正在运行 ${item.target}`;
    }
    return genericActionLabel(item?.kind, english);
  }

  function domConcreteStepCaption(response, english) {
    if (!response?.querySelectorAll) return '';
    const nodes = response.querySelectorAll('button, [data-testid*="step"], [class*="step"], .truncate');
    let best = '';
    for (let i = nodes.length - 1; i >= 0; i--) {
      const el = nodes[i];
      if (!el || el.closest?.(`[data-ag-turn-activity-bar], [data-ag-turn-activity-ui], [data-ag-turn-activity-spotlights], [data-testid="step-plan"], [data-testid="step-plan-chip"], ${NATIVE_STATUS}, ${DISCLOSURES}`)) continue;
      const raw = String(el.getAttribute?.('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!raw || raw.length > 140) continue;
      if (/^(?:thinking|thought|正在思考|已思考|思考|正在处理|正在工作|正在操作|working|processing|operating)/i.test(raw) || GENERIC_EPHEMERAL_RE.test(raw)) continue;
      if (/^(?:已工作|worked for|正在读取文件|正在运行命令|正在编辑文件|正在搜索|reading files|running a command|editing files|searching)/i.test(raw)) continue;
      const cleaned = raw
        .replace(/\s*[·•]\s*(?:退出码|exit code)\s*-?\d+.*$/i, '')
        .replace(/\s*[›>]\s*$/, '')
        .trim();
      if (!cleaned) continue;
      const enProgressive = cleaned.match(/^(Running|Reading|Editing|Searching|Calling|Using)\s+(.+)$/i);
      if (enProgressive) {
        if (!english) {
          const zhVerbs = { running: '正在运行', reading: '正在读取', editing: '正在编辑', searching: '正在搜索', calling: '正在调用', using: '正在使用' };
          best = `${zhVerbs[enProgressive[1].toLowerCase()] || '正在处理'} ${enProgressive[2]}`;
        } else {
          best = cleaned;
        }
        break;
      }
      if (/^正在/.test(cleaned)) {
        best = cleaned;
        break;
      }
      const zhMatch = cleaned.match(/^(?:已运行|运行了|运行)\s+(.+)$/);
      if (zhMatch?.[1]) { best = english ? `Running ${zhMatch[1]}` : `正在运行 ${zhMatch[1]}`; break; }
      const zhAnalyze = cleaned.match(/^(?:已分析|已读取|读取了|分析|读取)\s+(.+)$/);
      if (zhAnalyze?.[1]) { best = english ? `Reading ${zhAnalyze[1]}` : `正在读取 ${zhAnalyze[1]}`; break; }
      const zhEdit = cleaned.match(/^(?:已编辑|编辑了|已修改|修改了)\s+(.+)$/);
      if (zhEdit?.[1]) { best = english ? `Editing ${zhEdit[1]}` : `正在编辑 ${zhEdit[1]}`; break; }
      const zhSearch = cleaned.match(/^(?:已搜索|搜索了)\s+(.+)$/);
      if (zhSearch?.[1]) { best = english ? `Searching ${zhSearch[1]}` : `正在搜索 ${zhSearch[1]}`; break; }
      const enMatch = cleaned.match(/^(?:Ran|Read|Analyzed|Edited|Searched)\s+(.+)$/i);
      if (enMatch?.[1]) {
        const verb = /^Ran/i.test(cleaned) ? (english ? 'Running' : '正在运行')
          : /^(?:Read|Analyzed)/i.test(cleaned) ? (english ? 'Reading' : '正在读取')
          : /^Edited/i.test(cleaned) ? (english ? 'Editing' : '正在编辑')
          : (english ? 'Searching' : '正在搜索');
        best = `${verb} ${enMatch[1]}`;
        break;
      }
    }
    return best;
  }

  function nativeEphemeralCaption(statusNodes) {
    let best = '';
    for (const el of statusNodes) {
      if (hasControl(el)) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || PENDING_WORKING_RE.test(text) || THINKING_CAPTION_RE.test(text) || GENERIC_EPHEMERAL_RE.test(text)) continue;
      best = text.slice(0, 140);
    }
    return best;
  }

  function hasLiveDomThinking(response, statusNodes) {
    const otherNodes = ownSteps(response, `${THINKING_INDICATOR}, ${THINKING_BLOCK}, ${THINKING_TRIGGER}`);
    return [...statusNodes, ...otherNodes].some(el => {
      if (hasControl(el)) return false;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      return THINKING_CAPTION_RE.test(text);
    });
  }

  function liveCaption(response, turn, english, { ephemeralText = '', liveThinking = false } = {}) {
    let caption = '';
    // 1. Confirmed phase phrase scoped to this turn and current phase.
    if (turn.phase?.text) {
      caption = turn.phase.text;
    // 2. Active concrete tool summary or targeted action label.
    } else if (turn.current?.summary && !(turn.current?.kind === 'subagent' && turn.current.label && turn.current.summary === turn.current.label)) {
      caption = turn.current.summary;
    } else if (turn.current?.target || (turn.current?.kind === 'mcp' && (turn.current.server || turn.current.tool)) || (turn.current?.kind === 'skill' && turn.current.skill) || (turn.current?.kind === 'subagent' && turn.current.label)) {
      caption = actionLabel(turn.current, english);
    // 3. During thinking gaps, keep showing the latest concrete task summary/target instead of "Thinking".
    } else if (turn.latest?.summary && !(turn.latest?.kind === 'subagent' && turn.latest.label && turn.latest.summary === turn.latest.label)) {
      caption = turn.latest.summary;
    } else if (turn.latest?.target || (turn.latest?.kind === 'mcp' && (turn.latest.server || turn.latest.tool)) || (turn.latest?.kind === 'skill' && turn.latest.skill) || (turn.latest?.kind === 'subagent' && turn.latest.label)) {
      caption = actionLabel(turn.latest, english);
    } else {
      // 4. DOM fallback: extract the latest concrete step row text before falling back to generic verbs.
      const domStep = turn.segmentStart == null ? domConcreteStepCaption(response, english) : '';
      if (domStep) {
        caption = domStep;
      } else if (turn.current?.kind && turn.current.kind !== 'other') {
        caption = actionLabel(turn.current, english);
      } else if (ephemeralText) {
        caption = ephemeralText;
      } else if (turn.current?.kind) {
        caption = actionLabel(turn.current, english);
      } else if (turn.thinking || liveThinking) {
        caption = english ? 'Thinking' : '思考';
      } else if (turn.latest?.kind) {
        caption = actionLabel(turn.latest, english);
      } else {
        const active = ownSteps(response, TOOL_BUTTON).find(button => nativeProps(button, p => Array.isArray(p.steps) && p.isRunning === true));
        const nativeLabel = active?.getAttribute('aria-label')?.trim() || '';
        const filteredNative = (/^(?:thinking|thought|正在思考|已思考|思考)/i.test(nativeLabel) || GENERIC_EPHEMERAL_RE.test(nativeLabel)) ? '' : nativeLabel;
        caption = filteredNative || (english ? 'Working' : '正在处理');
      }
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
    const { counts: n, files, unknownEdits, mcps, skills, subagents, readFiles, editFiles, searchTerms, commands } = turn;
    const count = nativeDiff?.files ?? (unknownEdits ? null : files);
    const singleEdit = count === 1 && editFiles?.length === 1 ? editFiles[0] : '';
    const edits = n.edit || nativeDiff ? [n.edit || count, en
      ? (singleEdit ? `Edited ${singleEdit}` : (count == null ? `${n.edit} ${n.edit === 1 ? 'edit' : 'edits'}` : `Edited ${count} ${count === 1 ? 'file' : 'files'}`))
      : (singleEdit ? `已编辑 ${singleEdit}` : (count == null ? `进行了 ${n.edit} 次编辑` : `已编辑 ${count} 个文件`))] : null;
    const skillPart = n.skill ? [n.skill, en
      ? (skills?.length ? `Used skill ${formatNameList(skills, true)}` : `Used ${n.skill} ${n.skill === 1 ? 'skill' : 'skills'}`)
      : (skills?.length ? `已使用技能 ${formatNameList(skills, false)}` : `已使用 ${n.skill} 个技能`)] : null;
    const mcpPart = n.mcp ? [n.mcp, en
      ? (mcps?.length ? `Called ${formatNameList(mcps, true)}` : `Called ${n.mcp} MCP`)
      : (mcps?.length ? `已调用 ${formatNameList(mcps, false)}` : `已调用 ${n.mcp} 次 MCP`)] : null;
    const subagentPart = n.subagent ? [n.subagent, en
      ? (subagents?.length ? `Ran subagent ${formatNameList(subagents, true)}` : `Ran ${n.subagent} ${n.subagent === 1 ? 'subagent' : 'subagents'}`)
      : (subagents?.length ? `已调用子智能体 ${formatNameList(subagents, false)}` : `已调用 ${n.subagent} 个子智能体`)] : null;
    const singleSearch = searchTerms?.length === 1 ? searchTerms[0] : '';
    const singleCmd = n.command === 1 && commands?.length === 1 ? commands[0] : '';
    const singleRead = n.read === 1 && readFiles?.length === 1 ? readFiles[0] : '';
    const listed = [edits, skillPart, mcpPart, subagentPart,
      n.search ? [n.search, en ? (singleSearch ? `Searched ${singleSearch}` : 'Searched') : (singleSearch ? `已搜索 ${singleSearch}` : '已搜索')] : null,
      n.command ? [n.command, en ? (singleCmd ? `Ran ${singleCmd}` : `Ran ${n.command} ${n.command === 1 ? 'command' : 'commands'}`) : (singleCmd ? `已运行 ${singleCmd}` : `已运行 ${n.command} 条命令`)] : null,
      n.read ? [n.read, en ? (singleRead ? `Read ${singleRead}` : `${n.read} ${n.read === 1 ? 'read' : 'reads'}`) : (singleRead ? `读取 ${singleRead}` : `读取 ${n.read} 次`)] : null].filter(Boolean);
    const parts = listed.slice(0, 4).map(([, label]) => label);
    const extra = listed.slice(4).reduce((sum, [c]) => sum + c, 0) + n.other;
    if (extra) parts.push(en ? `${parts.length ? 'and ' : ''}${extra} ${extra === 1 ? 'action' : 'actions'}` : `${parts.length ? '另有 ' : ''}${extra} 项操作`);
    if (n.failed) parts.push(en ? `${n.failed} failed` : `${n.failed} 项失败`);
    if (n.stopped) parts.push(en ? `${n.stopped} stopped` : `${n.stopped} 项已停止`);
    const result = parts.join(en ? ', ' : '，');
    if (!result && turn.narrationSteps?.size > 0) {
      return en
        ? `${turn.narrationSteps.size} ${turn.narrationSteps.size === 1 ? 'update' : 'updates'}`
        : `已汇总 ${turn.narrationSteps.size} 条阶段汇报`;
    }
    return result;
  }

  function setAttr(el, key, value) {
    if (el.getAttribute(key) !== value) el.setAttribute(key, value);
  }

  function field(el, text) {
    const value = text || '';
    if (el.textContent !== value) el.textContent = value;
    if (el.hidden !== !value) el.hidden = !value;
  }

  function directChildOf(ancestor, el) {
    let cur = el;
    while (cur && cur.parentElement !== ancestor) cur = cur.parentElement;
    return cur || null;
  }

  function findStepHost(response, groups, steps, planEl) {
    const explicit = ownSteps(response, '[data-step-list]')[0];
    if (explicit) return explicit;
    const items = [planEl, ...groups.map(g => g.shell), ...steps].filter(el => el && el.isConnected && response.contains(el));
    if (items.length >= 2) {
      let lca = items[0].parentElement;
      while (lca && lca !== response && !items.every(el => lca.contains(el))) {
        lca = lca.parentElement;
      }
      if (lca && response.contains(lca)) return lca;
    }
    if (items.length === 1 && items[0].parentElement && response.contains(items[0].parentElement)) {
      return items[0].parentElement;
    }
    return ownSteps(response, '[data-step-rows]')[0] || response;
  }

  function placeSummary(response, bar, spotlights, groups, host = findStepHost(response, groups, [], null)) {
    const visibleControl = selector => ownSteps(response, selector)
      .find(el => !el.closest('[role="dialog"]') && !el.closest(`[${FOLD}]`) && el.getClientRects().length > 0);
    const plan = visibleControl('[data-testid="step-plan"]');
    const chip = !plan ? visibleControl('[data-testid="step-plan-chip"]') : null;
    const chipHeader = chip
      ? groups.find(g => g.button.parentElement !== g.shell && g.button.parentElement?.contains(chip))?.button.parentElement
      : null;
    const trailingAnchor = (plan && groups.some(g => g.shell === plan.parentElement || g.shell.contains(plan)) ? plan : null) || chipHeader || chip;
    const focused = bar.contains(document.activeElement)
      ? document.activeElement
      : (spotlights?.contains(document.activeElement) ? document.activeElement : null);
    if (trailingAnchor) {
      if (trailingAnchor.nextElementSibling !== bar) {
        trailingAnchor.after(bar);
        focused?.focus?.({ preventScroll: true });
      }
    } else if (bar.parentElement !== host) {
      host.prepend(bar);
      focused?.focus?.({ preventScroll: true });
    }
    if (spotlights && bar.nextElementSibling !== spotlights) {
      bar.after(spotlights);
      focused?.focus?.({ preventScroll: true });
    }
    return host;
  }

  function createBarElements() {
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
    caption.setAttribute('data-ag-turn-caption', '');
    const age = make('span', 'age');
    const added = make('span', 'added');
    const removed = make('span', 'removed');
    const icon = make('span', 'chevron');
    icon.setAttribute('aria-hidden', 'true');
    const status = make('span', 'status');
    status.setAttribute('aria-hidden', 'true');
    status.append(make('span', 'dot'));
    const mark = make('span', 'mark');
    mark.setAttribute('data-cds', 'WorkingMark');
    mark.setAttribute('aria-hidden', 'true');
    mark.hidden = true;
    if (typeof document.createElementNS === 'function') {
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('class', 'ag-turn-activity-resolve-icon');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '14');
      svg.setAttribute('height', '14');
      const box = document.createElementNS(svgNS, 'rect');
      box.setAttribute('class', 'ag-turn-activity-resolve-box');
      box.setAttribute('x', '2');
      box.setAttribute('y', '2');
      box.setAttribute('width', '12');
      box.setAttribute('height', '12');
      box.setAttribute('rx', '3.5');
      const check = document.createElementNS(svgNS, 'path');
      check.setAttribute('class', 'ag-turn-activity-resolve-check');
      check.setAttribute('d', 'M4.5 8.3l2.3 2.3 4.7-5');
      svg.append(box, check);
      status.append(svg);
    }
    button.append(caption, age, added, removed, icon, status, mark);
    const thumbs = make('div', 'thumbs');
    thumbs.hidden = true;
    bar.append(button, thumbs);
    return { bar, button, caption, age, added, removed, icon, status, mark, thumbs };
  }

  function ensureSummary(response, key, groups, host) {
    let record = summaries.get(response);
    if (record?.key === key && record.bar.isConnected) {
      placeSummary(response, record.bar, record.spotlights, groups, host);
      return record;
    }
    if (record) removeSummary(response, record);
    const { bar, button, thumbs, caption, age, added, removed, icon, mark } = createBarElements();
    const spotlights = document.createElement('div');
    spotlights.setAttribute('data-ag-turn-activity-spotlights', '');
    spotlights.hidden = true;
    const phases = document.createElement('div');
    phases.setAttribute('data-ag-turn-activity-phases', '');
    phases.hidden = true;
    record = { key, bar, spotlights, phases, button, thumbs, caption, age, added, removed, icon, mark, dots: null, images: [], thumbSig: '', spotlightSig: '', phasesSig: '', wasRunning: false, wasAwaitingUser: false, resumeAt: 0, phaseAnchorKey: null, phaseTimerStart: NaN, lastConcreteCaption: '', lastPhaseStartIndex: null, settleTimer: 0,
      marks: new Map(), scrollListeners: new Map(), resize: null };
    // The native checklist sometimes sits inside the detail body. Preserve it rather than moving React nodes.
    placeSummary(response, bar, spotlights, groups, host);
    summaries.set(response, record);
    button.addEventListener('click', () => {
      if (button.getAttribute('data-ag-turn-pending') === '1' || icon.hidden) return;
      const open = !preferences.get(key);
      preferences.set(key, open);
      if (preferences.size > 180) preferences.delete(preferences.keys().next().value);
      // Only an explicit disclosure gesture may mount a closed native group.
      const nativeToOpen = open ? [] : null;
      render([response], nativeToOpen);
      // React can mount rows synchronously. Click after the render guard has
      // released so its mutations reach the observer.
      for (const button of nativeToOpen || []) {
        if (button.isConnected && button.getAttribute('aria-expanded') === 'false') button.click();
      }
    });
    return record;
  }

  function applyMarks(entry, next) {
    const touched = entry.marks;
    for (const [el, attrs] of touched) {
      for (const attr of attrs) if (!next.get(el)?.has(attr)) el.removeAttribute(attr);
    }
    for (const [el, attrs] of next) {
      for (const attr of attrs) if (!touched.get(el)?.has(attr) || !el.hasAttribute(attr)) el.setAttribute(attr, '');
    }
    entry.marks = next;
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

  function markNativeScrollbar(el, mark, touched) {
    if (!el.hasAttribute(NATIVE_SCROLLBAR) || touched.get(el)?.has(NATIVE_SCROLLBAR)) {
      mark(el, NATIVE_SCROLLBAR);
    }
  }

  function markPreviewScrolls(scope, mark, skipSet, touched) {
    if (!scope || scope.nodeType !== 1) return;
    const candidates = [...scope.querySelectorAll('pre, div, code, section')].filter(el =>
      !skipSet.has(el) && isVerticalScrollViewport(el));
    if (!candidates.length) return;
    const selected = candidates.filter(el => !candidates.some(other => other !== el && el.contains(other)));
    for (const el of selected) {
      mark(el, PREVIEW_SCROLL);
      markNativeScrollbar(el, mark, touched);
    }
  }

  function isOutputOverflowing(el) {
    if (!el || el.nodeType !== 1) return false;
    const sh = Number(el.scrollHeight) || 0;
    const ch = Number(el.clientHeight) || 0;
    if (ch > 0 && sh > ch + 2) return true;
    return sh > 560;
  }

  function syncScrolledEnd(el) {
    const sh = Number(el.scrollHeight) || 0;
    const ch = Number(el.clientHeight) || 0;
    const st = Number(el.scrollTop) || 0;
    const atEnd = ch > 0 && st + ch >= sh - 2;
    const hasEnd = typeof el.hasAttribute === 'function' ? el.hasAttribute(SCROLLED_END) : false;
    if (atEnd !== hasEnd) {
      if (atEnd) el.setAttribute(SCROLLED_END, '');
      else el.removeAttribute(SCROLLED_END);
    }
  }

  function findOutputTargets(row, desired) {
    const candidates = [...row.querySelectorAll(`[${PREVIEW_SCROLL}], [class~="group/terminal-card"] pre, pre`)];
    if (desired) {
      for (const [el, flags] of desired) {
        if (flags.has(PREVIEW_SCROLL) && row.contains(el) && !candidates.includes(el)) candidates.push(el);
      }
    }
    const filtered = candidates.filter(el => !el.closest(UI) && !el.closest(AUX));
    return filtered.filter(el => !filtered.some(other => other !== el && el.contains(other)));
  }

  function syncRowOutputs(row, mark, desired, activeOverflowEls, entry) {
    const { scrollListeners } = entry;
    const targets = findOutputTargets(row, desired);
    const overflowing = targets.filter(isOutputOverflowing);
    const endStates = overflowing.map(el => {
      const sh = Number(el.scrollHeight) || 0;
      const ch = Number(el.clientHeight) || 0;
      const st = Number(el.scrollTop) || 0;
      return ch > 0 && st + ch >= sh - 2;
    });
    for (let i = 0; i < overflowing.length; i++) {
      const el = overflowing[i];
      mark(el, OVERFLOW);
      activeOverflowEls.add(el);
      const atEnd = endStates[i];
      const hasEnd = typeof el.hasAttribute === 'function' ? el.hasAttribute(SCROLLED_END) : false;
      if (atEnd !== hasEnd) {
        if (atEnd) el.setAttribute(SCROLLED_END, '');
        else el.removeAttribute(SCROLLED_END);
      }
      if (!scrollListeners.has(el)) {
        let scrollRaf = 0;
        const onScroll = () => {
          if (typeof window.requestAnimationFrame === 'function') {
            if (scrollRaf) return;
            scrollRaf = window.requestAnimationFrame(() => {
              scrollRaf = 0;
              if (el.isConnected) syncScrolledEnd(el);
            });
          } else {
            syncScrolledEnd(el);
          }
        };
        el.addEventListener?.('scroll', onScroll, { passive: true });
        scrollListeners.set(el, onScroll);
      }
    }
  }

  function pruneOutputs({ scrollListeners }, activeOverflowEls) {
    for (const [el, handler] of scrollListeners) {
      if (!activeOverflowEls?.has(el)) {
        el.removeEventListener?.('scroll', handler);
        el.removeAttribute(SCROLLED_END);
        scrollListeners.delete(el);
      }
    }
  }

  function removeSummary(response, entry) {
    runningResponses.delete(response);
    if (entry.settleTimer) {
      window.clearTimeout(entry.settleTimer);
      entry.settleTimer = 0;
    }
    barVisibilityObserver?.unobserve?.(entry.bar);
    entry.dots?.destroy?.();
    entry.dots = null;
    entry.resize?.disconnect();
    pruneOutputs(entry);
    applyMarks(entry, new Map());
    entry.bar.remove();
    entry.spotlights.remove();
    entry.phases.remove();
    summaries.delete(response);
  }

  // Old clients also emit an unlabelled Working placeholder next to the
  // list. Never search response prose, tool results or nested conversations.
  function pendingWorkingNodes(response, host) {
    const candidates = new Set([...host.children, ...response.children]);
    const sibling = response.nextElementSibling;
    if (sibling && !sibling.matches(RESPONSE + ', [data-testid="user-input-step"]')) {
      candidates.add(sibling);
      for (const child of sibling.children) candidates.add(child);
    }
    return [...candidates].filter(el =>
      el.matches('span, div, p') && !el.children.length &&
      !el.closest(UI + ', ' + AUX + ', [data-step-index], [data-markdown-root], .prose, button, [role="dialog"]') &&
      PENDING_WORKING_RE.test(el.textContent?.trim() || ''));
  }

  function thinkingBlocksFor(response, rows) {
    const blocks = ownSteps(response, THINKING_BLOCK).filter(el =>
      !hasControl(el) && !rows.some(r => r === el || r.contains(el)));
    const out = [...blocks];
    const seen = new Set(out);
    for (const btn of ownSteps(response, `button[aria-expanded], ${THINKING_TRIGGER}`)) {
      if (btn.matches?.(DISCLOSURES) || btn.closest?.(DISCLOSURES) || hasControl(btn)) continue;
      if (rows.some(r => r === btn || r.contains(btn)) || blocks.some(b => b === btn || b.contains(btn))) continue;
      const isTrigger = Boolean(btn.matches?.(THINKING_TRIGGER));
      const text = (btn.textContent || '').replace(/\s+/g, ' ').trim();
      if (!isTrigger && !THINKING_BUTTON_RE.test(text)) continue;
      let target = btn;
      const parent = btn.parentElement;
      if (parent && parent !== response && !parent.matches?.('[data-step-list], [data-step-rows], div[data-step-index]') &&
          !hasControl(parent) && !parent.querySelector?.('[data-markdown-root], .prose') &&
          !rows.some(r => r === parent || parent.contains(r))) {
        target = parent;
      }
      if (!seen.has(target)) {
        seen.add(target);
        out.push(target);
      }
      if (target === btn) {
        const sib = btn.nextElementSibling;
        if (sib && !hasControl(sib) && (sib.matches?.(THINKING_CONTENT) || (!sib.matches?.('[data-markdown-root], .prose') &&
            !sib.querySelector?.('[data-markdown-root], .prose'))) && !sib.matches?.(DISCLOSURES) &&
            !sib.querySelector?.(DISCLOSURES) && !rows.some(r => r === sib || sib.contains(r) || r.contains(sib)) &&
            !seen.has(sib)) {
          seen.add(sib);
          out.push(sib);
        }
      }
      if (isTrigger) {
        const contentHost = target.parentElement;
        if (contentHost && contentHost !== response && contentHost.querySelectorAll) {
          for (const content of contentHost.querySelectorAll(THINKING_CONTENT)) {
            if (content.closest?.(DISCLOSURES) || hasControl(content)) continue;
            if (content.matches?.('[data-markdown-root], .prose') || content.querySelector?.('[data-markdown-root], .prose')) continue;
            if (rows.some(r => r === content || r.contains(content) || content.contains(r))) continue;
            if (!seen.has(content) && !out.some(existing => existing.contains?.(content))) {
              seen.add(content);
              out.push(content);
            }
          }
        }
      }
    }
    return out;
  }

  function renderInlineProse(container, text) {
    const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)|<br\s*\/?>)/gi;
    if (typeof document.createTextNode !== 'function' && !pattern.test(text)) {
      container.textContent = text;
      return;
    }
    pattern.lastIndex = 0;
    const appendPlain = (parent, str) => {
      if (typeof document.createTextNode === 'function') {
        parent.append(document.createTextNode(str));
      } else {
        const span = document.createElement('span');
        span.textContent = str;
        parent.append(span);
      }
    };
    const appendLinkLabel = (parent, label) => {
      if (label.length >= 2 && label.startsWith('`') && label.endsWith('`')) {
        const code = document.createElement('code');
        code.textContent = label.slice(1, -1);
        parent.append(code);
      } else if (parent !== container) {
        parent.textContent = label;
      } else {
        appendPlain(parent, label);
      }
    };
    let last = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) appendPlain(container, text.slice(last, match.index));
      const token = match[0];
      if (token.startsWith('`')) {
        const code = document.createElement('code');
        code.textContent = token.slice(1, -1);
        container.append(code);
      } else if (token.startsWith('**')) {
        const strong = document.createElement('strong');
        strong.textContent = token.slice(2, -2);
        container.append(strong);
      } else if (token.startsWith('[')) {
        const label = match[2] || '';
        const href = match[3] || '';
        if (/^(?:https?:|file:|vscode:|vscode-file:|command:|#)/i.test(href)) {
          const link = document.createElement('a');
          link.className = 'ag-turn-activity-phase-link';
          link.setAttribute('href', href);
          link.setAttribute('title', href);
          if (/^https?:/i.test(href)) {
            link.setAttribute('target', '_blank');
            link.setAttribute('rel', 'noopener noreferrer');
          }
          appendLinkLabel(link, label);
          container.append(link);
        } else {
          appendLinkLabel(container, label);
        }
      } else {
        container.append(document.createElement('br'));
      }
      last = match.index + token.length;
    }
    if (last < text.length) appendPlain(container, text.slice(last));
  }

  function syncPhases(entry, host, turn, english, anchorBefore = null) {
    const show = Boolean(turn.running && Array.isArray(turn.phaseLogs) && turn.phaseLogs.length > 0);
    if (!show) {
      if (!entry.phases.hidden || entry.phasesSig !== '') {
        entry.phasesSig = '';
        while (entry.phases.firstElementChild) entry.phases.firstElementChild.remove();
        entry.phases.hidden = true;
      }
      return;
    }
    if (anchorBefore && anchorBefore.parentElement === host) {
      if (entry.phases.parentElement !== host || entry.phases.nextElementSibling !== anchorBefore) {
        anchorBefore.before(entry.phases);
      }
    } else if (entry.phases.parentElement !== host) {
      host.append(entry.phases);
    }
    const items = [];
    for (const seg of turn.phaseLogs) {
      if (seg.type === 'summary') {
        const text = finishedCaption(seg, english, null);
        if (text) items.push({ cls: 'ag-turn-activity-phase-summary', text });
      } else if (seg.type === 'prose' && seg.text) {
        items.push({ cls: 'ag-turn-activity-phase-prose', text: seg.text });
      }
    }
    const sig = `${english}|${items.map(i => `${i.cls}:${i.text}`).join('\n')}`;
    if (entry.phasesSig === sig) return;
    entry.phasesSig = sig;
    while (entry.phases.firstElementChild) entry.phases.firstElementChild.remove();
    entry.phases.hidden = !items.length;
    for (const item of items) {
      const node = document.createElement('div');
      node.className = item.cls;
      if (item.cls === 'ag-turn-activity-phase-prose') renderInlineProse(node, item.text);
      else node.textContent = item.text;
      entry.phases.append(node);
    }
  }

  // Use native step numbers, never localized question/answer text, for ordering.
  function questionRows(response, props) {
    const cards = new Map();
    const answered = new Set();
    for (const el of ownSteps(response, QUESTION)) {
      const indexed = el.closest('[data-step-index]');
      const index = indexed ? Number(indexed.getAttribute('data-step-index'))
        : nativeProps(el, p => Number.isSafeInteger(p.stepIndex))?.stepIndex;
      const row = indexed || (el.matches(READ_ONLY) ? el.parentElement?.parentElement : el);
      if (!row || !response.contains(row)) continue;
      if (!Number.isSafeInteger(index)) continue;
      cards.set(index, row);
      if (el.matches(READ_ONLY)) answered.add(index);
    }
    if (cards.size > answered.size) {
      for (const step of props.container.steps) {
        const index = model.indexOfStep(step);
        if (cards.has(index) && model.isQuestion(step) && model.statusOf(step) === 'done') answered.add(index);
      }
    }
    return { cards, answered, steps: ownSteps(response, 'div[data-step-index]') };
  }

  // Apply the same grouping rules as a completed turn. Native disclosures
  // may have no mounted rows, so never infer the tool counts from the DOM.
  function historyDetails(response, steps, segment, previous, question) {
    const before = (a, b) => Boolean(a.compareDocumentPosition(b) & 4);
    const inside = el => !el.contains(question) && before(el, question) &&
      (!previous || (before(previous, el) && !previous.contains(el)));
    const explanation = steps.find(row => Number(row.getAttribute('data-step-index')) === segment.answerIndex);
    const rows = rowsFor(steps.filter(inside), segment);
    const details = [...rows, ...thinkingBlocksFor(response, rows).filter(inside)];
    for (const button of ownSteps(response, DISCLOSURES).filter(inside)) {
      const group = groupFor(button, segment);
      if (!group || group.partial || !inside(group.shell)) continue;
      if (group.shell.querySelector(PLAN_CONTROL)) {
        details.push(button);
        if (group.body) details.push(group.body);
      } else details.push(group.shell);
    }
    // A summary belongs before the first detail, outside any nested group.
    const nodes = [];
    for (const el of [...new Set(details)].sort((a, b) => before(a, b) ? -1 : 1)) {
      if (nodes.at(-1)?.contains(el) || (explanation && el.contains(explanation)) ||
          hasControl(el) || el.querySelector('img')) continue;
      nodes.push(el);
    }
    return nodes;
  }

  const historyControls = new Map();
  function syncHistory(response, turn, questions, english) {
    if (!turn?.history.length && !historyControls.has(response)) return;
    const previous = historyControls.get(response) || new Map();
    const next = new Map();
    function disclosure(nodes, label, kind, owner = nodes[0]) {
      const first = nodes[0];
      if (!first || !label) return;
      let record = previous.get(owner);
      if (!record) {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('data-ag-turn-history-toggle', kind);
        const caption = kind === 'activity' ? document.createElement('span') : button;
        if (caption !== button) {
          caption.className = 'ag-turn-activity-caption';
          button.append(caption);
        }
        record = { button, caption, expanded: false };
        button.addEventListener('click', () => {
          record.expanded = !record.expanded;
          syncDisclosure(record);
        });
      }
      record.nodes = nodes;
      // The native disclosure must stay the first child of its own header.
      const anchor = first.matches(DISCLOSURES) ? first.closest('.relative') || first : first;
      if (record.button.nextElementSibling !== anchor) anchor.before(record.button);
      field(record.caption, label.length > 100 ? label.slice(0, 99) + '…' : label);
      record.button.title = label;
      syncDisclosure(record);
      next.set(owner, record);
    }
    function syncDisclosure({ button, expanded, nodes }) {
      setAttr(button, 'aria-expanded', String(expanded));
      for (const node of nodes) {
        if (expanded) node.removeAttribute(HISTORY_FOLD);
        else setAttr(node, HISTORY_FOLD, '');
      }
    }
    const keep = new Set();
    for (const record of previous.values()) for (const node of record.nodes) keep.add(node);
    let previousQuestion = null;
    for (const segment of turn?.history || []) {
      const row = questions.cards.get(segment.index);
      if (!row) continue;
      const entries = [...row.querySelectorAll(READ_ONLY)];
      const card = entries[0]?.parentElement?.parentElement;
      if (card && row.contains(card) && card !== row && card.children.length === 2 &&
          !card.querySelector('button, input, textarea, select, form, [role="button"]')) {
        const answer = entries.map(el => el.children[1]?.textContent?.trim()).filter(Boolean).join(' · ');
        const title = english ? (entries.length === 1 ? 'Answered 1 question' : 'Answered ' + entries.length + ' questions') : '已回答 ' + entries.length + ' 个问题';
        if (answer) disclosure([card], '✓  ' + title + '  ·  ' + answer, 'answer');
      }
      const details = historyDetails(response, questions.steps, segment.summary, previousQuestion, row);
      const label = finishedCaption(segment.summary, english, null);
      disclosure(details, label || (english ? 'Activity' : '查看操作'), 'activity', row);
      previousQuestion = row;
    }
    for (const [owner, record] of previous) if (!next.has(owner)) record.button.remove();
    for (const record of next.values()) for (const node of record.nodes) keep.delete(node);
    for (const node of keep) node.removeAttribute(HISTORY_FOLD);
    if (next.size) historyControls.set(response, next);
    else historyControls.delete(response);
  }

  // A response owns its marks and listeners. Updating one turn must never clear a sibling.
  function renderResponse(response, view, english, hasBlockingAttention, nativeToOpen) {
    const props = agNativeTurn.read(response);
    turns.sync(response, props);
    if (!props || props.state.status === 'canceling' || props.state.status === 'busy') {
      syncHistory(response);
      return;
    }
    const questions = questionRows(response, props);
    const turn = model.describeTurn(props, questions);
    syncHistory(response, turn, questions, english);
    if (!turn) return;
    const boundary = questions.cards.get(turn.segmentStart);
    const prompt = turn.waiting && questions.cards.get(turn.priorInteractiveIndex);
    const inHistory = el => {
      if (!boundary) return false;
      if (el === boundary || boundary.contains(el)) return true;
      const index = el.closest('[data-step-index]')?.getAttribute('data-step-index');
      if (index && Number(index) <= turn.segmentStart) return true;
      return !el.contains(boundary) && Boolean(el.compareDocumentPosition?.(boundary) & 4);
    };
    const statusNodes = turnNativeStatusNodes(response, view, turn.running);
    const awaitingUser = turn.waiting || (turn.running && hasBlockingAttention(view)) || Boolean(response.querySelector(TAKEOVER));
    if (!turn.running && !turn.hasAnswer && !awaitingUser) return;

    const activeVisual = turn.running && !turn.writing && !awaitingUser;
    const ephemeralText = activeVisual ? nativeEphemeralCaption(statusNodes) : '';
    const thinkingNow = activeVisual && (turn.thinking || hasLiveDomThinking(response, statusNodes));
    const preparing = activeVisual && !thinkingNow && !ephemeralText && !turn.latest && !turn.phase &&
      ![...turn.activity.values()].some(item => item.kind !== 'process');
    const key = turnKey(view, turn) + (boundary ? '/after-' + turn.segmentStart : '');
    const existing = summaries.get(response);
    const segmentTime = boundary
      ? (Number.isFinite(turn.phaseStartedAt) ? turn.phaseStartedAt : (existing?.key === key ? existing.segmentTime : Date.now()))
      : turn.sentAt;
    const liveThinking = thinkingNow || (preparing && Date.now() - segmentTime >= PENDING_THINK_THRESHOLD_MS);
    const pendingOnly = preparing && !liveThinking;
    const showStatus = pendingOnly || liveThinking || ephemeralText;
    if (!showStatus && !turn.activity.size && !turn.narrationSteps.size) return;
    const justSettled = existing?.key === key && existing.wasRunning && !turn.running;
    if (justSettled) preferences.delete(key);
    if (existing?.key === key && turn.running && existing.lastPhaseStartIndex !== turn.currentPhaseStartIndex) {
      existing.lastConcreteCaption = '';
    }
    const open = preferences.get(key) === true;
    const groups = ownSteps(response, DISCLOSURES).filter(el => !inHistory(el)).map(button => groupFor(button, turn)).filter(Boolean);
    const allSteps = questions.steps;
    const steps = allSteps.filter(el => !inHistory(el));
    const rows = rowsFor(steps, turn);
    const thinking = thinkingBlocksFor(response, rows).filter(el => !inHistory(el));
    const hasDetails = groups.length > 0 || rows.length > 0 || thinking.length > 0;
    if (!showStatus && !hasDetails) return;
    const nativeDiff = boundary || activeVisual || awaitingUser ? null : nativeDiffFor(response, view, turn);
    const patch = nativeDiff?.patch ?? turn.patch;
    let caption = '';
    if (awaitingUser) {
      const waitingLabel = prompt || turn.waitingQuestion ? '' : (english ? 'Waiting for input' : '等待输入');
      caption = [finishedCaption(turn, english, null), waitingLabel].filter(Boolean).join(' · ');
      if (!caption && hasDetails) caption = english ? 'Activity' : '查看操作';
    } else if (!pendingOnly) {
      if (!activeVisual) caption = finishedCaption(turn, english, nativeDiff);
      if (!caption && turn.running) caption = liveCaption(response, turn, english, { ephemeralText, liveThinking });
    }
    let nextConcreteCaption = '';
    if (activeVisual && !pendingOnly) {
      if (caption && !GENERIC_LIVE_CAPTION_RE.test(caption)) {
        nextConcreteCaption = caption;
      } else if (existing?.key === key && existing.lastConcreteCaption) {
        caption = existing.lastConcreteCaption;
      }
    }
    if (!pendingOnly && !caption) return;
    const planEl = ownSteps(response, '[data-testid="step-plan"]').find(el => !el.closest('[role="dialog"]') && !el.closest(`[${FOLD}]`)) || null;
    const host = findStepHost(response, groups, [...allSteps, ...thinking], planEl);
    const isNestedInProseStep = el => {
      const stepRow = el.closest?.('div[data-step-index]');
      if (!stepRow || stepRow === el || rows.includes(stepRow)) return false;
      const idx = Number(stepRow.getAttribute('data-step-index'));
      return Number.isFinite(idx) && !turn.activity.has(idx) && !turn.narrationSteps?.has(idx);
    };
    const layoutThinking = thinking.filter(el => !isNestedInProseStep(el));
    const detailItems = [...groups.filter(g => !g.hasIntermediateProse).map(g => g.shell), ...rows, ...layoutThinking];
    const planTop = planEl ? directChildOf(host, planEl) : null;
    const nestedPlan = Boolean(planTop && detailItems.some(d => planTop.contains(d)));
    let barHost = host;
    if (nestedPlan) {
      let cur = planEl.parentElement;
      while (cur && cur !== host && !detailItems.some(d => cur.contains(d))) cur = cur.parentElement;
      if (cur && cur !== host) barHost = cur;
    }
    const entry = ensureSummary(response, key, groups, barHost);
    const prevWaiting = Boolean(existing?.key === key && existing.wasAwaitingUser);
    const resumeAt = !turn.running ? 0 : (prevWaiting && !awaitingUser ? Date.now() : (existing?.key === key ? (existing.resumeAt || 0) : 0));
    entry.wasRunning = Boolean(turn.running);
    entry.wasAwaitingUser = awaitingUser;
    entry.resumeAt = resumeAt;
    entry.segmentTime = segmentTime;
    const anchorKey = turn.priorInteractiveIndex != null ? turn.priorInteractiveIndex : null;
    if (existing?.key === key && existing.phaseAnchorKey !== anchorKey) {
      entry.phaseTimerStart = NaN;
    }
    entry.phaseAnchorKey = anchorKey;
    const candidateTimerStart = (anchorKey != null && Number.isFinite(turn.phaseStartedAt))
      ? turn.phaseStartedAt
      : (entry.resumeAt > 0 ? entry.resumeAt : NaN);
    if (!Number.isFinite(entry.phaseTimerStart) && Number.isFinite(candidateTimerStart)) {
      entry.phaseTimerStart = candidateTimerStart;
    }
    entry.lastPhaseStartIndex = turn.running ? turn.currentPhaseStartIndex : null;
    entry.lastConcreteCaption = turn.running ? (nextConcreteCaption || entry.lastConcreteCaption) : '';
    if (justSettled && host) {
      if (entry.settleTimer) window.clearTimeout(entry.settleTimer);
      host.setAttribute(JUST_SETTLED, '1');
      entry.settleTimer = window.setTimeout(() => {
        entry.settleTimer = 0;
        if (host.isConnected) host.removeAttribute(JUST_SETTLED);
      }, 260);
    }
    const desired = new Map();
    const activeOverflowEls = new Set();
    const mark = (el, flag) => {
      let flags = desired.get(el);
      if (!flags) desired.set(el, flags = new Set());
      flags.add(flag);
    };
    const anchorEl = boundary || (turn.priorInteractiveIndex != null && !turn.waiting
      ? allSteps.find(el => Number(el.getAttribute('data-step-index')) === turn.priorInteractiveIndex) : null);
    const prefix = new Set();
    // A plan and a question can share a wrapper. Sort direct siblings only
    // and leave the original React tree and its keyboard order intact.
    for (const scope of new Set([host, barHost])) {
      if (anchorEl && scope.contains(anchorEl)) {
        const stop = directChildOf(scope, anchorEl);
        mark(scope, ANCHOR);
        for (const child of scope.children) {
          if (child === stop || (!child.matches(UI) && !child.matches(PLAN_CONTROL) &&
              !(planEl && child.contains(planEl)))) {
            prefix.add(child);
            mark(child, PROSE);
            mark(child, HISTORY);
          }
          if (child === stop) break;
        }
      }
      if (prompt && scope.contains(prompt)) {
        const top = directChildOf(scope, prompt);
        mark(scope, ANCHOR);
        mark(top, PROSE);
        mark(top, PROMPT);
      }
    }
    const isAtOrBeforeAnchor = el => prefix.has(directChildOf(host, el));
    if (nestedPlan) {
      mark(host, HOST);
      if (planTop && planTop !== entry.bar && planTop !== entry.spotlights) mark(planTop, PLAN);
      for (const el of detailItems) {
        if (isAtOrBeforeAnchor(el)) continue;
        const top = directChildOf(host, el);
        if (top && top !== entry.bar && top !== entry.spotlights && top !== planTop && !top.matches?.('[data-testid="step-plan"]')) {
          mark(top, DETAIL);
        }
      }
      if (barHost !== host && entry.bar.parentElement === barHost) {
        mark(barHost, HOST);
        const planChild = directChildOf(barHost, planEl);
        if (planChild && planChild !== entry.bar && planChild !== entry.spotlights) mark(planChild, PLAN);
        for (const el of [...detailItems, ...ownSteps(barHost, '.bleed-contain')]) {
          if (!barHost.contains(el) || isAtOrBeforeAnchor(el)) continue;
          const child = directChildOf(barHost, el);
          if (child && child !== entry.bar && child !== entry.spotlights && child !== planChild && !child.matches?.('[data-testid="step-plan"]')) {
            mark(child, DETAIL);
          }
        }
      }
    } else if (entry.bar.parentElement === host) {
      mark(host, HOST);
      if (planTop && planTop !== entry.bar && planTop !== entry.spotlights) {
        mark(planTop, PLAN);
      }
      for (const el of detailItems) {
        if (isAtOrBeforeAnchor(el)) continue;
        const top = directChildOf(host, el);
        if (top && top !== entry.bar && top !== entry.spotlights && top !== planTop && !top.matches?.('[data-testid="step-plan"]')) {
          mark(top, DETAIL);
        }
      }
    }
    if (turn.running && !turn.waitingQuestion && !prompt) {
      const firstWorkIdx = turn.firstActivityIndex ?? (turn.activity.size ? Math.min(...turn.activity.keys()) : Infinity);
      const markOpeningIn = (container, excludedPlan) => {
        for (const stepEl of steps) {
          if (!container.contains(stepEl)) continue;
          if (stepEl.closest('[role="dialog"]') || stepEl.closest(`[${FOLD}]`) || stepEl.closest('.bleed-contain')) continue;
          const idx = Number(stepEl.getAttribute('data-step-index'));
          const isOpening = Number.isFinite(idx) && idx < firstWorkIdx;
          const isIntermediateProse = Number.isFinite(idx) && turn.lastIndex != null && idx < turn.lastIndex &&
            Boolean(stepEl.querySelector?.('[data-markdown-root], .prose'));
          if (!isOpening && !isIntermediateProse) continue;
          if (turn.activity.has(idx) || turn.narrationSteps?.has(idx) || hasControl(stepEl) || !stepEl.textContent?.trim()) continue;
          const child = directChildOf(container, stepEl);
          if (child && child !== entry.bar && child !== entry.spotlights && child !== excludedPlan && !detailItems.some(d => child.contains(d))) {
            mark(child, PROSE);
          }
        }
        for (const g of groups) {
          if (!g.hasIntermediateProse || !container.contains(g.shell)) continue;
          const child = directChildOf(container, g.shell);
          if (child && child !== entry.bar && child !== entry.spotlights && child !== excludedPlan) {
            mark(child, PROSE);
          }
        }
      };
      markOpeningIn(host, planTop);
      if (barHost !== host) markOpeningIn(barHost, planEl ? directChildOf(barHost, planEl) : null);
    }
    setAttr(entry.button, 'aria-expanded', String(open));
    setAttr(entry.button, 'data-ag-turn-running', activeVisual ? '1' : '0');
    setAttr(entry.button, 'data-ag-turn-waiting', awaitingUser ? '1' : '0');
    setAttr(entry.button, 'data-ag-turn-pending', pendingOnly ? '1' : '0');
    entry.icon.hidden = pendingOnly || !hasDetails;
    let dotState = activeVisual ? (model.dotStateForTurn?.(turn) || 'default') : null;
    if (dotState === 'default' && liveThinking) dotState = 'think';
    if (dotState && cornerDotsLib && typeof document.createElementNS === 'function') {
      if (!entry.dots) {
        entry.dots = new cornerDotsLib.CornerDots(entry.mark, {
          state: dotState,
          size: 16,
          color: 'currentColor',
          ariaHidden: true,
        });
        barVisibilityObserver?.observe?.(entry.bar);
      } else {
        entry.dots.setState(dotState);
        if (!document.hidden && visibleBars.get(entry.bar) !== false) entry.dots.start();
      }
      entry.mark.hidden = false;
      setAttr(entry.mark, 'data-ag-dot-state', dotState);
    } else {
      entry.dots?.stop?.();
      entry.mark.hidden = true;
      entry.mark.removeAttribute('data-ag-dot-state');
    }
    const barWidth = Number(entry.bar.clientWidth) || 0;
    field(entry.caption, caption);
    const timerStart = Number.isFinite(entry.phaseTimerStart)
      ? entry.phaseTimerStart
      : ((turn.priorInteractiveIndex != null && Number.isFinite(turn.phaseStartedAt))
          ? turn.phaseStartedAt
          : (entry.resumeAt > 0 ? entry.resumeAt : segmentTime));
    entry.clockStart = activeVisual ? timerStart : NaN;
    entry.pendingUntil = pendingOnly ? segmentTime + PENDING_THINK_THRESHOLD_MS : NaN;
    updateAge(entry, english);
    field(entry.added, !turn.running && patch ? `+${patch.added}` : '');
    field(entry.removed, !turn.running && patch ? `−${patch.removed}` : '');
    const toolSteps = toolStepElements(steps, turn);
    const images = collectImages(toolSteps, view, turn, entry);
    if (images.length && !entry.resize && typeof ResizeObserver === 'function') {
      entry.resize = new ResizeObserver(() => schedule(response, true));
      entry.resize.observe(entry.bar);
    } else if (!images.length && entry.resize) {
      entry.resize.disconnect();
      entry.resize = null;
    }
    const spotlitSrcs = syncSpotlights(entry, turn, images, { open, english });
    const visibleSrcs = open && images.length ? visibleToolImageSrcs(toolSteps) : spotlitSrcs;
    syncThumbs(entry, images, { english, visibleSrcs, barWidth });
    const anchorBefore = anchorEl ? (planTop && planTop.parentElement === host ? planTop : entry.bar) : null;
    syncPhases(entry, host, turn, english, anchorBefore);
    const stopWrapNodes = new Set([host, barHost, response, ...groups.flatMap(g => [g.body, g.shell].filter(Boolean))]);
    const excludedWrapSel = `${UI}, ${AUX}, [data-markdown-root], .prose, button, [data-testid="step-plan"], [data-testid="step-plan-chip"]`;
    const foldableWrapperFor = leaf => {
      let cur = leaf;
      for (let depth = 0; depth < 6; depth++) {
        const p = cur?.parentElement;
        if (!p || stopWrapNodes.has(p) || p.matches?.(excludedWrapSel) || p.closest?.(excludedWrapSel) || hasControl(p)) break;
        if (p.querySelector?.('[data-markdown-root], .prose, button, [data-ag-turn-activity-row]')) break;
        const activeKids = [...(p.children || [])].filter(ch => ch === cur || !desired.get(ch)?.has(FOLD));
        if (activeKids.length !== 1) break;
        cur = p;
      }
      return cur;
    };
    for (const native of statusNodes) {
      if (hasControl(native)) continue;
      mark(response.contains(native) ? foldableWrapperFor(native) : native, FOLD);
    }
    if (turn.running) {
      runningResponses.add(response);
      for (const pending of pendingWorkingNodes(response, host)) if (!hasControl(pending)) mark(pending, FOLD);
    } else {
      runningResponses.delete(response);
    }
    if (!turn.running && !awaitingUser) {
      for (const ctrl of ownSteps(response, '[data-testid="step-plan-chip"], [data-testid="step-plan"]')) {
        mark(ctrl, FOLD);
        const chipHeader = ctrl.getAttribute?.('data-testid') === 'step-plan-chip'
          ? groups.find(g => g.button.parentElement !== g.shell && g.button.parentElement?.contains(ctrl))?.button.parentElement
          : null;
        if (chipHeader && [...chipHeader.children].every(ch => ch === ctrl || groups.some(g => g.button === ch))) {
          mark(chipHeader, FOLD);
        }
      }
    }
    for (const { button, shell, body, standalone, partial, visible, hasIntermediateProse } of groups) {
      if (!open) {
        if (standalone) mark(shell, FOLD);
        else if (!partial) {
          mark(button, USED);
          if (body) mark(body, FOLD);
        } else if (hasIntermediateProse && turn.running) {
          mark(button, USED);
        }
        continue;
      }
      if (button.getAttribute('aria-expanded') === 'true') {
        mark(button, USED);
      } else if (nativeToOpen && visible && !awaitingUser) {
        nativeToOpen.push(button);
      }
    }
    const milestoneEl = (turn.running && turn.currentPhaseStartIndex != null)
      ? steps.find(el => Number(el.getAttribute('data-step-index')) === turn.currentPhaseStartIndex) || null
      : null;
    const isPriorPhaseRow = row => {
      const ownIdxAttr = row.getAttribute('data-step-index');
      const ownIdx = ownIdxAttr?.trim() ? Number(ownIdxAttr) : NaN;
      if (Number.isFinite(ownIdx)) return ownIdx <= turn.currentPhaseStartIndex;
      const ancestorStep = row.closest?.('div[data-step-index]');
      const ancIdxAttr = ancestorStep?.getAttribute?.('data-step-index');
      const ancIdx = ancIdxAttr?.trim() ? Number(ancIdxAttr) : NaN;
      if (Number.isFinite(ancIdx)) return ancIdx <= turn.currentPhaseStartIndex;
      const fp = nativeProps(row, p => p && (Number.isSafeInteger(p.stepIndex) || p.step));
      if (fp) {
        const idx = model.indexOfStep(fp.step) ?? (Number.isSafeInteger(fp.stepIndex) ? fp.stepIndex : null);
        if (idx != null) return idx <= turn.currentPhaseStartIndex;
      }
      if (milestoneEl && typeof row.compareDocumentPosition === 'function') {
        return (row.compareDocumentPosition(milestoneEl) & 4) !== 0;
      }
      return false;
    };
    const detailRows = rows.concat(thinking);
    for (const row of detailRows) {
      const rowIdxAttr = row.getAttribute('data-step-index');
      const rowIdx = rowIdxAttr?.trim() ? Number(rowIdxAttr) : NaN;
      const rowActivity = Number.isFinite(rowIdx) ? turn.activity.get(rowIdx) : null;
      const isInternalProtocol = rowActivity?.kind === 'process' &&
        (rowActivity.name === 'enter_plan_mode' || rowActivity.name === 'exit_plan_mode' || rowActivity.name === 'update_focus');
      const stepRow = turn.running ? row.closest?.('div[data-step-index]') : null;
      const stepIdx = stepRow && stepRow !== row && !rows.includes(stepRow) ? Number(stepRow.getAttribute('data-step-index')) : NaN;
      const hideInPinnedProse = turn.running && turn.firstActivityIndex != null && Number.isFinite(stepIdx) &&
        stepIdx < turn.firstActivityIndex && Boolean(stepRow.textContent?.trim()) && isNestedInProseStep(row);
      const hidePriorPhase = Boolean(turn.running && turn.currentPhaseStartIndex != null && isPriorPhaseRow(row));
      const showRow = open && !hideInPinnedProse && !isInternalProtocol && !hidePriorPhase;
      mark(row, showRow ? ROW : FOLD);
      if (showRow && Number.isFinite(rowIdx) && turn.narrationSteps?.has(rowIdx)) {
        mark(row, NARRATION);
      }
    }
    if (open) {
      const hasVisibleRow = scope => [...desired.entries()].some(([el, flags]) =>
        flags.has(ROW) && typeof scope.contains === 'function' && scope.contains(el));
      const listScopes = new Set();
      for (const { button, shell, body, standalone, partial } of groups) {
        if (button.getAttribute('aria-expanded') !== 'true' || !body) continue;
        if (hasVisibleRow(body)) {
          mark(body, CONTAINER);
          listScopes.add(body);
        } else if (!partial && !hasBlockingControl(shell, turn)) {
          mark(standalone ? shell : body, FOLD);
        }
      }
      for (const parent of new Set(rows.map(row => row.parentElement))) {
        if (!parent || parent === host || parent === barHost || !parent.children.length) continue;
        const children = [...parent.children];
        const allRowOrFold = children.every(child => desired.get(child)?.has(ROW) || desired.get(child)?.has(FOLD));
        if (!allRowOrFold) continue;
        const anyRow = children.some(child => desired.get(child)?.has(ROW));
        if (anyRow) {
          if (children.length > 1) {
            mark(parent, CONTAINER);
            listScopes.add(parent);
          }
        } else if (!hasBlockingControl(parent, turn)) {
          mark(parent, FOLD);
        }
      }
      const skipPreview = new Set();
      for (const scope of listScopes) {
        if (isVerticalScrollViewport(scope)) {
          mark(scope, LIST_SCROLL);
          markNativeScrollbar(scope, mark, entry.marks);
          skipPreview.add(scope);
        }
      }
      // A nested row is already covered by its enclosing list.
      for (const row of detailRows) {
        let parent = row.parentElement;
        while (parent && parent !== response && !listScopes.has(parent)) parent = parent.parentElement;
        if (!listScopes.has(parent)) markPreviewScrolls(row, mark, skipPreview, entry.marks);
      }
      for (const scope of listScopes) markPreviewScrolls(scope, mark, skipPreview, entry.marks);
      for (const row of detailRows) syncRowOutputs(row, mark, desired, activeOverflowEls, entry);
    } else if (response.contains(document.activeElement) && [...desired.entries()].some(([el, flags]) => flags.has(FOLD) && el.contains(document.activeElement))) {
      entry.button.focus({ preventScroll: true });
    }
    pruneOutputs(entry, activeOverflowEls);
    const containers = [];
    for (const [el, flags] of desired) {
      if (flags.has(CONTAINER)) containers.push(el);
    }
    for (const el of containers) {
      const hasAncestorContainer = containers.some(other => other !== el && typeof el.contains === 'function' && other.contains(el));
      if (!hasAncestorContainer) mark(el, TIMELINE);
      if (el.parentElement) mark(el.parentElement, UNCLAMP);
    }
    if (open) {
      for (const row of detailRows) {
        if (!desired.get(row)?.has(ROW)) continue;
        if (row.querySelector?.('pre, [class~="group/terminal-card"], [data-ag-turn-activity-preview-scroll], [class*="border"][class*="rounded"]')) {
          mark(row, ROW_BOX);
        }
        for (let p = row.parentElement; p && p !== response; p = p.parentElement) {
          if (desired.get(p)?.has(CONTAINER)) {
            for (let q = row.parentElement; q && q !== p; q = q.parentElement) mark(q, UNCLAMP);
            break;
          }
        }
        for (const card of row.querySelectorAll?.('[class~="group/terminal-card"]') || []) {
          for (let q = card.parentElement; q && q !== row; q = q.parentElement) mark(q, UNCLAMP);
        }
      }
    }
    applyMarks(entry, desired);
    return true;
  }

  function render(targets, nativeToOpen = null) {
    if (disposed || document.hidden || isRendering) return;
    isRendering = true;
    try {
      const english = isEnglish();
      // Cache membership only. Visibility and ownership may change between frames.
      function hasBlockingAttention(view) {
        attentionNodes ??= [...document.querySelectorAll(ATTENTION)];
        return attentionNodes.some(el => {
          if (!el.isConnected || el.closest(AUX) || (!el.matches(TAKEOVER) && el.closest(RESPONSE))) return false;
          const owner = el.closest(VIEW);
          return (!owner || owner === view) && el.getClientRects().length > 0;
        });
      }
      if (!targets) {
        attentionNodes = null;
        targets = new Set(document.querySelectorAll(VIEW_RESPONSE));
        turns.prune(targets);
        for (const response of historyControls.keys()) if (!targets.has(response)) syncHistory(response);
        for (const [response, entry] of summaries) {
          if (!targets.has(response)) removeSummary(response, entry);
        }
      }
      for (const response of targets) {
        if (!response) continue;
        const view = response.isConnected && response.closest(VIEW);
        const eligible = view && !response.closest(AUX) && !response.parentElement?.closest(RESPONSE);
        if (!eligible) { turns.sync(response, null); syncHistory(response); }
        const handled = eligible && renderResponse(response, view, english, hasBlockingAttention, nativeToOpen);
        if (response.isConnected && response.getAttribute?.(INSPECTED) !== '1') {
          response.setAttribute?.(INSPECTED, '1');
        }
        if (handled) continue;
        const entry = summaries.get(response);
        if (entry) removeSummary(response, entry);
      }
    } finally {
      if (typeof observer?.takeRecords === 'function') observer.takeRecords();
      isRendering = false;
    }
  }

  function cancelPendingTimer() {
    if (timer != null) {
      if (timerIsRaf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(timer);
      else window.clearTimeout(timer);
      timer = null;
      timerIsRaf = false;
    }
  }

  function flushSyncNow(response) {
    if (disposed || document.hidden) return;
    if (!response) fullScan = true;
    else if (!fullScan) dirtyResponses.add(response);
    sendSettleUntil = 0;
    cancelPendingTimer();
    flush();
  }

  function flush() {
    timer = null;
    timerIsRaf = false;
    sendSettleUntil = 0;
    lastRenderAt = Date.now();
    const targets = fullScan ? null : [...dirtyResponses];
    dirtyResponses.clear();
    fullScan = false;
    render(targets);
  }

  function schedule(response, immediate = false) {
    if (disposed || document.hidden) return;
    if (!response) fullScan = true;
    else if (!fullScan) dirtyResponses.add(response);
    const settleDelay = sendSettleUntil > 0 ? sendSettleUntil - Date.now() : 0;
    if (settleDelay > 0) {
      if (timer != null && timerIsRaf) {
        if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(timer);
        timer = null;
        timerIsRaf = false;
      }
      if (timer == null) {
        timerIsRaf = false;
        timer = window.setTimeout(flush, settleDelay);
      }
      return;
    }
    if (timer != null) return;
    const hasRaf = typeof window.requestAnimationFrame === 'function';
    if (hasRaf && !immediate && response && runningResponses.has(response)) {
      const sinceLast = Date.now() - lastRenderAt;
      if (sinceLast < STREAM_THROTTLE_MS) {
        timerIsRaf = false;
        timer = window.setTimeout(flush, STREAM_THROTTLE_MS - sinceLast);
        return;
      }
    }
    timerIsRaf = hasRaf;
    timer = timerIsRaf ? window.requestAnimationFrame(flush) : window.setTimeout(flush, 16);
  }

  function onMutations(records) {
    if (disposed || document.hidden || isRendering || fullScan) return;
    const canPrePaintFlush = typeof window.requestAnimationFrame === 'function';
    let needSyncFull = false;
    const syncNewResponses = [];
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!target || target.closest(UI)) continue;
      if (target.closest(AUX)) continue;
      const view = target.closest(VIEW);
      const response = view && target.closest(RESPONSE);
      // Only ordinary step content can reuse the previous attention index.
      if (response && !target.closest('div[data-step-index], [data-markdown-root]')) attentionNodes = null;
      if (record.type === 'attributes') {
        if (record.attributeName === 'data-cascade-id' && canPrePaintFlush) {
          needSyncFull = true;
          continue;
        }
        if (record.attributeName === 'data-ag-lang' || record.attributeName === 'data-cascade-id' || target.matches(ATTENTION)) return schedule();
        if (!view) continue;
      } else {
        const structural = view ? ATTENTION : `${VIEW}, ${ATTENTION}`;
        let changed = false;
        let hitNewView = false;
        for (const nodes of [record.addedNodes, record.removedNodes]) {
          for (const node of nodes) {
            if (node.nodeType !== 1 || node.matches(UI)) continue;
            if (!view && canPrePaintFlush && (node.matches(VIEW) || (node.firstElementChild && node.querySelector(VIEW)))) {
              hitNewView = true;
            }
            if (node.matches(structural) || (node.firstElementChild && node.querySelector(structural))) {
              if (hitNewView) {
                needSyncFull = true;
                break;
              }
              return schedule();
            }
            changed = true;
          }
          if (needSyncFull) break;
        }
        if (hitNewView) {
          needSyncFull = true;
          continue;
        }
        if (!changed || !view) continue;
      }
      if (!response) {
        if (record.type === 'childList' && view) {
          let hasRemovedResponse = false;
          for (const node of record.removedNodes) {
            if (node.nodeType === 1 && !node.matches(UI) && (node.matches(RESPONSE) || (node.firstElementChild && node.querySelector(RESPONSE)))) {
              hasRemovedResponse = true;
              break;
            }
          }
          if (hasRemovedResponse) {
            if (canPrePaintFlush) {
              needSyncFull = true;
              continue;
            }
            return schedule();
          }
          let scheduledAny = false;
          let addedHasResponse = false;
          let addedUserStep = false;
          let touchedNativeStatus = Boolean(target.closest?.(NATIVE_STATUS));
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1 || node.matches(UI)) continue;
            if (node.matches('[data-testid="user-input-step"]') || (node.firstElementChild && node.querySelector('[data-testid="user-input-step"]'))) {
              addedUserStep = true;
            }
            if (node.matches(NATIVE_STATUS) || (node.firstElementChild && node.querySelector(NATIVE_STATUS))) {
              touchedNativeStatus = true;
            }
            if (node.matches(RESPONSE)) {
              addedHasResponse = true;
              if (canPrePaintFlush && !summaries.has(node)) syncNewResponses.push(node);
              else schedule(node);
              scheduledAny = true;
            } else if (node.firstElementChild) {
              for (const r of node.querySelectorAll(RESPONSE)) {
                addedHasResponse = true;
                if (canPrePaintFlush && !summaries.has(r)) syncNewResponses.push(r);
                else schedule(r);
                scheduledAny = true;
              }
            }
          }
          if (!touchedNativeStatus) {
            for (const node of record.removedNodes) {
              if (node.nodeType === 1 && !node.matches(UI) && (node.matches(NATIVE_STATUS) || (node.firstElementChild && node.querySelector(NATIVE_STATUS)))) {
                touchedNativeStatus = true;
                break;
              }
            }
          }
          if (touchedNativeStatus && !addedHasResponse) {
            const viewResponses = [...view.querySelectorAll(RESPONSE)].filter(r => !r.closest(AUX) && !r.parentElement?.closest(RESPONSE));
            const latestResp = viewResponses[viewResponses.length - 1];
            if (latestResp) {
              if (canPrePaintFlush) syncNewResponses.push(latestResp);
              else schedule(latestResp);
              scheduledAny = true;
            }
          }
          if (addedUserStep && !addedHasResponse && document.documentElement?.getAttribute?.('data-ag-micro-user-enter') === '1') {
            sendSettleUntil = Date.now() + 60;
          }
          if (scheduledAny || runningResponses.size > 0) {
            for (const r of runningResponses) schedule(r);
            continue;
          }
          continue;
        }
        if (canPrePaintFlush) {
          needSyncFull = true;
          continue;
        }
        return schedule();
      }
      const entry = summaries.get(response);
      const isCollapsed = !entry || entry.button?.getAttribute?.('aria-expanded') !== 'true';
      const hasAddedDetail = record.type === 'childList' && !target.closest('[data-markdown-root], .prose') &&
        [...record.addedNodes].some(node => {
          if (node.nodeType !== 1 || node.matches(UI)) return false;
          if (node.matches(DETAIL_MUTATION) || (node.firstElementChild && node.querySelector(DETAIL_MUTATION))) return true;
          return !node.matches('[data-markdown-root], .prose') &&
            !(node.firstElementChild && node.querySelector('[data-markdown-root], .prose'));
        });
      const isExpandedFlip = record.type === 'attributes' && record.attributeName === 'aria-expanded' && isCollapsed;
      if (canPrePaintFlush && (!entry || (isCollapsed && (hasAddedDetail || isExpandedFlip)))) {
        syncNewResponses.push(response);
      } else {
        schedule(response);
      }
    }
    if (needSyncFull) {
      flushSyncNow();
    } else if (syncNewResponses.length > 0) {
      for (const r of syncNewResponses) dirtyResponses.add(r);
      flushSyncNow(syncNewResponses[0]);
    }
  }

  function onVisibilityChange() {
    for (const entry of summaries.values()) {
      if (!entry.dots) continue;
      if (document.hidden || visibleBars.get(entry.bar) === false) entry.dots.stop();
      else if (!entry.mark.hidden) entry.dots.start();
    }
    schedule(null, true);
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
    let userScrolled = false;
    const onUserScroll = () => {
      userScrolled = true;
      if (resetTimer != null) { window.clearTimeout(resetTimer); resetTimer = null; }
      if (resetTimer2 != null) { window.clearTimeout(resetTimer2); resetTimer2 = null; }
    };
    const check = () => {
      revealTimer = null;
      revealTimerIsRaf = false;
      if (disposed || !row.isConnected) return;
      if (btn.getAttribute('aria-expanded') !== 'false') {
        revealExpandedRow(row);
        if (!userScrolled) {
          row.addEventListener?.('wheel', onUserScroll, { passive: true, once: true });
          row.addEventListener?.('pointerdown', onUserScroll, { passive: true, once: true });
          resetTimer = window.setTimeout(() => { resetTimer = null; if (!userScrolled) resetRowScrollTop(row); }, 80);
          resetTimer2 = window.setTimeout(() => { resetTimer2 = null; if (!userScrolled) resetRowScrollTop(row); }, 180);
        }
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

  document.documentElement?.setAttribute?.(ACTIVE_DOC_ATTR, '1');
  const observer = new MutationObserver(onMutations);
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['aria-expanded', 'data-status', 'data-cascade-id', 'data-ag-lang'] });
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('click', onRowDisclosureClick, true);

  function updateAge(entry, english) {
    field(entry.age, Number.isFinite(entry.clockStart) ? elapsed(Date.now() - entry.clockStart, english) : '');
  }

  const tick = window.setInterval(() => {
    if (document.hidden || disposed) return;
    turns.poll();
    if (!runningResponses.size) return;
    const english = isEnglish();
    for (const response of runningResponses) {
      const entry = summaries.get(response);
      if (Date.now() >= entry.pendingUntil) schedule(response);
      else updateAge(entry, english);
    }
  }, 1000);
  ctx?.onCleanup?.(() => {
    disposed = true;
    turns.prune();
    for (const response of historyControls.keys()) syncHistory(response);
    document.documentElement?.removeAttribute?.(ACTIVE_DOC_ATTR);
    for (const el of document.querySelectorAll?.(`[${INSPECTED}]`) || []) el.removeAttribute(INSPECTED);
    observer.disconnect();
    barVisibilityObserver?.disconnect?.();
    if (timer != null) {
      if (timerIsRaf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(timer);
      else window.clearTimeout(timer);
      timer = null;
    }
    sendSettleUntil = 0;
    clearRevealTimers();
    window.clearInterval(tick);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('click', onRowDisclosureClick, true);
    closeLightbox();
    dirtyResponses.clear();
    attentionNodes = null;
    resolvedImages.clear();
    pendingImages.clear();
    resolvedTurnMedia.clear();
    pendingTurnMedia.clear();
    delete window.__ag_on_turn_image;
    delete window.__ag_on_turn_images;
    for (const [response, entry] of summaries) removeSummary(response, entry);
    preferences.clear();
  });
  render();
})(
  typeof ctx !== 'undefined' ? ctx : undefined,
  typeof agTurnActivityModel !== 'undefined' ? agTurnActivityModel : null,
  typeof agCornerDots !== 'undefined' ? agCornerDots : null
);
/* __AG_PLUGIN_TURN_ACTIVITY_END__ */