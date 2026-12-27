import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../modules/shared/native-turn.js', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../modules/turn-activity/turn-activity-model.js', import.meta.url), 'utf8');
const model = runInNewContext(`${source}\nagTurnActivityModel`, { URL, btoa });
const user = { step: { case: 'userInput' }, metadata: { createdAt: '2026-12-05T09:00:00Z', sourceTrajectoryStepInfo: { stepIndex: 14 } } };
const reply = { step: { case: 'plannerResponse', value: { response: 'A final answer' } }, status: 3 };
const tool = (name, index, status = 3, value = {}, extra = {}) => ({
  step: { case: 'generic', value }, status,
  metadata: { toolCall: { name, id: `tool-${index}`, ...extra }, sourceTrajectoryStepInfo: { stepIndex: index } },
});
const turn = (steps, running = false) => model.describeTurn({ container: { steps: [user, ...steps], isLatest: true }, isRunning: running });
const plain = (value) => JSON.parse(JSON.stringify(value));

function edit(index, uri, changes) {
  return {
    status: 3,
    step: { case: 'codeAction', value: {
      actionSpec: { editFile: { path: { absoluteUri: uri } } },
      actionResult: { edit: { diff: { unifiedDiff: { lines: changes.map(type => ({ type })) } } } },
    } },
    metadata: { sourceTrajectoryStepInfo: { stepIndex: index } },
  };
}

test('a settled turn deduplicates files and keeps failed and canceled actions separate', () => {
  const t = turn([
    edit(15, 'file:///C:/Work/a.js', ['LINE_INSERT', 'LINE_DELETE', 'LINE_CONTEXT']),
    edit(16, 'c:\\work\\a.js', ['LINE_INSERT']),
    tool('grep_search', 17), tool('run_command', 18), tool('run_command', 19, 7), tool('run_command', 20, 6),
    tool('update_steps', 21), tool('run_command', 22, 3, {}, { id: 'tool-18' }), reply,
  ]);
  assert.equal(t.identity, 'step-14');
  assert.equal(t.hasAnswer, true);
  assert.equal(t.files, 1);
  assert.deepEqual(plain(t.patch), { added: 2, removed: 1 });
  assert.deepEqual(plain(t.counts), { edit: 2, read: 0, search: 1, command: 1, mcp: 0, skill: 0, subagent: 0, other: 0, failed: 1, stopped: 1 });
  assert.equal(t.activity.has(21), false);
});

test('missing edit identity and patch do not invent a file or a diff count', () => {
  const a = turn([tool('edit_file', 15), reply]);
  assert.equal(a.files, 0);
  assert.equal(a.unknownEdits, 1);
  assert.equal(a.patch, null);
  const b = turn([tool('write_file', 15, 3, {}, { argumentsJson: '{"TargetFile":"C:/work/a.js"}' }), reply]);
  assert.equal(b.files, 1);
  assert.equal(b.unknownEdits, 0);
  assert.equal(b.patch, null);
});

test('waiting, active states, visible prose and approval steps are not lost in the classifier', () => {
  const t = turn([tool('run_command', 15, 2), tool('ask_user_question', 16, 9)], true);
  assert.equal(t.waiting, true);
  assert.equal(t.running, true);
  assert.equal(t.current.kind, 'command');
  assert.equal(t.activity.has(16), false);
  assert.equal(model.classify(reply), null);
  assert.equal(model.classify({ step: { case: 'plannerResponse', value: { thinking: 'thought', response: 'Keep this' } } }), null);
  assert.equal(model.classify({ step: { case: 'plannerResponse', value: { thinking: 'thought' } } }).kind, 'thinking');
  assert.equal(model.classify(tool('run_command', 17, 3, { result: { media: [{}] } })), null);
  assert.equal(turn([user, reply]), null);
});

