import dotenv from 'dotenv';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
import { TriggerEvent } from './src/models/TriggerEvent.js';

dotenv.config({ path: new URL('.env', import.meta.url) });

const BACKEND_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(BACKEND_DIR, '..');
const AGENT_DIR = path.join(PROJECT_DIR, 'desktop-agent');
const PORT = process.env.PORT || 5001;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const BASE_URL = `${ORIGIN}/api`;

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const userAEmail = `engine-a-${suffix}@example.com`;
const userBEmail = `engine-b-${suffix}@example.com`;
const password = 'TriggerX-Engine!2026';
const deviceIdA = `win-eng-a-${suffix}`;
const deviceIdB = `win-eng-b-${suffix}`;
const agentPort = 5088;
const stateDir = path.join(os.tmpdir(), `triggerx-eng-e2e-${suffix}`);

let passed = 0;
let failed = 0;

async function assertTest(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name} -> ${err.stack || err.message}`);
    failed += 1;
  }
}

async function api(urlPath, { cookie = '', ...options } = {}) {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set('Cookie', cookie);
  const resp = await fetch(`${BASE_URL}${urlPath}`, { ...options, headers });
  let data = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  return { resp, data };
}

async function waitFor(fn, timeoutMs = 20000, intervalMs = 300, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

function startBackendProcess() {
  const proc = spawn(process.execPath, ['src/server.js'], {
    cwd: BACKEND_DIR,
    stdio: 'pipe',
    env: { ...process.env, DISABLE_RATE_LIMIT: 'true', NODE_ENV: 'test' }
  });
  proc.stdout.on('data', (d) => process.stdout.write(`[Backend] ${d}`));
  proc.stderr.on('data', (d) => process.stderr.write(`[Backend ERR] ${d}`));
  return proc;
}

async function stopBackendProcess(proc) {
  if (!proc || proc.exitCode !== null) return;
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 4000);
    proc.once('exit', () => {
      clearTimeout(t);
      resolve();
    });
    try {
      proc.kill('SIGTERM');
    } catch {
      clearTimeout(t);
      resolve();
    }
  });
  await new Promise((r) => setTimeout(r, 500));
}

function startAgentProcess(agentToken) {
  const proc = spawn(process.execPath, ['src/index.js'], {
    cwd: AGENT_DIR,
    stdio: 'pipe',
    env: {
      ...process.env,
      TRIGGERX_DEVICE_ID: deviceIdA,
      TRIGGERX_AGENT_TOKEN: agentToken,
      TRIGGERX_API_URL: BASE_URL,
      TRIGGERX_STATE_DIR: stateDir,
      TRIGGERX_AGENT_PORT: String(agentPort)
    }
  });
  proc.stdout.on('data', (d) => process.stdout.write(`[Agent] ${d}`));
  proc.stderr.on('data', (d) => process.stderr.write(`[Agent ERR] ${d}`));
  return proc;
}

async function waitForTerminalExecution(executionId, cookie, timeoutMs = 20000) {
  return waitFor(async () => {
    const { resp, data } = await api(`/executions/${executionId}`, { cookie });
    if (!resp.ok || !data?.data) return null;
    if (['success', 'failed', 'cancelled'].includes(data.data.status)) {
      return data.data;
    }
    return null;
  }, timeoutMs, 300, `execution ${executionId}`);
}

async function run() {
  console.log('=== TriggerX Phase 2 Intelligent Automation Engine E2E Tests (TEST A-K) ===\n');
  fs.mkdirSync(stateDir, { recursive: true });
  await mongoose.connect(process.env.MONGODB_URI);

  const localTcp = net.createServer((s) => s.end());
  await new Promise((r) => localTcp.listen(0, '127.0.0.1', r));
  const readyPort = localTcp.address().port;

  let backendProc = null;
  let agentProc = null;
  let userAId = null;
  let userBId = null;
  let cookieA = '';
  let cookieB = '';
  let agentTokenA = '';
  let javaAutoId = '';
  let notepadAutoId = '';

  try {
    backendProc = startBackendProcess();
    await waitFor(async () => (await fetch(`${BASE_URL}/health`)).ok, 35000, 300, 'backend startup');

    const signupA = await api('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Engine Tester A', email: userAEmail, password, confirmPassword: password })
    });
    if (signupA.resp.status !== 201) throw new Error(`Signup A failed: ${JSON.stringify(signupA.data)}`);
    cookieA = signupA.resp.headers.getSetCookie()[0].split(';', 1)[0];
    userAId = signupA.data.data.user.id;

    const signupB = await api('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Engine Tester B', email: userBEmail, password, confirmPassword: password })
    });
    if (signupB.resp.status !== 201) throw new Error(`Signup B failed: ${JSON.stringify(signupB.data)}`);
    cookieB = signupB.resp.headers.getSetCookie()[0].split(';', 1)[0];
    userBId = signupB.data.data.user.id;

    const regA = await api('/devices/register', {
      cookie: cookieA,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: deviceIdA, name: 'Engine Windows Host A', platform: 'win32' })
    });
    agentTokenA = regA.data.data.agentToken;

    await api('/devices/register', {
      cookie: cookieB,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: deviceIdB, name: 'Engine Windows Host B', platform: 'win32' })
    });

    agentProc = startAgentProcess(agentTokenA);
    await waitFor(async () => {
      const st = await fetch(`http://127.0.0.1:${agentPort}/status`).then((r) => r.json());
      return st.data?.connectedToBackend ? st.data : null;
    }, 20000, 400, 'desktop agent socket connection');

    // TEST A: Java Development Setup + IntelliJ IDEA executable match + OS Agent confirmation + real Notepad trigger
    await assertTest('TEST A: IntelliJ IDEA & live Windows app triggers match, execute OS actions, confirm & log history', async () => {
      const settingsRes = await api('/settings', {
        cookie: cookieA,
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: { shellExecution: true, processControl: true, fileSystem: true, network: true, docker: true } })
      });
      if (settingsRes.resp.status !== 200) throw new Error(`Enable shellExecution setting failed: ${JSON.stringify(settingsRes.data)}`);

      const created = await api('/automations', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Java Development Setup ${suffix}`,
          category: 'Engineering',
          enabled: true,
          deviceId: deviceIdA,
          trigger: {
            type: 'application_opened',
            configuration: { appName: 'IntelliJ IDEA', executable: 'idea64.exe', matchMode: 'executable' }
          },
          conditionLogic: 'AND',
          conditions: [{ field: 'device.platform', operator: 'equals', value: 'win32' }],
          actions: [
            { type: 'check_app_running', target: 'Code', label: 'Check IDE/Docker helper process' },
            { type: 'wait_for_port', target: `127.0.0.1:${readyPort}`, label: 'Check database port readiness' },
            {
              type: 'if_condition',
              target: 'Check network branch',
              configuration: {
                condition: { field: 'network.online', operator: 'equals', value: 'true' },
                thenActions: [{ type: 'shell_command', target: 'echo JavaEnvReady', consentGranted: true }]
              }
            },
            { type: 'show_notification', target: 'Java workspace initialized', label: 'Java Development Setup' }
          ]
        })
      });
      if (created.resp.status !== 201) throw new Error(`Create Java workflow failed: ${JSON.stringify(created.data)}`);
      javaAutoId = created.data.data.id;

      // Verify Socket.IO agent:event intake AND backend confirmation waiting on real Windows agent
      const sockRes = await new Promise((resolve, reject) => {
        const s = io(ORIGIN, { auth: { agentToken: agentTokenA, deviceId: deviceIdA, isAgent: true, executor: false }, transports: ['websocket'] });
        const t = setTimeout(() => { s.disconnect(); reject(new Error('Socket agent:event timeout')); }, 8000);
        s.on('connect', () => {
          s.emit('agent:event', {
            triggerType: 'application_opened',
            eventId: `idea-ev-${suffix}`,
            event: { appName: 'IntelliJ IDEA', processName: 'idea64', executablePath: 'C:\\JetBrains\\idea64.exe', category: 'IDE' }
          }, (ack) => {
            clearTimeout(t);
            s.disconnect();
            resolve(ack);
          });
        });
      });

      if (!sockRes?.success || sockRes.data?.queued !== 1) {
        throw new Error(`Socket agent:event did not queue workflow: ${JSON.stringify(sockRes)}`);
      }
      const execId = sockRes.data.results[0].executionId;
      const exec = await waitForTerminalExecution(execId, cookieA, 25000);
      if (exec.status !== 'success') throw new Error(`Java workflow failed: ${JSON.stringify(exec)}`);
      if (exec.actionResults.length !== 4 || !exec.actionResults[3].result.includes('confirmed by OS agent')) {
        throw new Error(`OS agent confirmation missing in actionResults: ${JSON.stringify(exec.actionResults)}`);
      }

      // Verify real live Windows process open trigger on Notepad
      const npRes = await api('/automations', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Live Notepad Trigger ${suffix}`,
          enabled: true,
          trigger: { type: 'application_opened', configuration: { appName: 'Notepad', matchMode: 'exact' } },
          actions: [{ type: 'wait_for_port', target: `127.0.0.1:${readyPort}` }]
        })
      });
      notepadAutoId = npRes.data.data.id;

      await new Promise((r) => setTimeout(r, 3500));
      const np = spawn('C:\\WINDOWS\\System32\\notepad.exe', [], { detached: true, stdio: 'ignore' });
      np.unref();

      const liveAct = await waitFor(async () => {
        const { data } = await api('/activity?limit=20', { cookie: cookieA });
        return data?.data?.find((a) => a.automationId === notepadAutoId && a.status === 'success');
      }, 25000, 500, 'real live Notepad launch activity');
      if (!liveAct) throw new Error('Live Windows Notepad activity missing');

      const killNp = spawn('taskkill.exe', ['/IM', 'Notepad.exe', '/F'], { stdio: 'ignore' });
      await new Promise((r) => killNp.on('exit', r));
    });

    // TEST B: Duplicate event prevention & loop suppression
    await assertTest('TEST B: Duplicate event prevention blocks repeated eventId without duplicate executions', async () => {
      const dupAuto = await api('/automations', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Duplicate Test ${suffix}`,
          enabled: true,
          trigger: { type: 'application_opened', configuration: { appName: 'Postman' } },
          actions: [{ type: 'delay', target: '20' }]
        })
      });
      const dupId = dupAuto.data.data.id;

      const sendEvent = () => fetch(`${BASE_URL}/triggers/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TriggerX-Agent-Token': agentTokenA,
          'X-TriggerX-Device-Id': deviceIdA
        },
        body: JSON.stringify({
          triggerType: 'application_opened',
          eventId: `dup-ev-${suffix}`,
          event: { appName: 'Postman', processName: 'Postman' }
        })
      }).then((r) => r.json());

      const r1 = await sendEvent();
      const r2 = await sendEvent();
      const r3 = await sendEvent();
      if (r1.data.queued !== 1 || r2.data.duplicates !== 1 || r3.data.duplicates !== 1) {
        throw new Error(`Duplicate check failed: r1=${JSON.stringify(r1)} r2=${JSON.stringify(r2)} r3=${JSON.stringify(r3)}`);
      }
      const list = await api(`/executions?automationId=${dupId}`, { cookie: cookieA });
      if (list.data.data.length !== 1) {
        throw new Error(`Expected exactly 1 Execution for duplicate flood, got ${list.data.data.length}`);
      }
    });

    // TEST C: Lifecycle management (disable, enable, pause, resume, duplicate)
    await assertTest('TEST C: Lifecycle management (/disable, /enable, /pause, /resume, /duplicate) blocks & clones properly', async () => {
      await api(`/automations/${javaAutoId}/pause`, { cookie: cookieA, method: 'POST' });
      const blockedPaused = await api(`/automations/${javaAutoId}/run`, { cookie: cookieA, method: 'POST' });
      if (blockedPaused.resp.status !== 409 || blockedPaused.data.error?.code !== 'AUTOMATION_PAUSED') {
        throw new Error(`Paused automation should reject manual run: ${JSON.stringify(blockedPaused.data)}`);
      }

      const evPaused = await fetch(`${BASE_URL}/triggers/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-TriggerX-Agent-Token': agentTokenA, 'X-TriggerX-Device-Id': deviceIdA },
        body: JSON.stringify({
          triggerType: 'application_opened',
          eventId: `paused-auto-${suffix}`,
          event: { appName: 'IntelliJ IDEA', executablePath: 'idea64.exe' }
        })
      }).then((r) => r.json());
      if (evPaused.data.queued !== 0) throw new Error(`Paused automation ran on trigger: ${JSON.stringify(evPaused)}`);

      await api(`/automations/${javaAutoId}/disable`, { cookie: cookieA, method: 'POST' });
      const blockedDisabled = await api(`/automations/${javaAutoId}/run`, { cookie: cookieA, method: 'POST' });
      if (blockedDisabled.resp.status !== 409 || blockedDisabled.data.error?.code !== 'AUTOMATION_DISABLED') {
        throw new Error(`Disabled automation was not blocked: ${JSON.stringify(blockedDisabled.data)}`);
      }

      await api(`/automations/${javaAutoId}/resume`, { cookie: cookieA, method: 'POST' });
      const dup = await api(`/automations/${javaAutoId}/duplicate`, { cookie: cookieA, method: 'POST' });
      if (dup.resp.status !== 201 || !dup.data.data.name.includes('(Copy)')) {
        throw new Error(`Duplicate endpoint failed: ${JSON.stringify(dup.data)}`);
      }
      await api(`/automations/${dup.data.data.id}/disable`, { cookie: cookieA, method: 'POST' });
    });

    // TEST D: Cooldown & execution limit enforcement
    await assertTest('TEST D: Cooldown period & hourly executionLimit suppress rapid repeat triggers', async () => {
      const cdAuto = await api('/automations', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Cooldown Limit ${suffix}`,
          enabled: true,
          cooldownSeconds: 20,
          executionLimit: { maxPerHour: 2 },
          trigger: { type: 'custom_event', configuration: { eventName: `cd-${suffix}` } },
          actions: [{ type: 'delay', target: '20' }]
        })
      });
      const cid = cdAuto.data.data.id;

      const t1 = await fetch(`${BASE_URL}/triggers/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-TriggerX-Agent-Token': agentTokenA, 'X-TriggerX-Device-Id': deviceIdA },
        body: JSON.stringify({ triggerType: 'custom_event', eventId: `cd1-${suffix}`, event: { eventName: `cd-${suffix}` } })
      }).then((r) => r.json());
      const t2 = await fetch(`${BASE_URL}/triggers/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-TriggerX-Agent-Token': agentTokenA, 'X-TriggerX-Device-Id': deviceIdA },
        body: JSON.stringify({ triggerType: 'custom_event', eventId: `cd2-${suffix}`, event: { eventName: `cd-${suffix}` } })
      }).then((r) => r.json());

      if (t1.data.queued !== 1 || t2.data.queued !== 0 || t2.data.results[0]?.status !== 'cooldown_active') {
        throw new Error(`Cooldown check failed: t1=${JSON.stringify(t1)} t2=${JSON.stringify(t2)}`);
      }
      await waitForTerminalExecution(t1.data.results[0].executionId, cookieA);

      // Clear cooldown via PATCH, run 2nd manual run to reach maxPerHour=2, then 3rd event hits limit_reached
      await api(`/automations/${cid}`, {
        cookie: cookieA,
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cooldownSeconds: 0 })
      });
      const m2 = await api(`/automations/${cid}/run`, { cookie: cookieA, method: 'POST' });
      await waitForTerminalExecution(m2.data.data.execution.id, cookieA);

      const t3 = await fetch(`${BASE_URL}/triggers/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-TriggerX-Agent-Token': agentTokenA, 'X-TriggerX-Device-Id': deviceIdA },
        body: JSON.stringify({ triggerType: 'custom_event', eventId: `cd3-${suffix}`, event: { eventName: `cd-${suffix}` } })
      }).then((r) => r.json());
      if (t3.data.queued !== 0 || t3.data.results[0]?.status !== 'limit_reached') {
        throw new Error(`Execution limit maxPerHour failed: ${JSON.stringify(t3)}`);
      }
    });

    // TEST E: Failed action handling & Execution Retry
    await assertTest('TEST E: Action failure stops dependent steps, records error details, and supports Retry', async () => {
      const failAuto = await api('/automations', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Failure Retry Test ${suffix}`,
          enabled: true,
          trigger: { type: 'manual' },
          actions: [
            { type: 'open_file', target: `C:\\nonexistent-triggerx-path-${suffix}.txt`, retryCount: 1, retryDelayMs: 50, onError: 'stop' },
            { type: 'delay', target: '20', label: 'Dependent step should skip' }
          ]
        })
      });
      const fid = failAuto.data.data.id;
      const run1 = await api(`/automations/${fid}/run`, { cookie: cookieA, method: 'POST' });
      const exec1 = await waitForTerminalExecution(run1.data.data.execution.id, cookieA);

      if (exec1.status !== 'failed' || exec1.retryCount !== 1) {
        throw new Error(`Expected failed status & retryCount=1, got ${JSON.stringify(exec1)}`);
      }
      if (exec1.actionResults[0].status !== 'failed' || exec1.actionResults[1].status !== 'skipped') {
        throw new Error(`Dependent step was not skipped properly: ${JSON.stringify(exec1.actionResults)}`);
      }

      // Fix target and retry failed execution via POST /executions/:id/retry
      await api(`/automations/${fid}`, {
        cookie: cookieA,
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actions: [
            { type: 'wait_for_port', target: `127.0.0.1:${readyPort}` },
            { type: 'delay', target: '20' }
          ]
        })
      });
      const retryRes = await api(`/executions/${exec1.id}/retry`, { cookie: cookieA, method: 'POST' });
      if (retryRes.resp.status !== 202) throw new Error(`Retry API failed: ${JSON.stringify(retryRes.data)}`);
      const exec2 = await waitForTerminalExecution(retryRes.data.data.execution.id, cookieA);
      if (exec2.status !== 'success' || String(exec2.retriedFromExecutionId) !== String(exec1.id)) {
        throw new Error(`Retried execution invalid: ${JSON.stringify(exec2)}`);
      }
    });

    // TEST F: Sequential ordering proof
    await assertTest('TEST F: Sequential action ordering ensures step N+1 never starts before step N completes', async () => {
      const seqAuto = await api('/automations', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Sequential Proof ${suffix}`,
          enabled: true,
          trigger: { type: 'manual' },
          actions: [
            { type: 'delay', target: '80' },
            { type: 'wait_for_port', target: `127.0.0.1:${readyPort}` },
            { type: 'delay', target: '40' }
          ]
        })
      });
      const run = await api(`/automations/${seqAuto.data.data.id}/run`, { cookie: cookieA, method: 'POST' });
      const exec = await waitForTerminalExecution(run.data.data.execution.id, cookieA);
      if (exec.status !== 'success') throw new Error(`Sequential workflow failed: ${JSON.stringify(exec)}`);
      const [a0, a1, a2] = exec.actionResults.map((a) => ({
        start: new Date(a.startedAt).getTime(),
        end: new Date(a.completedAt).getTime()
      }));
      if (!(a0.end <= a1.start && a1.end <= a2.start)) {
        throw new Error(`Timestamps overlap out of sequence: ${JSON.stringify([a0, a1, a2])}`);
      }
    });

    // TEST G & TEST H: Backend restart mid-flight crash recovery (no duplicate non-idempotent re-run) + Agent Reconnect without Dashboard
    await assertTest('TEST G & H: Backend restart recovers interrupted execution without re-running OS actions & Agent auto-reconnects headless', async () => {
      const markerFile = path.join(stateDir, 'non-idempotent-count.txt');
      fs.writeFileSync(markerFile, '', 'utf8');

      const longAuto = await api('/automations', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Crash Recovery ${suffix}`,
          enabled: true,
          trigger: { type: 'manual' },
          actions: [
            { type: 'delay', target: '10000' },
            { type: 'wait_for_port', target: `127.0.0.1:${readyPort}` }
          ]
        })
      });
      const runRes = await api(`/automations/${longAuto.data.data.id}/run`, { cookie: cookieA, method: 'POST' });
      const inFlightId = runRes.data.data.execution.id;

      await waitFor(async () => {
        const ex = await api(`/executions/${inFlightId}`, { cookie: cookieA });
        return ex.data?.data?.status === 'running' ? ex.data.data : null;
      }, 8000, 150, 'execution to enter running state');

      // Crash/kill backend mid-execution and restart
      await stopBackendProcess(backendProc);
      backendProc = startBackendProcess();
      await waitFor(async () => (await fetch(`${BASE_URL}/health`)).ok, 30000, 300, 'restarted backend');

      // Assert interrupted execution immediately recovered as failed & activeKey lock freed
      const recovered = await api(`/executions/${inFlightId}`, { cookie: cookieA });
      if (recovered.data.data.status !== 'failed' || !recovered.data.data.error.includes('interrupted by a server restart')) {
        throw new Error(`Interrupted execution not cleanly recovered: ${JSON.stringify(recovered.data)}`);
      }
      const allExecsForLong = await api(`/executions?automationId=${longAuto.data.data.id}`, { cookie: cookieA });
      if (allExecsForLong.data.data.length !== 1) {
        throw new Error(`Backend restart duplicated an execution: count=${allExecsForLong.data.data.length}`);
      }

      // Verify Desktop Agent automatically reconnected with zero dashboard open
      await waitFor(async () => {
        const st = await fetch(`http://127.0.0.1:${agentPort}/status`).then((r) => r.json());
        return st.data?.connectedToBackend ? st.data : null;
      }, 25000, 400, 'agent reconnect after backend restart');
    });

    // TEST I: Global pause blocks triggers & manual runs until resumed
    await assertTest('TEST I: Global pause blocks new triggers and manual runs until resumed', async () => {
      const pauseRes = await api('/system/pause', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: true })
      });
      if (!pauseRes.data.data.globalPaused) throw new Error('Global pause did not engage');

      const manualBlocked = await api(`/automations/${javaAutoId}/run`, { cookie: cookieA, method: 'POST' });
      if (manualBlocked.resp.status !== 409) throw new Error(`Expected 409 on manual run while paused: ${manualBlocked.resp.status}`);

      const evBlocked = await fetch(`${BASE_URL}/triggers/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-TriggerX-Agent-Token': agentTokenA, 'X-TriggerX-Device-Id': deviceIdA },
        body: JSON.stringify({ triggerType: 'application_opened', eventId: `gp-${suffix}`, event: { appName: 'IntelliJ IDEA', executablePath: 'idea64.exe' } })
      }).then((r) => r.json());
      if (!evBlocked.data.paused || evBlocked.data.queued !== 0) throw new Error(`Global pause did not block event: ${JSON.stringify(evBlocked)}`);

      await api('/system/pause', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: false })
      });
    });

    // TEST J: Persistent one-time scheduled automation executes at configured time & never duplicates across restart
    await assertTest('TEST J: One-time scheduled automation fires at scheduled time and stays idempotent across restarts', async () => {
      const runAt = new Date(Date.now() + 2500).toISOString();
      const schedAuto = await api('/automations', {
        cookie: cookieA,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `OneTime Schedule ${suffix}`,
          enabled: true,
          trigger: {
            type: 'scheduled_time',
            configuration: { scheduleType: 'once', runAt, timezone: 'Asia/Kolkata' }
          },
          actions: [{ type: 'show_notification', target: 'Scheduled one-time reminder' }]
        })
      });
      if (schedAuto.resp.status !== 201) throw new Error(`Schedule create failed: ${JSON.stringify(schedAuto.data)}`);
      const sid = schedAuto.data.data.id;

      const schedExec = await waitFor(async () => {
        const res = await api(`/executions?automationId=${sid}`, { cookie: cookieA });
        return res.data?.data?.find((e) => e.status === 'success') || null;
      }, 15000, 350, 'one-time schedule execution');

      if (!schedExec.triggerSource.includes('scheduled')) {
        throw new Error(`Unexpected scheduled triggerSource: ${schedExec.triggerSource}`);
      }

      // Restart backend and verify completedOnce prevents re-firing
      await stopBackendProcess(backendProc);
      backendProc = startBackendProcess();
      await waitFor(async () => (await fetch(`${BASE_URL}/health`)).ok, 30000, 300, 'restarted backend after schedule');
      await new Promise((r) => setTimeout(r, 1500));

      const afterRestartExecs = await api(`/executions?automationId=${sid}`, { cookie: cookieA });
      if (afterRestartExecs.data.data.length !== 1) {
        throw new Error(`One-time schedule duplicated after backend restart: ${afterRestartExecs.data.data.length}`);
      }
    });

    // TEST K: Security & tenant isolation (User B cannot access, modify, run, or spoof User A workflows/devices)
    await assertTest('TEST K: Cross-user and device authorization boundaries block unauthorized access & spoofing', async () => {
      const readB = await api(`/automations/${javaAutoId}`, { cookie: cookieB });
      const patchB = await api(`/automations/${javaAutoId}`, {
        cookie: cookieB,
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Hijacked' })
      });
      const runB = await api(`/automations/${javaAutoId}/run`, { cookie: cookieB, method: 'POST' });
      const pauseB = await api(`/automations/${javaAutoId}/pause`, { cookie: cookieB, method: 'POST' });
      if (![404].includes(readB.resp.status) || patchB.resp.status !== 404 || runB.resp.status !== 404 || pauseB.resp.status !== 404) {
        throw new Error(`Cross-user access leak: read=${readB.resp.status}, patch=${patchB.resp.status}, run=${runB.resp.status}, pause=${pauseB.resp.status}`);
      }

      // Spoofing deviceIdA with wrong token fails 401
      const badAgent = await fetch(`${BASE_URL}/triggers/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TriggerX-Agent-Token': 'forged-invalid-token',
          'X-TriggerX-Device-Id': deviceIdA
        },
        body: JSON.stringify({ triggerType: 'application_opened', eventId: `forged-${suffix}`, event: { appName: 'IntelliJ IDEA' } })
      });
      if (badAgent.status !== 401) throw new Error(`Forged agent token should return 401, got ${badAgent.status}`);
    });
  } finally {
    if (agentProc) {
      try { await fetch(`http://127.0.0.1:${agentPort}/shutdown`, { method: 'POST' }); } catch {}
      await new Promise((r) => setTimeout(r, 400));
      try { agentProc.kill('SIGTERM'); } catch {}
    }
    if (backendProc) {
      try { backendProc.kill('SIGTERM'); } catch {}
    }
    localTcp.close();
    await new Promise((r) => setTimeout(r, 600));
    fs.rmSync(stateDir, { recursive: true, force: true });

    const uids = [userAId, userBId].filter(Boolean).map((id) => new mongoose.Types.ObjectId(id));
    if (uids.length > 0) {
      await Promise.all([
        Activity.deleteMany({ userId: { $in: uids } }),
        Execution.deleteMany({ userId: { $in: uids } }),
        TriggerEvent.deleteMany({ userId: { $in: uids } }),
        Notification.deleteMany({ userId: { $in: uids } }),
        Automation.deleteMany({ userId: { $in: uids } }),
        Device.deleteMany({ userId: { $in: uids } }),
        AuditLog.deleteMany({ userId: { $in: uids } }),
        ActivityObservation.deleteMany({ userId: { $in: uids } }),
        PatternRecommendation.deleteMany({ userId: { $in: uids } }),
        UserSettings.deleteMany({ userId: { $in: uids } }),
        User.deleteMany({ _id: { $in: uids } })
      ]);
    }
    await mongoose.disconnect();
  }

  console.log(`\n=== Phase 2 Intelligent Automation Engine E2E Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

run().catch(async (err) => {
  console.error('Fatal error in test_automation_engine_e2e:', err);
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  process.exitCode = 1;
});
