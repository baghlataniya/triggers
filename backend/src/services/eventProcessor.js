import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Automation, normalizeTriggerType } from '../models/Automation.js';
import { Device } from '../models/Device.js';
import { Execution } from '../models/Execution.js';
import { TriggerEvent } from '../models/TriggerEvent.js';
import { UserSettings } from '../models/UserSettings.js';
import { buildEvaluationContext, evaluateConditions } from './conditionEvaluator.js';
import { startExecution } from './executionEngine.js';
import { recordActivityObservation } from './patternService.js';

export const EVENT_SOURCE_TRIGGER_TYPES = new Set([
  'application_opened',
  'application_closed',
  'application_focused',
  'application_unfocused',
  'battery_threshold',
  'battery_changed',
  'battery_low',
  'battery_charging',
  'battery_discharging',
  'network_changed',
  'network_connected',
  'network_disconnected',
  'wifi_connected',
  'calendar_approaching',
  'calendar_event',
  'scheduled_time',
  'time_based',
  'system_startup',
  'user_idle',
  'system_lock',
  'manual',
  'manual_trigger',
  'custom_event',
  'workflow_failed'
]);

const EVENT_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const MAX_TRIGGER_CHAIN_DEPTH = 3;
const LOOP_SUPPRESSION_WINDOW_MS = 6000;

// Tracks OS targets recently launched by TriggerX so a workflow opening an app
// does not infinitely re-trigger itself via application_opened/focused.
const recentDispatchedTargets = new Map(); // `${userId}:${deviceId}:${normalizedTarget}` -> [{ automationId, executionId, chainDepth, expiresAt }]

function isPercentage(value) {
  return Number.isInteger(value) && value >= 0 && value <= 100;
}

function normalizeExeName(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  return path.basename(text).replace(/\.exe$/i, '').toLowerCase();
}

export function recordDispatchedOsTarget({
  userId,
  deviceId = '',
  actionType,
  target,
  executionId = '',
  automationId = '',
  chainDepth = 0
}) {
  if (!userId || !target) return;
  if (!['open_app', 'open_url', 'open_folder', 'open_file', 'docker_control'].includes(actionType)) {
    return;
  }
  const normalizedTarget = normalizeExeName(target);
  if (!normalizedTarget) return;

  const key = `${userId.toString()}:${deviceId || '*'}:${normalizedTarget}`;
  const now = Date.now();
  const entries = (recentDispatchedTargets.get(key) || []).filter((e) => e.expiresAt > now);
  entries.push({
    automationId: automationId.toString(),
    executionId: executionId.toString(),
    chainDepth: Number(chainDepth) || 0,
    expiresAt: now + LOOP_SUPPRESSION_WINDOW_MS
  });
  recentDispatchedTargets.set(key, entries);
}

function findMatchingDispatchedTarget(userId, deviceId, event = {}) {
  const now = Date.now();
  const candidates = [event.appName, event.processName, event.executable, event.executablePath]
    .map(normalizeExeName)
    .filter(Boolean);

  for (const token of candidates) {
    for (const devScope of [deviceId || '', '*']) {
      const key = `${userId.toString()}:${devScope}:${token}`;
      const entries = (recentDispatchedTargets.get(key) || []).filter((e) => e.expiresAt > now);
      if (entries.length !== (recentDispatchedTargets.get(key) || []).length) {
        if (entries.length) recentDispatchedTargets.set(key, entries);
        else recentDispatchedTargets.delete(key);
      }
      if (entries.length > 0) {
        return entries[entries.length - 1];
      }
    }
  }
  return null;
}

