import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');
const DELETE_MODAL_SRC = readFileSync(
  join(REPO_ROOT, 'modules', 'i18n-supplement', 'delete-modal.js'),
  'utf8'
);
const UI_FRAGMENTS_SRC = readFileSync(
  join(REPO_ROOT, 'modules', 'i18n-supplement', 'ui-fragments.js'),
  'utf8'
);
const OVERRIDE_DICT_RAW = readFileSync(
  join(REPO_ROOT, 'theme-patch', 'user', 'i18n.override.json'),
  'utf8'
);

function createMockDom(initialLang = 'zh-CN', scriptSrc = DELETE_MODAL_SRC, apiSlot = '__agUserDeleteModalLocalization') {
  const NodeConsts = { TEXT_NODE: 3, ELEMENT_NODE: 1 };

  class MockText {
    constructor(data) {
      this.nodeType = NodeConsts.TEXT_NODE;
      this.data = data;
      this.parentNode = null;
      this.parentElement = null;
    }
    get previousSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
        ? this.parentNode.childNodes[idx + 1]
        : null;
    }
    get textContent() {
      return this.data;
    }
  }

  class MockElement {
    constructor(tagName, attrs = {}) {
      this.nodeType = NodeConsts.ELEMENT_NODE;
      this.tagName = tagName.toUpperCase();
      this.attrs = { ...attrs };
      this.childNodes = [];
      this.parentNode = null;
      this.parentElement = null;
      this.isConnected = true;
    }
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    }
    setAttribute(name, val) {
      this.attrs[name] = String(val);
    }
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name);
    }
    append(...items) {
      for (const item of items) {
        const node = typeof item === 'string' ? new MockText(item) : item;
        node.parentNode = this;
        node.parentElement = this;
        this.childNodes.push(node);
      }
      return this;
    }
    get textContent() {
      return this.childNodes.map((c) => c.textContent).join('');
    }
    matches(selector) {
      const sels = selector.split(',').map((s) => s.trim());
      return sels.some((s) => {
        if (s === 'pre' || s === 'code' || s === 'textarea' || s === 'input') return this.tagName === s.toUpperCase();
        if (s === '.monaco-editor') return (this.attrs.class || '').split(/\s+/).includes('monaco-editor');
        if (s === '[data-markdown-root]') return this.hasAttribute('data-markdown-root');
        if (s === '[data-testid="conversation-view"]') return this.getAttribute('data-testid') === 'conversation-view';
        if (s === '[contenteditable="true"]') return this.getAttribute('contenteditable') === 'true';
        if (s === '[role="dialog"]') return this.getAttribute('role') === 'dialog';
        if (s === '[role="alertdialog"]') return this.getAttribute('role') === 'alertdialog';
        const attrMatch = s.match(/^\[([a-z0-9-]+)="([^"]+)"\]$/i);
        if (attrMatch) return this.getAttribute(attrMatch[1]) === attrMatch[2];
        if (s === 'div.fixed') return this.tagName === 'DIV' && (this.attrs.class || '').includes('fixed');
        if (s === '[aria-label]') return this.hasAttribute('aria-label');
        if (s === '[title]') return this.hasAttribute('title');
        if (s === '[role="dialog"] p') return this.tagName === 'P' && this.closest('[role="dialog"]') !== null;
        return this.tagName === s.toUpperCase();
      });
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const sels = selector.split(',').map((s) => s.trim());
      const walk = (node) => {
        for (const child of node.childNodes) {
          if (child.nodeType === NodeConsts.ELEMENT_NODE) {
            if (sels.some((s) => child.matches(s))) {
              out.push(child);
            }
            walk(child);
          }
        }
      };
      walk(this);
      return out;
    }
  }

  const rootEl = new MockElement('html', { 'data-ag-lang': initialLang });
  const bodyEl = new MockElement('body');
  rootEl.append(bodyEl);

  const windowObj = {
    location: { protocol: 'vscode-file:' },
  };
  windowObj.top = windowObj;

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
    }
    observe() {}
    disconnect() {}
  }

  const context = {
    window: windowObj,
    document: {
      documentElement: rootEl,
      querySelectorAll: (sel) => rootEl.querySelectorAll(sel),
    },
    Node: NodeConsts,
    MutationObserver: MockMutationObserver,
    setTimeout,
    clearTimeout,
    boot: undefined,
    ctx: undefined,
  };
  vm.createContext(context);
  vm.runInContext(scriptSrc, context);

  return {
    rootEl,
    bodyEl,
    MockElement,
    MockText,
    api: windowObj[apiSlot],
  };
}

