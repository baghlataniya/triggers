import { createHash } from 'node:crypto';
import { Automation, normalizeTriggerType, normalizeActionType } from '../models/Automation.js';
import { Activity } from '../models/Activity.js';
import { Device } from '../models/Device.js';
import { resolveScheduleDefinition, syncAutomationSchedules } from '../services/scheduler.js';
import { cancelActiveExecutionsForAutomation } from '../services/executionEngine.js';
import { notifyAgentsSyncRequired } from '../services/agentBridge.js';
import { emitUserEvent } from '../services/realtime.js';
import { escapeRegExp, normalizeActionTree } from '../utils/security.js';

function hashWebhookSecret(secret) {
  return createHash('sha256').update(secret).digest('hex');
}

function refreshSchedules(userId = null, reason = 'updated') {
  syncAutomationSchedules().catch((error) => {
    console.error(`[Scheduler] Could not refresh schedules after automation change: ${error.message}`);
  });
  if (userId) {
    emitUserEvent(userId, 'automation.synced', { reason, at: new Date().toISOString() });
    notifyAgentsSyncRequired(userId, 'automations');
  }
}

function validateSchedule(trigger, res) {
  if (trigger?.type !== 'time_based') return false;
  try {
    resolveScheduleDefinition(trigger.configuration || {});
    return false;
  } catch (error) {
    res.status(422).json({
      success: false,
      error: { code: 'INVALID_SCHEDULE', message: error.message }
    });
    return true;
  }
}

function validateDeviceTriggerConfiguration(trigger, res) {
  if (trigger?.type === 'battery_threshold') {
    const level = trigger.configuration?.batteryLevel;
    if (!Number.isInteger(level) || level < 5 || level > 95) {
      res.status(422).json({
        success: false,
        error: {
          code: 'INVALID_BATTERY_THRESHOLD',
          message: 'Battery threshold must be a whole percentage between 5 and 95.'
        }
      });
      return true;
    }
  }

  if (trigger?.type === 'network_changed') {
    const state = trigger.configuration?.networkState;
    if (!['any', 'online', 'offline'].includes(state)) {
      res.status(422).json({
        success: false,
        error: {
          code: 'INVALID_NETWORK_STATE',
          message: 'Choose any, online, or offline for network_changed.'
        }
      });
      return true;
    }
  }

  return false;
}

function normalizeAutomationInput(body) {
  const payload = { ...body };

  if (!payload.trigger && payload.triggerType) {
    payload.trigger = {
      type: normalizeTriggerType(payload.triggerType),
      configuration: payload.triggerConfig || {}
    };
  } else if (payload.trigger && typeof payload.trigger === 'object') {
    payload.trigger.type = normalizeTriggerType(payload.trigger.type);
  }

  if (Array.isArray(payload.actions)) {
    payload.actions = normalizeActionTree(payload.actions, {
      normalizeType: normalizeActionType,
      preserveExtraFields: true
    });
  }

  if (payload.deviceId) {
    payload.deviceId = String(payload.deviceId).trim();
    payload.deviceRoutingMode = 'specific';
  } else if (!['recent_online', 'all_online'].includes(payload.deviceRoutingMode)) {
    payload.deviceRoutingMode = 'recent_online';
  }

  return payload;
}

async function ensureValidUserDevice(userId, deviceId, res) {
  if (!deviceId) return true;
  const device = await Device.findOne({ userId, deviceId, revokedAt: null }).select('_id deviceId').lean();
  if (!device) {
    res.status(404).json({
      success: false,
      error: {
        code: 'DEVICE_NOT_FOUND',
        message: `Target device "${deviceId}" is not paired to your account or has been revoked.`
      }
    });
    return false;
  }
  return true;
}