export function normalizeIncomingTriggerPayload(rawTriggerType, rawEvent = {}) {
  const event = rawEvent && typeof rawEvent === 'object' ? { ...rawEvent } : {};
  const inputType = String(rawTriggerType || '').trim().toLowerCase();
  const normalizedType = normalizeTriggerType(inputType);

  // Derive normalized candidate automation trigger types & enriched fields cleanly
  const candidateTypes = new Set([normalizedType]);

  if (normalizedType === 'battery_low') {
    candidateTypes.add('battery_threshold');
    candidateTypes.add('battery_changed');
    if (event.isCharging === undefined) event.isCharging = false;
  } else if (normalizedType === 'battery_changed') {
    candidateTypes.add('battery_threshold');
    candidateTypes.add('battery_low');
  } else if (normalizedType === 'battery_threshold') {
    candidateTypes.add('battery_low');
    candidateTypes.add('battery_changed');
  } else if (normalizedType === 'battery_discharging') {
    candidateTypes.add('battery_charging');
    if (event.isCharging === undefined) event.isCharging = false;
  } else if (normalizedType === 'network_connected') {
    candidateTypes.add('network_changed');
    event.isOnline = true;
    event.change = event.change || 'status';
  } else if (normalizedType === 'network_disconnected') {
    candidateTypes.add('network_changed');
    event.isOnline = false;
    event.change = event.change || 'status';
  }

  return {
    rawTriggerType: inputType,
    normalizedType,
    candidateTypes: [...candidateTypes],
    event
  };
}

export function validateIncomingEvent(type, event) {
  if (!event || typeof event !== 'object') return false;
  switch (type) {
    case 'application_opened':
      return event.launch === true || (typeof event.appName === 'string' && event.appName.trim().length > 0)
        || (typeof event.processName === 'string' && event.processName.trim().length > 0);
    case 'application_closed':
    case 'application_focused':
    case 'application_unfocused':
      return (typeof event.appName === 'string' && event.appName.trim().length > 0)
        || (typeof event.processName === 'string' && event.processName.trim().length > 0);
    case 'battery_threshold':
    case 'battery_low':
      return (
        isPercentage(event.level) &&
        (event.previousLevel === undefined || isPercentage(event.previousLevel)) &&
        typeof event.isCharging === 'boolean'
      );
    case 'battery_changed':
      return isPercentage(event.level);
    case 'battery_charging':
    case 'battery_discharging':
      return typeof event.isCharging === 'boolean';
    case 'network_changed':
      return typeof event.isOnline === 'boolean' && ['status', 'connection'].includes(event.change || 'status');
    case 'network_connected':
      return event.isOnline === true || event.isOnline === undefined;
    case 'network_disconnected':
      return event.isOnline === false || event.isOnline === undefined;
    case 'wifi_connected':
      return typeof event.wifiSsid === 'string' && event.wifiSsid.trim().length > 0;
    case 'user_idle':
      return typeof event.idleSeconds === 'number' && event.idleSeconds >= 0;
    case 'system_lock':
      return ['locked', 'unlocked'].includes(event.state);
    case 'system_startup':
      return event.startup === true || typeof event.platform === 'string';
    case 'calendar_approaching':
      return typeof event.title === 'string' && event.title.trim().length > 0;
    case 'time_based':
    case 'manual':
      return true;
    case 'custom_event':
      return typeof event.eventName === 'string' && event.eventName.trim().length > 0;
    case 'workflow_failed':
      return typeof event.workflowName === 'string' && event.workflowName.trim().length > 0;
    default:
      return false;
  }
}