test('localizes split-node Delete Project confirmation and warning lines', () => {
  const { bodyEl, MockElement, api } = createMockDom('zh-CN');
  const dialog = new MockElement('div', { role: 'dialog' });

  const p1 = new MockElement('p');
  const boldName = new MockElement('span').append('ooo');
  p1.append('Are you sure you want to delete ', 'project ', boldName, '?');

  const p2 = new MockElement('p');
  const boldCount = new MockElement('span').append('1 个进行中的对话');
  p2.append('This will permanently delete ', boldCount, ' within it.');

  dialog.append(p1, p2);
  bodyEl.append(dialog);
  api.refresh();

  assert.equal(p1.textContent, '确定要删除项目 ooo？');
  assert.equal(p2.textContent, '这将永久删除其中的 1 个进行中的对话。');
});

test('localizes partially translated line 1 (after runtime.js dict pass) and workspace variant', () => {
  const { bodyEl, MockElement, api } = createMockDom('zh-CN');
  const dialog = new MockElement('div', { role: 'dialog' });

  const pProject = new MockElement('p');
  pProject.append('确定要删除 ', 'project ', new MockElement('span').append('ooo'), '?');

  const pWorkspace = new MockElement('p');
  pWorkspace.append('Are you sure you want to delete ', 'workspace ', new MockElement('span').append('demo'), '?');

  dialog.append(pProject, pWorkspace);
  bodyEl.append(dialog);
  api.refresh();

  assert.equal(pProject.textContent, '确定要删除项目 ooo？');
  assert.equal(pWorkspace.textContent, '确定要删除工作区 demo？');
});

test('localizes split-node warning with "and" and single-node fallback', () => {
  const { bodyEl, MockElement, api } = createMockDom('zh-CN');
  const dialog = new MockElement('div', { role: 'dialog' });

  const pSplitAnd = new MockElement('p');
  pSplitAnd.append(
    'This will permanently delete ',
    new MockElement('span').append('1 个进行中的对话'),
    ' and ',
    new MockElement('span').append('2 个已归档对话'),
    ' within it.'
  );

  const pSingle = new MockElement('p');
  pSingle.append('This will permanently delete 3 active conversations within it.');

  dialog.append(pSplitAnd, pSingle);
  bodyEl.append(dialog);
  api.refresh();

  assert.equal(pSplitAnd.textContent, '这将永久删除其中的 1 个进行中的对话 和 2 个已归档对话。');
  assert.equal(pSingle.textContent, '这将永久删除其中的 3 个进行中的对话。');
});

test('restores original English text when switching to en and leaves unrelated paragraphs untouched', () => {
  const { rootEl, bodyEl, MockElement, api } = createMockDom('zh-CN');
  const dialog = new MockElement('div', { role: 'dialog' });

  const p1 = new MockElement('p');
  p1.append('Are you sure you want to delete ', 'project ', new MockElement('span').append('ooo'), '?');
  const p2 = new MockElement('p');
  p2.append('This will permanently delete ', new MockElement('span').append('1 个进行中的对话'), ' within it.');
  const pOther = new MockElement('p');
  pOther.append('Open ', 'project', ' settings');

  dialog.append(p1, p2, pOther);
  bodyEl.append(dialog);
  api.refresh();

  assert.equal(p1.textContent, '确定要删除项目 ooo？');
  assert.equal(p2.textContent, '这将永久删除其中的 1 个进行中的对话。');
  assert.equal(pOther.textContent, 'Open project settings');

  rootEl.setAttribute('data-ag-lang', 'en');
  api.refresh();

  assert.equal(p1.textContent, 'Are you sure you want to delete project ooo?');
  assert.equal(p2.textContent, 'This will permanently delete 1 个进行中的对话 within it.');
  assert.equal(pOther.textContent, 'Open project settings');
});

