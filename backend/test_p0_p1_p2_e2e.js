import dotenv from 'dotenv';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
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
import { UserSettings } from './src/models/UserSettings.js';
import { RevokedToken } from './src/models/RevokedToken.js';
import { PairingCode } from './src/models/PairingCode.js';
import { ContactMessage } from './src/models/ContactMessage.js';
import { ActivityObservation } from './src/models/ActivityObservation.js';
import { TriggerEvent } from './src/models/TriggerEvent.js';
import {
  executeOfflineEvent,
  loadOfflineQueue,
  saveCachedRules,
  saveOfflineQueue
} from '../desktop-agent/src/offlineEngine.js';

dotenv.config({ path: new URL('.env', import.meta.url) });

const BACKEND_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(BACKEND_DIR, '..');
const AGENT_DIR = path.join(PROJECT_DIR, 'desktop-agent');
const PORT = 5095;
const AGENT_PORT = 5096;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const BASE_URL = `${ORIGIN}/api`;

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const userAEmail = `p0p1p2-a-${suffix}@example.com`;
const userBEmail = `p0p1p2-b-${suffix}@example.com`;
const password = 'TriggerX-P0P1P2!2026';
const stateDir = path.join(os.tmpdir(), `triggerx-p0p1p2-${suffix}`);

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