export function matchApplicationTarget(configuration = {}, event = {}, deviceDoc = null) {
  const configuredName = String(configuration.appName || '').trim();
  const configuredExec = normalizeExeName(configuration.executable || configuration.processName || '');
  const matchMode = String(configuration.matchMode || 'contains').toLowerCase();

  if (!configuredName && !configuredExec) return true;

  const eventApp = String(event.appName || '').trim().toLowerCase();
  const eventDisplay = String(event.displayName || '').trim().toLowerCase();
  const eventProc = normalizeExeName(event.processName || event.executableName || '');
  const eventExe = normalizeExeName(event.executablePath || event.executable || '');
  const eventFullPath = String(event.executablePath || '').trim().toLowerCase();
  const eventTitle = String(event.windowTitle || '').trim().toLowerCase();
  const eventCat = String(event.category || '').trim().toLowerCase();
  const eventAliases = Array.isArray(event.aliases) ? event.aliases.map((a) => String(a || '').trim().toLowerCase()).filter(Boolean) : [];

  // Prevent browser-tab events from firing plain desktop-browser triggers (e.g. Chrome)
  const targetLower = configuredName.toLowerCase();
  if (event.triggerKind === 'browser_tab' && ['chrome', 'edge', 'microsoft edge', 'firefox', 'brave'].includes(targetLower)) {
    return false;
  }

  if (configuredExec || matchMode === 'executable') {
    const expectedExec = configuredExec || normalizeExeName(configuredName);
    if (eventProc === expectedExec || eventExe === expectedExec) return true;
    if (configuredExec) return false;
  }

  if (matchMode === 'exact') {
    return eventApp === targetLower || eventDisplay === targetLower || eventProc === normalizeExeName(targetLower);
  }

  // Enrich expected tokens from the device's dynamically discovered application catalog
  const targetTokens = new Set([targetLower]);
  const catalog = Array.isArray(deviceDoc?.discoveredAppsCatalog) ? deviceDoc.discoveredAppsCatalog : [];
  for (const item of catalog) {
    const itemDisplay = String(item.displayName || '').trim().toLowerCase();
    const itemExe = String(item.executableName || '').trim().toLowerCase();
    const itemAliases = Array.isArray(item.aliases) ? item.aliases.map((a) => String(a || '').trim().toLowerCase()) : [];
    if (itemDisplay === targetLower || itemExe === targetLower || itemAliases.includes(targetLower)) {
      if (itemDisplay) targetTokens.add(itemDisplay);
      if (itemExe) targetTokens.add(itemExe);
      for (const a of itemAliases) {
        if (a) targetTokens.add(a);
      }
      if (item.executablePath && eventFullPath && item.executablePath.toLowerCase() === eventFullPath) {
        return true;
      }
    }
  }

  const candidates = [eventApp, eventDisplay, eventProc, eventExe, eventTitle, eventCat, ...eventAliases].filter(Boolean);
  for (const token of targetTokens) {
    if (
      candidates.some((candidate) => (
        candidate === token ||
        candidate.includes(token) ||
        (candidate.length >= 3 && token.includes(candidate))
      ))
    ) {
      return true;
    }
  }
  return false;
}

export function matchesTriggerConfiguration(automation, normalizedEventType, event, deviceDoc = null) {
  const configuration = automation.trigger?.configuration || {};
  const autoTriggerType = automation.trigger?.type;

  switch (normalizedEventType) {
    case 'application_opened':
    case 'application_closed':
    case 'application_focused':
    case 'application_unfocused':
      return matchApplicationTarget(configuration, event, deviceDoc);
    case 'battery_threshold':
    case 'battery_low':
    case 'battery_changed': {
      if (autoTriggerType === 'battery_changed' && !Number.isInteger(configuration.batteryLevel)) {
        return true;
      }
      const threshold = Number(configuration.batteryLevel ?? 20);
      if (!Number.isFinite(threshold)) return false;
      if (event.isCharging === true) return false;
      if (Number.isInteger(event.previousLevel)) {
        return event.previousLevel > threshold && event.level <= threshold;
      }
      return event.level <= threshold;
    }
    case 'battery_charging':
    case 'battery_discharging': {
      if (autoTriggerType === 'battery_discharging') return event.isCharging === false;
      const desired = configuration.chargingState || 'any';
      if (desired === 'charging') return event.isCharging === true;
      if (desired === 'discharging') return event.isCharging === false;
      return true;
    }
    case 'network_changed':
    case 'network_connected': {
      if (autoTriggerType === 'network_connected') return event.isOnline === true;
      const networkState = configuration.networkState || 'any';
      if (!['any', 'online', 'offline'].includes(networkState)) return false;
      if (networkState === 'online' && !event.isOnline) return false;
      if (networkState === 'offline' && event.isOnline) return false;
      if (configuration.wifiSsid && event.wifiSsid) {
        return String(event.wifiSsid).toLowerCase() === String(configuration.wifiSsid).trim().toLowerCase();
      }
      return true;
    }
    case 'network_disconnected':
      return event.isOnline === false;
    case 'wifi_connected': {
      const targetSsid = String(configuration.wifiSsid || configuration.networkName || '').trim().toLowerCase();
      if (!targetSsid || targetSsid === '*') return true;
      return String(event.wifiSsid || '').trim().toLowerCase() === targetSsid;
    }
    case 'user_idle': {
      const minSeconds = Number(configuration.idleSeconds || 300);
      return Number(event.idleSeconds) >= minSeconds;
    }
    case 'system_lock': {
      const targetState = configuration.lockState || 'any';
      return targetState === 'any' || targetState === event.state;
    }
    case 'system_startup':
    case 'time_based':
    case 'manual':
      return true;
    case 'calendar_approaching': {
      const tagFilter = String(configuration.tag || '').trim().toLowerCase();
      if (!tagFilter) return true;
      const eventTags = Array.isArray(event.tags) ? event.tags.map((t) => String(t).toLowerCase()) : [];
      return eventTags.includes(tagFilter) || String(event.title || '').toLowerCase().includes(tagFilter);
    }
    case 'custom_event': {
      const targetName = String(configuration.eventName || '').trim().toLowerCase();
      return !targetName || targetName === String(event.eventName || '').trim().toLowerCase();
    }
    case 'workflow_failed': {
      const filterName = String(configuration.automationName || '').trim().toLowerCase();
      if (!filterName) return true;
      return String(event.workflowName || '').trim().toLowerCase().includes(filterName);
    }
    default:
      return false;
  }
}