test('ui-fragments normalizes partially translated Asking N 个问题', () => {
  const { bodyEl, MockElement, api } = createMockDom(
    'zh-CN',
    UI_FRAGMENTS_SRC,
    '__agUserUiFragmentsLocalization'
  );
  const conv = new MockElement('div', { 'data-testid': 'conversation-view' });
  const s1 = new MockElement('span').append('Asking 1 个问题');
  const s2 = new MockElement('span').append('Asking 2 questions');
  conv.append(s1, s2);
  bodyEl.append(conv);
  api.refresh();
  assert.equal(s1.textContent, '正在提问（1 项）');
  assert.equal(s2.textContent, '正在提问（2 项）');
});

test('i18n.override.json is valid UTF-8 without BOM and includes key newly covered UI strings', () => {
  assert.equal(OVERRIDE_DICT_RAW.charCodeAt(0) === 0xfeff, false);
  const parsed = JSON.parse(OVERRIDE_DICT_RAW);
  for (const key of [
    'Approve & run',
    'Verifying action…',
    '+ Add Hook',
    'Streamed browser viewport',
    'Use enterprise SSO',
    'Loading Remote Control QR code…',
  ]) {
    assert.equal(typeof parsed[key], 'string');
    assert.ok(parsed[key].length > 0);
  }
});

test('ui-fragments localizes split sentences, inline counters, and dynamic aria-label/title prefixes', () => {
  const { rootEl, bodyEl, MockElement, api } = createMockDom(
    'zh-CN',
    UI_FRAGMENTS_SRC,
    '__agUserUiFragmentsLocalization'
  );

  const pDel = new MockElement('div').append(
    'Are you sure you want to delete ',
    new MockElement('strong').append('my-hook'),
    '? This action cannot be undone.'
  );
  const pCredits = new MockElement('p').append(
    'This will restore your ',
    new MockElement('strong').append('Claude'),
    ' back to 100% using your ',
    new MockElement('strong').append('100 AI Credits'),
    ' (',
    new MockElement('span').append('10%'),
    '). You will have ',
    new MockElement('strong').append('900'),
    ' remaining afterwards.'
  );
  const pPlugin = new MockElement('span').append(
    'Signed in as ',
    new MockElement('strong').append('alice@example.com'),
    '. To use another account, add it in the ',
    new MockElement('a').append('Plugins Manager'),
    ' and make it the default.'
  );
  const pAuto = new MockElement('span').append(
    'This ',
    new MockElement('strong').append('project'),
    ' is managed by the ',
    new MockElement('strong').append('nightly'),
    ' automation and can only be deleted by deleting that automation.'
  );
  const btnMore = new MockElement('button').append('Show ', new MockElement('span').append('5'), ' more...');
  const spanSel = new MockElement('span').append(new MockElement('span').append('3'), ' selected');
  const btnComment = new MockElement('button', {
    'aria-label': 'Edit comment: line 12',
    title: 'Fix with Agent: lint error',
  });
  const codeBlock = new MockElement('code').append('Show ', new MockElement('span').append('2'), ' more...');

  bodyEl.append(pDel, pCredits, pPlugin, pAuto, btnMore, spanSel, btnComment, codeBlock);
  api.refresh();

  assert.equal(pDel.textContent, '确定要删除 my-hook 吗？此操作无法撤销。');
  assert.equal(
    pCredits.textContent,
    '这将把你的 Claude 恢复至 100%，消耗你的 100 AI Credits (10%）。操作后你将剩余 900。'
  );
  assert.equal(
    pPlugin.textContent,
    '当前登录账号：alice@example.com。如需使用其他账号，请在 Plugins Manager 中添加并将其设为默认。'
  );
  assert.equal(pAuto.textContent, '此 project 由 nightly 自动化托管，只能通过删除该自动化来移除。');
  assert.equal(btnMore.textContent, '再显示 5 项…');
  assert.equal(spanSel.textContent, '3 项已选');
  assert.equal(btnComment.getAttribute('aria-label'), '编辑评论：line 12');
  assert.equal(btnComment.getAttribute('title'), '使用 Agent 修复：lint error');
  assert.equal(codeBlock.textContent, 'Show 2 more...');

  rootEl.setAttribute('data-ag-lang', 'en');
  api.refresh();

  assert.equal(pDel.textContent, 'Are you sure you want to delete my-hook? This action cannot be undone.');
  assert.equal(btnMore.textContent, 'Show 5 more...');
  assert.equal(btnComment.getAttribute('aria-label'), 'Edit comment: line 12');
  assert.equal(btnComment.getAttribute('title'), 'Fix with Agent: lint error');
});

