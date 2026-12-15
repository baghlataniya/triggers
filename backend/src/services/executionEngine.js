import mongoose from 'mongoose';
import { Automation, normalizeActionType } from '../models/Automation.js';
import { User } from '../models/User.js';
import { Activity } from '../models/Activity.js';
import { Execution } from '../models/Execution.js';
import { Notification } from '../models/Notification.js';
import { UserSettings } from '../models/UserSettings.js';
import { Device } from '../models/Device.js';
import { recordAuditLog } from '../models/AuditLog.js';
import {
  isSensitiveAction,
  isValidHttpUrl,
  normalizeActionTree,
  validateActionTreeTargets,
  validateShellCommandTarget
} from '../utils/security.js';
import { executeAction, sleepAbortable } from './actionExecutor.js';
import { emitUserEvent } from './realtime.js';
import { sendDesktopPush } from './webPush.js';
import { buildEvaluationContext, evaluateConditions, evaluateSingleCondition } from './conditionEvaluator.js';
import { broadcastEmergencyStopToAgents, getOnlineAgentSocket, listConnectedDeviceIds, notifyAgentsPauseState } from './agentBridge.js';
import { notifyUser } from './notificationService.js';

const activeControllers = new Map(); // executionId -> { controller, userId }

function appendLog(execution, level, message) {
  execution.logs.push({ at: new Date(), level, message: String(message).slice(0, 1000) });
}

function toActivityLogs(execution) {
  const startedAt = execution.startedAt?.getTime() || Date.now();
  return execution.logs.map((log) => ({
    time: `${Math.max(0, log.at.getTime() - startedAt)}ms`,
    message: log.message,
    level: log.level === 'warn' ? 'warn' : log.level
  }));
}

export async function updateAutomationStats(execution, errorMessage = '') {
  const automation = await Automation.findOne({
    _id: execution.automationId,
    userId: execution.userId
  });
  if (!automation) return;

  if (execution.status !== 'cancelled') {
    const previousRuns = automation.runCount || 0;
    const previousSuccesses = Math.round(((automation.successRate ?? 100) * previousRuns) / 100);
    automation.runCount = previousRuns + 1;
    automation.lastRunAt = execution.completedAt;
    automation.successRate = Math.round(
      ((previousSuccesses + (execution.status === 'success' ? 1 : 0)) / automation.runCount) * 1000
    ) / 10;
  }

  if (execution.status === 'failed') {
    automation.errorState = {
      hasError: true,
      lastError: errorMessage.slice(0, 500),
      lastErrorAt: execution.completedAt
    };
  } else if (execution.status === 'success') {
    automation.errorState = {
      hasError: false,
      lastError: '',
      lastErrorAt: null
    };
  }

  await automation.save();
}

async function createActivity(execution, overrideStatus = null, overrideMessage = '') {
  const completedActions = execution.actionResults.filter((item) => item.status === 'success').length;
  const status = overrideStatus || (
    execution.status === 'success' ? 'success' : execution.status === 'cancelled' ? 'skipped' : 'failed'
  );
  const message = overrideMessage || (
    execution.status === 'success'
      ? `Execution completed successfully; ${completedActions} action(s) completed.`
      : execution.status === 'cancelled'
        ? 'Execution was cancelled.'
        : `Execution failed: ${execution.error || 'An action failed.'}`
  );

  try {
    const activity = await Activity.create({
      userId: execution.userId,
      automationId: execution.automationId,
      automationName: execution.automationName,
      status,
      durationMs: execution.durationMs,
      message,
      triggerSource: execution.triggerSource,
      metadata: {
        executionId: execution._id.toString(),
        executionStatus: execution.status,
        deviceId: execution.deviceId || '',
        actionsDispatched: completedActions,
        actionResults: execution.actionResults.map((item) => ({
          type: item.type,
          order: item.order,
          status: item.status,
          attempts: item.attempts ?? 1,
          durationMs: item.durationMs,
          result: item.result,
          error: item.error
        })),
        stepLogs: toActivityLogs(execution)
      }
    });
    execution.activityId = activity._id;
    await execution.save();
  } catch (error) {
    console.error(`[Execution] Could not write activity projection for ${execution._id}: ${error.message}`);
  }
}

