// Antigravity Native Aux Pane Sidecar: Claude Desktop-style Workspace Sidebar
// Modules: Environment, Context, Connectors, Changes (Git + Commit), Servers (Localhost monitor & stop)
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, promises as fsPromises, readdirSync, readFileSync, readSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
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
const transcriptCache = new Map();
const MAX_TRANSCRIPT_CACHE = 16;
const STREAM_SILENT_WARN_MS = 90_000;

function resolveAppDataDir() {
  return join(homedir(), '.gemini', 'antigravity');
}

function resolveConfigDir() {
  return join(homedir(), '.gemini', 'config');
}

const PREVIEW_STUDIO_EXTENSIONS = [
  '.html', '.htm', '.svg', '.md', '.markdown', '.mdx',
  '.tex', '.latex', '.mmd', '.mermaid',
  '.csv', '.tsv', '.json', '.jsonl',
  '.docx', '.xlsx', '.xls', '.pptx',
];
const PREVIEW_STUDIO_OFFICE_EXTENSIONS = ['.docx', '.xlsx', '.xls', '.pptx'];
let previewStudioCapCache = { key: '', value: null, expiresAt: 0 };

function detectPreviewStudioCapability(configDir = resolveConfigDir(), options = {}) {
  const baseDir = String(configDir || '').trim() || resolveConfigDir();
  const now = Date.now();
  if (!options.bypassCache && previewStudioCapCache.value && previewStudioCapCache.key === baseDir && now < previewStudioCapCache.expiresAt) {
    return previewStudioCapCache.value;
  }
  let installed = false;
  try {
    const manifestPath = join(baseDir, 'plugins', 'html-viewer', 'plugin.json');
    if (existsSync(manifestPath)) {
      installed = true;
      const cfgPath = join(baseDir, 'config.json');
      if (existsSync(cfgPath)) {
        const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
        const entry = cfg?.plugins?.['html-viewer'];
        if (entry && entry.enabled === false) installed = false;
      }
    }
  } catch {}
  const result = {
    installed,
    extensions: PREVIEW_STUDIO_EXTENSIONS,
    officeExtensions: PREVIEW_STUDIO_OFFICE_EXTENSIONS,
  };
  previewStudioCapCache = { key: baseDir, value: result, expiresAt: now + 15_000 };
  return result;
}

function shortSubagentModel(label = '') {
  const raw = String(label || '').trim();
  if (!raw || raw === '未知模型') return '';
  const stripped = raw.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (/orchestrator/i.test(stripped)) return stripped.replace(/^gemini[-\s]*pro[-\s]*/i, '').trim() || 'Orchestrator';
  const element = stripped.match(/gemini[\s-]*(?:4[\s-]+)?(neon|carbon|helium|hydrogen|argon)\b/i);
  if (element) {
    const low = element[1].toLowerCase();
    return low.charAt(0).toUpperCase() + low.slice(1);
  }
  const gemini = stripped.match(/gemini[\s-]*(\d+(?:\.\d+)?)[\s-]+([a-z0-9]+)(?:[\s-]+([a-z0-9]+))?/i);
  if (gemini) {
    const ver = gemini[1];
    const name = gemini[2];
    const low = name.toLowerCase();
    const cap = low.charAt(0).toUpperCase() + low.slice(1);
    if (!['flash', 'pro', 'ultra', 'nano', 'lite', 'mini'].includes(low)) return cap;
    return `${ver} ${cap}`;
  }
  const claude = stripped.match(/claude[\s-]+(opus|sonnet|haiku)(?:[\s-]+([\d.]+))?/i);
  if (claude) {
    const family = claude[1].charAt(0).toUpperCase() + claude[1].slice(1).toLowerCase();
    return claude[2] ? `${family} ${claude[2]}` : family;
  }
  if (/^gpt[-\s]/i.test(stripped)) {
    return stripped.replace(/^gpt[-\s]+/i, 'GPT-').toUpperCase();
  }
  return stripped.length > 16 ? stripped.slice(0, 16) : stripped;
}

function closeUnbalancedFences(text = '') {
  const src = String(text || '');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!m) continue;
    const marker = m[1];
    const rest = m[2] || '';
    if (!inFence) {
      inFence = true;
      fenceChar = marker[0];
      fenceLen = marker.length;
    } else if (marker[0] === fenceChar && marker.length >= fenceLen && !rest.trim()) {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
    }
  }
  if (!inFence) return src;
  return `${src.replace(/\s+$/, '')}\n${fenceChar.repeat(fenceLen)}`;
}

function exportConversationMarkdown(conversationId, options = {}) {
  const cid = String(conversationId || '').trim();
  const customLog = String(options.logPath || '').trim();
  if (!customLog && (!cid || cid.includes('/') || cid.includes('\\') || cid.includes('..'))) {
    return { ok: false, error: '无效会话 ID' };
  }
  const { entries } = readTranscriptIncremental(cid, customLog ? { logPath: customLog } : {});
  if (!entries.length) return { ok: false, error: '未找到会话转录记录' };

  const logPath = customLog || join(resolveAppDataDir(), 'brain', cid, '.system_generated', 'logs', 'transcript.jsonl');
  const fullPath = join(dirname(logPath), 'transcript_full.jsonl');
  let fullMap = null;
  const loadFullMap = () => {
    if (fullMap) return fullMap;
    fullMap = new Map();
    try {
      if (existsSync(fullPath) && statSync(fullPath).size <= 32 * 1024 * 1024) {
        for (const line of readFileSync(fullPath, 'utf8').split(/\r?\n/)) {
          if (!line.trim()) continue;
          try {
            const obj = JSON.parse(line);
            if (Number.isInteger(obj?.step_index)) fullMap.set(obj.step_index, obj);
          } catch {}
        }
      }
    } catch {}
    return fullMap;
  };

  const hydrated = entries.map((e) => {
    if (e && Array.isArray(e.truncated_fields) && e.truncated_fields.length > 0 && Number.isInteger(e.step_index)) {
      const full = loadFullMap().get(e.step_index);
      if (full) return full;
    }
    return e;
  });

  const isZh = (options.lang || 'zh-CN') === 'zh-CN';
  const title = String(options.title || (isZh ? '对话导出' : 'Conversation Export')).trim();
  const out = [`# ${title}`, ''];
  if (options.workspacePath) out.push(`- **${isZh ? '工作区' : 'Workspace'}**: \`${options.workspacePath}\``);
  if (options.branch) out.push(`- **${isZh ? '分支' : 'Branch'}**: \`${options.branch}\``);
  out.push(`- **${isZh ? '导出时间' : 'Exported'}**: ${new Date().toISOString()}`, '');

  let turnIdx = 0;
  let openTurn = false;
  for (const step of hydrated) {
    if (!step || typeof step !== 'object') continue;
    const stype = String(step.type || '');
    if (stype === 'USER_INPUT' || stype === 'CORTEX_STEP_TYPE_USER_INPUT') {
      const userTxt = String(step.content || step.userInput?.userResponse || '').trim();
      if (!userTxt) continue;
      turnIdx += 1;
      openTurn = true;
      out.push(`## ${isZh ? `第 ${turnIdx} 轮` : `Turn ${turnIdx}`}`, '', `> **${isZh ? '用户' : 'User'}**: ${userTxt.replace(/\r?\n/g, '\n> ')}`, '');
      continue;
    }
    if (!openTurn && (step.content || step.thinking || step.tool_calls?.length)) {
      turnIdx += 1;
      openTurn = true;
      out.push(`## ${isZh ? `第 ${turnIdx} 轮` : `Turn ${turnIdx}`}`, '');
    }
    const thinking = String(step.thinking || step.thoughts || '').trim();
    if (thinking) {
      out.push(`<details><summary>${isZh ? '思考过程' : 'Thinking'}</summary>`, '', closeUnbalancedFences(thinking), '', '</details>', '');
    }
    const calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    if (calls.length > 0) {
      const names = calls.map(c => c?.name).filter(Boolean);
      if (names.length > 0) {
        out.push(`- *${isZh ? '调用工具' : 'Tools'}*: \`${names.join('`, `')}\``, '');
      }
    }
    const content = String(step.content || '').trim();
    if (content && (stype === 'PLANNER_RESPONSE' || stype === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' || !stype)) {
      out.push(closeUnbalancedFences(content), '');
    }
  }

  const safeSlug = sanitizeExportFilename(title);
  return {
    ok: true,
    filename: `${safeSlug}.md`,
    turnCount: turnIdx,
    markdown: out.join('\n').trim() + '\n',
  };
}

const WINDOWS_RESERVED_FILENAME_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
let downloadsDirCache = { value: '', expiresAt: 0 };

function sanitizeExportFilename(rawTitle = '') {
  const cleaned = String(rawTitle || '')
    .replace(/[\\/:*?"<>|\r\n]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 48)
    .replace(/[.\s-]+$/g, '');
  if (!cleaned || WINDOWS_RESERVED_FILENAME_RE.test(cleaned)) return 'conversation';
  return cleaned;
}

function expandWindowsEnvVars(raw = '') {
  const envEntries = Object.entries(process.env);
  return String(raw || '').replace(/%([^%]+)%/g, (match, name) => {
    const key = String(name || '').toLowerCase();
    const hit = envEntries.find(([k]) => k.toLowerCase() === key);
    return hit && typeof hit[1] === 'string' ? hit[1] : match;
  });
}

async function resolveDownloadsDir(options = {}) {
  const bypassCache = Boolean(options.bypassCache);
  const now = Date.now();
  if (!bypassCache && downloadsDirCache.value && now < downloadsDirCache.expiresAt) {
    return downloadsDirCache.value;
  }

  let resolved = '';
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'reg.exe',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', '{374DE290-123F-4565-9164-39C4925E467B}'],
        { timeout: 2000, windowsHide: true },
      );
      const m = String(stdout || '').match(/REG_(?:EXPAND_)?SZ\s+(.+)/i);
      if (m && m[1]) {
        const candidate = expandWindowsEnvVars(m[1].trim());
        if (isAbsolute(candidate) && existsSync(candidate)) resolved = candidate;
      }
    } catch {}

    if (!resolved) {
      try {
        const psCmd = "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $p=(Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders' -Name '{374DE290-123F-4565-9164-39C4925E467B}' -ErrorAction SilentlyContinue).'{374DE290-123F-4565-9164-39C4925E467B}'; if($p){[Environment]::ExpandEnvironmentVariables($p)}";
        const { stdout } = await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', psCmd],
          { timeout: 3500, windowsHide: true },
        );
        const candidate = String(stdout || '').trim();
        if (isAbsolute(candidate) && existsSync(candidate)) resolved = candidate;
      } catch {}
    }
  } else if (process.platform === 'linux') {
    try {
      const xdgFile = join(homedir(), '.config', 'user-dirs.dirs');
      if (existsSync(xdgFile)) {
        const raw = readFileSync(xdgFile, 'utf8');
        const m = raw.match(/^\s*XDG_DOWNLOAD_DIR\s*=\s*"?([^"\r\n]+)"?/m);
        if (m && m[1]) {
          const candidate = m[1].trim().replace(/^\$HOME(?=\/|$)/, homedir());
          if (isAbsolute(candidate) && existsSync(candidate)) resolved = candidate;
        }
      }
    } catch {}
  }

  if (!resolved) {
    const defaultDl = join(homedir(), 'Downloads');
    resolved = existsSync(defaultDl) ? defaultDl : homedir();
  }

  downloadsDirCache = { value: resolved, expiresAt: now + 60_000 };
  return resolved;
}

function pickUniqueFilePath(dir, filename) {
  const safeName = basename(String(filename || 'conversation.md')) || 'conversation.md';
  const ext = extname(safeName) || '.md';
  const stem = safeName.slice(0, safeName.length - ext.length) || 'conversation';
  const first = join(dir, `${stem}${ext}`);
  if (!existsSync(first)) return first;
  for (let i = 2; i <= 1000; i += 1) {
    const candidate = join(dir, `${stem} (${i})${ext}`);
    if (!existsSync(candidate)) return candidate;
  }
  return join(dir, `${stem}-${Date.now()}${ext}`);
}

