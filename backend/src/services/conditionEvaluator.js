import { escapeRegExp } from '../utils/security.js';

function getPathValue(obj, path) {
  if (!obj || !path) return undefined;
  const parts = String(path).split('.');
  let current = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = current[part];
  }
  return current;
}

export function buildEvaluationContext({
  user = null,
  automation,
  execution = null,
  triggerSource,
  triggerContext = {},
  device = null,
  settings = null,
  lastActionResult = null
}) {
  const now = new Date();
  const dayIndex = now.getDay();
  const isWeekday = dayIndex >= 1 && dayIndex <= 5;
  const telemetry = device?.telemetry || {};
  const isFailureAlert = Boolean(triggerContext.failedAutomationId || triggerContext.workflowName);
  const resolvedTimestamp = triggerContext.timestamp || now.toISOString();

  return {
    status: triggerContext.status ?? (lastActionResult?.status || 'ready'),
    triggerSource,
    timestamp: resolvedTimestamp,
    user: {
      id: user?._id?.toString?.() || user?.id || '',
      name: user?.fullName || settings?.userName || 'TriggerX User',
      email: user?.email || settings?.userEmail || ''
    },
    event: triggerContext,
    battery: {
      level: triggerContext.level ?? telemetry.batteryPercent ?? null,
      charging: triggerContext.isCharging ?? telemetry.isCharging ?? null
    },
    network: {
      online: triggerContext.isOnline ?? telemetry.networkOnline ?? true,
      wifiSsid: triggerContext.wifiSsid ?? telemetry.wifiSsid ?? ''
    },
    app: {
      name: triggerContext.appName ?? telemetry.activeApp ?? '',
      processName: triggerContext.processName ?? '',
      executable: triggerContext.executablePath ?? triggerContext.executable ?? '',
      windowTitle: triggerContext.windowTitle ?? '',
      active: telemetry.activeApp ?? ''
    },
    device: {
      id: device?.deviceId ?? triggerContext.deviceId ?? '',
      platform: device?.platform ?? triggerContext.platform ?? ''
    },
    docker: {
      running: triggerContext.dockerRunning ?? telemetry.dockerRunning ?? false
    },
    time: {
      hour: now.getHours(),
      minute: now.getMinutes(),
      dayOfWeek: dayIndex,
      isWeekday,
      iso: now.toISOString(),
      local: now.toLocaleString()
    },
    day: {
      isWeekday,
      isWeekend: !isWeekday
    },
    lastAction: lastActionResult || {},
    settings: {
      globalPaused: Boolean(settings?.globalPaused)
    },
    automation: {
      id: automation?._id?.toString?.() || automation?.id || '',
      name: automation?.name || '',
      category: automation?.category || ''
    },
    workflow: isFailureAlert
      ? {
          id: String(triggerContext.failedAutomationId || ''),
          name: String(triggerContext.workflowName || ''),
          category: automation?.category || ''
        }
      : {
          id: automation?._id?.toString?.() || automation?.id || '',
          name: automation?.name || '',
          category: automation?.category || ''
        },
    execution: isFailureAlert
      ? {
          id: String(triggerContext.sourceExecutionId || triggerContext.executionId || ''),
          status: String(triggerContext.status || 'failed'),
          error: String(triggerContext.error || ''),
          durationMs: Number(triggerContext.durationMs) || 0,
          triggerSource: String(triggerContext.sourceTriggerSource || triggerSource || ''),
          triggeredAt: resolvedTimestamp
        }
      : {
          id: execution?._id?.toString?.() || execution?.id || '',
          status: execution?.status || 'running',
          error: execution?.error || lastActionResult?.error || '',
          durationMs: execution?.durationMs ?? 0,
          triggerSource: execution?.triggerSource || triggerSource || '',
          triggeredAt: execution?.triggeredAt?.toISOString?.() || resolvedTimestamp
        }
  };
}

export function evaluateSingleCondition(condition, context) {
  if (!condition || !condition.field) return true;
  const actual = getPathValue(context, condition.field);
  const expected = condition.value ?? '';
  const operator = condition.operator || 'equals';

  switch (operator) {
    case 'is_present':
      return actual !== undefined && actual !== null && String(actual).trim() !== '';
    case 'equals':
      return String(actual ?? '').toLowerCase() === String(expected).trim().toLowerCase();
    case 'not_equals':
      return String(actual ?? '').toLowerCase() !== String(expected).trim().toLowerCase();
    case 'contains':
      return String(actual ?? '').toLowerCase().includes(String(expected).trim().toLowerCase());
    case 'not_contains':
      return !String(actual ?? '').toLowerCase().includes(String(expected).trim().toLowerCase());
    case 'greater_than': {
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a > b;
    }
    case 'less_than': {
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a < b;
    }
    case 'regex': {
      try {
        const safe = String(expected).slice(0, 120);
        return new RegExp(safe, 'i').test(String(actual ?? ''));
      } catch {
        return new RegExp(escapeRegExp(expected), 'i').test(String(actual ?? ''));
      }
    }
    default:
      return false;
  }
}

function evaluateConditionGroupList(conditions, logic, context) {
  const mode = String(logic || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND';
  if (!Array.isArray(conditions) || conditions.length === 0) {
    return { passed: true, failedCondition: null };
  }

  if (mode === 'OR') {
    let firstFailed = null;
    for (const condition of conditions) {
      if (evaluateSingleCondition(condition, context)) {
        return { passed: true, failedCondition: null };
      }
      if (!firstFailed) firstFailed = condition;
    }
    return { passed: false, failedCondition: firstFailed };
  }

  for (const condition of conditions) {
    if (!evaluateSingleCondition(condition, context)) {
      return { passed: false, failedCondition: condition };
    }
  }
  return { passed: true, failedCondition: null };
}

export function evaluateConditions(conditions, context, options = {}) {
  const topLogic = String(options?.logic || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND';
  const groups = Array.isArray(options?.conditionGroups)
    ? options.conditionGroups.filter((g) => Array.isArray(g?.conditions) && g.conditions.length > 0)
    : [];

  const flatList = Array.isArray(conditions) ? conditions.filter((c) => c && c.field) : [];
  if (flatList.length === 0 && groups.length === 0) {
    return { passed: true, failedCondition: null };
  }

  const evaluations = [];
  if (flatList.length > 0) {
    evaluations.push(evaluateConditionGroupList(flatList, topLogic, context));
  }
  for (const group of groups) {
    evaluations.push(evaluateConditionGroupList(group.conditions, group.logic || 'AND', context));
  }

  if (topLogic === 'OR') {
    const anyPassed = evaluations.some((res) => res.passed);
    return anyPassed
      ? { passed: true, failedCondition: null }
      : { passed: false, failedCondition: evaluations[0]?.failedCondition || null };
  }

  const firstFailure = evaluations.find((res) => !res.passed);
  return firstFailure
    ? { passed: false, failedCondition: firstFailure.failedCondition }
    : { passed: true, failedCondition: null };
}
