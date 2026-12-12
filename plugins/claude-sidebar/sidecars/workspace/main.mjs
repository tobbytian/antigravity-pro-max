// Antigravity Native Aux Pane Sidecar: Claude Desktop-style Workspace Sidebar
// Modules: Environment, Context, Connectors, Changes (Git + Commit), Servers (Localhost monitor & stop)
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const HTML_PATH = join(__dirname, 'index.html');
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Referrer-Policy': 'no-referrer',
};

const CONTEXT_SEGMENT_ORDER = [
  'messages',
  'mcpTools',
  'systemTools',
  'systemPrompt',
  'skills',
  'rules',
  'subagents',
  'plugins',
  'other',
];

const contextCache = new Map();
const MAX_CONTEXT_CACHE = 40;
const conversationActivityCache = new Map();
const goalSnapshots = new Map();

function resolveAppDataDir() {
  return join(homedir(), '.gemini', 'antigravity');
}

function resolveConfigDir() {
  return join(homedir(), '.gemini', 'config');
}

function resolveSidebarSettingsPath(customPath = '') {
  if (customPath) return customPath;
  if (process.env.CLAUDE_SIDEBAR_SETTINGS_PATH) return process.env.CLAUDE_SIDEBAR_SETTINGS_PATH;
  return join(resolveConfigDir(), 'plugins', 'claude-sidebar', 'settings.json');
}

function resolveThemeConfigPath(customPath = '') {
  if (customPath) return customPath;
  if (process.env.CLAUDE_SIDEBAR_THEME_CONFIG_PATH) return process.env.CLAUDE_SIDEBAR_THEME_CONFIG_PATH;
  return join(resolveAppDataDir(), 'theme-patch', 'user', 'config.json');
}

const DEFAULT_SIDEBAR_SETTINGS = {
  lang: 'auto',
  handoffLang: 'auto',
  terminal: 'auto',
  autoRefresh: true,
};

const VALID_LANGS = new Set(['auto', 'en', 'zh-CN']);
const VALID_TERMINALS = new Set(['auto', 'wt', 'pwsh', 'powershell']);

function readJsonSafe(filePath) {
  try {
    if (!filePath || !existsSync(filePath)) return null;
    return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function normalizeSidebarSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    lang: VALID_LANGS.has(src.lang) ? src.lang : DEFAULT_SIDEBAR_SETTINGS.lang,
    handoffLang: VALID_LANGS.has(src.handoffLang) ? src.handoffLang : DEFAULT_SIDEBAR_SETTINGS.handoffLang,
    terminal: VALID_TERMINALS.has(src.terminal) ? src.terminal : DEFAULT_SIDEBAR_SETTINGS.terminal,
    autoRefresh: typeof src.autoRefresh === 'boolean' ? src.autoRefresh : DEFAULT_SIDEBAR_SETTINGS.autoRefresh,
  };
}

function themeUiLanguage(theme) {
  if (!theme || theme.enabled === false) return null;
  const i18n = theme.modules?.i18n ?? theme.features?.i18n;
  if (theme.installedLocale === 'none' || i18n === false) return 'en';
  if (i18n === true || theme.installedLocale === 'zh-CN') return 'zh-CN';
  return theme.installedLocale === 'en' ? 'en' : null;
}

function readSettings(options = {}) {
  const settingsPath = resolveSidebarSettingsPath(options.settingsPath || '');
  const themePath = resolveThemeConfigPath(options.themeConfigPath || '');
  return {
    ok: true,
    sidebar: normalizeSidebarSettings(readJsonSafe(settingsPath)),
    hostLocale: themeUiLanguage(readJsonSafe(themePath)),
  };
}

function updateSettings(patch = {}, options = {}) {
  const settingsPath = resolveSidebarSettingsPath(options.settingsPath || '');
  const rawSidebar = readJsonSafe(settingsPath);
  const current = normalizeSidebarSettings(rawSidebar);
  const next = { ...current };
  const input = patch?.sidebar && typeof patch.sidebar === 'object' ? patch.sidebar : patch;
  if (VALID_LANGS.has(input?.handoffLang)) next.handoffLang = input.handoffLang;
  if (VALID_TERMINALS.has(input?.terminal)) next.terminal = input.terminal;
  if (typeof input?.autoRefresh === 'boolean') next.autoRefresh = input.autoRefresh;

  if (Object.keys(next).some(key => next[key] !== current[key])) {
    mkdirSync(dirname(settingsPath), { recursive: true });
    writeFileSync(settingsPath, JSON.stringify({ ...rawSidebar, ...next }, null, 2) + '\n', 'utf8');
  }
  return readSettings(options);
}

function decodeFileUriToPath(uri) {
  const raw = String(uri || '').trim();
  if (!raw) return '';
  if (!raw.startsWith('file://')) return raw;
  try {
    let p = fileURLToPath(raw);
    if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(p)) {
      p = p.slice(1);
    }
    return p;
  } catch {
    let stripped = raw.replace(/^file:\/\//i, '');
    if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(stripped)) {
      stripped = stripped.slice(1);
    }
    try {
      return decodeURIComponent(stripped);
    } catch {
      return stripped;
    }
  }
}

