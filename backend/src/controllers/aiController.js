import { Automation, normalizeActionType } from '../models/Automation.js';
import { Activity } from '../models/Activity.js';
import { Device } from '../models/Device.js';
import { recordAuditLog } from '../models/AuditLog.js';
import { getAiProviderStatus, interpretAutomationPrompt } from '../services/aiService.js';
import { cancelActiveExecutionsForAutomation, executeDirectActions, startExecution } from '../services/executionEngine.js';
import { syncAutomationSchedules } from '../services/scheduler.js';
import { flattenActionTree, isSensitiveAction, normalizeActionTree } from '../utils/security.js';

export function getAiStatus(req, res) {
  return res.status(200).json({
    success: true,
    data: getAiProviderStatus()
  });
}

export async function interpretPrompt(req, res, next) {
  try {
    const {
      prompt,
      conversationHistory = [],
      activeProposal = null,
      lastReferencedId = null
    } = req.body || {};

    if (typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_PROMPT', message: 'Provide a natural-language prompt describing your workflow.' }
      });
    }

    const result = await interpretAutomationPrompt({
      userId: req.user._id,
      prompt,
      conversationHistory,
      activeProposal,
      lastReferencedId
    });

    if (result.intent === 'error') {
      return res.status(422).json({
        success: false,
        error: { code: 'AI_INTERPRET_FAILED', message: result.error }
      });
    }

    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return next(error);
  }
}

export async function executeAiCommand(req, res, next) {
  try {
    const {
      actions = [],
      commandName = 'AI Direct Command',
      deviceId = '',
      approveSensitiveActions = false
    } = req.body || {};

    if (!Array.isArray(actions) || actions.length === 0 || actions.length > 10) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_ACTIONS', message: 'Provide between 1 and 10 valid actions to execute directly.' }
      });
    }

    const trimmedDeviceId = typeof deviceId === 'string' ? deviceId.trim() : '';
    if (trimmedDeviceId) {
      const ownedDevice = await Device.findOne({ userId: req.user._id, deviceId: trimmedDeviceId, revokedAt: null })
        .select('_id')
        .lean();
      if (!ownedDevice) {
        return res.status(404).json({
          success: false,
          error: { code: 'DEVICE_NOT_FOUND', message: `Target device "${trimmedDeviceId}" is not paired to your account.` }
        });
      }
    }

    const result = await executeDirectActions({
      userId: req.user._id,
      actions,
      commandName,
      deviceId: trimmedDeviceId,
      approveSensitiveActions: Boolean(approveSensitiveActions)
    });

    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error.code === 'CONSENT_REQUIRED') {
      return res.status(403).json({
        success: false,
        error: { code: error.code, message: error.message }
      });
    }
    if (error.code === 'GLOBAL_PAUSED') {
      return res.status(409).json({
        success: false,
        error: { code: error.code, message: error.message }
      });
    }
    return next(error);
  }
}