async function dispatchSuccessfulExecutionPush(execution) {
  const claim = await Execution.findOneAndUpdate(
    {
      _id: execution._id,
      userId: execution.userId,
      status: 'success',
      desktopPushClaimedAt: null
    },
    { $set: { desktopPushClaimedAt: new Date() } },
    { new: false }
  ).select('_id').lean();

  if (!claim) return;

  const notification = await Notification.findOne({ executionId: execution._id })
    .sort({ createdAt: -1 })
    .lean();
  const delivery = await sendDesktopPush({
    userId: execution.userId,
    eventId: execution._id,
    title: notification?.title || `${execution.automationName} completed`,
    message: notification?.message || 'Status: Successful',
    status: 'success',
    url: '/activity'
  });
  console.info(
    `[Push] Execution ${execution._id} notification outcome=${delivery.outcome}, delivered=${delivery.delivered}/${delivery.total}.`
  );
}

async function finishExecution(execution, status, errorMessage = '', activityOverride = null) {
  execution.status = status;
  execution.error = errorMessage.slice(0, 1000);
  execution.completedAt = new Date();
  const startedAt = execution.startedAt?.getTime() ?? execution.createdAt?.getTime() ?? execution.completedAt.getTime();
  execution.durationMs = Math.max(0, execution.completedAt.getTime() - startedAt);
  execution.activeKey = undefined;
  appendLog(
    execution,
    status === 'success' ? 'info' : status === 'cancelled' ? 'warn' : 'error',
    activityOverride?.message || (
      status === 'success'
        ? 'Execution finished successfully.'
        : status === 'cancelled'
          ? 'Execution cancelled.'
          : `Execution failed: ${errorMessage || 'Unknown error.'}`
    )
  );

  await execution.save();
  try {
    await updateAutomationStats(execution, errorMessage);
  } catch (error) {
    console.error(`[Execution] Could not update automation statistics for ${execution._id}: ${error.message}`);
  }
  await createActivity(execution, activityOverride?.status, activityOverride?.message);
  emitUserEvent(execution.userId, 'execution.updated', {
    executionId: execution._id,
    automationId: execution.automationId,
    automationName: execution.automationName,
    triggerSource: execution.triggerSource,
    status: execution.status,
    completedAt: execution.completedAt
  });

  // Trigger workflow_failed workflows (guarded against self-loops and chained failure storms)
  if (
    status === 'failed' &&
    execution.triggerType !== 'workflow_failed' &&
    (execution.triggerChainDepth || 0) < 2
  ) {
    import('./eventProcessor.js')
      .then(({ processTriggerEvent }) =>
        processTriggerEvent({
          userId: execution.userId,
          triggerType: 'workflow_failed',
          eventId: `wf-failed-${execution._id.toString()}`,
          source: 'internal',
          sourceDeviceId: execution.deviceId || '',
          event: {
            sourceAutomationId: execution.automationId.toString(),
            sourceExecutionId: execution._id.toString(),
            failedAutomationId: execution.automationId.toString(),
            workflowName: execution.automationName,
            sourceTriggerSource: execution.triggerSource,
            status: 'failed',
            error: execution.error || errorMessage || 'Execution failed.',
            durationMs: execution.durationMs || 0,
            timestamp: execution.completedAt.toISOString(),
            triggerChainDepth: (execution.triggerChainDepth || 0) + 1
          }
        })
      )
      .catch((err) => {
        console.error(`[Execution] Could not dispatch workflow_failed trigger for ${execution._id}: ${err.message}`);
      });
  }
  if (status === 'success') {
    try {
      await dispatchSuccessfulExecutionPush(execution);
    } catch (error) {
      console.error(`[Push] Could not dispatch completion notification for execution ${execution._id}: ${error.message}`);
    }
    const hasStepNotification = await Notification.exists({ executionId: execution._id });
    if (!hasStepNotification) {
      const autMeta = await Automation.findById(execution.automationId).select('priority').lean().catch(() => null);
      const isImportant = (autMeta?.priority ?? 5) >= 7 || (execution.actionResults?.length || 0) >= 2;
      if (isImportant) {
        await notifyUser({
          userId: execution.userId,
          category: 'execution_success',
          severity: 'success',
          title: `Workflow completed: ${execution.automationName}`,
          message: `Finished ${execution.actionResults?.length || 1} action(s) in ${execution.durationMs || 0}ms via ${execution.triggerSource || 'trigger'}.`,
          automationId: execution.automationId,
          executionId: execution._id,
          deviceId: execution.deviceId || null,
          actionUrl: '/activity',
          dedupeKey: `exec-ok:${execution._id}`,
          dedupeWindowMs: 60 * 60 * 1000
        }).catch(() => {});
      }
    }
  } else if (status === 'failed') {
    await notifyUser({
      userId: execution.userId,
      category: 'execution_failure',
      severity: 'error',
      title: `Workflow failed: ${execution.automationName}`,
      message: errorMessage || 'Execution failed. Open Execution Activity for troubleshooting details.',
      automationId: execution.automationId,
      executionId: execution._id,
      deviceId: execution.deviceId || null,
      actionUrl: '/activity',
      dedupeKey: `exec-fail:${execution._id}`,
      dedupeWindowMs: 60 * 60 * 1000
    }).catch(() => {});
  }
}