async function callLanguageServer(method, body = {}, timeoutMs = 3500) {
  const addr = String(process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const csrf = String(process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (!addr || !csrf) {
    return { ok: false, reason: 'no_ls_env' };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${addr}/exa.language_server_pb.LanguageServerService/${method}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': csrf,
        'x-codeium-csrf-token': csrf,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, reason: err?.name === 'AbortError' ? 'timeout' : err?.message || 'fetch_failed' };
  } finally {
    clearTimeout(timer);
  }
}

function readGitBranchFast(workspacePath, fallback = '') {
  if (!workspacePath || !existsSync(workspacePath)) return fallback;
  try {
    let cur = resolve(workspacePath);
    for (let i = 0; i < 6; i += 1) {
      const gitEntry = join(cur, '.git');
      if (existsSync(gitEntry)) {
        let headPath = join(gitEntry, 'HEAD');
        const st = statSync(gitEntry);
        if (st.isFile()) {
          const ptr = readFileSync(gitEntry, 'utf8').trim();
          const m = ptr.match(/^gitdir:\s*(.+)$/i);
          if (m) {
            const target = isAbsolute(m[1]) ? m[1] : resolve(cur, m[1]);
            headPath = join(target, 'HEAD');
          }
        }
        if (existsSync(headPath)) {
          const head = readFileSync(headPath, 'utf8').trim();
          const refMatch = head.match(/^ref:\s*refs\/heads\/(.+)$/);
          if (refMatch) return refMatch[1].trim();
          if (head.length >= 7) return head.slice(0, 7);
        }
        break;
      }
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  } catch {
    // ignore
  }
  return fallback;
}

function classifyBreakdownGroupKey(grp) {
  const type = String(grp?.type || '').toUpperCase();
  const name = String(grp?.name || '').toLowerCase();
  if (type === 'TOKEN_TYPE_CHAT_MESSAGES' || type === '7' || /chat|message/.test(name)) return 'messages';
  if (type === 'TOKEN_TYPE_MCP_TOOLS' || type === '4' || /mcp/.test(name)) return 'mcpTools';
  if (type === 'TOKEN_TYPE_TOOLS' || type === '2' || name === 'tools') return 'systemTools';
  if (type === 'TOKEN_TYPE_SYSTEM_PROMPT' || type === '1' || /system\s*prompt/.test(name)) return 'systemPrompt';
  if (type === 'TOKEN_TYPE_SKILLS' || type === '6' || /skill/.test(name)) return 'skills';
  if (type === 'TOKEN_TYPE_RULES' || type === '5' || /rule|memory/.test(name)) return 'rules';
  if (type === 'TOKEN_TYPE_SUBAGENTS' || /subagent/.test(name)) return 'subagents';
  if (type === 'TOKEN_TYPE_PLUGINS' || type === '9' || /plugin/.test(name)) return 'plugins';
  return 'other';
}

function generatorValue(entry) {
  return entry?.chatModel || entry?.metadata?.value || entry;
}

function tokenCount(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || value === '') return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function updateCacheTotals(metadata, previous = [], offset = 0) {
  // Keep one cumulative checkpoint per entry so a re-read tail replaces its
  // previous contribution, including requests that were still in progress.
  const checkpoints = previous.slice(0, offset);
  let { readTokens, totalInput, hasCacheStats, lastReadTokens, lastTotalInput } =
    checkpoints.at(-1) || { readTokens: 0, totalInput: 0, hasCacheStats: false, lastReadTokens: 0, lastTotalInput: 0 };
  for (const entry of metadata) {
    const usage = generatorValue(entry)?.usage;
    const read = tokenCount(usage?.cacheReadTokens);
    const written = tokenCount(usage?.cacheWriteTokens);
    const turnRead = read || 0;
    const turnInput = (tokenCount(usage?.inputTokens) || 0) + turnRead + (written || 0);
    readTokens += turnRead;
    totalInput += turnInput;
    if (turnInput > 0 && (read !== null || written !== null)) {
      lastReadTokens = turnRead;
      lastTotalInput = turnInput;
    }
    hasCacheStats ||= read !== null || written !== null;
    checkpoints.push({ readTokens, totalInput, hasCacheStats, lastReadTokens, lastTotalInput });
  }
  return checkpoints;
}

const MODEL_SLUG_LABELS = {
  'gemini-pro-orchestrator': 'Orchestrator (Carbon)',
  'gemini-pro-orchestrator-neon': 'Orchestrator (Neon)',
  'gemini-pro-orchestrator-g1-pro': 'Orchestrator (Argon)',
  'gemini-pro-orchestrator-argon': 'Orchestrator (Argon)',
  'gemini-pro-orchestrator-carbon': 'Orchestrator (Carbon)',
  'gemini-flash-worker-agy': 'Gemini 4 Hydrogen (执行)',
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-4-hydrogen-low': 'Gemini 4 Hydrogen (Low)',
  'gemini-4-hydrogen-medium': 'Gemini 4 Hydrogen (Medium)',
  'gemini-4-hydrogen-high': 'Gemini 4 Hydrogen (High)',
  'gemini-4-hydrogen-xhigh': 'Gemini 4 Hydrogen (XHigh)',
  'gemini-4-argon': 'Gemini 4 Argon',
  'gemini-4-argon-low': 'Gemini 4 Argon (Low)',
  'gemini-4-argon-medium': 'Gemini 4 Argon (Medium)',
  'gemini-4-argon-high': 'Gemini 4 Argon (High)',
  'gemini-4-carbon': 'Gemini 4 Carbon',
  'gemini-4-carbon-low': 'Gemini 4 Carbon (Low)',
  'gemini-4-carbon-medium': 'Gemini 4 Carbon (Medium)',
  'gemini-4-carbon-high': 'Gemini 4 Carbon (High)',
  'gemini-4-neon': 'Gemini 4 Neon',
  'gemini-4-neon-low': 'Gemini 4 Neon (Low)',
  'gemini-4-neon-medium': 'Gemini 4 Neon (Medium)',
  'gemini-4-neon-high': 'Gemini 4 Neon (High)',
  'gemini-4-neon-xhigh': 'Gemini 4 Neon (XHigh)',
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-3.5-flash': 'Gemini 3.5 Flash',
  'gemini-3-pro': 'Gemini 3 Pro',
  'claude-sonnet-4-6': 'Claude Sonnet 4.6',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-opus-4-6': 'Claude Opus 4.6',
};

function formatModelLabel(rawDisplay, rawSlug = '') {
  const display = String(rawDisplay || '').trim();
  const slug = String(rawSlug || '').trim();
  const slugKey = slug.toLowerCase();
  if (slugKey && MODEL_SLUG_LABELS[slugKey]) return MODEL_SLUG_LABELS[slugKey];
  const displayKey = display.toLowerCase();
  if (displayKey && MODEL_SLUG_LABELS[displayKey]) return MODEL_SLUG_LABELS[displayKey];
  if (display) return display;
  if (slug) return slug;
  return '';
}

function isOrchestratorModelInfo(display, slug) {
  const s = `${display || ''} ${slug || ''}`.toLowerCase();
  return s.includes('orchestrator');
}

function isOrchestratorWorkerInfo(display, slug) {
  const s = `${display || ''} ${slug || ''}`.toLowerCase();
  return s.includes('flash-worker') || s.includes('worker-agy');
}

function extractContextBreakdown(gmList) {
  if (!Array.isArray(gmList) || gmList.length === 0) return null;
  let latestCw = null;
  let latestVal = null;
  let plannerModel = '';
  let executorModel = '';
  let plannerCalls = 0;
  let executorCalls = 0;

  for (let i = 0; i < gmList.length; i += 1) {
    const val = generatorValue(gmList[i]);
    if (!val || typeof val !== 'object') continue;
    const rawDisplay = val.modelDisplayName || '';
    const rawSlug = val.responseModel || val.model || '';
    const label = formatModelLabel(rawDisplay, rawSlug);
    if (isOrchestratorModelInfo(rawDisplay, rawSlug)) {
      plannerCalls += 1;
      if (label) plannerModel = label;
    } else if (isOrchestratorWorkerInfo(rawDisplay, rawSlug)) {
      executorCalls += 1;
      if (label) executorModel = label;
    }
  }

  const orchestratorActive = plannerCalls > 0 || executorCalls > 0;
  if (orchestratorActive && !executorModel) {
    // Check if a secondary non-orchestrator model was invoked as executor
    for (let i = gmList.length - 1; i >= 0; i -= 1) {
      const val = generatorValue(gmList[i]);
      if (!val || typeof val !== 'object') continue;
      const rawDisplay = val.modelDisplayName || '';
      const rawSlug = val.responseModel || val.model || '';
      if (!isOrchestratorModelInfo(rawDisplay, rawSlug) && (rawDisplay || rawSlug)) {
        executorModel = formatModelLabel(rawDisplay, rawSlug);
        executorCalls += 1;
        break;
      }
    }
  }

  for (let i = gmList.length - 1; i >= 0; i -= 1) {
    const val = generatorValue(gmList[i]);
    if (!val || typeof val !== 'object') continue;
    const cw = val.chatStartMetadata?.contextWindowMetadata;
    if (!latestCw && cw && (Number(cw.maxContextTokens || 0) > 0 || Number(cw.estimatedTokensUsed || 0) > 0 || cw.tokenBreakdown?.groups?.length)) {
      latestCw = cw;
      latestVal = val;
    }
    if (!latestVal && val.usage) latestVal = val;
    if (latestCw) break;
  }
  if (!latestCw && !latestVal) return null;

  const usage = latestVal?.usage || {};
  const usagePrompt =
    Number(usage.inputTokens || 0) + Number(usage.cacheReadTokens || 0) + Number(usage.cacheWriteTokens || 0);
  const usageOut = Number(usage.outputTokens || 0);
  const usageThink = Number(usage.thinkingOutputTokens || 0);
  const usageResp = Number(usage.responseOutputTokens || Math.max(0, usageOut - usageThink) || 0);
  const usageAfterCall = usagePrompt > 0 ? usagePrompt + usageResp : 0;
  const maxTokens = Number(latestCw?.maxContextTokens || 0) || 256000;
  const rawGroups = Array.isArray(latestCw?.tokenBreakdown?.groups) ? latestCw.tokenBreakdown.groups : [];

  const buckets = new Map();
  let groupSum = 0;
  for (const grp of rawGroups) {
    const tokens = Math.max(0, Number(grp?.numTokens || 0));
    if (tokens <= 0) continue;
    const key = classifyBreakdownGroupKey(grp);
    const cur = buckets.get(key) || { key, tokens: 0, childCount: 0 };
    cur.tokens += tokens;
    cur.childCount += Array.isArray(grp?.children) ? grp.children.length : 0;
    buckets.set(key, cur);
    groupSum += tokens;
  }

  const estimatedUsed = Number(latestCw?.estimatedTokensUsed || 0);
  const usedTokens = Math.max(estimatedUsed, groupSum, usageAfterCall);

  if (usedTokens > 0) {
    if (buckets.size === 0) {
      buckets.set('messages', { key: 'messages', tokens: usedTokens, childCount: 0 });
    } else if (usedTokens > groupSum) {
      const delta = usedTokens - groupSum;
      const msgCur = buckets.get('messages') || { key: 'messages', tokens: 0, childCount: 0 };
      msgCur.tokens += delta;
      buckets.set('messages', msgCur);
    }
  }

  const segments = [];
  for (const key of CONTEXT_SEGMENT_ORDER) {
    const item = buckets.get(key);
    if (!item || item.tokens <= 0) continue;
    segments.push({
      key: item.key,
      tokens: item.tokens,
      pct: maxTokens > 0 ? (item.tokens / maxTokens) * 100 : 0,
      childCount: item.childCount,
    });
  }

  const freeTokens = Math.max(0, maxTokens - usedTokens);
  const usedPct = maxTokens > 0 ? Math.min(100, (usedTokens / maxTokens) * 100) : 0;
  const latestLabel = formatModelLabel(latestVal?.modelDisplayName, latestVal?.responseModel || latestVal?.model);
  // In orchestrator mode, keep primary model name stable on planner model so UI doesn't flicker between planner & worker
  const primaryModelName = orchestratorActive ? (plannerModel || latestLabel) : latestLabel;

  return {
    available: usedTokens > 0 || maxTokens > 0,
    mode: orchestratorActive ? 'orchestrator' : 'single',
    modelName: primaryModelName,
    orchestrator: orchestratorActive ? {
      active: true,
      plannerModel: plannerModel || primaryModelName,
      executorModel: executorModel || '',
      plannerCalls,
      executorCalls,
    } : null,
    usedTokens,
    maxTokens,
    freeTokens,
    usedPct,
    segments,
  };
}

function formatConnectorName(rawId, installedMap) {
  const low = String(rawId || '').toLowerCase();
  if (installedMap.has(low)) return installedMap.get(low);
  for (const [slug, display] of installedMap.entries()) {
    if (low.startsWith(`${slug}_`) || low.startsWith(`${slug}-`)) {
      const suffix = rawId.slice(slug.length + 1);
      if (!suffix || suffix.toLowerCase() === slug) return display;
      return `${display} · ${suffix}`;
    }
  }
  return rawId
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function scanConnectors(states, configDir) {
  if (!Array.isArray(states)) return null;
  let pluginConfig = {};
  try {
    pluginConfig = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8').replace(/^\uFEFF/, '')).plugins || {};
  } catch {}

  const pluginLabels = new Map();
  const disabledPlugins = new Set();
  for (const [slug, settings] of Object.entries(pluginConfig)) {
    const key = slug.toLowerCase();
    if (settings?.enabled === false) disabledPlugins.add(key);
    try {
      const manifest = JSON.parse(readFileSync(join(configDir, 'plugins', slug, 'plugin.json'), 'utf8'));
      const name = String(manifest.name || slug).toLowerCase();
      const label = manifest.displayName || manifest.title || manifest.name || slug;
      pluginLabels.set(key, label);
      pluginLabels.set(name, label);
      if (settings?.enabled === false) disabledPlugins.add(name);
    } catch {}
  }

  const connectors = [];
  for (const server of states) {
    const spec = server?.spec;
    if (server?.status !== 'MCP_SERVER_STATUS_READY' || spec?.disabled || server.needsPluginSignIn) continue;
    const id = String(spec?.serverName || '').trim();
    if (!id) continue;
    const plugin = String(spec.pluginName || '').toLowerCase();
    const key = id.toLowerCase();
    if (disabledPlugins.has(plugin) || [...disabledPlugins].some(slug =>
      key === slug || key.startsWith(slug + '_'))) continue;
    const disabledTools = new Set(spec.disabledTools || []);
    const toolNames = [...new Set((server.tools || [])
      .map(tool => ({ name: String(tool?.originalName || tool?.name || '').trim(), tool }))
      .filter(({ name, tool }) => name && !disabledTools.has(name) && !disabledTools.has(tool.name))
      .map(({ name }) => name))];
    connectors.push({
      id,
      name: formatConnectorName(id, pluginLabels),
      toolCount: toolNames.length,
      tools: toolNames.slice(0, 60),
      status: 'connected',
    });
  }
  return connectors.sort((a, b) => b.toolCount - a.toolCount || a.name.localeCompare(b.name));
}

async function runGit(cwd, args, timeoutMs = 4000) {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (err) {
    return {
      ok: false,
      stdout: String(err?.stdout || ''),
      stderr: String(err?.stderr || err?.message || 'git failed'),
    };
  }
}

async function inspectGitChanges(workspacePath) {
  if (!workspacePath || !existsSync(workspacePath)) {
    return { isRepo: false, additions: 0, deletions: 0, files: [], branch: '' };
  }

  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel']);
  if (!rootRes.ok) {
    return { isRepo: false, additions: 0, deletions: 0, files: [], branch: '' };
  }
  const repoRoot = rootRes.stdout.trim() || workspacePath;

  const [branchRes, statusRes, unstagedRes, stagedRes, branchesRes, abRes, wtRes] = await Promise.all([
    runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']),
    runGit(repoRoot, ['status', '--porcelain=v1', '-uall']),
    runGit(repoRoot, ['diff', '--numstat']),
    runGit(repoRoot, ['diff', '--cached', '--numstat']),
    runGit(repoRoot, ['branch', '--format=%(refname:short)']),
    runGit(repoRoot, ['rev-list', '--left-right', '--count', '@{u}...HEAD']),
    runGit(repoRoot, ['worktree', 'list', '--porcelain']),
  ]);

  const branch = branchRes.ok ? branchRes.stdout.trim() : readGitBranchFast(repoRoot);
  const branches = branchesRes.ok
    ? branchesRes.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 40)
    : (branch ? [branch] : []);
  let behind = 0;
  let ahead = 0;
  if (abRes.ok && abRes.stdout.trim()) {
    const parts = abRes.stdout.trim().split(/\s+/);
    if (parts.length >= 2) {
      behind = Number(parts[0]) || 0;
      ahead = Number(parts[1]) || 0;
    }
  }
  const worktrees = [];
  if (wtRes.ok && wtRes.stdout) {
    let curWt = null;
    for (const line of wtRes.stdout.split(/\r?\n/)) {
      if (line.startsWith('worktree ')) {
        if (curWt) worktrees.push(curWt);
        curWt = { path: line.slice(9).trim(), branch: '' };
      } else if (curWt && line.startsWith('branch ')) {
        curWt.branch = line.slice(7).trim().replace(/^refs\/heads\//, '');
      }
    }
    if (curWt) worktrees.push(curWt);
  }
  const fileMap = new Map();

  const parseNumstat = (text, isStaged) => {
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const parts = line.split('\t');
      if (parts.length < 3) continue;
      const add = parts[0] === '-' ? 0 : Number(parts[0]) || 0;
      const del = parts[1] === '-' ? 0 : Number(parts[1]) || 0;
      const filePath = parts.slice(2).join('\t').trim();
      const cur = fileMap.get(filePath) || {
        path: filePath,
        status: 'M',
        additions: 0,
        deletions: 0,
        staged: false,
      };
      cur.additions += add;
      cur.deletions += del;
      if (isStaged) cur.staged = true;
      fileMap.set(filePath, cur);
    }
  };

  if (unstagedRes.ok) parseNumstat(unstagedRes.stdout, false);
  if (stagedRes.ok) parseNumstat(stagedRes.stdout, true);

  if (statusRes.ok) {
    for (const line of statusRes.stdout.split(/\r?\n/)) {
      if (line.length < 4) continue;
      const xy = line.slice(0, 2);
      let filePath = line.slice(3).trim();
      if (filePath.includes(' -> ')) {
        filePath = filePath.split(' -> ').pop().trim();
      }
      if (filePath.startsWith('"') && filePath.endsWith('"')) {
        filePath = filePath.slice(1, -1);
      }
      const cur = fileMap.get(filePath) || {
        path: filePath,
        status: 'M',
        additions: 0,
        deletions: 0,
        staged: false,
      };
      if (xy === '??') {
        cur.status = 'U';
        // Count lines of small untracked text files for accurate +N display
        try {
          const abs = join(repoRoot, filePath);
          const st = statSync(abs);
          if (st.isFile() && st.size <= 512 * 1024) {
            const content = readFileSync(abs, 'utf8');
            if (!content.includes('\0')) {
              const lines = content ? content.split(/\r?\n/).length : 0;
              cur.additions = lines;
            }
          }
        } catch {}
      } else {
        const code = xy[0] !== ' ' ? xy[0] : xy[1];
        cur.status = code || 'M';
        if (xy[0] !== ' ' && xy[0] !== '?') cur.staged = true;
      }
      fileMap.set(filePath, cur);
    }
  }

  let additions = 0;
  let deletions = 0;
  const files = Array.from(fileMap.values()).map((f) => {
    additions += f.additions;
    deletions += f.deletions;
    return {
      ...f,
      fullPath: join(repoRoot, f.path),
    };
  });

  files.sort((a, b) => (b.additions + b.deletions) - (a.additions + a.deletions) || a.path.localeCompare(b.path));

  return {
    isRepo: true,
    repoRoot,
    branch,
    branches,
    ahead,
    behind,
    worktrees: worktrees.slice(0, 12),
    additions,
    deletions,
    fileCount: files.length,
    files: files.slice(0, 80),
  };
}

async function stageGitFile({ workspacePath, filePath, staged = true }) {
  if (!workspacePath || !filePath) return { ok: false, error: '参数缺失' };
  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel']);
  if (!rootRes.ok) return { ok: false, error: '当前目录不是 Git 仓库' };
  const repoRoot = rootRes.stdout.trim() || workspacePath;
  const rel = isAbsolute(filePath) ? relative(repoRoot, filePath) : filePath;
  if (!rel || rel.startsWith('..')) return { ok: false, error: '文件不在当前仓库内' };
  const args = staged ? ['add', '--', rel] : ['reset', 'HEAD', '--', rel];
  const res = await runGit(repoRoot, args, 8000);
  return res.ok ? { ok: true } : { ok: false, error: res.stderr.trim() || 'Git 操作失败' };
}

async function revertGitFile({ workspacePath, filePath, untracked = false }) {
  if (!workspacePath || !filePath) return { ok: false, error: '参数缺失' };
  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel']);
  if (!rootRes.ok) return { ok: false, error: '当前目录不是 Git 仓库' };
  const repoRoot = rootRes.stdout.trim() || workspacePath;
  const abs = isAbsolute(filePath) ? resolve(filePath) : resolve(repoRoot, filePath);
  const rel = relative(repoRoot, abs);
  if (!rel || rel.startsWith('..')) return { ok: false, error: '文件不在当前仓库内' };
  if (untracked) {
    try {
      if (existsSync(abs) && statSync(abs).isFile()) unlinkSync(abs);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || '删除未跟踪文件失败' };
    }
  }
  await runGit(repoRoot, ['reset', 'HEAD', '--', rel], 5000);
  const res = await runGit(repoRoot, ['checkout', '--', rel], 8000);
  return res.ok ? { ok: true } : { ok: false, error: res.stderr.trim() || '撤销修改失败' };
}

async function checkoutGitBranch({ workspacePath, branch }) {
  const b = String(branch || '').trim();
  if (!workspacePath || !b || /^[-]/.test(b)) return { ok: false, error: '无效分支名' };
  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel']);
  if (!rootRes.ok) return { ok: false, error: '当前目录不是 Git 仓库' };
  const repoRoot = rootRes.stdout.trim() || workspacePath;
  const res = await runGit(repoRoot, ['checkout', b], 10000);
  return res.ok ? { ok: true, branch: b } : { ok: false, error: res.stderr.trim() || '切换分支失败' };
}

const CHECKPOINT_REF_PREFIX = 'refs/anti-checkpoints/';

function sanitizeCheckpointRef(ref) {
  const r = String(ref || '').trim();
  if (!r.startsWith(CHECKPOINT_REF_PREFIX)) return '';
  const suffix = r.slice(CHECKPOINT_REF_PREFIX.length);
  if (!suffix || !/^[a-zA-Z0-9._/-]+$/.test(suffix) || suffix.includes('..')) return '';
  return r;
}

async function listGitCheckpoints({ workspacePath, limit = 15 } = {}) {
  if (!workspacePath) return { ok: false, error: '参数缺失', checkpoints: [] };
  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel']);
  if (!rootRes.ok) return { ok: false, error: '当前目录不是 Git 仓库', isRepo: false, checkpoints: [] };
  const repoRoot = rootRes.stdout.trim() || workspacePath;
  const maxCount = Math.max(1, Math.min(50, Number(limit) || 15));
  const res = await runGit(repoRoot, [
    'for-each-ref',
    '--sort=-committerdate',
    `--count=${maxCount}`,
    '--format=%(refname)%09%(objectname:short)%09%(committerdate:unix)%09%(contents:subject)',
    'refs/anti-checkpoints',
  ], 5000);
  if (!res.ok) return { ok: false, error: res.stderr.trim() || '读取检查点失败', isRepo: true, checkpoints: [] };
  const checkpoints = res.stdout
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(line => {
      const [ref = '', shortHash = '', unixStr = '', ...msgParts] = line.split('\t');
      const unixSec = Number(unixStr) || 0;
      const rawMsg = msgParts.join('\t').trim();
      const message = rawMsg.replace(/^(?:On\s+[^:]+:\s*)?checkpoint:\s*/i, '').trim() || shortHash;
      return {
        ref,
        id: ref.slice(CHECKPOINT_REF_PREFIX.length),
        shortHash,
        timestamp: unixSec > 0 ? new Date(unixSec * 1000).toISOString() : '',
        unixSec,
        message,
      };
    })
    .filter(cp => cp.ref.startsWith(CHECKPOINT_REF_PREFIX));
  return { ok: true, isRepo: true, checkpoints };
}

async function createGitCheckpoint({ workspacePath, message = '' } = {}) {
  if (!workspacePath) return { ok: false, error: '参数缺失' };
  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel']);
  if (!rootRes.ok) return { ok: false, error: '当前目录不是 Git 仓库' };
  const repoRoot = rootRes.stdout.trim() || workspacePath;

  const headRes = await runGit(repoRoot, ['rev-parse', '--verify', 'HEAD']);
  if (!headRes.ok) return { ok: false, error: '仓库尚无提交记录，无法创建检查点' };

  const cleanMsg = String(message || '').replace(/[\r\n]+/g, ' ').trim();
  const label = cleanMsg || `Snapshot ${new Date().toISOString().replace('T', ' ').slice(0, 19)}`;
  const stashRes = await runGit(repoRoot, ['stash', 'create', `checkpoint: ${label}`], 10000);
  if (!stashRes.ok) return { ok: false, error: stashRes.stderr.trim() || '创建快照失败' };

  let sha = stashRes.stdout.trim();
  let fromHead = false;
  if (!sha) {
    sha = headRes.stdout.trim();
    fromHead = true;
  }

  const ref = `${CHECKPOINT_REF_PREFIX}cp-${Date.now()}`;
  const updateRes = await runGit(repoRoot, ['update-ref', ref, sha, '-m', `checkpoint: ${label}`], 5000);
  if (!updateRes.ok) return { ok: false, error: updateRes.stderr.trim() || '保存检查点引用失败' };

  return {
    ok: true,
    checkpoint: {
      ref,
      id: ref.slice(CHECKPOINT_REF_PREFIX.length),
      shortHash: sha.slice(0, 7),
      timestamp: new Date().toISOString(),
      message: label,
      fromHead,
    },
  };
}

async function restoreGitCheckpoint({ workspacePath, ref } = {}) {
  if (!workspacePath || !ref) return { ok: false, error: '参数缺失' };
  const safeRef = sanitizeCheckpointRef(ref);
  if (!safeRef) return { ok: false, error: '无效检查点引用' };

  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel']);
  if (!rootRes.ok) return { ok: false, error: '当前目录不是 Git 仓库' };
  const repoRoot = rootRes.stdout.trim() || workspacePath;

  const verifyRes = await runGit(repoRoot, ['rev-parse', '--verify', safeRef]);
  if (!verifyRes.ok) return { ok: false, error: '检查点不存在或已删除' };

  // Auto-save current tracked changes before rewinding so rewind is non-destructive
  let backupRef = null;
  const backupStash = await runGit(repoRoot, ['stash', 'create', 'checkpoint: auto-backup before rewind'], 10000);
  if (backupStash.ok && backupStash.stdout.trim()) {
    backupRef = `${CHECKPOINT_REF_PREFIX}backup-${Date.now()}`;
    await runGit(repoRoot, ['update-ref', backupRef, backupStash.stdout.trim(), '-m', 'auto-backup before rewind'], 5000);
  }

  const checkoutRes = await runGit(repoRoot, ['checkout', safeRef, '--', '.'], 10000);
  if (!checkoutRes.ok) {
    return { ok: false, error: checkoutRes.stderr.trim() || '恢复检查点失败' };
  }
  await runGit(repoRoot, ['reset', '-q', 'HEAD'], 5000);

  return { ok: true, restoredRef: safeRef, backupRef };
}

async function deleteGitCheckpoint({ workspacePath, ref } = {}) {
  if (!workspacePath || !ref) return { ok: false, error: '参数缺失' };
  const safeRef = sanitizeCheckpointRef(ref);
  if (!safeRef) return { ok: false, error: '无效检查点引用' };
  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel']);
  if (!rootRes.ok) return { ok: false, error: '当前目录不是 Git 仓库' };
  const repoRoot = rootRes.stdout.trim() || workspacePath;
  const res = await runGit(repoRoot, ['update-ref', '-d', safeRef], 5000);
  return res.ok ? { ok: true, ref: safeRef } : { ok: false, error: res.stderr.trim() || '删除检查点失败' };
}

const IGNORED_TREE_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', '.next', '.nuxt', '.cache',
  '__pycache__', '.pytest_cache', '.venv', 'venv', 'target', 'out', '.turbo',
]);

