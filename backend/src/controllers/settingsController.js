import { UserSettings } from '../models/UserSettings.js';
import { recordAuditLog } from '../models/AuditLog.js';
import { syncAutomationSchedules } from '../services/scheduler.js';
import { notifyAgentsPauseState, notifyAgentsSyncRequired } from '../services/agentBridge.js';
import { emitUserEvent } from '../services/realtime.js';

export async function getSettings(req, res, next) {
  try {
    const settings = await UserSettings.getForUser(req.user);
    res.status(200).json({
      success: true,
      data: settings
    });
  } catch (error) {
    next(error);
  }
}

export async function updateSettings(req, res, next) {
  try {
    const settings = await UserSettings.getForUser(req.user);

    const allowedFields = [
      'workspaceName',
      'userName',
      'userEmail',
      'timezone',
      'globalPaused',
      'activityTrackingEnabled',
      'startupEnabled',
      'notificationsEnabled',
      'successNotifications',
      'failureNotifications',
      'deviceNotifications',
      'recommendationNotifications',
      'soundEffects',
      'desktopBanners',
      'uiMode',
      'permissions',
      'actionAllowlist',
      'appPaths',
      'learningConfig',
      'calendarIcsUrl'
    ];

    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        if (key === 'permissions' && typeof req.body.permissions === 'object') {
          settings.permissions = {
            ...settings.permissions?.toObject(),
            ...req.body.permissions
          };
        } else if (key === 'learningConfig' && typeof req.body.learningConfig === 'object') {
          settings.learningConfig = {
            ...settings.learningConfig?.toObject?.(),
            ...req.body.learningConfig
          };
        } else if (key === 'appPaths' && typeof req.body.appPaths === 'object') {
          settings.appPaths = new Map(
            Object.entries(req.body.appPaths)
              .filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && k.trim() && v.trim())
              .map(([k, v]) => [k.trim(), v.trim()])
          );
        } else {
          settings[key] = req.body[key];
        }
      }
    }

    await settings.validate();
    const updated = await settings.save();

    const uid = req.user._id.toString();
    if (req.body.globalPaused !== undefined) {
      notifyAgentsPauseState(uid, updated.globalPaused);
    }
    notifyAgentsSyncRequired(uid, 'settings');
    emitUserEvent(uid, 'settings.synced', {
      updatedAt: updated.updatedAt || new Date().toISOString()
    });

    await recordAuditLog({
      userId: req.user._id,
      action: 'settings_updated',
      category: 'security',
      outcome: 'allowed',
      summary: 'Updated workspace settings and permissions.'
    });

    syncAutomationSchedules().catch((error) => {
      console.error(`[Scheduler] Could not refresh schedules after settings change: ${error.message}`);
    });

    res.status(200).json({
      success: true,
      message: 'Workspace settings updated successfully.',
      data: updated
    });
  } catch (error) {
    next(error);
  }
}
