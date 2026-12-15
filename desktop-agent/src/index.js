import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { io } from 'socket.io-client';
import {
  getLockFilePath,
  getLogsDir,
  getStateDir,
  loadAgentConfig,
  loadOrCreateIpcSecret,
  saveAgentConfig
} from './config.js';
import { discoverApplicationCatalog, discoverInstalledApps, refreshApplicationCatalog } from './appRegistry.js';
import { OsMonitor } from './osMonitor.js';
import { executeOsActionDetailed, getFocusModeState, showNativeNotification } from './osActions.js';
import {
  executeOfflineEvent,
  loadCachedRules,
  loadOfflineQueue,
  saveCachedRules,
  saveOfflineQueue
} from './offlineEngine.js';
import { logger } from './logger.js';

const config = loadAgentConfig();
const ipcSecret = loadOrCreateIpcSecret();
const seenIpcNonces = new Map(); // nonce -> expiresAtMs
const monitor = new OsMonitor({
  pollIntervalMs: 3000,
  getWatchedBrowserTargets: () => {
    const cached = loadCachedRules();
    const targets = [];
    for (const aut of cached.automations || []) {
      if (!aut?.enabled || aut?.paused) continue;
      if (!['application_opened', 'application_focused'].includes(aut.trigger?.type)) continue;
      const appName = String(aut.trigger?.configuration?.appName || '').trim();
      if (appName && !['chrome', 'edge', 'firefox', 'brave'].includes(appName.toLowerCase())) {
        targets.push(appName);
      }
    }
    return [...new Set(targets)];
  }
});
let socket = null;
let localServer = null;
let heartbeatTimer = null;
let syncTimer = null;
let startupFallbackTimer = null;
let isConnectedToBackend = false;
let globalPaused = false;
let cachedSettings = loadCachedRules().settings || {};
let shuttingDown = false;
let lockAcquired = false;
const activeActionControllers = new Map();
const inFlightActionKeys = new Map(); // actionDedupeKey -> Promise<{ success, result, error, data }>
const recentActionOutcomes = new Map(); // actionDedupeKey -> { expiresAt, payload }
const recentDispatchedAppActions = new Map(); // normalizedTarget -> { automationId, executionId, expiresAt }

function buildActionDedupeKey(payload) {
  const { requestId, executionId, action } = payload || {};
  const actionType = action?.type || '';
  const actionTarget = String(action?.target || action?.configuration?.url || '').trim();
  const actionStep = action?.id || action?.order || '';
  if (executionId) {
    return `exec:${executionId}:${actionStep}:${actionType}:${actionTarget}`;
  }
  return `req:${requestId}`;
}

function getCachedActionOutcome(key) {
  const now = Date.now();
  for (const [k, v] of recentActionOutcomes.entries()) {
    if (v.expiresAt <= now) recentActionOutcomes.delete(k);
  }
  return recentActionOutcomes.get(key)?.payload || null;
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function acquireSingleInstanceLock() {
  const lockPath = getLockFilePath();
  if (fs.existsSync(lockPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      if (isProcessAlive(Number(existing?.pid))) {
        try {
          const probe = await fetch(`http://127.0.0.1:${config.localPort}/status`, {
            signal: AbortSignal.timeout(1000)
          });
          if (probe.ok) {
            logger.warn(`Another TriggerX Desktop Agent instance (PID ${existing.pid}) is already running on port ${config.localPort}. Exiting duplicate instance.`);
            return false;
          }
        } catch {
          logger.warn(`Lock held by active PID ${existing.pid}. Exiting duplicate instance.`);
          return false;
        }
      }
    } catch {
      // Stale or corrupt lockfile; reclaim
    }
  }
  fs.writeFileSync(
    lockPath,
    JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), port: config.localPort }),
    'utf8'
  );
  lockAcquired = true;
  return true;
}

function releaseSingleInstanceLock() {
  if (!lockAcquired) return;
  try {
    const lockPath = getLockFilePath();
    if (fs.existsSync(lockPath)) {
      const data = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      if (Number(data?.pid) === process.pid) {
        fs.unlinkSync(lockPath);
      }
    }
  } catch {
    // ignore
  }
  lockAcquired = false;
}

