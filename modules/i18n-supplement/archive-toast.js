// BEGIN Chuanban user supplement: archive toast localization
;((ctx) => {
  if (typeof window === 'undefined' || window.top !== window || window.location.protocol === 'plugin:') return;
  const slot = '__agUserArchiveToastLocalization';
  window[slot]?.dispose();
  const selector = '[data-testid="toast-notification"]';
  const prefix = 'View archived in the sidebar (';
  const hints = new Map([
    ['Customize Sidebar).', 'View archived in the sidebar (Customize Sidebar).'],
    ['menu).', 'View archived in the sidebar (Display options menu).'],
  ]);
  const titles = new Set(['Conversation Archived', 'Conversation Unarchived', 'Project archived', 'Workspace archived']);
  const originals = new Map();

  function updateToast(toast) {
    const language = document.documentElement.getAttribute('data-ag-lang');
    const dictionary = language && language !== 'en' ? window.__ag_i18n_dict : null;
    for (const paragraph of toast.querySelectorAll('p')) {
      const nodes = [...paragraph.childNodes].filter(node => node.nodeType === Node.TEXT_NODE);
      const previous = originals.get(paragraph);
      if (previous) {
        for (const { node, source, output } of previous) {
          if (node.parentNode === paragraph && node.data === output && !dictionary) node.data = source;
        }
        if (!dictionary) originals.delete(paragraph);
      }
      if (!dictionary) continue;

      const parts = nodes.map(node => {
        const original = previous?.find(item => item.node === node && item.output === node.data);
        return { node, source: original?.source ?? node.data };
      }).filter(part => part.source.trim());
      let output;
      if (parts.length === 1) {
        const source = parts[0].source.trim();
        if (titles.has(source) || [...hints.values()].includes(source)) output = [dictionary[source]];
      } else if (parts.length === 2 && parts[0].source.trim() === prefix) {
        const key = hints.get(parts[1].source.trim());
        const localized = key && dictionary[key];
        if (typeof localized === 'string') {
          const split = localized.search(/[（(]/);
          output = split < 0 ? [localized, ''] : [localized.slice(0, split + 1), localized.slice(split + 1)];
        }
      }
      if (!output || output.some(value => typeof value !== 'string')) continue;
      originals.set(paragraph, parts.map((part, index) => ({ ...part, output: output[index] })));
      parts.forEach(({ node }, index) => {
        if (node.data !== output[index]) node.data = output[index];
      });
    }
  }

  function refresh() {
    for (const paragraph of originals.keys()) {
      if (!paragraph.isConnected) originals.delete(paragraph);
    }
    document.querySelectorAll(selector).forEach(updateToast);
  }
  const observer = new MutationObserver(records => {
    let shouldRefresh = false;
    for (let i = 0; i < records.length; i++) {
      const { target, type, addedNodes, removedNodes } = records[i];
      if (type === 'attributes') {
        shouldRefresh = true;
        break;
      }
      const base = target?.nodeType === Node.TEXT_NODE ? target.parentElement : target;
      if (base?.closest?.(selector)) {
        shouldRefresh = true;
        break;
      }
      if (base?.closest?.('[data-testid="conversation-view"], [data-markdown-root]')) continue;
      for (let j = 0; j < addedNodes.length; j++) {
        const node = addedNodes[j];
        if (node.nodeType === Node.ELEMENT_NODE && (node.matches?.(selector) || node.querySelector?.(selector))) {
          shouldRefresh = true;
          break;
        }
      }
      if (shouldRefresh) break;
      for (let j = 0; j < removedNodes.length; j++) {
        const node = removedNodes[j];
        if (node.nodeType === Node.ELEMENT_NODE && (node.matches?.(selector) || node.querySelector?.(selector))) {
          shouldRefresh = true;
          break;
        }
      }
      if (shouldRefresh) break;
    }
    if (shouldRefresh) refresh();
  });
  observer.observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-ag-lang'], childList: true, subtree: true, characterData: true,
  });
  window[slot] = {
    dispose() {
      observer.disconnect();
      for (const parts of originals.values()) {
        for (const { node, source, output } of parts) {
          if (node.data === output) node.data = source;
        }
      }
    }
  };
  refresh();
  if (typeof ctx?.onCleanup === 'function') ctx.onCleanup(() => window[slot]?.dispose());
})(typeof ctx !== 'undefined' ? ctx : (typeof boot !== 'undefined' ? boot : undefined));
// END Chuanban user supplement: archive toast localization
