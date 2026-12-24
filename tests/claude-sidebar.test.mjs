import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import {
  apportionCounts,
  buildLiveProgress,
  buildWindowsExplorerSpawn,
  checkoutGitBranch,
  classifyRetryReason,
  classifyTrajectoryStatus,
  clearTranscriptCache,
  closeUnbalancedFences,
  collectAllRunningBackgroundTasks,
  collectConversationEdits,
  collectLatestSteps,
  collectLatestFocus,
  collectStepBackgroundTasks,
  detectGitOperation,
  detectPreviewStudioCapability,
  exportConversationMarkdown,
  extractContextBreakdown,
  fetchTrajectoryStepsWithTail,
  isSafeBranchName,
  parseTaskMdChecklist,
  pickUniqueFilePath,
  detectPackageManager,
  goalsFromSections,
  inspectGitChanges,
  isProjectServer,
  readSettings,
  readTranscriptIncremental,
  readWorkspaceScripts,
  resolveDownloadsDir,
  saveConversationMarkdown,
  selectProjectTasks,
  shortSubagentModel,
  stopBackgroundTask,
  updateSettings,
} from '../plugins/claude-sidebar/sidecars/workspace/main.mjs';
import { buildCustomAssets } from '../scripts/build-custom.mjs';

function makeTempDir(prefix = 'anti-pro-max-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('detectPackageManager recognizes pnpm, yarn, bun, and defaults to npm', (t) => {
  const base = makeTempDir();
  t.after(() => rmSync(base, { recursive: true, force: true }));

  const dNpm = join(base, 'npm-proj');
  mkdirSync(dNpm);
  assert.equal(detectPackageManager(dNpm), 'npm');

  const dPnpm = join(base, 'pnpm-proj');
  mkdirSync(dPnpm);
  writeFileSync(join(dPnpm, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
  assert.equal(detectPackageManager(dPnpm), 'pnpm');

  const dYarn = join(base, 'yarn-proj');
  mkdirSync(dYarn);
  writeFileSync(join(dYarn, 'yarn.lock'), '');
  assert.equal(detectPackageManager(dYarn), 'yarn');

  const dBun = join(base, 'bun-proj');
  mkdirSync(dBun);
  writeFileSync(join(dBun, 'bun.lockb'), '');
  assert.equal(detectPackageManager(dBun), 'bun');
});

test('readWorkspaceScripts parses package.json, pyproject.toml (uv/poetry), and Makefile', (t) => {
  const ws = makeTempDir('ws-scripts-');
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  writeFileSync(join(ws, 'pnpm-lock.yaml'), '');
  writeFileSync(
    join(ws, 'package.json'),
    JSON.stringify({ scripts: { dev: 'vite', build: 'vite build' } })
  );
  writeFileSync(join(ws, 'uv.lock'), '');
  writeFileSync(
    join(ws, 'pyproject.toml'),
    `[project]\nname = "demo"\n\n[project.scripts]\nserve = "demo.cli:main"\n`
  );
  writeFileSync(
    join(ws, 'Makefile'),
    `.PHONY: test\ntest:\n\tpytest\nlint:\n\truff check .\n`
  );

  const scripts = readWorkspaceScripts(ws);
  assert.deepEqual(
    scripts.map((s) => `${s.runner}:${s.name}`),
    ['pnpm:dev', 'pnpm:build', 'uv:serve', 'make:test', 'make:lint']
  );
});

test('workspace preferences persist independently and preserve older sidebar settings', (t) => {
  const dir = makeTempDir('settings-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const settingsPath = join(dir, 'sidebar.json');
  const options = { settingsPath, themeConfigPath: join(dir, 'theme.json') };
  assert.deepEqual(readSettings(options), {
    ok: true, sidebar: { lang: 'auto', handoffLang: 'auto', terminal: 'auto', autoRefresh: true }, hostLocale: null,
  });
  assert.equal(existsSync(settingsPath), false);
  writeFileSync(settingsPath, JSON.stringify({ lang: 'en', terminal: 'wt', futureKey: 'retained' }));
  assert.equal(readSettings(options).sidebar.autoRefresh, true);
  const updated = updateSettings({ sidebar: { terminal: 'pwsh', handoffLang: 'zh-CN', autoRefresh: false, lang: 'zh-CN', injected: true } }, options);
  assert.deepEqual(updated.sidebar, { lang: 'en', terminal: 'pwsh', handoffLang: 'zh-CN', autoRefresh: false });
  assert.equal(JSON.parse(readFileSync(settingsPath, 'utf8')).futureKey, 'retained');
  const saved = readFileSync(settingsPath, 'utf8');
  updateSettings({ sidebar: { terminal: 'invalid', handoffLang: 'invalid', autoRefresh: 'true' } }, options);
  assert.equal(readFileSync(settingsPath, 'utf8'), saved);
});

test('the sidebar follows the host language without writing global settings', (t) => {
  const dir = makeTempDir('settings-readonly-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const settingsPath = join(dir, 'sidebar.json');
  const themeConfigPath = join(dir, 'theme.json');
  const options = { settingsPath, themeConfigPath };
  const initial = JSON.stringify({ preset: 'apple', modules: { i18n: true, soundAlerts: true } });
  writeFileSync(themeConfigPath, initial);
  assert.equal(readSettings(options).hostLocale, 'zh-CN');
  assert.equal(updateSettings({ themePatch: { preset: 'morandi', modules: { i18n: false } } }, options).ok, true);
  assert.equal(existsSync(settingsPath), false);
  updateSettings({ sidebar: { terminal: 'powershell' }, themePatch: { installedLocale: 'en' } }, options);
  assert.equal(readFileSync(themeConfigPath, 'utf8'), initial);
  writeFileSync(themeConfigPath, JSON.stringify({ modules: { i18n: false } }));
  assert.equal(readSettings(options).hostLocale, 'en');
  writeFileSync(themeConfigPath, JSON.stringify({ enabled: false, modules: { i18n: true } }));
  assert.equal(readSettings(options).hostLocale, null);
});

test('conversation edits omit pending and failed steps and count each confirmed file once', (t) => {
  const dir = makeTempDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const step = (name, status, lines, error) => ({
    type: 'CORTEX_STEP_TYPE_CODE_ACTION', status, error,
    codeAction: {
      actionSpec: { editFile: { path: { absoluteUri: pathToFileURL(join(dir, name)).href } } },
      actionResult: { edit: { diff: { unifiedDiff: { lines } } } },
    },
  });
  const diff = [{ type: 'UNIFIED_DIFF_LINE_TYPE_INSERT', text: 'confirmed change' }];
  const { files } = collectConversationEdits([
    step('pending.js', 'CORTEX_STEP_STATUS_PENDING', diff),
    step('cancelled.js', 6, diff),
    step('failed.js', 3, diff, { message: 'failed' }),
    step('unknown.js', undefined, []),
    step('confirmed.js', 'CORTEX_STEP_STATUS_DONE', diff),
    step('confirmed.js', undefined, diff),
  ]);
  assert.deepEqual(files.map(({ name, editCount }) => [name, editCount]), [['confirmed.js', 2]]);
});

test('conversation deliverables from commands and responses are prioritized ahead of intermediate edits', (t) => {
  const dir = makeTempDir('deliverables-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const inputsDir = join(dir, 'inputs');
  const pagesDir = join(dir, 'runs', '20261210T145004Z-r2', 'rendered', 'pages');
  const run1Dir = join(dir, 'runs', '20261210T144913Z-r1', 'rendered');
  const run2Dir = join(dir, 'runs', '20261210T145004Z-r2', 'rendered');
  const deployedDir = join(dir, 'deployed');
  mkdirSync(inputsDir, { recursive: true });
  mkdirSync(pagesDir, { recursive: true });
  mkdirSync(run1Dir, { recursive: true });
  mkdirSync(deployedDir, { recursive: true });

  const inputPdf = join(inputsDir, 'assignment6.pdf');
  const viewedSourcePdf = join(dir, 'prompt_problem.pdf');
  const historicPdf = join(dir, 'historic_old.pdf');
  const linedPaper = join(dir, 'lined_paper_ch34.png');
  const pagePng = join(pagesDir, '01.png');
  const oldPdf = join(run1Dir, 'homework_solutions.pdf');
  const newPdf = join(run2Dir, 'homework_solutions.pdf');
  const chartPng = join(dir, 'posterior_plot.png');
  const reportHtml = join(dir, 'summary_report.html');
  const deployedHtml = join(deployedDir, 'index.html');
  const failedPdf = join(dir, 'failed_output.pdf');
  const mdFile = join(dir, '01.md');
  const webHtml = join(dir, 'index.html');

  for (const f of [inputPdf, viewedSourcePdf, historicPdf, linedPaper, pagePng, oldPdf, newPdf, chartPng, reportHtml, deployedHtml, failedPdf, mdFile, webHtml]) {
    writeFileSync(f, 'stub');
  }
  // Mark historicPdf as created days before the conversation started
  const oldDate = new Date('2026-12-01T00:00:00Z');
  utimesSync(historicPdf, oldDate, oldDate);

  const diff = [{ type: 'UNIFIED_DIFF_LINE_TYPE_INSERT', text: 'line' }];
  const codeStep = (filePath, ts) => ({
    type: 'CORTEX_STEP_TYPE_CODE_ACTION',
    status: 'CORTEX_STEP_STATUS_DONE',
    metadata: { completedAt: ts },
    codeAction: {
      actionSpec: { createFile: { path: { absoluteUri: pathToFileURL(filePath).href } } },
      actionResult: { edit: { diff: { unifiedDiff: { lines: diff } } } },
    },
  });

  const { files } = collectConversationEdits([
    {
      type: 'CORTEX_STEP_TYPE_VIEW_FILE',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: { createdAt: '2026-12-10T14:46:00Z' },
      viewFile: { absolutePathUri: pathToFileURL(viewedSourcePdf).href },
    },
    codeStep(mdFile, '2026-12-10T14:55:00Z'),
    codeStep(webHtml, '2026-12-10T14:56:00Z'),
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: { completedAt: '2026-12-10T14:47:00Z' },
      runCommand: {
        commandLine: `Get-ChildItem "${dir}" -Filter *.pdf | Select-Object FullName`,
        exitCode: 0,
        combinedOutput: { full: `Saved historic: ${historicPdf}\n${JSON.stringify({ status: 'passed', pdf: historicPdf })}` },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: { completedAt: '2026-12-10T14:48:00Z' },
      runCommand: {
        commandLine: `hwsol read-page --source "${viewedSourcePdf}" --output "${linedPaper}"`,
        exitCode: 1,
        combinedOutput: { full: JSON.stringify({ status: 'failed', pdf: failedPdf }) },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: { completedAt: '2026-12-10T14:49:00Z' },
      runCommand: {
        commandLine: 'hwsol render --manifest job.json',
        exitCode: 0,
        combinedOutput: { full: JSON.stringify({ status: 'passed', pdf: oldPdf }) },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: { completedAt: '2026-12-10T14:50:00Z' },
      runCommand: {
        commandLine: `hwsol render --manifest job.json && python plot.py -o "${chartPng}"`,
        exitCode: 0,
        combinedOutput: { full: `${JSON.stringify({ status: 'passed', pdf: newPdf })}\nSaved report: ${reportHtml}\nSaved old: ${historicPdf}` },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: { completedAt: '2026-12-10T14:51:00Z' },
      plannerResponse: {
        response: [
          `[homework_solutions.pdf](${pathToFileURL(newPdf).href})`,
          `[01.png](${pathToFileURL(pagePng).href})`,
          `[lined_paper_ch34.png](${pathToFileURL(linedPaper).href})`,
          `[assignment6.pdf](${pathToFileURL(inputPdf).href})`,
          `[prompt_problem.pdf](${pathToFileURL(viewedSourcePdf).href})`,
          `[historic_old.pdf](${pathToFileURL(historicPdf).href})`,
          `[deployed/index.html](${pathToFileURL(deployedHtml).href})`,
          `[index.html](${pathToFileURL(webHtml).href})`,
        ].join('\n'),
      },
    },
  ]);

  assert.deepEqual(
    files.map((f) => [f.path, f.deliverableTier, f.deliverableKind, f.source, f.superseded]),
    [
      [newPdf, 2, 'PDF', 'command', false],
      [chartPng, 1, 'PNG', 'command', false],
      [reportHtml, 1, 'HTML', 'command', false],
      [webHtml, 0, '', 'edit', false],
      [mdFile, 0, '', 'edit', false],
      [oldPdf, 0, '', 'command', true],
    ],
  );
  assert.equal(files[0].deliverable, true);
  assert.equal(files[0].referencedInResponse, true);
  assert.equal(files[3].deliverable, false);
  assert.equal(files[5].deliverable, false);
  assert.equal(files[5].superseded, true);
});

test('workspace index.html routes binary deliverables directly without diff fallback', () => {
  const html = readFileSync(join(process.cwd(), 'plugins/claude-sidebar/sidecars/workspace/index.html'), 'utf8');
  assert.ok(html.includes('openConversationOutputFile'));
  assert.ok(html.includes('buildDuplicateHintMap'));
  assert.ok(!html.includes('formatLocalShortTime'));
  assert.ok(!html.includes('output-file-sub'));
  assert.ok(html.includes('isBinaryNonDiff'));
  assert.ok(html.includes('output-badge'));
  assert.ok(html.includes('classifyFileIconKind'));
  assert.ok(html.includes('fileTypeIconHtml(f.path || f.name)'));
  assert.ok(html.includes('fileTypeIconHtml(ent.fullPath || ent.name)'));

  const extStart = html.indexOf('  function fileExtLower(filePath)');
  const iconEnd = html.indexOf('  function findAgentFileEntry(fullPath)');
  const dupStart = html.indexOf('  const GENERIC_DIR_SEG_RE =');
  const dupEnd = html.indexOf('  function hasPreviewStudio()');
  assert.ok(extStart > 0 && iconEnd > extStart);
  assert.ok(dupStart > 0 && dupEnd > dupStart);

  const helpers = new Function(`
    ${html.slice(extStart, iconEnd)}
    ${html.slice(dupStart, dupEnd)}
    return { classifyFileIconKind, fileTypeIconHtml, buildDuplicateHintMap };
  `)();

  assert.equal(helpers.classifyFileIconKind('src/app.tsx'), 'code');
  assert.equal(helpers.classifyFileIconKind('Dockerfile'), 'code');
  assert.equal(helpers.classifyFileIconKind('scripts/deploy.ps1'), 'script');
  assert.equal(helpers.classifyFileIconKind('report/index.html'), 'web');
  assert.equal(helpers.classifyFileIconKind('config/settings.json'), 'config');
  assert.equal(helpers.classifyFileIconKind('hw/submission.pdf'), 'doc');
  assert.equal(helpers.classifyFileIconKind('data/metrics.csv'), 'table');
  assert.equal(helpers.classifyFileIconKind('deck/review.pptx'), 'slides');
  assert.equal(helpers.classifyFileIconKind('assets/hero.png'), 'image');
  assert.equal(helpers.classifyFileIconKind('clips/demo.mp4'), 'video');
  assert.equal(helpers.classifyFileIconKind('audio/alert.mp3'), 'audio');
  assert.equal(helpers.classifyFileIconKind('dist/release.tar.gz'), 'archive');
  assert.equal(helpers.classifyFileIconKind('notes/mystery.unknown'), 'file');
  const codeIcon = helpers.fileTypeIconHtml('src/main.ts');
  assert.ok(codeIcon.includes('data-file-kind="code"'));
  assert.ok(!codeIcon.includes('<polyline'));
  assert.ok(codeIcon.includes('m14 4-4 16'));

  const scriptIcon = helpers.fileTypeIconHtml('scripts/deploy.ps1');
  assert.ok(scriptIcon.includes('data-file-kind="script"'));
  assert.ok(!scriptIcon.includes('<rect'));

  const videoIcon = helpers.fileTypeIconHtml('clips/demo.mp4');
  assert.ok(videoIcon.includes('data-file-kind="video"'));
  assert.ok(videoIcon.includes('<rect'));

  const dupHints = helpers.buildDuplicateHintMap([
    { name: 'out.pdf', path: 'C:/job_flow/runs/r1/out.pdf', updatedAt: '2026-12-13T08:15:00Z' },
    { name: 'out.pdf', path: 'C:/job_flow/runs/r2/out.pdf', updatedAt: '2026-12-13T08:45:00Z' },
  ]);
  assert.equal(dupHints.get('C:/job_flow/runs/r1/out.pdf'), 'r1');
  assert.equal(dupHints.get('C:/job_flow/runs/r2/out.pdf'), 'r2');

  const sameDirHints = helpers.buildDuplicateHintMap([
    { name: 'out.pdf', path: 'C:/job_flow/rendered/out.pdf', updatedAt: '2026-12-13T08:15:00Z' },
    { name: 'out.pdf', path: 'C:/job_flow/output/out.pdf', updatedAt: '2026-12-13T08:45:00Z' },
  ]);
  assert.equal(sameDirHints.get('C:/job_flow/rendered/out.pdf'), 'job_flow');
  assert.equal(sameDirHints.get('C:/job_flow/output/out.pdf'), 'job_flow');
});

test('workspace-scoped deliverable discovery resolves relative command paths and silently generated artifacts inside time window', (t) => {
  const ws = makeTempDir('ws-deliverables-');
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  const outDir = join(ws, 'out');
  const distDir = join(ws, 'dist');
  mkdirSync(outDir, { recursive: true });
  mkdirSync(distDir, { recursive: true });

  const relFlagPdf = join(outDir, 'manual.pdf');
  const relStdoutDocx = join(outDir, 'brief.docx');
  const silentZip = join(distDir, 'release-bundle.zip');
  const preExistingPdf = join(ws, 'old-spec.pdf');
  const laterConversationPdf = join(ws, 'future-task.pdf');

  for (const f of [relFlagPdf, relStdoutDocx, silentZip, preExistingPdf, laterConversationPdf]) {
    writeFileSync(f, 'stub');
  }

  const baseMs = Date.parse('2026-12-10T10:00:00Z');
  utimesSync(preExistingPdf, new Date(baseMs - 3600_000), new Date(baseMs - 3600_000));
  utimesSync(relFlagPdf, new Date(baseMs + 3_000), new Date(baseMs + 3_000));
  utimesSync(relStdoutDocx, new Date(baseMs + 4_000), new Date(baseMs + 4_000));
  utimesSync(silentZip, new Date(baseMs + 6_000), new Date(baseMs + 6_000));
  utimesSync(laterConversationPdf, new Date(baseMs + 3600_000), new Date(baseMs + 3600_000));

  const { files } = collectConversationEdits([
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: {
        startedAt: new Date(baseMs + 1_000).toISOString(),
        completedAt: new Date(baseMs + 5_000).toISOString(),
      },
      runCommand: {
        commandLine: 'pandoc notes.md -o out/manual.pdf && python export.py',
        exitCode: 0,
        combinedOutput: { full: 'Exported ./out/brief.docx successfully' },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: {
        startedAt: new Date(baseMs + 5_500).toISOString(),
        completedAt: new Date(baseMs + 8_000).toISOString(),
      },
      runCommand: {
        commandLine: 'python pack_release.py',
        exitCode: 0,
        combinedOutput: { full: 'Done.' },
      },
    },
  ], { workspacePath: ws });

  assert.deepEqual(
    files.map((f) => [f.name, f.deliverableTier, f.deliverableKind]),
    [
      ['release-bundle.zip', 2, 'ZIP'],
      ['manual.pdf', 2, 'PDF'],
      ['brief.docx', 2, 'DOCX'],
    ],
  );
});

test('goalsFromSections formats active and completed goal items cleanly', () => {
  const goals = goalsFromSections([
    {
      key: 'goals',
      title: 'Goals',
      items: [
        { value: { '@type': 'type.googleapis.com/exa.GoalState', goalText: 'Build module bundler', state: 'STATE_ACTIVE' } },
        { value: { '@type': 'type.googleapis.com/exa.GoalState', goalText: 'Finish setup', state: 'STATE_COMPLETED' } },
      ],
    },
  ]);

  assert.equal(goals.length, 2);
  assert.equal(goals[0].text, 'Build module bundler');
  assert.equal(goals[0].status, '进行中');
  assert.equal(goals[1].text, 'Finish setup');
  assert.equal(goals[1].status, '已完成');
});

test('inspectGitChanges reports branch, untracked, and modified files on a temp git repo', async (t) => {
  const repo = makeTempDir('git-repo-');
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  execFileSync('git', ['init'], { cwd: repo });
  execFileSync('git', ['config', 'user.email', 'ci@example.com'], { cwd: repo });
  execFileSync('git', ['config', 'user.name', 'CI Bot'], { cwd: repo });

  writeFileSync(join(repo, 'app.txt'), 'hello\n');
  execFileSync('git', ['add', 'app.txt'], { cwd: repo });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repo });

  writeFileSync(join(repo, 'app.txt'), 'hello\nworld\n');
  writeFileSync(join(repo, 'new.txt'), 'untracked\n');

  const res = await inspectGitChanges(repo);
  assert.equal(res.isRepo, true);
  assert.equal(res.fileCount, 2);
  assert.ok(res.additions >= 1);
  assert.equal(res.files.some((f) => f.path === 'app.txt' && f.status === 'M'), true);
  assert.equal(res.files.some((f) => f.path === 'new.txt' && f.status === 'U'), true);
});

test('buildCustomAssets generates valid full and subset bundles', (t) => {
  const outAll = makeTempDir('build-all-');
  const outSub = makeTempDir('build-sub-');
  t.after(() => {
    rmSync(outAll, { recursive: true, force: true });
    rmSync(outSub, { recursive: true, force: true });
  });

  const fullRes = buildCustomAssets({ modules: ['all'], outDir: outAll });
  assert.deepEqual(fullRes.modules, ['quota-bar', 'clawd-mascot', 'i18n-supplement', 'sidebar-bridge', 'turn-timing', 'turn-activity', 'claude-motion', 'claude-micro', 'composer-polish', 'sound-alerts']);
  assert.equal(existsSync(fullRes.jsPath), true);
  assert.equal(existsSync(fullRes.cssPath), true);

  const fullJs = readFileSync(fullRes.jsPath, 'utf8');
  assert.match(fullJs, /__AG_PLUGIN_QUOTA_BAR_START__/);
  assert.match(fullJs, /__AG_PLUGIN_CLAWD_MASCOT_START__/);
  assert.match(fullJs, /__AG_PLUGIN_CLAUDE_SIDEBAR_ENTRY_START__/);
  assert.match(fullJs, /__AG_PLUGIN_TURN_TIMING_START__/);
  assert.match(fullJs, /__AG_PLUGIN_TURN_ACTIVITY_MODEL_START__[\s\S]*__AG_PLUGIN_TURN_ACTIVITY_START__/);
  assert.match(readFileSync(fullRes.cssPath, 'utf8'), /__AG_PLUGIN_TURN_ACTIVITY_CSS_START__/);
  assert.match(fullJs, /__AG_PLUGIN_SOUND_ALERTS_START__/);

  const subRes = buildCustomAssets({ modules: ['quota-bar'], outDir: outSub });
  assert.deepEqual(subRes.modules, ['quota-bar']);
  const subJs = readFileSync(subRes.jsPath, 'utf8');
  assert.match(subJs, /__AG_PLUGIN_QUOTA_BAR_START__/);
  assert.doesNotMatch(subJs, /__AG_PLUGIN_CLAWD_MASCOT_START__/);
});

test('isProjectServer matches workspace path boundaries in cmd or exe', () => {
  const ws = 'C:\\Users\\Demo\\repo';
  assert.equal(isProjectServer({ cmd: '"node.exe" "C:\\Users\\Demo\\repo\\server.js"' }, ws), true);
  assert.equal(isProjectServer({ exe: 'C:\\Users\\Demo\\repo\\.venv\\Scripts\\python.exe', cmd: 'python -m app' }, ws), true);
  assert.equal(isProjectServer({ cmd: 'vite --root=C:/Users/Demo/repo' }, ws), true);
  assert.equal(isProjectServer({ cmd: '"node.exe" "C:\\Users\\Demo\\repo-other\\server.js"' }, ws), false);
  assert.equal(isProjectServer({ cmd: '"D:\\Program Files\\ZCode\\ZCode.exe"' }, ws), false);
  assert.equal(isProjectServer({ cmd: '"node.exe" "C:\\Users\\Demo\\repo\\server.js"' }, ''), false);
});

test('sidebar-bridge keeps open-side-question and removes self-hosted review stage hooks', async () => {
  const bridgeSrc = readFileSync(join(process.cwd(), 'modules/sidebar-bridge/sidebar-bridge.js'), 'utf8');
  assert.doesNotMatch(bridgeSrc, /send-review/);
  assert.doesNotMatch(bridgeSrc, /sync-review-stage/);
  assert.ok(bridgeSrc.includes('claude-sidebar:open-side-question'));
  assert.ok(bridgeSrc.includes('__AG_PLUGIN_CLAUDE_SIDEBAR_ENTRY_START__'));
});

test('workspace index.html delegates file/diff review to native fileView and includes new capabilities', () => {
  const html = readFileSync(join(process.cwd(), 'plugins/claude-sidebar/sidecars/workspace/index.html'), 'utf8');
  assert.doesNotMatch(html, /id="preview-drawer"/);
  assert.doesNotMatch(html, /deliverReviewToAgent/);
  assert.ok(html.includes('openInNativeTab'));
  assert.ok(html.includes('toggleAuxPane'));
  assert.ok(html.includes('btn-export-md'));
  assert.ok(html.includes('env-topbar'));
  assert.ok(html.includes('env-tip-pop'));
  assert.ok(html.includes('steps-phase-badge'));
  assert.ok(html.includes('openConversationTab'));
  assert.ok(html.includes('toggleConversation'));
  assert.ok(html.includes('data-open-conversation'));
  assert.ok(html.includes('taskStatusCompleted'));
});

test('collectStepBackgroundTasks extracts daemon commands, schedule, and workflow steps while ignoring sync commands', () => {
  const items = collectStepBackgroundTasks([
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: {
        createdAt: '2026-12-10T01:00:00Z',
        completedAt: '2026-12-10T01:00:02Z',
        toolCall: { id: 'c1', name: 'run_command', argumentsJson: JSON.stringify({ CommandLine: 'git status', IsDaemon: false }) },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_DONE',
      metadata: {
        createdAt: '2026-12-10T01:01:00Z',
        completedAt: '2026-12-10T01:01:05Z',
        toolCall: { id: 'c2', name: 'run_command', argumentsJson: JSON.stringify({ CommandLine: 'npm run dev', IsDaemon: true, toolSummary: 'Dev server startup' }) },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_GENERIC',
      status: 'CORTEX_STEP_STATUS_RUNNING',
      metadata: {
        createdAt: '2026-12-10T01:02:00Z',
        toolCall: { id: 'c3', name: 'schedule', argumentsJson: JSON.stringify({ Prompt: 'Check build status' }) },
      },
    },
    {
      type: 'CORTEX_STEP_TYPE_GENERIC',
      status: 'CORTEX_STEP_STATUS_DONE',
      error: { message: 'boom' },
      metadata: {
        createdAt: '2026-12-10T01:03:00Z',
        toolCall: { id: 'c4', name: 'run_workflow', argumentsJson: JSON.stringify({ Description: 'Batch lint check' }) },
      },
    },
  ], 'conv-main');

  assert.equal(items.length, 3);
  assert.equal(items[0].title, 'Dev server startup');
  assert.equal(items[0].status, 'completed');
  assert.equal(items[1].title, 'Check build status');
  assert.equal(items[1].status, 'running');
  assert.equal(items[2].title, 'Batch lint check');
  assert.equal(items[2].status, 'failed');
});

test('selectProjectTasks merges live tasks, subagents/swarm workers, and completed step tasks with running-first ordering', () => {
  const summaries = {
    'conv-root': {
      status: 'CASCADE_RUN_STATUS_IDLE',
      stepCount: 20,
      annotations: { title: 'Main Session' },
      trajectoryMetadata: { rootConversationId: 'conv-root', projectId: 'proj-1' },
    },
    'conv-sub-run': {
      status: 'CASCADE_RUN_STATUS_RUNNING',
      stepCount: 8,
      createdTime: '2026-12-10T01:05:00Z',
      lastModifiedTime: '2026-12-10T01:06:00Z',
      trajectoryMetadata: {
        rootConversationId: 'conv-root',
        parentConversationId: 'conv-root',
        projectId: 'proj-1',
        subagentSpec: { typeName: 'research', role: 'Codebase Researcher' },
      },
    },
    'conv-swarm-done': {
      status: 'CASCADE_RUN_STATUS_IDLE',
      stepCount: 42,
      createdTime: '2026-12-10T01:00:00Z',
      lastModifiedTime: '2026-12-10T01:03:00Z',
      trajectoryMetadata: {
        rootConversationId: 'conv-root',
        parentConversationId: 'conv-root',
        projectId: 'proj-1',
        subagentSpec: { typeName: 'worker', role: 'Swarm Worker (turn-activity)' },
      },
    },
    'conv-sub-failed': {
      status: 'CASCADE_RUN_STATUS_ERROR',
      stepCount: 5,
      createdTime: '2026-12-10T00:50:00Z',
      lastModifiedTime: '2026-12-10T00:55:00Z',
      trajectoryMetadata: {
        rootConversationId: 'conv-root',
        parentConversationId: 'conv-root',
        projectId: 'proj-1',
        subagentSpec: { typeName: 'research', role: 'Broken Reviewer' },
      },
    },
    'conv-other-proj': {
      status: 'CASCADE_RUN_STATUS_RUNNING',
      stepCount: 10,
      trajectoryMetadata: { rootConversationId: 'conv-other-proj', projectId: 'proj-2' },
    },
  };

  const liveTasks = [
    { conversationId: 'conv-root', task: { taskId: 't1', description: 'Dev server startup', startTime: '2026-12-10T01:07:00Z' } },
  ];
  const stepTasks = [
    { id: 'step:dup', kind: 'task', status: 'completed', title: 'Dev server startup', conversationId: 'conv-root', startTime: '2026-12-10T01:07:00Z', updatedAt: '2026-12-10T01:07:00Z', canOpen: false },
    { id: 'step:done', kind: 'task', status: 'completed', title: 'Run unit tests', conversationId: 'conv-root', startTime: '2026-12-10T01:01:00Z', updatedAt: '2026-12-10T01:02:00Z', canOpen: false },
  ];

  const items = selectProjectTasks(liveTasks, summaries, {
    conversationId: 'conv-root',
    stepTasks,
  });

  // Running items come first (live task + running subagent), then completed/failed items
  assert.equal(items.length, 5);
  assert.equal(items[0].status, 'running');
  assert.equal(items[1].status, 'running');
  assert.equal(items[0].title, 'Dev server startup');
  assert.equal(items[1].title, 'Codebase Researcher');
  assert.equal(items[1].canOpen, true);
  assert.equal(items[1].conversationId, 'conv-sub-run');

  const swarmItem = items.find((i) => i.conversationId === 'conv-swarm-done');
  assert.equal(swarmItem.kind, 'swarm');
  assert.equal(swarmItem.status, 'completed');
  assert.equal(swarmItem.canOpen, true);
  assert.equal(swarmItem.stepCount, 42);

  const failedItem = items.find((i) => i.conversationId === 'conv-sub-failed');
  assert.equal(failedItem.status, 'failed');
  assert.equal(classifyTrajectoryStatus({ status: 'CASCADE_RUN_STATUS_CANCELLED', stepCount: 2 }), 'stopped');
});

test('collectLatestSteps picks only the latest update_steps call and workspace defaults collapse context', () => {
  const older = {
    metadata: {
      toolCall: {
        name: 'update_steps',
        argumentsJson: JSON.stringify({
          steps: [
            { title: '旧任务步骤 A', status: 'done' },
            { title: '旧任务步骤 B', status: 'pending' },
          ],
        }),
      },
    },
  };
  const latest = {
    metadata: {
      toolCall: {
        name: 'update_steps',
        argumentsJson: JSON.stringify({
          steps: [
            { title: '核对提交版文献基数', status: 'done' },
            { title: '检索与核查补充文献', status: 'done' },
            { title: '整理新增书目与引用位置', status: 'in_progress' },
          ],
        }),
      },
    },
  };
  const res = collectLatestSteps([older, { type: 'other' }, latest]);
  assert.equal(res.done, 2);
  assert.equal(res.total, 3);
  assert.deepEqual(res.items, [
    { title: '核对提交版文献基数', status: 'done' },
    { title: '检索与核查补充文献', status: 'done' },
    { title: '整理新增书目与引用位置', status: 'in_progress' },
  ]);

  const html = readFileSync(join(process.cwd(), 'plugins/claude-sidebar/sidecars/workspace/index.html'), 'utf8');
  assert.ok(html.includes('<section class="section" id="sec-context">'));
  assert.ok(html.includes('id="ctx-header" aria-expanded="false"'));
  assert.ok(html.includes('id="sec-steps"'));
  assert.ok(html.includes('id="steps-header"'));
  assert.ok(html.includes('id="steps-list"'));
});

test('collectLatestSteps parses plannerResponse.toolCalls and transcript tool_calls stringified args', () => {
  const fromPlanner = collectLatestSteps([
    {
      plannerResponse: {
        toolCalls: [
          { name: 'read_file', argumentsJson: '{}' },
          {
            name: 'update_steps',
            argumentsJson: JSON.stringify({
              steps: [
                { title: '步骤一', status: 'done' },
                { title: '步骤二', status: 'in_progress' },
              ],
            }),
          },
        ],
      },
    },
  ]);
  assert.equal(fromPlanner.done, 1);
  assert.equal(fromPlanner.total, 2);
  assert.deepEqual(fromPlanner.items, [
    { title: '步骤一', status: 'done' },
    { title: '步骤二', status: 'in_progress' },
  ]);

  const fromTranscript = collectLatestSteps([
    {
      type: 'PLANNER_RESPONSE',
      tool_calls: [
        {
          name: 'update_steps',
          args: {
            steps: JSON.stringify([
              { title: '核对文献', status: 'done' },
              { title: '补充引用', status: 'done' },
            ]),
          },
        },
      ],
    },
  ]);
  assert.equal(fromTranscript.done, 2);
  assert.equal(fromTranscript.total, 2);
  assert.deepEqual(fromTranscript.items, [
    { title: '核对文献', status: 'done' },
    { title: '补充引用', status: 'done' },
  ]);
});

test('parseTaskMdChecklist parses leaf items and collectLatestFocus extracts update_focus', () => {
  const md = [
    '- [x] **父任务**',
    '  - [x] `子任务 A`',
    '  - [/] 子任务 B',
    '- [ ] 收尾验证',
  ].join('\n');
  const parsed = parseTaskMdChecklist(md);
  assert.equal(parsed.done, 1);
  assert.equal(parsed.total, 3);
  assert.deepEqual(parsed.items, [
    { title: '子任务 A', status: 'done' },
    { title: '子任务 B', status: 'in_progress' },
    { title: '收尾验证', status: 'pending' },
  ]);

  assert.equal(collectLatestFocus([
    {
      plannerResponse: {
        toolCalls: [
          { name: 'update_focus', argumentsJson: JSON.stringify({ focus: '排查侧边栏状态' }) },
        ],
      },
    },
    {
      type: 'PLANNER_RESPONSE',
      tool_calls: [
        { name: 'update_focus', args: { focus: '"同步本地插件目录"' } },
      ],
    },
  ]), '同步本地插件目录');

  const html = readFileSync(join(process.cwd(), 'plugins/claude-sidebar/sidecars/workspace/index.html'), 'utf8');
  assert.ok(html.includes('id="steps-focus"'));
  assert.ok(html.includes('id="steps-header" aria-expanded="false"'));

  const ctxIdx = html.indexOf('<section class="section" id="sec-context">');
  const stepsIdx = html.indexOf('<section class="section" id="sec-steps"');
  const connIdx = html.indexOf('<section class="section" id="sec-connectors">');
  assert.ok(ctxIdx !== -1 && stepsIdx !== -1 && connIdx !== -1);
  assert.ok(ctxIdx < stepsIdx && stepsIdx < connIdx, 'steps section should appear right below context and before connectors');

  assert.ok(html.includes('--env-fs-body: 13px;'));
  assert.ok(html.includes('--env-fs-secondary: 12px;'));
  assert.ok(html.includes('--env-fs-meta: 11px;'));
  assert.ok(html.includes('--env-subtle:'));
  assert.match(html, /\.section-title\s*\{[^}]*color:\s*var\(--env-fg-strong\)[^}]*font-size:\s*var\(--env-fs-body\)/);
  assert.match(html, /\.accordion-title\s*\{[^}]*color:\s*var\(--env-fg-strong\)[^}]*font-size:\s*var\(--env-fs-body\)/);
});

test('readTranscriptIncremental hits cache, appends delta bytes, and resets on truncation', (t) => {
  clearTranscriptCache();
  const dir = makeTempDir('inc-jsonl-');
  t.after(() => {
    clearTranscriptCache();
    rmSync(dir, { recursive: true, force: true });
  });
  const log = join(dir, 'transcript.jsonl');
  writeFileSync(log, JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: 'hi' }) + '\n');

  const r1 = readTranscriptIncremental('c1', { logPath: log });
  assert.equal(r1.entries.length, 1);
  assert.equal(r1.cacheHit, false);

  const r2 = readTranscriptIncremental('c1', { logPath: log });
  assert.equal(r2.entries.length, 1);
  assert.equal(r2.cacheHit, true);

  writeFileSync(log,
    JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: 'hi' }) + '\n' +
    JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: 'hello' }) + '\n'
  );
  const r3 = readTranscriptIncremental('c1', { logPath: log });
  assert.equal(r3.entries.length, 2);
  assert.equal(r3.incremental, true);

  writeFileSync(log, JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: 'reset' }) + '\n');
  const r4 = readTranscriptIncremental('c1', { logPath: log });
  assert.equal(r4.entries.length, 1);
  assert.equal(r4.entries[0].content, 'reset');
});

