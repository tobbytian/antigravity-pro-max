// BEGIN Chuanban user supplement: split UI fragments and dynamic attribute prefix localization
;((ctx) => {
  if (typeof window === 'undefined' || window.top !== window || window.location.protocol === 'plugin:') return;
  const slot = '__agUserUiFragmentsLocalization';
  window[slot]?.dispose();

  const EXCLUDED_SELECTOR = 'pre, code, .monaco-editor, [data-markdown-root], [data-testid="user-message-content"], .prose, .markdown, textarea, input, [contenteditable="true"]';
  const DETAIL_EXCLUDED_SELECTOR = '[data-testid="conversation-view"], pre, code, .monaco-editor, textarea, input, [contenteditable="true"]';
  const CONV_STATUS_RULES = [
    [/^Asking\s+(\d+)\s+(?:questions?|个问题)$/i, (m) => '正在提问（' + m[1] + ' 项）'],
    [/^(\d+)\s+questions?$/i, (m) => m[1] + ' 个问题'],
    [/^Preparing\s+tool\s+calls?\s*\((\d+)\)$/i, (m) => '正在准备工具调用（' + m[1] + '）'],
    [/^Preparing\s+tool\s+calls?$/i, () => '正在准备工具调用'],
    [/^Skipped\s+killing\s+(.+)$/i, (m) => '已跳过终止 ' + m[1]],
    [/^(.+?)\s+finished$/i, (m) => m[1] + ' 已完成'],
  ];
  const CONTAINER_SELECTOR = 'p, div, span, li, button, a, label';
  const DETAIL_HEADING_SELECTOR = 'h1, h2, h3, h4, th';
  const ATTR_SELECTOR = '[aria-label], [title]';

  const PLUGIN_DETAIL_HEADING_ZH = {
    "What's included": '包含内容',
    Skills: '技能',
    Skill: '技能',
    Description: '描述',
    'MCP server': 'MCP 服务器',
    'MCP servers': 'MCP 服务器',
    Rules: '规则',
    Hooks: 'Hooks',
    Agents: '智能体',
    Subagents: '子 Agent',
    Tools: '工具',
    Prerequisites: '前置条件',
    'Getting started': '快速开始',
    Installation: '安装说明',
    Setup: '配置说明',
    Authentication: '身份认证',
    Configuration: '参数配置',
    Usage: '使用方式',
    Examples: '使用示例',
  };

  const ENTITY_KIND_ZH = {
    project: '项目',
    workspace: '工作区',
    group: '分组',
    folder: '文件夹',
    conversation: '对话',
    'side question': '支线提问',
    hook: 'Hook',
    rule: '规则',
    skill: '技能',
    workflow: '工作流',
  };

  const ATTR_RULES = [
    [/^Account this MCP server uses:\s*(.+)$/i, (_, v) => '此 MCP 服务器使用的账号：' + v],
    [/^Authorization code for\s+(.+)$/i, (_, v) => v + ' 的授权码'],
    [/^Back to modes,\s*choose model for\s+(.+)$/i, (_, v) => '返回模式，为 ' + v + ' 选择模型'],
    [/^Build with\s+(.+)$/i, (_, v) => '使用 ' + v + ' 构建'],
    [/^Clone from\s+(.+)$/i, (_, v) => '从 ' + v + ' 克隆'],
    [/^Details for\s+(.+)$/i, (_, v) => v + ' 的详情'],
    [/^Edit comment:\s*(.+)$/i, (_, v) => '编辑评论：' + v],
    [/^Fix with Agent:\s*(.+)$/i, (_, v) => '使用 Agent 修复：' + v],
    [/^Go to slide\s+(\d+)$/i, (_, n) => '跳转到第 ' + n + ' 页'],
    [/^More actions for\s+(.+)$/i, (_, v) => v + ' 的更多操作'],
    [/^More options for\s+(.+)$/i, (_, v) => v + ' 的更多选项'],
    [/^Open Subagent:\s*(.+)$/i, (_, v) => '打开子 Agent：' + v],
    [/^Recording shortcut for\s+(.+)$/i, (_, v) => '正在为 ' + v + ' 录制快捷键'],
    [/^Remove context from\s+(.+)$/i, (_, v) => '从 ' + v + ' 移除上下文'],
    [/^Label for\s+(.+)$/i, (_, v) => v + ' 的标签'],
    [/^Question\s+(\d+)$/i, (_, n) => '问题 ' + n],
    [/^Plan,\s*(\d+)\s+of\s+(\d+)\s+steps?\s+done$/i, (_, d, t) => '计划，已完成 ' + d + '/' + t + ' 步'],
    [/^Select model,\s*current:\s*(.+)$/i, (_, v) => '选择模型，当前：' + v],
    [/^Change\s+(.+?)\s+model,\s*currently\s+(.+)$/i, (_, mode, model) => '切换 ' + mode + ' 模型，当前：' + model],
    [/^Select workspace,\s*current:\s*(.+)$/i, (_, v) => '选择工作区，当前：' + v],
    [/^Change permissions on\s+(.+)$/i, (_, v) => '更改 ' + v + ' 上的权限'],
  ];

  const trackedContainers = new Map(); // container -> [{ node, source, output }]
  const trackedAttrs = new Map(); // el -> { [attrName]: { source, output } }
  const dirtyRoots = new Set();
  const dirtyAttrTargets = new Set();
  let fullScanPending = false;
  let isApplying = false;
  let rafId = null;
  let timerId = null;

  function isExcluded(el) {
    if (!el || typeof el.closest !== 'function') return false;
    if (el.closest(EXCLUDED_SELECTOR)) return true;
    const conv = el.closest('[data-testid="conversation-view"]');
    if (conv && !el.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="alert"], [role="status"], [data-testid="chat-composer-error"], [data-testid="agent-input-box"], [data-testid="ephemeral-tool-status"], [data-testid="automation-model-unavailable"]')) {
      return true;
    }
    return false;
  }

  function getParts(container) {
    const previous = trackedContainers.get(container);
    const nodes = [...container.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE);
    return nodes
      .map((node) => {
        const prev = previous?.find((item) => item.node === node && item.output === node.data);
        return { node, source: prev?.source ?? node.data };
      })
      .filter((part) => part.source.trim().length > 0);
  }

  function restoreContainer(container) {
    const previous = trackedContainers.get(container);
    if (!previous) return;
    for (const { node, source, output } of previous) {
      if (node.parentNode === container && node.data === output) {
        node.data = source;
      }
    }
    trackedContainers.delete(container);
  }

  function restoreAttr(el, attrName) {
    const rec = trackedAttrs.get(el);
    if (!rec || !rec[attrName]) return;
    const { source, output } = rec[attrName];
    if (el.getAttribute(attrName) === output) {
      el.setAttribute(attrName, source);
    }
    delete rec[attrName];
    if (Object.keys(rec).length === 0) trackedAttrs.delete(el);
  }

  function restoreAll() {
    for (const container of [...trackedContainers.keys()]) {
      restoreContainer(container);
    }
    for (const el of [...trackedAttrs.keys()]) {
      restoreAttr(el, 'aria-label');
      restoreAttr(el, 'title');
    }
  }

  function applyPlanned(container, plannedMap) {
    if (plannedMap.size === 0) return false;
    const entries = [...plannedMap.values()];
    trackedContainers.set(container, entries);
    for (const { node, output } of entries) {
      if (node.data !== output) node.data = output;
    }
    return true;
  }

  function planSentenceRules(container, parts, planned) {
    const first = parts[0].source.trim();
    const last = parts[parts.length - 1].source.trim();

    // 1. Generic delete confirmation: "Are you sure you want to delete " + <expr> + "? This action cannot be undone."
    if (
      parts.length >= 2 &&
      /^Are you sure you want to delete(?:\s+the)?$/i.test(first) &&
      /^\?\s*This action cannot be undone\.?$/i.test(last)
    ) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '确定要删除 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 吗？此操作无法撤销。',
      });
      return true;
    }

    // 2. Personal skill conflict
    if (
      parts.length >= 2 &&
      /^A personal skill named$/i.test(first) &&
      /^already exists\.\s*Replace it with the selected folder\?$/i.test(last)
    ) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '已存在名为 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 的个人技能。是否使用所选文件夹替换？',
      });
      return true;
    }

    // 3. AI Credits restore paragraph & hint
    if (
      parts.length >= 3 &&
      /^This will restore your$/i.test(first) &&
      parts.some((p) => /^back to 100% using your$/i.test(p.source.trim())) &&
      /remaining afterwards\.?$/i.test(last)
    ) {
      for (const p of parts) {
        const t = p.source.trim();
        if (/^This will restore your$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: '这将把你的 ' });
        } else if (/^back to 100% using your$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: ' 恢复至 100%，消耗你的 ' });
        } else if (/^\)\.\s*You will have$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: '）。操作后你将剩余 ' });
        } else if (/^remaining afterwards\.?$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: '。' });
        }
      }
      return planned.size > 0;
    }

    if (parts.length >= 2 && /^You have$/i.test(first) && /^[—-]\s*use it now to restore 100%\.?$/i.test(last)) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '你有 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' — 立即使用以恢复至 100%。',
      });
      return true;
    }

    if (
      parts.length >= 2 &&
      /AI Credits are used when you've exceeded your model quota\./i.test(first) &&
      /Keep track of your current AI Credits in the/i.test(first)
    ) {
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: '当超出模型配额时，将使用 AI Credits。可在 ',
      });
      if (last === '.') {
        planned.set(parts[parts.length - 1].node, {
          node: parts[parts.length - 1].node,
          source: parts[parts.length - 1].source,
          output: ' 中查看当前余额。',
        });
      }
      return true;
    }

    // 4. Plugin / account switching notices
    if (/^Signed in as$/i.test(first)) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '当前登录账号：' });
      for (let i = 1; i < parts.length; i++) {
        const t = parts[i].source.trim();
        if (/^\.\s*To use another account,\s*add it in the$/i.test(t)) {
          planned.set(parts[i].node, {
            node: parts[i].node,
            source: parts[i].source,
            output: '。如需使用其他账号，请在 ',
          });
        } else if (/^and make it the default\.?$/i.test(t)) {
          planned.set(parts[i].node, {
            node: parts[i].node,
            source: parts[i].source,
            output: ' 中添加并将其设为默认。',
          });
        } else if (/^\.\s*To add another account,\s*go to the$/i.test(t)) {
          planned.set(parts[i].node, {
            node: parts[i].node,
            source: parts[i].source,
            output: '。如需添加其他账号，请前往 ',
          });
        }
      }
      return true;
    }

    if (
      parts.length >= 2 &&
      /^To switch accounts,\s*sign out in the$/i.test(first) &&
      /^and sign in again\.?$/i.test(last)
    ) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '如需切换账号，请先在 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 中退出登录，然后重新登录。',
      });
      return true;
    }

    // 5. Automation & managed project notices
    if (parts.length >= 2 && /^This project was created for$/i.test(first)) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '此项目为 ' });
      for (let i = 1; i < parts.length; i++) {
        if (/^automation\.?$/i.test(parts[i].source.trim())) {
          planned.set(parts[i].node, { node: parts[i].node, source: parts[i].source, output: ' 自动化创建。' });
        }
      }
      return true;
    }

    const mManaged = first.match(/^This\s+(project|workspace|group|folder|hook|rule|skill|workflow)\s+is managed by the$/i);
    if (mManaged && parts.length >= 2 && /^automation and can only be deleted by deleting that automation\.?$/i.test(last)) {
      const kindZh = ENTITY_KIND_ZH[mManaged[1].toLowerCase()] || mManaged[1];
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: '此' + kindZh + '由 ',
      });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 自动化托管，只能通过删除该自动化来移除。',
      });
      return true;
    }
    if (
      parts.length >= 3 &&
      /^This$/i.test(first) &&
      /^is managed by the$/i.test(parts[1].source.trim()) &&
      /^automation and can only be deleted by deleting that automation\.?$/i.test(last)
    ) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '此 ' });
      planned.set(parts[1].node, { node: parts[1].node, source: parts[1].source, output: ' 由 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 自动化托管，只能通过删除该自动化来移除。',
      });
      return true;
    }

    // 6. Shared list / keybindings / browser / snapshot / upload / privacy split sentences
    if (parts.length >= 2 && /^Opened from$/i.test(first) && /^[—-]\s*edits here update the single shared list\.?$/i.test(last)) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '打开自 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' — 此处的修改会同步更新共享列表。',
      });
      return true;
    }

    if (
      parts.length >= 2 &&
      /^Inspect live bindings or record custom key chords filtered to$/i.test(first) &&
      /^commands\.?$/i.test(last)
    ) {
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: '查看实时按键绑定或录制自定义组合键（已按 ',
      });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 命令筛选）。',
      });
      return true;
    }

    if (
      parts.length >= 2 &&
      /^Chrome blocked cookie access while running\.\s*Open$/i.test(first) &&
      /^in Chrome,\s*turn on remote debugging,\s*then try again\.?$/i.test(last)
    ) {
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: 'Chrome 在运行时阻止了 Cookie 访问。请在 Chrome 中打开 ',
      });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: '，开启远程调试后重试。',
      });
      return true;
    }

    if (
      /^This page is blocked in the built-in browser by your organization's Context-Aware Access policy\.?$/i.test(first)
    ) {
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: '此页面因你所在组织的情境感知访问权限策略在内置浏览器中被阻止。',
      });
      return true;
    }

    if (
      parts.length >= 2 &&
      /^Attackers might be trying to steal your information from$/i.test(first) &&
      /^\(for example,\s*passwords,\s*messages,\s*or credit cards\)\.?$/i.test(last)
    ) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '攻击者可能正试图从 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 窃取你的信息（例如密码、消息或信用卡）。',
      });
      return true;
    }

    if (
      parts.length >= 1 &&
      /^Long pages like this one will be broken down into outlines and read as needed\.\s*Read more at our$/i.test(first)
    ) {
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: '此类长页面会自动拆分为大纲按需读取。更多说明请查看我们的 ',
      });
      return true;
    }

    if (parts.length >= 2 && /^Captured DOM tree for$/i.test(first) && last === '.') {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '已捕获 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 的 DOM 树。',
      });
      return true;
    }

    if (
      parts.length >= 2 &&
      /^In this case,$/i.test(first) &&
      /^chunks were collapsed into one\.\s*Chunks included in this read:?$/i.test(last)
    ) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '在此情况下，' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 个分块已合并为一个。本次读取包含的分块：',
      });
      return true;
    }

    if (/^A snapshot was saved before running\.\s*To restore your previous output:?$/i.test(first)) {
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: '运行前已保存快照。如需恢复先前输出：',
      });
      return true;
    }

    if (parts.length >= 2 && /^Go to$/i.test(first) && /^in the top menu\.?$/i.test(last)) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '前往顶部菜单中的 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: '。',
      });
      return true;
    }

    if (parts.length >= 2 && /^Select the latest snapshot from the$/i.test(first) && last === '.') {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '在 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 中选择最新快照。',
      });
      return true;
    }

    if (parts.length >= 2 && /^Hold$/i.test(first) && /^to upload$/i.test(last)) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '按住 ' });
      planned.set(parts[parts.length - 1].node, {
        node: parts[parts.length - 1].node,
        source: parts[parts.length - 1].source,
        output: ' 上传',
      });
      return true;
    }

    if (/^Waiting for you to finish signing in(?:\u2026|\.\.\.)$/i.test(first)) {
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: '正在等待你完成登录… ',
      });
      return true;
    }

    if (/^\(opens in your browser\)$/i.test(first)) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '（在浏览器中打开）' });
      return true;
    }

    if (/^Terms and Privacy:$/i.test(first)) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '条款与隐私：' });
      return true;
    }

    if (/^Previous chats live under a deprecated Google3 Project$/i.test(first)) {
      planned.set(parts[0].node, {
        node: parts[0].node,
        source: parts[0].source,
        output: '历史对话归属在已弃用的 Google3 项目下',
      });
      if (/^New chats will be grouped by workspace\.?$/i.test(last)) {
        planned.set(parts[parts.length - 1].node, {
          node: parts[parts.length - 1].node,
          source: parts[parts.length - 1].source,
          output: '）。新对话将按工作区归类。',
        });
      }
      return true;
    }

    if (parts.length === 1) {
      const mEnvSec = first.match(
        /^Configure global network secrets and environment variables for your\s+(.+?)\s+environments\.?$/i
      );
      if (mEnvSec) {
        const surfMap = { remote: '远程', cloud: '云端', local: '本地' };
        const surfZh = surfMap[mEnvSec[1].toLowerCase()] || mEnvSec[1];
        planned.set(parts[0].node, {
          node: parts[0].node,
          source: parts[0].source,
          output: '为你的' + surfZh + '环境配置全局网络密钥和环境变量。',
        });
        return true;
      }

      const mNetSec = first.match(
        /^Configure global network secrets for your\s+(.+?)\s+environments\.?$/i
      );
      if (mNetSec) {
        const surfMap = { remote: '远程', cloud: '云端', local: '本地' };
        const surfZh = surfMap[mNetSec[1].toLowerCase()] || mNetSec[1];
        planned.set(parts[0].node, {
          node: parts[0].node,
          source: parts[0].source,
          output: '为你的' + surfZh + '环境配置全局网络密钥。',
        });
        return true;
      }

      const mSandbox = first.match(
        /^(.+?)\s+needs?\s+the terminal sandbox,\s*which isn['\u2019]t available on this host\.?$/i
      );
      if (mSandbox) {
        const modeMap = { auto: '自动模式', ask: '询问模式', plan: '计划模式' };
        const modesZh = mSandbox[1]
          .split(/\s+and\s+/i)
          .map((item) => modeMap[item.trim().toLowerCase()] || item.trim())
          .join('和');
        planned.set(parts[0].node, {
          node: parts[0].node,
          source: parts[0].source,
          output: modesZh + '需要终端沙箱，但当前主机不支持此功能。',
        });
        return true;
      }

      const mQuotaSwitch = first.match(
        /^Your quota for\s+(.+?)\s+will reset on\s+(.+?)\.\s*Switch to another available model to continue\.?$/i
      );
      if (mQuotaSwitch) {
        planned.set(parts[0].node, {
          node: parts[0].node,
          source: parts[0].source,
          output: '你的 ' + mQuotaSwitch[1] + ' 配额将于 ' + mQuotaSwitch[2] + ' 重置，请切换至其他可用模型继续。',
        });
        return true;
      }

      const mQuotaReset = first.match(
        /^Your quota for\s+(.+?)\s+resets\s+(?:at|on)\s+(.+?)\.?$/i
      );
      if (mQuotaReset) {
        planned.set(parts[0].node, {
          node: parts[0].node,
          source: parts[0].source,
          output: '你的 ' + mQuotaReset[1] + ' 配额将于 ' + mQuotaReset[2] + ' 重置。',
        });
        return true;
      }

      const dynamicRules = [
        [/^Model unavailable,\s*retrying in\s+(\d+)s\s*\(attempt\s+(\d+)\/(\d+)\)\.?$/i, (m) => '模型暂不可用，将在 ' + m[1] + ' 秒后重试（第 ' + m[2] + '/' + m[3] + ' 次）'],
        [/^Model unavailable,\s*retrying\s*\(attempt\s+(\d+)\/(\d+)\)\.?$/i, (m) => '模型暂不可用，正在重试（第 ' + m[1] + '/' + m[2] + ' 次）'],
        [/^Model unavailable,\s*retrying in\s+(\d+)s\.?$/i, (m) => '模型暂不可用，将在 ' + m[1] + ' 秒后重试'],
        [/^(.+?)\s+\(unavailable\)$/i, (m) => m[1] + '（不可用）'],
        [/^(.+?)\s+is no longer available\.\s*Runs use\s+(.+?)\s+instead\.?$/i, (m) => m[1] + ' 已不再可用，后续运行将改用 ' + m[2] + '。'],
        [/^(.+?)\s+is no longer available\.\s*Runs will fail until you pick another model\.?$/i, (m) => m[1] + ' 已不再可用，请选择其他模型后再继续运行。'],
        [/^Your quota for\s+(.+?)\s+has been reached\.\s*Switch to another available model to continue\.?$/i, (m) => '你的 ' + m[1] + ' 配额已用尽，请切换至其他可用模型继续。'],
        [/^Your quota for\s+(.+?)\s+has been reached\.?$/i, (m) => '你的 ' + m[1] + ' 配额已用尽。'],
        [/^Out of quota\s*·\s*resets in\s+(.+?)\.?$/i, (m) => '配额已用尽 · 将于 ' + m[1] + ' 后重置'],
        [/^Your plan['\u2019]s baseline quota will refresh on\s+(.+?)\.?$/i, (m) => '你的套餐基础配额将于 ' + m[1] + ' 刷新。'],
        [/^You need at least\s+(\d+)\s+AI Credits to send messages\.\s*To continue using\s+(.+?)\s+now,\s*purchase more AI Credits\.?$/i, (m) => '发送消息至少需要 ' + m[1] + ' AI 点数。如需立即继续使用 ' + m[2] + '，请购买更多 AI 点数。'],
        [/^You need more AI Credits to send messages\.\s*To continue using\s+(.+?)\s+now,\s*purchase more AI Credits\.?$/i, (m) => '需要更多 AI 点数才能发送消息。如需立即继续使用 ' + m[1] + '，请购买更多 AI 点数。'],
        [/^Models for\s+(.+?)$/i, (m) => m[1] + ' 可用模型'],
        [/^Choose model for\s+(.+?)$/i, (m) => '为 ' + m[1] + ' 选择模型'],
        [/^Thinking effort for\s+(.+?)$/i, (m) => m[1] + ' 思考深度'],
        [/^Updated\s+(\d+)\s+plugins?$/i, (m) => '已更新 ' + m[1] + ' 个插件'],
        [/^Allow for\s+(\d+)\s+minutes?$/i, (m) => '允许 ' + m[1] + ' 分钟'],
        [/^Live preview unavailable\s*·\s*(.+)$/i, (m) => '实时预览不可用 · ' + m[1]],
        [/^Preview unavailable\s*[—–-]\s*(.+)$/i, (m) => '预览不可用 — ' + m[1]],
        [/^Plugin:\s*(.+)$/i, (m) => '插件：' + m[1]],
        [/^Subagent:\s*(.+)$/i, (m) => '子 Agent：' + m[1]],
        [/^Marketplace:\s*(.+)$/i, (m) => '插件市场：' + m[1]],
        [/^Environment:\s*(.+)$/i, (m) => '环境：' + m[1]],
        [/^Synced\s+(.+)$/i, (m) => '同步于 ' + m[1]],
        [/^Import from\s+(.+)$/i, (m) => '从 ' + m[1] + ' 导入'],
        [/^Authorize in\s+(.+)$/i, (m) => '在 ' + m[1] + ' 中授权'],
        [/^Playback speed\s+(.+)$/i, (m) => '播放速度 ' + m[1]],
        [/^(Plugins|Rules|Skills|Subagents|Prompts|Commands|MCP servers|Chat sessions|Tools & setup)\s*\((\d+)\)$/i, (m) => {
          const map = {
            plugins: '插件',
            rules: '规则',
            skills: '技能',
            subagents: '子 Agent',
            prompts: '提示词',
            commands: '命令',
            'mcp servers': 'MCP 服务器',
            'chat sessions': '对话记录',
            'tools & setup': '工具与配置',
          };
          return (map[m[1].toLowerCase()] || m[1]) + ' (' + m[2] + ')';
        }],
        [/^Imported\s+(\d+)\s+items?\.?$/i, (m) => '已导入 ' + m[1] + ' 项。'],
        [/^Stop all\s+(\d+)\s+items?$/i, (m) => '全部停止（' + m[1] + ' 项）'],
        [/^You have used some of your 5-hour limit,\s*it will fully refresh in\s+(.+?)\.?$/i, (m) => '你已使用部分 5 小时限额，将在 ' + m[1] + ' 后完全刷新。'],
        [/^You have used some of your weekly limit,\s*it will fully refresh in\s+(.+?)\.?$/i, (m) => '你已使用部分每周限额，将在 ' + m[1] + ' 后完全刷新。'],
        [/^You have hit your 5-hour limit,\s*it will refresh in\s+(.+?)\.\s*If on a supported paid plan,\s*you can use AI credits in the interim\.?$/i, (m) => '你已达到 5 小时限额，将在 ' + m[1] + ' 后刷新。若使用支持的付费套餐，期间可消耗 AI 点数继续。'],
        [/^You have hit your weekly limit,\s*it refreshes in\s+(.+?)\.\s*If on a supported paid plan,\s*you can use AI credits in the interim or upgrade to a higher tier\.?$/i, (m) => '你已达到每周限额，将在 ' + m[1] + ' 后刷新。若使用支持的付费套餐，期间可使用 AI 点数或升级更高档位。'],
        [/^You have hit your 5-hour limit,\s*so the weekly limit does not currently apply\.\s*Your 5-hour limit will refresh in\s+(.+?)\.?$/i, (m) => '你已达到 5 小时限额（当前暂不受每周限额影响），5 小时限额将在 ' + m[1] + ' 后刷新。'],
        [/^You have hit your weekly limit,\s*the 5-hour limit does not currently apply\.\s*Your weekly limit will fully refresh in\s+(.+?)\.?$/i, (m) => '你已达到每周限额（当前暂不受 5 小时限额影响），每周限额将在 ' + m[1] + ' 后完全刷新。'],
        [/^Your daily limit refreshes in\s+(.+?)\.?$/i, (m) => '你的每日限额将在 ' + m[1] + ' 后刷新。'],
      ];
      for (const [re, fmt] of dynamicRules) {
        const mDyn = first.match(re);
        if (mDyn) {
          planned.set(parts[0].node, {
            node: parts[0].node,
            source: parts[0].source,
            output: fmt(mDyn),
          });
          return true;
        }
      }
    }

    return false;
  }

  function planInlineCounterRules(container, parts, planned) {
    // Handles split counters like ["Show ", {EXPR}, " more..."] or [{EXPR}, " selected"]
    if (parts.length === 2) {
      const a = parts[0].source.trim();
      const b = parts[1].source.trim();
      if (/^Show$/i.test(a) && /^more(?:\.\.\.|\u2026)?$/i.test(b) && parts[0].node.nextSibling) {
        planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '再显示 ' });
        planned.set(parts[1].node, {
          node: parts[1].node,
          source: parts[1].source,
          output: b.includes('...') || b.includes('…') ? ' 项…' : ' 项',
        });
        return true;
      }
      if (a === '+' && /^more$/i.test(b) && parts[0].node.nextSibling) {
        planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '另 ' });
        planned.set(parts[1].node, { node: parts[1].node, source: parts[1].source, output: ' 项' });
        return true;
      }
    }

    if (parts.length === 1) {
      const p = parts[0];
      const t = p.source.trim();
      const hasPrev = p.node.previousSibling !== null;
      const hasNext = p.node.nextSibling !== null;

      if (hasPrev) {
        if (/^selected$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: ' 项已选' });
          return true;
        }
        if (/^waiting$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: ' 项等待中' });
          return true;
        }
        if (/^projects$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: ' 个项目' });
          return true;
        }
        if (/^subagents$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: ' 个子 Agent' });
          return true;
        }
        if (/^questions?$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: ' 个问题' });
          return true;
        }
        if (/^results?$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: ' 条结果' });
          return true;
        }
        if (/^lines$/i.test(t) && p.node.previousSibling) {
          planned.set(p.node, { node: p.node, source: p.source, output: ' 行' });
          return true;
        }
      }

      if (hasNext) {
        if (/^Modified in$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: '修改于 ' });
          return true;
        }
        if (/^Wait for$/i.test(t)) {
          planned.set(p.node, { node: p.node, source: p.source, output: '等待 ' });
          return true;
        }
        if (/^and$/i.test(t) && container.tagName === 'LI') {
          planned.set(p.node, { node: p.node, source: p.source, output: '以及另外 ' });
          return true;
        }
      }

      // Single text node with embedded number (when React merged static parts)
      const mShow = t.match(/^Show\s+(\d+)\s+more(\.\.\.|\u2026)?$/i);
      if (mShow) {
        planned.set(p.node, {
          node: p.node,
          source: p.source,
          output: '再显示 ' + mShow[1] + ' 项' + (mShow[2] ? '…' : ''),
        });
        return true;
      }
      const mLines = t.match(/^\.\.\.\s*(\d+)\s+lines$/i);
      if (mLines) {
        planned.set(p.node, { node: p.node, source: p.source, output: '… ' + mLines[1] + ' 行' });
        return true;
      }
      const mRev = t.match(/^Review\s+(\d+)\s+comments?$/i);
      if (mRev) {
        planned.set(p.node, { node: p.node, source: p.source, output: '审阅 ' + mRev[1] + ' 条评论' });
        return true;
      }
    }

    if (parts.length === 2 && /^and$/i.test(parts[0].source.trim()) && /^more$/i.test(parts[1].source.trim())) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '以及另外 ' });
      planned.set(parts[1].node, { node: parts[1].node, source: parts[1].source, output: ' 项' });
      return true;
    }

    if (parts.length === 2 && /^\.\.\.$/.test(parts[0].source.trim()) && /^lines$/i.test(parts[1].source.trim())) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '… ' });
      planned.set(parts[1].node, { node: parts[1].node, source: parts[1].source, output: ' 行' });
      return true;
    }

    if (parts.length === 2 && /^Review$/i.test(parts[0].source.trim()) && /^comments?$/i.test(parts[1].source.trim())) {
      planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: '审阅 ' });
      planned.set(parts[1].node, { node: parts[1].node, source: parts[1].source, output: ' 条评论' });
      return true;
    }

    return false;
  }

  function isConvStatusExcluded(el) {
    if (!el || typeof el.closest !== 'function') return true;
    return Boolean(el.closest(EXCLUDED_SELECTOR));
  }

  function localizeConvStatus(container, parts, planned) {
    if (parts.length !== 1 || !container.matches?.('div, span, p, button')) return false;
    const text = parts[0].source.trim();
    if (!text || text.length > 80 || /[\r\n]/.test(text)) return false;
    for (const [re, fmt] of CONV_STATUS_RULES) {
      const m = text.match(re);
      if (m) {
        planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: fmt(m) });
        return true;
      }
    }
    return false;
  }

  function localizeContainer(container, isZh) {
    if (!container || isConvStatusExcluded(container)) return false;
    const inExcludedConv = isExcluded(container);
    if (!isZh) {
      restoreContainer(container);
      return false;
    }
    const parts = getParts(container);
    if (parts.length === 0) return false;
    const planned = new Map();
    if (inExcludedConv) {
      localizeConvStatus(container, parts, planned);
      return applyPlanned(container, planned);
    }
    if (!planSentenceRules(container, parts, planned)) {
      planInlineCounterRules(container, parts, planned);
    }
    return applyPlanned(container, planned);
  }

  function localizeAttr(el, attrName, isZh) {
    if (!el || isExcluded(el)) return;
    if (!isZh) {
      restoreAttr(el, attrName);
      return;
    }
    const cur = el.getAttribute(attrName);
    if (!cur) return;
    const rec = trackedAttrs.get(el) || {};
    const prev = rec[attrName];
    const source = prev && prev.output === cur ? prev.source : cur;
    const trimmed = source.trim();
    for (const [re, fmt] of ATTR_RULES) {
      const m = trimmed.match(re);
      if (m) {
        const nextVal = fmt(...m);
        if (nextVal && nextVal !== cur) {
          rec[attrName] = { source, output: nextVal };
          trackedAttrs.set(el, rec);
          el.setAttribute(attrName, nextVal);
        }
        return;
      }
    }
  }

  function localizePluginDetailHeading(el) {
    if (!el || (typeof el.closest === 'function' && el.closest(DETAIL_EXCLUDED_SELECTOR))) return false;
    if (Array.from(el.childNodes || []).some((n) => n.nodeType !== Node.TEXT_NODE)) return false;
    const parts = getParts(el);
    if (parts.length !== 1) return false;
    const norm = parts[0].source.trim().replace(/[\u2018\u2019]/g, "'");
    const zh = PLUGIN_DETAIL_HEADING_ZH[norm];
    if (typeof zh !== 'string') return false;
    const planned = new Map();
    planned.set(parts[0].node, { node: parts[0].node, source: parts[0].source, output: zh });
    return applyPlanned(el, planned);
  }

  function scanSubtree(root) {
    if (!root || root.nodeType !== Node.ELEMENT_NODE || !root.isConnected) return;
    if (root.matches?.(CONTAINER_SELECTOR)) localizeContainer(root, true);
    root.querySelectorAll?.(CONTAINER_SELECTOR).forEach((el) => {
      localizeContainer(el, true);
    });
    if (root.matches?.(DETAIL_HEADING_SELECTOR)) localizePluginDetailHeading(root);
    root.querySelectorAll?.(DETAIL_HEADING_SELECTOR).forEach((el) => {
      localizePluginDetailHeading(el);
    });
    if (root.matches?.(ATTR_SELECTOR)) {
      localizeAttr(root, 'aria-label', true);
      localizeAttr(root, 'title', true);
    }
    root.querySelectorAll?.(ATTR_SELECTOR).forEach((el) => {
      localizeAttr(el, 'aria-label', true);
      localizeAttr(el, 'title', true);
    });
  }

  function refresh(forceFull = true) {
    if (isApplying) return;
    isApplying = true;
    try {
      for (const container of trackedContainers.keys()) {
        if (!container.isConnected) trackedContainers.delete(container);
      }
      for (const el of trackedAttrs.keys()) {
        if (!el.isConnected) trackedAttrs.delete(el);
      }
      const language = document.documentElement.getAttribute('data-ag-lang');
      const isZh = Boolean(language && language !== 'en');
      if (!isZh) {
        dirtyRoots.clear();
        dirtyAttrTargets.clear();
        fullScanPending = false;
        restoreAll();
        return;
      }
      if (forceFull || fullScanPending) {
        dirtyRoots.clear();
        dirtyAttrTargets.clear();
        fullScanPending = false;
        document.querySelectorAll(CONTAINER_SELECTOR).forEach((el) => {
          localizeContainer(el, true);
        });
        document.querySelectorAll(DETAIL_HEADING_SELECTOR).forEach((el) => {
          localizePluginDetailHeading(el);
        });
        document.querySelectorAll(ATTR_SELECTOR).forEach((el) => {
          localizeAttr(el, 'aria-label', true);
          localizeAttr(el, 'title', true);
        });
        return;
      }

      if (dirtyRoots.size > 0) {
        const roots = [...dirtyRoots];
        const rootSet = new Set(roots);
        dirtyRoots.clear();
        for (const root of roots) {
          if (!root.isConnected) continue;
          let covered = false;
          for (let p = root.parentElement; p; p = p.parentElement) {
            if (rootSet.has(p)) {
              covered = true;
              break;
            }
          }
          if (!covered) scanSubtree(root);
        }
      }
      if (dirtyAttrTargets.size > 0) {
        const attrTargets = [...dirtyAttrTargets];
        dirtyAttrTargets.clear();
        for (const el of attrTargets) {
          if (!el.isConnected || isExcluded(el)) continue;
          localizeAttr(el, 'aria-label', true);
          localizeAttr(el, 'title', true);
        }
      }
    } finally {
      if (typeof observer?.takeRecords === 'function') observer.takeRecords();
      isApplying = false;
    }
  }

  function scheduleRefresh() {
    if (rafId !== null || timerId !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        refresh(false);
      });
    } else {
      timerId = setTimeout(() => {
        timerId = null;
        refresh(false);
      }, 0);
    }
  }

  const observer = new MutationObserver((records) => {
    if (isApplying) return;
    let hasWork = false;
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      if (rec.type === 'attributes') {
        if (rec.attributeName === 'data-ag-lang') {
          fullScanPending = true;
          hasWork = true;
          break;
        }
        const t = rec.target;
        if (t && t.nodeType === Node.ELEMENT_NODE && !isExcluded(t)) {
          dirtyAttrTargets.add(t);
          hasWork = true;
        }
        continue;
      }
      const base = rec.target?.nodeType === Node.TEXT_NODE ? rec.target.parentElement : rec.target;
      if (base && base.nodeType === Node.ELEMENT_NODE && !isConvStatusExcluded(base)) {
        if (rec.type === 'characterData') {
          dirtyRoots.add(base);
          hasWork = true;
        } else {
          for (let j = 0; j < rec.addedNodes.length; j++) {
            const n = rec.addedNodes[j];
            if (n.nodeType === Node.ELEMENT_NODE && !isConvStatusExcluded(n)) {
              dirtyRoots.add(n);
              hasWork = true;
            } else if (n.nodeType === Node.TEXT_NODE) {
              dirtyRoots.add(base);
              hasWork = true;
            }
          }
        }
      }
    }
    if (hasWork) scheduleRefresh();
  });

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-ag-lang', 'aria-label', 'title'],
    childList: true,
    subtree: true,
    characterData: true,
  });

  window[slot] = {
    localizeContainer,
    localizeAttr,
    refresh,
    dispose() {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      observer.disconnect();
      restoreAll();
    },
  };

  refresh();
  if (typeof ctx?.onCleanup === 'function') ctx.onCleanup(() => window[slot]?.dispose());
})(typeof ctx !== 'undefined' ? ctx : typeof boot !== 'undefined' ? boot : undefined);
// END Chuanban user supplement: split UI fragments and dynamic attribute prefix localization