function listWorkspaceTree({ workspacePath = '', relPath = '', query = '' } = {}) {
  const root = String(workspacePath || '').trim();
  if (!root || !isAbsolute(root) || !existsSync(root)) {
    return { ok: false, error: '工作区目录不可用', entries: [] };
  }
  const normalizedRoot = resolve(root);
  const q = String(query || '').trim().toLowerCase();

  if (q) {
    const matches = [];
    const walk = (dir, depth) => {
      if (depth > 6 || matches.length >= 60) return;
      let items;
      try { items = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const ent of items) {
        if (matches.length >= 60) break;
        if (ent.isDirectory() && IGNORED_TREE_DIRS.has(ent.name)) continue;
        const full = join(dir, ent.name);
        const rel = relative(normalizedRoot, full).replace(/\\/g, '/');
        if (ent.name.toLowerCase().includes(q) || rel.toLowerCase().includes(q)) {
          matches.push({
            name: ent.name,
            relPath: rel,
            fullPath: full,
            isDir: ent.isDirectory(),
            ext: ent.isDirectory() ? '' : extname(ent.name).toLowerCase(),
          });
        }
        if (ent.isDirectory()) walk(full, depth + 1);
      }
    };
    walk(normalizedRoot, 0);
    matches.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.relPath.localeCompare(b.relPath));
    return { ok: true, relPath: '', query: q, entries: matches };
  }

  const targetDir = relPath ? resolve(normalizedRoot, relPath) : normalizedRoot;
  const relCheck = relative(normalizedRoot, targetDir);
  if (relCheck.startsWith('..') || !existsSync(targetDir)) {
    return { ok: false, error: '目录不可访问', entries: [] };
  }

  let items;
  try {
    items = readdirSync(targetDir, { withFileTypes: true });
  } catch (err) {
    return { ok: false, error: err?.message || '读取目录失败', entries: [] };
  }

  const entries = [];
  for (const ent of items) {
    if (ent.isDirectory() && IGNORED_TREE_DIRS.has(ent.name)) continue;
    const full = join(targetDir, ent.name);
    const rel = relative(normalizedRoot, full).replace(/\\/g, '/');
    let size = 0;
    if (!ent.isDirectory()) {
      try { size = statSync(full).size; } catch {}
    }
    entries.push({
      name: ent.name,
      relPath: rel,
      fullPath: full,
      isDir: ent.isDirectory(),
      size,
      ext: ent.isDirectory() ? '' : extname(ent.name).toLowerCase(),
    });
  }
  entries.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
  return {
    ok: true,
    relPath: relCheck.replace(/\\/g, '/'),
    query: '',
    entries: entries.slice(0, 200),
  };
}