export async function getAutomations(req, res, next) {
  try {
    const { search, enabled, triggerType, category, page = 1, limit = 20 } = req.query;

    const query = { userId: req.user._id };

    if (search && typeof search === 'string' && search.trim()) {
      const regex = new RegExp(escapeRegExp(search.trim()), 'i');
      query.$or = [
        { name: regex },
        { description: regex },
        { 'trigger.configuration.appName': regex },
        { 'trigger.configuration.wifiSsid': regex },
        { 'trigger.configuration.networkName': regex }
      ];
    }

    if (enabled !== undefined) {
      if (enabled === 'true' || enabled === true) query.enabled = true;
      if (enabled === 'false' || enabled === false) query.enabled = false;
    }

    if (triggerType && typeof triggerType === 'string' && triggerType.trim()) {
      query['trigger.type'] = normalizeTriggerType(triggerType.trim());
    }

    if (category && typeof category === 'string' && category.trim() && category !== 'All') {
      query.category = category.trim();
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [total, automations] = await Promise.all([
      Automation.countDocuments(query),
      Automation.find(query)
        .sort({ priority: -1, createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean({ virtuals: true })
    ]);

    res.status(200).json({
      success: true,
      data: automations,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 0
      }
    });
  } catch (error) {
    next(error);
  }
}

export async function getAutomationById(req, res, next) {
  try {
    const automation = await Automation.findOne({ _id: req.params.id, userId: req.user._id });

    if (!automation) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Automation with ID "${req.params.id}" does not exist.`
        }
      });
    }

    res.status(200).json({
      success: true,
      data: automation
    });
  } catch (error) {
    next(error);
  }
}

export async function createAutomation(req, res, next) {
  try {
    const normalized = normalizeAutomationInput(req.body);
    if (validateSchedule(normalized.trigger, res)) return;
    if (validateDeviceTriggerConfiguration(normalized.trigger, res)) return;
    if (!(await ensureValidUserDevice(req.user._id, normalized.deviceId, res))) return;
    const webhookSecret = typeof normalized.webhookSecret === 'string' ? normalized.webhookSecret.trim() : '';
    delete normalized.webhookSecret;
    if (normalized.trigger?.type === 'webhook' && webhookSecret.length < 32) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'WEBHOOK_SECRET_REQUIRED',
          message: 'Webhook automations require a secret of at least 32 characters.'
        }
      });
    }

    const newAutomation = new Automation({ ...normalized, userId: req.user._id });
    if (normalized.trigger?.type === 'webhook') {
      newAutomation.webhookSecretHash = hashWebhookSecret(webhookSecret);
    }
    await newAutomation.validate();
    const saved = await newAutomation.save();
    refreshSchedules(req.user._id, 'created');

    res.status(201).json({
      success: true,
      data: saved
    });
  } catch (error) {
    next(error);
  }
}

export async function updateAutomation(req, res, next) {
  try {
    const automation = await Automation.findOne({
      _id: req.params.id,
      userId: req.user._id
    }).select('+webhookSecretHash');

    if (!automation) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Automation with ID "${req.params.id}" does not exist.`
        }
      });
    }

    if (
      typeof req.body?.baseSyncVersion === 'number' &&
      req.body.baseSyncVersion < (automation.syncVersion || 1)
    ) {
      return res.status(409).json({
        success: false,
        error: {
          code: 'SYNC_CONFLICT',
          message: 'This automation was updated on another device. Refresh before saving changes.',
          details: {
            serverSyncVersion: automation.syncVersion || 1,
            clientBaseSyncVersion: req.body.baseSyncVersion
          }
        }
      });
    }

    const updates = normalizeAutomationInput(req.body);
    if (validateSchedule(updates.trigger, res)) return;
    if (updates.trigger && validateDeviceTriggerConfiguration(updates.trigger, res)) return;
    if (updates.deviceId && !(await ensureValidUserDevice(req.user._id, updates.deviceId, res))) return;
    const webhookSecret = typeof updates.webhookSecret === 'string' ? updates.webhookSecret.trim() : '';
    delete updates.webhookSecret;

    const allowedFields = [
      'name',
      'description',
      'category',
      'enabled',
      'paused',
      'trigger',
      'conditionLogic',
      'conditions',
      'conditionGroups',
      'actions',
      'priority',
      'cooldownSeconds',
      'allowConcurrent',
      'executionLimit',
      'estimatedMinutesSaved',
      'deviceId',
      'deviceRoutingMode',
      'permissionsRequired'
    ];

    for (const field of allowedFields) {
      if (updates[field] !== undefined) {
        automation[field] = updates[field];
      }
    }

    if (updates.trigger?.type === 'webhook') {
      if (webhookSecret) {
        if (webhookSecret.length < 32) {
          return res.status(400).json({
            success: false,
            error: {
              code: 'WEBHOOK_SECRET_INVALID',
              message: 'Webhook secrets must contain at least 32 characters.'
            }
          });
        }
        automation.webhookSecretHash = hashWebhookSecret(webhookSecret);
      } else if (!automation.webhookSecretHash) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'WEBHOOK_SECRET_REQUIRED',
            message: 'Set a webhook secret before enabling this trigger.'
          }
        });
      }
    } else if (updates.trigger?.type) {
      automation.webhookSecretHash = undefined;
    }

    automation.syncVersion = (automation.syncVersion || 1) + 1;
    await automation.validate();
    const updated = await automation.save();
    if (!updated.enabled || updated.paused) {
      await cancelActiveExecutionsForAutomation(updated._id, req.user._id, 'Automation was disabled or paused.').catch(() => {});
    }
    refreshSchedules(req.user._id, 'updated');

    res.status(200).json({
      success: true,
      data: updated
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteAutomation(req, res, next) {
  try {
    const automation = await Automation.findOne({ _id: req.params.id, userId: req.user._id });

    if (!automation) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Automation with ID "${req.params.id}" does not exist.`
        }
      });
    }

    if (
      typeof req.body?.baseSyncVersion === 'number' &&
      req.body.baseSyncVersion < (automation.syncVersion || 1)
    ) {
      return res.status(409).json({
        success: false,
        error: {
          code: 'SYNC_CONFLICT',
          message: 'This automation was updated on another device. Refresh before saving changes.',
          details: {
            serverSyncVersion: automation.syncVersion || 1,
            clientBaseSyncVersion: req.body.baseSyncVersion
          }
        }
      });
    }

    await cancelActiveExecutionsForAutomation(automation._id, req.user._id, 'Automation was deleted.').catch(() => {});

    await Activity.updateMany(
      { automationId: automation._id, userId: req.user._id },
      { $set: { automationId: null, 'metadata.deletedAutomationName': automation.name } }
    );

    await automation.deleteOne();
    refreshSchedules(req.user._id, 'deleted');

    res.status(200).json({
      success: true,
      message: `Automation "${automation.name}" deleted successfully.`,
      data: {
        id: req.params.id
      }
    });
  } catch (error) {
    next(error);
  }
}

export async function setAutomationLifecycleState(req, res, next, stateUpdates) {
  try {
    const automation = await Automation.findOne({ _id: req.params.id, userId: req.user._id });
    if (!automation) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: `Automation with ID "${req.params.id}" does not exist.` }
      });
    }

    if (typeof stateUpdates.enabled === 'boolean') automation.enabled = stateUpdates.enabled;
    if (typeof stateUpdates.paused === 'boolean') automation.paused = stateUpdates.paused;
    automation.syncVersion = (automation.syncVersion || 1) + 1;
    await automation.save();

    if (!automation.enabled || automation.paused) {
      await cancelActiveExecutionsForAutomation(
        automation._id,
        req.user._id,
        automation.paused ? 'Automation was paused.' : 'Automation was disabled.'
      ).catch(() => {});
    }
    refreshSchedules(req.user._id, 'lifecycle');

    return res.status(200).json({ success: true, data: automation });
  } catch (error) {
    return next(error);
  }
}

export const enableAutomation = (req, res, next) =>
  setAutomationLifecycleState(req, res, next, { enabled: true, paused: false });

export const disableAutomation = (req, res, next) =>
  setAutomationLifecycleState(req, res, next, { enabled: false });

export const pauseAutomation = (req, res, next) =>
  setAutomationLifecycleState(req, res, next, { paused: true });

export const resumeAutomation = (req, res, next) =>
  setAutomationLifecycleState(req, res, next, { paused: false, enabled: true });

export async function duplicateAutomation(req, res, next) {
  try {
    const source = await Automation.findOne({ _id: req.params.id, userId: req.user._id }).lean();
    if (!source) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: `Automation with ID "${req.params.id}" does not exist.` }
      });
    }

    const clonedActions = (source.actions || []).map(({ _id, ...rest }, idx) => ({
      ...rest,
      order: typeof rest.order === 'number' ? rest.order : idx
    }));

    const copy = new Automation({
      userId: req.user._id,
      name: `${source.name} (Copy)`.slice(0, 140),
      description: source.description || '',
      category: source.category,
      enabled: true,
      paused: false,
      trigger: source.trigger,
      conditionLogic: source.conditionLogic || 'AND',
      conditions: source.conditions || [],
      conditionGroups: source.conditionGroups || [],
      actions: clonedActions,
      priority: source.priority ?? 5,
      cooldownSeconds: source.cooldownSeconds ?? 0,
      allowConcurrent: Boolean(source.allowConcurrent),
      executionLimit: source.executionLimit || {},
      estimatedMinutesSaved: source.estimatedMinutesSaved ?? 5,
      deviceId: source.deviceId || null,
      deviceRoutingMode: source.deviceId ? 'specific' : (source.deviceRoutingMode || 'recent_online'),
      permissionsRequired: source.permissionsRequired || []
    });

    await copy.validate();
    const saved = await copy.save();
    refreshSchedules(req.user._id, 'duplicated');

    return res.status(201).json({ success: true, data: saved });
  } catch (error) {
    return next(error);
  }
}