test('phase title tracks update_focus within the active turn, clears on finish/wait, and ignores user or reply images', () => {
  const userWithImg = { ...user, attachments: [{ mimeType: 'image/png', url: 'https://example.test/user-upload.png' }] };
  const replyWithImg = { step: { case: 'plannerResponse', value: { response: 'Done', media: [{ mimeType: 'image/png', url: 'https://example.test/reply-inline.png' }] } }, status: 3 };
  const focus1 = tool('update_focus', 15, 3, {}, { argumentsJson: JSON.stringify({ focus: '补充测试、构建并热重载' }) });
  const read1 = tool('read_file', 16, 2, {}, { argumentsJson: JSON.stringify({ Path: 'package.json' }) });
  const focus2 = tool('update_focus', 17, 3, {}, { argumentsJson: JSON.stringify({ focus: '验证真实窗口回归' }) });
  const shot = tool('browser', 18, 3, { result: { media: [
    { mimeType: 'image/png', url: 'https://example.test/tool-1.png', alt: 'first' },
    { mimeType: 'image/png', url: 'https://example.test/tool-2.png', alt: 'second' },
  ] } });

  // Even if props.isRunning flickers false while read1 is still active (status 2), running stays true (prevents 0.5s flash-expand).
  const flickering = model.describeTurn({ container: { steps: [userWithImg, focus1, read1], isLatest: true }, isRunning: false });
  assert.equal(flickering.running, true);
  assert.equal(flickering.phase?.text, '补充测试、构建并热重载');
  assert.equal(flickering.images.length, 0);

  // Next update_focus replaces previous phase; tool result images keep order and provenance; user/reply images excluded.
  const nextPhase = model.describeTurn({ container: { steps: [userWithImg, focus1, read1, focus2, shot], isLatest: true }, isRunning: true });
  assert.equal(nextPhase.phase?.text, '验证真实窗口回归');
  assert.deepEqual(plain(nextPhase.images.map(i => [i.src, i.stepIndex, i.order])), [
    ['https://example.test/tool-1.png', 18, 0],
    ['https://example.test/tool-2.png', 18, 1],
  ]);

  // Once settled, phase clears so running phrase never leaks into finished summary; reply images still excluded.
  const settled = model.describeTurn({ container: { steps: [userWithImg, focus1, shot, replyWithImg], isLatest: true }, isRunning: false });
  assert.equal(settled.running, false);
  assert.equal(settled.phase, null);
  assert.equal(settled.images.length, 2);

  // Top-level step.media and nested toolOutput.mediaItems with file URI / Uint8Array are extracted, while argumentsJson is skipped.
  const readImg = {
    ...tool('read_file', 19, 3, {
      toolOutput: { mediaItems: [{ mimeType: 'image/webp', fileUri: 'file:///C:/work/nested.webp' }] },
    }, {
      argumentsJson: JSON.stringify({ Path: 'file:///C:/work/input-arg.png' }),
    }),
    media: [
      { mime_type: 'image/png', uri: 'file:///C:/work/shot.png' },
      { mimeType: 'image/png', inlineData: new Uint8Array([137, 80, 78, 71]) },
    ],
  };
  const withTopMedia = model.describeTurn({ container: { steps: [user, readImg, reply], isLatest: true }, isRunning: false });
  assert.equal(withTopMedia.images.length, 3);
  assert.ok(withTopMedia.images.some(i => i.src === 'file:///C:/work/nested.webp'));
  assert.ok(withTopMedia.images.some(i => i.src === 'file:///C:/work/shot.png'));
  assert.ok(withTopMedia.images.some(i => i.src.startsWith('data:image/png;base64,')));
  assert.ok(!withTopMedia.images.some(i => i.src.includes('input-arg.png')));
});

test('MCP tool steps and SKILL.md reads are classified with server/skill names and preview URLs are extracted', () => {
  const mcp = {
    step: { case: 'mcpTool', value: { serverName: 'StitchMCP', screenshotUrl: 'https://lh3.googleusercontent.com/stitch-preview-abc' } },
    status: 3,
    metadata: { toolCall: { name: 'generate_variants', id: 'mcp-1' }, sourceTrajectoryStepInfo: { stepIndex: 25 } },
  };
  const skillRead = tool('read_file', 26, 3, {}, {
    argumentsJson: JSON.stringify({ Path: 'C:\\Users\\user\\.agents\\skills\\ui-ux-pro-max\\SKILL.md' }),
  });
  assert.deepEqual(plain(model.classify(mcp)), { kind: 'mcp', name: 'generate_variants', state: 'done', server: 'StitchMCP', tool: 'generate_variants' });
  assert.deepEqual(plain(model.classify(skillRead)), { kind: 'skill', name: 'read_file', state: 'done', skill: 'ui-ux-pro-max' });
  const t = turn([skillRead, mcp, reply]);
  assert.equal(t.activity.has(25), true);
  assert.equal(t.activity.has(26), true);
  assert.equal(t.counts.mcp, 1);
  assert.equal(t.counts.skill, 1);
  assert.deepEqual(plain(t.mcps), ['StitchMCP']);
  assert.deepEqual(plain(t.skills), ['ui-ux-pro-max']);
  assert.equal(t.images.length, 1);
  assert.equal(t.images[0].src, 'https://lh3.googleusercontent.com/stitch-preview-abc');
});