async function executeExecution(executionId) {
  const execution = await Execution.findById(executionId).select('+userId +activeKey');
  if (!execution || execution.status !== 'pending') return;

  const controller = new AbortController();
  activeControllers.set(execution._id.toString(), {
    controller,
    userId: execution.userId.toString(),
    automationId: execution.automationId.toString()
  });
  execution.status = 'running';
  execution.startedAt = new Date();
  appendLog(execution, 'info', `Execution started from ${execution.triggerSource}.`);
  await execution.save();

  const overallTimeoutMs = 5 * 60 * 1000;
  const executionTimeout = setTimeout(() => {
    controller.abort();
  }, overallTimeoutMs);

  try {
    const [automation, settings, user, device] = await Promise.all([
      Automation.findOne({ _id: execution.automationId, userId: execution.userId }),
      UserSettings.findOne({ userId: execution.userId }),
      User.findById(execution.userId).select('fullName email').lean(),
      execution.deviceId
        ? Device.findOne({ userId: execution.userId, deviceId: execution.deviceId }).lean()
        : Device.findOne({ userId: execution.userId, status: 'online', revoked: { $ne: true } }).sort({ lastSeenAt: -1 }).lean()
    ]);

    if (!automation) throw new Error('Automation is no longer available to this user.');
    if (settings?.globalPaused) throw new Error('All automations are currently paused by user control.');
    if (!automation.enabled) throw new Error('Automation is disabled.');
    if (automation.paused) throw new Error('Automation is paused.');
    await automation.validate();

    const baseContext = buildEvaluationContext({
      user,
      automation,
      execution,
      triggerSource: execution.triggerSource,
      triggerContext: execution.triggerContext || {},
      device,
      settings
    });

    const conditionEval = evaluateConditions(automation.conditions, baseContext, {
      logic: automation.conditionLogic,
      conditionGroups: automation.conditionGroups
    });
    if (!conditionEval.passed) {
      const reason = `Skipped: condition "${conditionEval.failedCondition?.field || 'group'} ${conditionEval.failedCondition?.operator || ''} ${conditionEval.failedCondition?.value || ''}" was not met.`;
      appendLog(execution, 'warn', reason);
      await finishExecution(execution, 'cancelled', reason, { status: 'skipped', message: reason });
      return;
    }

    const orderedActions = automation.actions
      .map((action, index) => ({ action, index }))
      .sort((left, right) => (left.action.order ?? left.index) - (right.action.order ?? right.index));

    let lastActionOutcome = null;
    let hadNonFatalActionFailure = false;
    let totalRetries = 0;

    for (let index = 0; index < orderedActions.length; index += 1) {
      const { action } = orderedActions[index];
      if (controller.signal.aborted) {
        execution.actionResults.push({
          actionId: action._id?.toString() || '',
          type: action.type,
          order: index,
          status: 'cancelled'
        });
        for (const remaining of orderedActions.slice(index + 1)) {
          execution.actionResults.push({
            actionId: remaining.action._id?.toString() || '',
            type: remaining.action.type,
            order: remaining.index,
            status: 'skipped',
            error: 'Execution stopped before this action started.'
          });
        }
        await finishExecution(execution, 'cancelled', 'Execution cancelled by the user.');
        return;
      }

      const stepContext = buildEvaluationContext({
        user,
        automation,
        execution,
        triggerSource: execution.triggerSource,
        triggerContext: execution.triggerContext || {},
        device,
        settings,
        lastActionResult: lastActionOutcome
      });

      if (action.condition && action.condition.field && !evaluateSingleCondition(action.condition, stepContext)) {
        execution.actionResults.push({
          actionId: action._id?.toString() || '',
          type: action.type,
          order: index,
          status: 'skipped',
          attempts: 0,
          result: `Skipped because step condition (${action.condition.field}) evaluated false.`
        });
        appendLog(execution, 'info', `Action ${index + 1} (${action.type}) skipped by step condition.`);
        await execution.save();
        continue;
      }

      if (action.delayMs && action.delayMs > 0) {
        appendLog(execution, 'info', `Action ${index + 1} (${action.type}) waiting ${action.delayMs}ms before execution.`);
        await sleepAbortable(action.delayMs, controller.signal);
      }

      const startedAt = new Date();
      execution.actionResults.push({
        actionId: action._id?.toString() || '',
        type: action.type,
        order: index,
        status: 'running',
        attempts: 1,
        startedAt
      });
      const result = execution.actionResults[execution.actionResults.length - 1];
      appendLog(execution, 'info', `Action ${index + 1} (${action.type}) started.`);
      await execution.save();

      const maxRetries = Math.min(3, Math.max(0, Number(action.retryCount) || 0));
      let attempt = 0;
      let lastError = null;
      let succeededSummary = null;
      const actionMetaOut = {};

      while (attempt <= maxRetries) {
        attempt += 1;
        if (attempt > 1) totalRetries += 1;
        result.attempts = attempt;
        execution.retryCount = totalRetries;
        try {
          succeededSummary = await executeAction({
            action,
            automation,
            execution,
            signal: controller.signal,
            settings,
            context: stepContext,
            metaOut: actionMetaOut
          });
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          if (controller.signal.aborted) break;
          if (attempt <= maxRetries) {
            if (error?.permanent === true) {
              appendLog(execution, 'warn', `Action ${index + 1} (${action.type}) failed permanently (${error.message}); skipping remaining retries.`);
              break;
            }
            const retryWait = Math.min(30_000, Math.max(250, Number(action.retryDelayMs) || 1000));
            appendLog(execution, 'warn', `Action ${index + 1} attempt ${attempt} failed (${error.message}); retrying in ${retryWait}ms.`);
            await sleepAbortable(retryWait, controller.signal);
          }
        }
      }

      if (!lastError && !controller.signal.aborted) {
        result.status = 'success';
        result.result = succeededSummary;
        result.completedAt = new Date();
        result.durationMs = result.completedAt.getTime() - startedAt.getTime();
        if (Object.keys(actionMetaOut).length > 0) {
          result.metadata = actionMetaOut;
        }
        lastActionOutcome = {
          status: 'success',
          type: action.type,
          result: succeededSummary,
          data: actionMetaOut,
          isRunning: actionMetaOut.isRunning
        };
        appendLog(execution, 'info', `Action ${index + 1} (${action.type}) completed.`);
        await execution.save();
      } else {
        const failureMsg = lastError?.message || 'Action failed.';
        result.status = controller.signal.aborted ? 'cancelled' : 'failed';
        result.error = failureMsg;
        result.completedAt = new Date();
        result.durationMs = result.completedAt.getTime() - startedAt.getTime();
        lastActionOutcome = { status: result.status, type: action.type, error: failureMsg };
        appendLog(execution, controller.signal.aborted ? 'warn' : 'error', `Action ${index + 1} (${action.type}) ${result.status}: ${failureMsg}`);

        if (!controller.signal.aborted && action.onError === 'continue') {
          hadNonFatalActionFailure = true;
          await execution.save();
          continue;
        }

        for (const remaining of orderedActions.slice(index + 1)) {
          execution.actionResults.push({
            actionId: remaining.action._id?.toString() || '',
            type: remaining.action.type,
            order: remaining.index,
            status: 'skipped',
            error: 'Skipped because an earlier action failed.'
          });
        }
        await finishExecution(
          execution,
          controller.signal.aborted ? 'cancelled' : 'failed',
          result.error
        );
        return;
      }
    }

    if (hadNonFatalActionFailure) {
      await finishExecution(execution, 'success', '', {
        status: 'warning',
        message: 'Completed with one or more non-fatal step errors (onError=continue).'
      });
    } else {
      await finishExecution(execution, 'success');
    }
  } catch (error) {
    if (execution.status === 'pending' || execution.status === 'running') {
      await finishExecution(
        execution,
        controller.signal.aborted ? 'cancelled' : 'failed',
        error.message || 'Execution failed.'
      );
    }
  } finally {
    clearTimeout(executionTimeout);
    activeControllers.delete(execution._id.toString());
  }
}