function getCapabilities() {
  return {
    processMonitor: process.platform === 'win32',
    foregroundWindow: process.platform === 'win32',
    battery: process.platform === 'win32',
    network: true,
    wifiSsid: process.platform === 'win32',
    idleDetection: process.platform === 'win32',
    nativeNotifications: process.platform === 'win32',
    dockerControl: true,
    focusMode: true,
    appLauncher: true,
    shellAllowlist: true
  };
}

async function apiPost(endpoint, body, extraHeaders = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...extraHeaders
  };
  if (config.agentToken) {
    headers['X-TriggerX-Agent-Token'] = config.agentToken;
    headers['X-TriggerX-Device-Id'] = config.deviceId;
  }
  const resp = await fetch(`${config.apiUrl}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });
  const json = await resp.json();
  if (!resp.ok || !json.success) {
    throw new Error(json?.error?.message || `HTTP ${resp.status}`);
  }
  return json.data;
}

async function ensureRegisteredWithCredentials() {
  if (config.agentToken) return true;
  const email = process.env.TRIGGERX_EMAIL;
  const password = process.env.TRIGGERX_PASSWORD;
  if (!email || !password) {
    logger.warn('No TRIGGERX_AGENT_TOKEN or credentials configured. Running in local/standby mode until paired.');
    return false;
  }

  const loginResp = await fetch(`${config.apiUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  let loginJson = null;
  try {
    loginJson = await loginResp.json();
  } catch {
    loginJson = null;
  }
  const bearerToken = loginJson?.data?.token || '';
  const cookieHeader = loginResp.headers.getSetCookie?.()?.[0]?.split(';', 1)[0] || '';
  if (!loginResp.ok || (!bearerToken && !cookieHeader)) {
    throw new Error(loginJson?.error?.message || 'Desktop agent login failed.');
  }

  const regHeaders = { 'Content-Type': 'application/json' };
  if (bearerToken) regHeaders.Authorization = `Bearer ${bearerToken}`;
  else regHeaders.Cookie = cookieHeader;

  const regResp = await fetch(`${config.apiUrl}/devices/register`, {
    method: 'POST',
    headers: regHeaders,
    body: JSON.stringify({
      deviceId: config.deviceId,
      name: config.deviceName,
      platform: os.platform(),
      arch: os.arch(),
      hostname: os.hostname(),
      agentVersion: '1.0.0',
      capabilities: getCapabilities(),
      appPaths: {
        ...discoverInstalledApps(config.appPaths),
        ...config.appPaths
      },
      discoveredAppsCatalog: discoverApplicationCatalog(config.appPaths, monitor.getLiveProcesses())
    })
  });
  const regData = await regResp.json();
  if (!regResp.ok || !regData.data?.agentToken) {
    throw new Error(regData?.error?.message || 'Device registration failed.');
  }
  config.agentToken = regData.data.agentToken;
  saveAgentConfig(config);
  logger.info(`Registered device "${config.deviceId}" with backend.`);
  return true;
}

let syncInFlightPromise = null;
let pendingResyncRequested = false;
let syncSignalDebounceTimer = null;

async function performSyncWithBackend() {
  if (!config.agentToken) return false;
  await refreshApplicationCatalog(config.appPaths, monitor.getLiveProcesses()).catch(() => {});
  const offlineExecutions = loadOfflineQueue();
  const uploadedIds = new Set(
    offlineExecutions.map((item) => item?.offlineEventId).filter(Boolean)
  );
  try {
    const liveProcs = monitor.getLiveProcesses();
    const syncResult = await apiPost(`/devices/${encodeURIComponent(config.deviceId)}/sync`, {
      offlineExecutions,
      deviceMetadata: {
        platform: os.platform(),
        arch: os.arch(),
        hostname: os.hostname(),
        agentVersion: '1.0.0',
        capabilities: getCapabilities(),
        discoveredApps: discoverInstalledApps(config.appPaths),
        discoveredAppsCatalog: discoverApplicationCatalog(config.appPaths, liveProcs)
      }
    });
    if (uploadedIds.size > 0) {
      // Acknowledgement-based queue drain preserves events added concurrently during sync
      const latestQueue = loadOfflineQueue();
      const remaining = latestQueue.filter(
        (item) => item?.offlineEventId && !uploadedIds.has(item.offlineEventId)
      );
      saveOfflineQueue(remaining);
      logger.info(`Synced ${syncResult.syncedExecutions} offline execution(s) to backend (${remaining.length} still queued).`);
    }
    globalPaused = Boolean(syncResult.settings?.globalPaused);
    cachedSettings = syncResult.settings || {};
    saveCachedRules({
      syncedAt: syncResult.serverTime,
      settings: syncResult.settings,
      automations: syncResult.automations
    });
    return true;
  } catch (error) {
    logger.warn(`Sync skipped (backend unreachable): ${error.message}`);
    return false;
  }
}

async function syncWithBackend() {
  if (!config.agentToken) return false;
  if (syncInFlightPromise) {
    pendingResyncRequested = true;
    return syncInFlightPromise;
  }

  syncInFlightPromise = (async () => {
    let ok = await performSyncWithBackend();
    while (pendingResyncRequested) {
      pendingResyncRequested = false;
      ok = await performSyncWithBackend();
    }
    return ok;
  })().finally(() => {
    syncInFlightPromise = null;
  });

  return syncInFlightPromise;
}

function emitHeartbeat() {
  if (socket && isConnectedToBackend) {
    const telemetry = { ...monitor.latestTelemetry };
    if (cachedSettings?.activityTrackingEnabled === false) {
      delete telemetry.activeApp;
    }
    socket.emit('agent:heartbeat', {
      ...telemetry,
      focusModeActive: getFocusModeState()
    });
  }
}

function connectSocket() {
  if (!config.agentToken) return;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
  }
  const origin = new URL(config.apiUrl).origin;
  socket = io(origin, {
    auth: {
      agentToken: config.agentToken,
      deviceId: config.deviceId,
      isAgent: true
    },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000
  });

  socket.on('connect', () => {
    isConnectedToBackend = true;
    logger.info(`Connected to TriggerX Realtime Server (${origin}) as ${config.deviceId}.`);
    void syncWithBackend().then(() => {
      emitHeartbeat();
      monitor.emitStartupOnce();
    });
  });

  socket.on('disconnect', (reason) => {
    isConnectedToBackend = false;
    logger.warn(`Disconnected from backend (${reason}); local offline monitoring remains active.`);
  });

  socket.on('connect_error', (err) => {
    isConnectedToBackend = false;
    logger.warn(`Socket connection error: ${err.message}`);
  });

  socket.io.on('reconnect_attempt', (attempt) => {
    logger.info(`Attempting backend reconnection (#${attempt})...`);
  });

  socket.io.on('reconnect', (attempt) => {
    logger.info(`Reconnected to backend after ${attempt} attempt(s).`);
  });

  socket.on('agent:pause_state', (payload) => {
    globalPaused = Boolean(payload?.globalPaused);
    const cache = loadCachedRules();
    cache.settings = { ...(cache.settings || {}), globalPaused };
    saveCachedRules(cache);
    logger.info(`Pause state updated: globalPaused=${globalPaused}`);
  });

  socket.on('agent:sync_required', () => {
    if (syncSignalDebounceTimer) {
      clearTimeout(syncSignalDebounceTimer);
    }
    syncSignalDebounceTimer = setTimeout(() => {
      syncSignalDebounceTimer = null;
      logger.info('Received cloud sync signal; refreshing automations & preferences...');
      void syncWithBackend();
    }, 80);
  });

  socket.on('agent:revoked', (payload) => {
    logger.warn(`Device access revoked: ${payload?.reason || 'Revoked by owner'}. Disconnecting agent.`);
    config.agentToken = '';
    saveAgentConfig(config);
    isConnectedToBackend = false;
    socket?.disconnect();
  });

  socket.on('agent:emergency_stop', (payload) => {
    globalPaused = true;
    for (const controller of activeActionControllers.values()) {
      controller.abort();
    }
    activeActionControllers.clear();
    logger.warn(`Emergency stop received: ${payload?.reason || 'Stopped by user'}`);
  });

  socket.on('agent:notify', (payload) => {
    if (cachedSettings?.notificationsEnabled === false) return;
    showNativeNotification(payload).catch((err) => {
      logger.warn(`Desktop notification error: ${err.message}`);
    });
  });

  socket.on('agent:cancel_action', ({ requestId }) => {
    const controller = activeActionControllers.get(requestId);
    if (controller) {
      controller.abort();
      activeActionControllers.delete(requestId);
      logger.info(`Cancelled in-flight OS action ${requestId}.`);
    }
  });

  socket.on('agent:execute_action', async (payload) => {
    const { requestId, action, appPaths, automationId, executionId } = payload || {};
    if (!requestId || !action) return;

    if (globalPaused || config.monitorPaused) {
      socket.emit('agent:action_result', {
        requestId,
        success: false,
        error: config.monitorPaused ? 'Desktop monitoring is paused on this device.' : 'Automations are paused.'
      });
      return;
    }

    const dedupeKey = buildActionDedupeKey(payload);
    const cachedOutcome = getCachedActionOutcome(dedupeKey);
    if (cachedOutcome) {
      logger.info(`Deduplicated repeat delivery for "${action.type}" (${requestId}).`);
      socket.emit('agent:action_result', {
        requestId,
        ...cachedOutcome,
        data: { ...(cachedOutcome.data || {}), deduplicated: true }
      });
      return;
    }

    const inFlight = inFlightActionKeys.get(dedupeKey);
    if (inFlight) {
      const awaited = await inFlight;
      socket.emit('agent:action_result', {
        requestId,
        ...awaited,
        data: { ...(awaited.data || {}), deduplicated: true }
      });
      return;
    }

    const controller = new AbortController();
    activeActionControllers.set(requestId, controller);
    logger.info(`Executing OS action "${action.type}" (target="${action.target}", requestId=${requestId}).`);

    if (['open_app', 'open_folder', 'open_file'].includes(action.type) && action.target) {
      const token = String(action.target).trim().replace(/\.exe$/i, '').toLowerCase();
      recentDispatchedAppActions.set(token, {
        automationId: automationId || '',
        executionId: executionId || '',
        expiresAt: Date.now() + 6000
      });
    }

    const runPromise = (async () => {
      try {
        const mergedPaths = { ...(config.appPaths || {}), ...(appPaths || {}) };
        const outcome = await executeOsActionDetailed({
          action,
          appPaths: mergedPaths,
          signal: controller.signal
        });
        logger.info(`Completed OS action "${action.type}" (${requestId}): ${outcome.result}`);
        return {
          success: true,
          result: outcome.result,
          data: outcome.data || {}
        };
      } catch (error) {
        logger.error(`Failed OS action "${action.type}" (${requestId}): ${error.message}`);
        return {
          success: false,
          error: error.message || 'OS action failed.'
        };
      }
    })();

    inFlightActionKeys.set(dedupeKey, runPromise);
    try {
      const finalPayload = await runPromise;
      recentActionOutcomes.set(dedupeKey, {
        expiresAt: Date.now() + 60_000,
        payload: finalPayload
      });
      socket.emit('agent:action_result', {
        requestId,
        ...finalPayload
      });
    } finally {
      inFlightActionKeys.delete(dedupeKey);
      activeActionControllers.delete(requestId);
    }
  });
}