function classifyServerLabel(procName, cmdLine, port) {
  const cmd = String(cmdLine || '').toLowerCase();
  const proc = String(procName || '').replace(/\.exe$/i, '').toLowerCase();
  if (cmd.includes('vite')) return 'vite';
  if (cmd.includes('next')) return 'next';
  if (cmd.includes('nuxt')) return 'nuxt';
  if (cmd.includes('webpack')) return 'webpack';
  if (cmd.includes('uvicorn')) return 'uvicorn';
  if (cmd.includes('flask')) return 'flask';
  if (cmd.includes('django') || cmd.includes('manage.py')) return 'django';
  if (cmd.includes('storybook')) return 'storybook';
  if (cmd.includes('proxy')) return 'proxy';
  if (cmd.includes('console')) return 'console';
  if (cmd.includes('hub')) return 'hub';
  if (cmd.includes('nodemon') || cmd.includes('tsx') || cmd.includes('ts-node')) return 'node-dev';
  if (proc === 'python' || proc === 'python3') return 'python';
  if (proc === 'node') return `node:${port}`;
  return proc || `port:${port}`;
}

const VALID_RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'bun', 'uv', 'poetry', 'python', 'make']);

function detectPackageManager(workspacePath) {
  if (!workspacePath || !existsSync(workspacePath)) return 'npm';
  if (existsSync(join(workspacePath, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(join(workspacePath, 'yarn.lock'))) return 'yarn';
  if (existsSync(join(workspacePath, 'bun.lock')) || existsSync(join(workspacePath, 'bun.lockb'))) return 'bun';
  return 'npm';
}

function parsePyprojectScripts(tomlText) {
  const results = [];
  const sections = ['tool.poetry.scripts', 'project.scripts'];
  for (const sec of sections) {
    const escaped = sec.replace(/\./g, '\\.');
    const headerRe = new RegExp(`^\\[${escaped}\\]\\s*$`, 'm');
    const match = headerRe.exec(tomlText);
    if (!match) continue;
    const body = tomlText.slice(match.index + match[0].length);
    for (const line of body.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (trimmed.startsWith('[')) break;
      const kv = trimmed.match(/^([a-zA-Z0-9._-]+)\s*=\s*["']([^"']+)["']/);
      if (kv) {
        results.push({ name: kv[1], command: kv[2] });
      }
    }
  }
  return results;
}

function readWorkspaceScripts(workspacePath) {
  if (!workspacePath || !existsSync(workspacePath)) return [];
  const scripts = [];

  // 1. package.json scripts (npm / pnpm / yarn / bun)
  const pkgPath = join(workspacePath, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      if (pkg?.scripts && typeof pkg.scripts === 'object') {
        const pm = detectPackageManager(workspacePath);
        for (const [name, command] of Object.entries(pkg.scripts).slice(0, 18)) {
          scripts.push({ name, command: String(command || ''), runner: pm });
        }
      }
    } catch {}
  }

  // 2. pyproject.toml scripts (uv / poetry / python)
  const pyPath = join(workspacePath, 'pyproject.toml');
  if (existsSync(pyPath)) {
    try {
      const pyText = readFileSync(pyPath, 'utf8');
      const pyRunner = existsSync(join(workspacePath, 'uv.lock'))
        ? 'uv'
        : existsSync(join(workspacePath, 'poetry.lock'))
          ? 'poetry'
          : 'python';
      for (const item of parsePyprojectScripts(pyText).slice(0, 6)) {
        scripts.push({ name: item.name, command: item.command, runner: pyRunner });
      }
    } catch {}
  }

  // 3. Makefile targets
  const makePath = join(workspacePath, 'Makefile');
  if (existsSync(makePath)) {
    try {
      const makeText = readFileSync(makePath, 'utf8');
      let count = 0;
      for (const line of makeText.split(/\r?\n/)) {
        if (count >= 6) break;
        const m = line.match(/^([a-zA-Z0-9][a-zA-Z0-9._-]*):(?!=)/);
        if (m && m[1] !== 'PHONY') {
          scripts.push({ name: m[1], command: `make ${m[1]}`, runner: 'make' });
          count += 1;
        }
      }
    } catch {}
  }

  return scripts.slice(0, 24);
}

const readPackageScripts = readWorkspaceScripts;

let windowsShellCache = null;

async function detectWindowsShells() {
  if (windowsShellCache) return windowsShellCache;
  const check = async (exe) => {
    try {
      await execFileAsync('where.exe', [exe], { timeout: 1500, windowsHide: true });
      return true;
    } catch {
      return false;
    }
  };
  const [hasWt, hasPwsh] = await Promise.all([check('wt.exe'), check('pwsh.exe')]);
  windowsShellCache = { hasWt, hasPwsh };
  return windowsShellCache;
}

async function launchWindowsTerminal(workspacePath, command = '', preferred = 'auto') {
  const shells = await detectWindowsShells();
  const useShell =
    preferred === 'powershell'
      ? 'powershell.exe'
      : preferred === 'pwsh'
        ? (shells.hasPwsh ? 'pwsh.exe' : 'powershell.exe')
        : (shells.hasPwsh ? 'pwsh.exe' : 'powershell.exe');

  const useWt = preferred === 'wt' ? shells.hasWt : (preferred === 'auto' && shells.hasWt);
  const encodedCmd = command ? Buffer.from(command, 'utf16le').toString('base64') : '';
  const baseEnv = {
    ...process.env,
    AG_TERM_DIR: workspacePath,
    AG_TERM_SHELL: useShell,
    AG_TERM_ENC: encodedCmd,
  };

  const runStartProcess = async (script) => {
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: baseEnv,
      timeout: 8000,
      windowsHide: true,
    });
  };

  if (useWt) {
    const wtScript = `
      $argList = @('-d', '.', $env:AG_TERM_SHELL, '-NoExit')
      if ($env:AG_TERM_ENC) { $argList += @('-EncodedCommand', $env:AG_TERM_ENC) }
      Start-Process -FilePath 'wt.exe' -WorkingDirectory $env:AG_TERM_DIR -ArgumentList $argList -ErrorAction Stop
    `;
    try {
      await runStartProcess(wtScript);
      return { ok: true, shell: `wt+${useShell}` };
    } catch {
      // wt.exe 启动失败时自动回退至直接拉起 PowerShell
    }
  }

  const shScript = `
    $argList = @('-NoExit')
    if ($env:AG_TERM_ENC) { $argList += @('-EncodedCommand', $env:AG_TERM_ENC) }
    Start-Process -FilePath $env:AG_TERM_SHELL -WorkingDirectory $env:AG_TERM_DIR -ArgumentList $argList -ErrorAction Stop
  `;
  try {
    await runStartProcess(shScript);
    return { ok: true, shell: useShell };
  } catch (err) {
    return { ok: false, error: err?.message || 'Failed to launch Windows terminal' };
  }
}

let serversScanCache = { at: 0, servers: [] };