test('classifyRetryReason and buildLiveProgress detect phases, 90s stall, retries, and stale steps', () => {
  assert.equal(classifyRetryReason('HTTP 429 RESOURCE_EXHAUSTED')?.code, 'rate-limit');
  assert.equal(classifyRetryReason('stream idle timeout')?.code, 'stream-stall');
  assert.equal(classifyRetryReason('503 Service Unavailable')?.code, 'unavailable');

  const now = Date.parse('2026-12-13T02:02:00Z');
  const stall = buildLiveProgress({
    summary: { status: 'CASCADE_RUN_STATUS_RUNNING' },
    steps: [
      { type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: { createdAt: '2026-12-13T02:00:00Z' } },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'CORTEX_STEP_STATUS_RUNNING', metadata: { createdAt: '2026-12-13T02:00:10Z' } },
    ],
    resolvedSteps: { items: [{ title: 'Old', status: 'done' }], updatedAtMs: Date.parse('2026-12-13T01:50:00Z') },
    now,
  });
  assert.equal(stall.active, true);
  assert.equal(stall.phase, 'streaming');
  assert.equal(stall.stallSuspected, true);
  assert.equal(stall.stale, true);

  const retry = buildLiveProgress({
    summary: { status: 'CASCADE_RUN_STATUS_RUNNING' },
    steps: [
      { type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: { createdAt: '2026-12-13T02:01:50Z' } },
      { type: 'CORTEX_STEP_TYPE_ERROR_MESSAGE', error: { message: '429 rate limit' }, metadata: { createdAt: '2026-12-13T02:01:55Z' } },
    ],
    now,
  });
  assert.equal(retry.phase, 'retrying');
  assert.equal(retry.retrySummary?.code, 'rate-limit');
});

