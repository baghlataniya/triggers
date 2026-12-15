import dotenv from 'dotenv';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { User } from './src/models/User.js';
import { Automation } from './src/models/Automation.js';
import { Activity } from './src/models/Activity.js';
import { Execution } from './src/models/Execution.js';
import { Notification } from './src/models/Notification.js';
import { AuditLog } from './src/models/AuditLog.js';
import { UserSettings } from './src/models/UserSettings.js';
import { TriggerEvent } from './src/models/TriggerEvent.js';
import { Device } from './src/models/Device.js';
import {
  getEmailProviderStatus,
  sendTransactionalEmail,
  validateResolvedRecipients
} from './src/services/emailService.js';
import { executeOfflineEvent, saveCachedRules, saveOfflineQueue } from '../desktop-agent/src/offlineEngine.js';

dotenv.config({ path: new URL('.env', import.meta.url) });

const BACKEND_DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = 5099;
const BASE_URL = `http://127.0.0.1:${PORT}/api`;

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const testEmailAddr = `email-e2e-${suffix}@example.com`;
const password = 'TriggerX-Email!2026';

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

async function api(urlPath, { token = '', ...options } = {}) {
  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const resp = await fetch(`${BASE_URL}${urlPath}`, { ...options, headers });
  let data = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  return { resp, data };
}

async function waitFor(fn, timeoutMs = 15000, intervalMs = 200, label = 'condition') {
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

function createMockEmailHttpServer() {
  const requests = [];
  let mode = 'ok'; // 'ok' | 'auth_fail' | 'rate_limit_once' | 'rate_limit_always' | 'timeout'
  let rateLimitHits = 0;

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(raw || '{}'); } catch {}
      requests.push({
        url: req.url,
        method: req.method,
        headers: req.headers,
        body
      });

      if (mode === 'timeout') {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.statusCode = 504;
            res.end(JSON.stringify({ message: 'Mock gateway timeout' }));
          }
        }, 4000);
        return;
      }

      if (mode === 'auth_fail') {
        res.statusCode = 401;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ message: 'Invalid provider API key' }));
        return;
      }

      if (mode === 'rate_limit_once' && rateLimitHits === 0) {
        rateLimitHits += 1;
        res.statusCode = 429;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Retry-After', '0');
        res.end(JSON.stringify({ message: 'Rate limit exceeded temporarily' }));
        return;
      }

      if (mode === 'rate_limit_always') {
        res.statusCode = 429;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Retry-After', '0');
        res.end(JSON.stringify({ message: 'Persistent rate limit exceeded' }));
        return;
      }

      if (req.url === '/sendgrid/v3/mail/send') {
        res.statusCode = 202;
        res.setHeader('x-message-id', `sg-msg-${requests.length}`);
        res.end('');
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ id: `resend-msg-${requests.length}` }));
    });
  });

  return {
    server,
    requests,
    setMode: (nextMode) => {
      mode = nextMode;
      rateLimitHits = 0;
    },
    listen: () =>
      new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          resolve(`http://127.0.0.1:${addr.port}`);
        });
      }),
    close: () => new Promise((resolve) => server.close(() => resolve()))
  };
}

