import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { Device } from '../models/Device.js';
import { Automation } from '../models/Automation.js';
import { Activity } from '../models/Activity.js';
import { Execution } from '../models/Execution.js';
import { PatternRecommendation } from '../models/PatternRecommendation.js';
import { UserSettings } from '../models/UserSettings.js';
import { PairingCode } from '../models/PairingCode.js';
import { recordAuditLog } from '../models/AuditLog.js';
import { getJwtSecret } from '../middleware/requireAuth.js';
import { updateAutomationStats } from '../services/executionEngine.js';
import {
  disconnectDeviceSockets,
  notifyAgentsSyncRequired,
  resolveAgentActionResult
} from '../services/agentBridge.js';
import { emitUserEvent } from '../services/realtime.js';

function hashAgentToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function hashPairingCode(code) {
  return createHmac('sha256', getJwtSecret()).update(String(code).trim()).digest('hex');
}

function toSafeAppPathMap(rawObj = {}) {
  const safeMap = new Map();
  if (!rawObj || typeof rawObj !== 'object') return safeMap;
  const entries = rawObj instanceof Map ? rawObj.entries() : Object.entries(rawObj);
  for (const [rawKey, rawVal] of entries) {
    if (typeof rawKey !== 'string' || typeof rawVal !== 'string') continue;
    const cleanVal = rawVal.trim();
    // Mongoose Map keys cannot start with '$' or contain '.'
    const cleanKey = rawKey.trim().replace(/^\$+/, '').replace(/\./g, '_');
    if (cleanKey && cleanVal) {
      safeMap.set(cleanKey, cleanVal);
    }
  }
  return safeMap;
}

function sanitizeCatalogEntries(rawList = []) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Map();
  for (const item of rawList.slice(0, 300)) {
    if (!item || typeof item !== 'object') continue;
    const displayName = String(item.displayName || item.name || '').trim().slice(0, 160);
    const id = String(item.id || item.executableName || displayName).trim().toLowerCase().slice(0, 160);
    if (!id || !displayName) continue;
    const aliases = Array.isArray(item.aliases)
      ? [...new Set(item.aliases.map((a) => String(a || '').trim().slice(0, 160)).filter(Boolean))].slice(0, 16)
      : [];
    seen.set(id, {
      id,
      displayName,
      executableName: String(item.executableName || '').trim().toLowerCase().slice(0, 120),
      executablePath: String(item.executablePath || '').trim().slice(0, 500),
      aliases,
      category: String(item.category || 'General').trim().slice(0, 64),
      source: String(item.source || 'auto-discovered').trim().slice(0, 64),
      pid: Number.isInteger(item.pid) ? item.pid : null,
      windowTitle: String(item.windowTitle || '').trim().slice(0, 240),
      isRunning: Boolean(item.isRunning),
      isBrowser: Boolean(item.isBrowser),
      lastDetectedAt: item.lastDetectedAt ? new Date(item.lastDetectedAt) : new Date()
    });
  }
  return [...seen.values()];
}

export async function listDevices(req, res, next) {
  try {
    const staleThreshold = new Date(Date.now() - 90_000);
    await Device.updateMany(
      { userId: req.user._id, status: 'online', lastSeenAt: { $lt: staleThreshold } },
      { $set: { status: 'offline' } }
    );

    const devices = await Device.find({ userId: req.user._id }).sort({ lastSeenAt: -1 });
    return res.status(200).json({ success: true, data: devices });
  } catch (error) {
    return next(error);
  }
}