test('i18n.override.json covers newly added marketplace shelf and plugin descriptions', () => {
  const parsed = JSON.parse(OVERRIDE_DICT_RAW);
  for (const key of [
    'Agent skills, databases, and interactive viewers for scientific research.',
    'Create and edit images with Kling Image 4.0, generate Kling 4.0 and Flash videos with supported HDR settings, reuse Elements, and track tasks.',
    'Search, synthesize, and review scientific literature, clinical trials, and preprints.',
    'Antigravity for science highlights, and an overview of the main science plugins.',
    'Build applications and shell workflows with the Gemini Interactions API, Decisions API, Live API, Genie 4 interactive worlds, and Gemini API CLI, including text, image, video, speech, and music generation, managed agents, and real-time multimodal streaming.',
  ]) {
    assert.equal(typeof parsed[key], 'string');
    assert.ok(parsed[key].length > 0);
  }
});

test('ui-fragments localizes plugin detail fixed headings outside conversation-view and restores on en', () => {
  const { rootEl, bodyEl, MockElement, api } = createMockDom(
    'zh-CN',
    UI_FRAGMENTS_SRC,
    '__agUserUiFragmentsLocalization'
  );

  const detailMd = new MockElement('div', { 'data-markdown-root': '' });
  const h2 = new MockElement('h2').append("What's included");
  const h3a = new MockElement('h3').append('Skills');
  const th1 = new MockElement('th').append('Skill');
  const th2 = new MockElement('th').append('Description');
  const h3b = new MockElement('h3').append('MCP server');
  detailMd.append(h2, h3a, th1, th2, h3b);

  const convView = new MockElement('div', { 'data-testid': 'conversation-view' });
  const convMd = new MockElement('div', { 'data-markdown-root': '' });
  const convH2 = new MockElement('h2').append("What's included");
  const convH3 = new MockElement('h3').append('Skills');
  convMd.append(convH2, convH3);
  convView.append(convMd);

  bodyEl.append(detailMd, convView);
  api.refresh();

  assert.equal(h2.textContent, '包含内容');
  assert.equal(h3a.textContent, '技能');
  assert.equal(th1.textContent, '技能');
  assert.equal(th2.textContent, '描述');
  assert.equal(h3b.textContent, 'MCP 服务器');
  assert.equal(convH2.textContent, "What's included");
  assert.equal(convH3.textContent, 'Skills');

  rootEl.setAttribute('data-ag-lang', 'en');
  api.refresh();

  assert.equal(h2.textContent, "What's included");
  assert.equal(h3a.textContent, 'Skills');
  assert.equal(th1.textContent, 'Skill');
  assert.equal(th2.textContent, 'Description');
  assert.equal(h3b.textContent, 'MCP server');
});

