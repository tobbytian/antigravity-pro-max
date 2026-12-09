import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyWorkbenchPreference,
  parseWorkbenchPreference,
  readWorkbenchPreferences,
} from '../theme-patch/core/workbench-preferences.mjs';

const patch = (key, value) => JSON.stringify({ id: 'pref-123', key, value });

test('the native workbench bridge only accepts recognised keys and typed values', () => {
  assert.deepEqual(parseWorkbenchPreference(patch('quotaBar', false)), { id: 'pref-123', key: 'quotaBar', value: false });
  assert.deepEqual(parseWorkbenchPreference(patch('turnActivity', false)), { id: 'pref-123', key: 'turnActivity', value: false });
  assert.deepEqual(parseWorkbenchPreference(patch('composerWaxSeal', false)), { id: 'pref-123', key: 'composerWaxSeal', value: false });
  assert.deepEqual(parseWorkbenchPreference(patch('metrics', false)), { id: 'pref-123', key: 'metrics', value: false });
  assert.deepEqual(parseWorkbenchPreference(patch('proseSerif', true)), { id: 'pref-123', key: 'proseSerif', value: true });
  assert.equal(parseWorkbenchPreference(patch('turnTimingFormat', ' YYYY/MM/DD hh:mm A ')).value, 'YYYY/MM/DD hh:mm A');
  assert.equal(parseWorkbenchPreference(patch('turnTimingFormat', '')).value, 'MM-DD HH:mm:ss');
  for (const invalid of [
    patch('preset', 'native'), patch('customJs', false), patch('__proto__', {}), patch('quotaBar', 0), patch('turnActivity', 'off'),
    patch('composerWaxSeal', 'off'), patch('metrics', 1), patch('proseSerif', 'on'),
    patch('clawdMascotMotion', 'random'), patch('turnTimingFormat', 'a'.repeat(65)), patch('turnTimingFormat', 'HH\nmm'),
    JSON.stringify({ id: 'pref-123', key: 'quotaBar', value: false, path: 'other.json' }),
    JSON.stringify({ id: 'a b', key: 'quotaBar', value: false }), 'broken', ' '.repeat(513),
  ]) assert.equal(parseWorkbenchPreference(invalid), null);
});

test('native settings preserve legacy preferences and leave unrelated data untouched', () => {
  const config = {
    preset: 'apple', themeVars: { '--example': '1px' },
    features: { turnTiming: { enabled: true, format: 'HH:mm' } },
    modules: { i18n: false, clawdMascotMotion: 'gentle', soundAlerts: false },
    userModules: { quotaBar: false, clawdMascot: false, soundAlerts: true },
  };
  assert.deepEqual(readWorkbenchPreferences(config), {
    quotaBar: false, clawdMascot: false, soundAlerts: false, turnActivity: true,
    composerWaxSeal: true, metrics: true, proseSerif: false,
    clawdMascotMotion: 'gentle',
    turnTimingEnabled: true, turnTimingFormat: 'HH:mm',
  });
  const pet = applyWorkbenchPreference(config, 'clawdMascot', true);
  assert.equal(pet.modules.clawdMascot, true);
  assert.equal(pet.userModules.clawdMascot, true);
  assert.equal(pet.modules.clawdMascotMotion, 'gentle');
  assert.equal(config.userModules.clawdMascot, false);
  assert.equal(config.modules.clawdMascot, undefined);
  assert.deepEqual(pet.themeVars, config.themeVars);
  assert.equal(pet.preset, 'apple');
  const activityOff = applyWorkbenchPreference(pet, 'turnActivity', false);
  assert.equal(activityOff.modules.turnActivity, false);
  assert.equal(activityOff.userModules.turnActivity, false);
  assert.equal(readWorkbenchPreferences(activityOff).turnActivity, false);
  const disabled = applyWorkbenchPreference(pet, 'turnTimingEnabled', false);
  assert.deepEqual(disabled.modules.turnTiming, { enabled: false, format: 'HH:mm' });
  const reenabled = applyWorkbenchPreference(disabled, 'turnTimingEnabled', true);
  assert.deepEqual(reenabled.modules.turnTiming, { enabled: true, format: 'HH:mm' });
  assert.equal(reenabled.modules.i18n, false);
  assert.equal(applyWorkbenchPreference(reenabled, 'themeVars', {}), null);
  assert.equal(applyWorkbenchPreference(null, 'quotaBar', true), null);

  const waxOff = applyWorkbenchPreference(config, 'composerWaxSeal', false);
  const metricsOff = applyWorkbenchPreference(waxOff, 'metrics', false);
  assert.equal(metricsOff.modules.composerWaxSeal, false);
  assert.equal(metricsOff.modules.metrics, false);
  assert.equal(Object.hasOwn(metricsOff.userModules ?? {}, 'composerWaxSeal'), false);
  assert.equal(Object.hasOwn(metricsOff.userModules ?? {}, 'metrics'), false);

  const serifOn = applyWorkbenchPreference(config, 'proseSerif', true);
  assert.equal(serifOn.modules.proseSerif, true);
  assert.equal(Object.hasOwn(serifOn.userModules ?? {}, 'proseSerif'), false);

  const legacyCfg = { modules: { metricsCapsule: false } };
  assert.equal(readWorkbenchPreferences(legacyCfg).metrics, false);
  const legacyOn = applyWorkbenchPreference(legacyCfg, 'metrics', true);
  assert.equal(legacyOn.modules.metrics, true);
  assert.equal(legacyOn.modules.metricsCapsule, true);
});
