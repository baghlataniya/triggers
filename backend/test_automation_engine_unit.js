import assert from 'node:assert/strict';
import {
  buildEvaluationContext,
  evaluateConditions,
  evaluateSingleCondition
} from './src/services/conditionEvaluator.js';
import {
  matchApplicationTarget,
  matchesTriggerConfiguration,
  normalizeIncomingTriggerPayload,
  validateIncomingEvent
} from './src/services/eventProcessor.js';
import {
  normalizeTimezone,
  parseSchedule,
  resolveScheduleDefinition
} from './src/services/scheduler.js';
import {
  isSensitiveAction,
  isValidHttpUrl,
  validateShellCommandTarget
} from './src/utils/security.js';
import { assertOfflinePermissionAndConsent } from '../desktop-agent/src/offlineEngine.js';

let passed = 0;
let failed = 0;

function runUnit(name, fn) {
  try {
    fn();
    console.log(`PASS [UNIT]: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL [UNIT]: ${name} -> ${err.stack || err.message}`);
    failed += 1;
  }
}

console.log('=== TriggerX Automation Engine Unit Tests (Isolated / No DB) ===\n');

runUnit('Application target matching supports exact, executable, and flexible modes', () => {
  const ideaEvent = { appName: 'IntelliJ IDEA', processName: 'idea64', executablePath: 'C:\\JetBrains\\idea64.exe' };
  assert.equal(matchApplicationTarget({ appName: 'IntelliJ IDEA', matchMode: 'exact' }, ideaEvent), true);
  assert.equal(matchApplicationTarget({ appName: 'IntelliJ', matchMode: 'exact' }, ideaEvent), false);
  assert.equal(matchApplicationTarget({ appName: 'IntelliJ', matchMode: 'contains' }, ideaEvent), true);
  assert.equal(matchApplicationTarget({ executable: 'idea64.exe', matchMode: 'executable' }, ideaEvent), true);
  assert.equal(matchApplicationTarget({ executable: 'Code.exe', matchMode: 'executable' }, ideaEvent), false);
});

runUnit('Event normalization and validation handles aliases and rejects malformed payloads', () => {
  const lowBat = normalizeIncomingTriggerPayload('battery_low', { level: 12, previousLevel: 18 });
  assert.equal(lowBat.normalizedType, 'battery_low');
  assert.equal(lowBat.event.isCharging, false);
  assert.equal(lowBat.candidateTypes.includes('battery_threshold'), true);
  assert.equal(validateIncomingEvent(lowBat.normalizedType, lowBat.event), true);

  const netConn = normalizeIncomingTriggerPayload('network_connected', {});
  assert.equal(netConn.event.isOnline, true);
  assert.equal(netConn.candidateTypes.includes('network_changed'), true);
  assert.equal(validateIncomingEvent('network_connected', netConn.event), true);

  assert.equal(validateIncomingEvent('application_opened', null), false);
  assert.equal(validateIncomingEvent('application_unfocused', { appName: 'VS Code' }), true);
  assert.equal(validateIncomingEvent('battery_threshold', { level: 150, isCharging: false }), false);
  assert.equal(validateIncomingEvent('wifi_connected', { wifiSsid: '' }), false);
});

runUnit('Condition evaluator supports AND, OR, and nested conditionGroups', () => {
  const ctx = buildEvaluationContext({
    automation: { name: 'Dev Env', category: 'Engineering' },
    triggerSource: 'application_opened',
    triggerContext: { appName: 'IntelliJ IDEA', level: 82, isCharging: true, isOnline: true },
    device: { deviceId: 'dev-1', platform: 'win32', telemetry: { wifiSsid: 'HomeNet', dockerRunning: true } }
  });

  // AND logic requires both true
  assert.equal(evaluateConditions([
    { field: 'app.name', operator: 'equals', value: 'IntelliJ IDEA' },
    { field: 'battery.level', operator: 'less_than', value: '30' }
  ], ctx, { logic: 'AND' }).passed, false);

  // OR logic passes when either passes
  assert.equal(evaluateConditions([
    { field: 'app.name', operator: 'equals', value: 'IntelliJ IDEA' },
    { field: 'battery.level', operator: 'less_than', value: '30' }
  ], ctx, { logic: 'OR' }).passed, true);

  // Condition groups: (group1 OR) AND (group2 AND)
  const grouped = evaluateConditions([], ctx, {
    logic: 'AND',
    conditionGroups: [
      {
        logic: 'OR',
        conditions: [
          { field: 'network.wifiSsid', operator: 'equals', value: 'OfficeNet' },
          { field: 'network.wifiSsid', operator: 'equals', value: 'HomeNet' }
        ]
      },
      {
        logic: 'AND',
        conditions: [
          { field: 'docker.running', operator: 'equals', value: 'true' },
          { field: 'device.platform', operator: 'equals', value: 'win32' }
        ]
      }
    ]
  });
  assert.equal(grouped.passed, true);

  // Single condition sanity
  assert.equal(evaluateSingleCondition({ field: 'battery.level', operator: 'greater_than', value: '50' }, ctx), true);
});