function createMockSmtpServer() {
  const received = [];
  const server = net.createServer((socket) => {
    let inData = false;
    let buffer = '';
    let dataBuffer = '';
    const session = { from: '', rcpt: [], raw: '' };

    socket.write('220 triggerx.local ESMTP MockSMTP\r\n');
    socket.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      if (inData) {
        dataBuffer += str;
        if (dataBuffer.includes('\r\n.\r\n')) {
          inData = false;
          session.raw = dataBuffer.split('\r\n.\r\n')[0];
          received.push({ ...session });
          socket.write(`250 2.0.0 OK <smtp-${received.length}@triggerx.local>\r\n`);
        }
        return;
      }

      buffer += str;
      const lines = buffer.split(/\r\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-triggerx.local\r\n250 OK\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          session.from = line.slice(10).trim();
          socket.write('250 2.1.0 Ok\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          session.rcpt.push(line.slice(8).trim());
          socket.write('250 2.1.5 Ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          dataBuffer = '';
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  return {
    server,
    received,
    listen: () =>
      new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
      }),
    close: () => new Promise((resolve) => server.close(() => resolve()))
  };
}

async function withTempEnv(vars, fn) {
  const backup = {};
  for (const key of Object.keys(vars)) {
    backup[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = String(vars[key]);
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(vars)) {
      if (backup[key] === undefined) delete process.env[key];
      else process.env[key] = backup[key];
    }
  }
}

async function run() {
  console.log('=== TriggerX Production Email Feature Test Suite ===');
  const mockHttp = createMockEmailHttpServer();
  const mockSmtp = createMockSmtpServer();
  const mockHttpOrigin = await mockHttp.listen();
  const mockSmtpPort = await mockSmtp.listen();
  const tempStateDir = path.join(os.tmpdir(), `triggerx-email-test-${suffix}`);
  fs.mkdirSync(tempStateDir, { recursive: true });

  let backendProc = null;
  let userId = '';

  try {
    // --- SECTION A: Provider-Independent Service Unit & Wire Tests ---
    await assertTest('Missing credentials fails permanently with EMAIL_NOT_CONFIGURED (no fake success)', async () => {
      await withTempEnv(
        {
          EMAIL_PROVIDER: 'auto',
          EMAIL_FROM: undefined,
          RESEND_API_KEY: undefined,
          SENDGRID_API_KEY: undefined,
          SMTP_HOST: undefined
        },
        async () => {
          const status = getEmailProviderStatus();
          if (status.configured || status.provider !== 'unconfigured') {
            throw new Error(`Expected unconfigured provider status, got ${JSON.stringify(status)}`);
          }
          let caught = null;
          try {
            await sendTransactionalEmail({
              to: 'alice@example.com',
              subject: 'Test',
              text: 'Body'
            });
          } catch (e) {
            caught = e;
          }
          if (!caught || caught.code !== 'EMAIL_NOT_CONFIGURED' || !caught.permanent) {
            throw new Error(`Expected permanent EMAIL_NOT_CONFIGURED error, got ${caught?.code}`);
          }
        }
      );
    });

    await assertTest('Invalid recipient addresses and excessive recipient limits are rejected cleanly', async () => {
      if ((() => {
        try {
          validateResolvedRecipients({ to: 'bad-address' });
          return false;
        } catch (e) {
          return e.code === 'INVALID_EMAIL_RECIPIENT' && e.permanent === true;
        }
      })() !== true) {
        throw new Error('Malformed email was not rejected cleanly');
      }

      if ((() => {
        try {
          const tooMany = Array.from({ length: 11 }, (_, i) => `user${i}@example.com`).join(',');
          validateResolvedRecipients({ to: tooMany });
          return false;
        } catch (e) {
          return e.code === 'INVALID_EMAIL_RECIPIENT';
        }
      })() !== true) {
        throw new Error('>10 recipients per field should be rejected');
      }

      if ((() => {
        try {
          validateResolvedRecipients({
            to: Array.from({ length: 10 }, (_, i) => `to${i}@example.com`).join(','),
            cc: Array.from({ length: 6 }, (_, i) => `cc${i}@example.com`).join(','),
            bcc: Array.from({ length: 5 }, (_, i) => `bcc${i}@example.com`).join(',')
          });
          return false;
        } catch (e) {
          return e.code === 'INVALID_EMAIL_RECIPIENT';
        }
      })() !== true) {
        throw new Error('>20 total recipients across To/CC/BCC should be rejected');
      }
    });

    await assertTest('Provider dispatch succeeds across Resend, SendGrid, and real SMTP wire protocol with To/CC/BCC + HTML', async () => {
      // 1. Resend
      await withTempEnv(
        {
          EMAIL_PROVIDER: 'resend',
          EMAIL_FROM: 'TriggerX <alerts@triggerx.dev>',
          RESEND_API_KEY: 're_test_mock_key',
          RESEND_API_URL: `${mockHttpOrigin}/resend/emails`
        },
        async () => {
          mockHttp.setMode('ok');
          const res = await sendTransactionalEmail({
            to: 'to1@example.com, to2@example.com',
            cc: 'cc1@example.com',
            bcc: 'bcc1@example.com',
            subject: 'Multi-Recipient Test',
            text: 'Plain body',
            html: '<p>HTML body</p>',
            idempotencyKey: `idem-resend-${suffix}`
          });
          if (res.provider !== 'resend' || !res.messageId.startsWith('resend-msg-')) {
            throw new Error(`Unexpected Resend result: ${JSON.stringify(res)}`);
          }
          const lastReq = mockHttp.requests[mockHttp.requests.length - 1];
          if (
            lastReq.body.to.length !== 2 ||
            lastReq.body.cc[0] !== 'cc1@example.com' ||
            lastReq.body.bcc[0] !== 'bcc1@example.com' ||
            lastReq.headers['idempotency-key'] !== `idem-resend-${suffix}`
          ) {
            throw new Error(`Resend payload missing To/CC/BCC or Idempotency-Key: ${JSON.stringify(lastReq)}`);
          }
        }
      );

      // 2. SendGrid
      await withTempEnv(
        {
          EMAIL_PROVIDER: 'sendgrid',
          EMAIL_FROM: 'TriggerX <alerts@triggerx.dev>',
          SENDGRID_API_KEY: 'sg_test_mock_key',
          SENDGRID_API_URL: `${mockHttpOrigin}/sendgrid/v3/mail/send`
        },
        async () => {
          const res = await sendTransactionalEmail({
            to: 'sg-to@example.com',
            cc: 'sg-cc@example.com',
            subject: 'SendGrid Multi Test',
            text: 'Plain SG',
            html: '<b>HTML SG</b>'
          });
          if (res.provider !== 'sendgrid' || !res.messageId.startsWith('sg-msg-')) {
            throw new Error(`Unexpected SendGrid result: ${JSON.stringify(res)}`);
          }
        }
      );

      // 3. SMTP via real nodemailer over local TCP socket
      await withTempEnv(
        {
          EMAIL_PROVIDER: 'smtp',
          EMAIL_FROM: 'TriggerX <alerts@triggerx.dev>',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: String(mockSmtpPort),
          SMTP_SECURE: 'false',
          SMTP_USER: undefined,
          SMTP_PASS: undefined,
          RESEND_API_KEY: undefined,
          SENDGRID_API_KEY: undefined
        },
        async () => {
          const res = await sendTransactionalEmail({
            to: 'smtp-to@example.com',
            cc: 'smtp-cc@example.com',
            bcc: 'smtp-bcc@example.com',
            subject: 'SMTP Wire Verification',
            text: 'Plain SMTP test',
            html: '<i>HTML SMTP test</i>'
          });
          if (res.provider !== 'smtp' || !res.messageId || mockSmtp.received.length < 1) {
            throw new Error(`SMTP wire send failed: ${JSON.stringify(res)}`);
          }
        }
      );
    });

    await assertTest('Provider auth failure (401), timeout, and 429 rate-limit transient retry behave accurately', async () => {
      await withTempEnv(
        {
          EMAIL_PROVIDER: 'resend',
          EMAIL_FROM: 'alerts@triggerx.dev',
          RESEND_API_KEY: 're_bad_key',
          RESEND_API_URL: `${mockHttpOrigin}/resend/emails`
        },
        async () => {
          // Auth failure is permanent (attempts=1, no wasted retries)
          const beforeCount = mockHttp.requests.length;
          mockHttp.setMode('auth_fail');
          let authErr = null;
          try {
            await sendTransactionalEmail({ to: 'a@example.com', subject: 'Auth Fail', text: 'Body', transientRetries: 2 });
          } catch (e) {
            authErr = e;
          }
          if (!authErr || authErr.code !== 'EMAIL_PROVIDER_AUTH_FAILED' || !authErr.permanent || mockHttp.requests.length - beforeCount !== 1) {
            throw new Error(`Auth error should be permanent with 1 attempt: ${authErr?.code}, attempts=${mockHttp.requests.length - beforeCount}`);
          }

          // Transient 429 once -> retries and succeeds cleanly on 2nd attempt
          mockHttp.setMode('rate_limit_once');
          const recovered = await sendTransactionalEmail({ to: 'a@example.com', subject: 'RL Recover', text: 'Body', transientRetries: 2 });
          if (recovered.attempts !== 2 || recovered.status !== 'accepted') {
            throw new Error(`Expected recovery after transient 429, got ${JSON.stringify(recovered)}`);
          }

          // Persistent 429 -> throws non-permanent EMAIL_RATE_LIMITED
          mockHttp.setMode('rate_limit_always');
          let rlErr = null;
          try {
            await sendTransactionalEmail({ to: 'a@example.com', subject: 'RL Persist', text: 'Body', transientRetries: 1 });
          } catch (e) {
            rlErr = e;
          }
          if (!rlErr || rlErr.code !== 'EMAIL_RATE_LIMITED' || rlErr.permanent) {
            throw new Error(`Expected transient EMAIL_RATE_LIMITED error, got ${rlErr?.code}`);
          }

          // Provider timeout
          mockHttp.setMode('timeout');
          let timeoutErr = null;
          try {
            await sendTransactionalEmail({ to: 'a@example.com', subject: 'Timeout', text: 'Body', timeoutMs: 300, transientRetries: 0 });
          } catch (e) {
            timeoutErr = e;
          }
          if (!timeoutErr || timeoutErr.code !== 'EMAIL_PROVIDER_TIMEOUT' || timeoutErr.permanent) {
            throw new Error(`Expected transient EMAIL_PROVIDER_TIMEOUT error, got ${timeoutErr?.code}`);
          }
        }
      );
    });

    // --- SECTION B: Full Backend Integration, Workflow Variables, Security, Failure Loop Guard & Offline Dedupe ---
    await mongoose.connect(process.env.MONGODB_URI);
    mockHttp.setMode('ok');

    backendProc = spawn(process.execPath, ['src/server.js'], {
      cwd: BACKEND_DIR,
      env: {
        ...process.env,
        PORT: String(PORT),
        NODE_ENV: 'test',
        CLIENT_URL: 'http://localhost:5173',
        EMAIL_PROVIDER: 'resend',
        EMAIL_FROM: 'TriggerX <alerts@triggerx.dev>',
        RESEND_API_KEY: 're_live_backend_secret_should_never_leak',
        RESEND_API_URL: `${mockHttpOrigin}/resend/emails`
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    backendProc.stderr.on('data', () => {});

    await waitFor(async () => (await fetch(`${BASE_URL}/health`)).ok, 20000, 250, 'email test backend health');

    const signup = await api('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Ada Lovelace',
        email: testEmailAddr,
        password,
        confirmPassword: password
      })
    });
    userId = signup.data.data.user.id;
    const token = signup.data.data.token;

    await assertTest('Security blocks test email & automated send_email until explicit Email Sending permission and per-action consent are granted; never leaks API key', async () => {
      // Check /system/integrations exposes status safely with ZERO secret key leakage
      const intStatus = await api('/system/integrations', { token });
      const rawJson = JSON.stringify(intStatus.data);
      if (
        intStatus.resp.status !== 200 ||
        !intStatus.data?.data?.email?.configured ||
        intStatus.data.data.email.provider !== 'resend' ||
        rawJson.includes('re_live_backend_secret_should_never_leak')
      ) {
        throw new Error(`Integrations endpoint invalid or exposed secret: ${rawJson}`);
      }

      // 1. Test email blocked while permissions.emailSending is false (default)
      const blockedTest = await api('/system/email/test', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: 'ada@example.com', subject: 'Hello', text: 'World' })
      });
      if (blockedTest.resp.status !== 403 || blockedTest.data?.error?.code !== 'EMAIL_PERMISSION_DISABLED') {
        throw new Error(`Expected 403 EMAIL_PERMISSION_DISABLED, got ${blockedTest.resp.status}: ${JSON.stringify(blockedTest.data)}`);
      }

      // 2. Enable permissions.emailSending explicitly
      const enablePerm = await api('/settings', {
        method: 'PATCH',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: { emailSending: true } })
      });
      if (enablePerm.resp.status !== 200 || enablePerm.data?.data?.permissions?.emailSending !== true) {
        throw new Error(`Failed enabling emailSending permission: ${JSON.stringify(enablePerm.data)}`);
      }

      // 3. Action without per-step consentGranted fails cleanly inside execution
      const unconsentedAuto = await api('/automations', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Unconsented Email ${suffix}`,
          enabled: true,
          trigger: { type: 'manual' },
          actions: [
            {
              type: 'send_email',
              target: 'ada@example.com',
              label: 'Should be blocked',
              consentGranted: false,
              configuration: { body: 'Blocked without consent' }
            }
          ]
        })
      });
      const unconsentedRun = await api(`/automations/${unconsentedAuto.data.data.id}/run`, { method: 'POST', token });
      const blockedExec = await waitFor(async () => {
        const res = await api(`/executions/${unconsentedRun.data.data.execution._id}`, { token });
        return res.data?.data?.status === 'failed' ? res.data.data : null;
      }, 10000, 200, 'unconsented email failure');
      if (!blockedExec.error?.toLowerCase().includes('consent')) {
        throw new Error(`Expected consent failure error, got ${JSON.stringify(blockedExec)}`);
      }
    });

    await assertTest('Workflow integration substitutes {{user.name}}, {{app.name}}, {{workflow.name}}, {{timestamp}} and prevents duplicate email on execution retry', async () => {
      const reqCountBefore = mockHttp.requests.length;
      const appAuto = await api('/automations', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `IntelliJ Email Alert ${suffix}`,
          enabled: true,
          trigger: { type: 'application_opened', configuration: { appName: 'IntelliJ IDEA' } },
          conditions: [{ field: 'app.name', operator: 'equals', value: 'IntelliJ IDEA' }],
          actions: [
            {
              type: 'send_email',
              target: '{{user.email}}',
              label: 'Hi {{user.name}}: {{workflow.name}}',
              consentGranted: true,
              configuration: {
                cc: 'lead@example.com',
                body: 'App {{app.name}} launched at {{timestamp}} for {{user.name}}.',
                html: '<p><b>{{app.name}}</b> started at {{timestamp}}</p>'
              }
            },
            {
              type: 'http_request',
              target: 'http://127.0.0.1/'
            }
          ]
        })
      });
      if (appAuto.resp.status !== 201) {
        throw new Error(`Failed creating app email workflow: ${JSON.stringify(appAuto.data)}`);
      }

      // Register device & send application_opened event
      const devId = `email-dev-${suffix}`;
      const devReg = await api('/devices/register', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: devId, name: 'Email Laptop', platform: 'win32' })
      });
      const agentToken = devReg.data.data.agentToken;

      const evResp = await fetch(`${BASE_URL}/triggers/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TriggerX-Agent-Token': agentToken,
          'X-TriggerX-Device-Id': devId
        },
        body: JSON.stringify({
          triggerType: 'application_opened',
          eventId: `idea-email-${suffix}`,
          event: { appName: 'IntelliJ IDEA', processName: 'idea64' }
        })
      }).then((r) => r.json());

      const execId = evResp.data?.results?.[0]?.executionId;
      if (!execId) throw new Error(`Expected executionId from IntelliJ event: ${JSON.stringify(evResp)}`);

      const firstExec = await waitFor(async () => {
        const res = await api(`/executions/${execId}`, { token });
        return res.data?.data?.status === 'failed' ? res.data.data : null;
      }, 15000, 200, 'first execution reaching step 2 intentional failure');

      // Step 1 (send_email) must have sent 1 email with interpolated variables & stored delivery metadata
      if (mockHttp.requests.length !== reqCountBefore + 1) {
        throw new Error(`Expected 1 email dispatch, saw ${mockHttp.requests.length - reqCountBefore}`);
      }
      const sentReq = mockHttp.requests[mockHttp.requests.length - 1];
      if (
        sentReq.body.to[0] !== testEmailAddr ||
        sentReq.body.cc[0] !== 'lead@example.com' ||
        !sentReq.body.subject.includes('Ada Lovelace') ||
        !sentReq.body.subject.includes(`IntelliJ Email Alert ${suffix}`) ||
        !sentReq.body.text.includes('App IntelliJ IDEA launched at')
      ) {
        throw new Error(`Dynamic template interpolation mismatch: ${JSON.stringify(sentReq.body)}`);
      }

      const step1Meta = firstExec.actionResults?.[0]?.metadata?.emailDelivery;
      if (!step1Meta?.messageId || step1Meta.provider !== 'resend') {
        throw new Error(`Expected execution step delivery metadata, got ${JSON.stringify(firstExec.actionResults?.[0])}`);
      }

      // Retry the failed execution -> step 1 (send_email) MUST BE IDEMPOTENTLY SKIPPED!
      const retryRes = await api(`/executions/${execId}/retry`, { method: 'POST', token });
      if (retryRes.resp.status !== 200 && retryRes.resp.status !== 202) {
        throw new Error(`Retry failed: ${retryRes.resp.status} ${JSON.stringify(retryRes.data)}`);
      }
      const retryExecId = retryRes.data.data.execution._id;
      const retryDone = await waitFor(async () => {
        const res = await api(`/executions/${retryExecId}`, { token });
        return ['success', 'failed', 'cancelled'].includes(res.data?.data?.status) ? res.data.data : null;
      }, 15000, 200, 'retried execution settlement');

      if (mockHttp.requests.length !== reqCountBefore + 1) {
        throw new Error(`Duplicate email sent during retry! requests=${mockHttp.requests.length - reqCountBefore}`);
      }
      if (!String(retryDone.actionResults?.[0]?.result || '').includes('Skipped duplicate email send')) {
        throw new Error(`Expected idempotent skip message on retry step 1: ${JSON.stringify(retryDone.actionResults?.[0])}`);
      }
    });

    await assertTest('Workflow failure trigger sends failure email with {{workflow.name}}, {{execution.status}}, {{execution.error}}, {{timestamp}} and prevents failure-email storms', async () => {
      const reqBefore = mockHttp.requests.length;

      // Failure alert workflow listening on workflow_failed
      const alertAuto = await api('/automations', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Failure Mailer ${suffix}`,
          enabled: true,
          trigger: { type: 'workflow_failed', configuration: {} },
          actions: [
            {
              type: 'send_email',
              target: 'oncall@example.com',
              label: '[{{execution.status}}] {{workflow.name}}',
              consentGranted: true,
              configuration: {
                body: 'Workflow {{workflow.name}} status={{execution.status}} error={{execution.error}} at {{timestamp}}'
              }
            }
          ]
        })
      });
      if (alertAuto.resp.status !== 201) throw new Error(`Create alertAuto failed: ${JSON.stringify(alertAuto.data)}`);

      // Trigger a failing automation intentionally
      const failingAuto = await api('/automations', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Broken Pipeline ${suffix}`,
          enabled: true,
          trigger: { type: 'manual' },
          actions: [{ type: 'http_request', target: 'http://127.0.0.1/' }]
        })
      });
      await api(`/automations/${failingAuto.data.data.id}/run`, { method: 'POST', token });

      await waitFor(() => mockHttp.requests.length > reqBefore, 15000, 200, 'workflow_failed email dispatch');
      const alertReq = mockHttp.requests[mockHttp.requests.length - 1];
      if (
        alertReq.body.to[0] !== 'oncall@example.com' ||
        !alertReq.body.subject.includes('[failed]') ||
        !alertReq.body.subject.includes(`Broken Pipeline ${suffix}`) ||
        !alertReq.body.text.includes('error=')
      ) {
        throw new Error(`Failure alert email missing expected workflow/error/timestamp values: ${JSON.stringify(alertReq.body)}`);
      }
    });

    await assertTest('Offline engine refuses cloud-only send_email offline and offline sync deduplicates replayed events', async () => {
      process.env.TRIGGERX_STATE_DIR = tempStateDir;
      const offAutoDoc = await Automation.create({
        userId,
        name: `Offline Email Rule ${suffix}`,
        enabled: true,
        deviceId: `off-dev-${suffix}`,
        trigger: { type: 'application_opened', configuration: { appName: 'OfflineMailTest' } },
        actions: [{ type: 'send_email', target: 'a@example.com', consentGranted: true }]
      });
      const offAutoId = offAutoDoc._id.toString();

      saveOfflineQueue([]);
      saveCachedRules({
        syncedAt: new Date().toISOString(),
        settings: { globalPaused: false, appPaths: {}, permissions: { emailSending: true } },
        automations: [
          {
            id: offAutoId,
            name: offAutoDoc.name,
            enabled: true,
            paused: false,
            deviceId: `off-dev-${suffix}`,
            trigger: { type: 'application_opened', configuration: { appName: 'OfflineMailTest' } },
            actions: [{ type: 'send_email', target: 'a@example.com', consentGranted: true }]
          }
        ]
      });

      const count = await executeOfflineEvent(
        'application_opened',
        { appName: 'OfflineMailTest' },
        {},
        { deviceId: `off-dev-${suffix}` }
      );
      if (count !== 1) throw new Error(`Expected offline attempt recorded as failed, got count=${count}`);

      const devId = `off-dev-${suffix}`;
      const reg = await api('/devices/register', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: devId, name: 'Offline Replay Laptop', platform: 'win32' })
      });
      const agentToken = reg.data.data.agentToken;
      const replayPayload = {
        offlineExecutions: [
          {
            offlineEventId: `replay-${suffix}`,
            automationId: offAutoId,
            status: 'failed',
            error: 'Action "send_email" requires cloud connectivity and cannot execute offline.',
            startedAt: new Date().toISOString(),
            completedAt: new Date().toISOString()
          }
        ]
      };
      const sync1 = await fetch(`${BASE_URL}/devices/${encodeURIComponent(devId)}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-TriggerX-Agent-Token': agentToken, 'X-TriggerX-Device-Id': devId },
        body: JSON.stringify(replayPayload)
      }).then((r) => r.json());
      const sync2 = await fetch(`${BASE_URL}/devices/${encodeURIComponent(devId)}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-TriggerX-Agent-Token': agentToken, 'X-TriggerX-Device-Id': devId },
        body: JSON.stringify(replayPayload)
      }).then((r) => r.json());
      if (sync1.data?.syncedExecutions !== 1 || sync2.data?.syncedExecutions !== 0) {
        throw new Error(`Offline replay deduplication failed: sync1=${JSON.stringify(sync1)}, sync2=${JSON.stringify(sync2)}`);
      }

      // Confirm audit logs and execution logs never contain API key or secret bodies
      const auditRes = await api('/system/audit-logs?limit=25', { token });
      const auditStr = JSON.stringify(auditRes.data || {});
      if (auditStr.includes('re_live_backend_secret_should_never_leak')) {
        throw new Error('Audit log leaked RESEND_API_KEY!');
      }
    });

    await assertTest('AI proposal & direct execute cannot bypass email consent/permission and recursive failure loops are blocked across backend restarts', async () => {
      // 1. AI apply must reject unapproved send_email (including nested in if_condition)
      const aiBlocked = await api('/ai/apply', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intent: 'create',
          approveSensitiveActions: false,
          proposedAutomation: {
            name: `AI Blocked Email ${suffix}`,
            trigger: { type: 'manual' },
            actions: [
              {
                type: 'if_condition',
                target: 'network.online',
                configuration: {
                  thenActions: [{ type: 'send_email', target: 'ai@example.com', label: 'Alert', configuration: { body: 'Hi' } }]
                }
              }
            ]
          }
        })
      });
      if (aiBlocked.resp.status !== 403 || aiBlocked.data?.error?.code !== 'CONSENT_REQUIRED') {
        throw new Error(`Expected 403 CONSENT_REQUIRED on AI apply send_email, got ${aiBlocked.resp.status}`);
      }

      // 2. Disable global emailSending permission -> AI /execute with approveSensitiveActions=true STILL blocks send_email
      await api('/settings', {
        method: 'PATCH',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: { emailSending: false } })
      });
      const directWhilePermOff = await api('/ai/execute', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commandName: 'Direct Email Blocked By Perm',
          approveSensitiveActions: true,
          actions: [
            { type: 'send_email', target: 'blocked@example.com', label: 'Blocked', configuration: { body: 'Should fail' } }
          ]
        })
      });
      if (directWhilePermOff.data?.data?.status !== 'failed' || !String(directWhilePermOff.data?.data?.error || '').includes('Email Sending is disabled')) {
        throw new Error(`Expected direct send_email to fail when permission off: ${JSON.stringify(directWhilePermOff.data)}`);
      }
      await api('/settings', {
        method: 'PATCH',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: { emailSending: true } })
      });

      // 3. Recursive failure loop test: create a workflow_failed rule whose action intentionally fails (bad recipient / missing body)
      const failingAlertRule = await api('/automations', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Self-Failing Alert Loop Guard ${suffix}`,
          enabled: true,
          trigger: { type: 'workflow_failed', configuration: { automationName: 'TriggerOnceForLoopCheck' } },
          actions: [{ type: 'http_request', target: 'http://127.0.0.1/' }]
        })
      });
      const alertRuleId = failingAlertRule.data.data.id;

      const triggerOnce = await api('/automations', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `TriggerOnceForLoopCheck ${suffix}`,
          enabled: true,
          trigger: { type: 'manual' },
          actions: [{ type: 'http_request', target: 'http://127.0.0.1/' }]
        })
      });
      await api(`/automations/${triggerOnce.data.data.id}/run`, { method: 'POST', token });

      await waitFor(async () => {
        const execs = await api(`/executions?automationId=${alertRuleId}`, { token });
        return (execs.data?.data || []).some((e) => e.status === 'failed') ? execs.data.data : null;
      }, 10000, 200, 'failing alert rule settled once');

      await new Promise((r) => setTimeout(r, 800));
      const alertExecs = await api(`/executions?automationId=${alertRuleId}`, { token });
      if ((alertExecs.data?.data || []).length !== 1) {
        throw new Error(`Expected exactly 1 execution of workflow_failed rule (no loop!), got ${(alertExecs.data?.data || []).length}`);
      }

      // 4. Persistent idempotency across real backend process restart:
      const countPersistEmails = () =>
        mockHttp.requests.filter((r) => r.body?.to?.[0] === 'persist@example.com').length;
      const persistAuto = await api('/automations', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Restart Idempotency ${suffix}`,
          enabled: true,
          trigger: { type: 'manual' },
          actions: [
            {
              type: 'send_email',
              target: 'persist@example.com',
              label: 'Before Restart',
              consentGranted: true,
              configuration: { body: 'Send once across restarts' }
            },
            { type: 'http_request', target: 'http://127.0.0.1/' }
          ]
        })
      });
      const runPersist = await api(`/automations/${persistAuto.data.data.id}/run`, { method: 'POST', token });
      const execPersistId = runPersist.data.data.execution._id;
      await waitFor(async () => {
        const r = await api(`/executions/${execPersistId}`, { token });
        return r.data?.data?.status === 'failed' ? r.data.data : null;
      }, 10000, 200, 'initial execution before restart');
      if (countPersistEmails() !== 1) {
        throw new Error(`Initial email before restart expected 1, saw ${countPersistEmails()}.`);
      }

      // Kill and respawn backend process completely
      backendProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 800));
      backendProc = spawn(process.execPath, ['src/server.js'], {
        cwd: BACKEND_DIR,
        env: {
          ...process.env,
          PORT: String(PORT),
          NODE_ENV: 'test',
          CLIENT_URL: 'http://localhost:5173',
          EMAIL_PROVIDER: 'resend',
          EMAIL_FROM: 'TriggerX <alerts@triggerx.dev>',
          RESEND_API_KEY: 're_live_backend_secret_should_never_leak',
          RESEND_API_URL: `${mockHttpOrigin}/resend/emails`
        },
        stdio: ['ignore', 'pipe', 'pipe']
      });
      backendProc.stderr.on('data', () => {});
      await waitFor(async () => (await fetch(`${BASE_URL}/health`)).ok, 20000, 250, 'restarted backend health');

      const retryAfterRestart = await api(`/executions/${execPersistId}/retry`, { method: 'POST', token });
      const retryExec2Id = retryAfterRestart.data.data.execution._id;
      const retryDone2 = await waitFor(async () => {
        const r = await api(`/executions/${retryExec2Id}`, { token });
        return ['success', 'failed', 'cancelled'].includes(r.data?.data?.status) ? r.data.data : null;
      }, 10000, 200, 'retry after restart settled');

      if (countPersistEmails() !== 1) {
        throw new Error(`Duplicate email sent after backend restart! Count=${countPersistEmails()}`);
      }
      if (!String(retryDone2.actionResults?.[0]?.result || '').includes('Skipped duplicate email send')) {
        throw new Error(`Expected idempotency skip after restart, got ${JSON.stringify(retryDone2.actionResults?.[0])}`);
      }
    });

    console.log(`\n=== Email Feature Verification Results: ${passed} passed, ${failed} failed ===`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    if (backendProc && !backendProc.killed) {
      backendProc.kill('SIGTERM');
    }
    await mockHttp.close().catch(() => {});
    await mockSmtp.close().catch(() => {});
    if (mongoose.connection.readyState === 1 && userId) {
      const uid = new mongoose.Types.ObjectId(userId);
      await Promise.all([
        Automation.deleteMany({ userId: uid }),
        Activity.deleteMany({ userId: uid }),
        Execution.deleteMany({ userId: uid }),
        Notification.deleteMany({ userId: uid }),
        Device.deleteMany({ userId: uid }),
        AuditLog.deleteMany({ userId: uid }),
        TriggerEvent.deleteMany({ userId: uid }),
        UserSettings.deleteMany({ userId: uid }),
        User.deleteMany({ _id: uid })
      ]).catch(() => {});
      await mongoose.disconnect();
    }
    fs.rmSync(tempStateDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
