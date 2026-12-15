import dotenv from 'dotenv';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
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

dotenv.config({ path: new URL('.env', import.meta.url) });

const BACKEND_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(BACKEND_DIR, '..');
const AGENT_DIR = path.join(PROJECT_DIR, 'desktop-agent');
const PORT = process.env.PORT || 5001;
const BASE_URL = `http://localhost:${PORT}/api`;

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const email = `win-agent-${suffix}@example.com`;
const password = 'TriggerX-WinAgent!2026';
const deviceId = `win-e2e-${suffix}`;
const agentPort = 5077;
const stateDir = path.join(os.tmpdir(), `triggerx-win-e2e-${suffix}`);

let passed = 0;
let failed = 0;

async function assertStep(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name} -> ${err.message}`);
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

async function waitFor(fn, timeoutMs = 20000, intervalMs = 400, label = 'condition') {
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
  proc.stderr.on('data', (d) => process.stderr.write(`[Backend ERR] ${d}`));
  return proc;
}

function startAgentProcess(agentToken) {
  const proc = spawn(process.execPath, ['src/index.js'], {
    cwd: AGENT_DIR,
    stdio: 'pipe',
    env: {
      ...process.env,
      TRIGGERX_DEVICE_ID: deviceId,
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

async function run() {
  console.log('=== TriggerX Real Windows OS Agent 13-Step Integration Test ===\n');
  fs.mkdirSync(stateDir, { recursive: true });
  await mongoose.connect(process.env.MONGODB_URI);

  // Local TCP port for wait_for_port action verification
  const tcpServer = net.createServer((s) => s.end());
  await new Promise((r) => tcpServer.listen(0, '127.0.0.1', r));
  const localPort = tcpServer.address().port;

  let backendProc = null;
  let agentProc = null;
  let spawnedNotepad = null;
  let userId = null;
  let cookie = '';
  let agentToken = '';

  try {
    // Steps 1 & 2: MongoDB is up, start Backend
    backendProc = startBackendProcess();
    await waitFor(async () => {
      const r = await fetch(`${BASE_URL}/health`);
      return r.ok;
    }, 20000, 300, 'backend /api/health');
    console.log('INFO: Backend healthy on http://localhost:' + PORT);

    // Step 3: Sign up user, register and pair device
    await assertStep('Step 3: Register user & pair Windows device', async () => {
      const signup = await api('/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Windows Agent Tester',
          email,
          password,
          confirmPassword: password
        })
      });
      if (signup.resp.status !== 201) throw new Error(`Signup failed: ${JSON.stringify(signup.data)}`);
      cookie = signup.resp.headers.getSetCookie()[0].split(';', 1)[0];
      userId = signup.data.data.user.id;

      const reg = await api('/devices/register', {
        cookie,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId, name: 'Windows Live E2E Host', platform: 'win32' })
      });
      if (reg.resp.status !== 201 || !reg.data.data.agentToken) {
        throw new Error(`Device pairing failed: ${JSON.stringify(reg.data)}`);
      }
      agentToken = reg.data.data.agentToken;
    });

    // Create automations for real Windows app open/close and VS Code detection
    let openAutoId = '';
    let closeAutoId = '';
    await assertStep('Setup automations for real Windows app open/close & VS Code detection', async () => {
      const a1 = await api('/automations', {
        cookie,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Notepad Open Workflow ${suffix}`,
          category: 'Engineering',
          enabled: true,
          trigger: { type: 'application_opened', configuration: { appName: 'Notepad' } },
          actions: [
            { type: 'wait_for_port', target: `127.0.0.1:${localPort}`, label: 'Verify local service port' },
            { type: 'show_notification', target: 'Notepad workspace initialized', label: 'TriggerX Agent' }
          ]
        })
      });
      if (a1.resp.status !== 201) throw new Error(`Create open automation failed: ${JSON.stringify(a1.data)}`);
      openAutoId = a1.data.data.id;

      const a2 = await api('/automations', {
        cookie,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Notepad Close Workflow ${suffix}`,
          category: 'System',
          enabled: true,
          trigger: { type: 'application_closed', configuration: { appName: 'Notepad' } },
          actions: [
            { type: 'show_notification', target: 'Notepad session closed cleanly', label: 'TriggerX Agent' }
          ]
        })
      });
      if (a2.resp.status !== 201) throw new Error(`Create close automation failed: ${JSON.stringify(a2.data)}`);
      closeAutoId = a2.data.data.id;
    });

    // Steps 4 & 5: Start real desktop-agent & verify device becomes online + telemetry populated
    await assertStep('Steps 4 & 5: Start OS agent and verify online status, heartbeat & app discovery', async () => {
      agentProc = startAgentProcess(agentToken);

      const agentStatus = await waitFor(async () => {
        const res = await fetch(`http://127.0.0.1:${agentPort}/status`).then((r) => r.json());
        return res.data?.connectedToBackend ? res.data : null;
      }, 20000, 400, 'desktop agent connection');

      if (!agentStatus.discoveredApps?.['VS Code']) {
        throw new Error(`VS Code was not auto-discovered on Windows host: ${JSON.stringify(agentStatus.discoveredApps)}`);
      }

      const onlineDev = await waitFor(async () => {
        const { data } = await api('/devices', { cookie });
        const dev = data?.data?.find((d) => d.deviceId === deviceId);
        return dev && dev.status === 'online' && dev.capabilities?.processMonitor ? dev : null;
      }, 15000, 400, 'device online in backend');

      if (!onlineDev.telemetry || typeof onlineDev.telemetry.networkOnline !== 'boolean') {
        throw new Error(`Device telemetry missing: ${JSON.stringify(onlineDev)}`);
      }
    });

    // Steps 6-11: Launch real Windows app (Notepad.exe), detect open, trigger workflow, execute real actions, verify dashboard history
    await assertStep('Steps 6-11: Detect real Windows app launch, execute workflow, and persist dashboard history', async () => {
      // Wait one poll cycle so baseline previousApps is established before launching Notepad
      await new Promise((r) => setTimeout(r, 4000));

      spawnedNotepad = spawn('C:\\WINDOWS\\System32\\notepad.exe', [], { detached: true, stdio: 'ignore' });
      spawnedNotepad.unref();

      const actRecord = await waitFor(async () => {
        const { data } = await api('/activity?limit=20', { cookie });
        return data?.data?.find((a) => a.automationId === openAutoId && a.status === 'success');
      }, 25000, 500, 'application_opened activity record');

      if (!actRecord.triggerSource?.includes('application_opened') || !actRecord.triggerSource?.includes('Notepad')) {
        throw new Error(`Unexpected triggerSource: ${actRecord.triggerSource}`);
      }

      // Close Notepad and verify application_closed triggers as well
      const killer = spawn('taskkill.exe', ['/IM', 'Notepad.exe', '/F'], { stdio: 'ignore' });
      await new Promise((r) => killer.on('exit', r));
      spawnedNotepad = null;

      const closeAct = await waitFor(async () => {
        const { data } = await api('/activity?limit=20', { cookie });
        return data?.data?.find((a) => a.automationId === closeAutoId && a.status === 'success');
      }, 25000, 500, 'application_closed activity record');

      if (!closeAct) throw new Error('application_closed did not record activity');
    });

    // Step 12: Verify background execution without any dashboard open & backend interruption reconnection
    await assertStep('Step 12: Agent survives backend restart and automatically reconnects', async () => {
      backendProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 1500));

      const downStatus = await fetch(`http://127.0.0.1:${agentPort}/status`).then((r) => r.json());
      if (downStatus.data.connectedToBackend !== false) {
        throw new Error('Agent still reported connectedToBackend=true while backend was stopped');
      }

      backendProc = startBackendProcess();
      await waitFor(async () => {
        const r = await fetch(`${BASE_URL}/health`);
        return r.ok;
      }, 20000, 300, 'restarted backend');

      await waitFor(async () => {
        const st = await fetch(`http://127.0.0.1:${agentPort}/status`).then((r) => r.json());
        return st.data?.connectedToBackend ? st.data : null;
      }, 25000, 500, 'agent automatic reconnection');

      const devOnlineAgain = await waitFor(async () => {
        const { data } = await api('/devices', { cookie });
        const dev = data?.data?.find((d) => d.deviceId === deviceId);
        return dev?.status === 'online' ? dev : null;
      }, 15000, 400, 'device online after backend restart');
      if (!devOnlineAgain) throw new Error('Device did not return online after backend restart');
    });

    // Step 13: Graceful agent restart & persistence + structured log file check
    await assertStep('Step 13: Restart agent gracefully and verify persistence + structured logs', async () => {
      const unsignedResp = await fetch(`http://127.0.0.1:${agentPort}/shutdown`, { method: 'POST' });
      if (unsignedResp.status !== 401) {
        throw new Error(`Expected 401 on unsigned IPC /shutdown, got ${unsignedResp.status}`);
      }

      const ipcSecret = fs.readFileSync(path.join(stateDir, 'ipc.secret'), 'utf8').trim();
      const ts = String(Date.now());
      const nonce = randomBytes(12).toString('hex');
      const sig = createHmac('sha256', ipcSecret)
        .update(`${ts}.${nonce}.POST./shutdown.`)
        .digest('hex');

      await fetch(`http://127.0.0.1:${agentPort}/shutdown`, {
        method: 'POST',
        headers: {
          'X-TriggerX-IPC-Timestamp': ts,
          'X-TriggerX-IPC-Nonce': nonce,
          'X-TriggerX-IPC-Signature': sig
        }
      });
      await new Promise((r) => setTimeout(r, 1500));

      // Confirm backend sees device offline after graceful disconnect
      const offlineDev = await waitFor(async () => {
        const { data } = await api('/devices', { cookie });
        const dev = data?.data?.find((d) => d.deviceId === deviceId);
        return dev?.status === 'offline' ? dev : null;
      }, 10000, 300, 'device offline after graceful shutdown');
      if (!offlineDev) throw new Error('Device did not transition offline on graceful shutdown');

      // Restart agent (with same credentials & persisted state dir)
      agentProc = startAgentProcess(agentToken);
      await waitFor(async () => {
        const st = await fetch(`http://127.0.0.1:${agentPort}/status`).then((r) => r.json());
        return st.data?.connectedToBackend ? st.data : null;
      }, 20000, 400, 'restarted agent reconnect');

      const logPath = path.join(stateDir, 'logs', 'agent.log');
      if (!fs.existsSync(logPath)) throw new Error(`Structured log file missing at ${logPath}`);
      const logContent = fs.readFileSync(logPath, 'utf8');
      if (!logContent.includes('Connected to TriggerX Realtime Server') || !logContent.includes('Shutting down TriggerX Desktop Agent gracefully')) {
        throw new Error('Structured log file missing expected lifecycle entries');
      }
    });
  } finally {
    if (spawnedNotepad) {
      try { spawnedNotepad.kill(); } catch {}
    }
    if (agentProc) {
      try { agentProc.kill('SIGTERM'); } catch {}
    }
    if (backendProc) {
      try { backendProc.kill('SIGTERM'); } catch {}
    }
    tcpServer.close();
    await new Promise((r) => setTimeout(r, 800));
    fs.rmSync(stateDir, { recursive: true, force: true });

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

  console.log(`\n=== Windows OS Agent E2E Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

run().catch(async (err) => {
  console.error('Fatal error in test_windows_agent_e2e:', err);
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  process.exitCode = 1;
});