test('ui-fragments localizes runtime-concatenated sentences and uses verified official terminology', () => {
  const parsed = JSON.parse(OVERRIDE_DICT_RAW);
  assert.equal(parsed['Workforce Identity Federation URL'], '员工身份联合 URL');
  assert.equal(
    parsed['Create a real-time voice agent using the Gemini Live API and non-blocking function calling'],
    '使用 Gemini Live API 与异步函数调用（非阻塞）创建实时语音智能体'
  );

  const { rootEl, bodyEl, MockElement, api } = createMockDom(
    'zh-CN',
    UI_FRAGMENTS_SRC,
    '__agUserUiFragmentsLocalization'
  );

  const pEnv = new MockElement('p').append(
    'Configure global network secrets and environment variables for your remote environments.'
  );
  const pSandbox1 = new MockElement('p').append(
    "Auto needs the terminal sandbox, which isn't available on this host."
  );
  const pSandbox2 = new MockElement('p').append(
    "Auto and Ask need the terminal sandbox, which isn't available on this host."
  );
  const pQuota = new MockElement('p').append('Your quota for Claude resets at 5:00 PM.');

  bodyEl.append(pEnv, pSandbox1, pSandbox2, pQuota);
  api.refresh();

  assert.equal(pEnv.textContent, '为你的远程环境配置全局网络密钥和环境变量。');
  assert.equal(pSandbox1.textContent, '自动模式需要终端沙箱，但当前主机不支持此功能。');
  assert.equal(pSandbox2.textContent, '自动模式和询问模式需要终端沙箱，但当前主机不支持此功能。');
  assert.equal(pQuota.textContent, '你的 Claude 配额将于 5:00 PM 重置。');

  rootEl.setAttribute('data-ag-lang', 'en');
  api.refresh();

  assert.equal(pEnv.textContent, 'Configure global network secrets and environment variables for your remote environments.');
  assert.equal(pSandbox1.textContent, "Auto needs the terminal sandbox, which isn't available on this host.");
});

test('ui-fragments handles array-like NodeList childNodes without .some() on plugin detail headings', () => {
  const { bodyEl, MockElement, api } = createMockDom(
    'zh-CN',
    UI_FRAGMENTS_SRC,
    '__agUserUiFragmentsLocalization'
  );
  const h2 = new MockElement('h2').append("What's included");
  const rawNodes = h2.childNodes;
  Object.defineProperty(h2, 'childNodes', {
    value: {
      length: rawNodes.length,
      0: rawNodes[0],
      [Symbol.iterator]: function* () { for (let i = 0; i < this.length; i++) yield this[i]; },
    },
  });
  bodyEl.append(h2);
  assert.doesNotThrow(() => api.refresh());
  assert.equal(rawNodes[0].data ?? rawNodes[0].nodeValue ?? rawNodes[0].textContent, '包含内容');
});

test('i18n.override.json fixes inaccurate terms and covers 2.42.0 model-unavailable and plugin descriptions', () => {
  const dict = JSON.parse(OVERRIDE_DICT_RAW);

  assert.equal(dict['Stage'], '暂存');
  assert.equal(dict['System'], '系统');
  assert.equal(dict['Last'], '上次');
  assert.equal(dict['Latest'], '最新');
  assert.equal(dict['Background'], '背景');
  assert.equal(dict['Tab Speed'], 'Tab 补全速度');
  assert.equal(dict['Show Plugins'], '显示插件');
  assert.equal(dict['Sign in'], '登录');
  assert.equal(dict['Back to Home'], '返回首页');
  assert.equal(dict['Your 5-hour usage limit has been reached.'], '已达到 5 小时用量上限。');
  assert.equal(dict['Hooks'], 'Hooks');
  assert.equal(
    dict['Configure your interface layout, chat input, application behavior, and workspace defaults.'],
    '配置界面布局、聊天输入、应用行为与工作区默认设置。'
  );
  assert.equal(
    dict['Control what the agent can access and run without asking for approval.'],
    '控制 Agent 在无需询问批准时可访问和执行的内容。'
  );
  assert.equal(dict['Open the Swarm UI'], '打开 Swarm 界面');
  assert.equal(dict['Pull requests'], 'Pull Requests');
  assert.equal(dict['Model unavailable'], '模型不可用');
  assert.equal(dict['Models unavailable'], '模型不可用');
  assert.equal(dict['Model unavailable, retrying'], '模型暂不可用，正在重试');
  assert.equal(dict['Out of quota'], '配额已用尽');
  assert.equal(dict['Rate limited'], '请求频率受限');

  // Verify newly added official, partner, and installed plugin descriptions exist
  const values = Object.values(dict);
  for (const snippet of [
    '参数化零件',
    '机器人插件套件',
    'Obsidian CLI',
    'Firecrawl MCP',
    'Google Flow (flow.google.com)',
    'DOCX/XLSX/PPTX',
  ]) {
    assert.ok(values.some((v) => typeof v === 'string' && v.includes(snippet)), `missing translated plugin snippet: ${snippet}`);
  }
});