async function api(urlPath, { token = '', cookie = '', ...options } = {}) {
  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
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

async function waitFor(fn, timeoutMs = 15000, intervalMs = 250, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

function signIpcHeaders(secret, method, endpoint, bodyStr = '', tsOverride = null, nonceOverride = null) {
  const ts = String(tsOverride ?? Date.now());
  const nonce = nonceOverride || randomBytes(12).toString('hex');
  const sig = createHmac('sha256', secret)
    .update(`${ts}.${nonce}.${method}.${endpoint}.${bodyStr}`)
    .digest('hex');
  return {
    'Content-Type': 'application/json',
    'X-TriggerX-IPC-Timestamp': ts,
    'X-TriggerX-IPC-Nonce': nonce,
    'X-TriggerX-IPC-Signature': sig
  };
}

function startBackendProcess() {
  const proc = spawn(process.execPath, ['src/server.js'], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      CLIENT_URL: 'http://localhost:5173',
      NODE_ENV: 'test'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', () => {});
  proc.stderr.on('data', (chunk) => {
    const text = chunk.toString().trim();
    if (text && !text.includes('ExperimentalWarning')) console.error(`[backend] ${text}`);
  });
  return proc;
}

function startStandbyAgent() {
  fs.mkdirSync(stateDir, { recursive: true });
  const proc = spawn(process.execPath, ['src/index.js'], {
    cwd: AGENT_DIR,
    env: {
      ...process.env,
      TRIGGERX_API_URL: BASE_URL,
      TRIGGERX_AGENT_PORT: String(AGENT_PORT),
      TRIGGERX_STATE_DIR: stateDir,
      TRIGGERX_DEVICE_NAME: 'Standby Laptop A'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', () => {});
  proc.stderr.on('data', (chunk) => {
    const text = chunk.toString().trim();
    if (text) console.error(`[agent] ${text}`);
  });
  return proc;
}

async function stopProc(proc) {
  if (!proc || proc.killed) return;
  proc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 800));
  if (!proc.killed) {
    try { proc.kill('SIGKILL'); } catch {}
  }
}

async function run() {
  console.log('=== TriggerX P0 / P1 / P2 / P3 Integrated E2E Suite ===');
  let backendProc = null;
  let agentProc = null;
  let socketA = null;
  let socketB = null;
  const createdUserIds = [];

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    backendProc = startBackendProcess();
    await waitFor(async () => {
      const r = await fetch(`${BASE_URL}/health`);
      return r.ok;
    }, 20000, 300, 'backend health');

    // 1. P0.3: JWT Revocation on logout and logout-all
    let userAId = '';
    let userBId = '';
    let tokenA1 = '';
    let tokenA2 = '';
    let tokenB = '';

    await assertTest('P0.3: Auth signup/login issues Bearer token and logout revokes specific JWT jti & logout-all invalidates all sessions', async () => {
      const sA = await api('/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'User A', email: userAEmail, password, confirmPassword: password })
      });
      if (sA.resp.status !== 201 || !sA.data?.data?.token) {
        throw new Error(`Signup A failed: ${JSON.stringify(sA.data)}`);
      }
      userAId = sA.data.data.user.id;
      tokenA1 = sA.data.data.token;
      createdUserIds.push(userAId);

      const lA = await api('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userAEmail, password })
      });
      if (lA.resp.status !== 200 || !lA.data?.data?.token) {
        throw new Error(`Login A2 failed: ${JSON.stringify(lA.data)}`);
      }
      tokenA2 = lA.data.data.token;

      // Logout session 1 only
      const lo = await api('/auth/logout', { method: 'POST', token: tokenA1 });
      if (lo.resp.status !== 200) throw new Error(`Logout A1 failed: ${lo.resp.status}`);

      // tokenA1 must be rejected on HTTP and Socket.IO
      const me1 = await api('/auth/me', { token: tokenA1 });
      if (me1.resp.status !== 401) throw new Error(`Revoked tokenA1 still accepted: ${me1.resp.status}`);

      await new Promise((resolve, reject) => {
        const s = io(ORIGIN, { auth: { token: tokenA1 }, reconnection: false, timeout: 3000 });
        s.on('connect', () => { s.disconnect(); reject(new Error('Socket accepted revoked tokenA1')); });
        s.on('connect_error', () => { s.disconnect(); resolve(); });
      });

      // tokenA2 should still work before logout-all
      const me2 = await api('/auth/me', { token: tokenA2 });
      if (me2.resp.status !== 200) throw new Error(`tokenA2 unexpectedly rejected before logout-all`);

      // logout-all revokes tokenA2 via tokenVersion bump
      const loa = await api('/auth/logout-all', { method: 'POST', token: tokenA2 });
      if (loa.resp.status !== 200) throw new Error(`logout-all failed: ${loa.resp.status}`);

      const me2After = await api('/auth/me', { token: tokenA2 });
      if (me2After.resp.status !== 401) throw new Error(`tokenA2 still valid after logout-all: ${me2After.resp.status}`);

      // Re-login fresh token for remaining tests + create user B
      const lFresh = await api('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userAEmail, password })
      });
      tokenA1 = lFresh.data.data.token;

      const sB = await api('/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'User B', email: userBEmail, password, confirmPassword: password })
      });
      userBId = sB.data.data.user.id;
      tokenB = sB.data.data.token;
      createdUserIds.push(userBId);
    });

    // 2. P3.1: Real Contact Endpoint
    await assertTest('P3.1: POST /api/system/contact persists valid inquiry in MongoDB and rejects malformed input', async () => {
      const bad = await api('/system/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'X', email: 'not-an-email', subject: 'Hi', message: 'Hello' })
      });
      if (bad.resp.status !== 400) throw new Error(`Expected 400 on bad email, got ${bad.resp.status}`);

      const ok = await api('/system/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Prof. Reviewer',
          email: `reviewer-${suffix}@university.edu`,
          subject: 'TriggerX Live Demo Inquiry',
          message: 'Confirming real persisted contact endpoint.'
        })
      });
      if (ok.resp.status !== 201 || !ok.data?.data?.id) {
        throw new Error(`Expected 201, got ${ok.resp.status}: ${JSON.stringify(ok.data)}`);
      }
      const doc = await ContactMessage.findById(ok.data.data.id).lean();
      if (!doc || doc.subject !== 'TriggerX Live Demo Inquiry') {
        throw new Error('ContactMessage document was not persisted in MongoDB.');
      }
    });

    // 3. P1.4 & P1.5: Standby Agent IPC HMAC Auth + 6-Digit Pairing Code Flow
    let realAgentDeviceId = '';
    await assertTest('P1.4 & P1.5: Agent IPC rejects unauthenticated/replayed POST requests and pairs securely with single-use 6-digit code', async () => {
      agentProc = startStandbyAgent();
      const statusData = await waitFor(async () => {
        const r = await fetch(`http://127.0.0.1:${AGENT_PORT}/status`).then((res) => res.json());
        return r?.data?.deviceId ? r.data : null;
      }, 15000, 300, 'standby agent local IPC status');
      realAgentDeviceId = statusData.deviceId;
      if (statusData.agentToken !== undefined) {
        throw new Error('GET /status must not expose agentToken');
      }

      // Unauthenticated POST /pair and /pause MUST fail 401
      const unauthPair = await fetch(`http://127.0.0.1:${AGENT_PORT}/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentToken: 'hijack' })
      });
      if (unauthPair.status !== 401) {
        throw new Error(`Expected 401 for unauthenticated /pair, got ${unauthPair.status}`);
      }

      const unauthPause = await fetch(`http://127.0.0.1:${AGENT_PORT}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: true })
      });
      if (unauthPause.status !== 401) {
        throw new Error(`Expected 401 for unauthenticated /pause, got ${unauthPause.status}`);
      }

      // Read ipc.secret from stateDir (protected local IPC secret)
      const ipcSecret = fs.readFileSync(path.join(stateDir, 'ipc.secret'), 'utf8').trim();
      if (ipcSecret.length < 32) throw new Error('ipc.secret was not generated with >=32 chars');

      // Generate 6-digit pairing code via API
      const codeResp = await api('/devices/pairing-code', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Standby Laptop A' })
      });
      if (codeResp.resp.status !== 201 || !/^\d{6}$/.test(codeResp.data?.data?.code || '')) {
        throw new Error(`Expected 6-digit code, got ${JSON.stringify(codeResp.data)}`);
      }
      const sixDigitCode = codeResp.data.data.code;

      // Signed /pair-code with nonce A
      const bodyStr = JSON.stringify({ code: sixDigitCode, apiUrl: BASE_URL });
      const fixedNonce = randomBytes(12).toString('hex');
      const signedHeaders = signIpcHeaders(ipcSecret, 'POST', '/pair-code', bodyStr, Date.now(), fixedNonce);

      const pairResp = await fetch(`http://127.0.0.1:${AGENT_PORT}/pair-code`, {
        method: 'POST',
        headers: signedHeaders,
        body: bodyStr
      });
      const pairJson = await pairResp.json();
      if (!pairResp.ok || !pairJson.success || !pairJson.data?.paired) {
        throw new Error(`Signed /pair-code failed: ${JSON.stringify(pairJson)}`);
      }
      if (pairJson.data.agentToken) {
        throw new Error('/pair-code response leaked raw agentToken');
      }

      // Replay of same IPC nonce must be rejected 401
      const replayResp = await fetch(`http://127.0.0.1:${AGENT_PORT}/pair-code`, {
        method: 'POST',
        headers: signedHeaders,
        body: bodyStr
      });
      if (replayResp.status !== 401) {
        throw new Error(`Expected 401 on IPC nonce replay, got ${replayResp.status}`);
      }

      // Reuse of the same 6-digit code on backend must be rejected 401 (single-use)
      const reuseBackend = await api('/devices/claim-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: sixDigitCode, deviceId: `clone-${suffix}` })
      });
      if (reuseBackend.resp.status !== 401) {
        throw new Error(`Expected 401 on reused 6-digit code, got ${reuseBackend.resp.status}`);
      }

      // Wait for real desktop-agent socket connection in backend
      await waitFor(async () => {
        const { data } = await api('/devices', { token: tokenA1 });
        const dev = (data?.data || []).find((d) => d.deviceId === realAgentDeviceId);
        return dev && dev.status === 'online' ? dev : null;
      }, 15000, 300, 'real agent online in backend');
    });

    // 4. P1.1: Two-Device Deterministic Routing (specific, all_online, override, cross-user rejection)
    const simDeviceA = `sim-dev-a-${suffix}`;
    const simDeviceB = `sim-dev-b-${suffix}`;
    let simTokenA = '';
    let simTokenB = '';
    const executedOnDeviceA = [];
    const executedOnDeviceB = [];

    await assertTest('P1.1: Multi-device routing targets specific device, fans out all_online, honors manual deviceId override, and blocks foreign deviceId', async () => {
      // User B registers foreign device
      const foreignDev = `foreign-b-${suffix}`;
      await api('/devices/register', {
        method: 'POST',
        token: tokenB,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: foreignDev, name: 'Foreign PC', platform: 'win32' })
      });

      // User A creating automation targeting User B's device MUST 404
      const hijackAttempt = await api('/automations', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Cross-Tenant Routing Block Test',
          trigger: { type: 'manual' },
          deviceId: foreignDev,
          actions: [{ type: 'show_notification', target: 'Blocked' }]
        })
      });
      if (hijackAttempt.resp.status !== 404) {
        throw new Error(`Expected 404 for foreign deviceId, got ${hijackAttempt.resp.status}`);
      }

      // Register two simulated devices for User A and connect both over Socket.IO
      const rA = await api('/devices/register', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: simDeviceA, name: 'Laptop A', platform: 'win32' })
      });
      const rB = await api('/devices/register', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: simDeviceB, name: 'Laptop B', platform: 'win32' })
      });
      simTokenA = rA.data.data.agentToken;
      simTokenB = rB.data.data.agentToken;

      const connectSim = (deviceId, agentToken, bucket) =>
        new Promise((resolve, reject) => {
          const s = io(ORIGIN, {
            auth: { isAgent: true, deviceId, agentToken },
            reconnection: false,
            timeout: 5000
          });
          s.on('agent:execute_action', (payload) => {
            bucket.push({ deviceId, executionId: payload.executionId, action: payload.action });
            s.emit('agent:action_result', {
              requestId: payload.requestId,
              executionId: payload.executionId,
              success: true,
              result: `Executed on ${deviceId}`
            });
          });
          s.on('connect', () => resolve(s));
          s.on('connect_error', reject);
        });

      socketA = await connectSim(simDeviceA, simTokenA, executedOnDeviceA);
      socketB = await connectSim(simDeviceB, simTokenB, executedOnDeviceB);

      // Specific routing -> simDeviceB
      const autoSpecific = await api('/automations', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Target Laptop B ${suffix}`,
          trigger: { type: 'manual' },
          deviceId: simDeviceB,
          deviceRoutingMode: 'specific',
          actions: [{ type: 'open_app', target: 'Notepad' }]
        })
      });
      const specificId = autoSpecific.data.data.id;
      const runSpec = await api(`/automations/${specificId}/run`, { method: 'POST', token: tokenA1 });
      if (runSpec.resp.status !== 202) throw new Error(`Specific run failed: ${runSpec.resp.status}`);

      await waitFor(() => executedOnDeviceB.length >= 1, 8000, 150, 'execution on simDeviceB');
      if (executedOnDeviceA.length !== 0) {
        throw new Error(`simDeviceA unexpectedly received execution for simDeviceB!`);
      }

      // Override manual run to simDeviceA!
      const runOverride = await api(`/automations/${specificId}/run`, {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: simDeviceA })
      });
      if (runOverride.resp.status !== 202) throw new Error(`Override run failed: ${runOverride.resp.status}`);
      await waitFor(() => executedOnDeviceA.length >= 1, 8000, 150, 'override execution on simDeviceA');

      // Stop real agent temporarily or note it's also online for User A -> all_online fans out to every connected agent
      const prevA = executedOnDeviceA.length;
      const prevB = executedOnDeviceB.length;
      const autoAll = await api('/automations', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `All Online Devices ${suffix}`,
          trigger: { type: 'manual' },
          deviceId: null,
          deviceRoutingMode: 'all_online',
          actions: [{ type: 'open_app', target: 'Chrome' }]
        })
      });
      const allId = autoAll.data.data.id;
      const runAll = await api(`/automations/${allId}/run`, { method: 'POST', token: tokenA1 });
      if (runAll.resp.status !== 202 || (runAll.data?.data?.executions || []).length < 2) {
        throw new Error(`Expected >=2 executions on all_online fanout: ${JSON.stringify(runAll.data)}`);
      }
      await waitFor(
        () => executedOnDeviceA.length > prevA && executedOnDeviceB.length > prevB,
        8000,
        150,
        'all_online fanout on both simDeviceA and simDeviceB'
      );
    });

    // 5. P1.2 & P1.3: Offline Engine Isolation + Sync Reconciliation + Queue Preservation
    await assertTest('P1.2 & P1.3: Offline engine ignores other devices rules, executes own/global rules, and sync reconciles Automation stats safely', async () => {
      process.env.TRIGGERX_STATE_DIR = stateDir;
      saveOfflineQueue([]);
      const ownAutoDoc = await Automation.create({
        userId: userAId,
        name: `Offline Local Rule ${suffix}`,
        enabled: true,
        trigger: { type: 'application_opened', configuration: { appName: 'OfflineTestApp' } },
        deviceId: simDeviceB,
        deviceRoutingMode: 'specific',
        actions: [{ type: 'delay', target: '20' }]
      });

      saveCachedRules({
        syncedAt: new Date().toISOString(),
        settings: { globalPaused: false, appPaths: {}, permissions: { notifications: true } },
        automations: [
          {
            id: 'foreign-laptop-rule',
            name: 'Laptop A Exclusive Rule',
            enabled: true,
            paused: false,
            deviceId: simDeviceA,
            trigger: { type: 'application_opened', configuration: { appName: 'OfflineTestApp' } },
            actions: [{ type: 'delay', target: '20' }]
          },
          {
            id: ownAutoDoc._id.toString(),
            name: ownAutoDoc.name,
            enabled: true,
            paused: false,
            deviceId: simDeviceB,
            trigger: { type: 'application_opened', configuration: { appName: 'OfflineTestApp' } },
            actions: [{ type: 'delay', target: '20' }]
          }
        ]
      });

      const count = await executeOfflineEvent(
        'application_opened',
        { appName: 'OfflineTestApp' },
        {},
        { deviceId: simDeviceB }
      );
      if (count !== 1) {
        throw new Error(`Expected exactly 1 offline execution on simDeviceB (ignoring simDeviceA rule), got ${count}`);
      }

      const queued = loadOfflineQueue();
      if (queued.length !== 1 || queued[0].automationId !== ownAutoDoc._id.toString() || queued[0].deviceId !== simDeviceB) {
        throw new Error(`Unexpected offline queue entry: ${JSON.stringify(queued)}`);
      }

      // Sync to backend using simTokenB and verify runCount updates & deduplication works
      const sync1 = await api(`/devices/${encodeURIComponent(simDeviceB)}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TriggerX-Agent-Token': simTokenB,
          'X-TriggerX-Device-Id': simDeviceB
        },
        body: JSON.stringify({ offlineExecutions: queued })
      });
      if (sync1.resp.status !== 200 || sync1.data?.data?.syncedExecutions !== 1) {
        throw new Error(`Sync reconciliation failed: ${JSON.stringify(sync1.data)}`);
      }

      const updatedAuto = await Automation.findById(ownAutoDoc._id).lean();
      if (!updatedAuto || updatedAuto.runCount !== 1 || !updatedAuto.lastRunAt) {
        throw new Error(`Automation stats did not reconcile after offline sync: ${JSON.stringify(updatedAuto)}`);
      }

      // Duplicate retry of same offlineEventId must not double-increment runCount
      const syncDup = await api(`/devices/${encodeURIComponent(simDeviceB)}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TriggerX-Agent-Token': simTokenB,
          'X-TriggerX-Device-Id': simDeviceB
        },
        body: JSON.stringify({ offlineExecutions: queued })
      });
      if (syncDup.data?.data?.syncedExecutions !== 0) {
        throw new Error(`Expected 0 duplicate syncedExecutions, got ${JSON.stringify(syncDup.data)}`);
      }
      const afterDup = await Automation.findById(ownAutoDoc._id).lean();
      if (afterDup.runCount !== 1) {
        throw new Error(`Duplicate sync inflated runCount to ${afterDup.runCount}`);
      }
    });

    // 6. P1.6: AI Recursive Nested Consent & Foreign Device Validation
    await assertTest('P1.6: AI apply/execute reject nested unapproved sensitive branch actions and foreign device targets', async () => {
      const nestedApply = await api('/ai/apply', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intent: 'create',
          approveSensitiveActions: false,
          proposedAutomation: {
            name: 'Hidden Sensitive Branch',
            trigger: { type: 'manual' },
            actions: [
              {
                type: 'if_condition',
                target: 'network.online',
                configuration: {
                  condition: { field: 'network.online', operator: 'equals', value: 'true' },
                  thenActions: [{ type: 'shell_command', target: 'git status' }]
                }
              }
            ]
          }
        })
      });
      if (nestedApply.resp.status !== 403 || nestedApply.data?.error?.code !== 'CONSENT_REQUIRED') {
        throw new Error(`Expected 403 CONSENT_REQUIRED for nested shell_command, got ${nestedApply.resp.status}`);
      }

      const nestedDirect = await api('/ai/execute', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commandName: 'Nested Direct Shell Test',
          approveSensitiveActions: false,
          actions: [
            {
              type: 'if_condition',
              target: 'network.online',
              configuration: {
                thenActions: [{ type: 'shell_command', target: 'git status' }]
              }
            }
          ]
        })
      });
      if (nestedDirect.resp.status !== 403 || nestedDirect.data?.error?.code !== 'CONSENT_REQUIRED') {
        throw new Error(`Expected 403 CONSENT_REQUIRED on /ai/execute nested action, got ${nestedDirect.resp.status}`);
      }
    });

    // 7. P1.4/P3.3 Security: Revoke Device Disconnects Socket & Blocks Reconnect
    await assertTest('P3.3 Security: Revoking device disconnects active Socket.IO session and blocks reconnect with old token', async () => {
      const rev = await api(`/devices/${encodeURIComponent(simDeviceB)}/revoke`, {
        method: 'POST',
        token: tokenA1
      });
      if (rev.resp.status !== 200 || !rev.data?.data?.revoked) {
        throw new Error(`Device revoke failed: ${JSON.stringify(rev.data)}`);
      }

      await waitFor(() => !socketB.connected, 5000, 100, 'simDeviceB socket disconnect after revoke');

      await new Promise((resolve, reject) => {
        const s = io(ORIGIN, {
          auth: { isAgent: true, deviceId: simDeviceB, agentToken: simTokenB },
          reconnection: false,
          timeout: 3000
        });
        s.on('connect', () => { s.disconnect(); reject(new Error('Revoked agent token was able to reconnect!')); });
        s.on('connect_error', () => { s.disconnect(); resolve(); });
      });
    });

    // 8. P1.4 Security: Pairing Code Hashing, Expiration Rejection & Brute-Force Rate Limiting
    await assertTest('P1.4 Security: Pairing codes store HMAC hashes only, reject expired codes, and rate-limit brute-force claim attempts', async () => {
      const gen = await api('/devices/pairing-code', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Expiry Check Device' })
      });
      if (gen.resp.status !== 201) throw new Error(`Failed to generate pairing code: ${gen.resp.status}`);
      const rawCode = gen.data.data.code;

      const latestRecord = await PairingCode.findOne({ userId: userAId }).sort({ createdAt: -1 });
      if (!latestRecord || !/^[a-f0-9]{64}$/.test(latestRecord.codeHash)) {
        throw new Error('PairingCode record did not store a 64-char SHA-256 hash.');
      }
      if (JSON.stringify(latestRecord).includes(rawCode)) {
        throw new Error('Plaintext pairing code appeared in PairingCode document!');
      }

      // Expire the code in MongoDB and verify rejection
      latestRecord.expiresAt = new Date(Date.now() - 5000);
      await latestRecord.save();
      const expiredClaim = await api('/devices/claim-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: rawCode, deviceId: `exp-${suffix}` })
      });
      if (expiredClaim.resp.status !== 401) {
        throw new Error(`Expected 401 on expired pairing code, got ${expiredClaim.resp.status}`);
      }

      // Trigger rate limit (>10 /devices/claim-code requests per minute -> HTTP 429)
      let hit429 = false;
      for (let i = 0; i < 12; i += 1) {
        const res = await api('/devices/claim-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: '000000', deviceId: `bf-${suffix}-${i}` })
        });
        if (res.resp.status === 429) {
          hit429 = true;
          break;
        }
      }
      if (!hit429) {
        throw new Error('Expected /api/devices/claim-code to enforce HTTP 429 rate limiting.');
      }
    });

    // 9. P2 & Settings Mode Persistence + Multi-Step Branch + Live Execution Waterfall Data
    await assertTest('P2.1 & P2.2: Simple/Advanced mode settings persist, multi-step branch & conditionGroups run, and execution trace returns waterfall timings', async () => {
      const setSimple = await api('/settings', {
        method: 'PATCH',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uiMode: 'simple' })
      });
      if (setSimple.resp.status !== 200 || setSimple.data?.data?.uiMode !== 'simple') {
        throw new Error(`Failed setting uiMode=simple: ${JSON.stringify(setSimple.data)}`);
      }
      const setAdv = await api('/settings', {
        method: 'PATCH',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uiMode: 'advanced' })
      });
      if (setAdv.resp.status !== 200 || setAdv.data?.data?.uiMode !== 'advanced') {
        throw new Error(`Failed setting uiMode=advanced: ${JSON.stringify(setAdv.data)}`);
      }

      // Integrations diagnostic panel never leaks secrets
      const diag = await api('/system/integrations', { token: tokenA1 });
      const diagStr = JSON.stringify(diag.data || {});
      if (diag.resp.status !== 200 || !diag.data?.data?.ai?.activeMode || diagStr.includes('mongodb://') || diagStr.includes('agentToken')) {
        throw new Error(`Integration diagnostics failed or exposed sensitive fields: ${diagStr}`);
      }

      const branchAuto = await api('/automations', {
        method: 'POST',
        token: tokenA1,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Multi-Step Branch Workflow ${suffix}`,
          trigger: { type: 'manual' },
          conditionLogic: 'AND',
          conditionGroups: [
            {
              logic: 'OR',
              conditions: [
                { field: 'automation.name', operator: 'contains', value: 'Multi-Step' },
                { field: 'automation.name', operator: 'regex', value: '^Multi-Step' }
              ]
            }
          ],
          actions: [
            {
              type: 'if_condition',
              target: 'automation.name',
              configuration: {
                condition: { field: 'automation.name', operator: 'not_contains', value: 'IMPOSSIBLE_TOKEN' },
                thenActions: [
                  { type: 'delay', target: '25', label: 'Step 1 delay' },
                  { type: 'delay', target: '25', label: 'Step 2 delay' }
                ],
                elseActions: [{ type: 'delay', target: '10', label: 'Fallback' }]
              }
            }
          ]
        })
      });
      if (branchAuto.resp.status !== 201) {
        throw new Error(`Multi-step branch automation failed creation: ${JSON.stringify(branchAuto.data)}`);
      }
      const runBranch = await api(`/automations/${branchAuto.data.data.id}/run`, {
        method: 'POST',
        token: tokenA1
      });
      if (runBranch.resp.status !== 202) throw new Error(`Branch run failed: ${runBranch.resp.status}`);

      const completedExec = await waitFor(async () => {
        const res = await api(`/executions/${runBranch.data.data.execution._id}`, { token: tokenA1 });
        return res.data?.data?.status === 'success' ? res.data.data : null;
      }, 10000, 200, 'multi-step branch execution completion');

      if (!completedExec.startedAt || !completedExec.actionResults?.length || !completedExec.actionResults[0].startedAt) {
        throw new Error(`Execution timeline timestamps missing: ${JSON.stringify(completedExec)}`);
      }
    });

    // 10. P0.4: Safe Index Verification (TTL & Unique Indexes Present Without Data Loss)
    await assertTest('P0.4: MongoDB TTL & unique indexes are initialized properly (ActivityObservation, TriggerEvent, RevokedToken, PairingCode)', async () => {
      const [obsIdx, trigIdx, revIdx, pairIdx] = await Promise.all([
        ActivityObservation.collection.indexes(),
        TriggerEvent.collection.indexes(),
        RevokedToken.collection.indexes(),
        PairingCode.collection.indexes()
      ]);
      const hasObsTtl = obsIdx.some((i) => i.key?.observedAt === 1 && i.expireAfterSeconds === 90 * 24 * 60 * 60);
      const hasTrigTtl = trigIdx.some((i) => i.key?.createdAt === 1 && i.expireAfterSeconds === 30 * 24 * 60 * 60);
      const hasRevTtl = revIdx.some((i) => i.key?.expiresAt === 1 && i.expireAfterSeconds === 0);
      const hasPairUnique = pairIdx.some((i) => i.key?.codeHash === 1 && i.unique === true);
      if (!hasObsTtl || !hasTrigTtl || !hasRevTtl || !hasPairUnique) {
        throw new Error(
          `Expected indexes missing: obs=${hasObsTtl}, trig=${hasTrigTtl}, rev=${hasRevTtl}, pair=${hasPairUnique}`
        );
      }
    });

    console.log(`\n=== P0/P1/P2/P3 Integrated E2E Results: ${passed} passed, ${failed} failed ===`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    socketA?.disconnect();
    socketB?.disconnect();
    await stopProc(agentProc);
    await stopProc(backendProc);
    if (mongoose.connection.readyState === 1) {
      if (createdUserIds.length > 0) {
        await Promise.all([
          Automation.deleteMany({ userId: { $in: createdUserIds } }),
          Activity.deleteMany({ userId: { $in: createdUserIds } }),
          Execution.deleteMany({ userId: { $in: createdUserIds } }),
          Notification.deleteMany({ userId: { $in: createdUserIds } }),
          Device.deleteMany({ userId: { $in: createdUserIds } }),
          AuditLog.deleteMany({ userId: { $in: createdUserIds } }),
          UserSettings.deleteMany({ userId: { $in: createdUserIds } }),
          RevokedToken.deleteMany({ userId: { $in: createdUserIds } }),
          PairingCode.deleteMany({ userId: { $in: createdUserIds } }),
          User.deleteMany({ _id: { $in: createdUserIds } })
        ]).catch(() => {});
      }
      await ContactMessage.deleteMany({ subject: 'TriggerX Live Demo Inquiry' }).catch(() => {});
      await mongoose.disconnect();
    }
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