runUnit('Trigger matcher evaluates battery, charging, network, idle, and lock triggers', () => {
  assert.equal(matchesTriggerConfiguration(
    { trigger: { type: 'battery_threshold', configuration: { batteryLevel: 20 } } },
    'battery_threshold',
    { previousLevel: 21, level: 20, isCharging: false }
  ), true);

  assert.equal(matchesTriggerConfiguration(
    { trigger: { type: 'battery_discharging', configuration: {} } },
    'battery_discharging',
    { isCharging: false }
  ), true);

  assert.equal(matchesTriggerConfiguration(
    { trigger: { type: 'user_idle', configuration: { idleSeconds: 120 } } },
    'user_idle',
    { idleSeconds: 150 }
  ), true);

  assert.equal(matchesTriggerConfiguration(
    { trigger: { type: 'system_lock', configuration: { lockState: 'locked' } } },
    'system_lock',
    { state: 'unlocked' }
  ), false);
});

runUnit('Schedule resolver supports cron, recurring text, one-time, weekdays, dates, and rejects invalid schedules', () => {
  assert.equal(parseSchedule('09:30 AM (Mon-Fri)'), '30 9 * * 1,2,3,4,5');
  assert.equal(parseSchedule('*/5 * * * *'), '*/5 * * * *');
  assert.equal(normalizeTimezone('Asia/Kolkata (IST)'), 'Asia/Kolkata');

  const onceDef = resolveScheduleDefinition({
    scheduleType: 'once',
    runAt: '2026-12-31T10:15:00.000Z',
    timezone: 'UTC'
  });
  assert.equal(onceDef.mode, 'once');
  assert.equal(onceDef.timezone, 'UTC');

  const weekdayDef = resolveScheduleDefinition({
    scheduleType: 'weekly',
    time: '14:45',
    weekdays: ['Mon', 'Wed', 'Fri'],
    startDate: '2026-01-01',
    endDate: '2027-01-01',
    timezone: 'Asia/Kolkata'
  });
  assert.equal(weekdayDef.expression, '45 14 * * 1,3,5');

  assert.throws(() => resolveScheduleDefinition({ scheduleType: 'once', runAt: 'not-a-date' }));
  assert.throws(() => resolveScheduleDefinition({
    scheduleType: 'daily',
    time: '08:00',
    startDate: '2027-05-01',
    endDate: '2026-01-01'
  }));
});

runUnit('Security validators block dangerous shell commands and enforce consent boundaries', () => {
  assert.equal(validateShellCommandTarget('echo SafeMessage').valid, true);
  assert.equal(validateShellCommandTarget('echo bad && calc.exe').valid, false);
  assert.equal(validateShellCommandTarget('powershell -enc XYZ').valid, false);
  assert.equal(validateShellCommandTarget('unknown_binary --flag').valid, false);
  assert.equal(isSensitiveAction({ type: 'shell_command' }), true);
  assert.equal(isSensitiveAction({ type: 'check_app_running' }), false);
  assert.equal(isValidHttpUrl('https://docs.oracle.com/javase/'), true);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);
});

runUnit('Offline engine enforces UserSettings permission keys and consent identically to backend', () => {
  assert.throws(
    () => assertOfflinePermissionAndConsent({ type: 'open_app', target: 'Code' }, { permissions: { processControl: false } }),
    /Process Control/
  );
  assert.throws(
    () => assertOfflinePermissionAndConsent({ type: 'docker_control', target: 'ensure_running', consentGranted: true }, { permissions: { docker: false } }),
    /Docker Control/
  );
  assert.throws(
    () => assertOfflinePermissionAndConsent({ type: 'open_folder', target: 'C:\\Projects' }, { permissions: { fileSystem: false } }),
    /File System/
  );
  assert.throws(
    () => assertOfflinePermissionAndConsent({ type: 'show_notification', target: 'Hi' }, { notificationsEnabled: false }),
    /Notifications/
  );
  assert.throws(
    () => assertOfflinePermissionAndConsent({ type: 'close_app', target: 'notepad', consentGranted: false }, { permissions: { processControl: true } }),
    /consent/
  );
  assert.doesNotThrow(
    () => assertOfflinePermissionAndConsent({ type: 'open_app', target: 'Code' }, { permissions: { processControl: true } })
  );
});

console.log(`\n=== Unit Test Results: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exitCode = 1;
