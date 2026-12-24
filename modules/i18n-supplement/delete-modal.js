// BEGIN Chuanban user supplement: delete confirmation modal localization
;((ctx) => {
  if (typeof window === 'undefined' || window.top !== window || window.location.protocol === 'plugin:') return;
  const slot = '__agUserDeleteModalLocalization';
  window[slot]?.dispose();

  const SELECTOR =
    '[role="dialog"] p, [role="alertdialog"] p, [data-testid*="dialog"] p, [data-testid*="modal"] p, div.fixed p';

  const ENTITY_ZH_MAP = {
    project: '项目',
    workspace: '工作区',
    group: '分组',
    folder: '文件夹',
    conversation: '对话',
    'side question': '支线提问',
  };

  const RE_CONFIRM_COMBINED =
    /^(Are you sure you want to delete(?:\s+the)?|确定要删除)\s+(project|workspace|group|folder|conversation|side question)(\s*)$/i;
  const RE_CONFIRM_PREFIX = /^(?:Are you sure you want to delete(?:\s+the)?|确定要删除)$/i;
  const RE_ENTITY_KIND = /^(project|workspace|group|folder|conversation|side question)$/i;
  const RE_SINGLE_PERM_DELETE =
    /^This will permanently delete\s+(\d+)\s+(active|archived)\s+conversations?\s+within it\.?$/i;
  const RE_PERM_PREFIX = /^This will permanently delete$/i;
  const RE_PERM_SUFFIX = /^within it\.?$/i;

  const originals = new Map();
  let isApplying = false;

  function restoreParagraph(paragraph) {
    const previous = originals.get(paragraph);
    if (!previous) return;
    for (const { node, source, output } of previous) {
      if (node.parentNode === paragraph && node.data === output) {
        node.data = source;
      }
    }
    originals.delete(paragraph);
  }

  function localizeDeleteModalParagraph(paragraph, isZh, trackedMap = originals) {
    if (!paragraph) return false;
    const previous = trackedMap.get(paragraph);
    if (!isZh) {
      if (previous) {
        for (const { node, source, output } of previous) {
          if (node.parentNode === paragraph && node.data === output) {
            node.data = source;
          }
        }
        trackedMap.delete(paragraph);
      }
      return false;
    }

    const textNodes = [...paragraph.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
    const parts = textNodes
      .map((node) => {
        const prev = previous?.find((item) => item.node === node && item.output === node.data);
        return { node, source: prev?.source ?? node.data };
      })
      .filter((part) => part.source.trim());

    if (parts.length === 0) return false;

    const planned = new Map();
    let matchedConfirm = false;

    // 1a. Combined prefix + entity in one text node (e.g. "Are you sure you want to delete project ")
    for (let i = 0; i < parts.length; i++) {
      const mComb = parts[i].source.match(RE_CONFIRM_COMBINED);
      if (mComb) {
        const kindZh = ENTITY_ZH_MAP[mComb[2].toLowerCase()];
        if (kindZh) {
          const hasFollowingContent =
            i < parts.length - 1 || parts[i].node.nextSibling !== null;
          const tailSpace = mComb[3] || (hasFollowingContent ? ' ' : '');
          planned.set(parts[i].node, {
            node: parts[i].node,
            source: parts[i].source,
            output: '确定要删除' + kindZh + tailSpace,
          });
          matchedConfirm = true;
          break;
        }
      }
    }

    // 1b. Split prefix + entity text nodes (e.g. "Are you sure you want to delete " + "project ")
    if (!matchedConfirm && parts.length >= 2) {
      for (let i = 0; i < parts.length - 1; i++) {
        if (RE_CONFIRM_PREFIX.test(parts[i].source.trim())) {
          const nextTrimmed = parts[i + 1].source.trim();
          const mKind = nextTrimmed.match(RE_ENTITY_KIND);
          if (mKind) {
            const kindZh = ENTITY_ZH_MAP[mKind[1].toLowerCase()];
            if (kindZh) {
              planned.set(parts[i].node, {
                node: parts[i].node,
                source: parts[i].source,
                output: '确定要删除',
              });
              planned.set(parts[i + 1].node, {
                node: parts[i + 1].node,
                source: parts[i + 1].source,
                output: kindZh + ' ',
              });
              matchedConfirm = true;
              break;
            }
          }
        }
      }
    }

    // 1c. Entity wrapped in an inline element right after prefix text node
    if (!matchedConfirm && RE_CONFIRM_PREFIX.test(parts[0].source.trim())) {
      const nextEl = parts[0].node.nextSibling;
      if (nextEl && nextEl.nodeType === Node.ELEMENT_NODE) {
        const elText = String(nextEl.textContent || '').trim();
        const mKind = elText.match(RE_ENTITY_KIND);
        if (mKind && ENTITY_ZH_MAP[mKind[1].toLowerCase()]) {
          planned.set(parts[0].node, {
            node: parts[0].node,
            source: parts[0].source,
            output: '确定要删除',
          });
          matchedConfirm = true;
        }
      }
    }

    if (matchedConfirm) {
      const lastPart = parts[parts.length - 1];
      if (lastPart.source.trim() === '?') {
        planned.set(lastPart.node, {
          node: lastPart.node,
          source: lastPart.source,
          output: '？',
        });
      }
    }

    // 2a. Single-node permanent-delete warning
    if (!matchedConfirm && parts.length === 1) {
      const mSingle = parts[0].source.trim().match(RE_SINGLE_PERM_DELETE);
      if (mSingle) {
        const count = mSingle[1];
        const kindZh = mSingle[2].toLowerCase() === 'archived' ? '个已归档对话' : '个进行中的对话';
        planned.set(parts[0].node, {
          node: parts[0].node,
          source: parts[0].source,
          output: '这将永久删除其中的 ' + count + ' ' + kindZh + '。',
        });
      }
    }

    // 2b. Split-node permanent-delete warning ("This will permanently delete " + <span>...</span> + " within it.")
    if (
      !matchedConfirm &&
      parts.length >= 2 &&
      RE_PERM_PREFIX.test(parts[0].source.trim()) &&
      RE_PERM_SUFFIX.test(parts[parts.length - 1].source.trim())
    ) {
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: '这将永久删除其中的 ',
      });
      for (let i = 1; i < parts.length - 1; i++) {
        if (/^and$/i.test(parts[i].source.trim())) {
          planned.set(parts[i].node, {
            node: parts[i].node,
            source: parts[i].source,
            output: ' 和 ',
          });
        }
      }
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: '。',
      });
    }

    if (planned.size === 0) return false;

    const entries = [...planned.values()];
    trackedMap.set(paragraph, entries);
    for (const { node, output } of entries) {
      if (node.data !== output) {
        node.data = output;
      }
    }
    return true;
  }

  let rafId = null;

  function refresh() {
    if (isApplying) return;
    isApplying = true;
    try {
      for (const paragraph of originals.keys()) {
        if (!paragraph.isConnected) originals.delete(paragraph);
      }
      const language = document.documentElement.getAttribute('data-ag-lang');
      const isZh = Boolean(language && language !== 'en');
      if (!isZh) {
        for (const paragraph of [...originals.keys()]) {
          restoreParagraph(paragraph);
        }
        return;
      }
      document.querySelectorAll(SELECTOR).forEach((paragraph) => {
        localizeDeleteModalParagraph(paragraph, true, originals);
      });
    } finally {
      if (typeof observer?.takeRecords === 'function') observer.takeRecords();
      isApplying = false;
    }
  }

  function scheduleRefresh() {
    if (typeof requestAnimationFrame !== 'function') {
      refresh();
      return;
    }
    if (rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      refresh();
    });
  }

  function isModalCandidate(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    if (node.matches?.(SELECTOR)) return true;
    const role = node.getAttribute?.('role');
    if (role === 'dialog' || role === 'alertdialog') return true;
    return Boolean(node.querySelector?.(SELECTOR));
  }

  const observer = new MutationObserver((records) => {
    if (isApplying) return;
    let shouldRefresh = false;
    for (let i = 0; i < records.length; i++) {
      const { target, type, addedNodes, removedNodes } = records[i];
      if (type === 'attributes') {
        shouldRefresh = true;
        break;
      }
      const el = target?.nodeType === Node.TEXT_NODE ? target.parentElement : target;
      if (el?.closest?.('[role="dialog"], [role="alertdialog"], [data-testid*="dialog"], [data-testid*="modal"]')) {
        shouldRefresh = true;
        break;
      }
      for (let j = 0; j < addedNodes.length; j++) {
        if (isModalCandidate(addedNodes[j])) {
          shouldRefresh = true;
          break;
        }
      }
      if (shouldRefresh) break;
      for (let j = 0; j < removedNodes.length; j++) {
        if (isModalCandidate(removedNodes[j])) {
          shouldRefresh = true;
          break;
        }
      }
      if (shouldRefresh) break;
    }
    if (shouldRefresh) scheduleRefresh();
  });

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-ag-lang'],
    childList: true,
    subtree: true,
    characterData: true,
  });

  window[slot] = {
    localizeDeleteModalParagraph,
    refresh,
    dispose() {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      observer.disconnect();
      for (const paragraph of [...originals.keys()]) {
        restoreParagraph(paragraph);
      }
    },
  };

  refresh();
  if (typeof ctx?.onCleanup === 'function') ctx.onCleanup(() => window[slot]?.dispose());
})(typeof ctx !== 'undefined' ? ctx : typeof boot !== 'undefined' ? boot : undefined);
// END Chuanban user supplement: delete confirmation modal localization