export function isProjectServer(server, workspacePath = '') {
  const ws = String(workspacePath || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (!ws) return false;
  const candidates = [server?.fullCmd ?? server?.cmd, server?.exe]
    .map((v) => String(v || '').replace(/\\/g, '/').toLowerCase())
    .filter(Boolean);
  return candidates.some((text) => {
    let idx = text.indexOf(ws);
    while (idx !== -1) {
      const prev = idx === 0 ? '' : text[idx - 1];
      const next = text[idx + ws.length] || '';
      const prevOk = !prev || /[\s"'=:;,]/.test(prev);
      const nextOk = !next || /[\\/"'\s:;,]/.test(next);
      if (prevOk && nextOk) return true;
      idx = text.indexOf(ws, idx + 1);
    }
    return false;
  });
}

function attachProjectFlag(servers, workspacePath) {
  return servers.map(({ fullCmd, exe, ...rest }) => ({
    ...rest,
    isProject: isProjectServer({ fullCmd, cmd: rest.cmd, exe }, workspacePath),
  }));
}

async function scanLocalServers(workspacePath = '') {
  const scripts = readWorkspaceScripts(workspacePath);
  const now = Date.now();
  if (now - serversScanCache.at < 3000) {
    return { ok: true, servers: attachProjectFlag(serversScanCache.servers, workspacePath), scripts };
  }

  const lsPort = Number(String(process.env.ANTIGRAVITY_LS_ADDRESS || '').split(':').pop()) || 0;
  const servers = [];

  if (process.platform === 'win32') {
    const psScript = `
      $conns = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalPort -ge 1024 -and $_.LocalPort -le 65535 -and $_.OwningProcess -gt 4 } |
        Select-Object LocalAddress, LocalPort, OwningProcess -Unique;
      $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique;
      $procs = @{};
      if ($pids) {
        Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
          Where-Object { $pids -contains $_.ProcessId } |
          ForEach-Object { $procs[[string]$_.ProcessId] = @{ name = $_.Name; cmd = $_.CommandLine; exe = $_.ExecutablePath } };
      }
      $out = foreach ($c in $conns) {
        $p = $procs[[string]$c.OwningProcess];
        [PSCustomObject]@{
          port = [int]$c.LocalPort;
          addr = [string]$c.LocalAddress;
          pid  = [int]$c.OwningProcess;
          name = if ($p) { [string]$p.name } else { '' };
          cmd  = if ($p) { [string]$p.cmd } else { '' };
          exe  = if ($p) { [string]$p.exe } else { '' };
        }
      };
      $out | ConvertTo-Json -Compress
    `;
    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        timeout: 4500,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
      const raw = String(stdout || '').trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        const seenPort = new Set();
        const ignoreProcs = /^(svchost|system|lsass|services|wininit|spoolsv|antigravity|language_server|msedge|chrome|code|explorer|onedrive|searchhost|wmiprvse)\.exe$/i;
        for (const item of list) {
          const port = Number(item?.port || 0);
          const pid = Number(item?.pid || 0);
          const name = String(item?.name || '');
          const cmd = String(item?.cmd || '');
          const exe = String(item?.exe || '');
          if (!port || !pid || pid === process.pid || port === lsPort || seenPort.has(port)) continue;
          if (ignoreProcs.test(name)) continue;
          if (/antigravity-font-daemon|sidecars[\\/]workspace[\\/]main\.mjs|sidecars[\\/]context[\\/]main\.mjs/i.test(cmd)) continue;
          // Focus on common dev runtimes or common dev ports
          const isDevRuntime = /^(node|bun|deno|python|python3|ruby|java|go|cargo|php|uvicorn|gunicorn|dotnet|caddy|nginx)\.exe$/i.test(name);
          const isCommonDevPort = (port >= 3000 && port <= 9999) || port === 1313 || port === 1234;
          if (!isDevRuntime && !isCommonDevPort) continue;
          seenPort.add(port);
          servers.push({
            port,
            pid,
            label: classifyServerLabel(name, cmd, port),
            processName: name.replace(/\.exe$/i, ''),
            url: `http://localhost:${port}`,
            cmd: cmd.slice(0, 180),
            fullCmd: cmd,
            exe,
          });
        }
      }
    } catch {}
  }

  servers.sort((a, b) => a.port - b.port);
  serversScanCache = { at: Date.now(), servers: servers.slice(0, 20) };
  return { ok: true, servers: attachProjectFlag(serversScanCache.servers, workspacePath), scripts };
}

async function stopLocalServer(pid) {
  const num = Number(pid || 0);
  if (!Number.isInteger(num) || num <= 4 || num === process.pid || num === process.ppid) {
    return { ok: false, error: '禁止停止系统或受保护进程' };
  }
  try {
    if (process.platform === 'win32') {
      await execFileAsync('taskkill.exe', ['/PID', String(num), '/T', '/F'], { timeout: 4000, windowsHide: true });
    } else {
      process.kill(num, 'SIGTERM');
    }
    serversScanCache.at = 0;
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.stderr?.trim() || err?.message || '停止进程失败' };
  }
}

async function runWorkspaceScript({ workspacePath, scriptName, runner = '' }) {
  const name = String(scriptName || '').trim();
  if (!workspacePath || !existsSync(workspacePath) || !name || !/^[a-zA-Z0-9:._-]+$/.test(name)) {
    return { ok: false, error: 'Invalid script name or workspace' };
  }
  const chosenRunner = VALID_RUNNERS.has(String(runner || '').trim())
    ? String(runner).trim()
    : detectPackageManager(workspacePath);
  const runCmd =
    chosenRunner === 'make'
      ? `make ${name}`
      : chosenRunner === 'uv'
        ? `uv run ${name}`
        : chosenRunner === 'poetry'
          ? `poetry run ${name}`
          : chosenRunner === 'python'
            ? `python -m ${name}`
            : `${chosenRunner} run ${name}`;
  try {
    if (process.platform === 'win32') {
      const preferred = readSettings().sidebar.terminal;
      const launched = await launchWindowsTerminal(workspacePath, runCmd, preferred);
      if (!launched?.ok) return { ok: false, error: launched?.error || 'Failed to launch script' };
    } else {
      spawn('x-terminal-emulator', ['-e', chosenRunner, 'run', name], { cwd: workspacePath, detached: true, stdio: 'ignore' }).unref();
    }
    return { ok: true, command: runCmd };
  } catch (err) {
    return { ok: false, error: err?.message || 'Failed to launch script' };
  }
}

async function commitGitChanges({ workspacePath, message, stageAll = true }) {
  const msg = String(message || '').trim();
  if (!workspacePath || !existsSync(workspacePath)) {
    return { ok: false, error: '未找到有效的工作区目录' };
  }
  if (!msg) {
    return { ok: false, error: '请输入 Commit 信息' };
  }
  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel']);
  if (!rootRes.ok) {
    return { ok: false, error: '当前目录不是 Git 仓库' };
  }
  const repoRoot = rootRes.stdout.trim() || workspacePath;

  if (stageAll) {
    const addRes = await runGit(repoRoot, ['add', '-A'], 10000);
    if (!addRes.ok) {
      return { ok: false, error: addRes.stderr.trim() || 'git add 失败' };
    }
  }

  const commitRes = await runGit(repoRoot, ['commit', '-m', msg], 15000);
  if (!commitRes.ok) {
    const combined = `${commitRes.stderr}\n${commitRes.stdout}`.trim();
    return { ok: false, error: combined || 'git commit 失败' };
  }

  const hashRes = await runGit(repoRoot, ['rev-parse', '--short', 'HEAD']);
  return {
    ok: true,
    hash: hashRes.ok ? hashRes.stdout.trim() : '',
    output: commitRes.stdout.trim(),
  };
}

function workspaceKey(uri) {
  const value = String(uri || '').trim();
  if (!value) return '';
  const localPath = decodeFileUriToPath(value);
  if (!isAbsolute(localPath)) return value.replace(/\/+$/, '');
  const normalized = resolve(localPath);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function resolveTrajectoryLabel(cid, summary, isRoot = false) {
  const rawName = String(
    summary?.trajectoryMetadata?.subagentSpec?.role ||
    summary?.trajectoryMetadata?.agentName ||
    summary?.trajectoryMetadata?.agentScript?.name ||
    summary?.annotations?.agentName ||
    summary?.annotations?.title ||
    summary?.summary ||
    ''
  ).trim();
  if (isRoot) {
    if (rawName && rawName.length <= 18) return `协调者 · ${rawName}`;
    return rawName ? rawName.slice(0, 28) : '协调者 (Coordinator)';
  }
  return rawName ? rawName.slice(0, 48) : `子智能体 ${String(cid || '').slice(0, 6)}`;
}

function classifyTrajectoryStatus(summary) {
  const status = String(summary?.status || '');
  if (/^CASCADE_RUN_STATUS_(RUNNING|BUSY|CANCELING)$/.test(status)) return 'running';
  if (/^CASCADE_RUN_STATUS_(ERROR|FAILED)$/.test(status)) return 'failed';
  if (/^CASCADE_RUN_STATUS_(CANCELLED|CANCELED)$/.test(status)) return 'stopped';
  return Number(summary?.stepCount || 0) > 0 ? 'completed' : 'idle';
}

function collectStepBackgroundTasks(steps, conversationId = '') {
  if (!Array.isArray(steps) || steps.length === 0) return [];
  const items = [];
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (!step || typeof step !== 'object') continue;
    const toolCall = step.metadata?.toolCall || {};
    const toolName = String(toolCall.name || '').trim();
    const isRunCommand = step.type === 'CORTEX_STEP_TYPE_RUN_COMMAND';

    let args = {};
    if (typeof toolCall.argumentsJson === 'string' && toolCall.argumentsJson.trim()) {
      try {
        const parsed = JSON.parse(toolCall.argumentsJson);
        if (parsed && typeof parsed === 'object') args = parsed;
      } catch {}
    }

    const rc = step.runCommand || {};
    const cmdStatus = String(rc.commandStatus || '');
    const isBackgroundStep =
      toolName === 'schedule' ||
      toolName === 'run_workflow' ||
      (isRunCommand && (
        Boolean(rc.isDaemon) ||
        Boolean(rc.isBackground) ||
        Boolean(rc.backgroundTaskId) ||
        /BACKGROUND|ASYNC/i.test(cmdStatus) ||
        args.IsDaemon === true
      ));

    if (!isBackgroundStep) continue;

    const rawTitle = String(
      args.toolSummary ||
      args.Description ||
      args.Prompt ||
      args.CommandLine ||
      rc.commandLine ||
      toolName ||
      ''
    ).replace(/\s+/g, ' ').trim();
    if (!rawTitle) continue;

    const stepStatus = String(step.status || step.metadata?.status || '');
    let status = 'completed';
    if (step.error || /ERROR|FAILED/i.test(stepStatus)) {
      status = 'failed';
    } else if (/CANCEL/i.test(stepStatus)) {
      status = 'stopped';
    } else if (/GENERATING|QUEUED|PENDING|RUNNING|WAITING/i.test(stepStatus)) {
      status = 'running';
    }

    const startTime = String(step.metadata?.startedAt || step.metadata?.createdAt || '');
    const updatedAt = String(step.metadata?.completedAt || startTime);

    items.push({
      id: `step:${toolCall.id || i}`,
      kind: 'task',
      status,
      title: rawTitle.slice(0, 80),
      conversationId,
      conversationTitle: '',
      startTime,
      updatedAt,
      canOpen: false,
    });
  }
  return items;
}