export async function registerDevice(req, res, next) {
  try {
    const {
      deviceId,
      name,
      platform = 'unknown',
      arch = '',
      hostname = '',
      agentVersion = '1.0.0',
      capabilities = {},
      telemetry = {},
      appPaths = {},
      discoveredAppsCatalog = []
    } = req.body || {};

    if (!deviceId || typeof deviceId !== 'string' || deviceId.trim().length < 3) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_DEVICE_ID', message: 'A valid deviceId string is required.' }
      });
    }

    const rawAgentToken = randomBytes(32).toString('hex');
    const tokenHash = hashAgentToken(rawAgentToken);

    const device = await Device.findOneAndUpdate(
      { userId: req.user._id, deviceId: deviceId.trim() },
      {
        $set: {
          name: String(name || hostname || deviceId).trim().slice(0, 120),
          platform,
          arch,
          hostname,
          agentVersion,
          status: 'online',
          revoked: false,
          revokedAt: null,
          lastSeenAt: new Date(),
          capabilities,
          telemetry,
          agentTokenHash: tokenHash,
          ...(appPaths && typeof appPaths === 'object' ? { appPaths: toSafeAppPathMap(appPaths) } : {}),
          ...(Array.isArray(discoveredAppsCatalog) && discoveredAppsCatalog.length > 0
            ? { discoveredAppsCatalog: sanitizeCatalogEntries(discoveredAppsCatalog) }
            : {})
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    await recordAuditLog({
      userId: req.user._id,
      deviceId: device.deviceId,
      action: 'device_registered',
      category: 'device',
      outcome: 'allowed',
      summary: `Registered device "${device.name}" (${device.platform}).`
    });

    return res.status(201).json({
      success: true,
      data: {
        device,
        agentToken: rawAgentToken
      }
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateDevice(req, res, next) {
  try {
    const { deviceId } = req.params;
    const device = await Device.findOne({ userId: req.user._id, deviceId });
    if (!device) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Device was not found.' }
      });
    }

    const { name, appPaths } = req.body || {};
    if (typeof name === 'string' && name.trim()) device.name = name.trim().slice(0, 120);
    if (appPaths && typeof appPaths === 'object') {
      device.appPaths = toSafeAppPathMap(appPaths);
    }

    await device.save();
    emitUserEvent(req.user._id, 'device.status', { deviceId: device.deviceId, name: device.name, status: device.status });
    notifyAgentsSyncRequired(req.user._id, 'devices');
    return res.status(200).json({ success: true, data: device });
  } catch (error) {
    return next(error);
  }
}

export async function revokeDevice(req, res, next) {
  try {
    const { deviceId } = req.params;
    const device = await Device.findOneAndUpdate(
      { userId: req.user._id, deviceId },
      {
        $set: {
          revoked: true,
          revokedAt: new Date(),
          status: 'offline',
          agentTokenHash: ''
        }
      },
      { new: true }
    );
    if (!device) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Device was not found.' }
      });
    }

    const disconnected = disconnectDeviceSockets(req.user._id, deviceId, 'Device access revoked by owner.');
    emitUserEvent(req.user._id, 'device.status', { deviceId, status: 'offline', revoked: true });

    await recordAuditLog({
      userId: req.user._id,
      deviceId,
      action: 'device_revoked',
      category: 'security',
      outcome: 'allowed',
      summary: `Revoked device "${device.name}" (${deviceId}); disconnected ${disconnected} active socket(s).`
    });

    return res.status(200).json({ success: true, data: device });
  } catch (error) {
    return next(error);
  }
}

export async function rotateDeviceToken(req, res, next) {
  try {
    const { deviceId } = req.params;
    const rawAgentToken = randomBytes(32).toString('hex');
    const tokenHash = hashAgentToken(rawAgentToken);

    const device = await Device.findOneAndUpdate(
      { userId: req.user._id, deviceId },
      {
        $set: {
          revoked: false,
          revokedAt: null,
          status: 'offline',
          agentTokenHash: tokenHash
        }
      },
      { new: true }
    );
    if (!device) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Device was not found.' }
      });
    }

    disconnectDeviceSockets(req.user._id, deviceId, 'Device token rotated; reconnect with new credentials.');
    emitUserEvent(req.user._id, 'device.status', { deviceId, status: 'offline', revoked: false });

    await recordAuditLog({
      userId: req.user._id,
      deviceId,
      action: 'device_token_rotated',
      category: 'security',
      outcome: 'allowed',
      summary: `Rotated pairing token for device "${device.name}" (${deviceId}).`
    });

    return res.status(200).json({
      success: true,
      data: { device, agentToken: rawAgentToken }
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteDevice(req, res, next) {
  try {
    const deleted = await Device.findOneAndDelete({ userId: req.user._id, deviceId: req.params.deviceId });
    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Device was not found.' }
      });
    }
    disconnectDeviceSockets(req.user._id, req.params.deviceId, 'Device unpaired and removed.');
    emitUserEvent(req.user._id, 'device.status', { deviceId: req.params.deviceId, deleted: true });
    await recordAuditLog({
      userId: req.user._id,
      deviceId: req.params.deviceId,
      action: 'device_removed',
      category: 'device',
      outcome: 'allowed',
      summary: `Unpaired and removed device "${deleted.name}" (${req.params.deviceId}).`
    });
    return res.status(200).json({ success: true, data: { deviceId: req.params.deviceId } });
  } catch (error) {
    return next(error);
  }
}