async function isWithinExecutionLimits(automation, userId) {
  const limits = automation.executionLimit || {};
  if (limits.maxTotal && (automation.runCount || 0) >= limits.maxTotal) {
    return { allowed: false, reason: `maxTotal limit (${limits.maxTotal}) reached` };
  }
  const now = Date.now();
  if (limits.maxPerHour) {
    const hourAgo = new Date(now - 60 * 60 * 1000);
    const countHour = await Execution.countDocuments({
      automationId: automation._id,
      userId,
      createdAt: { $gte: hourAgo }
    });
    if (countHour >= limits.maxPerHour) {
      return { allowed: false, reason: `maxPerHour limit (${limits.maxPerHour}) reached` };
    }
  }
  if (limits.maxPerDay) {
    const dayAgo = new Date(now - 24 * 60 * 60 * 1000);
    const countDay = await Execution.countDocuments({
      automationId: automation._id,
      userId,
      createdAt: { $gte: dayAgo }
    });
    if (countDay >= limits.maxPerDay) {
      return { allowed: false, reason: `maxPerDay limit (${limits.maxPerDay}) reached` };
    }
  }
  return { allowed: true };
}

export async function processTriggerEvent({
  userId,
  triggerType,
  eventId,
  event,
  sourceDeviceId = '',
  source = 'desktop'
}) {
  const { rawTriggerType, normalizedType, candidateTypes, event: normalizedEvent } =
    normalizeIncomingTriggerPayload(triggerType, event);

  const safeEventId = typeof eventId === 'string' && eventId.trim()
    ? eventId.trim()
    : `evt-${Date.now()}-${randomUUID().slice(0, 8)}`;

  if (
    !EVENT_SOURCE_TRIGGER_TYPES.has(rawTriggerType) &&
    !EVENT_SOURCE_TRIGGER_TYPES.has(normalizedType)
  ) {
    return { valid: false, errorCode: 'INVALID_TRIGGER_EVENT', message: `Unsupported trigger type "${triggerType}".` };
  }
  if (!EVENT_ID_PATTERN.test(safeEventId) || !validateIncomingEvent(normalizedType, normalizedEvent)) {
    return {
      valid: false,
      errorCode: 'INVALID_TRIGGER_EVENT',
      message: 'A supported trigger type, event ID, and valid event payload are required.'
    };
  }

  const incomingDepth = Number(normalizedEvent.triggerChainDepth || 0);
  if (incomingDepth >= MAX_TRIGGER_CHAIN_DEPTH) {
    await TriggerEvent.create({
      userId,
      deviceId: sourceDeviceId,
      eventId: safeEventId,
      source,
      triggerType: rawTriggerType,
      normalizedTriggerType: normalizedType,
      payload: normalizedEvent,
      status: 'loop_blocked',
      chainDepth: incomingDepth,
      sourceExecutionId: String(normalizedEvent.sourceExecutionId || '')
    }).catch(() => {});

    return {
      valid: true,
      httpStatus: 200,
      data: {
        eventId: safeEventId,
        matched: 0,
        queued: 0,
        duplicates: 0,
        skipped: 1,
        loopBlocked: true,
        results: []
      }
    };
  }

  // Persistent TriggerEvent idempotent deduplication
  let triggerEventDoc = null;
  try {
    triggerEventDoc = await TriggerEvent.create({
      userId,
      deviceId: sourceDeviceId || '',
      eventId: safeEventId,
      source,
      triggerType: rawTriggerType,
      normalizedTriggerType: normalizedType,
      payload: normalizedEvent,
      chainDepth: incomingDepth,
      sourceExecutionId: String(normalizedEvent.sourceExecutionId || '')
    });
  } catch (err) {
    if (err.code === 11000) {
      return {
        valid: true,
        httpStatus: 200,
        data: {
          eventId: safeEventId,
          matched: 0,
          queued: 0,
          duplicates: 1,
          skipped: 0,
          duplicateEvent: true,
          results: []
        }
      };
    }
    throw err;
  }

  const [settings, deviceDoc] = await Promise.all([
    UserSettings.findOne({ userId }).lean(),
    sourceDeviceId ? Device.findOne({ userId, deviceId: sourceDeviceId }).lean() : Promise.resolve(null)
  ]);

  if (settings?.globalPaused) {
    triggerEventDoc.status = 'paused';
    await triggerEventDoc.save().catch(() => {});
    return {
      valid: true,
      httpStatus: 200,
      data: {
        eventId: safeEventId,
        matched: 0,
        queued: 0,
        duplicates: 0,
        skipped: 0,
        paused: true,
        results: []
      }
    };
  }

  if (['application_opened', 'application_focused'].includes(normalizedType) && normalizedEvent.appName) {
    recordActivityObservation({
      userId,
      deviceId: sourceDeviceId,
      eventType: normalizedEvent.isMeeting
        ? 'meeting_detected'
        : normalizedType === 'application_opened'
          ? 'app_opened'
          : 'app_focused',
      appName: normalizedEvent.appName,
      category: normalizedEvent.category || 'General'
    }).catch(() => {});
  } else if (['wifi_connected', 'network_changed', 'network_connected'].includes(normalizedType)) {
    recordActivityObservation({
      userId,
      deviceId: sourceDeviceId,
      eventType: 'network_changed',
      appName: normalizedEvent.wifiSsid || (normalizedEvent.isOnline ? 'online' : 'offline'),
      category: 'Network'
    }).catch(() => {});
  }

  const recentSelfDispatch = ['application_opened', 'application_focused', 'application_closed'].includes(normalizedType)
    ? findMatchingDispatchedTarget(userId, sourceDeviceId, normalizedEvent)
    : null;

  const automations = await Automation.find({
    userId,
    enabled: true,
    paused: { $ne: true },
    'trigger.type': { $in: candidateTypes }
  }).sort({ priority: -1, createdAt: 1 });

  const results = [];
  let matched = 0;

  for (const automation of automations) {
    if (automation.deviceId && sourceDeviceId && automation.deviceId !== sourceDeviceId) {
      continue;
    }

    if (!matchesTriggerConfiguration(automation, normalizedType, normalizedEvent, deviceDoc)) {
      if (
        normalizedType === 'network_changed' &&
        !['any', 'online', 'offline'].includes(automation.trigger.configuration?.networkState || 'any')
      ) {
        results.push({ automationId: automation._id, status: 'unsupported_network_profile' });
      }
      continue;
    }

    matched += 1;

    // Prevent self-triggered recursive automation loops
    const autoIdStr = automation._id.toString();
    if (
      (recentSelfDispatch && recentSelfDispatch.automationId === autoIdStr) ||
      (normalizedEvent.sourceAutomationId && String(normalizedEvent.sourceAutomationId) === autoIdStr) ||
      (normalizedEvent.failedAutomationId && String(normalizedEvent.failedAutomationId) === autoIdStr)
    ) {
      results.push({ automationId: automation._id, status: 'loop_prevented' });
      continue;
    }

    const nextDepth = Math.max(
      incomingDepth,
      recentSelfDispatch ? recentSelfDispatch.chainDepth + 1 : 0
    );
    if (nextDepth >= MAX_TRIGGER_CHAIN_DEPTH) {
      results.push({ automationId: automation._id, status: 'loop_prevented' });
      continue;
    }

    const evalContext = buildEvaluationContext({
      automation,
      triggerSource: normalizedEvent.appName ? `${normalizedType} (${normalizedEvent.appName})` : normalizedType,
      triggerContext: normalizedEvent,
      device: deviceDoc,
      settings
    });
    const conditionCheck = evaluateConditions(automation.conditions, evalContext, {
      logic: automation.conditionLogic,
      conditionGroups: automation.conditionGroups
    });
    if (!conditionCheck.passed) {
      results.push({
        automationId: automation._id,
        status: 'conditions_not_met',
        failedCondition: conditionCheck.failedCondition?.field || ''
      });
      continue;
    }

    const limitCheck = await isWithinExecutionLimits(automation, userId);
    if (!limitCheck.allowed) {
      results.push({
        automationId: automation._id,
        status: 'limit_reached',
        reason: limitCheck.reason
      });
      continue;
    }

    try {
      const { execution, duplicate } = await startExecution({
        automation,
        userId,
        deviceId: sourceDeviceId,
        triggerSource: normalizedEvent.appName ? `${normalizedType} (${normalizedEvent.appName})` : normalizedType,
        triggerContext: normalizedEvent,
        dedupeKey: `${source}:${userId}:${automation._id}:${safeEventId}`,
        triggerChainDepth: nextDepth,
        sourceExecutionId: recentSelfDispatch?.executionId || String(normalizedEvent.sourceExecutionId || '')
      });
      results.push({
        automationId: automation._id,
        executionId: execution._id,
        status: duplicate ? 'duplicate' : 'queued'
      });
    } catch (error) {
      if (error.code === 'EXECUTION_IN_PROGRESS') {
        results.push({ automationId: automation._id, status: 'already_running' });
      } else if (error.code === 'COOLDOWN_ACTIVE') {
        results.push({ automationId: automation._id, status: 'cooldown_active' });
      } else if (error.code === 'AUTOMATIONS_PAUSED') {
        results.push({ automationId: automation._id, status: 'paused' });
      } else {
        throw error;
      }
    }
  }

  const queued = results.filter((r) => r.status === 'queued').length;
  const duplicates = results.filter((r) => r.status === 'duplicate').length;
  const skipped = results.filter((r) =>
    [
      'already_running',
      'unsupported_network_profile',
      'cooldown_active',
      'paused',
      'conditions_not_met',
      'limit_reached',
      'loop_prevented'
    ].includes(r.status)
  ).length;

  triggerEventDoc.status = matched === 0 ? 'no_match' : 'processed';
  triggerEventDoc.matchedCount = matched;
  triggerEventDoc.queuedCount = queued;
  triggerEventDoc.duplicateCount = duplicates;
  triggerEventDoc.skippedCount = skipped;
  triggerEventDoc.results = results;
  await triggerEventDoc.save().catch(() => {});

  return {
    valid: true,
    httpStatus: queued > 0 ? 202 : 200,
    data: {
      eventId: safeEventId,
      triggerType: normalizedType,
      matched,
      queued,
      duplicates,
      skipped,
      results
    }
  };
}