function selectProjectTasks(tasks, summaries, { conversationId, workspaceUris, manualWorkspace, stepTasks = [] }) {
  const safeSummaries = summaries && typeof summaries === 'object' ? summaries : {};
  const active = safeSummaries[conversationId];
  const projectOf = (summary) => summary?.annotations?.projectId || summary?.trajectoryMetadata?.projectId;
  const summaryUris = (summary) => [
    ...(summary?.workspaces || []).map(item => item.workspaceFolderAbsoluteUri),
    ...(summary?.trajectoryMetadata?.workspaces || []).map(item => item.workspaceFolderAbsoluteUri),
    ...(summary?.trajectoryMetadata?.workspaceUris || []),
  ];
  const projectId = manualWorkspace ? '' : projectOf(active);
  const roots = new Set((manualWorkspace ? [manualWorkspace] :
    workspaceUris ?? summaryUris(active)).map(workspaceKey).filter(Boolean));
  const inProject = (id, seen = new Set()) => {
    if (!id || seen.has(id)) return false;
    if (!manualWorkspace && id === conversationId) return true;
    seen.add(id);
    const summary = safeSummaries[id];
    if (!summary) return false;
    const otherProject = projectOf(summary);
    if (projectId && otherProject) return projectId === otherProject;
    if (summaryUris(summary).some(uri => roots.has(workspaceKey(uri)))) return true;
    return inProject(summary.trajectoryMetadata?.parentConversationId, seen) ||
      inProject(summary.trajectoryMetadata?.rootConversationId, seen);
  };

  const seen = new Set();
  const liveDedupKeys = new Set();
  const result = [];

  for (const { conversationId: owner, task } of (Array.isArray(tasks) ? tasks : [])) {
    if (!task || !inProject(owner)) continue;
    const title = String(task.description || task.toolSummary || task.toolName || '').trim();
    if (!title) continue;
    const key = JSON.stringify(['live', owner, task.taskId ?? task.stepIndex ?? title]);
    if (seen.has(key)) continue;
    seen.add(key);
    liveDedupKeys.add(`${owner || ''}::${title.toLowerCase()}`);
    result.push({
      id: `live:${owner}:${task.taskId ?? task.stepIndex ?? title}`,
      kind: 'task',
      status: 'running',
      title,
      conversationId: owner,
      conversationTitle: owner === conversationId ? '' :
        String(safeSummaries[owner]?.annotations?.title || safeSummaries[owner]?.summary || '').trim(),
      startTime: task.startTime || '',
      updatedAt: task.startTime || '',
      canOpen: Boolean(owner && owner !== conversationId),
    });
  }

  if (conversationId) {
    const rootId = String(
      active?.trajectoryMetadata?.rootConversationId ||
      active?.trajectoryMetadata?.parentConversationId ||
      conversationId
    ).trim();

    for (const [cid, s] of Object.entries(safeSummaries)) {
      if (!s || typeof s !== 'object' || cid === conversationId) continue;
      const sRoot = String(s.trajectoryMetadata?.rootConversationId || '').trim();
      const sParent = String(s.trajectoryMetadata?.parentConversationId || '').trim();
      const isRelated = sRoot === rootId || sParent === rootId || sParent === conversationId ||
        (conversationId !== rootId && cid === rootId);
      if (!isRelated) continue;

      const subagentType = String(
        s.trajectoryMetadata?.subagentSpec?.typeName ||
        (cid === rootId ? 'coordinator' : 'subagent')
      ).trim();
      const kind = subagentType === 'worker' ? 'swarm' : 'subagent';
      const isCoordinator = cid === rootId;

      result.push({
        id: `subagent:${cid}`,
        kind,
        subagentType,
        status: classifyTrajectoryStatus(s),
        title: resolveTrajectoryLabel(cid, s, isCoordinator),
        conversationId: cid,
        conversationTitle: '',
        stepCount: Number(s.stepCount || 0),
        startTime: s.createdTime || '',
        updatedAt: s.lastModifiedTime || s.createdTime || '',
        isCoordinator,
        canOpen: true,
      });
    }
  }

  for (const st of (Array.isArray(stepTasks) ? stepTasks : [])) {
    if (!st || !st.title) continue;
    const dedupKey = `${st.conversationId || conversationId || ''}::${st.title.toLowerCase()}`;
    if (liveDedupKeys.has(dedupKey)) continue;
    const key = JSON.stringify(['step', st.id || st.title]);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      ...st,
      conversationId: st.conversationId || conversationId || '',
      canOpen: Boolean(st.canOpen && st.conversationId),
    });
  }

  return result.sort((a, b) => {
    const runA = a.status === 'running' ? 1 : 0;
    const runB = b.status === 'running' ? 1 : 0;
    if (runA !== runB) return runB - runA;
    const timeA = Math.max(Date.parse(a.updatedAt) || 0, Date.parse(a.startTime) || 0);
    const timeB = Math.max(Date.parse(b.updatedAt) || 0, Date.parse(b.startTime) || 0);
    return timeB - timeA;
  });
}

function goalsFromSections(sections) {
  const goals = [];
  for (const section of sections) {
    const isGoalSection = [section.key, section.title].some(value => /^(?:goals?|目标)$/i.test(value || ''));
    for (const item of section.items || []) {
      const value = item.value || {};
      if (!isGoalSection && !/(?:[./])GoalState$/.test(value['@type'] || '')) continue;
      const text = String(value.goalText || item.renderInfo?.label || item.renderInfo?.markdown || '').trim();
      if (!text) continue;
      const status = { STATE_ACTIVE: '进行中', STATE_COMPLETED: '已完成', STATE_CANCELLED: '已取消' }[value.state] || '';
      goals.push({ text, status });
    }
  }
  return goals;
}

async function readGoalSections(stream) {
  let pending = Buffer.alloc(0);
  for await (const chunk of stream) {
    pending = Buffer.concat([pending, chunk]);
    if (pending.length > 4 * 1024 * 1024) return null;
    while (pending.length >= 5) {
      const length = pending.readUInt32BE(1);
      if (pending[0] !== 0 || length > 4 * 1024 * 1024) return null;
      if (pending.length < 5 + length) break;
      const frame = pending.subarray(5, 5 + length);
      pending = pending.subarray(5 + length);
      const update = JSON.parse(frame).update?.accumulatedSectionsUpdate;
      if (update) return update.accumulatedSections || [];
    }
  }
  return null;
}

async function readConversationGoals(conversationId) {
  const previous = goalSnapshots.get(conversationId);
  if (previous && Date.now() - previous.at < 8000) return previous.goals;
  const addr = String(process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const csrf = String(process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (!conversationId || !addr || !csrf) return [];
  let goals = previous?.goals || [];
  try {
    // Connect streaming requests carry JSON in a five-byte envelope.
    const emptyPage = { startIndex: 0, endIndexExclusive: 0 };
    const json = Buffer.from(JSON.stringify({
      conversationId,
      subscriberId: randomUUID(),
      initialStepsPageBounds: emptyPage,
      initialGeneratorMetadatasPageBounds: emptyPage,
      initialExecutorMetadatasPageBounds: emptyPage,
    }));
    const body = Buffer.alloc(5 + json.length);
    body.writeUInt32BE(json.length, 1);
    json.copy(body, 5);
    const res = await fetch('http://' + addr + '/exa.language_server_pb.LanguageServerService/StreamAgentStateUpdates', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/connect+json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': csrf,
        'x-codeium-csrf-token': csrf,
      },
      body,
      signal: AbortSignal.timeout(2200),
    });
    const sections = res.ok && res.body ? await readGoalSections(res.body) : null;
    if (sections) goals = goalsFromSections(sections);
  } catch {
    // Preserve the last goal snapshot for this conversation on transport failures.
  }
  if (goalSnapshots.size >= 32) goalSnapshots.delete(goalSnapshots.keys().next().value);
  goalSnapshots.set(conversationId, { at: Date.now(), goals });
  return goals;
}