async function saveConversationMarkdown(conversationId, options = {}) {
  const exported = exportConversationMarkdown(conversationId, options);
  if (!exported?.ok) return exported;

  const targetDir = String(options.outputDir || '').trim() || await resolveDownloadsDir();
  try {
    mkdirSync(targetDir, { recursive: true });
    const savedPath = pickUniqueFilePath(targetDir, exported.filename);
    writeFileSync(savedPath, exported.markdown, 'utf8');
    return {
      ...exported,
      filename: basename(savedPath),
      savedPath,
      savedDir: targetDir,
    };
  } catch (err) {
    return {
      ...exported,
      savedPath: null,
      savedDir: targetDir,
      writeError: err?.message || 'Failed to write file',
    };
  }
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

const themePatchConfigCache = new Map();
function readThemePatchConfig(appDataDir) {
  const cfgPath = join(appDataDir, 'theme-patch', 'user', 'config.json');
  const now = Date.now();
  const cached = themePatchConfigCache.get(cfgPath);
  if (cached && now - cached.at < 8000) {
    try {
      const mtime = statSync(cfgPath, { throwIfNoEntry: false })?.mtimeMs || 0;
      if (mtime === cached.mtime) return cached.data;
    } catch {}
  }
  let mtime = 0;
  try { mtime = statSync(cfgPath, { throwIfNoEntry: false })?.mtimeMs || 0; } catch {}
  const cfg = readJsonSafe(cfgPath);
  const data = {
    preset: String(cfg?.preset || 'absolutely'),
    darkPreset: String(cfg?.darkPreset || 'claude-warm'),
    hostLocale: themeUiLanguage(cfg),
  };
  themePatchConfigCache.set(cfgPath, { at: now, mtime, data });
  return data;
}

function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderInitialHtml(htmlText, appDataDir = resolveAppDataDir()) {
  const theme = readThemePatchConfig(appDataDir);
  const langAttr = theme.hostLocale === 'en' ? 'en' : 'zh-CN';
  return String(htmlText || '').replace(
    /<html\b([^>]*)>/i,
    (_, attrs) => {
      const cleaned = attrs
        .replace(/\s+data-ag-preset="[^"]*"/gi, '')
        .replace(/\s+data-ag-dark-preset="[^"]*"/gi, '')
        .replace(/\s+lang="[^"]*"/gi, '');
      return `<html lang="${escapeHtmlAttr(langAttr)}"${cleaned} data-ag-preset="${escapeHtmlAttr(theme.preset)}" data-ag-dark-preset="${escapeHtmlAttr(theme.darkPreset)}">`;
    },
  );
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
  'gemini-pro-orchestrator': '编排器 (Carbon)',
  'gemini-pro-orchestrator-neon': '编排器 (Neon)',
  'gemini-pro-orchestrator-g1-pro': '编排器 (Argon)',
  'gemini-pro-orchestrator-argon': '编排器 (Argon)',
  'gemini-pro-orchestrator-carbon': '编排器 (Carbon)',
  'gemini-flash-worker-agy': 'Hydrogen (执行)',
  'gemini-4-hydrogen': 'Hydrogen',
  'gemini-4-hydrogen-low': 'Hydrogen (低)',
  'gemini-4-hydrogen-medium': 'Hydrogen (中)',
  'gemini-4-hydrogen-high': 'Hydrogen (高)',
  'gemini-4-hydrogen-xhigh': 'Hydrogen (超高)',
  'gemini-4-helium': 'Helium',
  'gemini-4-helium-low': 'Helium (低)',
  'gemini-4-helium-medium': 'Helium (中)',
  'gemini-4-helium-high': 'Helium (高)',
  'gemini-4-helium-xhigh': 'Helium (超高)',
  'gemini-4-argon': 'Argon',
  'gemini-4-argon-low': 'Argon (低)',
  'gemini-4-argon-medium': 'Argon (中)',
  'gemini-4-argon-high': 'Argon (高)',
  'gemini-4-carbon': 'Carbon',
  'gemini-4-carbon-low': 'Carbon (低)',
  'gemini-4-carbon-medium': 'Carbon (中)',
  'gemini-4-carbon-high': 'Carbon (高)',
  'gemini-4-neon': 'Neon',
  'gemini-4-neon-low': 'Neon (低)',
  'gemini-4-neon-medium': 'Neon (中)',
  'gemini-4-neon-high': 'Neon (高)',
  'gemini-4-neon-xhigh': 'Neon (超高)',
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-3.5-flash': 'Gemini 3.5 Flash',
  'gemini-3-pro': 'Gemini 3 Pro',
  'claude-sonnet-4-6': 'Claude Sonnet 4.6',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-opus-4-6': 'Claude Opus 4.6',
};

const MODEL_EFFORT_ZH = {
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '超高',
  'extra high': '超高',
  '低': '低',
  '中': '中',
  '高': '高',
  '超高': '超高',
};

function stripGemini4Prefix(name = '') {
  const s = String(name || '').trim();
  if (!s) return '';
  const orch = s.match(/^Orchestrator\s*\(([^)]+)\)$/i);
  if (orch) return `编排器 (${orch[1].trim()})`;
  const elem = s.match(/^Gemini\s+(?:4\s+)?(Neon|Carbon|Helium|Hydrogen|Argon)(?:\s*\((Low|Medium|High|XHigh|Extra High|低|中|高|超高)\))?$/i);
  if (elem) {
    const cap = elem[1].charAt(0).toUpperCase() + elem[1].slice(1).toLowerCase();
    const effortKey = String(elem[2] || '').trim().toLowerCase();
    const effortZh = effortKey ? (MODEL_EFFORT_ZH[effortKey] || elem[2].trim()) : '';
    return effortZh ? `${cap} (${effortZh})` : cap;
  }
  return s.replace(/^Gemini\s+4\s+/i, '').trim();
}

