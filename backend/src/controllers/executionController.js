import { Execution } from '../models/Execution.js';
import { Automation } from '../models/Automation.js';
import { Device } from '../models/Device.js';
import { cancelExecution, resolveTargetDevicesForTrigger, retryExecution, startExecution } from '../services/executionEngine.js';
import { recordActivityObservation } from '../services/patternService.js';

export async function runAutomation(req, res, next) {
  try {
    const automation = await Automation.findOne({
      _id: req.params.id,
      userId: req.user._id
    });
    if (!automation) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Automation was not found.' }
      });
    }

    const overrideDeviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
    if (overrideDeviceId) {
      const ownedDevice = await Device.findOne({
        userId: req.user._id,
        deviceId: overrideDeviceId,
        revoked: { $ne: true }
      }).select('deviceId').lean();
      if (!ownedDevice) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_DEVICE', message: `Target device "${overrideDeviceId}" was not found or is revoked.` }
        });
      }
    }

    const targetDevices = await resolveTargetDevicesForTrigger({
      userId: req.user._id,
      automation,
      overrideDeviceId
    });

    const started = [];
    for (const targetDeviceId of targetDevices) {
      const out = await startExecution({
        automation,
        userId: req.user._id,
        deviceId: targetDeviceId,
        triggerSource: 'manual'
      });
      started.push(out);
    }

    const primary = started[0];
    recordActivityObservation({
      userId: req.user._id,
      deviceId: primary?.execution?.deviceId || automation.deviceId || '',
      eventType: 'manual_run',
      appName: automation.name,
      category: automation.category || 'General'
    }).catch(() => {});

    res.status(202).json({
      success: true,
      data: {
        execution: primary.execution,
        executions: started.map((s) => s.execution),
        duplicate: primary.duplicate
      }
    });
  } catch (error) {
    if (
      error.code === 'AUTOMATION_DISABLED' ||
      error.code === 'AUTOMATION_PAUSED' ||
      error.code === 'EXECUTION_IN_PROGRESS' ||
      error.code === 'AUTOMATIONS_PAUSED'
    ) {
      return res.status(409).json({
        success: false,
        error: { code: error.code, message: error.message }
      });
    }
    next(error);
  }
}

export async function getExecution(req, res, next) {
  try {
    const execution = await Execution.findOne({
      _id: req.params.id,
      userId: req.user._id
    });
    if (!execution) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Execution was not found.' }
      });
    }
    res.status(200).json({ success: true, data: execution });
  } catch (error) {
    next(error);
  }
}

export async function getExecutionStats(req, res, next) {
  try {
    const [stats] = await Execution.aggregate([
      { $match: { userId: req.user._id } },
      {
        $group: {
          _id: null,
          totalRuns: { $sum: 1 },
          successfulRuns: { $sum: { $cond: [{ $eq: ['$status', 'success'] }, 1, 0] } },
          failedRuns: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
          cancelledRuns: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
          pendingRuns: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          runningRuns: { $sum: { $cond: [{ $eq: ['$status', 'running'] }, 1, 0] } },
          avgDurationMs: {
            $avg: {
              $cond: [
                { $in: ['$status', ['success', 'failed', 'cancelled']] },
                '$durationMs',
                null
              ]
            }
          }
        }
      },
      {
        $project: {
          _id: 0,
          totalRuns: 1,
          successfulRuns: 1,
          failedRuns: 1,
          cancelledRuns: 1,
          pendingRuns: 1,
          runningRuns: 1,
          avgDurationMs: { $ifNull: [{ $round: ['$avgDurationMs', 0] }, 0] },
          successRate: {
            $cond: [
              { $gt: ['$totalRuns', 0] },
              { $round: [{ $multiply: [{ $divide: ['$successfulRuns', '$totalRuns'] }, 100] }, 1] },
              0
            ]
          }
        }
      }
    ]);

    res.status(200).json({
      success: true,
      data: stats || {
        totalRuns: 0,
        successfulRuns: 0,
        failedRuns: 0,
        cancelledRuns: 0,
        pendingRuns: 0,
        runningRuns: 0,
        avgDurationMs: 0,
        successRate: 0
      }
    });
  } catch (error) {
    next(error);
  }
}

export async function cancelExecutionById(req, res, next) {
  try {
    const execution = await Execution.findOne({
      _id: req.params.id,
      userId: req.user._id
    }).select('+activeKey +userId');
    if (!execution) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Execution was not found.' }
      });
    }

    const updated = await cancelExecution(execution);
    res.status(200).json({ success: true, data: updated });
  } catch (error) {
    if (error.code === 'EXECUTION_NOT_CANCELLABLE') {
      return res.status(409).json({
        success: false,
        error: { code: error.code, message: error.message }
      });
    }
    next(error);
  }
}

export async function listExecutions(req, res, next) {
  try {
    const { automationId, status, deviceId, page = 1, limit = 25 } = req.query;
    const query = { userId: req.user._id };

    if (automationId && typeof automationId === 'string' && automationId.trim()) {
      query.automationId = automationId.trim();
    }
    if (status && typeof status === 'string' && status.trim() && status !== 'all') {
      query.status = status.trim().toLowerCase();
    }
    if (deviceId && typeof deviceId === 'string' && deviceId.trim()) {
      query.deviceId = deviceId.trim();
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
    const skip = (pageNum - 1) * limitNum;

    const [total, executions] = await Promise.all([
      Execution.countDocuments(query),
      Execution.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean({ virtuals: true })
    ]);

    return res.status(200).json({
      success: true,
      data: executions,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 0
      }
    });
  } catch (error) {
    return next(error);
  }
}

export async function retryExecutionById(req, res, next) {
  try {
    const execution = await Execution.findOne({
      _id: req.params.id,
      userId: req.user._id
    });
    if (!execution) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Execution was not found.' }
      });
    }

    const { execution: retriedExecution, duplicate } = await retryExecution(execution, req.user._id);
    return res.status(202).json({
      success: true,
      data: { execution: retriedExecution, duplicate }
    });
  } catch (error) {
    if (
      error.code === 'EXECUTION_NOT_RETRYABLE' ||
      error.code === 'AUTOMATION_DISABLED' ||
      error.code === 'AUTOMATION_PAUSED' ||
      error.code === 'EXECUTION_IN_PROGRESS' ||
      error.code === 'AUTOMATIONS_PAUSED'
    ) {
      return res.status(409).json({
        success: false,
        error: { code: error.code, message: error.message }
      });
    }
    if (error.code === 'NOT_FOUND') {
      return res.status(404).json({
        success: false,
        error: { code: error.code, message: error.message }
      });
    }
    return next(error);
  }
}