export async function resolveTargetDevicesForTrigger({
  userId,
  automation,
  overrideDeviceId = ''
}) {
  if (overrideDeviceId) {
    return [overrideDeviceId];
  }
  if (automation.deviceId) {
    return [automation.deviceId];
  }
  const connectedIds = new Set(listConnectedDeviceIds(userId));
  const onlineDevices = await Device.find({
    userId,
    status: 'online',
    revoked: { $ne: true }
  })
    .sort({ lastSeenAt: -1, deviceId: 1 })
    .select('deviceId')
    .lean();

  const activeOrdered = onlineDevices
    .map((d) => d.deviceId)
    .filter((id) => connectedIds.has(id));
  const candidates = activeOrdered.length > 0 ? activeOrdered : onlineDevices.map((d) => d.deviceId);

  if (automation.deviceRoutingMode === 'all_online' && candidates.length > 0) {
    return candidates;
  }
  return [candidates[0] || ''];
}

export async function startExecution({
  automation,
  userId,
  triggerSource = 'manual',
  triggerContext = {},
  deviceId = '',
  dedupeKey,
  triggerChainDepth = 0,
  sourceExecutionId = '',
  retriedFromExecutionId = null
}) {
  const settings = await UserSettings.findOne({ userId }).lean();
  if (settings?.globalPaused) {
    const error = new Error('All automations are paused. Resume automations before running workflows.');
    error.code = 'AUTOMATIONS_PAUSED';
    throw error;
  }

  if (!automation.enabled) {
    const error = new Error('Disabled automations cannot be executed.');
    error.code = 'AUTOMATION_DISABLED';
    throw error;
  }

  if (automation.paused) {
    const error = new Error('Paused automations cannot be executed until resumed.');
    error.code = 'AUTOMATION_PAUSED';
    throw error;
  }

  if (
    triggerSource !== 'manual' &&
    triggerSource !== 'retry' &&
    automation.cooldownSeconds > 0 &&
    automation.lastTriggeredAt &&
    Date.now() - new Date(automation.lastTriggeredAt).getTime() < automation.cooldownSeconds * 1000
  ) {
    const error = new Error(`Automation "${automation.name}" is in cooldown (${automation.cooldownSeconds}s).`);
    error.code = 'COOLDOWN_ACTIVE';
    throw error;
  }

  await automation.validate();
  if (!automation.actions?.length) throw new Error('Automation must contain at least one action.');

  let resolvedDeviceId = deviceId || automation.deviceId || '';
  if (!resolvedDeviceId) {
    const targets = await resolveTargetDevicesForTrigger({ userId, automation });
    resolvedDeviceId = targets[0] || '';
  }

  const activeScopeKey = automation.allowConcurrent
    ? undefined
    : (resolvedDeviceId ? `${automation._id.toString()}:${resolvedDeviceId}` : automation._id.toString());

  try {
    const execution = await Execution.create({
      automationId: automation._id,
      automationName: automation.name,
      userId,
      deviceId: resolvedDeviceId,
      triggerType: automation.trigger.type,
      triggerSource,
      triggerContext,
      triggeredAt: new Date(),
      status: 'pending',
      dedupeKey,
      activeKey: activeScopeKey,
      triggerChainDepth,
      sourceExecutionId,
      retriedFromExecutionId,
      logs: [{ at: new Date(), level: 'info', message: 'Execution queued.' }]
    });

    await Automation.updateOne(
      { _id: automation._id },
      { $set: { lastTriggeredAt: new Date() } }
    ).catch(() => {});

    setImmediate(() => {
      executeExecution(execution._id).catch((error) => {
        console.error(`[Execution] Worker failed for ${execution._id}: ${error.message}`);
      });
    });
    return { execution, duplicate: false };
  } catch (error) {
    if (error.code !== 11000) throw error;
    if (dedupeKey) {
      const existing = await Execution.findOne({ dedupeKey }).select('+dedupeKey');
      if (existing) return { execution: existing, duplicate: true };
    }
    const conflict = new Error('This automation already has an execution in progress.');
    conflict.code = 'EXECUTION_IN_PROGRESS';
    throw conflict;
  }
}