function formatModelLabel(rawDisplay, rawSlug = '') {
  const display = String(rawDisplay || '').trim();
  const slug = String(rawSlug || '').trim();
  const slugKey = slug.toLowerCase();
  if (slugKey && MODEL_SLUG_LABELS[slugKey]) return MODEL_SLUG_LABELS[slugKey];
  const displayKey = display.toLowerCase();
  if (displayKey && MODEL_SLUG_LABELS[displayKey]) return MODEL_SLUG_LABELS[displayKey];
  if (display) return stripGemini4Prefix(display);
  if (slug) return stripGemini4Prefix(slug);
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

function apportionCounts(weights, targetTotal) {
  const totalWeight = weights.reduce((sum, w) => sum + Math.max(0, Number(w) || 0), 0);
  if (!(totalWeight > 0) || !(targetTotal > 0)) return weights.map(() => 0);
  const exact = weights.map(w => targetTotal * Math.max(0, Number(w) || 0) / totalWeight);
  const counts = exact.map(Math.floor);
  const order = exact
    .map((value, index) => ({ index, remainder: value - counts[index] }))
    .sort((a, b) => b.remainder - a.remainder);
  const remaining = Math.round(targetTotal) - counts.reduce((sum, count) => sum + count, 0);
  for (let i = 0; i < remaining; i += 1) {
    counts[order[i % order.length].index] += 1;
  }
  return counts;
}

function normalizeModelTokenKey(label = '') {
  return String(label || '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/-(?:low|medium|high|xhigh|max|minimal)\b/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function extractContextBreakdown(gmList, options = {}) {
  if (!Array.isArray(gmList) || gmList.length === 0) return null;
  let latestCw = null;
  let latestVal = null;
  let latestGenIndex = -1;
  let plannerModel = '';
  let executorModel = '';
  let plannerCalls = 0;
  let executorCalls = 0;
  let prevLandedUsed = 0;
  let detectedCompactions = 0;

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
    const u = val.usage || {};
    const landedUsed = Number(u.inputTokens || 0) + Number(u.cacheReadTokens || 0) + Number(u.cacheWriteTokens || 0)
      || Number(val.chatStartMetadata?.contextWindowMetadata?.estimatedTokensUsed || 0);
    if (landedUsed > 0) {
      if (prevLandedUsed > 0 && landedUsed < prevLandedUsed * 0.72 && prevLandedUsed - landedUsed > 30000) {
        detectedCompactions += 1;
      }
      prevLandedUsed = landedUsed;
    }
  }

  const orchestratorActive = plannerCalls > 0 || executorCalls > 0;
  if (orchestratorActive && !executorModel) {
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
      latestGenIndex = i;
    }
    if (!latestVal && val.usage) {
      latestVal = val;
      if (latestGenIndex < 0) latestGenIndex = i;
    }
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
  const addChild = (bucket, label, tokens) => {
    const name = String(label || '').trim();
    const num = Math.max(0, Number(tokens || 0));
    if (!name || num <= 0) return;
    bucket.children.set(name, (bucket.children.get(name) || 0) + num);
  };

  for (const grp of rawGroups) {
    const tokens = Math.max(0, Number(grp?.numTokens || 0));
    if (tokens <= 0) continue;
    const key = classifyBreakdownGroupKey(grp);
    const rawChildren = Array.isArray(grp?.children) ? grp.children : [];

    // Extract skills children from System Prompt into dedicated skills bucket
    if (key === 'systemPrompt' && rawChildren.length > 0) {
      let skillTokens = 0;
      const keepChildren = [];
      for (const ch of rawChildren) {
        const cLabel = String(ch?.label || ch?.name || '').trim();
        const cTok = Math.max(0, Number(ch?.numTokens ?? ch?.tokens ?? 0));
        if (cTok <= 0) continue;
        if (/^skills?$/i.test(cLabel)) {
          skillTokens += cTok;
        } else {
          keepChildren.push({ label: cLabel, tokens: cTok });
        }
      }
      if (skillTokens > 0) {
        const skBucket = buckets.get('skills') || { key: 'skills', tokens: 0, children: new Map() };
        skBucket.tokens += skillTokens;
        buckets.set('skills', skBucket);
      }
      const sysRemain = Math.max(0, tokens - skillTokens);
      if (sysRemain > 0) {
        const cur = buckets.get(key) || { key, tokens: 0, children: new Map() };
        cur.tokens += sysRemain;
        for (const ch of keepChildren) addChild(cur, ch.label, ch.tokens);
        buckets.set(key, cur);
      }
      continue;
    }

    const cur = buckets.get(key) || { key, tokens: 0, children: new Map() };
    cur.tokens += tokens;
    for (const ch of rawChildren) {
      addChild(cur, ch?.label || ch?.name, ch?.numTokens ?? ch?.tokens);
    }
    buckets.set(key, cur);
  }

  const groupSum = Array.from(buckets.values()).reduce((sum, b) => sum + b.tokens, 0);
  const estimatedUsed = Number(latestCw?.estimatedTokensUsed || 0);
  let usedTokens = Math.max(estimatedUsed, groupSum, usageAfterCall);

  const compactionCount = Math.max(Number(options.compactionCount || 0), detectedCompactions);
  const hasPendingCompact = Boolean(options.hasPendingCompact);
  let compactedPending = false;
  let preCompactUsedTokens = 0;

  if (hasPendingCompact && usedTokens > 0) {
    const fixedSum = Array.from(buckets.values())
      .filter(b => b.key !== 'messages')
      .reduce((sum, b) => sum + b.tokens, 0);
    const summaryEst = Math.min(Math.round(usedTokens * 0.12), 12000);
    const estTotal = fixedSum + summaryEst;
    if (estTotal < usedTokens) {
      compactedPending = true;
      preCompactUsedTokens = usedTokens;
      usedTokens = estTotal;
      if (buckets.has('messages')) {
        const msg = buckets.get('messages');
        msg.tokens = summaryEst;
        msg.children.clear();
      }
    }
  }

  if (usedTokens > 0 && buckets.size === 0) {
    buckets.set('messages', { key: 'messages', tokens: usedTokens, children: new Map() });
  }

  const orderedEntries = [];
  for (const key of CONTEXT_SEGMENT_ORDER) {
    const item = buckets.get(key);
    if (item && item.tokens > 0) orderedEntries.push(item);
  }
  const apportioned = usedTokens > 0 && orderedEntries.length > 0
    ? apportionCounts(orderedEntries.map(e => e.tokens), usedTokens)
    : orderedEntries.map(e => e.tokens);

  const segments = [];
  for (let i = 0; i < orderedEntries.length; i += 1) {
    const item = orderedEntries[i];
    const segTokens = apportioned[i];
    if (segTokens <= 0) continue;
    const rawKids = Array.from(item.children.entries())
      .map(([label, tokens]) => ({ label, tokens }))
      .filter(k => k.tokens > 0 && normalizeModelTokenKey(k.label) !== normalizeModelTokenKey(item.key))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 10);
    let children = [];
    if (rawKids.length > 0) {
      const kidCounts = apportionCounts(rawKids.map(k => k.tokens), segTokens);
      children = rawKids
        .map((k, idx) => ({
          label: k.label,
          tokens: kidCounts[idx],
          pct: maxTokens > 0 ? (kidCounts[idx] / maxTokens) * 100 : 0,
        }))
        .filter(k => k.tokens > 0);
    }
    segments.push({
      key: item.key,
      tokens: segTokens,
      pct: maxTokens > 0 ? (segTokens / maxTokens) * 100 : 0,
      childCount: children.length,
      children,
    });
  }

  const freeTokens = Math.max(0, maxTokens - usedTokens);
  const freePct = maxTokens > 0 ? (freeTokens / maxTokens) * 100 : 0;
  const usedPct = maxTokens > 0 ? Math.min(100, (usedTokens / maxTokens) * 100) : 0;
  const requestedLabel = formatModelLabel(latestVal?.modelDisplayName, latestVal?.model);
  const respLabel = formatModelLabel('', latestVal?.responseModel);
  const latestLabel = formatModelLabel(latestVal?.modelDisplayName, latestVal?.responseModel || latestVal?.model);
  const primaryModelName = orchestratorActive ? (plannerModel || latestLabel) : (requestedLabel || latestLabel);
  const routingSwitched = Boolean(
    !orchestratorActive &&
    respLabel &&
    requestedLabel &&
    normalizeModelTokenKey(respLabel) !== normalizeModelTokenKey(requestedLabel)
  );

  return {
    available: usedTokens > 0 || maxTokens > 0,
    mode: orchestratorActive ? 'orchestrator' : 'single',
    modelName: primaryModelName,
    responseModel: routingSwitched ? respLabel : '',
    routingSwitched,
    compactions: compactionCount,
    compactedPending,
    preCompactUsedTokens,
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
    freePct,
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

const pluginMetaCache = new Map();
function readPluginMetaCached(configDir) {
  const now = Date.now();
  const cfgFile = join(configDir, 'config.json');
  let cfgMtime = 0;
  try { cfgMtime = statSync(cfgFile, { throwIfNoEntry: false })?.mtimeMs || 0; } catch {}
  const cached = pluginMetaCache.get(configDir);
  if (cached && cached.cfgMtime === cfgMtime && now - cached.at < 12_000) {
    return cached.meta;
  }
  let pluginConfig = {};
  try {
    pluginConfig = JSON.parse(readFileSync(cfgFile, 'utf8').replace(/^\uFEFF/, '')).plugins || {};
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
  const meta = { pluginLabels, disabledPlugins };
  pluginMetaCache.set(configDir, { at: now, cfgMtime, meta });
  return meta;
}

function scanConnectors(states, configDir) {
  if (!Array.isArray(states)) return null;
  const { pluginLabels, disabledPlugins } = readPluginMetaCached(configDir);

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

async function runGit(cwd, args, timeoutMs = 4000, { readOnly = false } = {}) {
  const fullArgs = readOnly
    ? ['--no-optional-locks', '-c', 'core.quotepath=false', ...args]
    : ['-c', 'core.quotepath=false', ...args];
  try {
    const { stdout, stderr } = await execFileAsync('git', fullArgs, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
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

const GIT_OP_MARKERS = [
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['BISECT_LOG', 'bisect'],
];

function detectGitOperation(workspacePath) {
  if (!workspacePath || !existsSync(workspacePath)) return '';
  try {
    let cur = resolve(workspacePath);
    for (let i = 0; i < 8; i += 1) {
      const gitEntry = join(cur, '.git');
      if (existsSync(gitEntry)) {
        let gitDir = gitEntry;
        const st = statSync(gitEntry);
        if (st.isFile()) {
          const ptr = readFileSync(gitEntry, 'utf8').trim();
          const m = ptr.match(/^gitdir:\s*(.+)$/i);
          if (m) gitDir = isAbsolute(m[1]) ? m[1] : resolve(cur, m[1]);
        }
        for (const [marker, op] of GIT_OP_MARKERS) {
          if (existsSync(join(gitDir, marker))) return op;
        }
        return '';
      }
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  } catch {}
  return '';
}

const UNSAFE_BRANCH_RE = /[\u0000-\u001f\u007f\s~^:?*\[\\]|\.\.|@\{|\/\//;

function isSafeBranchName(branchName) {
  if (typeof branchName !== 'string') return false;
  if (!branchName || branchName.length > 255) return false;
  if (branchName.startsWith('-') || branchName.startsWith('/') || branchName.startsWith('.')) return false;
  if (branchName.endsWith('/') || branchName.endsWith('.') || branchName.endsWith('.lock')) return false;
  if (branchName === '@') return false;
  return !UNSAFE_BRANCH_RE.test(branchName);
}

const GIT_CHANGES_CACHE_TTL_MS = 8000;
const gitChangesCache = new Map();

function normalizeRepoKey(p) {
  const resolved = resolve(String(p || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function findGitRoot(workspacePath) {
  if (!workspacePath) return '';
  let cur = resolve(workspacePath);
  for (let i = 0; i < 16; i += 1) {
    if (existsSync(join(cur, '.git'))) return cur;
    const parent = dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return '';
}

function invalidateGitChangesCache(workspacePath) {
  if (!workspacePath) {
    gitChangesCache.clear();
    return;
  }
  const key = normalizeRepoKey(workspacePath);
  const root = findGitRoot(workspacePath);
  gitChangesCache.delete(key);
  if (root) gitChangesCache.delete(normalizeRepoKey(root));
}

async function inspectGitChanges(workspacePath, { useCache = false } = {}) {
  if (!workspacePath || !existsSync(workspacePath)) {
    return { isRepo: false, additions: 0, deletions: 0, files: [], branch: '', operation: '', branchItems: [] };
  }

  let repoRoot = findGitRoot(workspacePath);
  if (!repoRoot) {
    const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel'], 4000, { readOnly: true });
    if (!rootRes.ok) {
      return { isRepo: false, additions: 0, deletions: 0, files: [], branch: '', operation: '', branchItems: [] };
    }
    repoRoot = rootRes.stdout.trim() || workspacePath;
  }

  const cacheKey = normalizeRepoKey(repoRoot);
  if (useCache) {
    const hit = gitChangesCache.get(cacheKey);
    if (hit) {
      if (hit.promise) return hit.promise;
      if (Date.now() - hit.at < GIT_CHANGES_CACHE_TTL_MS) return hit.data;
    }
  }

  const runInspect = async () => {
    const operation = detectGitOperation(repoRoot);
    const fastBranch = readGitBranchFast(repoRoot);

    const [branchRes, statusRes, unstagedRes, stagedRes, branchesRes, abRes, wtRes] = await Promise.all([
      fastBranch ? Promise.resolve({ ok: true, stdout: fastBranch }) : runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD'], 4000, { readOnly: true }),
      runGit(repoRoot, ['status', '--porcelain=v1', '-uall'], 4000, { readOnly: true }),
      runGit(repoRoot, ['diff', '--numstat'], 4000, { readOnly: true }),
      runGit(repoRoot, ['diff', '--cached', '--numstat'], 4000, { readOnly: true }),
      runGit(repoRoot, ['branch', '--format=%(refname:short)'], 4000, { readOnly: true }),
      runGit(repoRoot, ['rev-list', '--left-right', '--count', '@{u}...HEAD'], 4000, { readOnly: true }),
      runGit(repoRoot, ['worktree', 'list', '--porcelain'], 4000, { readOnly: true }),
    ]);

    const branch = branchRes.ok ? branchRes.stdout.trim() : fastBranch;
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
    const untrackedTasks = [];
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
        if (untrackedTasks.length < 40) {
          const abs = join(repoRoot, filePath);
          untrackedTasks.push(
            fsPromises.stat(abs).then(async (st) => {
              if (st.isFile() && st.size <= 512 * 1024) {
                const content = await fsPromises.readFile(abs, 'utf8');
                if (!content.includes('\0')) {
                  cur.additions = content ? content.split(/\r?\n/).length : 0;
                }
              }
            }).catch(() => {})
          );
        }
      } else {
        const code = xy[0] !== ' ' ? xy[0] : xy[1];
        cur.status = code || 'M';
        if (xy[0] !== ' ' && xy[0] !== '?') cur.staged = true;
      }
      fileMap.set(filePath, cur);
    }
    if (untrackedTasks.length > 0) {
      await Promise.allSettled(untrackedTasks);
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

  const normRoot = process.platform === 'win32' ? resolve(repoRoot).toLowerCase() : resolve(repoRoot);
  const occupiedByBranch = new Map();
  for (const wt of worktrees) {
    if (!wt.branch || !wt.path) continue;
    const wtNorm = process.platform === 'win32' ? resolve(wt.path).toLowerCase() : resolve(wt.path);
    if (wtNorm !== normRoot && !occupiedByBranch.has(wt.branch)) {
      occupiedByBranch.set(wt.branch, wt.path);
    }
  }
  const branchItems = branches.map(name => ({
    name,
    current: name === branch,
    checkedOutPath: name === branch ? '' : (occupiedByBranch.get(name) || ''),
  }));

  return {
    isRepo: true,
    repoRoot,
    branch,
    branches,
    branchItems,
    operation,
    ahead,
    behind,
    worktrees: worktrees.slice(0, 12),
    additions,
    deletions,
    fileCount: files.length,
    files: files.slice(0, 80),
  };
  };

  if (!useCache) return runInspect();

  const promise = runInspect()
    .then((data) => {
      gitChangesCache.set(cacheKey, { at: Date.now(), data });
      return data;
    })
    .catch((err) => {
      gitChangesCache.delete(cacheKey);
      throw err;
    });
  gitChangesCache.set(cacheKey, { at: Date.now(), promise });
  return promise;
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
  if (res.ok) invalidateGitChangesCache(repoRoot);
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
      invalidateGitChangesCache(repoRoot);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || '删除未跟踪文件失败' };
    }
  }
  await runGit(repoRoot, ['reset', 'HEAD', '--', rel], 5000);
  const res = await runGit(repoRoot, ['checkout', '--', rel], 8000);
  if (res.ok) invalidateGitChangesCache(repoRoot);
  return res.ok ? { ok: true } : { ok: false, error: res.stderr.trim() || '撤销修改失败' };
}

async function checkoutGitBranch({ workspacePath, branch }) {
  const b = String(branch || '').trim();
  if (!workspacePath || !isSafeBranchName(b)) return { ok: false, error: '无效分支名' };
  const rootRes = await runGit(workspacePath, ['rev-parse', '--show-toplevel'], 4000, { readOnly: true });
  if (!rootRes.ok) return { ok: false, error: '当前目录不是 Git 仓库' };
  const repoRoot = rootRes.stdout.trim() || workspacePath;
  const op = detectGitOperation(repoRoot);
  if (op) {
    return { ok: false, error: `当前正在进行 ${op}，暂无法切换分支` };
  }
  let res = await runGit(repoRoot, ['switch', '--', b], 10000);
  if (!res.ok && /not a git command|unknown subcommand/i.test(res.stderr)) {
    res = await runGit(repoRoot, ['checkout', b], 10000);
  }
  if (res.ok) invalidateGitChangesCache(repoRoot);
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
  const label = cleanMsg || `快照 ${new Date().toISOString().replace('T', ' ').slice(0, 19)}`;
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
  if (now - serversScanCache.at < 10_000) {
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
          const isDevRuntime = /^(node|bun|deno|python|python3|pythonw|uv|vite|esbuild|hugo|ruby|java|go|cargo|php|uvicorn|gunicorn|dotnet|caddy|nginx)\.exe$/i.test(name);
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
  invalidateGitChangesCache(repoRoot);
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

function collectStepBackgroundTasks(steps, conversationId = '', stepOffset = 0) {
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

    const rawStepIndex = step.stepIndex !== undefined && step.stepIndex !== null && step.stepIndex !== ''
      ? Number(step.stepIndex)
      : (stepOffset + i);
    const stepIndex = Number.isInteger(rawStepIndex) && rawStepIndex >= 0 ? rawStepIndex : null;
    const isDaemon = Boolean(rc.isDaemon || args.IsDaemon === true);
    const startTime = String(step.metadata?.startedAt || step.metadata?.createdAt || '');
    const updatedAt = String(step.metadata?.completedAt || startTime);

    items.push({
      id: `step:${toolCall.id || (stepIndex ?? i)}`,
      kind: 'task',
      status,
      title: rawTitle.slice(0, 80),
      conversationId,
      conversationTitle: '',
      stepIndex,
      isDaemon,
      startTime,
      updatedAt,
      canOpen: false,
      canStop: Boolean(status === 'running' && conversationId && stepIndex !== null),
    });
  }
  return items;
}

function collectAllRunningBackgroundTasks(tasks, summaries, currentConversationId = '') {
  const safeSummaries = summaries && typeof summaries === 'object' ? summaries : {};
  const seen = new Set();
  const result = [];

  for (const entry of (Array.isArray(tasks) ? tasks : [])) {
    const owner = String(entry?.conversationId || '').trim();
    const task = entry?.task;
    if (!task || typeof task !== 'object') continue;
    const rawTitle = String(task.toolSummary || task.description || task.toolName || '').replace(/\s+/g, ' ').trim();
    if (!rawTitle) continue;
    const dedupKey = JSON.stringify([owner, task.taskId ?? task.stepIndex ?? rawTitle]);
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const rawStepIdx = task.stepIndex !== undefined && task.stepIndex !== null && task.stepIndex !== ''
      ? Number(task.stepIndex)
      : NaN;
    const stepIndex = Number.isInteger(rawStepIdx) && rawStepIdx >= 0 ? rawStepIdx : null;
    const command = String(task.description || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    const isCurrentConversation = Boolean(currentConversationId && owner === currentConversationId);

    result.push({
      id: `live:${owner}:${task.taskId ?? task.stepIndex ?? rawTitle}`,
      kind: 'task',
      status: 'running',
      title: rawTitle.slice(0, 80),
      command,
      toolName: String(task.toolName || ''),
      taskId: task.taskId ? String(task.taskId) : '',
      stepIndex,
      isDaemon: Boolean(task.isDaemon),
      conversationId: owner,
      conversationTitle: String(safeSummaries[owner]?.annotations?.title || safeSummaries[owner]?.summary || '').trim(),
      isCurrentConversation,
      startTime: String(task.startTime || ''),
      canOpen: Boolean(owner && owner !== currentConversationId),
      canStop: Boolean(owner && stepIndex !== null),
    });
  }

  return result.sort((a, b) => {
    const curA = a.isCurrentConversation ? 1 : 0;
    const curB = b.isCurrentConversation ? 1 : 0;
    if (curA !== curB) return curB - curA;
    return (Date.parse(b.startTime) || 0) - (Date.parse(a.startTime) || 0);
  });
}

async function listRunningBackgroundTasks(currentConversationId = '') {
  const [tasksRes, summariesRes] = await Promise.all([
    callLanguageServer('ListBackgroundTasks', {}, 2500),
    callLanguageServer('GetAllCascadeTrajectories', {}, 2500),
  ]);
  const tasks = tasksRes?.ok ? (tasksRes.data?.tasks || []) : [];
  const summaries = summariesRes?.ok ? (summariesRes.data?.trajectorySummaries || {}) : {};
  return collectAllRunningBackgroundTasks(tasks, summaries, currentConversationId);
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
    const rawStepIdx = task.stepIndex !== undefined && task.stepIndex !== null && task.stepIndex !== ''
      ? Number(task.stepIndex)
      : NaN;
    const stepIndex = Number.isInteger(rawStepIdx) && rawStepIdx >= 0 ? rawStepIdx : null;
    result.push({
      id: `live:${owner}:${task.taskId ?? task.stepIndex ?? title}`,
      kind: 'task',
      status: 'running',
      title,
      conversationId: owner,
      conversationTitle: owner === conversationId ? '' :
        String(safeSummaries[owner]?.annotations?.title || safeSummaries[owner]?.summary || '').trim(),
      taskId: task.taskId ? String(task.taskId) : '',
      stepIndex,
      isDaemon: Boolean(task.isDaemon),
      startTime: task.startTime || '',
      updatedAt: task.startTime || '',
      canOpen: Boolean(owner && owner !== conversationId),
      canStop: Boolean(owner && stepIndex !== null),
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

      const taskStatus = classifyTrajectoryStatus(s);
      result.push({
        id: `subagent:${cid}`,
        kind,
        subagentType,
        status: taskStatus,
        title: resolveTrajectoryLabel(cid, s, isCoordinator),
        conversationId: cid,
        conversationTitle: '',
        stepCount: Number(s.stepCount || 0),
        startTime: s.createdTime || '',
        updatedAt: s.lastModifiedTime || s.createdTime || '',
        isCoordinator,
        canOpen: true,
        canStop: Boolean(cid && taskStatus === 'running' && !isCoordinator),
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
    const ownerId = st.conversationId || conversationId || '';
    const rawStepIdx = st.stepIndex !== undefined && st.stepIndex !== null && st.stepIndex !== ''
      ? Number(st.stepIndex)
      : NaN;
    const stepIndex = Number.isInteger(rawStepIdx) && rawStepIdx >= 0 ? rawStepIdx : null;
    result.push({
      ...st,
      conversationId: ownerId,
      stepIndex,
      canOpen: Boolean(st.canOpen && st.conversationId),
      canStop: Boolean(st.status === 'running' && ownerId && stepIndex !== null),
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

function buildWindowsExplorerSpawn(targetPath, kind = 'folder') {
  const winPath = resolve(String(targetPath || '')).replace(/\//g, '\\').replace(/"/g, '');
  if (kind === 'file') {
    return {
      command: 'explorer.exe',
      args: [`/select,"${winPath}"`],
      options: { detached: true, stdio: 'ignore', windowsVerbatimArguments: true },
    };
  }
  return {
    command: 'explorer.exe',
    args: [winPath],
    options: { detached: true, stdio: 'ignore' },
  };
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
        const spec = buildWindowsExplorerSpawn(val, 'file');
        spawn(spec.command, spec.args, spec.options).unref();
      } else if (process.platform === 'darwin') {
        spawn('open', ['-R', val], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('xdg-open', [dirname(val)], { detached: true, stdio: 'ignore' }).unref();
      }
      return { ok: true };
    }

    // folder
    if (process.platform === 'win32') {
      const spec = buildWindowsExplorerSpawn(val, 'folder');
      spawn(spec.command, spec.args, spec.options).unref();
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

const STRONG_DELIVERABLE_EXTS = new Set([
  '.pdf', '.docx', '.xlsx', '.xls', '.pptx', '.epub',
  '.zip', '.7z', '.tar.gz', '.tgz', '.mp4', '.mov', '.webm', '.mp3', '.wav',
]);
const SECONDARY_DELIVERABLE_EXTS = new Set([
  '.html', '.htm', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.csv', '.tsv',
]);
const EXCLUDED_OUTPUT_DIR_RE = /(?:^|[/\\])(?:\.git|node_modules|\.venv|venv|__pycache__|\.system_generated|\.cache|inputs|uploads|references)(?:[/\\]|$)/i;
const PAGE_PREVIEW_IMAGE_RE = /(?:^|[/\\])pages[/\\]\d+\.(?:png|jpe?g|webp)$/i;
const HELPER_IMAGE_NAME_RE = /^(?:lined_paper|background|bg)(?:[-_].*)?\.(?:png|jpe?g|webp)$/i;
const COMMAND_INPUT_FLAG_RE = /^(?:--source|--input|-i|--manifest|--background|--template|--config)$/i;
const COMMAND_OUTPUT_FLAG_RE = /^(?:--output|-o|--out|--export|--dest)$/i;
const OUTPUT_LINE_HINT_RE = /\b(?:saved|wrote|written|generated|exported|rendered|created|output|artifact|deliverable)\b|已保存|已生成|已导出|输出/i;
const COMMAND_WRITE_HINT_RE = /(?:^|\s)(?:>{1,2}|out-file|set-content|add-content|copy-item|move-item|cp|mv|tee|--output|-o|--out|--export|--dest)\b/i;
const READONLY_CMD_HEAD_RE = /^(?:get-childitem|gci|dir|ls|select-string|grep|rg|find|findstr|get-content|gc|cat|type|head|tail|get-ciminstance|get-process|test-path|stat|wc|git\s+(?:status|diff|log|show|branch|rev-parse)|select-object|where-object|format-table|format-list|foreach-object|sort-object|measure-object)\b/i;
const RUN_PATH_SEGMENT_RE = /^(.*\/runs\/)([^/]+)(\/.*)$/i;
const MAX_BARE_LINE_SCAN_LEN = 8192;
const MAX_JSON_LINE_PARSE_LEN = 262144;
const CONVERSATION_MTIME_TOLERANCE_MS = 60_000;
const SCAN_SKIP_DIRS = new Set([
  '.git', 'node_modules', '.venv', 'venv', '__pycache__', '.system_generated',
  '.cache', 'inputs', 'uploads', 'references', 'target', 'coverage', '.next', '.nuxt',
]);
const SCAN_SUBDIR_PARENTS = new Set(['job_flow', 'job', 'src', 'scripts', 'pages', 'inputs']);
const MAX_SCOPE_SCAN_DEPTH = 5;
const MAX_SCOPE_SCAN_ENTRIES = 600;
const RELATIVE_FILE_CANDIDATE_RE = /^(?:\.\.?[\\/])?[^:*?"<>|\r\n]+\.(?:tar\.gz|[A-Za-z0-9]{1,10})$/i;
const JSON_OUTPUT_KEYS = new Set([
  'pdf', 'output', 'outputs', 'outputpath', 'output_path',
  'out', 'outpath', 'out_path', 'artifact', 'artifacts', 'artifactpath',
  'file', 'files', 'filepath', 'report',
]);

function getDeliverableExtension(filePath = '') {
  const lower = String(filePath || '').trim().toLowerCase();
  if (!lower) return '';
  if (lower.endsWith('.tar.gz')) return '.tar.gz';
  return extname(lower);
}

function normalizeLocalCandidatePath(raw = '', baseDir = '') {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/^[`"'<]+|[`"',;>]+$/g, '').trim();
  if (!s) return '';
  if (/^file:\/\//i.test(s)) {
    s = decodeFileUriToPath(s);
  } else if (/^[A-Za-z]:\\\\/.test(s)) {
    s = s.replace(/\\\\/g, '\\');
  }
  if (isAbsolute(s)) return s;
  if (baseDir && isAbsolute(baseDir) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !s.startsWith('-') && RELATIVE_FILE_CANDIDATE_RE.test(s)) {
    return resolve(baseDir, s);
  }
  return '';
}

function resolveCommandBaseDir(rc = {}, workspacePath = '') {
  const cwd = String(rc?.cwd || rc?.workingDirectory || '').trim();
  if (cwd && isAbsolute(cwd)) {
    try {
      if (statSync(cwd).isDirectory()) return cwd;
    } catch {}
  }
  const cmd = String(rc?.commandLine || '');
  const cdMatch = cmd.match(/(?:^|[;&]\s*)(?:cd|set-location|sl)\s+(?:-[a-z]+\s+)*["']?([^"';&|\r\n]+)["']?/i);
  if (cdMatch && cdMatch[1]) {
    const rawTarget = cdMatch[1].trim();
    const resolved = isAbsolute(rawTarget) ? rawTarget : (workspacePath && isAbsolute(workspacePath) ? resolve(workspacePath, rawTarget) : '');
    if (resolved) {
      try {
        if (statSync(resolved).isDirectory()) return resolved;
      } catch {}
    }
  }
  if (workspacePath && isAbsolute(workspacePath)) {
    try {
      if (statSync(workspacePath).isDirectory()) return workspacePath;
    } catch {}
  }
  return '';
}

function isBroadSharedRoot(dirPath = '') {
  if (!dirPath) return true;
  const resolved = resolve(dirPath);
  if (dirname(resolved) === resolved) return true;
  const norm = fileKeyForMap(resolved).replace(/[\\/]+$/, '');
  const home = fileKeyForMap(resolve(homedir())).replace(/[\\/]+$/, '');
  const scratch = fileKeyForMap(resolve(join(resolveAppDataDir(), 'scratch'))).replace(/[\\/]+$/, '');
  const appData = fileKeyForMap(resolve(resolveAppDataDir())).replace(/[\\/]+$/, '');
  const tempRoot = fileKeyForMap(resolve(process.env.TEMP || process.env.TMP || '/tmp')).replace(/[\\/]+$/, '');
  return norm === home || norm === scratch || norm === appData || norm === tempRoot;
}

function deriveScopeRoots(workspacePath, editedDirs = []) {
  const roots = [];
  const seen = new Set();
  const addRoot = (candidate) => {
    if (!candidate || !isAbsolute(candidate) || isBroadSharedRoot(candidate)) return;
    try {
      if (!statSync(candidate).isDirectory()) return;
    } catch { return; }
    const norm = fileKeyForMap(resolve(candidate));
    if (seen.has(norm)) return;
    seen.add(norm);
    roots.push(resolve(candidate));
  };
  if (workspacePath) addRoot(workspacePath);
  for (const dir of editedDirs) {
    if (!dir) continue;
    const base = basename(dir).toLowerCase();
    if (SCAN_SUBDIR_PARENTS.has(base)) {
      const parent = dirname(dir);
      if (parent && parent !== dir && !isBroadSharedRoot(parent)) {
        addRoot(parent);
        continue;
      }
    }
    addRoot(dir);
  }
  return roots.slice(0, 4);
}

const scopeDeliverableCache = new Map();
function scanScopeStrongDeliverablesCached(roots = [], opts = {}) {
  const key = `${roots.join('|')}::${opts.windowStartMs || 0}`;
  const now = Date.now();
  const hit = scopeDeliverableCache.get(key);
  if (hit && now - hit.at < 8000) {
    return hit.items.filter(item => !opts.inputKeys?.has?.(fileKeyForMap(item.path)));
  }
  const items = scanScopeStrongDeliverables(roots, opts);
  if (scopeDeliverableCache.size >= 16) scopeDeliverableCache.clear();
  scopeDeliverableCache.set(key, { at: now, items });
  return items;
}

function scanScopeStrongDeliverables(roots = [], { windowStartMs = 0, windowEndMs = 0, inputKeys = new Set() } = {}) {
  const discovered = [];
  if (!Array.isArray(roots) || roots.length === 0 || windowStartMs <= 0) return discovered;
  const seen = new Set();

  for (const rootDir of roots) {
    let visited = 0;
    const queue = [{ dir: rootDir, depth: 0 }];
    while (queue.length > 0 && visited < MAX_SCOPE_SCAN_ENTRIES) {
      const { dir, depth } = queue.shift();
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        if (visited >= MAX_SCOPE_SCAN_ENTRIES) break;
        visited += 1;
        const name = ent.name;
        if (!name || name.startsWith('.')) continue;
        const fullPath = join(dir, name);
        if (ent.isDirectory()) {
          if (depth < MAX_SCOPE_SCAN_DEPTH && !SCAN_SKIP_DIRS.has(name.toLowerCase())) {
            queue.push({ dir: fullPath, depth: depth + 1 });
          }
          continue;
        }
        if (!ent.isFile()) continue;
        const ext = getDeliverableExtension(fullPath);
        if (!STRONG_DELIVERABLE_EXTS.has(ext)) continue;
        if (isFilteredDeliverablePath(fullPath)) continue;
        const key = fileKeyForMap(fullPath);
        if (seen.has(key) || inputKeys.has(key)) continue;
        let st;
        try {
          st = statSync(fullPath);
        } catch {
          continue;
        }
        if (!st.isFile()) continue;
        const mtimeMs = Number.isFinite(st.mtimeMs) ? st.mtimeMs : 0;
        if (mtimeMs < windowStartMs || (windowEndMs > 0 && mtimeMs > windowEndMs)) continue;
        seen.add(key);
        discovered.push({ path: fullPath, mtimeMs });
      }
    }
  }
  return discovered;
}

function fileKeyForMap(filePath = '') {
  return process.platform === 'win32' ? filePath.toLowerCase() : filePath;
}

function isStepConfirmed(step, fallbackNonEmpty = false) {
  const status = step?.status || step?.metadata?.status;
  return status === 3 || status === 'CORTEX_STEP_STATUS_DONE' || (!status && fallbackNonEmpty);
}

function inspectExistingRegularFile(filePath) {
  try {
    const st = statSync(filePath);
    if (!st.isFile()) return { exists: false, mtimeMs: 0 };
    return { exists: true, mtimeMs: Number.isFinite(st.mtimeMs) ? st.mtimeMs : 0 };
  } catch {
    return { exists: false, mtimeMs: 0 };
  }
}

function isFilteredDeliverablePath(filePath) {
  if (!filePath || EXCLUDED_OUTPUT_DIR_RE.test(filePath)) return true;
  if (PAGE_PREVIEW_IMAGE_RE.test(filePath)) return true;
  if (HELPER_IMAGE_NAME_RE.test(basename(filePath))) return true;
  return false;
}

function isLikelyReadOnlyCommand(commandLine = '') {
  const raw = String(commandLine || '').trim();
  if (!raw || COMMAND_WRITE_HINT_RE.test(raw)) return false;
  const segments = raw
    .split(/[;|&]+/)
    .map(seg => seg.trim())
    .filter(Boolean);
  if (segments.length === 0) return false;
  return segments.every(seg => READONLY_CMD_HEAD_RE.test(seg));
}

function getRunTemplateKey(filePath = '') {
  const norm = String(filePath || '').replace(/\\/g, '/');
  const key = process.platform === 'win32' ? norm.toLowerCase() : norm;
  const m = key.match(RUN_PATH_SEGMENT_RE);
  return m ? `${m[1]}*${m[3]}` : '';
}

function resolveConversationStartMs(steps = []) {
  let earliest = Infinity;
  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const candidates = [
      step.metadata?.startedAt,
      step.metadata?.createdAt,
      step.metadata?.completedAt,
      step.created_at,
    ];
    for (const raw of candidates) {
      if (!raw) continue;
      const ms = Date.parse(raw);
      if (Number.isFinite(ms) && ms > 0 && ms < earliest) earliest = ms;
    }
  }
  return Number.isFinite(earliest) ? earliest : 0;
}

function tokenizeCommandLine(commandLine = '') {
  const tokens = [];
  const src = String(commandLine || '');
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = re.exec(src)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3] ?? '');
  }
  return tokens;
}

function collectCommandFlagPaths(commandLine = '', baseDir = '') {
  const inputs = [];
  const outputs = [];
  const tokens = tokenizeCommandLine(commandLine);
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!tok) continue;
    const eqIdx = tok.indexOf('=');
    if (eqIdx > 0) {
      const flag = tok.slice(0, eqIdx);
      const val = tok.slice(eqIdx + 1);
      if (COMMAND_INPUT_FLAG_RE.test(flag)) {
        const p = normalizeLocalCandidatePath(val, baseDir);
        if (p) inputs.push(p);
      } else if (COMMAND_OUTPUT_FLAG_RE.test(flag)) {
        const p = normalizeLocalCandidatePath(val, baseDir);
        if (p) outputs.push(p);
      }
      continue;
    }
    if (COMMAND_INPUT_FLAG_RE.test(tok) && i + 1 < tokens.length) {
      const p = normalizeLocalCandidatePath(tokens[i + 1], baseDir);
      if (p) inputs.push(p);
      i += 1;
    } else if (COMMAND_OUTPUT_FLAG_RE.test(tok) && i + 1 < tokens.length) {
      const p = normalizeLocalCandidatePath(tokens[i + 1], baseDir);
      if (p) outputs.push(p);
      i += 1;
    }
  }
  return { inputs, outputs };
}

function collectJsonOutputCandidates(node, out, baseDir = '') {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonOutputCandidates(item, out, baseDir);
    return;
  }
  const statusVal = String(node.status ?? node.result_status ?? '').toLowerCase();
  if (statusVal === 'failed' || statusVal === 'error' || node.ok === false) return;
  for (const [k, v] of Object.entries(node)) {
    const keyLower = k.toLowerCase();
    if (JSON_OUTPUT_KEYS.has(keyLower)) {
      if (typeof v === 'string') {
        const p = normalizeLocalCandidatePath(v, baseDir);
        if (p) out.push(p);
      } else if (Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === 'string') {
            const p = normalizeLocalCandidatePath(item, baseDir);
            if (p) out.push(p);
          } else if (item && typeof item === 'object') {
            collectJsonOutputCandidates(item, out, baseDir);
          }
        }
      }
    } else if (v && typeof v === 'object') {
      collectJsonOutputCandidates(v, out, baseDir);
    }
  }
}

function extractPathsFromOutputText(text = '', { fileUriOnly = false, baseDir = '' } = {}) {
  const found = [];
  const seen = new Map();
  const pushPath = (raw, explicit = false) => {
    const p = normalizeLocalCandidatePath(raw, baseDir);
    if (!p) return;
    const key = fileKeyForMap(p);
    const prev = seen.get(key);
    if (prev) {
      if (explicit) prev.explicit = true;
      return;
    }
    const item = { path: p, explicit };
    seen.set(key, item);
    found.push(item);
  };

  const src = String(text || '');
  // 1) Markdown file:// links & explicit file:// URIs
  const fileUriRe = /file:\/\/\/[^\s<>"')\]`]+/gi;
  let m;
  while ((m = fileUriRe.exec(src)) !== null) {
    pushPath(m[0], false);
  }
  if (fileUriOnly) return found;

  // 2) Structured JSON lines/blocks in command output
  for (const line of src.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.length <= MAX_JSON_LINE_PARSE_LEN && trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        const jsonPaths = [];
        collectJsonOutputCandidates(parsed, jsonPaths, baseDir);
        for (const jp of jsonPaths) pushPath(jp, true);
      } catch {}
    }
    if (trimmed.length > MAX_BARE_LINE_SCAN_LEN || !OUTPUT_LINE_HINT_RE.test(trimmed)) continue;
    const winQuotedRe = /["']([A-Za-z]:[\\/][^"'\r\n]+?\.(?:tar\.gz|[A-Za-z0-9]{1,10}))["']/g;
    while ((m = winQuotedRe.exec(trimmed)) !== null) pushPath(m[1], false);
    const winBareRe = /([A-Za-z]:[\\/][^"'\r\n<>|?*]+?\.(?:tar\.gz|[A-Za-z0-9]{1,10}))(?=$|[\s"'<>()[\]|;,.])/g;
    while ((m = winBareRe.exec(trimmed)) !== null) pushPath(m[1], false);
    const posixRe = /(?:^|[\s:=("'])\/([^\s"'<>()[\]|;,]+?\.(?:tar\.gz|[A-Za-z0-9]{1,10}))(?=$|[\s"'<>()[\]|;,.])/g;
    while ((m = posixRe.exec(trimmed)) !== null) pushPath('/' + m[1], false);
    if (baseDir) {
      const relQuotedRe = /["']((?:\.\.?[\\/])?[^"':*?<>\r\n]+?\.(?:tar\.gz|[A-Za-z0-9]{1,10}))["']/g;
      while ((m = relQuotedRe.exec(trimmed)) !== null) pushPath(m[1], false);
      const relBareRe = /(?:^|[\s:=([])((?:\.\.?[\\/])?[A-Za-z0-9_\u4e00-\u9fff][A-Za-z0-9_.\u4e00-\u9fff\\/ -]*?\.(?:tar\.gz|[A-Za-z0-9]{1,10}))(?=$|[\s"'<>()[\]|;,.])/g;
      while ((m = relBareRe.exec(trimmed)) !== null) pushPath(m[1], false);
    }
  }
  return found;
}

function extractViewFilePath(step) {
  const rawUri = step?.viewFile?.absolutePathUri || step?.viewFile?.path?.absoluteUri || '';
  if (rawUri) return normalizeLocalCandidatePath(rawUri);
  const tc = step?.metadata?.toolCall || step?.toolCall;
  if (tc && typeof tc === 'object') {
    const p = tc.arguments?.Path ?? tc.args?.Path ?? tc.arguments?.AbsolutePath ?? tc.args?.AbsolutePath;
    if (typeof p === 'string') return normalizeLocalCandidatePath(p);
    if (typeof tc.argumentsJson === 'string' && tc.argumentsJson.trim()) {
      try {
        const parsed = JSON.parse(tc.argumentsJson);
        const jp = parsed?.Path || parsed?.AbsolutePath || parsed?.path;
        if (typeof jp === 'string') return normalizeLocalCandidatePath(jp);
      } catch {}
    }
  }
  return '';
}

function classifyDeliverableTier(entry, isInputOnly) {
  if (!entry?.exists || isInputOnly) return 0;
  const ext = getDeliverableExtension(entry.path);
  if (!ext) return 0;
  if (STRONG_DELIVERABLE_EXTS.has(ext)) return 2;
  if (!SECONDARY_DELIVERABLE_EXTS.has(ext)) return 0;
  if (isFilteredDeliverablePath(entry.path)) return 0;
  if (entry.fromCommand) return 1;
  return 0;
}

function collectConversationEdits(steps, options = {}) {
  const safeSteps = Array.isArray(steps) ? steps : [];
  const workspacePath = String(options?.workspacePath || '').trim();
  const conversationStartMs = resolveConversationStartMs(safeSteps);
  const fileMap = new Map();
  const inputKeys = new Set();
  const explicitOutputKeys = new Set();
  const editedDirs = [];
  let firstWriteCmdMs = Infinity;
  let lastWriteCmdMs = 0;

  const ensureCandidateEntry = (filePath, { updatedAt = '', fromCommand = false, fromResponse = false, explicitOutput = false, strongOnly = false } = {}) => {
    if (!filePath || isFilteredDeliverablePath(filePath)) return;
    const ext = getDeliverableExtension(filePath);
    const isStrong = STRONG_DELIVERABLE_EXTS.has(ext);
    const isSecondary = SECONDARY_DELIVERABLE_EXTS.has(ext);
    if (!isStrong && !isSecondary) return;
    const key = fileKeyForMap(filePath);
    const existing = fileMap.get(key);
    if (strongOnly && !isStrong && !existing) return;

    const disk = inspectExistingRegularFile(filePath);
    if (!disk.exists) return;

    // Require generated/delivered files (not directly edited by CODE_ACTION) to be written during this conversation
    if (!existing?.editedByAgent && conversationStartMs > 0 && disk.mtimeMs > 0 && disk.mtimeMs < conversationStartMs - CONVERSATION_MTIME_TOLERANCE_MS) {
      return;
    }

    if (explicitOutput) explicitOutputKeys.add(key);

    if (existing) {
      existing.exists = true;
      existing.mtimeMs = disk.mtimeMs;
      if (fromCommand) {
        existing.fromCommand = true;
        if (updatedAt) existing.updatedAt = updatedAt;
      }
      if (fromResponse) {
        existing.fromResponse = true;
        existing.referencedInResponse = true;
        if (!existing.updatedAt && updatedAt) existing.updatedAt = updatedAt;
      }
      return;
    }

    const fallbackTime = disk.mtimeMs ? new Date(disk.mtimeMs).toISOString() : '';
    fileMap.set(key, {
      path: filePath,
      name: basename(filePath),
      dir: dirname(filePath),
      status: 'A',
      additions: 0,
      deletions: 0,
      editCount: 0,
      updatedAt: updatedAt || fallbackTime,
      mtimeMs: disk.mtimeMs,
      exists: true,
      editedByAgent: false,
      fromCommand,
      fromResponse,
      referencedInResponse: fromResponse,
    });
  };

  for (const step of safeSteps) {
    if (!step || typeof step !== 'object') continue;

    if (step.type === 'CORTEX_STEP_TYPE_VIEW_FILE') {
      const vp = extractViewFilePath(step);
      if (vp) inputKeys.add(fileKeyForMap(vp));
      continue;
    }

    if (step.type === 'CORTEX_STEP_TYPE_USER_INPUT' || step.type === 'USER_INPUT') {
      const rawContent = String(step.userInput?.userResponse || step.content || '');
      for (const item of extractPathsFromOutputText(rawContent, { fileUriOnly: true })) {
        inputKeys.add(fileKeyForMap(item.path));
      }
      const media = Array.isArray(step.userInput?.media) ? step.userInput.media : (Array.isArray(step.media) ? step.media : []);
      for (const item of media) {
        const mp = normalizeLocalCandidatePath(item?.uri || item?.path || '');
        if (mp) inputKeys.add(fileKeyForMap(mp));
      }
      continue;
    }

    if (step.type === 'CORTEX_STEP_TYPE_CODE_ACTION' && !step.error) {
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

      const key = fileKeyForMap(filePath);
      const isCreate = Boolean(spec.createFile) && !spec.createFile?.overwrite;
      const rawLines = Array.isArray(ca.actionResult?.edit?.diff?.unifiedDiff?.lines)
        ? ca.actionResult.edit.diff.unifiedDiff.lines
        : [];

      let add = 0;
      let del = 0;
      for (const ln of rawLines) {
        const t = String(ln?.type || '');
        if (t.includes('INSERT')) add += 1;
        else if (t.includes('DELETE')) del += 1;
      }

      if (!isStepConfirmed(step, add > 0 || del > 0)) continue;

      const updatedAt = String(step.metadata?.completedAt || step.metadata?.createdAt || '');
      const existing = fileMap.get(key);
      explicitOutputKeys.add(key);
      editedDirs.push(dirname(filePath));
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
        editedByAgent: true,
        fromCommand: Boolean(existing?.fromCommand),
        fromResponse: Boolean(existing?.fromResponse),
        referencedInResponse: Boolean(existing?.referencedInResponse),
      });
      continue;
    }

    if (step.type === 'CORTEX_STEP_TYPE_RUN_COMMAND' && !step.error && isStepConfirmed(step)) {
      const rc = step.runCommand || {};
      const exitCode = rc.exitCode;
      const cmdLine = rc.commandLine || '';
      const baseDir = resolveCommandBaseDir(rc, workspacePath);
      const { inputs, outputs } = collectCommandFlagPaths(cmdLine, baseDir);
      for (const ip of inputs) inputKeys.add(fileKeyForMap(ip));
      if (exitCode !== undefined && exitCode !== 0) continue;
      if (outputs.length === 0 && isLikelyReadOnlyCommand(cmdLine)) continue;

      const startMs = Date.parse(step.metadata?.startedAt || step.metadata?.createdAt || step.metadata?.completedAt || '');
      const endMs = Date.parse(step.metadata?.completedAt || step.metadata?.createdAt || '');
      if (Number.isFinite(startMs) && startMs > 0 && startMs < firstWriteCmdMs) firstWriteCmdMs = startMs;
      if (Number.isFinite(endMs) && endMs > lastWriteCmdMs) lastWriteCmdMs = endMs;

      const updatedAt = String(step.metadata?.completedAt || step.metadata?.createdAt || '');
      for (const op of outputs) {
        ensureCandidateEntry(op, { updatedAt, fromCommand: true, explicitOutput: true });
      }
      const outText = rc.combinedOutput?.full || rc.stdout || '';
      for (const op of extractPathsFromOutputText(outText, { fileUriOnly: false, baseDir })) {
        ensureCandidateEntry(op.path, { updatedAt, fromCommand: true, explicitOutput: op.explicit });
      }
      continue;
    }

    if ((step.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' || step.type === 'PLANNER_RESPONSE') && !step.error && isStepConfirmed(step, true)) {
      const respText = String(step.plannerResponse?.response || step.plannerResponse?.modifiedResponse || step.content || '');
      if (!respText) continue;
      const updatedAt = String(step.metadata?.completedAt || step.metadata?.createdAt || step.created_at || '');
      for (const rp of extractPathsFromOutputText(respText, { fileUriOnly: true })) {
        ensureCandidateEntry(rp.path, { updatedAt, fromResponse: true, strongOnly: true });
      }
    }
  }

  // Lightweight scoped scan for strong deliverables written silently during this conversation's write commands
  if (Number.isFinite(firstWriteCmdMs) && firstWriteCmdMs > 0) {
    const scopeRoots = deriveScopeRoots(workspacePath, editedDirs);
    if (scopeRoots.length > 0) {
      const windowStartMs = Math.max(conversationStartMs || firstWriteCmdMs, firstWriteCmdMs) - 5_000;
      const windowEndMs = lastWriteCmdMs > 0 ? lastWriteCmdMs + 30_000 : Date.now() + 5_000;
      for (const found of scanScopeStrongDeliverablesCached(scopeRoots, { windowStartMs, windowEndMs, inputKeys })) {
        const key = fileKeyForMap(found.path);
        if (fileMap.has(key)) continue;
        ensureCandidateEntry(found.path, {
          updatedAt: new Date(found.mtimeMs).toISOString(),
          fromCommand: true,
          explicitOutput: true,
        });
      }
    }
  }

  const rawFiles = Array.from(fileMap.entries()).flatMap(([key, entry]) => {
    const isInputOnly = inputKeys.has(key) && !explicitOutputKeys.has(key);
    if (isInputOnly && !entry.editedByAgent) return [];
    const deliverableTier = classifyDeliverableTier(entry, isInputOnly);
    const deliverable = deliverableTier > 0;
    const ext = getDeliverableExtension(entry.path);
    const source = entry.editedByAgent ? 'edit' : (entry.fromCommand ? 'command' : 'response');
    return [{
      path: entry.path,
      name: entry.name,
      dir: entry.dir,
      status: entry.status,
      additions: entry.additions,
      deletions: entry.deletions,
      editCount: entry.editCount,
      updatedAt: entry.updatedAt,
      mtimeMs: entry.mtimeMs || 0,
      exists: entry.exists,
      source,
      deliverable,
      deliverableTier,
      deliverableKind: deliverable ? ext.replace(/^\./, '').toUpperCase() : '',
      referencedInResponse: Boolean(entry.referencedInResponse),
      superseded: false,
    }];
  });

  // Demote earlier superseded runs sharing the same /runs/<id>/... deliverable template
  const runGroups = new Map();
  for (const item of rawFiles) {
    if (item.deliverableTier <= 0) continue;
    const tmpl = getRunTemplateKey(item.path);
    if (!tmpl) continue;
    if (!runGroups.has(tmpl)) runGroups.set(tmpl, []);
    runGroups.get(tmpl).push(item);
  }
  for (const group of runGroups.values()) {
    if (group.length <= 1) continue;
    group.sort((a, b) =>
      ((Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0))
      || (Number(b.referencedInResponse) - Number(a.referencedInResponse))
      || ((b.mtimeMs || 0) - (a.mtimeMs || 0))
    );
    for (let i = 1; i < group.length; i += 1) {
      group[i].superseded = true;
      group[i].deliverable = false;
      group[i].deliverableTier = 0;
      group[i].deliverableKind = '';
    }
  }

  const files = rawFiles.map(({ mtimeMs, ...rest }) => rest).sort((a, b) =>
    (b.deliverableTier - a.deliverableTier)
    || (b.deliverableTier > 0 ? Number(b.exists) - Number(a.exists) : 0)
    || ((Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0))
    || (Number(b.referencedInResponse) - Number(a.referencedInResponse))
  );

  return { files };
}

function parseStepsPayload(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
      if (Array.isArray(parsed?.steps)) return parsed.steps;
    } catch {}
  }
  return null;
}

function extractStepsFromToolCall(tc) {
  if (!tc || tc.name !== 'update_steps') return null;
  const fromArgs = parseStepsPayload(tc.arguments?.steps ?? tc.args?.steps);
  if (fromArgs) return fromArgs;
  if (typeof tc.argumentsJson === 'string' && tc.argumentsJson.trim()) {
    try {
      const parsed = JSON.parse(tc.argumentsJson);
      return parseStepsPayload(parsed?.steps ?? parsed);
    } catch {}
  }
  return null;
}

function stepTimestampMs(step) {
  if (!step || typeof step !== 'object') return 0;
  const candidates = [
    step.metadata?.completedAt,
    step.metadata?.finishedGeneratingAt,
    step.metadata?.startedAt,
    step.metadata?.viewableAt,
    step.metadata?.createdAt,
    step.created_at,
    step.updated_at,
  ];
  let best = 0;
  for (const raw of candidates) {
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms > best) best = ms;
  }
  return best;
}

function collectLatestSteps(steps) {
  const empty = { items: [], done: 0, total: 0, updatedAtMs: 0 };
  if (!Array.isArray(steps) || steps.length === 0) return empty;
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (!step || typeof step !== 'object') continue;
    let rawList = parseStepsPayload(step.updateSteps?.steps)
      || extractStepsFromToolCall(step.metadata?.toolCall || step.toolCall);
    if (!rawList) {
      const callArrays = [step.plannerResponse?.toolCalls, step.toolCalls, step.tool_calls];
      for (const calls of callArrays) {
        if (!Array.isArray(calls)) continue;
        for (let j = calls.length - 1; j >= 0; j -= 1) {
          rawList = extractStepsFromToolCall(calls[j]);
          if (rawList) break;
        }
        if (rawList) break;
      }
    }
    if (!Array.isArray(rawList) || rawList.length === 0) continue;
    const items = [];
    let done = 0;
    for (const entry of rawList) {
      if (!entry || typeof entry !== 'object') continue;
      const title = String(entry.title || '').trim();
      if (!title) continue;
      const status = String(entry.status || 'pending').trim().toLowerCase() || 'pending';
      if (status === 'done') done += 1;
      items.push({ title, status });
    }
    if (items.length > 0) return { items, done, total: items.length, updatedAtMs: stepTimestampMs(step) };
  }
  return empty;
}

function parseTaskMdChecklist(markdown) {
  const lines = String(markdown || '').split(/\r?\n/);
  const matches = [];
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^(\s*)[-*+]\s+\[([ xX/\-])\]\s+(.+)/);
    if (!match) continue;
    const mark = match[2];
    const status = /x/i.test(mark) ? 'done' : /[/\-]/.test(mark) ? 'in_progress' : 'pending';
    const title = match[3].replace(/\*\*|`/g, '').trim();
    if (!title) continue;
    matches.push({ depth: match[1].length, status, title });
  }
  const items = matches
    .filter((task, index) => !matches[index + 1] || matches[index + 1].depth <= task.depth)
    .map(({ title, status }) => ({ title, status }));
  const done = items.filter((item) => item.status === 'done').length;
  return { items, done, total: items.length };
}

function readStepsFromTaskMd(conversationId) {
  const empty = { items: [], done: 0, total: 0, updatedAtMs: 0 };
  const cid = String(conversationId || '').trim();
  if (!cid || cid.includes('/') || cid.includes('\\') || cid.includes('..')) return empty;
  try {
    const taskPath = join(resolveAppDataDir(), 'brain', cid, 'task.md');
    if (!existsSync(taskPath)) return empty;
    const stat = statSync(taskPath);
    const parsed = parseTaskMdChecklist(readFileSync(taskPath, 'utf8'));
    return {
      ...parsed,
      updatedAtMs: Number.isFinite(stat?.mtimeMs) ? stat.mtimeMs : 0,
    };
  } catch {}
  return empty;
}

function extractFocusFromToolCall(tc) {
  if (!tc || typeof tc !== 'object') return '';
  const name = String(tc.name || '').trim();
  if (name !== 'update_focus' && !/(?:^|[:.])update_focus$/.test(name)) return '';
  let rawFocus = tc.arguments?.focus ?? tc.args?.focus;
  if (rawFocus === undefined && typeof tc.argumentsJson === 'string' && tc.argumentsJson.trim()) {
    try {
      const parsed = JSON.parse(tc.argumentsJson);
      rawFocus = parsed?.focus;
    } catch {}
  }
  if (typeof rawFocus === 'string' && rawFocus.startsWith('"') && rawFocus.endsWith('"')) {
    try {
      const decoded = JSON.parse(rawFocus);
      if (typeof decoded === 'string') rawFocus = decoded;
    } catch {}
  }
  return typeof rawFocus === 'string' ? rawFocus.trim() : '';
}

function collectLatestFocus(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return '';
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (!step || typeof step !== 'object') continue;
    if (typeof step.updateFocus?.focus === 'string' && step.updateFocus.focus.trim()) {
      return step.updateFocus.focus.trim();
    }
    const direct = extractFocusFromToolCall(step.metadata?.toolCall || step.toolCall);
    if (direct) return direct;
    const callArrays = [step.plannerResponse?.toolCalls, step.toolCalls, step.tool_calls];
    for (const calls of callArrays) {
      if (!Array.isArray(calls)) continue;
      for (let j = calls.length - 1; j >= 0; j -= 1) {
        const focus = extractFocusFromToolCall(calls[j]);
        if (focus) return focus;
      }
    }
  }
  return '';
}

function clearTranscriptCache() {
  transcriptCache.clear();
}

function readEdgeFingerprint(fd, size) {
  if (size <= 0) return '';
  const headLen = Math.min(256, size);
  const tailLen = Math.min(256, size);
  const head = Buffer.allocUnsafe(headLen);
  readSync(fd, head, 0, headLen, 0);
  if (size <= 256) return head.toString('hex');
  const tail = Buffer.allocUnsafe(tailLen);
  readSync(fd, tail, 0, tailLen, size - tailLen);
  return `${head.toString('hex')}:${tail.toString('hex')}`;
}

function parseJsonlBuffer(text, entries) {
  const lines = text.split(/\r?\n/);
  const trailing = lines.pop() || '';
  for (const line of lines) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); } catch {}
  }
  return trailing;
}

function readTranscriptIncremental(conversationId, options = {}) {
  const cid = String(conversationId || '').trim();
  const customPath = String(options.logPath || '').trim();
  if (!customPath && (!cid || cid.includes('/') || cid.includes('\\') || cid.includes('..'))) {
    return { entries: [], cacheHit: false, incremental: false };
  }
  const logPath = customPath || join(resolveAppDataDir(), 'brain', cid, '.system_generated', 'logs', 'transcript.jsonl');
  if (!existsSync(logPath)) return { entries: [], cacheHit: false, incremental: false };

  const cacheKey = customPath || cid;
  let st;
  try {
    st = statSync(logPath, { bigint: true });
  } catch {
    return { entries: [], cacheHit: false, incremental: false };
  }
  const size = Number(st.size);
  const dev = st.dev;
  const ino = st.ino;
  const mtimeNs = st.mtimeNs;
  const cached = transcriptCache.get(cacheKey);

  if (cached && cached.dev === dev && cached.ino === ino && cached.size === size && cached.mtimeNs === mtimeNs) {
    transcriptCache.delete(cacheKey);
    transcriptCache.set(cacheKey, cached);
    return { entries: cached.entries, cacheHit: true, incremental: false };
  }

  let fd;
  try {
    fd = openSync(logPath, 'r');
    if (cached && cached.dev === dev && cached.ino === ino && size >= cached.stableOffset && cached.stableOffset > 0) {
      const fp = readEdgeFingerprint(fd, cached.stableOffset);
      if (fp === cached.fingerprint) {
        const deltaLen = size - cached.stableOffset;
        const entries = cached.entries.slice();
        let trailing = cached.trailing;
        let nextStableOffset = cached.stableOffset;
        if (deltaLen > 0) {
          const buf = Buffer.allocUnsafe(deltaLen);
          readSync(fd, buf, 0, deltaLen, cached.stableOffset);
          trailing = parseJsonlBuffer(trailing + buf.toString('utf8'), entries);
          nextStableOffset = size - Buffer.byteLength(trailing, 'utf8');
        }
        const nextFp = nextStableOffset === cached.stableOffset ? cached.fingerprint : readEdgeFingerprint(fd, nextStableOffset);
        const updated = { dev, ino, mtimeNs, size, stableOffset: nextStableOffset, fingerprint: nextFp, trailing, entries };
        transcriptCache.delete(cacheKey);
        transcriptCache.set(cacheKey, updated);
        return { entries, cacheHit: false, incremental: true };
      }
    }

    const buf = Buffer.allocUnsafe(size);
    if (size > 0) readSync(fd, buf, 0, size, 0);
    const entries = [];
    const trailing = parseJsonlBuffer(buf.toString('utf8'), entries);
    const stableOffset = size - Buffer.byteLength(trailing, 'utf8');
    const fingerprint = readEdgeFingerprint(fd, stableOffset);
    const next = { dev, ino, mtimeNs, size, stableOffset, fingerprint, trailing, entries };
    if (transcriptCache.size >= MAX_TRANSCRIPT_CACHE) {
      const oldest = transcriptCache.keys().next().value;
      if (oldest) transcriptCache.delete(oldest);
    }
    transcriptCache.set(cacheKey, next);
    return { entries, cacheHit: false, incremental: false };
  } catch {
    return { entries: [], cacheHit: false, incremental: false };
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

function readProgressFromTranscript(conversationId) {
  const emptySteps = { items: [], done: 0, total: 0, updatedAtMs: 0 };
  const { entries } = readTranscriptIncremental(conversationId);
  if (!entries.length) return { steps: emptySteps, focus: '', entries: [] };
  let latestSteps = emptySteps;
  let latestFocus = '';
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const parsed = entries[i];
    if (!parsed || typeof parsed !== 'object') continue;
    if (latestSteps.items.length === 0) {
      const result = collectLatestSteps([parsed]);
      if (result.items.length > 0) {
        const parsedCreated = parsed?.created_at ? Date.parse(parsed.created_at) : NaN;
        latestSteps = {
          ...result,
          updatedAtMs: Number.isFinite(parsedCreated) && parsedCreated > 0 ? parsedCreated : 0,
        };
      }
    }
    if (!latestFocus) {
      const focus = collectLatestFocus([parsed]);
      if (focus) latestFocus = focus;
    }
    if (latestSteps.items.length > 0 && latestFocus) break;
  }
  return { steps: latestSteps, focus: latestFocus, entries };
}

function classifyRetryReason(raw = '') {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (/stream\s+idle\s+timeout|stream\s+reading\s+error\b.*(?:unexpected\s+eof|context\s+deadline\s+exceeded|idle\s+timeout)/i.test(text)) {
    return { code: 'stream-stall', zh: '流式断流超时 (EOF/Idle)', en: 'Stream stall timeout (EOF/Idle)' };
  }
  if (/unexpected\s+eof|\beof\b|connection\s+reset|broken\s+pipe/i.test(text)) {
    return { code: 'eof', zh: '网络连接中断 (EOF)', en: 'Connection dropped (EOF)' };
  }
  if (/context\s+deadline\s+exceeded|timeout|timed\s*out/i.test(text)) {
    return { code: 'timeout', zh: '请求超时', en: 'Request timeout' };
  }
  if (/\b429\b|resource_exhausted|rate\s*limit|too\s+many\s+requests|quota/i.test(text)) {
    return { code: 'rate-limit', zh: '限流或配额不足 (429)', en: 'Rate limited or quota (429)' };
  }
  if (/\b503\b|\b502\b|\b504\b|unavailable|overloaded|capacity|high\s+demand/i.test(text)) {
    return { code: 'unavailable', zh: '上游服务繁忙 (503)', en: 'Upstream busy (503)' };
  }
  if (/\b403\b|region|location|country|not\s+available\s+in\s+your|unsupported/i.test(text)) {
    return { code: 'region', zh: '地区或权限受限', en: 'Region or access restricted' };
  }
  if (/econnrefused|proxy|tls|handshake|dns|no\s+such\s+host|network/i.test(text)) {
    return { code: 'connection', zh: '代理或网络连接异常', en: 'Proxy or network error' };
  }
  const compact = text.slice(0, 50);
  return { code: 'other', zh: compact, en: compact };
}

function buildLiveProgress({ summary = null, steps = [], resolvedSteps = null, now = Date.now(), stepsTruncated = false } = {}) {
  const statusStr = String(summary?.status || '');
  const active = /^CASCADE_RUN_STATUS_(RUNNING|BUSY|CANCELING)$/.test(statusStr);
  const list = Array.isArray(steps) ? steps : [];

  let turnStartIdx = 0;
  let turnStartMs = 0;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const t = String(list[i]?.type || '');
    if (t === 'CORTEX_STEP_TYPE_USER_INPUT' || t === 'USER_INPUT') {
      turnStartIdx = i;
      const ts = stepTimestampMs(list[i]);
      if (ts > 0) turnStartMs = ts;
      break;
    }
  }
  const turnSteps = list.slice(turnStartIdx);
  if (!turnStartMs && turnSteps[0]) {
    const ts = stepTimestampMs(turnSteps[0]);
    if (ts > 0) turnStartMs = ts;
  }

  const isMetaTool = (name) => /(?:^|[:.])(?:update_focus|update_steps)$/.test(String(name || '').trim());
  const toolRecords = [];
  let lastActivityMs = turnStartMs;
  let waitingTool = '';
  let activeSubagent = false;
  let errorCount = 0;
  let lastErrorText = '';
  let lastErrorStepIdx = -1;
  let lastDonePlannerIdx = -1;

  for (let i = 0; i < turnSteps.length; i += 1) {
    const s = turnSteps[i];
    if (!s || typeof s !== 'object') continue;
    const sType = String(s.type || '');
    const sStatus = String(s.status || s.metadata?.status || '');
    const createdMs = Date.parse(s.metadata?.startedAt || s.metadata?.createdAt || s.created_at || '');
    const completedMs = Date.parse(s.metadata?.completedAt || '');
    const stepMs = stepTimestampMs(s);
    if (stepMs > lastActivityMs) lastActivityMs = stepMs;

    if (s.error || sType === 'CORTEX_STEP_TYPE_ERROR_MESSAGE' || sType === 'ERROR_MESSAGE' || /ERROR|FAILED/i.test(sStatus)) {
      errorCount += 1;
      lastErrorStepIdx = i;
      lastErrorText = String(s.error?.message || s.errorMessage?.message || s.content || '').trim() || lastErrorText;
    }

    const tc = s.metadata?.toolCall || s.toolCall;
    const toolName = String(tc?.name || '').trim();
    if (toolName && !isMetaTool(toolName)) {
      const isWaiting = /WAITING/i.test(sStatus);
      const isRunning = /GENERATING|QUEUED|PENDING|RUNNING/i.test(sStatus);
      const isFailed = Boolean(s.error) || /ERROR|FAILED/i.test(sStatus);
      const status = isFailed ? 'failed' : (isWaiting || isRunning ? 'running' : 'done');
      if (isWaiting && !waitingTool) waitingTool = toolName;
      if (toolName === 'invoke_subagent' && isRunning) activeSubagent = true;
      const durationMs = Number.isFinite(createdMs) && Number.isFinite(completedMs) && completedMs >= createdMs
        ? completedMs - createdMs
        : (isRunning && Number.isFinite(createdMs) ? Math.max(0, now - createdMs) : null);
      toolRecords.push({ name: toolName, status, durationMs });
    }

    if ((sType === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' || sType === 'PLANNER_RESPONSE') && !/GENERATING|RUNNING|PENDING/i.test(sStatus)) {
      lastDonePlannerIdx = i;
    }
  }

  let recentTools = toolRecords.slice(-4);
  const runningOutside = toolRecords.slice(0, -4).filter(t => t.status === 'running');
  if (runningOutside.length > 0) {
    recentTools = [...runningOutside.slice(-2), ...recentTools].slice(-4);
  }

  let phase = 'idle';
  let phaseDetail = '';
  let retrySummary = null;
  if (active) {
    const runningTool = [...toolRecords].reverse().find(t => t.status === 'running');
    const lastStep = turnSteps.at(-1);
    const lastType = String(lastStep?.type || '');
    const lastStatus = String(lastStep?.status || lastStep?.metadata?.status || '');
    if (waitingTool) {
      phase = 'waiting';
      phaseDetail = waitingTool;
    } else if (errorCount > 0 && lastErrorStepIdx > lastDonePlannerIdx) {
      phase = 'retrying';
      retrySummary = classifyRetryReason(lastErrorText);
      phaseDetail = retrySummary?.zh || '';
    } else if (activeSubagent) {
      phase = 'subagent';
    } else if (runningTool) {
      phase = 'tool';
      phaseDetail = runningTool.name;
    } else if ((lastType === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' || lastType === 'PLANNER_RESPONSE') && /GENERATING|RUNNING/i.test(lastStatus)) {
      phase = 'streaming';
    } else {
      phase = 'thinking';
    }
  }

  const summaryModMs = Date.parse(summary?.lastModifiedTime || '');
  if (Number.isFinite(summaryModMs) && summaryModMs > lastActivityMs) {
    lastActivityMs = summaryModMs;
  }

  const elapsedMs = active && turnStartMs > 0 ? Math.max(0, now - turnStartMs) : null;
  const silentMs = active && lastActivityMs > 0 ? Math.max(0, now - lastActivityMs) : null;
  const hasReliableClock = !stepsTruncated || (Number.isFinite(summaryModMs) && summaryModMs > 0);
  const stallSuspected = Boolean(
    active && hasReliableClock && (phase === 'streaming' || phase === 'thinking') &&
    silentMs !== null && silentMs >= STREAM_SILENT_WARN_MS
  );

  const items = Array.isArray(resolvedSteps?.items) ? resolvedSteps.items : [];
  const hasUnfinished = items.some(it => it.status === 'in_progress' || it.status === 'pending');
  const updatedAtMs = Number(resolvedSteps?.updatedAtMs || 0);
  const stale = Boolean(items.length > 0 && !hasUnfinished && turnStartMs > 0 && updatedAtMs > 0 && updatedAtMs < turnStartMs);

  return {
    active,
    phase,
    phaseDetail,
    elapsedMs,
    silentMs,
    stallSuspected,
    retryCount: phase === 'retrying' ? errorCount : 0,
    retrySummary,
    retryError: phase === 'retrying' ? lastErrorText.slice(0, 160) : '',
    recentTools,
    stale,
  };
}

function resolveCombinedSteps(nativeSteps, mdSteps, focus = '') {
  const hasNative = Array.isArray(nativeSteps?.items) && nativeSteps.items.length > 0;
  const hasMd = Array.isArray(mdSteps?.items) && mdSteps.items.length > 0;
  let chosen = { items: [], done: 0, total: 0, updatedAtMs: 0 };
  if (hasNative && hasMd) {
    const nativeTs = Number.isFinite(nativeSteps.updatedAtMs) ? nativeSteps.updatedAtMs : 0;
    const mdTs = Number.isFinite(mdSteps.updatedAtMs) ? mdSteps.updatedAtMs : 0;
    chosen = mdTs > nativeTs ? mdSteps : nativeSteps;
  } else if (hasNative) {
    chosen = nativeSteps;
  } else if (hasMd) {
    chosen = mdSteps;
  }
  return {
    items: chosen.items,
    done: chosen.done,
    total: chosen.total,
    updatedAtMs: Number(chosen.updatedAtMs || 0),
    focus: String(focus || '').trim(),
  };
}

function latestStepTimestampMs(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return 0;
  let best = 0;
  for (let i = steps.length - 1; i >= Math.max(0, steps.length - 12); i -= 1) {
    const ms = stepTimestampMs(steps[i]);
    if (ms > best) best = ms;
  }
  return best;
}

function mergeActivityItems(prevList = [], nextList = [], keyFn) {
  const merged = new Map();
  for (const item of Array.isArray(prevList) ? prevList : []) {
    if (!item || typeof item !== 'object') continue;
    const k = keyFn(item);
    if (k) merged.set(k, item);
  }
  for (const item of Array.isArray(nextList) ? nextList : []) {
    if (!item || typeof item !== 'object') continue;
    const k = keyFn(item);
    if (k) merged.set(k, item);
  }
  return Array.from(merged.values());
}

async function fetchTrajectoryStepsWithTail(conversationId, stepCount = 0, options = {}) {
  const fetcher = typeof options.fetcher === 'function' ? options.fetcher : callLanguageServer;
  const tailOnly = Boolean(options.tailOnly);
  const tailWindows = Array.isArray(options.tailWindows) && options.tailWindows.length > 0
    ? options.tailWindows
    : [80, 30, 12, 4, 1];
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 4500;
  const totalCount = Number(stepCount) > 0 ? Number(stepCount) : 0;

  const fetchTailWindow = async (minOffset = 0) => {
    if (totalCount <= 0) return { steps: [], offset: 0, reachedTail: false };
    const tried = new Set();
    let best = { steps: [], offset: 0, reachedTail: false };
    const candidates = [];
    for (const w of tailWindows) {
      candidates.push(Math.max(minOffset, totalCount - w));
    }
    for (let i = 0; i < candidates.length; i += 1) {
      const offset = candidates[i];
      if (tried.has(offset)) continue;
      tried.add(offset);
      const res = await fetcher('GetCascadeTrajectorySteps', { cascadeId: conversationId, stepOffset: offset }, timeoutMs);
      if (!res?.ok || !Array.isArray(res.data?.steps)) continue;
      const chunk = res.data.steps;
      if (chunk.length === 0) continue;
      const endOffset = offset + chunk.length;
      if (endOffset >= totalCount) {
        return { steps: chunk, offset, reachedTail: true };
      }
      if (endOffset > best.offset + best.steps.length) {
        best = { steps: chunk, offset, reachedTail: false };
      }
      // Also probe right after the truncated chunk in case the next step is not oversized
      if (!tried.has(endOffset) && endOffset < totalCount) {
        candidates.splice(i + 1, 0, endOffset);
      }
    }
    return best;
  };

  if (tailOnly && totalCount > 0) {
    const tail = await fetchTailWindow(0);
    return {
      ok: tail.steps.length > 0,
      steps: tail.steps,
      tailSteps: tail.steps,
      tailOffset: tail.offset || 0,
      reachedTail: tail.reachedTail,
      tailOnly: true,
    };
  }

  const res = await fetcher('GetCascadeTrajectorySteps', { cascadeId: conversationId }, timeoutMs);
  if (res?.ok && Array.isArray(res.data?.steps)) {
    const prefix = res.data.steps;
    if (totalCount <= 0 || prefix.length >= totalCount) {
      return { ok: true, steps: prefix, tailSteps: prefix, tailOffset: 0, reachedTail: true, tailOnly: false };
    }
    const tail = await fetchTailWindow(prefix.length);
    const tailSteps = tail.steps.length > 0 ? tail.steps : prefix;
    const tailOffset = tail.steps.length > 0 ? (tail.offset || 0) : 0;
    const steps = tail.steps.length > 0 ? [...prefix, ...tail.steps] : prefix;
    return { ok: true, steps, tailSteps, tailOffset, reachedTail: tail.reachedTail, tailOnly: false };
  }

  if (totalCount > 0) {
    const tail = await fetchTailWindow(0);
    return {
      ok: tail.steps.length > 0,
      steps: tail.steps,
      tailSteps: tail.steps,
      tailOffset: tail.offset || 0,
      reachedTail: tail.reachedTail,
      tailOnly: true,
    };
  }

  return { ok: false, steps: [], tailSteps: [], tailOffset: 0, reachedTail: false, tailOnly: false };
}

async function readConversationActivity(conversationId, summary, options = {}) {
  const stepCount = Number(summary?.stepCount || 0);
  const lastModifiedTime = summary?.lastModifiedTime || '';
  const statusStr = String(summary?.status || '');
  const workspacePath = String(options?.workspacePath || '').trim();
  const isActive = /^CASCADE_RUN_STATUS_(RUNNING|BUSY|CANCELING)$/.test(statusStr);
  const cached = conversationActivityCache.get(conversationId);
  if (cached && cached.status === statusStr && cached.stepCount === stepCount && cached.lastModifiedTime === lastModifiedTime &&
      cached.workspacePath === workspacePath &&
      !cached.skills.some(skill => skill.running) && (!isActive || Date.now() - cached.readAt < 6000)) {
    return cached;
  }

  const canTailOnly = Boolean(
    stepCount > 120 && cached && cached.workspacePath === workspacePath &&
    stepCount >= cached.stepCount && cached.files
  );
  const fetched = await fetchTrajectoryStepsWithTail(conversationId, stepCount, { tailOnly: canTailOnly });
  if (!fetched.ok) {
    const transcript = readProgressFromTranscript(conversationId);
    const mdSteps = readStepsFromTaskMd(conversationId);
    const resolvedSteps = resolveCombinedSteps(transcript.steps, mdSteps, transcript.focus);
    const progress = buildLiveProgress({ summary, steps: transcript.entries, resolvedSteps });
    return {
      files: cached?.files || [],
      skills: cached?.skills || [],
      stepTasks: cached?.stepTasks || [],
      steps: { ...resolvedSteps, stale: progress.stale },
      progress,
    };
  }

  const tailEdits = collectConversationEdits(fetched.tailSteps, { workspacePath });
  const tailSkills = getConversationSkills(fetched.tailSteps);
  const tailStepTasks = collectStepBackgroundTasks(fetched.tailSteps, conversationId, fetched.tailOffset || 0);
  const files = fetched.tailOnly && cached
    ? mergeActivityItems(cached.files, tailEdits.files, item => String(item.path || '').toLowerCase())
    : (fetched.steps.length > fetched.tailSteps.length
      ? collectConversationEdits(fetched.steps, { workspacePath }).files
      : tailEdits.files);
  const skills = fetched.tailOnly && cached
    ? mergeActivityItems(cached.skills, tailSkills, item => String(item.name || '').toLowerCase())
    : (fetched.steps.length > fetched.tailSteps.length ? getConversationSkills(fetched.steps) : tailSkills);
  const stepTasks = fetched.tailOnly && cached
    ? mergeActivityItems(cached.stepTasks, tailStepTasks, item => String(item.id || item.command || item.title || ''))
    : (fetched.steps.length > fetched.tailSteps.length
      ? collectStepBackgroundTasks(fetched.steps, conversationId, 0)
      : tailStepTasks);

  let nativeSteps = collectLatestSteps(fetched.tailSteps);
  let focus = collectLatestFocus(fetched.tailSteps);
  if (nativeSteps.items.length === 0 && fetched.steps.length > fetched.tailSteps.length) {
    nativeSteps = collectLatestSteps(fetched.steps);
  }
  if (!focus && fetched.steps.length > fetched.tailSteps.length) {
    focus = collectLatestFocus(fetched.steps);
  }
  if (nativeSteps.items.length === 0 && fetched.tailOnly && cached?.steps?.items?.length > 0) {
    nativeSteps = cached.steps;
  }
  if (!focus && fetched.tailOnly && cached?.steps?.focus) {
    focus = cached.steps.focus;
  }

  let progressSteps = fetched.tailSteps;
  let stepsTruncated = !fetched.reachedTail;
  if (!fetched.reachedTail || nativeSteps.items.length === 0 || !focus) {
    const transcript = readProgressFromTranscript(conversationId);
    if (transcript.steps.items.length > 0 && (nativeSteps.items.length === 0 || transcript.steps.updatedAtMs > (nativeSteps.updatedAtMs || 0))) {
      nativeSteps = transcript.steps;
    }
    if (!focus && transcript.focus) {
      focus = transcript.focus;
    }
    if (!fetched.reachedTail && transcript.entries.length > 0) {
      const txLatestMs = latestStepTimestampMs(transcript.entries);
      const tailLatestMs = latestStepTimestampMs(fetched.tailSteps);
      if (txLatestMs > tailLatestMs || fetched.tailSteps.length === 0) {
        progressSteps = transcript.entries;
        stepsTruncated = false;
      }
    }
  }

  const mdSteps = readStepsFromTaskMd(conversationId);
  const resolvedSteps = resolveCombinedSteps(nativeSteps, mdSteps, focus);
  const progress = buildLiveProgress({ summary, steps: progressSteps, resolvedSteps, stepsTruncated });
  const latestSteps = { ...resolvedSteps, stale: progress.stale };

  if (conversationActivityCache.size >= MAX_CONTEXT_CACHE) {
    const oldest = conversationActivityCache.keys().next().value;
    if (oldest) conversationActivityCache.delete(oldest);
  }
  const activity = {
    status: statusStr,
    stepCount,
    lastModifiedTime,
    workspacePath,
    reachedTail: fetched.reachedTail,
    readAt: Date.now(),
    files,
    skills,
    stepTasks,
    steps: latestSteps,
    progress,
  };
  conversationActivityCache.set(conversationId, activity);
  return activity;
}

async function getSnapshot({ conversationId = '', workspaceOverride = '', workspaceUri = null, workspaceUris = null } = {}) {
  const appDataDir = resolveAppDataDir();
  const configDir = resolveConfigDir();

  const targetId = String(conversationId || '').trim();
  let summary = null;
  const recentWorkspaces = [];
  const seenWs = new Set();

  const getLocalDirectory = (candidate) => {
    if (!candidate || !isAbsolute(candidate)) return '';
    try { return statSync(candidate).isDirectory() ? candidate : ''; }
    catch { return ''; }
  };
  const manualWorkspace = getLocalDirectory(workspaceOverride);
  const earlyHostWorkspace = typeof workspaceUri === 'string' && workspaceUri.startsWith('file:')
    ? decodeFileUriToPath(workspaceUri)
    : '';
  const earlyPath = manualWorkspace || getLocalDirectory(earlyHostWorkspace);
  const earlyGitPromise = earlyPath ? inspectGitChanges(earlyPath, { useCache: true }) : null;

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
  const fullPath = manualWorkspace || getLocalDirectory(hostWorkspace);
  const workspaceOverrideInvalid = Boolean(workspaceOverride && !manualWorkspace);

  const workspaceName = fullPath ? basename(fullPath) : '';
  const parentPath = fullPath ? dirname(fullPath) : '';

  // Only the conversation identified by this panel can contribute conversation details.
  const stepCount = Number(summary?.stepCount || 0);
  const hasConversationSteps = Boolean(targetId) && stepCount > 0;
  const goalsRequest = hasConversationSteps ? readConversationGoals(targetId) : Promise.resolve([]);

  const contextPromise = (async () => {
    if (!hasConversationSteps) return null;
    const lastMod = String(summary?.lastModifiedTime || '');
    const cached = contextCache.get(targetId);
    const trajectoryId = String(summary?.trajectoryId || '');
    const sameHistory = cached && cached.trajectoryId === trajectoryId && stepCount >= cached.stepCount;
    if (sameHistory && cached.stepCount === stepCount && cached.lastModifiedTime === lastMod) {
      return cached.context;
    }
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
      const ctx = extractContextBreakdown(gmList);
      if (ctx && totals?.hasCacheStats && totals.totalInput > 0) {
        ctx.cacheHit = { readTokens: totals.readTokens, totalInput: totals.totalInput };
        if (totals.lastTotalInput > 0) {
          ctx.lastTurnCacheHit = { readTokens: totals.lastReadTokens, totalInput: totals.lastTotalInput };
        }
      }
      if (!contextCache.has(targetId) && contextCache.size >= MAX_CONTEXT_CACHE) {
        const oldest = contextCache.keys().next().value;
        if (oldest) contextCache.delete(oldest);
      }
      contextCache.set(targetId, { stepCount, lastModifiedTime: lastMod, trajectoryId, cacheTotals, context: ctx });
      return ctx;
    }
    return sameHistory ? cached.context : null;
  })();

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

  const changesPromise = earlyGitPromise && fullPath === earlyPath
    ? earlyGitPromise
    : inspectGitChanges(fullPath, { useCache: true });

  const [changes, taskResult, goals, activity, context, mcp] = await Promise.all([
    changesPromise,
    tasksRequest,
    goalsRequest,
    hasConversationSteps ? readConversationActivity(targetId, summary, { workspacePath: fullPath }) : Promise.resolve({ files: [], skills: [], stepTasks: [] }),
    contextPromise,
    connectorsRequest,
  ]);

  const swarm = await collectSwarmContext(targetId, summary, summaries, context);

  if (context && swarm) {
    context.swarm = swarm;
    context.mode = 'swarm';
  }

  const branch = changes.branch || readGitBranchFast(fullPath, workspaceUri === null && !manualWorkspace ? wsObj?.branchName || '' : '');
  const connectors = mcp.ok && !mcp.data?.isLoading ? scanConnectors(mcp.data?.states || [], configDir) : null;
  const theme = readThemePatchConfig(appDataDir);
  const capabilities = {
    previewStudio: detectPreviewStudioCapability(configDir),
  };

  const snapshot = {
    ok: true,
    theme,
    capabilities,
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
    steps: activity.steps || { items: [], done: 0, total: 0 },
    progress: activity.progress || { active: false, phase: 'idle', recentTools: [] },
    checkedAt: new Date().toISOString(),
  };
  if (Array.isArray(snapshot.backgroundTasks) && swarm?.members?.length) {
    const memberMap = new Map(swarm.members.map(m => [m.id, m]));
    snapshot.backgroundTasks = snapshot.backgroundTasks.map((tk) => {
      const m = memberMap.get(tk.conversationId);
      if (!m) return tk;
      return {
        ...tk,
        shortModel: shortSubagentModel(m.modelName),
        usedPct: m.maxTokens > 0 ? Math.round(Number(m.usedPct) || 0) : null,
      };
    });
  }
  return snapshot;
}

async function stopBackgroundTask({ kind = '', conversationId = '', stepIndex = null } = {}, { caller = callLanguageServer } = {}) {
  const cid = String(conversationId || '').trim();
  const taskKind = String(kind || '').trim();
  if (!cid) return { ok: false, error: '缺少会话 ID' };

  if (taskKind === 'task') {
    const rawStep = stepIndex !== undefined && stepIndex !== null && stepIndex !== '' ? Number(stepIndex) : NaN;
    if (!Number.isInteger(rawStep) || rawStep < 0) {
      return { ok: false, error: '缺少有效的任务步骤索引' };
    }
    const res = await caller('CancelCascadeSteps', { cascadeId: cid, stepIndices: [rawStep] }, 4500);
    if (res?.ok) {
      conversationActivityCache.delete(cid);
      return { ok: true };
    }
    return { ok: false, error: res?.error || '停止后台任务失败' };
  }

  if (taskKind === 'subagent' || taskKind === 'swarm') {
    const res = await caller('CancelCascadeInvocation', {
      cascadeId: cid,
      killBackgroundTasks: true,
      notifyParent: true,
    }, 4500);
    if (res?.ok) {
      conversationActivityCache.delete(cid);
      return { ok: true };
    }
    const fallback = await caller('ForceStopCascadeTree', { conversationId: cid }, 4500);
    if (fallback?.ok) {
      conversationActivityCache.delete(cid);
      return { ok: true };
    }
    return { ok: false, error: fallback?.error || res?.error || '停止子代理失败' };
  }

  return { ok: false, error: '不支持的任务类型' };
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

  let cachedHtmlResp = { mtime: 0, themeKey: '', body: '' };
  app.page('/', () => {
    const appDataDir = resolveAppDataDir();
    let mtime = 0;
    try { mtime = statSync(HTML_PATH, { throwIfNoEntry: false })?.mtimeMs || 0; } catch {}
    const theme = readThemePatchConfig(appDataDir);
    const themeKey = `${theme.preset}|${theme.darkPreset}|${theme.hostLocale || ''}`;
    if (!cachedHtmlResp.body || cachedHtmlResp.mtime !== mtime || cachedHtmlResp.themeKey !== themeKey) {
      cachedHtmlResp = {
        mtime,
        themeKey,
        body: renderInitialHtml(readFileSync(HTML_PATH, 'utf8'), appDataDir),
      };
    }
    return new Response(cachedHtmlResp.body, {
      status: 200,
      contentType: 'text/html; charset=utf-8',
      headers: NO_STORE_HEADERS,
    });
  });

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
    const wp = String(data?.workspacePath || '').trim();
    const res = await createGitCheckpoint({
      workspacePath: wp,
      message: String(data?.message || ''),
    });
    if (res?.ok) invalidateGitChangesCache(wp);
    return res;
  });

  post('/api/git/checkpoint/restore', async (data) => {
    const wp = String(data?.workspacePath || '').trim();
    const res = await restoreGitCheckpoint({
      workspacePath: wp,
      ref: String(data?.ref || '').trim(),
    });
    if (res?.ok) invalidateGitChangesCache(wp);
    return res;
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
    const workspacePath = String(data?.workspacePath || '').trim();
    const convId = String(data?.conversationId || '').trim();
    const [scanRes, runningTasks] = await Promise.all([
      scanLocalServers(workspacePath),
      listRunningBackgroundTasks(convId),
    ]);
    return { ...scanRes, runningTasks };
  });

  post('/api/servers/stop', async (data) => {
    return stopLocalServer(data?.pid);
  });

  post('/api/tasks/stop', async (data) => {
    return stopBackgroundTask({
      kind: String(data?.kind || '').trim(),
      conversationId: String(data?.conversationId || '').trim(),
      stepIndex: data?.stepIndex,
    });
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

  post('/api/export/markdown', async (data) => {
    const opts = {
      title: String(data?.title || ''),
      workspacePath: String(data?.workspacePath || ''),
      branch: String(data?.branch || ''),
      lang: String(data?.lang || 'zh-CN'),
    };
    const cid = String(data?.conversationId || '').trim();
    if (data?.save === false) return exportConversationMarkdown(cid, opts);
    return saveConversationMarkdown(cid, opts);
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
  detectGitOperation,
  isSafeBranchName,
  selectProjectTasks,
  collectAllRunningBackgroundTasks,
  collectStepBackgroundTasks,
  stopBackgroundTask,
  apportionCounts,
  extractContextBreakdown,
  collectLatestSteps,
  collectLatestFocus,
  parseTaskMdChecklist,
  readTranscriptIncremental,
  clearTranscriptCache,
  classifyRetryReason,
  buildLiveProgress,
  fetchTrajectoryStepsWithTail,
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
  readSettings,
  updateSettings,
  detectPackageManager,
  readWorkspaceScripts,
  shortSubagentModel,
  closeUnbalancedFences,
  exportConversationMarkdown,
  resolveDownloadsDir,
  pickUniqueFilePath,
  saveConversationMarkdown,
  buildWindowsExplorerSpawn,
  detectPreviewStudioCapability,
  PREVIEW_STUDIO_EXTENSIONS,
  PREVIEW_STUDIO_OFFICE_EXTENSIONS,
  renderInitialHtml,
  findGitRoot,
};
