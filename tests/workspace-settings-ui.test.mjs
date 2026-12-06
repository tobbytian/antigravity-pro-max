import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../plugins/claude-sidebar/sidecars/workspace/index.html', import.meta.url), 'utf8');
const start = html.indexOf('// ==================== WORKSPACE SETTINGS ====================');
const end = html.indexOf('// ==================== REFRESH & COMMON BINDINGS ====================', start);
assert.ok(start > 0 && end > start, 'workspace settings script exists');

function mountSettings() {
  const nodes = new Map();
  const calls = [];
  const toasts = [];
  const document = { hidden: false, body: {}, querySelector: selector => get(selector) };
  document.activeElement = document.body;
  function get(id) {
    if (!nodes.has(id)) {
      const node = {
        id, inert: id === 'settings-drawer', attributes: {}, handlers: {}, classList: { toggle() {} },
        focus() { document.activeElement = node; },
        addEventListener(type, handler) { node.handlers[type] = handler; },
        setAttribute(name, value) { node.attributes[name] = value; },
      };
      nodes.set(id, node);
    }
    return nodes.get(id);
  }
  let saved = { lang: 'auto', handoffLang: 'auto', terminal: 'auto', autoRefresh: true };
  let failSave = false;
  let polls = 0;
  let refreshes = 0;
  const browser = {
    document, $: get, sidebarSettings: { ...saved }, hostLocale: null, liveSync: true,
    resolveEffectiveLang: () => browser.hostLocale || 'en', applyI18n() {},
    t: key => key, showToast: message => toasts.push(message),
    schedulePoll: () => { polls++; }, refresh: () => { refreshes++; },
    async apiPost(url, payload) {
      calls.push({ url, payload: JSON.parse(JSON.stringify(payload)) });
      if (url === '/api/settings/update') {
        if (failSave) return { ok: false };
        saved = { ...saved, ...payload.sidebar };
      }
      return { ok: true, sidebar: saved, hostLocale: 'zh-CN' };
    },
  };
  const api = runInNewContext(html.slice(start, end) + '\n({ loadSettings, saveSettings });', browser);
  return { api, browser, get, calls, toasts, fail: () => { failSave = true; }, counts: () => [polls, refreshes] };
}

test('workspace drawer contains only its three controls and Escape returns focus to the gear', () => {
  const drawer = html.match(/<aside class="settings-drawer"[^>]*>[\s\S]*?<\/aside>/)?.[0];
  assert.ok(drawer);
  assert.deepEqual([...drawer.matchAll(/<(?:select|input)[^>]*\bid="([^"]+)"/g)].map(m => m[1]),
    ['set-terminal', 'set-handoff-lang', 'toggle-live-sync']);
  const env = mountSettings();
  env.get('btn-settings').handlers.click();
  assert.equal(env.get('settings-drawer').inert, false);
  assert.equal(env.get('workspace-panel').inert, true);
  assert.equal(env.browser.document.activeElement.id, 'btn-settings-back');
  env.get('settings-drawer').handlers.keydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(env.get('settings-drawer').inert, true);
  assert.equal(env.get('workspace-panel').inert, false);
  assert.equal(env.browser.document.activeElement.id, 'btn-settings');
});

test('the drawer saves workspace fields only and restores the last saved value on failure', async () => {
  const env = mountSettings();
  await env.api.loadSettings();
  assert.equal(env.browser.hostLocale, 'zh-CN');
  await env.api.saveSettings({ autoRefresh: false });
  assert.equal(env.get('toggle-live-sync').checked, false);
  assert.equal(env.browser.liveSync, false);
  assert.deepEqual(env.counts(), [1, 0]);
  assert.deepEqual(env.calls.at(-1), { url: '/api/settings/update', payload: { sidebar: { autoRefresh: false } } });
  env.fail();
  env.get('set-terminal').value = 'pwsh';
  await env.api.saveSettings({ terminal: 'pwsh' });
  assert.equal(env.get('set-terminal').value, 'auto');
  assert.equal(env.get('set-terminal').disabled, false);
  assert.equal(env.toasts.at(-1), 'settingsSaveFailed');
});