export async function syncDeviceState(req, res, next) {
  try {
    const { deviceId } = req.params;
    const device = await Device.findOne({ userId: req.user._id, deviceId });
    if (!device || device.revoked) {
      return res.status(device?.revoked ? 401 : 404).json({
        success: false,
        error: {
          code: device?.revoked ? 'DEVICE_REVOKED' : 'NOT_FOUND',
          message: device?.revoked ? 'Device access has been revoked.' : 'Device is not registered.'
        }
      });
    }

    const {
      sinceVersion = 0,
      offlineExecutions = [],
      ruleUpdates = [],
      deviceMetadata = null
    } = req.body || {};

    const conflicts = [];

    // 1. Apply any offline rule updates with optimistic syncVersion conflict detection
    if (Array.isArray(ruleUpdates)) {
      for (const upd of ruleUpdates) {
        if (!upd?.id) continue;
        const aut = await Automation.findOne({ _id: upd.id, userId: req.user._id });
        if (!aut) continue;
        if (typeof upd.baseSyncVersion === 'number' && upd.baseSyncVersion < (aut.syncVersion || 1)) {
          conflicts.push({
            automationId: aut._id.toString(),
            name: aut.name,
            reason: 'Server version is newer than offline baseSyncVersion (server-wins resolution).',
            serverSyncVersion: aut.syncVersion
          });
          continue;
        }
        if (typeof upd.enabled === 'boolean') aut.enabled = upd.enabled;
        aut.syncVersion = (aut.syncVersion || 1) + 1;
        await aut.save();
      }
    }

    // 2. Persist offline-executed workflow logs with deduplication
    let syncedExecutions = 0;
    if (Array.isArray(offlineExecutions)) {
      for (const item of offlineExecutions) {
        if (!item?.offlineEventId || !item?.automationId) continue;
        const dedupeKey = `offline:${deviceId}:${item.offlineEventId}`;
        const exists = await Execution.exists({ dedupeKey });
        if (exists) continue;

        const aut = await Automation.findOne({ _id: item.automationId, userId: req.user._id });
        if (!aut) continue;

        const exec = await Execution.create({
          automationId: aut._id,
          automationName: aut.name,
          userId: req.user._id,
          deviceId,
          triggerType: aut.trigger.type,
          triggerSource: `${item.triggerSource || 'offline-local'} (${device.name})`,
          status: item.status === 'success' ? 'success' : 'failed',
          startedAt: item.startedAt ? new Date(item.startedAt) : new Date(),
          completedAt: item.completedAt ? new Date(item.completedAt) : new Date(),
          durationMs: Math.max(0, Number(item.durationMs) || 0),
          actionResults: Array.isArray(item.actionResults) ? item.actionResults : [],
          logs: Array.isArray(item.logs) ? item.logs : [],
          error: item.error || '',
          dedupeKey
        });

        await Activity.create({
          userId: req.user._id,
          automationId: aut._id,
          automationName: aut.name,
          status: exec.status === 'success' ? 'success' : 'failed',
          durationMs: exec.durationMs,
          message: item.summary || `Synced offline execution from ${device.name}.`,
          triggerSource: exec.triggerSource,
          metadata: {
            executionId: exec._id.toString(),
            deviceId,
            offlineSynced: true,
            actionResults: exec.actionResults,
            stepLogs: (exec.logs || []).map((l) => ({
              time: 'offline',
              message: l.message,
              level: l.level || 'info'
            }))
          }
        });
        await updateAutomationStats(exec, exec.error).catch(() => {});
        emitUserEvent(req.user._id, 'execution.updated', {
          executionId: exec._id,
          automationId: aut._id,
          automationName: aut.name,
          triggerSource: exec.triggerSource,
          status: exec.status,
          completedAt: exec.completedAt,
          offlineSynced: true
        });
        syncedExecutions += 1;
      }
      if (syncedExecutions > 0) {
        emitUserEvent(req.user._id, 'automation.synced', {
          reason: 'offline_reconciled',
          syncedExecutions,
          deviceId,
          at: new Date().toISOString()
        });
      }
    }

    const [automations, settings, recommendations] = await Promise.all([
      Automation.find({ userId: req.user._id }).sort({ priority: -1, updatedAt: -1 }),
      UserSettings.getForUser(req.user),
      PatternRecommendation.find({ userId: req.user._id, status: 'pending' }).sort({ confidence: -1 }).limit(10).lean()
    ]);

    const now = new Date();
    const syncUpdates = {
      lastSyncAt: now,
      lastSeenAt: now,
      status: 'online'
    };

    if (deviceMetadata && typeof deviceMetadata === 'object') {
      if (deviceMetadata.platform) syncUpdates.platform = deviceMetadata.platform;
      if (deviceMetadata.arch) syncUpdates.arch = deviceMetadata.arch;
      if (deviceMetadata.hostname) syncUpdates.hostname = deviceMetadata.hostname;
      if (deviceMetadata.agentVersion) syncUpdates.agentVersion = deviceMetadata.agentVersion;
      if (deviceMetadata.capabilities && typeof deviceMetadata.capabilities === 'object') {
        syncUpdates.capabilities = { ...(device.capabilities?.toObject?.() || device.capabilities || {}), ...deviceMetadata.capabilities };
      }
      if (deviceMetadata.discoveredApps && typeof deviceMetadata.discoveredApps === 'object') {
        const currentPaths = device.appPaths instanceof Map ? Object.fromEntries(device.appPaths) : (device.appPaths || {});
        const mergedPaths = { ...currentPaths };
        for (const [appName, appExe] of Object.entries(deviceMetadata.discoveredApps)) {
          if (appExe && !mergedPaths[appName]) {
            mergedPaths[appName] = appExe;
          }
        }
        syncUpdates.appPaths = toSafeAppPathMap(mergedPaths);
      }
      if (Array.isArray(deviceMetadata.discoveredAppsCatalog)) {
        const sanitized = sanitizeCatalogEntries(deviceMetadata.discoveredAppsCatalog);
        if (sanitized.length > 0) {
          syncUpdates.discoveredAppsCatalog = sanitized;
        }
      }
    }

    const updatedDevice = await Device.findOneAndUpdate(
      { _id: device._id },
      { $set: syncUpdates },
      { new: true }
    );

    return res.status(200).json({
      success: true,
      data: {
        serverTime: new Date().toISOString(),
        sinceVersion,
        syncedExecutions,
        conflicts,
        device: updatedDevice || device,
        settings: {
          globalPaused: settings.globalPaused,
          activityTrackingEnabled: settings.activityTrackingEnabled,
          learningConfig: settings.learningConfig || {},
          permissions: settings.permissions,
          appPaths: settings.appPaths ? Object.fromEntries(settings.appPaths) : {},
          calendarEvents: settings.calendarEvents || []
        },
        recommendations,
        automations
      }
    });
  } catch (error) {
    return next(error);
  }
}