test('ui-fragments localizes 2.42.0 model unavailable alerts, quota resets, and plan aria-labels without touching user/markdown content', () => {
  const { rootEl, bodyEl, MockElement, api } = createMockDom(
    'zh-CN',
    UI_FRAGMENTS_SRC,
    '__agUserUiFragmentsLocalization'
  );

  const convView = new MockElement('div', { 'data-testid': 'conversation-view' });
  const alertBox = new MockElement('div', { role: 'alert' });
  const pRetry = new MockElement('p').append('Model unavailable, retrying in 5s (attempt 1/3)');
  const pQuota = new MockElement('p').append('Your quota for Gemini 3.1 Pro has been reached. Switch to another available model to continue.');
  const pOut = new MockElement('span').append('Out of quota · resets in 2h');
  alertBox.append(pRetry, pQuota, pOut);

  const userMsg = new MockElement('div', { 'data-testid': 'user-message-content' });
  const userP = new MockElement('p').append('Model unavailable, retrying in 5s (attempt 1/3)');
  userMsg.append(userP);

  const mdRoot = new MockElement('div', { 'data-markdown-root': 'true' });
  const mdP = new MockElement('p').append('Out of quota · resets in 2h');
  mdRoot.append(mdP);

  const planOl = new MockElement('ol', { 'aria-label': 'Plan, 2 of 3 steps done' });
  convView.append(alertBox, userMsg, mdRoot);
  bodyEl.append(convView, planOl);

  api.refresh();
  assert.equal(pRetry.textContent, '模型暂不可用，将在 5 秒后重试（第 1/3 次）');
  assert.equal(pQuota.textContent, '你的 Gemini 3.1 Pro 配额已用尽，请切换至其他可用模型继续。');
  assert.equal(pOut.textContent, '配额已用尽 · 将于 2h 后重置');
  assert.equal(planOl.getAttribute('aria-label'), '计划，已完成 2/3 步');
  assert.equal(userP.textContent, 'Model unavailable, retrying in 5s (attempt 1/3)');
  assert.equal(mdP.textContent, 'Out of quota · resets in 2h');

  rootEl.setAttribute('data-ag-lang', 'en');
  api.refresh();
  assert.equal(pRetry.textContent, 'Model unavailable, retrying in 5s (attempt 1/3)');
  assert.equal(pQuota.textContent, 'Your quota for Gemini 3.1 Pro has been reached. Switch to another available model to continue.');
  assert.equal(pOut.textContent, 'Out of quota · resets in 2h');
  assert.equal(planOl.getAttribute('aria-label'), 'Plan, 2 of 3 steps done');
});