export async function retryExecution(execution, userId) {
  if (!execution) {
    const error = new Error('Execution was not found.');
    error.code = 'NOT_FOUND';
    throw error;
  }
  if (!['failed', 'cancelled'].includes(execution.status)) {
    const error = new Error('Only failed or cancelled executions can be retried.');
    error.code = 'EXECUTION_NOT_RETRYABLE';
    throw error;
  }
  const automation = await Automation.findOne({
    _id: execution.automationId,
    userId
  });
  if (!automation) {
    const error = new Error('Automation for this execution no longer exists.');
    error.code = 'NOT_FOUND';
    throw error;
  }

  return startExecution({
    automation,
    userId,
    triggerSource: 'retry',
    triggerContext: execution.triggerContext || {},
    deviceId: execution.deviceId || automation.deviceId || '',
    retriedFromExecutionId: execution.retriedFromExecutionId || execution._id
  });
}

export async function cancelActiveExecutionsForAutomation(automationId, userId, reason = 'Automation was disabled or deleted.') {
  const autoIdStr = automationId.toString();
  const uid = userId.toString();

  for (const [, entry] of activeControllers.entries()) {
    if (entry.userId === uid && entry.automationId === autoIdStr) {
      entry.controller.abort();
    }
  }

  const stranded = await Execution.find({
    automationId,
    userId,
    status: { $in: ['pending', 'running'] }
  }).select('+userId +activeKey');

  for (const exec of stranded) {
    if (!activeControllers.has(exec._id.toString())) {
      await finishExecution(exec, 'cancelled', reason);
    }
  }
}