test('fetchTrajectoryStepsWithTail recovers tail steps past 64 MiB truncation and oversized-step 500s', async () => {
  const calls = [];
  const makeStep = (idx, ts) => ({
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_DONE',
    metadata: { createdAt: ts },
    idx,
  });
  const fetcher = async (method, body) => {
    calls.push({ method, body });
    const off = body.stepOffset ?? 0;
    if (off === 0) {
      return { ok: true, data: { steps: Array.from({ length: 284 }, (_, i) => makeStep(i, '2026-12-14T12:43:18Z')) } };
    }
    if (off === 284 || off === 414) {
      return { ok: false, reason: 'http_500' };
    }
    if (off >= 464) {
      const count = 494 - off;
      return { ok: true, data: { steps: Array.from({ length: count }, (_, i) => makeStep(off + i, '2026-12-14T14:57:36Z')) } };
    }
    return { ok: true, data: { steps: [makeStep(off, '2026-12-14T13:00:00Z')] } };
  };

  const full = await fetchTrajectoryStepsWithTail('conv-1', 494, { fetcher });
  assert.equal(full.ok, true);
  assert.equal(full.reachedTail, true);
  assert.equal(full.tailOnly, false);
  assert.equal(full.tailSteps.at(-1)?.idx, 493);
  assert.ok(full.steps.length > 284);

  calls.length = 0;
  const tailOnly = await fetchTrajectoryStepsWithTail('conv-1', 494, { fetcher, tailOnly: true });
  assert.equal(tailOnly.ok, true);
  assert.equal(tailOnly.reachedTail, true);
  assert.equal(tailOnly.tailOnly, true);
  assert.ok(calls.every(c => (c.body.stepOffset ?? 0) > 0));
});