test('Antigravity 2.43.0 static dictionary and dynamic ui-fragments cover marketplaces, memory, response language, telemetry, and quota countdowns', () => {
  const dict = JSON.parse(OVERRIDE_DICT_RAW);
  assert.equal(dict['Marketplaces'], '插件市场');
  assert.equal(dict['Response Language'], '回复语言');
  assert.equal(dict['Memory'], '记忆');
  assert.equal(dict['Import from another AI app'], '从其他 AI 应用导入');
  assert.equal(dict['Remote Computer Permissions'], '远程电脑权限');
  assert.equal(dict['Daily Limit Remaining'], '每日剩余限额');
  assert.equal(
    dict['Telemetry is turned off on this device because a Workspace, enterprise, or policy-restricted account has been used here.'],
    '由于此设备曾使用过 Workspace、企业或受策略限制的账号，遥测功能已自动关闭。'
  );

  const { rootEl, bodyEl, MockElement, api } = createMockDom(
    'zh-CN',
    UI_FRAGMENTS_SRC,
    '__agUserUiFragmentsLocalization'
  );
  const pPlug = new MockElement('span').append('Plugin: android-cli-plugin');
  const pCount = new MockElement('span').append('Plugins (12)');
  const pLimit5h = new MockElement('p').append('You have used some of your 5-hour limit, it will fully refresh in 3h.');
  const pDaily = new MockElement('p').append('Your daily limit refreshes in 6h.');
  const wsBtn = new MockElement('button', { 'aria-label': 'Select workspace, current: anti-pro-max' });
  bodyEl.append(pPlug, pCount, pLimit5h, pDaily, wsBtn);

  api.refresh();
  assert.equal(pPlug.textContent, '插件：android-cli-plugin');
  assert.equal(pCount.textContent, '插件 (12)');
  assert.equal(pLimit5h.textContent, '你已使用部分 5 小时限额，将在 3h 后完全刷新。');
  assert.equal(pDaily.textContent, '你的每日限额将在 6h 后刷新。');
  assert.equal(wsBtn.getAttribute('aria-label'), '选择工作区，当前：anti-pro-max');

  rootEl.setAttribute('data-ag-lang', 'en');
  api.refresh();
  assert.equal(pPlug.textContent, 'Plugin: android-cli-plugin');
  assert.equal(pCount.textContent, 'Plugins (12)');
  assert.equal(pLimit5h.textContent, 'You have used some of your 5-hour limit, it will fully refresh in 3h.');
  assert.equal(wsBtn.getAttribute('aria-label'), 'Select workspace, current: anti-pro-max');
});

test('ui-fragments localizes whitelisted conversation status labels without touching markdown or code', () => {
  const { rootEl, bodyEl, MockElement, api } = createMockDom(
    'zh-CN',
    UI_FRAGMENTS_SRC,
    '__agUserUiFragmentsLocalization'
  );
  const convView = new MockElement('div', { 'data-testid': 'conversation-view' });
  const sAsking = new MockElement('span').append('Asking 1 question');
  const sCount = new MockElement('span').append('1 question');
  const sPrep = new MockElement('div').append('Preparing tool calls (2)');
  const sSkip = new MockElement('div').append('Skipped killing 排查脚本');
  const sDone = new MockElement('span').append('排查脚本 finished');
  const mdRoot = new MockElement('div', { 'data-markdown-root': 'true' });
  const mdSpan = new MockElement('span').append('Asking 1 question');
  const codeEl = new MockElement('code').append('Preparing tool calls (2)');
  mdRoot.append(mdSpan, codeEl);
  convView.append(sAsking, sCount, sPrep, sSkip, sDone, mdRoot);
  bodyEl.append(convView);

  api.refresh();
  assert.equal(sAsking.textContent, '正在提问（1 项）');
  assert.equal(sCount.textContent, '1 个问题');
  assert.equal(sPrep.textContent, '正在准备工具调用（2）');
  assert.equal(sSkip.textContent, '已跳过终止 排查脚本');
  assert.equal(sDone.textContent, '排查脚本 已完成');
  assert.equal(mdSpan.textContent, 'Asking 1 question');
  assert.equal(codeEl.textContent, 'Preparing tool calls (2)');

  rootEl.setAttribute('data-ag-lang', 'en');
  api.refresh();
  assert.equal(sAsking.textContent, 'Asking 1 question');
  assert.equal(sPrep.textContent, 'Preparing tool calls (2)');
  assert.equal(sSkip.textContent, 'Skipped killing 排查脚本');
  assert.equal(sDone.textContent, '排查脚本 finished');
});