export async function cancelExecution(execution) {
  const id = execution._id.toString();
  if (!['pending', 'running'].includes(execution.status)) {
    const error = new Error('Only pending or running executions can be cancelled.');
    error.code = 'EXECUTION_NOT_CANCELLABLE';
    throw error;
  }

  const entry = activeControllers.get(id);
  if (entry?.controller) {
    entry.controller.abort();
  } else {
    await finishExecution(execution, 'cancelled', 'Execution cancelled by the user.');
  }

  return execution;
}

export async function emergencyStopForUser(userId) {
  const uid = userId.toString();
  const now = new Date();

  const settings = await UserSettings.findOneAndUpdate(
    { userId },
    { $set: { globalPaused: true, emergencyStoppedAt: now } },
    { new: true, upsert: true }
  );

  let abortedActiveCount = 0;
  for (const [, entry] of activeControllers.entries()) {
    if (entry.userId === uid) {
      entry.controller.abort();
      abortedActiveCount += 1;
    }
  }

  const pendingOrStranded = await Execution.find({
    userId,
    status: { $in: ['pending', 'running'] }
  }).select('+userId +activeKey');

  for (const exec of pendingOrStranded) {
    if (!activeControllers.has(exec._id.toString())) {
      await finishExecution(exec, 'cancelled', 'Cancelled by Emergency Stop.');
    }
  }

  const agentsNotified = broadcastEmergencyStopToAgents(uid, 'Emergency Stop activated by user');
  notifyAgentsPauseState(uid, true);

  await recordAuditLog({
    userId,
    action: 'emergency_stop',
    category: 'security',
    outcome: 'allowed',
    summary: `Emergency stop activated: global pause enabled, ${abortedActiveCount} active run(s) aborted, ${agentsNotified} agent(s) notified.`
  });

  emitUserEvent(userId, 'system.emergency_stop', {
    globalPaused: true,
    emergencyStoppedAt: now.toISOString(),
    abortedActiveCount
  });

  return {
    globalPaused: settings.globalPaused,
    emergencyStoppedAt: settings.emergencyStoppedAt,
    abortedActiveCount,
    agentsNotified
  };
}