test('buildLiveProgress respects summary.lastModifiedTime, extended metadata timestamps, and stepsTruncated', () => {
  const now = Date.parse('2026-12-14T14:58:00Z');
  const freshBySummary = buildLiveProgress({
    summary: { status: 'CASCADE_RUN_STATUS_RUNNING', lastModifiedTime: '2026-12-14T14:57:50Z' },
    steps: [
      { type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: { createdAt: '2026-12-14T12:42:51Z' } },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'CORTEX_STEP_STATUS_RUNNING', metadata: { createdAt: '2026-12-14T12:43:18Z' } },
    ],
    now,
  });
  assert.equal(freshBySummary.stallSuspected, false);
  assert.equal(freshBySummary.silentMs, 10_000);

  const freshByExtendedTs = buildLiveProgress({
    summary: { status: 'CASCADE_RUN_STATUS_RUNNING' },
    steps: [
      { type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: { createdAt: '2026-12-14T14:50:00Z' } },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'CORTEX_STEP_STATUS_RUNNING', metadata: { createdAt: '2026-12-14T14:50:05Z', finishedGeneratingAt: '2026-12-14T14:57:40Z' } },
    ],
    now,
  });
  assert.equal(freshByExtendedTs.stallSuspected, false);
  assert.equal(freshByExtendedTs.silentMs, 20_000);

  const truncatedWithoutSummaryClock = buildLiveProgress({
    summary: { status: 'CASCADE_RUN_STATUS_RUNNING' },
    steps: [
      { type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: { createdAt: '2026-12-14T12:42:51Z' } },
    ],
    stepsTruncated: true,
    now,
  });
  assert.equal(truncatedWithoutSummaryClock.stallSuspected, false);

  const latest = collectLatestSteps([
    {
      type: 'CORTEX_STEP_TYPE_GENERIC',
      metadata: {
        completedAt: '2026-12-14T14:57:39Z',
        toolCall: { name: 'update_steps', arguments: { steps: [{ title: 'Step A', status: 'in_progress' }] } },
      },
    },
  ]);
  assert.equal(latest.updatedAtMs, Date.parse('2026-12-14T14:57:39Z'));
});