export async function applyAiProposal(req, res, next) {
  try {
    const {
      intent = 'create',
      manageAction = '',
      targetAutomationId = null,
      proposedAutomation,
      approveSensitiveActions = false
    } = req.body || {};

    if (intent === 'manage') {
      if (!targetAutomationId) {
        return res.status(400).json({
          success: false,
          error: { code: 'TARGET_REQUIRED', message: 'targetAutomationId is required for workflow management actions.' }
        });
      }
      const target = await Automation.findOne({ _id: targetAutomationId, userId: req.user._id });
      if (!target) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Target automation was not found.' }
        });
      }

      if (manageAction === 'run') {
        const unapproved = flattenActionTree(target.actions || []).some(
          (a) => isSensitiveAction(a) && !a.consentGranted
        );
        if (!approveSensitiveActions && unapproved) {
          return res.status(403).json({
            success: false,
            error: { code: 'CONSENT_REQUIRED', message: 'Sensitive workflow execution requires explicit approval.' }
          });
        }
        const { execution, duplicate } = await startExecution({
          automation: target,
          userId: req.user._id,
          deviceId: target.deviceId || '',
          triggerSource: 'ai-assistant'
        });
        return res.status(202).json({
          success: true,
          data: { action: 'run', automation: target, execution, duplicate }
        });
      }

      if (manageAction === 'delete') {
        if (!approveSensitiveActions) {
          return res.status(403).json({
            success: false,
            error: { code: 'CONSENT_REQUIRED', message: 'Explicit confirmation is required to delete an automation.' }
          });
        }
        await cancelActiveExecutionsForAutomation(target._id, req.user._id, 'Deleted via AI Assistant.').catch(() => {});
        await Activity.updateMany(
          { automationId: target._id, userId: req.user._id },
          { $set: { automationId: null, 'metadata.deletedAutomationName': target.name } }
        );
        await target.deleteOne();
        syncAutomationSchedules().catch(() => {});
        return res.status(200).json({ success: true, data: { action: 'delete', deletedId: targetAutomationId } });
      }

      if (manageAction === 'duplicate') {
        const clonedActions = (target.actions || []).map((a, idx) => ({
          ...(a.toObject?.() || a),
          _id: undefined,
          order: typeof a.order === 'number' ? a.order : idx
        }));
        const copy = await Automation.create({
          userId: req.user._id,
          name: `${target.name} (Copy)`.slice(0, 140),
          description: target.description,
          category: target.category,
          enabled: true,
          paused: false,
          trigger: target.trigger,
          conditionLogic: target.conditionLogic || 'AND',
          conditions: target.conditions || [],
          conditionGroups: target.conditionGroups || [],
          actions: clonedActions,
          priority: target.priority ?? 5,
          cooldownSeconds: target.cooldownSeconds ?? 0,
          deviceId: target.deviceId || null
        });
        syncAutomationSchedules().catch(() => {});
        return res.status(201).json({ success: true, data: { action: 'duplicate', automation: copy } });
      }

      if (manageAction === 'pause') target.paused = true;
      else if (manageAction === 'resume') {
        target.paused = false;
        target.enabled = true;
      } else if (manageAction === 'disable') target.enabled = false;
      else if (manageAction === 'enable') {
        target.enabled = true;
        target.paused = false;
      } else {
        return res.status(400).json({
          success: false,
          error: { code: 'UNSUPPORTED_MANAGE_ACTION', message: `Unsupported AI manage action "${manageAction}".` }
        });
      }

      target.syncVersion = (target.syncVersion || 1) + 1;
      await target.save();
      if (!target.enabled || target.paused) {
        await cancelActiveExecutionsForAutomation(target._id, req.user._id, 'Updated via AI Assistant.').catch(() => {});
      }
      syncAutomationSchedules().catch(() => {});
      return res.status(200).json({ success: true, data: { action: manageAction, automation: target } });
    }

    if (!proposedAutomation || typeof proposedAutomation !== 'object') {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_PROPOSAL', message: 'A proposed automation payload is required.' }
      });
    }

    const actions = Array.isArray(proposedAutomation.actions)
      ? normalizeActionTree(proposedAutomation.actions, {
          normalizeType: normalizeActionType,
          approveSensitiveActions: Boolean(approveSensitiveActions),
          requireConsent: true,
          preserveExtraFields: true
        })
      : [];

    const requestedDeviceId = proposedAutomation.deviceId ? String(proposedAutomation.deviceId).trim() : '';
    if (requestedDeviceId) {
      const ownedDevice = await Device.findOne({ userId: req.user._id, deviceId: requestedDeviceId, revokedAt: null })
        .select('_id')
        .lean();
      if (!ownedDevice) {
        return res.status(404).json({
          success: false,
          error: { code: 'DEVICE_NOT_FOUND', message: `Target device "${requestedDeviceId}" is not paired to your account.` }
        });
      }
    }

    if (intent === 'edit' && targetAutomationId) {
      const existing = await Automation.findOne({ _id: targetAutomationId, userId: req.user._id });
      if (!existing) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Target automation to edit was not found.' }
        });
      }

      const fields = [
        'name',
        'description',
        'category',
        'enabled',
        'paused',
        'trigger',
        'conditionLogic',
        'conditions',
        'conditionGroups',
        'cooldownSeconds',
        'priority',
        'allowConcurrent',
        'deviceId',
        'deviceRoutingMode'
      ];
      for (const field of fields) {
        if (proposedAutomation[field] !== undefined) {
          existing[field] = proposedAutomation[field];
        }
      }
      if (requestedDeviceId) {
        existing.deviceId = requestedDeviceId;
        existing.deviceRoutingMode = 'specific';
      } else if (proposedAutomation.deviceId === null) {
        existing.deviceId = null;
        if (!existing.deviceRoutingMode || existing.deviceRoutingMode === 'specific') {
          existing.deviceRoutingMode = 'recent_online';
        }
      }
      if (actions.length > 0) existing.actions = actions;
      existing.syncVersion = (existing.syncVersion || 1) + 1;

      await existing.validate();
      const updated = await existing.save();
      syncAutomationSchedules().catch(() => {});

      await recordAuditLog({
        userId: req.user._id,
        action: 'ai_automation_applied',
        category: 'ai',
        outcome: 'allowed',
        summary: `AI updated automation "${updated.name}".`,
        details: { intent: 'edit', automationId: updated._id.toString() }
      });

      return res.status(200).json({ success: true, data: updated });
    }

    const created = new Automation({
      ...proposedAutomation,
      deviceId: requestedDeviceId || null,
      deviceRoutingMode: requestedDeviceId
        ? 'specific'
        : (['recent_online', 'all_online'].includes(proposedAutomation.deviceRoutingMode)
            ? proposedAutomation.deviceRoutingMode
            : 'recent_online'),
      actions,
      userId: req.user._id
    });
    await created.validate();
    const saved = await created.save();
    syncAutomationSchedules().catch(() => {});

    await recordAuditLog({
      userId: req.user._id,
      action: 'ai_automation_applied',
      category: 'ai',
      outcome: 'allowed',
      summary: `AI created automation "${saved.name}".`,
      details: { intent: 'create', automationId: saved._id.toString() }
    });

    return res.status(201).json({ success: true, data: saved });
  } catch (error) {
    if (error.code === 'CONSENT_REQUIRED') {
      return res.status(403).json({
        success: false,
        error: { code: error.code, message: error.message }
      });
    }
    return next(error);
  }
}
