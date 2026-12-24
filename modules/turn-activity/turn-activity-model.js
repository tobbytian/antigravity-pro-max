/* __AG_PLUGIN_TURN_ACTIVITY_MODEL_START__ */
const agTurnActivityModel = (() => {
  const NUMERIC_STATES = new Map([[1, 'pending'], [2, 'running'], [3, 'done'], [4, 'invalid'], [5, 'cleared'], [6, 'canceled'], [7, 'error'], [8, 'generating'], [9, 'waiting'], [11, 'queued'], [12, 'interrupted']]);
  const TOOL_GROUPS = {
    edit: new Set(['code_action', 'edit_file', 'write_file', 'create_file', 'apply_patch', 'apply_diff', 'replace_file_content', 'multi_replace_file_content', 'delete_file']),
    read: new Set(['read_file', 'view_file', 'view_file_outline', 'read_document', 'view_code_item', 'list_directory', 'list_dir']),
    search: new Set(['grep', 'grep_search', 'search', 'search_code', 'code_search', 'find_by_name', 'find_files', 'glob', 'search_web', 'web_search']),
    command: new Set(['run_command', 'execute_command', 'bash', 'powershell', 'shell_command']),
  };
  const PROCESS_NAMES = new Set(['update_focus', 'command_status', 'check_command_status', 'wait_for_command', 'enter_plan_mode', 'exit_plan_mode']);
  const SUBAGENT_TOOLS = new Set(['invoke_subagent', 'send_message', 'manage_subagents', 'define_subagent', 'swarm', 'run_workflow', 'browser_subagent', 'subagent']);
  const INTERACTIVE_PROMPT_NAMES = /^(?:ask(?:_user)?_question|request_user_input|request_approval|notify_user)$/;
  const PRESERVE_NAMES = /^(?:update_steps|update_plan|update_plan_file|task_list|manage_task|ask(?:_user)?_question|notify_user|request_approval|request_user_input|send_user_input|send_command_input|task_completion|open_artifact)$/;
  const ACTIVE = new Set(['pending', 'running', 'generating', 'queued']);

  function field(value, name) {
    return value && typeof value === 'object' && Object.hasOwn(value, name) ? value[name] : undefined;
  }

  function stamp(value) {
    if (typeof value === 'string') return Date.parse(value);
    if (value instanceof Date) return value.getTime();
    if (value?.seconds == null) return NaN;
    return Number(value.seconds) * 1000 + Math.floor(Number(value.nanos || 0) / 1e6);
  }

  function indexOfStep(step) {
    const n = step?.metadata?.sourceTrajectoryStepInfo?.stepIndex ?? step?.stepIndex;
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }

  function nameOf(value) {
    if (typeof value !== 'string') return '';
    return value.split(/[.:/]/).at(-1).replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/-/g, '_').toLowerCase();
  }

  function statusOf(step) {
    const value = step?.status ?? step?.metadata?.status;
    return typeof value === 'number' ? NUMERIC_STATES.get(value) : String(value || '').replace(/^CORTEX_STEP_STATUS_/, '').toLowerCase();
  }

  function isUser(step) {
    return step?.step?.case === 'userInput' || step?.type === 14 || step?.type === 'CORTEX_STEP_TYPE_USER_INPUT';
  }

  function finalTextOrMedia(value) {
    return Boolean(value?.response?.trim?.() || value?.modifiedResponse?.trim?.() || value?.media?.length);
  }

  function isSubstantiveProse(text) {
    if (typeof text !== 'string') return false;
    const trimmed = text.trim();
    if (!trimmed) return false;
    if (/^\s*#{1,6}\s+\S/m.test(trimmed)) return true;
    if (/^\s*```/m.test(trimmed)) return true;
    if (/^\s*\|.+\|\s*$/m.test(trimmed) && /^\s*\|[\s:|-]+\|\s*$/m.test(trimmed)) return true;
    if (/^\s*(?:[-*+]|\d+[.)])\s+\S/m.test(trimmed)) return true;
    if (/^\s*>\s+\S/m.test(trimmed)) return true;
    const paragraphs = trimmed.split(/\n\s*\n+/).filter(Boolean);
    if (paragraphs.length >= 3 || trimmed.length > 320) return true;
    return false;
  }

  function hasInteractiveToolCall(step) {
    const value = step?.step?.value ?? step?.plannerResponse;
    const calls = value?.toolCalls;
    return Array.isArray(calls) && calls.some(tc => INTERACTIVE_PROMPT_NAMES.test(nameOf(tc?.name)));
  }

  function isInteractivePromptStep(step) {
    if (!step) return false;
    const kind = nameOf(step.step?.case || String(step.type || '').replace(/^CORTEX_STEP_TYPE_/, '').toLowerCase());
    const name = nameOf(step.metadata?.toolCall?.name) || kind;
    return INTERACTIVE_PROMPT_NAMES.test(name) || INTERACTIVE_PROMPT_NAMES.test(kind);
  }

  function isNarrationCandidate(step) {
    if (!step) return false;
    const isPlanner = step.step?.case === 'plannerResponse' || step.type === 15 || step.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE';
    if (!isPlanner || statusOf(step) !== 'done') return false;
    const value = step.step?.value ?? step.plannerResponse;
    const text = (value?.response?.trim?.() || value?.modifiedResponse?.trim?.() || '').trim();
    if (!text || isSubstantiveProse(text) || hasInteractiveToolCall(step)) return false;
    return !step.error && !step.attachments?.length && !value?.media?.length && !value?.citations?.length && !step.citations?.length;
  }

  function extractSkill(step, name) {
    if (name === 'skill' || name === 'use_skill' || name === 'load_skill') {
      const explicit = pickArgString(step, ['skill', 'skillName', 'skill_name', 'name']);
      if (explicit) return explicit.slice(0, 60);
    }
    if (TOOL_GROUPS.read.has(name)) {
      const p = pickArgString(step, ['Path', 'path', 'AbsolutePath', 'absolutePath', 'filePath', 'file_path', 'TargetFile', 'target_file']);
      const match = p.match(/(?:^|[/\\])skills[/\\]([^/\\]+)[/\\]SKILL\.md$/i);
      if (match?.[1]) return match[1].slice(0, 60);
    }
    return '';
  }

  function extractMcp(step, kind, name) {
    const value = step?.step?.value ?? step?.codeAction;
    const call = step?.metadata?.toolCall;
    const rawCallName = typeof call?.name === 'string' ? call.name.trim() : '';
    const isMcp = kind === 'mcp_tool' || kind === 'call_mcp_tool' || name === 'call_mcp_tool' ||
      name === 'list_resources' || name === 'read_resource' || /^mcp[_.:/]/i.test(rawCallName) ||
      Boolean(value?.serverName || value?.server_name || call?.serverName || call?.server_name);
    if (!isMcp) return null;
    let server = String(
      value?.serverName || value?.server_name || call?.serverName || call?.server_name ||
      pickArgString(step, ['ServerName', 'serverName', 'server_name', 'server']) || ''
    ).trim();
    let tool = String(
      value?.toolName || value?.tool_name ||
      pickArgString(step, ['ToolName', 'toolName', 'tool_name', 'tool']) || ''
    ).trim();
    if (!server && /^mcp[_.:/]/i.test(rawCallName)) {
      const parts = rawCallName.replace(/^mcp[_.:/]/i, '').split(/[_.:/]+/).filter(Boolean);
      if (parts.length >= 2) { server = parts[0]; if (!tool) tool = parts.slice(1).join('_'); }
      else if (parts.length === 1) server = parts[0];
    }
    if (!tool && name && name !== 'call_mcp_tool' && name !== 'mcp_tool') tool = name;
    return { server: server.slice(0, 60), tool: tool.slice(0, 60) };
  }

  function extractSubagent(step, kind, name) {
    if (!SUBAGENT_TOOLS.has(name) && !SUBAGENT_TOOLS.has(kind) && !kind.includes('subagent')) return null;
    let label = pickArgString(step, ['Role', 'role', 'TypeName', 'typeName', 'subagentType', 'agentName', 'Description', 'description']).slice(0, 36);
    if (!label && name && !['invoke_subagent', 'send_message', 'manage_subagents', 'define_subagent', 'subagent'].includes(name)) {
      label = name.slice(0, 36);
    }
    return { label };
  }

  function classify(step) {
    if (!step || isUser(step)) return null;
    const kind = nameOf(step.step?.case || String(step.type || '').replace(/^CORTEX_STEP_TYPE_/, '').toLowerCase());
    const value = step.step?.value ?? step.plannerResponse ?? step.codeAction;
    const call = step.metadata?.toolCall;
    const name = nameOf(call?.name) || kind;
    const state = statusOf(step);
    if (!name || PRESERVE_NAMES.test(name) || step.attachments?.length || value?.media?.length || value?.result?.media?.length) return null;
    if (kind === 'planner_response' || step.type === 15) {
      if (finalTextOrMedia(value)) return null;
      return value?.thinking || value?.thought || value?.rawThinking || value?.thinkingRedacted || ACTIVE.has(state)
        ? { kind: 'thinking', name, state }
        : null;
    }
    if (PROCESS_NAMES.has(name)) return { kind: 'process', name, state };
    const isIncomingMessage = kind !== 'user_input' && kind !== 'planner_response' && (
      /(?:^|_)(?:agent|subagent|inter_agent|mailbox|incoming|received)_?message$/i.test(kind) ||
      kind === 'message' ||
      Boolean(value && (value.senderConversationId || value.senderRole || value.fromAgent || value.senderAgentId))
    );
    if (isIncomingMessage) return { kind: 'process', name: 'subagent_message', state };
    const skill = extractSkill(step, name);
    if (skill) return { kind: 'skill', name, state, skill };
    const mcp = extractMcp(step, kind, name);
    if (mcp) return { kind: 'mcp', name, state, server: mcp.server, tool: mcp.tool };
    const subagent = extractSubagent(step, kind, name);
    if (subagent) return { kind: 'subagent', name, state, label: subagent.label };
    for (const [type, names] of Object.entries(TOOL_GROUPS)) {
      if (names.has(name) || names.has(kind)) return { kind: type, name, state };
    }
    if (typeof call?.name === 'string' && call.name && (kind === 'generic' || kind === name)) return { kind: 'other', name, state };
    if (kind === 'generic' && ACTIVE.has(state) && !step.error) return { kind: 'process', name: 'pending', state };
    return null;
  }

  const parsedArgsCache = new Map();
  const stepDerivedCache = new WeakMap();

  function parseArgs(value) {
    if (typeof value !== 'string') return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    if (value.length > 65536) return null;
    if (parsedArgsCache.has(value)) return parsedArgsCache.get(value);
    let parsed = null;
    try { parsed = parseArgs(JSON.parse(value)); } catch { parsed = null; }
    if (parsedArgsCache.size >= 512) parsedArgsCache.clear();
    parsedArgsCache.set(value, parsed);
    return parsed;
  }

  function findEdit(step) {
    const value = step.step?.value ?? step.codeAction;
    const spec = value?.actionSpec;
    const result = value?.actionResult;
    const args = [parseArgs(step.metadata?.toolCall?.argumentsJson), parseArgs(step.metadata?.toolCall?.originalArgumentsJson), parseArgs(value?.args)];
    const paths = [spec?.editFile?.path?.absoluteUri, spec?.createFile?.path?.absoluteUri, spec?.command?.file?.absoluteUri,
      ...args.flatMap(obj => ['file_path', 'filePath', 'absolutePath', 'absoluteUri', 'targetFile', 'target_file', 'TargetFile', 'AbsolutePath', 'path'].map(key => field(obj, key)))];
    const path = paths.find(p => typeof p === 'string' && p.length > 0 && p.length < 2048);
    let key = path?.trim().replace(/\\/g, '/');
    if (/^file:\/\//i.test(key || '')) {
      try {
        const uri = new URL(key);
        key = uri.hostname ? `//${uri.hostname}${decodeURIComponent(uri.pathname)}` : decodeURIComponent(uri.pathname).replace(/^\/(?=[a-z]:\/)/i, '');
      } catch {}
    }
    if (/^(?:[a-z]:\/|\/\/)/i.test(key || '')) key = key.toLowerCase();
    const diff = result?.edit?.diff?.unifiedDiff ?? value?.result?.edit?.diff?.unifiedDiff;
    const lines = diff?.lines;
    if (!Array.isArray(lines) || !lines.length) return { key, patch: null };
    let added = 0, removed = 0;
    for (const line of lines) {
      const type = String(line?.type || '');
      if (type.includes('INSERT')) added++;
      else if (type.includes('DELETE')) removed++;
    }
    return { key, patch: added || removed ? { added, removed } : null };
  }

  function isImageMime(mime) {
    return typeof mime === 'string' && /^image\/(?!svg\+xml)/i.test(mime.trim());
  }

  function isImageUrl(url) {
    if (typeof url !== 'string') return false;
    const s = url.trim();
    if (!s || /^data:image\/svg\+xml/i.test(s)) return false;
    if (/^data:image\//i.test(s) || /^blob:/i.test(s)) return true;
    return /^(?:https?:|file:|vscode-file:|vscode-resource:|\/)/i.test(s) &&
      (/\.(?:png|jpe?g|gif|webp|bmp|avif)(?:[?#].*)?$/i.test(s) || /image|media|screenshot|attachment/i.test(s));
  }

  function isToolStep(step) {
    if (!step || isUser(step)) return false;
    const kind = nameOf(step.step?.case || String(step.type || '').replace(/^CORTEX_STEP_TYPE_/, '').toLowerCase());
    if (kind === 'planner_response' || step.type === 15) return false;
    return Boolean(step.metadata?.toolCall?.name || kind === 'code_action' || kind === 'generic' || kind);
  }

  function bytesToBase64(bytes) {
    if (!bytes || typeof bytes.length !== 'number' || !bytes.length) return '';
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      return Buffer.from(bytes).toString('base64');
    }
    if (typeof btoa === 'function') {
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    }
    return '';
  }

  const SKIP_IMAGE_KEYS = new Set([
    'argumentsJson', 'originalArgumentsJson', 'args', 'actionSpec', 'unifiedDiff', 'diff',
    'thinking', 'rawThinking', 'toolCall', 'sourceTrajectoryStepInfo',
  ]);
  const MEDIA_ARRAY_KEYS = new Set(['media', 'mediaItems', 'images', 'attachments', 'screenshots', 'screenshot', 'thumbnails', 'parts', 'preview', 'previews', 'screens', 'variants']);
  const EXPLICIT_IMAGE_URL_KEYS = new Set(['dataUrl', 'thumbnailUri', 'thumbnailUrl', 'imageUri', 'image_uri', 'imageUrl', 'image_url', 'previewUrl', 'preview_url', 'screenshotUrl', 'screenshot_url']);
  const IMAGE_URL_KEYS = ['dataUrl', 'imageUrl', 'image_url', 'screenshotUrl', 'screenshot_url', 'previewUrl', 'preview_url', 'thumbnailUri', 'thumbnailUrl', 'imageUri', 'image_uri', 'mediaUri', 'media_uri', 'url', 'src', 'uri', 'fileUri', 'file_uri', 'blobUrl'];

  function extractImages(step, turnId, stepIndex, out, seen) {
    if (!isToolStep(step) || out.length >= 20) return;
    const callId = step?.metadata?.toolCall?.id || null;
    const visited = new Set();
    let nodes = 0;
    let order = 0;
    const isBytes = v => Boolean(v && ArrayBuffer.isView(v) && v.byteLength > 0);

    const tryPushItem = (item, inMediaList) => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || ArrayBuffer.isView(item) || out.length >= 20) return false;
      const mime = item.mimeType || item.mime_type || item.inlineData?.mimeType || item.inline_data?.mime_type || '';
      const rawBytes = isBytes(item.inlineData) ? item.inlineData
        : isBytes(item.inline_data) ? item.inline_data
        : isBytes(item.inlineData?.data) ? item.inlineData.data
        : isBytes(item.data) ? item.data
        : isBytes(item.bytes) ? item.bytes
        : null;
      const b64 = typeof item.inlineData?.data === 'string' ? item.inlineData.data
        : typeof item.inline_data?.data === 'string' ? item.inline_data.data
        : typeof item.inlineData === 'string' ? item.inlineData
        : typeof item.data === 'string' ? item.data
        : rawBytes && isImageMime(mime) ? bytesToBase64(rawBytes) : '';
      let rawUrl = '';
      let rawUrlKey = '';
      for (const k of IMAGE_URL_KEYS) {
        const v = field(item, k);
        if (typeof v === 'string' && v.trim()) { rawUrl = v.trim(); rawUrlKey = k; break; }
      }
      let src = '';
      const isHttpOrLocal = /^(?:https?:|file:|vscode-file:|vscode-resource:|data:image\/(?!svg\+xml)|blob:|\/)/i.test(rawUrl);
      if (b64 && isImageMime(mime)) {
        src = b64.startsWith('data:') ? b64 : `data:${mime.trim()};base64,${b64}`;
      } else if (rawUrl && (isImageMime(mime) ? !/^data:image\/svg\+xml/i.test(rawUrl)
        : (EXPLICIT_IMAGE_URL_KEYS.has(rawUrlKey) && isHttpOrLocal && !/^data:image\/svg\+xml/i.test(rawUrl))
        || (inMediaList && isImageUrl(rawUrl)))) {
        src = rawUrl;
      }
      if (!src || seen.has(src)) return false;
      seen.add(src);
      out.push({
        src,
        alt: String(item.alt || item.name || item.title || item.caption || '').slice(0, 120),
        turnId,
        stepIndex,
        callId,
        order: order++,
      });
      return true;
    };

    const walk = (node, depth, inMediaList) => {
      if (!node || typeof node !== 'object' || depth > 6 || nodes >= 250 || out.length >= 20) return;
      if (ArrayBuffer.isView(node) || node instanceof Date || visited.has(node)) return;
      visited.add(node);
      nodes++;
      if (Array.isArray(node)) {
        for (const el of node) {
          if (out.length >= 20 || nodes >= 250) break;
          if (!tryPushItem(el, inMediaList)) walk(el, depth + 1, inMediaList);
        }
        return;
      }
      if (tryPushItem(node, inMediaList)) return;
      for (const key of Object.keys(node)) {
        if (SKIP_IMAGE_KEYS.has(key)) continue;
        walk(node[key], depth + 1, inMediaList || MEDIA_ARRAY_KEYS.has(key));
      }
    };

    walk(step, 0, false);
  }

  function pickArgString(step, keys) {
    const value = step?.step?.value ?? step?.codeAction;
    const candidates = [
      parseArgs(step?.metadata?.toolCall?.argumentsJson),
      parseArgs(step?.metadata?.toolCall?.originalArgumentsJson),
      parseArgs(value?.args),
      value,
      value?.actionSpec,
      value?.file,
      value?.target,
      value?.viewFile,
      value?.readFile,
      value?.editFile,
      value?.createFile,
      value?.runCommand,
      value?.grepSearch,
      value?.findByName,
      value?.searchWeb,
      step?.codeAction?.actionSpec,
      step?.viewFile,
      step?.readFile,
      step?.editFile,
      step?.createFile,
      step?.writeToFile,
      step?.replaceFileContent,
      step?.multiReplaceFileContent,
      step?.runCommand,
      step?.grepSearch,
      step?.findByName,
      step?.listDir,
      step?.searchWeb,
      step?.metadata?.toolCall,
    ];
    for (const obj of candidates) {
      if (!obj || typeof obj !== 'object') continue;
      for (const key of keys) {
        const v = field(obj, key);
        if (typeof v === 'string' && v.trim()) return v.trim().replace(/\s+/g, ' ');
      }
    }
    return '';
  }

  function extractPhase(step, stepIndex) {
    const call = step?.metadata?.toolCall;
    if (nameOf(call?.name) !== 'update_focus') return null;
    const state = statusOf(step);
    if (state === 'error' || state === 'invalid' || state === 'canceled' || step.error) return null;
    const text = pickArgString(step, ['focus', 'Focus', 'status', 'title']).slice(0, 120);
    if (!text) return null;
    return {
      text,
      stepIndex,
      callId: call?.id || null,
      updatedAt: stamp(step.metadata?.createdAt),
    };
  }

  function toolSummaryOf(step) {
    return pickArgString(step, ['toolSummary', 'ToolSummary', 'Description', 'description', 'Role']).slice(0, 80);
  }

  function basenameOf(rawPath) {
    if (typeof rawPath !== 'string') return '';
    let s = rawPath.trim().replace(/[?#].*$/, '');
    if (!s) return '';
    s = s.replace(/\\/g, '/').replace(/\/+$/, '');
    if (!s) return '';
    const idx = s.lastIndexOf('/');
    let name = idx >= 0 ? s.slice(idx + 1) : s;
    try { name = decodeURIComponent(name); } catch {}
    return name.slice(0, 60);
  }

  function extractTarget(step, kind, editKey) {
    if (kind === 'read' || kind === 'edit') {
      const raw = pickArgString(step, [
        'Path', 'path', 'AbsolutePath', 'absolutePath', 'absolutePathUri', 'AbsolutePathUri',
        'filePath', 'file_path', 'filePathUri', 'TargetFile', 'target_file', 'targetFileUri',
        'DirectoryPath', 'directoryPathUri', 'searchPathUri', 'dir', 'uri', 'absoluteUri', 'fileUri', 'targetUri',
      ]) || (kind === 'edit' ? (editKey || '') : '');
      return basenameOf(raw);
    }
    if (kind === 'search') {
      const q = pickArgString(step, ['Query', 'query', 'Pattern', 'pattern', 'SearchQuery', 'search_query']);
      return q ? q.slice(0, 28) : '';
    }
    if (kind === 'command') {
      const summary = toolSummaryOf(step);
      if (summary) return summary.slice(0, 36);
      const cmd = pickArgString(step, ['CommandLine', 'commandLine', 'Command', 'command', 'Cmd', 'cmd']);
      if (!cmd) return '';
      const first = cmd.split(/[;\n|&]/)[0].trim();
      return first.slice(0, 36);
    }
    return '';
  }

  function describeTurn(props) {
    const steps = props?.container?.steps;
    if (!Array.isArray(steps) || props.continuesIntoNextTurn) return null;
    const users = steps.filter(isUser);
    if (users.length > 1) return null;
    let startIndex = null, sentAt = NaN, identity = '', after = steps;
    if (users.length === 1) {
      const user = users[0];
      startIndex = indexOfStep(user);
      sentAt = stamp(user.metadata?.createdAt);
      const clientId = user.step?.value?.clientMessageId;
      identity = startIndex != null ? `step-${startIndex}` : clientId ? `message-${clientId}` : Number.isFinite(sentAt) ? `at-${sentAt}` : '';
      if (!identity) return null;
      after = steps.slice(steps.indexOf(user) + 1);
    } else {
      if (!steps.length) return null;
      const first = steps[0];
      const firstIdx = indexOfStep(first);
      sentAt = stamp(first?.metadata?.createdAt);
      identity = firstIdx != null ? `wake-${firstIdx}` : Number.isFinite(sentAt) ? `wake-at-${sentAt}` : '';
      if (!identity) return null;
    }
    const lastIndex = indexOfStep(after.at(-1));
    const hasActiveStep = after.some(step => ACTIVE.has(statusOf(step)));
    const running = Boolean(props.container.isLatest !== false && (props.isRunning || hasActiveStep));
    const answer = after.findLast(step => (step?.step?.case === 'plannerResponse' || step?.type === 15 || step?.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE') &&
      statusOf(step) === 'done' && finalTextOrMedia(step.step?.value ?? step.plannerResponse));
    const answerIndex = indexOfStep(answer);
    const hasAnswer = Boolean(answer);
    const waiting = after.some(step => statusOf(step) === 'waiting');
    const hasInteractiveSteps = after.some(isInteractivePromptStep);
    let priorInteractivePos = -1;
    let priorInteractiveIndex = null;
    let phaseStartedAt = NaN;
    // Lock the anchor monotonically across running and waiting transitions so earlier history
    // never flips between order:0 and order:5 or resets the phase timer back to turn.sentAt.
    for (let pos = after.length - 1; pos >= 0; pos--) {
      const step = after[pos];
      if (!isInteractivePromptStep(step)) continue;
      const st = statusOf(step);
      if (ACTIVE.has(st)) continue;
      const stepIdx = indexOfStep(step);
      if (stepIdx == null) continue;
      if (st === 'waiting') {
        priorInteractivePos = pos;
        priorInteractiveIndex = stepIdx;
        break;
      }
      const hasFollowup = after.slice(pos + 1).some(next => {
        if (!next) return false;
        const nextIdx = indexOfStep(next);
        if (nextIdx != null && nextIdx <= stepIdx) return false;
        const item = classify(next);
        return Boolean(item && item.kind !== 'process') ||
          ((next.step?.case === 'plannerResponse' || next.type === 15 || next.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE') &&
            (ACTIVE.has(statusOf(next)) || finalTextOrMedia(next.step?.value ?? next.plannerResponse)));
      });
      if (hasFollowup || waiting) {
        priorInteractivePos = pos;
        priorInteractiveIndex = stepIdx;
        for (let j = pos + 1; j < after.length; j++) {
          const ts = stamp(after[j]?.metadata?.createdAt);
          if (Number.isFinite(ts)) { phaseStartedAt = ts; break; }
        }
        break;
      }
    }
    if (priorInteractiveIndex != null && !Number.isFinite(phaseStartedAt)) {
      for (let pos = priorInteractivePos; pos >= 0; pos--) {
        const step = after[pos];
        if (!isInteractivePromptStep(step) || ACTIVE.has(statusOf(step)) || statusOf(step) === 'waiting') continue;
        for (let j = pos + 1; j < after.length; j++) {
          const ts = stamp(after[j]?.metadata?.createdAt);
          if (Number.isFinite(ts)) { phaseStartedAt = ts; break; }
        }
        if (Number.isFinite(phaseStartedAt)) break;
      }
    }
    const activity = new Map();
    const stepMeta = new Map();
    const toolSteps = new Set();
    const collisions = new Set();
    const counts = { edit: 0, read: 0, search: 0, command: 0, mcp: 0, skill: 0, subagent: 0, other: 0, failed: 0, stopped: 0 };
    const files = new Set();
    const mcps = new Set();
    const skills = new Set();
    const subagents = new Set();
    const activeSubagentSteps = new Set();
    const readFiles = new Set();
    const editFiles = new Set();
    const searchTerms = new Set();
    const commands = new Set();
    const phaseTexts = new Set();
    const plannerIndices = [];
    let unknownEdits = 0, successfulEdits = 0, patchCount = 0, added = 0, removed = 0, current = null, latest = null, latestStepIndex = null, phase = null, thinkingActive = false;
    let firstActivityIndex = null, lastActivityIndex = null;
    const seenCalls = new Set();
    const images = [];
    const seenImages = new Set();
    for (const step of after) {
      const index = indexOfStep(step);
      if (index != null && (step?.step?.case === 'plannerResponse' || step?.type === 15 || step?.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE')) {
        plannerIndices.push(index);
      }
      const argsJson = step?.metadata?.toolCall?.argumentsJson;
      const origArgsJson = step?.metadata?.toolCall?.originalArgumentsJson;
      const valRef = step?.step?.value;
      const resultRef = valRef?.result ?? step?.codeAction?.actionResult;
      const cachedStep = step && typeof step === 'object' ? stepDerivedCache.get(step) : null;
      const cacheHit = Boolean(
        cachedStep &&
        cachedStep.status === step.status &&
        cachedStep.argsJson === argsJson &&
        cachedStep.origArgsJson === origArgsJson &&
        cachedStep.valRef === valRef &&
        cachedStep.resultRef === resultRef &&
        cachedStep.identity === identity &&
        cachedStep.index === index
      );

      let derived;
      if (cacheHit) {
        derived = cachedStep;
      } else {
        const isTool = isToolStep(step);
        const stepKind = isTool ? nameOf(step.step?.case || String(step.type || '').replace(/^CORTEX_STEP_TYPE_/, '').toLowerCase()) : '';
        const stepName = isTool ? (nameOf(step.metadata?.toolCall?.name) || stepKind) : '';
        const item = classify(step);
        const isConcrete = Boolean(item && item.kind !== 'process' && item.kind !== 'thinking');
        const summary = (isTool || isConcrete) ? toolSummaryOf(step) : '';
        const editInfo = item?.kind === 'edit' ? findEdit(step) : null;
        const target = isConcrete ? extractTarget(step, item.kind, editInfo?.key) : '';
        const stepImages = [];
        const stepSeen = new Set();
        extractImages(step, identity, index, stepImages, stepSeen);
        derived = {
          status: step?.status,
          argsJson,
          origArgsJson,
          valRef,
          resultRef,
          identity,
          index,
          isTool,
          stepName,
          summary,
          mcp: isTool ? extractMcp(step, stepKind, stepName) : null,
          skill: isTool ? extractSkill(step, stepName) : null,
          item,
          isConcrete,
          editInfo,
          target,
          phase: extractPhase(step, index),
          images: stepImages,
        };
        if (step && typeof step === 'object') stepDerivedCache.set(step, derived);
      }

      if (derived.isTool && index != null) {
        toolSteps.add(index);
        if (firstActivityIndex == null || index < firstActivityIndex) firstActivityIndex = index;
        if (lastActivityIndex == null || index > lastActivityIndex) lastActivityIndex = index;
        stepMeta.set(index, {
          name: derived.stepName,
          summary: derived.summary,
          mcp: derived.mcp,
          skill: derived.skill,
        });
      }
      for (const img of derived.images) {
        if (images.length >= 20) break;
        if (!seenImages.has(img.src)) {
          seenImages.add(img.src);
          images.push(img);
        }
      }
      if (derived.phase) {
        phase = derived.phase;
        phaseTexts.add(derived.phase.text);
      }
      const item = derived.item;
      if (item && index != null && !collisions.has(index)) {
        if (activity.has(index)) { activity.delete(index); collisions.add(index); }
        else {
          activity.set(index, item);
          if (firstActivityIndex == null || index < firstActivityIndex) firstActivityIndex = index;
          if (lastActivityIndex == null || index > lastActivityIndex) lastActivityIndex = index;
        }
      }
      if (!item) continue;
      if (item.kind === 'thinking' && ACTIVE.has(item.state)) thinkingActive = true;
      const isConcrete = derived.isConcrete;
      const summary = derived.summary;
      const editInfo = derived.editInfo;
      const target = derived.target;
      if (ACTIVE.has(item.state) && isConcrete) {
        current = { ...item, summary, target };
      }
      if (isConcrete) {
        latest = { ...item, summary, target };
        if (index != null) latestStepIndex = index;
      }
      if (item.kind === 'subagent' && ACTIVE.has(item.state) && index != null) {
        activeSubagentSteps.add(index);
      }
      if (!isConcrete) continue;
      const id = step.metadata?.toolCall?.id || (index == null ? null : index);
      if (id != null && seenCalls.has(id)) continue;
      if (id != null) seenCalls.add(id);
      if (item.state === 'canceled' || item.state === 'interrupted') { counts.stopped++; continue; }
      if (item.state === 'error' || item.state === 'invalid' || step.error) { counts.failed++; continue; }
      if (item.state !== 'done') continue;
      counts[item.kind]++;
      if (item.kind === 'read' && target) readFiles.add(target);
      if (item.kind === 'search' && target) searchTerms.add(target);
      if (item.kind === 'command' && target) commands.add(target);
      if (item.kind === 'mcp') {
        const label = item.server || item.tool || item.name;
        if (label) mcps.add(label);
        continue;
      }
      if (item.kind === 'skill') {
        if (item.skill) skills.add(item.skill);
        continue;
      }
      if (item.kind === 'subagent') {
        if (item.label) subagents.add(item.label);
        continue;
      }
      if (item.kind !== 'edit') continue;
      successfulEdits++;
      const { key, patch } = editInfo;
      if (target) editFiles.add(target);
      if (key) files.add(key); else unknownEdits++;
      if (patch) { patchCount++; added += patch.added; removed += patch.removed; }
    }
    const hasOpenPlanSteps = () => {
      for (let i = after.length - 1; i >= 0; i--) {
        const step = after[i];
        if (!step || typeof step !== 'object') continue;
        const calls = [step.metadata?.toolCall, ...(step.step?.value?.toolCalls || []), ...(step.plannerResponse?.toolCalls || [])];
        let rawList = Array.isArray(step.updateSteps?.steps) ? step.updateSteps.steps : null;
        if (!rawList) {
          for (let j = calls.length - 1; j >= 0; j--) {
            const call = calls[j];
            const cname = nameOf(call?.name);
            if (cname !== 'update_steps' && cname !== 'update_plan') continue;
            const args = parseArgs(call?.argumentsJson ?? call?.originalArgumentsJson ?? call?.args);
            if (Array.isArray(args?.steps) && args.steps.length) { rawList = args.steps; break; }
          }
        }
        if (!Array.isArray(rawList) || !rawList.length) continue;
        return rawList.some(entry => /^(?:pending|in_progress)$/i.test(String(entry?.status || 'pending').trim()));
      }
      return false;
    };
    let streamingAnswerIndex = null;
    if (running && lastActivityIndex != null) {
      const openPlan = hasOpenPlanSteps();
      for (let pos = 0; pos < after.length; pos++) {
        const step = after[pos];
        const idx = indexOfStep(step);
        if (idx == null || idx <= lastActivityIndex) continue;
        const isPlanner = step?.step?.case === 'plannerResponse' || step?.type === 15 || step?.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE';
        if (!isPlanner || !ACTIVE.has(statusOf(step))) continue;
        const v = step?.step?.value ?? step?.plannerResponse;
        if (!finalTextOrMedia(v) || v?.toolCalls?.length) continue;
        const text = (v?.response?.trim?.() || v?.modifiedResponse?.trim?.() || '').trim();
        const isSubstantive = Boolean(v?.media?.length) || isSubstantiveProse(text);
        if (!isSubstantive && openPlan) continue;
        if (!isSubstantive && priorInteractivePos >= 0) {
          let prevNonPlanner = null;
          for (let j = pos - 1; j >= 0; j--) {
            const k = nameOf(after[j]?.step?.case || String(after[j]?.type || '').replace(/^CORTEX_STEP_TYPE_/, '').toLowerCase());
            if (k === 'planner_response' || after[j]?.type === 15) continue;
            prevNonPlanner = after[j];
            break;
          }
          if (prevNonPlanner && isInteractivePromptStep(prevNonPlanner)) continue;
        }
        streamingAnswerIndex = idx;
      }
    }
    const streamingAnswer = streamingAnswerIndex != null;
    const narrationSteps = new Set();
    const precedesInteractivePrompt = stepPos => {
      for (let j = stepPos + 1; j < after.length; j++) {
        const next = after[j];
        if (!next) continue;
        if (isInteractivePromptStep(next)) return true;
        const nextKind = nameOf(next.step?.case || String(next.type || '').replace(/^CORTEX_STEP_TYPE_/, '').toLowerCase());
        const nextCallName = nameOf(next.metadata?.toolCall?.name);
        if (nextKind === 'planner_response' || next.type === 15) {
          const nv = next.step?.value ?? next.plannerResponse;
          if (!finalTextOrMedia(nv)) continue;
          return false;
        }
        if (PROCESS_NAMES.has(nextCallName || nextKind)) continue;
        return false;
      }
      return false;
    };
    const eligibleNarration = (step, stepPos) => isNarrationCandidate(step) && !precedesInteractivePrompt(stepPos);
    const proseCandidates = after.filter((step, pos) => eligibleNarration(step, pos));
    const lastProseIndex = proseCandidates.length ? indexOfStep(proseCandidates.at(-1)) : null;
    if (activity.size > 0 || (users.length === 0 && proseCandidates.length > 1)) {
      for (let pos = 0; pos < after.length; pos++) {
        const step = after[pos];
        const index = indexOfStep(step);
        if (index == null || collisions.has(index) || activity.has(index)) continue;
        if (startIndex != null && index <= startIndex) continue;
        if (priorInteractiveIndex != null && index <= priorInteractiveIndex) continue;
        if (!running && answerIndex != null) {
          if (index < answerIndex && eligibleNarration(step, pos)) narrationSteps.add(index);
        } else if (streamingAnswer && streamingAnswerIndex != null) {
          if (index < streamingAnswerIndex && eligibleNarration(step, pos)) narrationSteps.add(index);
        } else if (running && firstActivityIndex != null && lastActivityIndex != null) {
          const v = step?.step?.value ?? step?.plannerResponse;
          const hasToolCalls = Boolean(v?.toolCalls?.length);
          const hasFollowupStep = lastIndex != null && index < lastIndex;
          if (index > firstActivityIndex && (index < lastActivityIndex || hasFollowupStep || hasToolCalls) && eligibleNarration(step, pos)) {
            narrationSteps.add(index);
          }
        } else if (running && firstActivityIndex == null && proseCandidates.length > 1) {
          if (lastIndex != null && index < lastIndex && (lastProseIndex == null || index !== lastProseIndex) && eligibleNarration(step, pos)) {
            narrationSteps.add(index);
          }
        }
      }
    }
    const phaseLogs = [];
    if (running && activity.size > 0 && narrationSteps.size > 0 && firstActivityIndex != null) {
      const makeBucket = () => ({
        counts: { edit: 0, read: 0, search: 0, command: 0, mcp: 0, skill: 0, subagent: 0, other: 0, failed: 0, stopped: 0 },
        files: new Set(), mcps: new Set(), skills: new Set(), subagents: new Set(),
        readFiles: new Set(), editFiles: new Set(), searchTerms: new Set(), commands: new Set(),
        unknownEdits: 0, hasAny: false,
      });
      const flushBucket = b => ({
        type: 'summary',
        counts: b.counts,
        files: b.files.size,
        unknownEdits: b.unknownEdits,
        mcps: [...b.mcps],
        skills: [...b.skills],
        subagents: [...b.subagents],
        readFiles: [...b.readFiles],
        editFiles: [...b.editFiles],
        searchTerms: [...b.searchTerms],
        commands: [...b.commands],
      });
      let bucket = makeBucket();
      const segSeen = new Set();
      for (const step of after) {
        const index = indexOfStep(step);
        if (index == null || index < firstActivityIndex) continue;
        if (priorInteractiveIndex != null && index <= priorInteractiveIndex) continue;
        if (narrationSteps.has(index)) {
          if (bucket.hasAny) {
            phaseLogs.push(flushBucket(bucket));
            bucket = makeBucket();
          }
          const v = step?.step?.value ?? step?.plannerResponse;
          const text = (v?.response?.trim?.() || v?.modifiedResponse?.trim?.() || '').trim();
          if (text) phaseLogs.push({ type: 'prose', text });
          continue;
        }
        const item = activity.get(index);
        if (!item || item.kind === 'process' || item.kind === 'thinking') continue;
        const id = step.metadata?.toolCall?.id || index;
        if (segSeen.has(id)) continue;
        segSeen.add(id);
        if (item.state === 'canceled' || item.state === 'interrupted') { bucket.counts.stopped++; bucket.hasAny = true; continue; }
        if (item.state === 'error' || item.state === 'invalid' || step.error) { bucket.counts.failed++; bucket.hasAny = true; continue; }
        if (item.state !== 'done') continue;
        bucket.counts[item.kind]++;
        bucket.hasAny = true;
        const editInfo = item.kind === 'edit' ? findEdit(step) : null;
        const target = extractTarget(step, item.kind, editInfo?.key);
        if (item.kind === 'read' && target) bucket.readFiles.add(target);
        if (item.kind === 'search' && target) bucket.searchTerms.add(target);
        if (item.kind === 'command' && target) bucket.commands.add(target);
        if (item.kind === 'mcp') {
          const label = item.server || item.tool || item.name;
          if (label) bucket.mcps.add(label);
        } else if (item.kind === 'skill') {
          if (item.skill) bucket.skills.add(item.skill);
        } else if (item.kind === 'subagent') {
          if (item.label) bucket.subagents.add(item.label);
        } else if (item.kind === 'edit') {
          if (target) bucket.editFiles.add(target);
          if (editInfo?.key) bucket.files.add(editInfo.key); else bucket.unknownEdits++;
        }
      }
    }
    const currentPhaseStartIndex = (running && phaseLogs.length > 0 && narrationSteps.size > 0)
      ? Math.max(...narrationSteps)
      : null;
    const phaseSuperseded = Boolean(
      phase && latestStepIndex != null && phase.stepIndex != null && latestStepIndex > phase.stepIndex &&
      plannerIndices.some(pi => pi > phase.stepIndex && pi < latestStepIndex)
    );
    const activePhase = running && !waiting && phase && !phaseSuperseded &&
      (currentPhaseStartIndex == null || phase.stepIndex == null || phase.stepIndex > currentPhaseStartIndex)
      ? phase
      : null;
    return {
      identity, startIndex, lastIndex, answerIndex, firstActivityIndex, currentPhaseStartIndex, priorInteractiveIndex, phaseStartedAt, hasInteractiveSteps, activity, narrationSteps, phaseLogs, stepMeta, toolSteps, counts, current, latest,
      mcps: [...mcps], skills: [...skills], subagents: [...subagents], activeSubagentSteps,
      readFiles: [...readFiles], editFiles: [...editFiles], searchTerms: [...searchTerms], commands: [...commands],
      phase: activePhase,
      phaseTexts: [...phaseTexts],
      running, waiting, thinking: thinkingActive, hasAnswer, streamingAnswer, sentAt, images,
      files: files.size, unknownEdits,
      patch: successfulEdits > 0 && patchCount === successfulEdits ? { added, removed } : null,
    };
  }

  const DOT_SEARCH_WORDS = new Set(['search', 'web', 'fetch', 'web_fetch', 'image_search']);
  const DOT_WRITE_WORDS = new Set(['write', 'edit', 'create', 'update', 'delete', 'remove', 'append', 'insert', 'replace', 'patch', 'send', 'post', 'add', 'save', 'upload', 'comment', 'artifacts']);
  const DOT_CODE_WORDS = new Set(['bash', 'exec', 'execute', 'run', 'shell', 'python', 'repl', 'script', 'eval', 'javascript', 'code']);
  const DOT_READ_WORDS = new Set(['read', 'view', 'get', 'list', 'find', 'query', 'retrieve', 'lookup', 'load', 'open', 'ls']);

  function dotStateForTurn(turn) {
    if (!turn || !turn.running) return null;
    const cur = turn.current;
    if (cur) {
      if (cur.kind === 'search') return 'search';
      if (cur.kind === 'read' || cur.kind === 'skill') return 'read';
      if (cur.kind === 'edit') return 'write';
      if (cur.kind === 'command') return 'code';
      if (cur.kind === 'subagent') {
        return /browser|research|search|explore/i.test(`${cur.label || ''} ${cur.name || ''}`) ? 'search' : 'default';
      }
      if (cur.kind === 'mcp' || cur.kind === 'other') {
        const tokens = `${cur.tool || ''} ${cur.name || ''}`.toLowerCase().split(/[\s:_-]+/).filter(Boolean);
        for (const token of tokens) {
          if (DOT_SEARCH_WORDS.has(token)) return 'search';
          if (DOT_WRITE_WORDS.has(token)) return 'write';
          if (DOT_CODE_WORDS.has(token)) return 'code';
          if (DOT_READ_WORDS.has(token)) return 'read';
        }
        return 'default';
      }
    }
    if (turn.thinking) return 'think';
    return 'default';
  }

  return { classify, describeTurn, dotStateForTurn, indexOfStep, isSubstantiveProse, statusOf };
})();
/* __AG_PLUGIN_TURN_ACTIVITY_MODEL_END__ */