test('apportionCounts and extractContextBreakdown split skills, align totals, detect compaction and routing', () => {
  const counts = apportionCounts([10, 20, 30], 100);
  assert.equal(counts.reduce((a, b) => a + b, 0), 100);

  const ctx = extractContextBreakdown([
    {
      modelDisplayName: 'Gemini 4 Neon (High)',
      model: 'gemini-4-neon-high',
      responseModel: 'claude-sonnet-4-6',
      usage: { inputTokens: 8000, cacheReadTokens: 2000, outputTokens: 500 },
      chatStartMetadata: {
        contextWindowMetadata: {
          maxContextTokens: 200000,
          estimatedTokensUsed: 10000,
          tokenBreakdown: {
            groups: [
              { type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: 4000, children: [{ label: 'skills', numTokens: 1500 }, { label: 'base', numTokens: 2500 }] },
              { type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: 6000 },
            ],
          },
        },
      },
    },
  ], { compactionCount: 1, hasPendingCompact: true });
  assert.equal(ctx.compactions, 1);
  assert.equal(ctx.compactedPending, true);
  assert.equal(ctx.routingSwitched, true);
  assert.equal(ctx.responseModel, 'Claude Sonnet 4.6');
  assert.ok(ctx.segments.some(s => s.key === 'skills'));
  const sumSeg = ctx.segments.reduce((a, s) => a + s.tokens, 0);
  assert.equal(sumSeg, ctx.usedTokens);

  const sameModel = extractContextBreakdown([
    {
      modelDisplayName: 'Gemini 4 Hydrogen (Medium)',
      model: 'gemini-4-hydrogen-medium',
      responseModel: 'gemini-4-hydrogen',
      usage: { inputTokens: 1000, outputTokens: 100 },
    },
  ]);
  assert.equal(sameModel.modelName, 'Hydrogen (中)');
  assert.equal(sameModel.routingSwitched, false);

  const neonCtx = extractContextBreakdown([
    {
      modelDisplayName: 'Gemini Neon (Medium)',
      model: 'MODEL_PLACEHOLDER_M533',
      responseModel: 'gemini-4-neon',
      usage: { inputTokens: 1200, outputTokens: 200 },
    },
  ]);
  assert.equal(neonCtx.modelName, 'Neon (中)');
  assert.equal(neonCtx.routingSwitched, false);

  const heliumCtx = extractContextBreakdown([
    {
      modelDisplayName: 'Gemini Helium (XHigh)',
      model: 'MODEL_PLACEHOLDER_M999',
      usage: { inputTokens: 800, outputTokens: 100 },
    },
  ]);
  assert.equal(heliumCtx.modelName, 'Helium (超高)');

  const orchCtx = extractContextBreakdown([
    {
      modelDisplayName: 'Orchestrator (Neon)',
      model: 'MODEL_PLACEHOLDER_M500',
      usage: { inputTokens: 900, outputTokens: 100 },
    },
  ]);
  assert.equal(orchCtx.modelName, '编排器 (Neon)');
});

test('Git helpers preserve CJK filenames, validate branch names, and block checkout during rebase', async (t) => {
  assert.equal(isSafeBranchName('feat/test-1'), true);
  assert.equal(isSafeBranchName('--orphan'), false);
  assert.equal(isSafeBranchName('bad..name'), false);

  const repo = makeTempDir('git-cjk-');
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  execFileSync('git', ['init'], { cwd: repo });
  execFileSync('git', ['config', 'user.email', 'ci@example.com'], { cwd: repo });
  execFileSync('git', ['config', 'user.name', 'CI Bot'], { cwd: repo });
  writeFileSync(join(repo, '中文测试.txt'), 'hello\n');
  execFileSync('git', ['-c', 'core.quotepath=false', 'add', '中文测试.txt'], { cwd: repo });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repo });
  writeFileSync(join(repo, '中文测试.txt'), 'hello\nworld\n');

  const status = await inspectGitChanges(repo);
  assert.ok(status.files.some(f => f.path === '中文测试.txt'));

  mkdirSync(join(repo, '.git', 'rebase-merge'), { recursive: true });
  assert.equal(detectGitOperation(repo), 'rebase');
  const blocked = await checkoutGitBranch({ workspacePath: repo, branch: 'main' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /rebase/);
});