test('active thinking step does not override current or latest concrete task, and stepMeta records tool details', () => {
  const mcp = {
    step: { case: 'mcpTool', value: { serverName: 'StitchMCP' } },
    status: 3,
    metadata: { toolCall: { name: 'generate_variants', id: 'mcp-2', argumentsJson: JSON.stringify({ toolSummary: '生成首页风格变体' }) }, sourceTrajectoryStepInfo: { stepIndex: 30 } },
  };
  const thinking = {
    step: { case: 'plannerResponse', value: { thinking: 'Analyzing layout variants...' } },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 31 } },
  };
  const t = turn([mcp, thinking], true);
  assert.equal(t.current, null);
  assert.equal(t.latest?.kind, 'mcp');
  assert.equal(t.latest?.summary, '生成首页风格变体');
  assert.equal(t.stepMeta.get(30)?.summary, '生成首页风格变体');
  assert.deepEqual(plain(t.stepMeta.get(30)?.mcp), { server: 'StitchMCP', tool: 'generate_variants' });
});

test('only image bytes are encoded while extracting tool media', () => {
  let calls = 0;
  const isolated = runInNewContext(source + '\nagTurnActivityModel', {
    URL, btoa(s) { calls++; return btoa(s); },
  });
  const bytes = new Uint8Array([1, 2, 3]);
  const mixed = tool('browser', 15, 3, { media: [
    { mimeType: 'application/octet-stream', data: bytes },
    { mimeType: 'image/png', data: bytes },
  ] });
  const result = isolated.describeTurn({ container: { steps: [user, mixed, reply] } });
  assert.equal(calls, 1);
  assert.equal(result.images[0].src, 'data:image/png;base64,AQID');
});

test('narrationSteps captures pure intermediate planner prose when activity exists and excludes final/media/citation steps', () => {
  const narrBefore = { step: { case: 'plannerResponse', value: { response: 'Inspecting files first.' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 15 } } };
  const read1 = tool('read_file', 16, 3, {}, { argumentsJson: JSON.stringify({ Path: 'a.js' }) });
  const narrBetween = { step: { case: 'plannerResponse', value: { response: 'Now updating config.' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 17 } } };
  const narrWithMedia = { step: { case: 'plannerResponse', value: { response: 'See image', media: [{ mimeType: 'image/png', url: 'https://example.test/x.png' }] } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 18 } } };
  const narrWithCitations = { step: { case: 'plannerResponse', value: { response: 'Cited', citations: [{ id: 'c1' }] } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 19 } } };
  const narrError = { step: { case: 'plannerResponse', value: { response: 'Failed' } }, status: 3, error: { message: 'boom' }, metadata: { sourceTrajectoryStepInfo: { stepIndex: 20 } } };
  const edit1 = tool('edit_file', 21, 3, {}, { argumentsJson: JSON.stringify({ TargetFile: 'a.js' }) });
  const finalReply = { step: { case: 'plannerResponse', value: { response: 'All done.' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 22 } } };

  const settled = turn([narrBefore, read1, narrBetween, narrWithMedia, narrWithCitations, narrError, edit1, finalReply], false);
  assert.deepEqual([...settled.narrationSteps].sort((a, b) => a - b), [15, 17]);

  const running = turn([narrBefore, read1, narrBetween, edit1, { step: { case: 'plannerResponse', value: { response: 'Trailing thought' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 23 } } }], true);
  assert.deepEqual([...running.narrationSteps].sort((a, b) => a - b), [17]);

  const noActivity = turn([narrBefore, finalReply], false);
  assert.equal(noActivity.narrationSteps.size, 0);
});

test('priorInteractiveIndex stays monotonically anchored across running and waiting transitions', () => {
  const read1 = tool('read_file', 15, 3, {}, { argumentsJson: JSON.stringify({ Path: 'a.js' }) });
  const ask1 = tool('ask_question', 16, 3, {}, {});
  const read2 = { ...tool('read_file', 17, 3, {}, { argumentsJson: JSON.stringify({ Path: 'b.js' }) }) };
  read2.metadata.createdAt = '2026-12-19T08:02:00Z';
  const ask2Waiting = tool('ask_question', 18, 9, {}, {});

  const tRunning = turn([read1, ask1, read2], true);
  assert.equal(tRunning.priorInteractiveIndex, 16);
  assert.equal(tRunning.phaseStartedAt, Date.parse('2026-12-19T08:02:00Z'));
  assert.equal(tRunning.hasInteractiveSteps, true);

  // Entering waiting on ask2 must NOT drop priorInteractiveIndex to null or lose phaseStartedAt.
  const tWaiting = turn([read1, ask1, read2, ask2Waiting], true);
  assert.equal(tWaiting.waiting, true);
  assert.equal(tWaiting.priorInteractiveIndex, 18);
  assert.equal(tWaiting.phaseStartedAt, Date.parse('2026-12-19T08:02:00Z'));
});