async function handleOsEvent({ triggerType, event }) {
  if (globalPaused || config.monitorPaused) return;
  const eventId = `os-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const enrichedEvent = { ...(event || {}) };

  const targetCandidates = [enrichedEvent.appName, enrichedEvent.processName]
    .filter(Boolean)
    .map((v) => String(v).trim().replace(/\.exe$/i, '').toLowerCase());
  const now = Date.now();
  for (const token of targetCandidates) {
    const tracked = recentDispatchedAppActions.get(token);
    if (tracked && tracked.expiresAt > now) {
      enrichedEvent.sourceAutomationId = tracked.automationId;
      enrichedEvent.sourceExecutionId = tracked.executionId;
      break;
    }
    if (tracked && tracked.expiresAt <= now) {
      recentDispatchedAppActions.delete(token);
    }
  }

  logger.info(`OS event detected: ${triggerType}`, enrichedEvent);

  if (config.agentToken && isConnectedToBackend) {
    try {
      const resp = await apiPost('/triggers/events', {
        triggerType,
        eventId,
        deviceId: config.deviceId,
        event: enrichedEvent
      });
      logger.info(`Dispatched ${triggerType} to backend: matched=${resp.matched}, queued=${resp.queued}`);
      return;
    } catch (error) {
      logger.warn(`Could not forward ${triggerType} to backend (${error.message}); using local offline engine.`);
    }
  }

  const offlineCount = await executeOfflineEvent(triggerType, enrichedEvent, config.appPaths, {
    deviceId: config.deviceId
  });
  if (offlineCount > 0) {
    logger.info(`Executed ${offlineCount} workflow(s) via offline engine for ${triggerType}.`);
  }
}

function constantTimeEquals(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function pruneSeenNonces() {
  const now = Date.now();
  for (const [nonce, expiresAt] of seenIpcNonces.entries()) {
    if (expiresAt <= now) seenIpcNonces.delete(nonce);
  }
}

function verifyIpcRequestAuth(req, rawBody = '') {
  const tsHeader = String(req.headers['x-triggerx-ipc-timestamp'] || '').trim();
  const nonceHeader = String(req.headers['x-triggerx-ipc-nonce'] || '').trim();
  const sigHeader = String(req.headers['x-triggerx-ipc-signature'] || '').trim();
  const secretHeader = String(req.headers['x-triggerx-ipc-secret'] || '').trim();

  const timestampMs = Number(tsHeader);
  if (!Number.isFinite(timestampMs) || Math.abs(Date.now() - timestampMs) > 60_000) {
    return { ok: false, error: 'Missing or expired X-TriggerX-IPC-Timestamp header.' };
  }
  if (nonceHeader.length < 8 || nonceHeader.length > 128) {
    return { ok: false, error: 'Invalid X-TriggerX-IPC-Nonce header.' };
  }
  pruneSeenNonces();
  if (seenIpcNonces.has(nonceHeader)) {
    return { ok: false, error: 'Replay detected for IPC request nonce.' };
  }

  let authorized = false;
  if (sigHeader) {
    const expectedSig = createHmac('sha256', ipcSecret)
      .update(`${tsHeader}.${nonceHeader}.${req.method}.${req.url}.${rawBody}`)
      .digest('hex');
    authorized = constantTimeEquals(sigHeader, expectedSig);
  } else if (secretHeader) {
    authorized = constantTimeEquals(secretHeader, ipcSecret);
  }

  if (!authorized) {
    return { ok: false, error: 'Unauthorized local IPC request.' };
  }

  seenIpcNonces.set(nonceHeader, Date.now() + 120_000);
  if (seenIpcNonces.size > 1000) pruneSeenNonces();
  return { ok: true };
}

function readJsonRequestBody(req, maxBytes = 32_768) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error('IPC request payload too large.'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

function startLocalControlServer() {
  const isAllowedLocalOrigin = (origin) =>
    typeof origin === 'string' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

  const server = http.createServer(async (req, res) => {
    const reqOrigin = req.headers.origin;
    if (reqOrigin && !isAllowedLocalOrigin(reqOrigin)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, error: 'Origin not allowed for local agent IPC.' }));
      return;
    }

    if (isAllowedLocalOrigin(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, X-TriggerX-IPC-Secret, X-TriggerX-IPC-Timestamp, X-TriggerX-IPC-Nonce, X-TriggerX-IPC-Signature'
      );
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET' && req.url === '/status') {
      res.end(JSON.stringify({
        success: true,
        data: {
          deviceId: config.deviceId,
          deviceName: config.deviceName,
          platform: os.platform(),
          agentVersion: '1.0.0',
          paired: Boolean(config.agentToken),
          apiUrl: config.apiUrl,
          stateDir: getStateDir(),
          logsDir: getLogsDir(),
          connectedToBackend: isConnectedToBackend,
          globalPaused,
          monitorPaused: Boolean(config.monitorPaused),
          activityTrackingEnabled: cachedSettings?.activityTrackingEnabled !== false,
          notificationsEnabled: cachedSettings?.notificationsEnabled !== false,
          focusModeActive: getFocusModeState(),
          telemetry: cachedSettings?.activityTrackingEnabled === false
            ? { ...monitor.latestTelemetry, activeApp: '' }
            : monitor.latestTelemetry,
          discoveredApps: discoverInstalledApps(config.appPaths),
          offlineQueueLength: loadOfflineQueue().length
        }
      }));
      return;
    }

    if (req.method === 'POST') {
      let raw = '';
      try {
        raw = await readJsonRequestBody(req);
      } catch (err) {
        res.statusCode = 413;
        res.end(JSON.stringify({ success: false, error: err.message }));
        return;
      }

      const authCheck = verifyIpcRequestAuth(req, raw);
      if (!authCheck.ok) {
        logger.warn(`Blocked unauthorized local IPC ${req.url} attempt: ${authCheck.error}`);
        res.statusCode = 401;
        res.end(JSON.stringify({ success: false, error: authCheck.error }));
        return;
      }

      if (req.url === '/pair') {
        try {
          const body = JSON.parse(raw || '{}');
          if (!body.agentToken || typeof body.agentToken !== 'string') {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'agentToken is required.' }));
            return;
          }
          if (body.apiUrl) {
            const parsed = new URL(String(body.apiUrl));
            if (!['http:', 'https:'].includes(parsed.protocol)) {
              throw new Error('apiUrl must use http:// or https://');
            }
            config.apiUrl = parsed.toString().replace(/\/$/, '');
          }
          config.agentToken = body.agentToken.trim();
          if (body.deviceId) config.deviceId = String(body.deviceId).trim();
          if (body.deviceName) config.deviceName = String(body.deviceName).trim();
          saveAgentConfig(config);
          connectSocket();
          res.end(JSON.stringify({
            success: true,
            data: {
              paired: true,
              deviceId: config.deviceId,
              deviceName: config.deviceName,
              apiUrl: config.apiUrl
            }
          }));
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: err.message }));
        }
        return;
      }

      if (req.url === '/pair-code') {
        try {
          const body = JSON.parse(raw || '{}');
          const cleanCode = String(body.code || '').replace(/\s+/g, '').trim();
          if (!/^\d{6}$/.test(cleanCode)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'A valid 6-digit pairing code is required.' }));
            return;
          }
          let targetApiUrl = config.apiUrl;
          if (body.apiUrl) {
            const parsed = new URL(String(body.apiUrl));
            if (!['http:', 'https:'].includes(parsed.protocol)) {
              throw new Error('apiUrl must use http:// or https://');
            }
            targetApiUrl = parsed.toString().replace(/\/$/, '');
          }

          const claimResp = await fetch(`${targetApiUrl}/devices/claim-code`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              code: cleanCode,
              deviceId: config.deviceId,
              name: body.deviceName ? String(body.deviceName).trim() : config.deviceName,
              platform: os.platform(),
              arch: os.arch(),
              hostname: os.hostname(),
              agentVersion: '1.0.0',
              capabilities: getCapabilities(),
              telemetry: monitor.latestTelemetry,
              appPaths: {
                ...discoverInstalledApps(config.appPaths),
                ...config.appPaths
              },
              discoveredAppsCatalog: discoverApplicationCatalog(config.appPaths, monitor.getLiveProcesses())
            }),
            signal: AbortSignal.timeout(10_000)
          });

          const claimJson = await claimResp.json().catch(() => null);
          if (!claimResp.ok || !claimJson?.success || !claimJson?.data?.agentToken) {
            res.statusCode = claimResp.status >= 400 ? claimResp.status : 401;
            res.end(JSON.stringify({
              success: false,
              error: claimJson?.error?.message || 'Pairing code claim failed.'
            }));
            return;
          }

          config.apiUrl = targetApiUrl;
          config.agentToken = claimJson.data.agentToken;
          if (claimJson.data.device?.name) {
            config.deviceName = claimJson.data.device.name;
          }
          saveAgentConfig(config);
          connectSocket();
          res.end(JSON.stringify({
            success: true,
            data: {
              paired: true,
              deviceId: config.deviceId,
              deviceName: config.deviceName,
              apiUrl: config.apiUrl
            }
          }));
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: err.message }));
        }
        return;
      }

      if (req.url === '/config') {
        try {
          const body = JSON.parse(raw || '{}');
          const prevApiUrl = config.apiUrl;
          if (body.apiUrl) {
            const parsed = new URL(String(body.apiUrl));
            if (!['http:', 'https:'].includes(parsed.protocol)) {
              throw new Error('apiUrl must use http:// or https://');
            }
            config.apiUrl = parsed.toString().replace(/\/$/, '');
          }
          if (body.deviceName && typeof body.deviceName === 'string') {
            config.deviceName = body.deviceName.trim().slice(0, 120) || config.deviceName;
          }
          saveAgentConfig(config);
          if (config.agentToken && config.apiUrl !== prevApiUrl) {
            connectSocket();
          }
          res.end(JSON.stringify({
            success: true,
            data: {
              deviceId: config.deviceId,
              deviceName: config.deviceName,
              apiUrl: config.apiUrl,
              paired: Boolean(config.agentToken)
            }
          }));
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: err.message }));
        }
        return;
      }

      if (req.url === '/unpair') {
        config.agentToken = '';
        saveAgentConfig(config);
        isConnectedToBackend = false;
        socket?.disconnect();
        res.end(JSON.stringify({ success: true, data: { paired: false, deviceId: config.deviceId } }));
        return;
      }

      if (req.url === '/pause') {
        try {
          const body = JSON.parse(raw || '{}');
          const nextPaused = typeof body.paused === 'boolean' ? body.paused : !config.monitorPaused;
          config.monitorPaused = nextPaused;
          saveAgentConfig(config);
          logger.info(`Local monitor pause state updated: monitorPaused=${nextPaused}`);
          res.end(JSON.stringify({ success: true, data: { monitorPaused: nextPaused } }));
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: err.message }));
        }
        return;
      }

      if (req.url === '/shutdown') {
        res.end(JSON.stringify({ success: true, data: { shuttingDown: true } }));
        setImmediate(() => shutdown('IPC_SHUTDOWN'));
        return;
      }
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ success: false, error: 'Not found' }));
  });

  server.listen(config.localPort, '127.0.0.1', () => {
    logger.info(`Local IPC/status server listening on http://127.0.0.1:${config.localPort}/status`);
  });

  server.on('error', (err) => {
    logger.warn(`Local status port ${config.localPort} unavailable: ${err.message}`);
  });
  return server;
}