export async function setGlobalPauseForUser(userId, paused) {
  const settings = await UserSettings.findOneAndUpdate(
    { userId },
    { $set: { globalPaused: Boolean(paused) } },
    { new: true, upsert: true }
  );
  notifyAgentsPauseState(userId.toString(), Boolean(paused));
  await recordAuditLog({
    userId,
    action: paused ? 'global_pause' : 'global_resume',
    category: 'security',
    outcome: 'allowed',
    summary: paused ? 'Global automation execution paused.' : 'Global automation execution resumed.'
  });
  emitUserEvent(userId, 'system.pause_changed', { globalPaused: Boolean(paused) });
  return settings;
}

export async function executeDirectActions({
  userId,
  actions = [],
  commandName = 'AI Direct Command',
  deviceId = '',
  approveSensitiveActions = false
}) {
  const startedAt = Date.now();
  const settings = await UserSettings.findOne({ userId }).lean();
  if (settings?.globalPaused) {
    const err = new Error('Global emergency pause is active. Resume automations before executing direct commands.');
    err.status = 409;
    err.code = 'GLOBAL_PAUSED';
    throw err;
  }

  const onlineAgent = getOnlineAgentSocket(userId, deviceId || null);
  const resolvedDeviceId = deviceId || onlineAgent?.deviceId || '';
  const controller = new AbortController();
  const context = await buildEvaluationContext({
    userId,
    deviceId: resolvedDeviceId,
    triggerSource: 'AI Assistant (Direct Command)',
    triggerEvent: {}
  });

  const syntheticAutomation = {
    _id: new mongoose.Types.ObjectId(),
    name: String(commandName || 'AI Direct Command').slice(0, 140),
    deviceId: resolvedDeviceId
  };
  const syntheticExecution = {
    _id: new mongoose.Types.ObjectId(),
    userId,
    deviceId: resolvedDeviceId,
    triggerChainDepth: 0
  };

  const normalizedActions = normalizeActionTree(actions, {
    normalizeType: normalizeActionType,
    approveSensitiveActions: Boolean(approveSensitiveActions),
    requireConsent: true,
    preserveExtraFields: true
  });
  const nestedTargetErrors = validateActionTreeTargets(normalizedActions);
  if (nestedTargetErrors.length > 0) {
    const err = new Error(nestedTargetErrors[0]);
    err.status = 400;
    err.code = 'INVALID_ACTION_TARGET';
    throw err;
  }

  const actionResults = [];
  let overallStatus = 'success';
  let errorMessage = '';

  for (let i = 0; i < normalizedActions.length; i += 1) {
    const raw = normalizedActions[i] || {};
    const normalizedType = raw.type;
    const target = String(raw.target || '').trim();
    const sensitive = isSensitiveAction({ type: normalizedType, requiresConsent: raw.requiresConsent });

    const action = {
      _id: new mongoose.Types.ObjectId(),
      order: i,
      type: normalizedType,
      target,
      label: String(raw.label || '').trim(),
      configuration: raw.configuration || {},
      requiresConsent: sensitive,
      consentGranted: sensitive ? Boolean(approveSensitiveActions || raw.consentGranted) : false
    };

    if (sensitive && !action.consentGranted) {
      const consentErr = new Error(`Explicit confirmation is required for sensitive action "${normalizedType}".`);
      consentErr.status = 403;
      consentErr.code = 'CONSENT_REQUIRED';
      throw consentErr;
    }

    const stepStarted = Date.now();
    try {
      if ((normalizedType === 'open_url' || normalizedType === 'http_request') && !isValidHttpUrl(target)) {
        throw new Error(`Invalid HTTP(S) URL target: "${target}".`);
      }
      if (normalizedType === 'shell_command') {
        const check = validateShellCommandTarget(target);
        if (!check.valid) throw new Error(check.reason);
      }

      const metaOut = {};
      const resultText = await executeAction({
        action,
        automation: syntheticAutomation,
        execution: syntheticExecution,
        signal: controller.signal,
        settings,
        context,
        metaOut
      });
      actionResults.push({
        type: normalizedType,
        target,
        label: action.label,
        status: 'success',
        durationMs: Math.max(0, Date.now() - stepStarted),
        result: String(resultText || 'Completed.'),
        error: ''
      });
    } catch (err) {
      overallStatus = 'failed';
      errorMessage = err.message || `Action "${normalizedType}" failed.`;
      actionResults.push({
        type: normalizedType,
        target,
        label: action.label,
        status: 'failed',
        durationMs: Math.max(0, Date.now() - stepStarted),
        result: '',
        error: errorMessage
      });
      break;
    }
  }

  const durationMs = Math.max(0, Date.now() - startedAt);
  const summaryMessage = overallStatus === 'success'
    ? actionResults.map((a) => a.result).filter(Boolean).join(' | ') || `${syntheticAutomation.name} executed.`
    : `Direct command failed: ${errorMessage}`;

  try {
    const activity = await Activity.create({
      userId,
      automationId: null,
      automationName: syntheticAutomation.name,
      status: overallStatus === 'success' ? 'success' : 'failed',
      durationMs,
      message: summaryMessage.slice(0, 990),
      triggerSource: 'AI Assistant (Direct Command)',
      metadata: {
        executionMode: 'direct',
        deviceId: resolvedDeviceId,
        actionResults
      }
    });
    emitUserEvent(userId, 'activity.created', activity);
  } catch {
    // Non-fatal activity logging error
  }

  await recordAuditLog({
    userId,
    deviceId: resolvedDeviceId || null,
    action: 'ai_direct_command',
    category: 'ai',
    outcome: overallStatus === 'success' ? 'allowed' : 'error',
    summary: summaryMessage.slice(0, 480),
    details: { commandName: syntheticAutomation.name, actionCount: actionResults.length, status: overallStatus }
  }).catch(() => {});

  return {
    status: overallStatus,
    commandName: syntheticAutomation.name,
    deviceId: resolvedDeviceId || null,
    agentConnected: Boolean(onlineAgent),
    durationMs,
    error: errorMessage || null,
    actionResults
  };
}

export async function recoverInterruptedExecutions({ startup = false } = {}) {
  const query = startup
    ? { status: { $in: ['pending', 'running'] } }
    : { status: { $in: ['pending', 'running'] }, createdAt: { $lt: new Date(Date.now() - 60 * 1000) } };
  const interrupted = await Execution.find(query).select('+userId +activeKey');

  for (const execution of interrupted) {
    try {
      await finishExecution(execution, 'failed', 'Execution was interrupted by a server restart.');
    } catch (error) {
      console.error(`[Execution] Could not recover interrupted execution ${execution._id}: ${error.message}`);
      throw error;
    }
  }
}