test('dotStateForTurn maps running turn states across all six corner-dots modes and clears when settled', () => {
  const mkMcp = (toolName, status = 2) => ({
    step: { case: 'mcpTool', value: { serverName: 'DemoMCP' } },
    status,
    metadata: { toolCall: { name: toolName, id: `mcp-${toolName}` }, sourceTrajectoryStepInfo: { stepIndex: 50 } },
  });
  const thinking = {
    step: { case: 'plannerResponse', value: { thinking: 'Reasoning...' } },
    status: 2,
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 51 } },
  };

  assert.equal(model.dotStateForTurn(turn([tool('grep_search', 15, 2)], true)), 'search');
  assert.equal(model.dotStateForTurn(turn([tool('read_file', 15, 2)], true)), 'read');
  assert.equal(model.dotStateForTurn(turn([tool('read_file', 15, 2, {}, { argumentsJson: JSON.stringify({ Path: 'skills/demo/SKILL.md' }) })], true)), 'read');
  assert.equal(model.dotStateForTurn(turn([tool('edit_file', 15, 2)], true)), 'write');
  assert.equal(model.dotStateForTurn(turn([tool('run_command', 15, 2)], true)), 'code');
  assert.equal(model.dotStateForTurn(turn([mkMcp('web_search_docs')], true)), 'search');
  assert.equal(model.dotStateForTurn(turn([mkMcp('create_document')], true)), 'write');
  assert.equal(model.dotStateForTurn(turn([mkMcp('execute_script')], true)), 'code');
  assert.equal(model.dotStateForTurn(turn([mkMcp('list_screens')], true)), 'read');
  assert.equal(model.dotStateForTurn(turn([mkMcp('ping_health')], true)), 'default');
  assert.equal(model.dotStateForTurn(turn([tool('read_file', 15, 3), thinking], true)), 'think');
  assert.equal(model.dotStateForTurn(turn([tool('read_file', 15, 3)], true)), 'default');
  assert.equal(model.dotStateForTurn(turn([tool('run_command', 15, 3), reply], false)), null);
});

test('opening prose stays un-folded while running and intermediate milestone prose folds once next tool starts', () => {
  const opening = { step: { case: 'plannerResponse', value: { response: '收到，我先只读检查。' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 15 } } };
  const steps1 = tool('update_steps', 16, 3);
  const focus1 = tool('update_focus', 17, 3, {}, { argumentsJson: JSON.stringify({ focus: '读取源码' }) });
  const read1 = tool('read_file', 18, 3, {}, { argumentsJson: JSON.stringify({ Path: 'a.js' }) });
  const steps2 = tool('update_steps', 19, 3);
  const milestone = { step: { case: 'plannerResponse', value: { response: '已完成检查，开始跑测试。' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 20 } } };
  const cmd1 = tool('run_command', 21, 2);
  const finalReply = { step: { case: 'plannerResponse', value: { response: '全部完成。' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 22 } } };

  const step1 = turn([opening, steps1, focus1, read1], true);
  assert.equal(step1.firstActivityIndex, 16);
  assert.equal(step1.narrationSteps.size, 0);

  const step2 = turn([opening, steps1, focus1, read1, steps2, milestone, cmd1], true);
  assert.equal(step2.narrationSteps.has(15), false);
  assert.equal(step2.narrationSteps.has(20), true);

  const settled = turn([opening, steps1, focus1, read1, steps2, milestone, { ...cmd1, status: 3 }, finalReply], false);
  assert.deepEqual([...settled.narrationSteps].sort((a, b) => a - b), [15, 20]);
});