test('closeUnbalancedFences and exportConversationMarkdown export clean turns', (t) => {
  assert.equal(closeUnbalancedFences('```js\nconst a = 1;'), '```js\nconst a = 1;\n```');
  assert.equal(closeUnbalancedFences('```js\nconst a = 1;\n```'), '```js\nconst a = 1;\n```');
  assert.equal(shortSubagentModel('Gemini 4 Neon (High)'), 'Neon');
  assert.equal(shortSubagentModel('Gemini Neon (Medium)'), 'Neon');
  assert.equal(shortSubagentModel('Gemini Helium (XHigh)'), 'Helium');
  assert.equal(shortSubagentModel('Gemini Carbon (High)'), 'Carbon');
  assert.equal(shortSubagentModel('Gemini Hydrogen (Low)'), 'Hydrogen');
  assert.equal(shortSubagentModel('Gemini Argon (High)'), 'Argon');

  const dir = makeTempDir('export-md-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, 'transcript.jsonl');
  writeFileSync(log, [
    JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '你好' }),
    JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', thinking: '分析中', content: '```ts\nconst x = 1;' }),
  ].join('\n') + '\n');
  const res = exportConversationMarkdown('c1', { logPath: log, title: '测试导出', lang: 'zh-CN' });
  assert.equal(res.ok, true);
  assert.equal(res.turnCount, 1);
  assert.ok(res.markdown.includes('# 测试导出'));
  assert.ok(res.markdown.includes('## 第 1 轮'));
  assert.ok(res.markdown.includes('<details><summary>思考过程</summary>'));
  assert.ok(res.markdown.includes('const x = 1;\n```'));
});

test('saveConversationMarkdown writes UTF-8 files with collision numbering and resolves downloads dir', async (t) => {
  const dir = makeTempDir('save-md-');
  const outDir = join(dir, 'exports');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const log = join(dir, 'transcript.jsonl');
  writeFileSync(log, [
    JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '测试导出写入磁盘' }),
    JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '已确认内容。' }),
  ].join('\n') + '\n');

  const first = await saveConversationMarkdown('c1', { logPath: log, outputDir: outDir, title: '我的对话', lang: 'zh-CN' });
  assert.equal(first.ok, true);
  assert.equal(first.filename, '我的对话.md');
  assert.equal(first.savedPath, join(outDir, '我的对话.md'));
  assert.equal(existsSync(first.savedPath), true);
  assert.ok(readFileSync(first.savedPath, 'utf8').includes('测试导出写入磁盘'));

  const second = await saveConversationMarkdown('c1', { logPath: log, outputDir: outDir, title: '我的对话', lang: 'zh-CN' });
  assert.equal(second.ok, true);
  assert.equal(second.filename, '我的对话 (2).md');
  assert.equal(second.savedPath, join(outDir, '我的对话 (2).md'));
  assert.equal(existsSync(second.savedPath), true);

  const reserved = await saveConversationMarkdown('c1', { logPath: log, outputDir: outDir, title: 'CON', lang: 'zh-CN' });
  assert.equal(reserved.ok, true);
  assert.equal(reserved.filename, 'conversation.md');
  assert.equal(existsSync(reserved.savedPath), true);

  assert.equal(pickUniqueFilePath(outDir, '我的对话.md'), join(outDir, '我的对话 (3).md'));

  const dlDir = await resolveDownloadsDir({ bypassCache: true });
  assert.ok(dlDir && existsSync(dlDir), `Expected existing downloads directory, got: ${dlDir}`);

  const html = readFileSync(join(process.cwd(), 'plugins', 'claude-sidebar', 'sidecars', 'workspace', 'index.html'), 'utf8');
  assert.ok(html.includes('res.savedPath'));
  assert.ok(html.includes('exportMdReveal'));
  assert.ok(!html.includes('URL.createObjectURL'));

  const fileSpec = buildWindowsExplorerSpawn('G:/Download/查找导出的Markdown文件路径 (2).md', 'file');
  assert.equal(fileSpec.command, 'explorer.exe');
  assert.equal(fileSpec.options.windowsVerbatimArguments, true);
  assert.equal(fileSpec.options.windowsHide, undefined);
  assert.match(fileSpec.args[0], /^\/select,".+查找导出的Markdown文件路径 \(2\)\.md"$/);

  const folderSpec = buildWindowsExplorerSpawn('G:/Download', 'folder');
  assert.equal(folderSpec.command, 'explorer.exe');
  assert.equal(folderSpec.options.windowsHide, undefined);
});

