const MODULE_SWITCHES = ['quotaBar', 'clawdMascot', 'soundAlerts', 'turnActivity'];
const CORE_SWITCHES = ['composerWaxSeal', 'metrics', 'proseSerif'];
const MOTION_MODES = new Set(['system', 'gentle', 'always']);
const DEFAULT_TIME_FORMAT = 'MM-DD HH:mm:ss';
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function normalizeValue(key, value) {
  if (MODULE_SWITCHES.includes(key) || CORE_SWITCHES.includes(key) || key === 'turnTimingEnabled') {
    return typeof value === 'boolean' ? value : undefined;
  }
  if (key === 'clawdMascotMotion') return MOTION_MODES.has(value) ? value : undefined;
  if (key === 'turnTimingFormat' && typeof value === 'string' && !/[\u0000-\u001f\u007f]/.test(value)) {
    const format = value.trim();
    if (format.length <= 64) return format || DEFAULT_TIME_FORMAT;
  }
  return undefined;
}

export function readWorkbenchPreferences(config) {
  const modules = { ...config?.features, ...config?.modules };
  const preferences = Object.fromEntries(MODULE_SWITCHES.map(key => [key,
    typeof modules[key] === 'boolean' ? modules[key] : config?.userModules?.[key] !== false,
  ]));
  return {
    ...preferences,
    composerWaxSeal: typeof modules.composerWaxSeal === 'boolean' ? modules.composerWaxSeal : true,
    metrics: typeof modules.metrics === 'boolean'
      ? modules.metrics
      : (typeof modules.metricsCapsule === 'boolean' ? modules.metricsCapsule : true),
    clawdMascotMotion: normalizeValue('clawdMascotMotion', modules.clawdMascotMotion) ?? 'system',
    turnTimingEnabled: modules.turnTiming?.enabled === true,
    turnTimingFormat: normalizeValue('turnTimingFormat', modules.turnTiming?.format) ?? DEFAULT_TIME_FORMAT,
    proseSerif: modules.proseSerif === true,
  };
}

export function parseWorkbenchPreference(payload) {
  if (typeof payload !== 'string' || payload.length > 512) return null;
  let request;
  try { request = JSON.parse(payload); } catch { return null; }
  if (!isRecord(request) || Object.keys(request).length !== 3 || !Object.hasOwn(request, 'value') ||
      typeof request.id !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(request.id) || typeof request.key !== 'string') return null;
  const value = normalizeValue(request.key, request.value);
  return value === undefined ? null : { id: request.id, key: request.key, value };
}

export function applyWorkbenchPreference(config, key, value) {
  const nextValue = normalizeValue(key, value);
  if (!isRecord(config) || nextValue === undefined) return null;
  const modules = isRecord(config.modules) ? { ...config.modules } : {};
  const next = { ...config, modules };
  if (MODULE_SWITCHES.includes(key)) {
    modules[key] = nextValue;
    next.userModules = { ...(isRecord(config.userModules) ? config.userModules : {}), [key]: nextValue };
  } else if (CORE_SWITCHES.includes(key)) {
    modules[key] = nextValue;
    if (key === 'metrics' && Object.hasOwn(modules, 'metricsCapsule')) {
      modules.metricsCapsule = nextValue;
    }
  } else if (key === 'clawdMascotMotion') {
    modules.clawdMascotMotion = nextValue;
  } else {
    const timing = modules.turnTiming ?? config.features?.turnTiming;
    modules.turnTiming = {
      ...(isRecord(timing) ? timing : {}),
      [key === 'turnTimingEnabled' ? 'enabled' : 'format']: nextValue,
    };
  }
  return next;
}
