import dotenv from 'dotenv';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { io } from 'socket.io-client';
import { User } from './src/models/User.js';
import { Automation } from './src/models/Automation.js';
import { Activity } from './src/models/Activity.js';
import { Execution } from './src/models/Execution.js';
import { Notification } from './src/models/Notification.js';
import { Device } from './src/models/Device.js';
import { AuditLog } from './src/models/AuditLog.js';
import { ActivityObservation } from './src/models/ActivityObservation.js';
import { PatternRecommendation } from './src/models/PatternRecommendation.js';
import { UserSettings } from './src/models/UserSettings.js';
import { executeOsAction } from '../desktop-agent/src/osActions.js';
import { executeOfflineEvent, loadOfflineQueue, saveCachedRules, saveOfflineQueue } from '../desktop-agent/src/offlineEngine.js';

dotenv.config({ path: new URL('.env', import.meta.url) });

const PORT = process.env.PORT || 5001;
const API_ORIGIN = `http://localhost:${PORT}`;
const BASE_URL = `${API_ORIGIN}/api`;
const password = 'TriggerX-Phase3!2026';
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const testEmail = `phase3-${suffix}@example.com`;

let passed = 0;
let failed = 0;
let userId = null;
let cookie = '';
let agentToken = '';
const deviceId = `test-win-${suffix}`;

async function request(urlPath, { useCookie = true, headers: extraHeaders = {}, ...options } = {}) {
  const headers = new Headers(extraHeaders);
  if (useCookie && cookie) headers.set('Cookie', cookie);
  const response = await fetch(`${BASE_URL}${urlPath}`, { ...options, headers });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

function extractCookie(response) {
  const values = response.headers.getSetCookie?.() || [];
  const session = values.find((v) => v.startsWith('triggerx_session='));
  return session?.split(';', 1)[0] || '';
}

async function assertTest(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name} -> ${err.message}`);
    failed += 1;
  }
}

async function waitForExecution(id, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { response, data } = await request(`/executions/${id}`);
    if (response.status !== 200) throw new Error(`Execution lookup failed: ${JSON.stringify(data)}`);
    if (!['pending', 'running'].includes(data.data.status)) return data.data;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Execution ${id} timed out`);
}

