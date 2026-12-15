import { Notification } from '../models/Notification.js';
import { UserSettings } from '../models/UserSettings.js';
import { emitUserEvent } from './realtime.js';

function isNotificationAllowed(settings, category) {
  if (settings?.notificationsEnabled === false) return false;
  if (category === 'execution_success' && settings?.successNotifications === false) return false;
  if (category === 'execution_failure' && settings?.failureNotifications === false) return false;
  if (category === 'device' && settings?.deviceNotifications === false) return false;
  if (category === 'recommendation' && settings?.recommendationNotifications === false) return false;
  return true;
}

/**
 * Create a deduplicated, preference-aware in-app notification and broadcast
 * live socket updates so the Notification Center stays synchronized.
 */
export async function notifyUser({
  userId,
  category = 'system',
  severity = 'info',
  title,
  message,
  automationId = null,
  executionId = null,
  deviceId = null,
  actionUrl = '',
  dedupeKey = '',
  dedupeWindowMs = 5 * 60 * 1000
}) {
  if (!userId || !title || !message) return null;

  const settings = await UserSettings.findOne({ userId }).lean();
  if (!isNotificationAllowed(settings, category)) {
    return null;
  }

  if (dedupeKey) {
    const since = new Date(Date.now() - Math.max(1000, Number(dedupeWindowMs) || 300_000));
    const existing = await Notification.findOne({
      userId,
      dedupeKey,
      createdAt: { $gte: since }
    })
      .select('_id')
      .lean();
    if (existing) return null;
  }

  const notification = await Notification.create({
    userId,
    automationId,
    executionId,
    deviceId,
    category,
    severity,
    actionUrl,
    ...(dedupeKey ? { dedupeKey } : {}),
    title: String(title).trim().slice(0, 160),
    message: String(message).trim().slice(0, 2000)
  });

  const unreadCount = await Notification.countDocuments({ userId, readAt: null });
  emitUserEvent(userId, 'notification.created', notification);
  emitUserEvent(userId, 'notifications.changed', { unreadCount });
  return notification;
}