test('sidebar-bridge handles official review targeting and single-file diff fallback cleanly', async () => {
  const bridgeSrc = readFileSync(join(process.cwd(), 'modules/sidebar-bridge/sidebar-bridge.js'), 'utf8');

  function makeEl(opts = {}) {
    const attrs = { ...(opts.attrs || {}) };
    const children = [];
    const el = {
      tagName: (opts.tag || 'div').toUpperCase(),
      textContent: opts.text || '',
      dataset: { ...(opts.dataset || {}) },
      visible: opts.visible !== false,
      clicked: 0,
      scrolled: false,
      parentElement: null,
      children,
      appendChild(child) {
        child.parentElement = el;
        children.push(child);
        return child;
      },
      getAttribute(k) {
        if (k === 'data-testid' && el.dataset.testid !== undefined) return el.dataset.testid;
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'data-testid') el.dataset.testid = String(v);
      },
      getClientRects() { return el.visible ? [{ width: 120, height: 28, left: 600, top: 80 }] : []; },
      getBoundingClientRect() { return el.visible ? { width: 120, height: 28, left: 600, top: 80 } : { width: 0, height: 0, left: 0, top: 0 }; },
      scrollIntoView() { el.scrolled = true; },
      click() {
        el.clicked += 1;
        opts.onClick?.(el);
      },
      dispatchEvent() { return true; },
      matches(sel) {
        return sel.split(',').map(s => s.trim()).some((part) => {
          if (!part) return false;
          if (part === ':disabled') return attrs.disabled !== undefined;
          if (part === '[aria-disabled="true"]') return attrs['aria-disabled'] === 'true';
          if (part === '[data-disabled]') return attrs['data-disabled'] !== undefined;
          if (part === '[hidden]') return attrs.hidden !== undefined;
          if (part === '[inert]') return attrs.inert !== undefined;
          if (part === 'button') return el.tagName === 'BUTTON';
          if (part === 'a') return el.tagName === 'A';
          if (part === 'iframe[data-testid="sidecar-iframe"]') return el.tagName === 'IFRAME' && el.getAttribute('data-testid') === 'sidecar-iframe';
          if (part === '[data-side-panel-strip]') return attrs['data-side-panel-strip'] !== undefined;
          if (part === '[data-pane-id]') return attrs['data-pane-id'] !== undefined;
          if (part === '[data-testid="conversation-view"]') return el.getAttribute('data-testid') === 'conversation-view';
          if (part === '[data-testid="file-view"]') return el.getAttribute('data-testid') === 'file-view';
          if (part === '[data-testid="aux-pane-split"]') return el.getAttribute('data-testid') === 'aux-pane-split';
          if (part === '.monaco-diff-editor') return (attrs.class || '').split(/\s+/).includes('monaco-diff-editor');
          const eq = part.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
          if (eq) return el.getAttribute(eq[1]) === eq[2];
          const has = part.match(/^\[([a-zA-Z0-9_-]+)\]$/);
          if (has) return el.getAttribute(has[1]) !== null;
          const inc = part.match(/^\[([a-zA-Z0-9_-]+)\*="([^"]*)"\]$/);
          if (inc) return String(el.getAttribute(inc[1]) || '').includes(inc[2]);
          const tagRole = part.match(/^([a-z]+)\[([a-zA-Z0-9_-]+)\]$/);
          if (tagRole) return el.tagName === tagRole[1].toUpperCase() && el.getAttribute(tagRole[2]) !== null;
          return false;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    return el;
  }

  const root = makeEl({ tag: 'div' });
  const pane = root.appendChild(makeEl({ attrs: { 'data-pane-id': 'p1' } }));
  const auxSplit = pane.appendChild(makeEl({ dataset: { testid: 'aux-pane-split' } }));
  const strip = auxSplit.appendChild(makeEl({ attrs: { 'data-side-panel-strip': '', 'data-active-tab-id': 'sidecar__claude-sidebar/workspace__/' } }));

  const sentMessages = [];
  const iframeWin = {
    postMessage(msg, origin) { sentMessages.push({ msg, origin }); },
  };
  const iframe = auxSplit.appendChild(makeEl({
    tag: 'iframe',
    dataset: { testid: 'sidecar-iframe' },
    attrs: { src: 'plugin://claude-sidebar--workspace-100/?token=abc&conversationId=c1' },
  }));
  iframe.contentWindow = iframeWin;
  iframe.src = 'plugin://claude-sidebar--workspace-100/?token=abc&conversationId=c1';

  const reviewContainer = auxSplit.appendChild(makeEl({ visible: false }));
  const dupRow1 = reviewContainer.appendChild(makeEl({ tag: 'button', text: 'index.js', attrs: { 'data-path': 'src/index.js', 'aria-expanded': 'false' } }));
  const dupRow2 = reviewContainer.appendChild(makeEl({ tag: 'button', text: 'index.js', attrs: { 'data-path': 'pkg/index.js', 'aria-expanded': 'false' } }));

  const reviewTab = strip.appendChild(makeEl({
    tag: 'button',
    text: '审阅更改',
    attrs: { role: 'tab', 'data-tab-id': 'review_changes' },
    onClick() {
      strip.setAttribute('data-active-tab-id', 'review_changes');
      iframe.visible = false;
      reviewContainer.visible = true;
    },
  }));

  const fileView = auxSplit.appendChild(makeEl({ dataset: { testid: 'file-view' }, visible: false }));
  const diffEditor = fileView.appendChild(makeEl({ attrs: { class: 'monaco-diff-editor' }, visible: false }));
  let hasDiff = true;
  const diffToggle = fileView.appendChild(makeEl({
    tag: 'button',
    attrs: { 'aria-label': 'Toggle file diff', 'aria-pressed': 'false' },
    onClick(btn) {
      const next = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', next ? 'true' : 'false');
      if (hasDiff) {
        diffEditor.visible = next;
        fileView.textContent = '';
      } else {
        diffEditor.visible = false;
        fileView.textContent = next ? '暂无文件差异对比' : '';
      }
    },
  }));

  const listeners = new Map();
  const win = {
    document: {
      documentElement: root,
      querySelectorAll: (s) => root.querySelectorAll(s),
      querySelector: (s) => root.querySelector(s),
      addEventListener() {},
      removeEventListener() {},
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    URL,
    performance,
    setTimeout,
    clearTimeout,
    innerWidth: 1400,
    PointerEvent: class PointerEvent { constructor(t, o) { this.type = t; Object.assign(this, o); } },
  };
  win.window = win;
  win.top = win;

  runInNewContext(bridgeSrc, win);
  const frameOrigin = new URL(iframe.src).origin;
  const dispatchMessage = async (data, expectedResultType) => {
    sentMessages.length = 0;
    for (const fn of listeners.get('message') || []) {
      fn({ source: iframeWin, origin: frameOrigin, data });
    }
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      if (sentMessages.some(m => m.msg?.type === expectedResultType)) break;
      await new Promise(r => setTimeout(r, 15));
    }
    return sentMessages.map(m => m.msg);
  };

  // 1) Open Review Changes and disambiguate pkg/index.js from src/index.js
  const msgs1 = await dispatchMessage({
    type: 'claude-sidebar:open-review',
    requestId: 'req-1',
    filePath: 'C:/repo/pkg/index.js',
    relPath: 'pkg/index.js',
    fileUri: 'file:///C:/repo/pkg/index.js',
  }, 'claude-sidebar:open-review-result');
  assert.equal(msgs1[0].type, 'claude-sidebar:open-review-ack');
  assert.equal(msgs1[1].type, 'claude-sidebar:open-review-result');
  assert.equal(msgs1[1].ok, true);
  assert.equal(msgs1[1].mode, 'review');
  assert.equal(reviewTab.clicked, 1);
  assert.equal(dupRow2.clicked, 1);
  assert.equal(dupRow1.clicked, 0);

  // 2) File absent from Review Changes returns not-in-review
  iframe.visible = true;
  const msgs2 = await dispatchMessage({
    type: 'claude-sidebar:open-review',
    requestId: 'req-2',
    filePath: 'C:/repo/missing.js',
    relPath: 'missing.js',
  }, 'claude-sidebar:open-review-result');
  assert.equal(msgs2[1].ok, false);
  assert.equal(msgs2[1].reason, 'not-in-review');

  // 3) Single-file diff works even when sidecar iframe is hidden behind fileView
  iframe.visible = false;
  reviewContainer.visible = false;
  fileView.visible = true;
  const msgs3 = await dispatchMessage({
    type: 'claude-sidebar:open-file-diff',
    requestId: 'req-3',
    filePath: 'C:/repo/missing.js',
    relPath: 'missing.js',
  }, 'claude-sidebar:open-file-diff-result');
  assert.equal(msgs3[0].type, 'claude-sidebar:open-file-diff-ack');
  assert.equal(msgs3[1].ok, true);
  assert.equal(msgs3[1].mode, 'file-diff');
  assert.equal(diffEditor.visible, true);

  // 4) Single-file diff with "暂无文件差异对比" toggles back to source and reports no-diff
  hasDiff = false;
  diffEditor.visible = false;
  diffToggle.setAttribute('aria-pressed', 'false');
  const msgs4 = await dispatchMessage({
    type: 'claude-sidebar:open-file-diff',
    requestId: 'req-4',
    filePath: 'C:/repo/unchanged.js',
    relPath: 'unchanged.js',
  }, 'claude-sidebar:open-file-diff-result');
  assert.equal(msgs4[1].ok, false);
  assert.equal(msgs4[1].reason, 'no-diff');
  assert.equal(diffToggle.getAttribute('aria-pressed'), 'false');

  // 5) Verify index.html wires official review routing, context menu, and once-per-conversation fallback
  const html = readFileSync(join(process.cwd(), 'plugins/claude-sidebar/sidecars/workspace/index.html'), 'utf8');
  assert.ok(html.includes('openInOfficialReview'));
  assert.ok(html.includes('id="file-ctx-menu"'));
  assert.ok(html.includes('ctxPreviewSource'));
  assert.ok(html.includes('ctxOpenReview'));
  assert.ok(html.includes("item?.source !== 'tree' || isFileChanged(fullPath, relPath)"));
  assert.ok(html.includes('reviewFallbackNotified'));
  assert.ok(html.includes('openInPreviewStudio'));
  assert.ok(html.includes('openInNativeSource'));
  assert.ok(html.includes('ctxPreviewStudio'));
  assert.ok(html.includes('ctxPreviewSourceNative'));
  assert.ok(html.includes('hasPreviewStudio'));
});

test('detectPreviewStudioCapability reflects plugin install and enablement state', (t) => {
  const cfgDir = makeTempDir('preview-cap-');
  t.after(() => rmSync(cfgDir, { recursive: true, force: true }));

  const missing = detectPreviewStudioCapability(cfgDir, { bypassCache: true });
  assert.equal(missing.installed, false);
  assert.ok(missing.extensions.includes('.md'));
  assert.ok(missing.officeExtensions.includes('.docx'));

  const pluginDir = join(cfgDir, 'plugins', 'html-viewer');
  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(join(pluginDir, 'plugin.json'), JSON.stringify({ name: 'html-viewer' }), 'utf8');

  const enabled = detectPreviewStudioCapability(cfgDir, { bypassCache: true });
  assert.equal(enabled.installed, true);

  writeFileSync(join(cfgDir, 'config.json'), JSON.stringify({ plugins: { 'html-viewer': { enabled: false } } }), 'utf8');
  const disabled = detectPreviewStudioCapability(cfgDir, { bypassCache: true });
  assert.equal(disabled.installed, false);
});

test('sidebar-bridge coordinates Preview Studio, native source/diff, and aux-pane reopen focus', async () => {
  const bridgeSrc = readFileSync(join(process.cwd(), 'modules/sidebar-bridge/sidebar-bridge.js'), 'utf8');

  function makeEl(opts = {}) {
    const attrs = { ...(opts.attrs || {}) };
    const children = [];
    const el = {
      tagName: (opts.tag || 'div').toUpperCase(),
      textContent: opts.text || '',
      dataset: { ...(opts.dataset || {}) },
      visible: opts.visible !== false,
      clicked: 0,
      parentElement: null,
      children,
      appendChild(child) { child.parentElement = el; children.push(child); return child; },
      getAttribute(k) {
        if (k === 'data-testid' && el.dataset.testid !== undefined) return el.dataset.testid;
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'data-testid') el.dataset.testid = String(v);
      },
      getClientRects() { return el.visible ? [{ width: 120, height: 28, left: 600, top: 80 }] : []; },
      getBoundingClientRect() { return el.visible ? { width: 120, height: 28, left: 600, top: 80 } : { width: 0, height: 0, left: 0, top: 0 }; },
      scrollIntoView() {},
      click() { el.clicked += 1; opts.onClick?.(el); },
      dispatchEvent() { return true; },
      matches(sel) {
        return sel.split(',').map(s => s.trim()).some((part) => {
          if (!part) return false;
          if (part === ':disabled') return attrs.disabled !== undefined;
          if (part === '[aria-disabled="true"]') return attrs['aria-disabled'] === 'true';
          if (part === '[data-disabled]') return attrs['data-disabled'] !== undefined;
          if (part === '[hidden]') return attrs.hidden !== undefined;
          if (part === '[inert]') return attrs.inert !== undefined;
          if (part === 'button') return el.tagName === 'BUTTON';
          if (part === 'iframe') return el.tagName === 'IFRAME';
          if (part === 'iframe[data-testid="sidecar-iframe"]') return el.tagName === 'IFRAME' && el.getAttribute('data-testid') === 'sidecar-iframe';
          if (part === 'iframe[data-testid*="mcp"]') return el.tagName === 'IFRAME' && String(el.getAttribute('data-testid') || '').includes('mcp');
          if (part === '[data-side-panel-strip]') return attrs['data-side-panel-strip'] !== undefined;
          if (part === '[data-pane-id]') return attrs['data-pane-id'] !== undefined;
          if (part === '[data-testid="file-view"]') return el.getAttribute('data-testid') === 'file-view';
          if (part === 'button[data-testid="toggle-aux-sidebar"]') return el.tagName === 'BUTTON' && el.getAttribute('data-testid') === 'toggle-aux-sidebar';
          if (part === '.monaco-diff-editor') return (attrs.class || '').split(/\s+/).includes('monaco-diff-editor');
          const eq = part.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
          if (eq) return el.getAttribute(eq[1]) === eq[2];
          const has = part.match(/^\[([a-zA-Z0-9_-]+)\]$/);
          if (has) return el.getAttribute(has[1]) !== null;
          const inc = part.match(/^\[([a-zA-Z0-9_-]+)\*="([^"]*)"\]$/);
          if (inc) return String(el.getAttribute(inc[1]) || '').includes(inc[2]);
          return false;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) { if (cur.matches(sel)) return cur; cur = cur.parentElement; }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => { for (const ch of node.children) { if (ch.matches(sel)) out.push(ch); walk(ch); } };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    return el;
  }

  const root = makeEl({ tag: 'div' });
  const pane = root.appendChild(makeEl({ attrs: { 'data-pane-id': 'p1' } }));
  const toggleAuxBtn = pane.appendChild(makeEl({ tag: 'button', dataset: { testid: 'toggle-aux-sidebar' } }));
  const strip = pane.appendChild(makeEl({ attrs: { 'data-side-panel-strip': '', 'data-active-tab-id': 'mcp_app__html-viewer' }, visible: false }));
  const workspaceTab = strip.appendChild(makeEl({ tag: 'button', text: '工作台', attrs: { role: 'tab', 'data-tab-id': 'sidecar__claude-sidebar/workspace__/' } }));

  const sentMessages = [];
  const iframeWin = { postMessage(msg, origin) { sentMessages.push({ msg, origin }); } };
  const iframe = pane.appendChild(makeEl({
    tag: 'iframe',
    dataset: { testid: 'sidecar-iframe' },
    attrs: { src: 'plugin://claude-sidebar--workspace-100/?token=abc&conversationId=c1' },
    visible: false,
  }));
  iframe.contentWindow = iframeWin;
  iframe.src = 'plugin://claude-sidebar--workspace-100/?token=abc&conversationId=c1';

  const fileView = pane.appendChild(makeEl({ dataset: { testid: 'file-view' }, visible: true }));
  const mcpIframe = fileView.appendChild(makeEl({ tag: 'iframe', dataset: { testid: 'mcp-app-frame' }, visible: true }));
  const diffEditor = fileView.appendChild(makeEl({ attrs: { class: 'monaco-diff-editor' }, visible: false }));
  const diffBtn = fileView.appendChild(makeEl({
    tag: 'button',
    attrs: { 'aria-label': 'Toggle file diff', 'aria-pressed': 'false' },
    visible: false,
    onClick(b) {
      const next = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', next ? 'true' : 'false');
      diffEditor.visible = next;
    },
  }));
  const previewBtn = fileView.appendChild(makeEl({
    tag: 'button',
    text: 'Preview Studio',
    attrs: { 'aria-pressed': 'true' },
    onClick() {
      previewBtn.setAttribute('aria-pressed', 'true');
      sourceBtn.setAttribute('aria-pressed', 'false');
      mcpIframe.visible = true;
      diffBtn.visible = false;
      diffEditor.visible = false;
    },
  }));
  const sourceBtn = fileView.appendChild(makeEl({
    tag: 'button',
    text: 'Code',
    attrs: { 'aria-pressed': 'false' },
    onClick() {
      previewBtn.setAttribute('aria-pressed', 'false');
      sourceBtn.setAttribute('aria-pressed', 'true');
      mcpIframe.visible = false;
      diffBtn.visible = true;
    },
  }));

  const listeners = new Map();
  const docListeners = new Map();
  const win = {
    document: {
      documentElement: root,
      querySelectorAll: (s) => root.querySelectorAll(s),
      querySelector: (s) => root.querySelector(s),
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
      removeEventListener() {},
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener() {},
    URL,
    performance,
    setTimeout,
    clearTimeout,
    innerWidth: 1400,
    PointerEvent: class PointerEvent { constructor(t, o) { this.type = t; Object.assign(this, o); } },
  };
  win.window = win;
  win.top = win;

  runInNewContext(bridgeSrc, win);
  const frameOrigin = new URL(iframe.src).origin;
  const dispatchMessage = async (data, expectedResultType) => {
    sentMessages.length = 0;
    for (const fn of listeners.get('message') || []) {
      fn({ source: iframeWin, origin: frameOrigin, data });
    }
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      if (sentMessages.some(m => m.msg?.type === expectedResultType)) break;
      await new Promise(r => setTimeout(r, 15));
    }
    return sentMessages.map(m => m.msg);
  };

  // A) Text file rendered in Preview Studio switches back to native source so Diff opens
  const textDiff = await dispatchMessage({
    type: 'claude-sidebar:open-file-diff',
    requestId: 'ps-1',
    filePath: 'C:/repo/README.md',
    relPath: 'README.md',
    previewStudioInstalled: true,
    isOfficeBinary: false,
  }, 'claude-sidebar:open-file-diff-result');
  assert.equal(textDiff[1].ok, true);
  assert.equal(textDiff[1].mode, 'file-diff');
  assert.equal(diffEditor.visible, true);

  // B) Switch explicitly to Preview Studio, then back to Source
  const toPs = await dispatchMessage({
    type: 'claude-sidebar:set-file-view-mode',
    requestId: 'ps-2',
    mode: 'preview-studio',
    filePath: 'C:/repo/README.md',
  }, 'claude-sidebar:set-file-view-mode-result');
  assert.equal(toPs[1].ok, true);
  assert.equal(mcpIframe.visible, true);

  const toSrc = await dispatchMessage({
    type: 'claude-sidebar:set-file-view-mode',
    requestId: 'ps-3',
    mode: 'source',
    filePath: 'C:/repo/README.md',
  }, 'claude-sidebar:set-file-view-mode-result');
  assert.equal(toSrc[1].ok, true);
  assert.equal(mcpIframe.visible, false);

  // C) Office binary hands off cleanly to Preview Studio without false no-diff
  const officeRes = await dispatchMessage({
    type: 'claude-sidebar:open-file-diff',
    requestId: 'ps-4',
    filePath: 'C:/repo/report.docx',
    relPath: 'report.docx',
    previewStudioInstalled: true,
    isOfficeBinary: true,
  }, 'claude-sidebar:open-file-diff-result');
  assert.equal(officeRes[1].ok, true);
  assert.equal(officeRes[1].mode, 'preview-studio-office');
  assert.equal(mcpIframe.visible, true);

  // D) Reopening collapsed aux pane on Preview Studio tab does NOT steal focus back to 工作台
  strip.visible = false;
  strip.setAttribute('data-active-tab-id', 'mcp_app__html-viewer');
  for (const fn of docListeners.get('click') || []) {
    fn({ isTrusted: true, target: toggleAuxBtn });
  }
  strip.visible = true;
  await new Promise(r => setTimeout(r, 450));
  assert.equal(workspaceTab.clicked, 0);

  // E) Reopening collapsed aux pane on empty tab still activates 工作台
  strip.visible = false;
  mcpIframe.visible = false;
  fileView.visible = false;
  strip.setAttribute('data-active-tab-id', 'newTab__empty');
  for (const fn of docListeners.get('click') || []) {
    fn({ isTrusted: true, target: toggleAuxBtn });
  }
  strip.visible = true;
  await new Promise(r => setTimeout(r, 320));
  assert.equal(workspaceTab.clicked, 1);

  // F) New-tab menu item labeled "Claude 工作台侧边栏" is matched when no existing tab exists
  await new Promise(r => setTimeout(r, 250));
  workspaceTab.visible = false;
  strip.visible = false;
  strip.setAttribute('data-active-tab-id', 'newTab__empty');
  const menuCard = root.appendChild(makeEl({
    tag: 'button',
    text: 'Claude 工作台侧边栏',
    attrs: { role: 'menuitem' },
  }));
  menuCard.getBoundingClientRect = () => ({ width: 180, height: 32, left: 900, top: 120 });
  for (const fn of docListeners.get('click') || []) {
    fn({ isTrusted: true, target: toggleAuxBtn });
  }
  strip.visible = true;
  await new Promise(r => setTimeout(r, 350));
  assert.equal(menuCard.clicked, 1);
});

test('selectProjectTasks exposes stoppable metadata and stopBackgroundTask dispatches cancel RPCs', async () => {
  const liveTasks = [
    {
      conversationId: 'conv-root',
      task: { taskId: 't-1', stepIndex: 12, toolName: 'run_command', description: 'Run dev watcher', isDaemon: true },
    },
  ];
  const summaries = {
    'conv-root': {
      annotations: { title: 'Root', projectId: 'proj-1' },
      status: 'CASCADE_RUN_STATUS_RUNNING',
      stepCount: 20,
    },
    'conv-sub': {
      annotations: { title: 'Worker' },
      status: 'CASCADE_RUN_STATUS_RUNNING',
      stepCount: 5,
      trajectoryMetadata: { rootConversationId: 'conv-root', parentConversationId: 'conv-root', subagentSpec: { typeName: 'research' } },
    },
  };
  const stepTasks = collectStepBackgroundTasks([
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      status: 'CORTEX_STEP_STATUS_RUNNING',
      metadata: { toolCall: { id: 'tc-9', name: 'run_command', argumentsJson: JSON.stringify({ toolSummary: 'Tail logs', IsDaemon: true }) } },
      runCommand: { isDaemon: true },
    },
  ], 'conv-root', 40);
  assert.equal(stepTasks[0].stepIndex, 40);
  assert.equal(stepTasks[0].isDaemon, true);
  assert.equal(stepTasks[0].canStop, true);

  const merged = selectProjectTasks(liveTasks, summaries, {
    conversationId: 'conv-root',
    stepTasks,
  });
  const liveItem = merged.find(item => item.id.startsWith('live:'));
  assert.equal(liveItem.taskId, 't-1');
  assert.equal(liveItem.stepIndex, 12);
  assert.equal(liveItem.isDaemon, true);
  assert.equal(liveItem.canStop, true);

  const subItem = merged.find(item => item.id === 'subagent:conv-sub');
  assert.equal(subItem.canStop, true);

  const calls = [];
  const taskRes = await stopBackgroundTask(
    { kind: 'task', conversationId: 'conv-root', stepIndex: 12 },
    { caller: async (method, payload) => { calls.push({ method, payload }); return { ok: true }; } },
  );
  assert.equal(taskRes.ok, true);
  assert.deepEqual(calls[0], { method: 'CancelCascadeSteps', payload: { cascadeId: 'conv-root', stepIndices: [12] } });

  calls.length = 0;
  const subRes = await stopBackgroundTask(
    { kind: 'subagent', conversationId: 'conv-sub' },
    { caller: async (method, payload) => { calls.push({ method, payload }); return { ok: method === 'ForceStopCascadeTree' }; } },
  );
  assert.equal(subRes.ok, true);
  assert.equal(calls[0].method, 'CancelCascadeInvocation');
  assert.equal(calls[1].method, 'ForceStopCascadeTree');
  assert.deepEqual(calls[1].payload, { conversationId: 'conv-sub' });
});

test('collectAllRunningBackgroundTasks returns all cross-conversation live tasks sorted with current conversation first', () => {
  const summaries = {
    'conv-other': { annotations: { title: 'Android 构建' } },
    'conv-cur': { annotations: { title: '当前对话' } },
  };
  const tasks = [
    {
      conversationId: 'conv-other',
      task: {
        taskId: 'task-997',
        toolName: 'run_command',
        toolSummary: '运行单测并构建正式安装包',
        description: './gradlew.bat :app:testDebugUnitTest :app:assembleRelease --no-daemon',
        startTime: '2026-12-21T05:50:11.911339Z',
        stepIndex: 997,
      },
    },
    {
      conversationId: 'conv-cur',
      task: {
        taskId: 'task-10',
        toolName: 'run_command',
        toolSummary: '启动本地监控',
        description: 'node watch.mjs',
        startTime: '2026-12-21T05:40:00.000Z',
        stepIndex: 10,
        isDaemon: true,
      },
    },
  ];
  const result = collectAllRunningBackgroundTasks(tasks, summaries, 'conv-cur');
  assert.equal(result.length, 2);
  assert.equal(result[0].conversationId, 'conv-cur');
  assert.equal(result[0].isCurrentConversation, true);
  assert.equal(result[0].canOpen, false);
  assert.equal(result[0].canStop, true);
  assert.equal(result[0].isDaemon, true);
  assert.equal(result[1].conversationId, 'conv-other');
  assert.equal(result[1].conversationTitle, 'Android 构建');
  assert.equal(result[1].title, '运行单测并构建正式安装包');
  assert.equal(result[1].command, './gradlew.bat :app:testDebugUnitTest :app:assembleRelease --no-daemon');
  assert.equal(result[1].stepIndex, 997);
  assert.equal(result[1].canOpen, true);
  assert.equal(result[1].canStop, true);
});