export async function createPairingCode(req, res, next) {
  try {
    const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 120) : '';
    const ttlMs = 5 * 60 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs);

    // Keep only the latest active codes per user so stale unused codes are invalidated
    await PairingCode.deleteMany({
      userId: req.user._id,
      $or: [{ usedAt: { $ne: null } }, { expiresAt: { $lte: new Date() } }]
    }).catch(() => {});

    let code = '';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = String(randomInt(100000, 1000000));
      const codeHash = hashPairingCode(candidate);
      try {
        await PairingCode.create({
          userId: req.user._id,
          codeHash,
          label,
          expiresAt
        });
        code = candidate;
        break;
      } catch (err) {
        if (err.code !== 11000 || attempt === 4) throw err;
      }
    }

    await recordAuditLog({
      userId: req.user._id,
      action: 'device_pairing_code_created',
      category: 'security',
      outcome: 'allowed',
      summary: `Generated single-use 6-digit pairing code (expires in 5 minutes).`
    });

    return res.status(201).json({
      success: true,
      data: {
        code,
        expiresAt: expiresAt.toISOString(),
        ttlSeconds: 300
      }
    });
  } catch (error) {
    return next(error);
  }
}

export async function claimPairingCode(req, res, next) {
  try {
    const {
      code,
      deviceId,
      name,
      platform = 'unknown',
      arch = '',
      hostname = '',
      agentVersion = '1.0.0',
      capabilities = {},
      telemetry = {},
      appPaths = {},
      discoveredAppsCatalog = []
    } = req.body || {};

    const cleanCode = String(code || '').replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_PAIRING_CODE', message: 'A valid 6-digit pairing code is required.' }
      });
    }
    if (!deviceId || typeof deviceId !== 'string' || deviceId.trim().length < 3) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_DEVICE_ID', message: 'A valid deviceId string is required.' }
      });
    }

    const codeHash = hashPairingCode(cleanCode);
    const now = new Date();
    const claimed = await PairingCode.findOneAndUpdate(
      {
        codeHash,
        usedAt: null,
        expiresAt: { $gt: now }
      },
      {
        $set: {
          usedAt: now,
          claimedDeviceId: deviceId.trim()
        }
      },
      { new: true }
    );

    if (!claimed) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'PAIRING_CODE_INVALID_OR_EXPIRED',
          message: 'Pairing code is invalid, already used, or expired. Generate a new 6-digit code.'
        }
      });
    }

    const rawAgentToken = randomBytes(32).toString('hex');
    const tokenHash = hashAgentToken(rawAgentToken);

    const device = await Device.findOneAndUpdate(
      { userId: claimed.userId, deviceId: deviceId.trim() },
      {
        $set: {
          name: String(name || claimed.label || hostname || deviceId).trim().slice(0, 120),
          platform,
          arch,
          hostname,
          agentVersion,
          status: 'online',
          revoked: false,
          revokedAt: null,
          lastSeenAt: now,
          capabilities,
          telemetry,
          agentTokenHash: tokenHash,
          ...(appPaths && typeof appPaths === 'object' ? { appPaths: toSafeAppPathMap(appPaths) } : {}),
          ...(Array.isArray(discoveredAppsCatalog) && discoveredAppsCatalog.length > 0
            ? { discoveredAppsCatalog: sanitizeCatalogEntries(discoveredAppsCatalog) }
            : {})
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    emitUserEvent(claimed.userId, 'device.status', {
      deviceId: device.deviceId,
      name: device.name,
      status: 'online',
      pairedViaCode: true,
      lastSeenAt: now.toISOString()
    });

    await recordAuditLog({
      userId: claimed.userId,
      deviceId: device.deviceId,
      action: 'device_paired_via_code',
      category: 'security',
      outcome: 'allowed',
      summary: `Paired device "${device.name}" (${device.platform}) via 6-digit single-use code.`
    });

    return res.status(201).json({
      success: true,
      data: {
        device,
        agentToken: rawAgentToken
      }
    });
  } catch (error) {
    return next(error);
  }
}

export async function submitActionResultHttp(req, res) {
  const resolved = resolveAgentActionResult(req.body);
  return res.status(200).json({ success: true, data: { resolved } });
}
