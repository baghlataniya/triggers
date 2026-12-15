import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { getOfflineQueuePath, getRulesCachePath } from './config.js';
import { executeOsAction } from './osActions.js';

const offlineCooldowns = new Map();
const activeOfflineAutomations = new Set();
const SENSITIVE_OFFLINE_ACTIONS = new Set(['close_app', 'docker_control', 'shell_command']);
const CLOUD_ONLY_ACTIONS = new Set(['send_email', 'http_request']);

export function loadCachedRules() {
  const p = getRulesCachePath();
  if (!fs.existsSync(p)) return { automations: [], settings: { globalPaused: false, appPaths: {} } };
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return { automations: [], settings: { globalPaused: false, appPaths: {} } };
  }
}

export function saveCachedRules(snapshot) {
  fs.writeFileSync(getRulesCachePath(), JSON.stringify(snapshot, null, 2), 'utf8');
}

export function loadOfflineQueue() {
  const p = getOfflineQueuePath();
  if (!fs.existsSync(p)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(items) {
  fs.writeFileSync(getOfflineQueuePath(), JSON.stringify(items, null, 2), 'utf8');
}

function evaluateOfflineCondition(cond, event, options = {}) {
  if (!cond || !cond.field) return true;
  const now = new Date();
  const isWeekday = now.getDay() >= 1 && now.getDay() <= 5;
  const context = {
    'day.isWeekday': isWeekday,
    'day.isWeekend': !isWeekday,
    'time.hour': now.getHours(),
    'time.minute': now.getMinutes(),
    'network.online': event.isOnline ?? true,
    'network.wifiSsid': event.wifiSsid ?? '',
    'battery.level': event.level ?? null,
    'battery.charging': event.isCharging ?? null,
    'app.name': event.appName ?? '',
    'device.id': options.deviceId || event.deviceId || ''
  };
  const actual = context[cond.field];
  const expected = cond.value ?? '';
  switch (cond.operator || 'equals') {
    case 'equals':
      return String(actual ?? '').toLowerCase() === String(expected).toLowerCase();
    case 'not_equals':
      return String(actual ?? '').toLowerCase() !== String(expected).toLowerCase();
    case 'contains':
      return String(actual ?? '').toLowerCase().includes(String(expected).toLowerCase());
    case 'not_contains':
      return !String(actual ?? '').toLowerCase().includes(String(expected).toLowerCase());
    case 'greater_than':
      return Number(actual) > Number(expected);
    case 'less_than':
      return Number(actual) < Number(expected);
    case 'is_present':
      return actual !== undefined && actual !== null && String(actual) !== '';
    case 'regex': {
      const pattern = String(expected);
      if (!pattern || pattern.length > 120) return false;
      try {
        return new RegExp(pattern, 'i').test(String(actual ?? ''));
      } catch {
        return false;
      }
    }
    default:
      return true;
  }
}

function evaluateOfflineConditionGroupList(conditions, logic, event, options = {}) {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  const mode = String(logic || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND';
  return mode === 'OR'
    ? conditions.some((c) => evaluateOfflineCondition(c, event, options))
    : conditions.every((c) => evaluateOfflineCondition(c, event, options));
}

function evaluateOfflineConditions(automation, event, options = {}) {
  const topLogic = String(automation.conditionLogic || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND';
  const flat = Array.isArray(automation.conditions) ? automation.conditions.filter((c) => c && c.field) : [];
  const groups = Array.isArray(automation.conditionGroups)
    ? automation.conditionGroups.filter((g) => Array.isArray(g?.conditions) && g.conditions.length > 0)
    : [];
  if (flat.length === 0 && groups.length === 0) return true;

  const evals = [];
  if (flat.length > 0) evals.push(evaluateOfflineConditionGroupList(flat, topLogic, event, options));
  for (const g of groups) evals.push(evaluateOfflineConditionGroupList(g.conditions, g.logic || 'AND', event, options));
  return topLogic === 'OR' ? evals.some(Boolean) : evals.every(Boolean);
}

function matchesCachedTrigger(automation, triggerType, event) {
  if (!automation.enabled || automation.paused) return false;
  const ruleType = automation.trigger?.type;
  const aliasSet = new Set([triggerType]);
  if (triggerType === 'battery_changed' || triggerType === 'battery_low' || triggerType === 'battery_threshold') {
    aliasSet.add('battery_threshold');
    aliasSet.add('battery_low');
    aliasSet.add('battery_changed');
  } else if (triggerType === 'battery_discharging') {
    aliasSet.add('battery_charging');
  } else if (triggerType === 'network_connected') {
    aliasSet.add('network_changed');
  }
  if (!aliasSet.has(ruleType)) return false;

  const cfg = automation.trigger.configuration || {};

  if (['application_opened', 'application_closed', 'application_focused', 'application_unfocused'].includes(ruleType)) {
    const target = String(cfg.appName || cfg.executable || cfg.processName || '').trim().toLowerCase().replace(/\.exe$/i, '');
    if (!target) return true;
    return [event.appName, event.processName, event.windowTitle]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().replace(/\.exe$/i, '').includes(target));
  }
  if (ruleType === 'battery_threshold' || ruleType === 'battery_low' || ruleType === 'battery_changed') {
    const rawLevel = cfg.batteryLevel;
    if (ruleType === 'battery_changed' && (rawLevel === undefined || rawLevel === null || rawLevel === '')) return true;
    const t = Number(rawLevel ?? 20);
    return Number.isFinite(t) && event.isCharging === false && (event.previousLevel === undefined || event.previousLevel > t) && event.level <= t;
  }
  if (ruleType === 'battery_charging' || ruleType === 'battery_discharging') {
    if (ruleType === 'battery_discharging') return event.isCharging === false;
    const desired = cfg.chargingState || 'any';
    if (desired === 'charging') return event.isCharging === true;
    if (desired === 'discharging') return event.isCharging === false;
    return true;
  }
  if (ruleType === 'wifi_connected') {
    const targetSsid = String(cfg.wifiSsid || cfg.networkName || '').trim().toLowerCase();
    return !targetSsid || targetSsid === '*' || String(event.wifiSsid || '').trim().toLowerCase() === targetSsid;
  }
  if (ruleType === 'network_changed' || ruleType === 'network_connected') {
    if (ruleType === 'network_connected') return Boolean(event.isOnline ?? true);
    if (cfg.networkState === 'online') return Boolean(event.isOnline);
    if (cfg.networkState === 'offline') return !event.isOnline;
    return (cfg.networkState || 'any') === 'any';
  }
  if (ruleType === 'network_disconnected') {
    return event.isOnline === false;
  }
  if (ruleType === 'system_startup') {
    return true;
  }
  if (ruleType === 'user_idle') {
    return (event.idleSeconds || 0) >= Number(cfg.idleSeconds || 300);
  }
  if (ruleType === 'system_lock') {
    return (cfg.lockState || 'any') === 'any' || cfg.lockState === event.state;
  }
  return false;
}

export function assertOfflinePermissionAndConsent(act, settings = {}) {
  const permissions = settings.permissions || {};
  const isSensitive = SENSITIVE_OFFLINE_ACTIONS.has(act.type) || Boolean(act.requiresConsent);
  if (isSensitive && !act.consentGranted) {
    throw new Error(`Explicit user consent is required to execute "${act.type}" offline.`);
  }
  if (act.type === 'shell_command' && permissions.shellExecution === false) {
    throw new Error('Shell execution is disabled in security permissions.');
  }
  if (
    (act.type === 'open_app' || act.type === 'close_app') &&
    (permissions.processControl === false || permissions.appControl === false)
  ) {
    throw new Error('Process Control permission is disabled in Settings.');
  }
  if (act.type === 'docker_control' && (permissions.docker === false || permissions.dockerControl === false)) {
    throw new Error('Docker Control permission is disabled in Settings.');
  }
  if ((act.type === 'open_folder' || act.type === 'open_file') && permissions.fileSystem === false) {
    throw new Error('File System permission is disabled in Settings.');
  }
  if (act.type === 'focus_mode' && permissions.focusControl === false) {
    throw new Error('Focus mode control is disabled in security permissions.');
  }
  if (
    act.type === 'show_notification' &&
    (settings.notificationsEnabled === false || permissions.notifications === false)
  ) {
    throw new Error('Notifications are disabled in Settings.');
  }
}

async function runOfflineActionList({ actionsList = [], appPaths, settings, event, options, actionResults, logs }) {
  let failedError = '';
  for (let i = 0; i < actionsList.length; i += 1) {
    const act = actionsList[i];
    if (!act || !act.type) continue;

    if (act.condition?.field && !evaluateOfflineCondition(act.condition, event, options)) {
      actionResults.push({
        actionId: act.id || '',
        type: act.type,
        order: act.order ?? i,
        status: 'skipped',
        durationMs: 0,
        attempts: 0,
        result: 'Step condition evaluated to false offline.'
      });
      continue;
    }

    if (act.delayMs && act.delayMs > 0) {
      await new Promise((r) => setTimeout(r, Math.min(30000, act.delayMs)));
    }

    if (act.type === 'if_condition') {
      const cfg = act.configuration || {};
      const branchCond = cfg.field
        ? { field: cfg.field, operator: cfg.operator || 'equals', value: cfg.value ?? '' }
        : { field: act.target, operator: 'is_present', value: '' };
      const passed = evaluateOfflineCondition(branchCond, event, options);
      actionResults.push({
        actionId: act.id || '',
        type: act.type,
        order: act.order ?? i,
        status: 'success',
        durationMs: 0,
        attempts: 1,
        result: `Conditional branch evaluated to ${passed ? 'TRUE (then)' : 'FALSE (else)'} offline.`
      });
      const branchActions = passed ? (cfg.thenActions || []) : (cfg.elseActions || []);
      const branchErr = await runOfflineActionList({
        actionsList: branchActions,
        appPaths,
        settings,
        event,
        options,
        actionResults,
        logs
      });
      if (branchErr) {
        failedError = branchErr;
        if (act.onError !== 'continue') break;
      }
      continue;
    }

    const maxAttempts = Math.min(4, Math.max(1, (Number(act.retryCount) || 0) + 1));
    const retryDelayMs = Math.min(10000, Math.max(200, Number(act.retryDelayMs) || 1000));
    const actStart = Date.now();
    let succeeded = false;
    let lastErrMsg = '';
    let attemptsMade = 0;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attemptsMade = attempt;
      try {
        assertOfflinePermissionAndConsent(act, settings);
        if (CLOUD_ONLY_ACTIONS.has(act.type)) {
          throw new Error(`Action "${act.type}" requires cloud connectivity and cannot execute offline.`);
        }
        if (act.type === 'delay') {
          await new Promise((r) => setTimeout(r, Math.min(30000, Number(act.target) || 1000)));
          actionResults.push({
            actionId: act.id || '',
            type: act.type,
            order: act.order ?? i,
            status: 'success',
            durationMs: Date.now() - actStart,
            attempts: attempt,
            result: 'Delayed offline.'
          });
        } else {
          const result = await executeOsAction({ action: act, appPaths });
          actionResults.push({
            actionId: act.id || '',
            type: act.type,
            order: act.order ?? i,
            status: 'success',
            durationMs: Date.now() - actStart,
            attempts: attempt,
            result
          });
        }
        logs.push({ at: new Date().toISOString(), level: 'info', message: `Action ${i + 1} (${act.type}) completed offline.` });
        succeeded = true;
        break;
      } catch (err) {
        lastErrMsg = err.message;
        if (attempt < maxAttempts) {
          logs.push({ at: new Date().toISOString(), level: 'warn', message: `Action ${i + 1} (${act.type}) attempt ${attempt} failed offline: ${err.message}; retrying...` });
          await new Promise((r) => setTimeout(r, retryDelayMs));
        }
      }
    }

    if (!succeeded) {
      failedError = lastErrMsg;
      actionResults.push({
        actionId: act.id || '',
        type: act.type,
        order: act.order ?? i,
        status: 'failed',
        durationMs: Date.now() - actStart,
        attempts: attemptsMade,
        error: lastErrMsg
      });
      logs.push({ at: new Date().toISOString(), level: 'error', message: `Action ${i + 1} (${act.type}) failed offline: ${lastErrMsg}` });
      if (act.onError !== 'continue') break;
    }
  }
  return failedError;
}

function exceedsOfflineExecutionLimit(aut, queue) {
  const limits = aut.executionLimit || {};
  const autId = String(aut.id || aut._id || '');
  const now = Date.now();
  const queuedForAut = queue.filter((q) => String(q.automationId || '') === autId);

  if (limits.maxTotal > 0 && (Number(aut.runCount) || 0) + queuedForAut.length >= limits.maxTotal) {
    return true;
  }
  if (limits.maxPerHour > 0) {
    const hourAgo = now - 3600_000;
    const hourCount = queuedForAut.filter((q) => new Date(q.startedAt).getTime() >= hourAgo).length;
    if (hourCount >= limits.maxPerHour) return true;
  }
  if (limits.maxPerDay > 0) {
    const dayAgo = now - 86400_000;
    const dayCount = queuedForAut.filter((q) => new Date(q.startedAt).getTime() >= dayAgo).length;
    if (dayCount >= limits.maxPerDay) return true;
  }
  return false;
}

export async function executeOfflineEvent(triggerType, event, customAppPaths = {}, options = {}) {
  const cache = loadCachedRules();
  if (cache.settings?.globalPaused) return 0;

  const currentDeviceId = String(options.deviceId || event?.deviceId || '').trim();
  const appPaths = { ...(cache.settings?.appPaths || {}), ...customAppPaths };
  const matches = (cache.automations || [])
    .filter((a) => {
      // Never run a rule assigned specifically to a different device
      if (a.deviceId && currentDeviceId && a.deviceId !== currentDeviceId) {
        return false;
      }
      return matchesCachedTrigger(a, triggerType, event);
    })
    .sort((a, b) => (b.priority ?? 5) - (a.priority ?? 5));
  if (!matches.length) return 0;

  const newEntries = [];
  let executedCount = 0;

  for (const aut of matches) {
    const autId = String(aut.id || aut._id || aut.name);
    if (!aut.allowConcurrent && activeOfflineAutomations.has(autId)) {
      continue;
    }
    const cooldownMs = (Number(aut.cooldownSeconds) || 0) * 1000;
    const lastTs = offlineCooldowns.get(autId) || 0;
    if (cooldownMs > 0 && Date.now() - lastTs < cooldownMs) {
      continue;
    }

    const currentQueue = [...loadOfflineQueue(), ...newEntries];
    if (exceedsOfflineExecutionLimit(aut, currentQueue)) {
      continue;
    }

    if (!evaluateOfflineConditions(aut, event, { deviceId: currentDeviceId })) {
      continue;
    }

    offlineCooldowns.set(autId, Date.now());
    activeOfflineAutomations.add(autId);
    const startedAt = new Date();
    const actionResults = [];
    const logs = [{ at: startedAt.toISOString(), level: 'info', message: `Offline local execution started (${triggerType}).` }];
    let failedError = '';

    try {
      failedError = await runOfflineActionList({
        actionsList: aut.actions || [],
        appPaths,
        settings: cache.settings || {},
        event,
        options: { deviceId: currentDeviceId },
        actionResults,
        logs
      });
    } finally {
      activeOfflineAutomations.delete(autId);
    }

    const completedAt = new Date();
    newEntries.push({
      offlineEventId: randomUUID(),
      automationId: aut.id || aut._id,
      deviceId: currentDeviceId,
      triggerSource: `${triggerType} (offline)`,
      status: failedError ? 'failed' : 'success',
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      durationMs: completedAt.getTime() - startedAt.getTime(),
      actionResults,
      logs,
      error: failedError,
      summary: failedError
        ? `Offline execution failed: ${failedError}`
        : `Offline execution completed (${actionResults.length} action(s)).`
    });
    executedCount += 1;
  }

  if (newEntries.length > 0) {
    // Re-read immediately before persisting so concurrent queue drains never lose newly recorded items
    const latestQueue = loadOfflineQueue();
    saveOfflineQueue([...latestQueue, ...newEntries]);
  }
  return executedCount;
}