test('enter_plan_mode and exit_plan_mode classify as process in activity without incrementing counts.other', () => {
  const enter = {
    step: { case: 'planMode' },
    status: 3,
    metadata: { toolCall: { name: 'enter_plan_mode', id: 'pm-1' }, sourceTrajectoryStepInfo: { stepIndex: 15 } },
  };
  const exit = {
    step: { case: 'planMode' },
    status: 3,
    metadata: { toolCall: { name: 'exit_plan_mode', id: 'pm-2' }, sourceTrajectoryStepInfo: { stepIndex: 16 } },
  };
  const read1 = tool('read_file', 17, 3, {}, { argumentsJson: JSON.stringify({ Path: 'a.js' }) });

  const t = turn([enter, exit, read1, reply], false);
  assert.equal(t.activity.get(15)?.kind, 'process');
  assert.equal(t.activity.get(16)?.kind, 'process');
  assert.equal(t.counts.other, 0);
  assert.equal(t.counts.read, 1);
});

test('phaseLogs records prior phase tool summary and milestone prose while running and clears when settled', () => {
  const opening = { step: { case: 'plannerResponse', value: { response: '我先只读检查。' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 15 } } };
  const read1 = tool('read_file', 16, 3, {}, { argumentsJson: JSON.stringify({ Path: 'a.js' }) });
  const read2 = tool('read_file', 17, 3, {}, { argumentsJson: JSON.stringify({ Path: 'b.js' }) });
  const milestone = { step: { case: 'plannerResponse', value: { response: '已完成检查，开始跑测试。' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 18 } } };
  const cmd1 = tool('run_command', 19, 2, {}, { argumentsJson: JSON.stringify({ CommandLine: 'node --test' }) });
  const finalReply = { step: { case: 'plannerResponse', value: { response: '全部通过。' } }, status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 20 } } };

  const step1 = turn([opening, read1, read2], true);
  assert.deepEqual(plain(step1.phaseLogs), []);

  const step2 = turn([opening, read1, read2, milestone, cmd1], true);
  assert.equal(step2.phaseLogs.length, 2);
  assert.equal(step2.phaseLogs[0].type, 'summary');
  assert.equal(step2.phaseLogs[0].counts.read, 2);
  assert.equal(step2.phaseLogs[1].type, 'prose');
  assert.equal(step2.phaseLogs[1].text, '已完成检查，开始跑测试。');

  const settled = turn([opening, read1, read2, milestone, { ...cmd1, status: 3 }, finalReply], false);
  assert.deepEqual(plain(settled.phaseLogs), []);
});

test('active steps can change in place without retaining a cached thinking state', () => {
  const read = tool('read_file', 15);
  const planner = { step: { case: 'plannerResponse', value: { thinking: 'planning' } },
    status: 8, metadata: { sourceTrajectoryStepInfo: { stepIndex: 16 } } };
  assert.equal(turn([read, planner], true).thinking, true);
  planner.step.value.response = '开始查看。';
  const writing = turn([read, planner], true);
  assert.equal(writing.thinking, false);
  assert.equal(writing.writing, true);
  planner.step.value.toolCalls = [{ name: 'read_file' }];
  assert.equal(turn([read, planner], true).writing, false);
});

test('phase and total count the same completed calls, failures and interruptions exactly once', () => {
  const steps = [
    tool('read_file', 15, 2), tool('read_file', 16, 3, {}, { id: 'tool-15' }),
    tool('read_file', 17, 3, {}, { id: 'tool-15' }), tool('run_command', 18, 7),
    tool('run_command', 19, 12), edit(20, 'file:///work/a.js', ['LINE_INSERT']),
    { step: { case: 'plannerResponse', value: { response: '开始验证。' } },
      status: 3, metadata: { sourceTrajectoryStepInfo: { stepIndex: 21 } } },
    tool('run_command', 22, 2),
  ];
  const result = turn(steps, true);
  const phase = result.phaseLogs[0];
  assert.equal(result.counts.read, 1);
  assert.equal(result.counts.failed, 1);
  assert.equal(result.counts.stopped, 1);
  assert.deepEqual(phase.counts, result.counts);
  assert.deepEqual(phase.patch, result.patch);
});

test('successive questions split tool counts, including native interaction metadata', () => {
  const first = tool('default_api:ask_question', 16);
  const second = tool('generic', 19);
  second.completedInteractions = [{ response: { interaction: { case: 'askQuestion' } } }];
  const result = turn([tool('read_file', 15), first, tool('run_command', 17), second,
    tool('grep_search', 20), reply]);
  assert.equal(result.history.length, 2);
  assert.equal(result.history[0].summary.counts.read, 1);
  assert.equal(result.history[1].summary.counts.command, 1);
  assert.equal(result.segmentStart, 19);
  assert.equal(result.counts.read + result.counts.command, 0);
  assert.equal(result.counts.search, 1);
  assert.deepEqual([...result.toolSteps], [20]);
});