async function openExternalTarget(target, kind = 'folder') {
  const val = String(target || '').trim();
  if (!val) return { ok: false, error: 'Target path is empty' };

  if (kind === 'url') {
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(val)) {
      return { ok: false, error: 'Only localhost URLs are allowed' };
    }
    try {
      if (process.platform === 'win32') {
        spawn('cmd.exe', ['/c', 'start', '', val], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      } else if (process.platform === 'darwin') {
        spawn('open', [val], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('xdg-open', [val], { detached: true, stdio: 'ignore' }).unref();
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Failed to open URL' };
    }
  }

  if (!isAbsolute(val) || !existsSync(val)) {
    return { ok: false, error: 'Local path does not exist' };
  }

  try {
    if (kind === 'terminal') {
      if (process.platform === 'win32') {
        const preferred = readSettings().sidebar.terminal;
        const launched = await launchWindowsTerminal(val, '', preferred);
        if (!launched?.ok) return { ok: false, error: launched?.error || 'Failed to open terminal' };
      } else if (process.platform === 'darwin') {
        spawn('open', ['-a', 'Terminal', val], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('x-terminal-emulator', [], { cwd: val, detached: true, stdio: 'ignore' }).unref();
      }
      return { ok: true };
    }

    if (kind === 'open-app') {
      if (process.platform === 'win32') {
        spawn('cmd.exe', ['/c', 'start', '', val], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      } else if (process.platform === 'darwin') {
        spawn('open', [val], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('xdg-open', [val], { detached: true, stdio: 'ignore' }).unref();
      }
      return { ok: true };
    }

    if (kind === 'file') {
      if (process.platform === 'win32') {
        spawn('explorer.exe', [`/select,${val}`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      } else if (process.platform === 'darwin') {
        spawn('open', ['-R', val], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('xdg-open', [dirname(val)], { detached: true, stdio: 'ignore' }).unref();
      }
      return { ok: true };
    }

    // folder
    if (process.platform === 'win32') {
      spawn('explorer.exe', [val], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [val], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [val], { detached: true, stdio: 'ignore' }).unref();
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || '打开失败' };
  }
}

function getConversationSkills(steps) {
  const skills = new Map();
  for (const step of steps) {
    const skill = step?.viewFile;
    if (!skill || step.error) continue;

    const status = String(step.status || step.metadata?.status || '');
    const running = /^CORTEX_STEP_STATUS_(GENERATING|QUEUED|PENDING|RUNNING|WAITING)$/.test(status);
    const completed = status === 'CORTEX_STEP_STATUS_DONE' || (!status && Boolean(step.metadata?.completedAt));
    if (!running && !completed) continue;

    const filePath = decodeFileUriToPath(skill.absolutePathUri || '');
    const parts = filePath.split(/[\\/]/);
    const parent = parts.at(-1)?.toLowerCase() === 'skill.md' ? parts.at(-2) : '';
    const inferredFromPath = running && parent && parts.at(-3)?.toLowerCase() === 'skills';
    if (!skill.isSkillFile && !skill.skillMetadata?.name && !inferredFromPath) continue;
    const name = String(skill.skillMetadata?.name || parent || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    skills.set(key, { name, running: running || Boolean(skills.get(key)?.running) });
  }
  return [...skills.values()].sort((a, b) => Number(b.running) - Number(a.running) || a.name.localeCompare(b.name));
}

function collectConversationEdits(steps) {
  const fileMap = new Map();
  const diffMap = new Map();

  for (const step of steps) {
    if (step?.type !== 'CORTEX_STEP_TYPE_CODE_ACTION' || step.error) continue;
    const ca = step.codeAction;
    if (!ca || typeof ca !== 'object') continue;
    const spec = ca.actionSpec || {};
    const rawUri =
      spec.createFile?.path?.absoluteUri ||
      spec.command?.file?.absoluteUri ||
      spec.editFile?.path?.absoluteUri ||
      '';
    const filePath = decodeFileUriToPath(rawUri);
    if (!filePath) continue;

    const key = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
    const isCreate = Boolean(spec.createFile) && !spec.createFile?.overwrite;
    const rawLines = Array.isArray(ca.actionResult?.edit?.diff?.unifiedDiff?.lines)
      ? ca.actionResult.edit.diff.unifiedDiff.lines
      : [];

    let add = 0;
    let del = 0;
    const compactDiff = [];
    for (const ln of rawLines) {
      const t = String(ln?.type || '');
      const text = typeof ln?.text === 'string' ? ln.text : '';
      if (t.includes('INSERT')) {
        add += 1;
        compactDiff.push({ type: 'add', text });
      } else if (t.includes('DELETE')) {
        del += 1;
        compactDiff.push({ type: 'del', text });
      } else {
        compactDiff.push({ type: 'ctx', text });
      }
    }

    const status = step.status || step.metadata?.status;
    const confirmed = status === 3 || status === 'CORTEX_STEP_STATUS_DONE' ||
      (!status && (add > 0 || del > 0));
    if (!confirmed) continue;

    const updatedAt = String(step.metadata?.completedAt || step.metadata?.createdAt || '');
    const existing = fileMap.get(key);
    fileMap.set(key, {
      path: filePath,
      name: basename(filePath),
      dir: dirname(filePath),
      status: existing?.status === 'A' ? 'A' : (isCreate ? 'A' : 'M'),
      additions: (existing?.additions || 0) + add,
      deletions: (existing?.deletions || 0) + del,
      editCount: (existing?.editCount || 0) + 1,
      updatedAt,
      exists: existsSync(filePath),
    });

    if (compactDiff.length > 0) {
      diffMap.set(key, compactDiff);
    }
  }

  const files = Array.from(fileMap.values()).sort((a, b) =>
    (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0)
  );

  return { files, diffMap };
}

async function readConversationActivity(conversationId, summary) {
  const stepCount = Number(summary?.stepCount || 0);
  const lastModifiedTime = summary?.lastModifiedTime || '';
  const isActive = /^CASCADE_RUN_STATUS_(RUNNING|BUSY|CANCELING)$/.test(summary?.status || '');
  const cached = conversationActivityCache.get(conversationId);
  if (cached && cached.stepCount === stepCount && cached.lastModifiedTime === lastModifiedTime &&
      !cached.skills.some(skill => skill.running) && (!isActive || Date.now() - cached.readAt < 3500)) {
    return cached;
  }

  const res = await callLanguageServer('GetCascadeTrajectorySteps', { cascadeId: conversationId }, 4500);
  if (!res.ok || !Array.isArray(res.data?.steps)) {
    return { files: [], diffMap: new Map(), skills: [], stepTasks: [] };
  }
  const { files, diffMap } = collectConversationEdits(res.data.steps);

  if (conversationActivityCache.size >= MAX_CONTEXT_CACHE) {
    const oldest = conversationActivityCache.keys().next().value;
    if (oldest) conversationActivityCache.delete(oldest);
  }
  const activity = {
    stepCount,
    lastModifiedTime,
    readAt: Date.now(),
    files,
    diffMap,
    skills: getConversationSkills(res.data.steps),
    stepTasks: collectStepBackgroundTasks(res.data.steps, conversationId),
  };
  conversationActivityCache.set(conversationId, activity);
  return activity;
}

function trimUnifiedDiffContext(lines, radius = 3, maxLines = 450) {
  if (!Array.isArray(lines) || lines.length === 0) return [];
  const changedIdx = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].type === 'add' || lines[i].type === 'del') changedIdx.push(i);
  }
  if (changedIdx.length === 0) return lines.slice(0, maxLines);

  const keep = new Uint8Array(lines.length);
  for (const idx of changedIdx) {
    const s = Math.max(0, idx - radius);
    const e = Math.min(lines.length - 1, idx + radius);
    for (let j = s; j <= e; j += 1) keep[j] = 1;
  }

  const out = [];
  let skipping = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (keep[i]) {
      if (skipping) {
        out.push({ type: 'sep', text: '···' });
        skipping = false;
      }
      out.push({ ...lines[i], lineNo: i + 1 });
      if (out.length >= maxLines) {
        out.push({ type: 'sep', text: `··· 剩余 ${lines.length - i - 1} 行已省略` });
        break;
      }
    } else {
      skipping = true;
    }
  }
  return out;
}

async function getFilePreview({ filePath = '', conversationId = '', staged = false } = {}) {
  const target = String(filePath || '').trim();
  if (!target || !isAbsolute(target)) {
    return { ok: false, error: '无效的文件路径' };
  }

  let content = '';
  let exists = false;
  let truncated = false;
  let lineCount = 0;

  if (existsSync(target)) {
    exists = true;
    try {
      const st = statSync(target);
      if (st.size > 512 * 1024) {
        content = readFileSync(target, 'utf8').slice(0, 200 * 1024);
        truncated = true;
      } else {
        content = readFileSync(target, 'utf8');
      }
      if (content.includes('\0')) {
        return { ok: true, exists: true, binary: true, path: target, name: basename(target), dir: dirname(target), content: '', diffLines: [] };
      }
      lineCount = content ? content.split(/\r?\n/).length : 0;
    } catch (err) {
      return { ok: false, error: err?.message || '读取文件失败' };
    }
  }

  // Try cached agent diff first
  const key = process.platform === 'win32' ? target.toLowerCase() : target;
  let diffLines = [];
  let diffSource = null;
  if (conversationId && conversationActivityCache.has(conversationId)) {
    const rawDiff = conversationActivityCache.get(conversationId).diffMap.get(key);
    if (rawDiff && rawDiff.length > 0) {
      diffLines = trimUnifiedDiffContext(rawDiff);
      if (diffLines.length) diffSource = 'agent-edit';
    }
  }

  // Fallback to git diff for workspace files
  if (diffLines.length === 0 && exists) {
    const gitRes = await runGit(dirname(target), ['diff', ...(staged ? ['--cached'] : []), '--unified=3', '--', target], 3000);
    if (gitRes.ok && gitRes.stdout.trim()) {
      const parsed = [];
      for (const line of gitRes.stdout.split(/\r?\n/)) {
        if (/^(diff --git|index |--- |\+\+\+ )/.test(line)) continue;
        if (line.startsWith('@@')) {
          parsed.push({ type: 'sep', text: line });
        } else if (line.startsWith('+')) {
          parsed.push({ type: 'add', text: line.slice(1) });
        } else if (line.startsWith('-')) {
          parsed.push({ type: 'del', text: line.slice(1) });
        } else if (line.startsWith(' ')) {
          parsed.push({ type: 'ctx', text: line.slice(1) });
        }
      }
      diffLines = parsed.slice(0, 450);
      if (diffLines.length) diffSource = staged ? 'git-index' : 'working-tree';
    }
  }

  return {
    ok: true,
    exists,
    binary: false,
    path: target,
    name: basename(target),
    dir: dirname(target),
    content,
    truncated,
    lineCount,
    diffLines,
    diffSource,
  };
}

async function getSnapshot({ conversationId = '', workspaceOverride = '', workspaceUri = null, workspaceUris = null } = {}) {
  const appDataDir = resolveAppDataDir();
  const configDir = resolveConfigDir();

  const targetId = String(conversationId || '').trim();
  let summary = null;
  const recentWorkspaces = [];
  const seenWs = new Set();

  const tasksRequest = callLanguageServer('ListBackgroundTasks', {}, 2500);
  const connectorsRequest = callLanguageServer('GetMcpServerStates', {}, 2500);
  const sumRes = await callLanguageServer('GetAllCascadeTrajectories', {}, 3000);
  const summaries =
    sumRes.ok && sumRes.data?.trajectorySummaries && typeof sumRes.data.trajectorySummaries === 'object'
      ? sumRes.data.trajectorySummaries
      : null;

  if (summaries) {
    const entries = Object.entries(summaries).filter(([, s]) => !s?.trajectoryMetadata?.parentConversationId);
    entries.sort((a, b) => {
      const ta = Date.parse(a[1]?.lastModifiedTime || a[1]?.createdTime || 0) || 0;
      const tb = Date.parse(b[1]?.lastModifiedTime || b[1]?.createdTime || 0) || 0;
      return tb - ta;
    });

    for (const [, s] of entries) {
      const ws = Array.isArray(s?.workspaces) && s.workspaces[0]
        ? s.workspaces[0]
        : Array.isArray(s?.trajectoryMetadata?.workspaces) && s.trajectoryMetadata.workspaces[0]
        ? s.trajectoryMetadata.workspaces[0]
        : null;
      const p = decodeFileUriToPath(ws?.workspaceFolderAbsoluteUri || '');
      if (p && existsSync(p)) {
        const key = process.platform === 'win32' ? p.toLowerCase() : p;
        if (!seenWs.has(key)) {
          seenWs.add(key);
          recentWorkspaces.push({ name: basename(p), path: p });
        }
      }
      if (recentWorkspaces.length >= 6) break;
    }

    if (targetId) summary = summaries[targetId] || null;
  }

  const wsObj = Array.isArray(summary?.workspaces) && summary.workspaces[0]
    ? summary.workspaces[0]
    : Array.isArray(summary?.trajectoryMetadata?.workspaces) && summary.trajectoryMetadata.workspaces[0]
    ? summary.trajectoryMetadata.workspaces[0]
    : null;

  // Also discover local project folders in scratch as fallback recent workspaces
  if (recentWorkspaces.length < 6) {
    const scratchDir = join(appDataDir, 'scratch');
    try {
      if (existsSync(scratchDir)) {
        for (const ent of readdirSync(scratchDir, { withFileTypes: true })) {
          if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
          const p = join(scratchDir, ent.name);
          const key = process.platform === 'win32' ? p.toLowerCase() : p;
          if (!seenWs.has(key)) {
            seenWs.add(key);
            recentWorkspaces.push({ name: ent.name, path: p });
          }
          if (recentWorkspaces.length >= 8) break;
        }
      }
    } catch {}
  }

  const hostWorkspace = workspaceUri === null
    ? decodeFileUriToPath(wsObj?.workspaceFolderAbsoluteUri || '')
    : workspaceUri.startsWith('file:') ? decodeFileUriToPath(workspaceUri) : '';
  const getLocalDirectory = (candidate) => {
    if (!candidate || !isAbsolute(candidate)) return '';
    try { return statSync(candidate).isDirectory() ? candidate : ''; }
    catch { return ''; }
  };
  const manualWorkspace = getLocalDirectory(workspaceOverride);
  const fullPath = manualWorkspace || getLocalDirectory(hostWorkspace);
  const workspaceOverrideInvalid = Boolean(workspaceOverride && !manualWorkspace);

  const workspaceName = fullPath ? basename(fullPath) : '';
  const parentPath = fullPath ? dirname(fullPath) : '';

  // Only the conversation identified by this panel can contribute conversation details.
  const stepCount = Number(summary?.stepCount || 0);
  const hasConversationSteps = Boolean(targetId) && stepCount > 0;
  const goalsRequest = hasConversationSteps ? readConversationGoals(targetId) : Promise.resolve([]);
  let context = null;
  if (hasConversationSteps) {
    const lastMod = String(summary?.lastModifiedTime || '');
    const cached = contextCache.get(targetId);
    const trajectoryId = String(summary?.trajectoryId || '');
    const sameHistory = cached && cached.trajectoryId === trajectoryId && stepCount >= cached.stepCount;
    if (sameHistory && cached.stepCount === stepCount && cached.lastModifiedTime === lastMod) {
      context = cached.context;
    } else {
      let offset = sameHistory ? Math.max(0, cached.cacheTotals.length - 3) : 0;
      const fetchMetadata = async (start) => {
        const params = { cascadeId: targetId };
        if (start > 0) params.generatorMetadataOffset = start;
        const result = await callLanguageServer('GetCascadeTrajectoryGeneratorMetadata', params, 4000);
        return result.ok ? (result.data?.generatorMetadata || []) : null;
      };
      let gmList = await fetchMetadata(offset);
      if (offset > 0 && (!Array.isArray(gmList) || gmList.length < 3)) {
        offset = 0;
        gmList = await fetchMetadata(0);
      }

      if (Array.isArray(gmList)) {
        const cacheTotals = updateCacheTotals(gmList, sameHistory ? cached.cacheTotals : [], offset);
        const totals = cacheTotals.at(-1);
        context = extractContextBreakdown(gmList);
        if (context && totals?.hasCacheStats && totals.totalInput > 0) {
          context.cacheHit = { readTokens: totals.readTokens, totalInput: totals.totalInput };
          if (totals.lastTotalInput > 0) {
            context.lastTurnCacheHit = { readTokens: totals.lastReadTokens, totalInput: totals.lastTotalInput };
          }
        }
        if (!contextCache.has(targetId) && contextCache.size >= MAX_CONTEXT_CACHE) {
          const oldest = contextCache.keys().next().value;
          if (oldest) contextCache.delete(oldest);
        }
        contextCache.set(targetId, { stepCount, lastModifiedTime: lastMod, trajectoryId, cacheTotals, context });
      } else if (sameHistory) {
        context = cached.context;
      }
    }
  }

async function readMemberContextLite(cid, memberSummary) {
  const stepCount = Number(memberSummary?.stepCount || 0);
  const lastMod = String(memberSummary?.lastModifiedTime || '');
  const trajectoryId = String(memberSummary?.trajectoryId || '');
  if (stepCount <= 0) return null;
  const cached = contextCache.get(cid);
  if (cached && cached.trajectoryId === trajectoryId && cached.stepCount === stepCount && cached.lastModifiedTime === lastMod) {
    return cached.context;
  }
  const result = await callLanguageServer('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: cid }, 2500);
  const gmList = result.ok ? (result.data?.generatorMetadata || []) : null;
  if (!Array.isArray(gmList) || gmList.length === 0) return cached?.context || null;
  const ctx = extractContextBreakdown(gmList);
  if (ctx) {
    const cacheTotals = updateCacheTotals(gmList, [], 0);
    if (!contextCache.has(cid) && contextCache.size >= MAX_CONTEXT_CACHE) {
      const oldest = contextCache.keys().next().value;
      if (oldest) contextCache.delete(oldest);
    }
    contextCache.set(cid, { stepCount, lastModifiedTime: lastMod, trajectoryId, cacheTotals, context: ctx });
  }
  return ctx;
}

async function collectSwarmContext(targetId, summary, summaries, currentContext) {
  if (!targetId || !summaries || typeof summaries !== 'object') return null;
  const rootId = String(
    summary?.trajectoryMetadata?.rootConversationId ||
    summary?.trajectoryMetadata?.parentConversationId ||
    targetId
  ).trim();

  const familyEntries = [];
  for (const [cid, s] of Object.entries(summaries)) {
    if (!s || typeof s !== 'object') continue;
    const sRoot = String(s.trajectoryMetadata?.rootConversationId || '').trim();
    const sParent = String(s.trajectoryMetadata?.parentConversationId || '').trim();
    if (cid === rootId || sRoot === rootId || sParent === rootId) {
      familyEntries.push([cid, s]);
    }
  }
  if (familyEntries.length <= 1) return null;

  familyEntries.sort((a, b) => {
    if (a[0] === rootId) return -1;
    if (b[0] === rootId) return 1;
    const runA = /^CASCADE_RUN_STATUS_(RUNNING|BUSY)$/.test(a[1]?.status || '') ? 1 : 0;
    const runB = /^CASCADE_RUN_STATUS_(RUNNING|BUSY)$/.test(b[1]?.status || '') ? 1 : 0;
    if (runA !== runB) return runB - runA;
    return (Date.parse(b[1]?.lastModifiedTime || 0) || 0) - (Date.parse(a[1]?.lastModifiedTime || 0) || 0);
  });

  const capped = familyEntries.slice(0, 8);
  const members = await Promise.all(capped.map(async ([cid, s]) => {
    const isRoot = cid === rootId;
    const isCurrent = cid === targetId;
    const running = /^CASCADE_RUN_STATUS_(RUNNING|BUSY|CANCELING)$/.test(s?.status || '');
    const ctx = isCurrent ? currentContext : await readMemberContextLite(cid, s);
    const roleLabel = resolveTrajectoryLabel(cid, s, isRoot);
    return {
      id: cid,
      isRoot,
      isCurrent,
      running,
      role: roleLabel,
      modelName: ctx?.modelName || '',
      usedTokens: ctx?.usedTokens || 0,
      maxTokens: ctx?.maxTokens || 0,
      usedPct: ctx?.usedPct || 0,
      orchestrator: Boolean(ctx?.orchestrator?.active),
    };
  }));

  const currentMember = members.find(m => m.isCurrent);
  return {
    rootId,
    isCoordinator: targetId === rootId,
    currentRole: currentMember?.role || '',
    totalMembers: familyEntries.length,
    runningCount: members.filter(m => m.running).length,
    members,
  };
}

  const [changes, taskResult, goals, activity, swarm] = await Promise.all([
    inspectGitChanges(fullPath),
    tasksRequest,
    goalsRequest,
    hasConversationSteps ? readConversationActivity(targetId, summary) : Promise.resolve({ files: [], skills: [], stepTasks: [] }),
    collectSwarmContext(targetId, summary, summaries, context),
  ]);

  if (context && swarm) {
    context.swarm = swarm;
    context.mode = 'swarm';
  }

function readThemePatchConfig(appDataDir) {
  const cfg = readJsonSafe(join(appDataDir, 'theme-patch', 'user', 'config.json'));
  return {
    preset: String(cfg?.preset || 'absolutely'),
    darkPreset: String(cfg?.darkPreset || 'claude-warm'),
    hostLocale: themeUiLanguage(cfg),
  };
}

  const branch = changes.branch || readGitBranchFast(fullPath, workspaceUri === null && !manualWorkspace ? wsObj?.branchName || '' : '');
  const mcp = await connectorsRequest;
  const connectors = mcp.ok && !mcp.data?.isLoading ? scanConnectors(mcp.data?.states || [], configDir) : null;
  const theme = readThemePatchConfig(appDataDir);

  return {
    ok: true,
    theme,
    conversationId: targetId,
    conversationTitle: String(summary?.annotations?.title || summary?.summary || '').trim(),
    environment: {
      workspaceName,
      parentPath,
      fullPath,
      workspaceOverrideInvalid,
      branch,
      recentWorkspaces,
    },
    context: context || {
      available: false,
      modelName: '',
      usedTokens: 0,
      maxTokens: 0,
      freeTokens: 0,
      usedPct: 0,
      segments: [],
      cacheHit: null,
    },
    connectors,
    changes,
    agentFiles: activity.files,
    skills: activity.skills,
    backgroundTasks: (taskResult.ok || summaries) ? selectProjectTasks(taskResult.ok ? (taskResult.data?.tasks || []) : [], summaries || {}, {
      conversationId,
      workspaceUris: workspaceUris ?? (workspaceUri === null ? null : [workspaceUri]),
      manualWorkspace,
      stepTasks: activity.stepTasks || [],
    }) : null,
    goals,
    checkedAt: new Date().toISOString(),
  };
}

function startHealthWatchdog(onShutdown) {
  const addr = String(process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  if (!addr) return { stop() {} };
  const url = `http://${addr}/healthz`;
  let failures = 0;
  const timer = setInterval(async () => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        failures = 0;
        return;
      }
    } catch {}
    failures += 1;
    if (failures >= 3) {
      clearInterval(timer);
      onShutdown();
    }
  }, 4000);
  timer.unref?.();
  return { stop: () => clearInterval(timer) };
}

async function startSidecar() {
  if (!process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN?.trim()) {
    throw new Error('Missing Antigravity sidecar UI token');
  }
  const { Response, SidecarApp } = await import('sidecar_sdk');
  const app = new SidecarApp();

  app.page('/', () => new Response(readFileSync(HTML_PATH, 'utf8'), {
    status: 200,
    contentType: 'text/html; charset=utf-8',
    headers: NO_STORE_HEADERS,
  }));

  const post = (route, handler) => app.api(route, handler, 'POST');

  post('/api/snapshot', async (data) => {
    return getSnapshot({
      conversationId: String(data?.conversationId || '').trim(),
      workspaceOverride: String(data?.workspacePath || '').trim(),
      workspaceUri: typeof data?.workspaceUri === 'string' ? data.workspaceUri : null,
      workspaceUris: Array.isArray(data?.workspaceUris) ? data.workspaceUris.filter(uri => typeof uri === 'string') : null,
    });
  });

  post('/api/git/commit', async (data) => {
    return commitGitChanges({
      workspacePath: String(data?.workspacePath || '').trim(),
      message: String(data?.message || ''),
      stageAll: data?.stageAll !== false,
    });
  });

  post('/api/open', async (data) => {
    return openExternalTarget(data?.target, data?.kind || 'folder');
  });

  post('/api/file/preview', async (data) => {
    return getFilePreview({
      filePath: String(data?.filePath || '').trim(),
      conversationId: String(data?.conversationId || '').trim(),
      staged: data?.staged === true,
    });
  });

  post('/api/git/stage', async (data) => {
    return stageGitFile({
      workspacePath: String(data?.workspacePath || '').trim(),
      filePath: String(data?.filePath || '').trim(),
      staged: data?.staged !== false,
    });
  });

  post('/api/git/revert', async (data) => {
    return revertGitFile({
      workspacePath: String(data?.workspacePath || '').trim(),
      filePath: String(data?.filePath || '').trim(),
      untracked: Boolean(data?.untracked),
    });
  });

  post('/api/git/checkout', async (data) => {
    return checkoutGitBranch({
      workspacePath: String(data?.workspacePath || '').trim(),
      branch: String(data?.branch || '').trim(),
    });
  });

  post('/api/git/checkpoint/list', async (data) => {
    return listGitCheckpoints({
      workspacePath: String(data?.workspacePath || '').trim(),
      limit: data?.limit,
    });
  });

  post('/api/git/checkpoint/create', async (data) => {
    return createGitCheckpoint({
      workspacePath: String(data?.workspacePath || '').trim(),
      message: String(data?.message || ''),
    });
  });

  post('/api/git/checkpoint/restore', async (data) => {
    return restoreGitCheckpoint({
      workspacePath: String(data?.workspacePath || '').trim(),
      ref: String(data?.ref || '').trim(),
    });
  });

  post('/api/git/checkpoint/delete', async (data) => {
    return deleteGitCheckpoint({
      workspacePath: String(data?.workspacePath || '').trim(),
      ref: String(data?.ref || '').trim(),
    });
  });

  post('/api/files/tree', async (data) => {
    return listWorkspaceTree({
      workspacePath: String(data?.workspacePath || '').trim(),
      relPath: String(data?.relPath || '').trim(),
      query: String(data?.query || '').trim(),
    });
  });

  post('/api/servers/scan', async (data) => {
    return scanLocalServers(String(data?.workspacePath || '').trim());
  });

  post('/api/servers/stop', async (data) => {
    return stopLocalServer(data?.pid);
  });

  post('/api/scripts/run', async (data) => {
    return runWorkspaceScript({
      workspacePath: String(data?.workspacePath || '').trim(),
      scriptName: String(data?.scriptName || '').trim(),
      runner: String(data?.runner || '').trim(),
    });
  });

  post('/api/settings/get', async () => {
    return readSettings();
  });

  post('/api/settings/update', async (data) => {
    return updateSettings(data || {});
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      watchdog.stop();
      await app.close();
    } catch {}
    process.exit(0);
  };

  const watchdog = startHealthWatchdog(() => {
    void shutdown();
  });

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.run();
}

function safeRealpath(p) {
  try { return realpathSync(p); } catch { return resolve(p); }
}

if (process.argv[1] && safeRealpath(process.argv[1]).toLowerCase() === safeRealpath(fileURLToPath(import.meta.url)).toLowerCase()) {
  startSidecar().catch((err) => {
    console.error('[claude-sidebar] failed:', err?.message || err);
    process.exit(1);
  });
}

export {
  getSnapshot,
  collectConversationEdits,
  inspectGitChanges,
  selectProjectTasks,
  collectStepBackgroundTasks,
  classifyTrajectoryStatus,
  goalsFromSections,
  readGoalSections,
  readConversationGoals,
  commitGitChanges,
  stageGitFile,
  revertGitFile,
  checkoutGitBranch,
  listGitCheckpoints,
  createGitCheckpoint,
  restoreGitCheckpoint,
  deleteGitCheckpoint,
  listWorkspaceTree,
  scanLocalServers,
  stopLocalServer,
  runWorkspaceScript,
  scanConnectors,
  getFilePreview,
  readSettings,
  updateSettings,
  detectPackageManager,
  readWorkspaceScripts,
};