async function runTests() {
  console.log('=== TriggerX Phase 3 Full-Stack & OS Integration Verification ===\n');
  await mongoose.connect(process.env.MONGODB_URI);

  // Setup temporary state dir for offline engine test
  const tempStateDir = path.join(os.tmpdir(), `triggerx-test-state-${suffix}`);
  process.env.TRIGGERX_STATE_DIR = tempStateDir;
  fs.mkdirSync(tempStateDir, { recursive: true });

  // Start a harmless local TCP server to test wait_for_port OS action
  const testPortServer = net.createServer((sock) => sock.end());
  await new Promise((resolve) => testPortServer.listen(0, '127.0.0.1', resolve));
  const testPort = testPortServer.address().port;

  // Create test user
  const signupRes = await request('/auth/signup', {
    useCookie: false,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Phase 3 Tester',
      email: testEmail,
      password,
      confirmPassword: password
    })
  });
  cookie = extractCookie(signupRes.response);
  userId = signupRes.data?.data?.user?.id;
  if (signupRes.response.status !== 201 || !cookie || !userId) {
    throw new Error(`Failed to create test user: ${JSON.stringify(signupRes.data)}`);
  }

  let agentSocket = null;
  let batteryAutoId = null;
  let interviewAutoId = null;
  let javaAutoId = null;
  let wifiAutoId = null;

  try {
    await assertTest('TEST 1: Desktop Agent registers, connects via Socket.IO, and executes IntelliJ IDEA workflow', async () => {
      const reg = await request('/devices/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId,
          name: 'Test Windows Workstation',
          platform: 'win32',
          capabilities: { processMonitor: true, battery: true, network: true }
        })
      });
      if (reg.response.status !== 201 || !reg.data.data.agentToken) {
        throw new Error(`Device registration failed: ${JSON.stringify(reg.data)}`);
      }
      agentToken = reg.data.data.agentToken;

      // Connect simulated real Desktop Agent socket that delegates to real desktop-agent osActions
      agentSocket = io(API_ORIGIN, {
        auth: { agentToken, deviceId, isAgent: true },
        transports: ['websocket']
      });

      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Agent socket connect timeout')), 5000);
        agentSocket.on('connect', () => {
          clearTimeout(timer);
          resolve();
        });
        agentSocket.on('connect_error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      agentSocket.on('agent:execute_action', async (payload) => {
        try {
          const result = await executeOsAction({ action: payload.action, appPaths: payload.appPaths || {} });
          agentSocket.emit('agent:action_result', { requestId: payload.requestId, success: true, result });
        } catch (err) {
          agentSocket.emit('agent:action_result', { requestId: payload.requestId, success: false, error: err.message });
        }
      });

      // Create IntelliJ IDEA workflow using wait_for_port + delay + show_notification (real OS actions without popping GUI windows in headless test)
      const created = await request('/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Java IDE Workflow ${suffix}`,
          category: 'Engineering',
          enabled: true,
          trigger: { type: 'application_opened', configuration: { appName: 'IntelliJ IDEA' } },
          actions: [
            { type: 'wait_for_port', target: `127.0.0.1:${testPort}`, label: 'Check local DB port' },
            { type: 'delay', target: '50', label: 'Short wait' },
            { type: 'show_notification', target: 'Java environment ready', label: 'Java Setup' }
          ]
        })
      });
      if (created.response.status !== 201) throw new Error(`Create failed: ${JSON.stringify(created.data)}`);
      javaAutoId = created.data.data.id;

      // Emit application_opened event from Desktop Agent
      const evResp = await fetch(`${BASE_URL}/triggers/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TriggerX-Agent-Token': agentToken,
          'X-TriggerX-Device-Id': deviceId
        },
        body: JSON.stringify({
          triggerType: 'application_opened',
          eventId: `intellij-${suffix}`,
          event: { appName: 'IntelliJ IDEA', processName: 'idea64', category: 'IDE' }
        })
      }).then((r) => r.json());

      if (evResp.data?.queued !== 1) throw new Error(`Expected 1 queued execution, got ${JSON.stringify(evResp)}`);
      const exec = await waitForExecution(evResp.data.results[0].executionId);
      if (exec.status !== 'success') throw new Error(`Java workflow execution failed: ${JSON.stringify(exec)}`);
    });

    await assertTest('TEST 2: AI Natural Language creates, enforces consent, and edits automations', async () => {
      // 2a. Sensitive workflow requires consent
      const javaPrompt = await request('/ai/interpret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Whenever I open my Java project, start Docker, open Postman, start MySQL and open the project documentation.'
        })
      });
      if (javaPrompt.response.status !== 200 || !javaPrompt.data.data.requiresApproval) {
        throw new Error(`Expected AI interpret with requiresApproval=true: ${JSON.stringify(javaPrompt.data)}`);
      }

      const blockedApply = await request('/ai/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intent: 'create',
          proposedAutomation: javaPrompt.data.data.proposedAutomation,
          approveSensitiveActions: false
        })
      });
      if (blockedApply.response.status !== 403) {
        throw new Error(`Expected 403 CONSENT_REQUIRED without approval, got ${blockedApply.response.status}`);
      }

      // 2b. Create battery automation via NL
      const batPrompt = await request('/ai/interpret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'When my battery falls below 20%, notify me and suggest battery-saving actions.'
        })
      });
      const batSaved = await request('/ai/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intent: 'create',
          proposedAutomation: batPrompt.data.data.proposedAutomation,
          approveSensitiveActions: true
        })
      });
      if (batSaved.response.status !== 201) throw new Error(`Battery AI apply failed: ${JSON.stringify(batSaved.data)}`);
      batteryAutoId = batSaved.data.data.id;

      // 2c. Edit battery threshold via NL -> 15%
      const editBat = await request('/ai/interpret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Change the battery threshold to 15%.' })
      });
      if (editBat.data.data.intent !== 'edit' || editBat.data.data.proposedAutomation.trigger.configuration.batteryLevel !== 15) {
        throw new Error(`Battery NL edit failed: ${JSON.stringify(editBat.data)}`);
      }
      const appliedEdit = await request('/ai/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intent: 'edit',
          targetAutomationId: editBat.data.data.targetAutomationId,
          proposedAutomation: editBat.data.data.proposedAutomation,
          approveSensitiveActions: true
        })
      });
      if (appliedEdit.response.status !== 200 || appliedEdit.data.data.trigger.configuration.batteryLevel !== 15) {
        throw new Error(`Applied NL battery edit did not persist: ${JSON.stringify(appliedEdit.data)}`);
      }

      // 2d. Create interview automation & disable via NL
      const intCreated = await request('/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Interview Prep ${suffix}`,
          category: 'Focus',
          enabled: true,
          trigger: { type: 'calendar_approaching', configuration: { minutesBefore: 5, tag: 'interview' } },
          actions: [{ type: 'show_notification', target: 'Interview starting soon' }]
        })
      });
      interviewAutoId = intCreated.data.data.id;

      const disableInterp = await request('/ai/interpret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Disable my interview automation.' })
      });
      const interpData = disableInterp.data?.data || {};
      const isManageDisable = interpData.intent === 'manage' && interpData.manageAction === 'disable';
      const isEditDisable = interpData.intent === 'edit' && interpData.proposedAutomation?.enabled === false;
      if (!isManageDisable && !isEditDisable) {
        throw new Error(`Disable NL failed: ${JSON.stringify(disableInterp.data)}`);
      }
      await request('/ai/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isManageDisable
            ? {
                intent: 'manage',
                manageAction: 'disable',
                targetAutomationId: interpData.targetAutomationId,
                approveSensitiveActions: true
              }
            : {
                intent: 'edit',
                targetAutomationId: interpData.targetAutomationId,
                proposedAutomation: interpData.proposedAutomation,
                approveSensitiveActions: true
              }
        )
      });
    });

    await assertTest('TEST 3: Battery threshold (updated to 15%) triggers on safe test crossing', async () => {
      const batEv = await request('/triggers/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          triggerType: 'battery_threshold',
          eventId: `bat15-${suffix}`,
          event: { previousLevel: 16, level: 15, isCharging: false }
        })
      });
      if (batEv.response.status !== 202 || batEv.data.data.queued !== 1) {
        throw new Error(`Expected battery 15% trigger to queue: ${JSON.stringify(batEv.data)}`);
      }
      const exec = await waitForExecution(batEv.data.data.results[0].executionId);
      if (exec.status !== 'success') throw new Error(`Battery execution failed: ${JSON.stringify(exec)}`);
    });

    await assertTest('TEST 4: Wi-Fi SSID change triggers associated workflow', async () => {
      const wifiCreated = await request('/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Office Wi-Fi Rule ${suffix}`,
          category: 'System',
          enabled: true,
          trigger: { type: 'wifi_connected', configuration: { wifiSsid: 'HQ-Enterprise' } },
          actions: [{ type: 'show_notification', target: 'Office Wi-Fi connected' }]
        })
      });
      wifiAutoId = wifiCreated.data.data.id;

      const ev = await request('/triggers/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          triggerType: 'wifi_connected',
          eventId: `wifi-${suffix}`,
          event: { wifiSsid: 'HQ-Enterprise', isOnline: true }
        })
      });
      if (ev.response.status !== 202 || ev.data.data.queued !== 1) {
        throw new Error(`Wi-Fi trigger failed: ${JSON.stringify(ev.data)}`);
      }
      const exec = await waitForExecution(ev.data.data.results[0].executionId);
      if (exec.status !== 'success') throw new Error(`Wi-Fi execution failed: ${JSON.stringify(exec)}`);
    });

    await assertTest('TEST 5: Disabled automation no longer executes when triggered', async () => {
      await request(`/automations/${wifiAutoId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false })
      });
      const ev = await request('/triggers/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          triggerType: 'wifi_connected',
          eventId: `wifi-disabled-${suffix}`,
          event: { wifiSsid: 'HQ-Enterprise', isOnline: true }
        })
      });
      if (ev.data.data.matched !== 0 || ev.data.data.queued !== 0) {
        throw new Error(`Disabled automation unexpectedly triggered: ${JSON.stringify(ev.data)}`);
      }
    });

    await assertTest('TEST 6: Emergency Stop / Global Pause blocks new executions until resumed', async () => {
      const stopRes = await request('/system/emergency-stop', { method: 'POST' });
      if (stopRes.response.status !== 200 || !stopRes.data.data.globalPaused) {
        throw new Error(`Emergency stop failed: ${JSON.stringify(stopRes.data)}`);
      }

      const blockedRun = await request(`/automations/${javaAutoId}/run`, { method: 'POST' });
      if (blockedRun.response.status !== 409 || blockedRun.data.error?.code !== 'AUTOMATIONS_PAUSED') {
        throw new Error(`Expected 409 AUTOMATIONS_PAUSED, got ${blockedRun.response.status}`);
      }

      const blockedEvent = await request('/triggers/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          triggerType: 'application_opened',
          eventId: `paused-ev-${suffix}`,
          event: { appName: 'IntelliJ IDEA' }
        })
      });
      if (!blockedEvent.data.data.paused || blockedEvent.data.data.queued !== 0) {
        throw new Error(`Paused trigger event was not blocked: ${JSON.stringify(blockedEvent.data)}`);
      }

      const resumeRes = await request('/system/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: false })
      });
      if (resumeRes.response.status !== 200 || resumeRes.data.data.globalPaused !== false) {
        throw new Error(`Resume failed: ${JSON.stringify(resumeRes.data)}`);
      }
    });

    await assertTest('TEST 7 & 8: Offline local execution runs without internet and syncs on reconnect', async () => {
      // Cache rules locally as Desktop Agent does
      const syncInitial = await fetch(`${BASE_URL}/devices/${encodeURIComponent(deviceId)}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TriggerX-Agent-Token': agentToken,
          'X-TriggerX-Device-Id': deviceId
        },
        body: JSON.stringify({})
      }).then((r) => r.json());

      saveCachedRules({
        settings: syncInitial.data.settings,
        automations: syncInitial.data.automations
      });
      saveOfflineQueue([]);

      // Simulate offline trigger evaluation using cached rules
      const offlineCount = await executeOfflineEvent('application_opened', {
        appName: 'IntelliJ IDEA',
        processName: 'idea64'
      });
      const queuedOffline = loadOfflineQueue();
      if (offlineCount !== 1 || queuedOffline.length !== 1 || queuedOffline[0].status !== 'success') {
        throw new Error(`Offline execution did not succeed: count=${offlineCount}, queue=${JSON.stringify(queuedOffline)}`);
      }

      // Sync offline queue back to backend
      const syncAfter = await fetch(`${BASE_URL}/devices/${encodeURIComponent(deviceId)}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TriggerX-Agent-Token': agentToken,
          'X-TriggerX-Device-Id': deviceId
        },
        body: JSON.stringify({ offlineExecutions: queuedOffline })
      }).then((r) => r.json());

      if (syncAfter.data?.syncedExecutions !== 1) {
        throw new Error(`Offline execution failed to sync: ${JSON.stringify(syncAfter)}`);
      }
    });

    await assertTest('TEST 9: Conditions evaluation, pattern detection, analytics, and security blocks', async () => {
      // Condition skipping
      const condAuto = await request('/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Conditional Skip Test ${suffix}`,
          enabled: true,
          trigger: { type: 'manual', configuration: {} },
          conditions: [{ field: 'network.wifiSsid', operator: 'equals', value: 'NonExistent-SSID-999' }],
          actions: [{ type: 'show_notification', target: 'Should skip' }]
        })
      });
      const condRun = await request(`/automations/${condAuto.data.data.id}/run`, { method: 'POST' });
      const condExec = await waitForExecution(condRun.data.data.execution._id);
      if (condExec.status !== 'cancelled') {
        throw new Error(`Expected condition mismatch to cancel/skip, got ${condExec.status}`);
      }

      // Shell injection blocked
      const injRes = await request('/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Injection Blocked ${suffix}`,
          enabled: true,
          trigger: { type: 'manual', configuration: {} },
          actions: [{ type: 'shell_command', target: 'rm -rf / && whoami', consentGranted: true }]
        })
      });
      if (injRes.response.status !== 422) {
        throw new Error(`Dangerous shell command was not rejected: ${injRes.response.status}`);
      }

      // Pattern observation -> recommendation -> accept -> clear history
      for (let i = 0; i < 2; i += 1) {
        if (i > 0) {
          // Exceed the 3s focus-jitter debounce window between distinct sessions
          await new Promise((r) => setTimeout(r, 3200));
        }
        await request('/patterns/observations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventType: 'app_opened', appName: 'VS Code', category: 'IDE' })
        });
        await request('/patterns/observations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventType: 'app_opened', appName: 'Postman', category: 'API' })
        });
      }
      const recRes = await request('/patterns/recommendations');
      if (!recRes.data?.data?.recommendations?.length) {
        throw new Error(`Pattern engine did not produce a sequence recommendation from repeated co-occurrence. Response: ${JSON.stringify(recRes.data)}`);
      }

      // Real analytics check
      const analyticsRes = await request('/analytics?range=7d');
      if (analyticsRes.response.status !== 200 || analyticsRes.data.data.summary.totalRuns < 3) {
        throw new Error(`Analytics did not reflect real runs: ${JSON.stringify(analyticsRes.data)}`);
      }

      // Clear pattern history
      const clearRes = await request('/patterns/history', { method: 'DELETE' });
      if (clearRes.response.status !== 200 || clearRes.data.data.deletedObservations < 4) {
        throw new Error(`Pattern history clear failed: ${JSON.stringify(clearRes.data)}`);
      }
    });
  } finally {
    agentSocket?.disconnect();
    testPortServer.close();
    fs.rmSync(tempStateDir, { recursive: true, force: true });

    if (userId) {
      const uid = new mongoose.Types.ObjectId(userId);
      await Promise.all([
        Activity.deleteMany({ userId: uid }),
        Execution.deleteMany({ userId: uid }),
        Notification.deleteMany({ userId: uid }),
        Automation.deleteMany({ userId: uid }),
        Device.deleteMany({ userId: uid }),
        AuditLog.deleteMany({ userId: uid }),
        ActivityObservation.deleteMany({ userId: uid }),
        PatternRecommendation.deleteMany({ userId: uid }),
        UserSettings.deleteMany({ userId: uid }),
        User.deleteMany({ _id: uid })
      ]);
    }
    await mongoose.disconnect();
  }

  console.log(`\n=== Phase 3 Verification Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

runTests().catch(async (err) => {
  console.error('Fatal error in test_phase3_e2e:', err);
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  process.exitCode = 1;
});