function shutdown(signalName) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Received ${signalName}. Shutting down TriggerX Desktop Agent gracefully...`);
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (syncTimer) clearInterval(syncTimer);
  if (startupFallbackTimer) clearTimeout(startupFallbackTimer);
  for (const controller of activeActionControllers.values()) {
    controller.abort();
  }
  activeActionControllers.clear();
  monitor.stop();
  if (socket) {
    socket.disconnect();
  }
  releaseSingleInstanceLock();
  if (localServer) {
    localServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  } else {
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (err) => {
  logger.error(`Uncaught exception: ${err.stack || err.message}`);
});
process.on('unhandledRejection', (reason) => {
  logger.error(`Unhandled rejection: ${reason instanceof Error ? reason.stack : String(reason)}`);
});

async function main() {
  logger.info('--- TriggerX Desktop OS Integration Agent ---');
  logger.info(`Device ID: ${config.deviceId} | Platform: ${os.platform()} | State Dir: ${getStateDir()}`);

  const acquired = await acquireSingleInstanceLock();
  if (!acquired) {
    process.exit(0);
  }

  localServer = startLocalControlServer();

  monitor.on('os_event', (payload) => {
    void handleOsEvent(payload);
  });
  monitor.on('monitor_error', (err) => {
    logger.warn(`OS monitor warning: ${err.message}`);
  });
  await refreshApplicationCatalog(config.appPaths, monitor.getLiveProcesses()).catch(() => {});
  monitor.start();

  try {
    await ensureRegisteredWithCredentials();
  } catch (err) {
    logger.warn(`Initial registration failed: ${err.message}`);
  }

  connectSocket();

  // Fallback if backend is unreachable on startup so offline system_startup still runs
  startupFallbackTimer = setTimeout(() => {
    monitor.emitStartupOnce();
  }, 5000);

  heartbeatTimer = setInterval(emitHeartbeat, 15_000);
  syncTimer = setInterval(() => {
    if (isConnectedToBackend) {
      void syncWithBackend();
    }
  }, 60_000);
}

main().catch((err) => {
  logger.error(`Fatal startup error: ${err.stack || err.message}`);
  process.exit(1);
});
