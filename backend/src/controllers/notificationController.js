import { Notification } from '../models/Notification.js';
import { emitUserEvent } from '../services/realtime.js';

export async function getNotifications(req, res, next) {
  try {
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean({ virtuals: true }),
      Notification.countDocuments({ userId: req.user._id, readAt: null })
    ]);

    res.status(200).json({ success: true, data: notifications, unreadCount });
  } catch (error) {
    next(error);
  }
}

export async function markNotificationRead(req, res, next) {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id, readAt: null },
      { $set: { readAt: new Date() } },
      { new: true }
    );
    if (!notification) {
      const existing = await Notification.findOne({ _id: req.params.id, userId: req.user._id });
      if (!existing) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Notification was not found.' }
        });
      }
      const unreadCount = await Notification.countDocuments({ userId: req.user._id, readAt: null });
      return res.status(200).json({ success: true, data: existing, unreadCount });
    }
    const unreadCount = await Notification.countDocuments({ userId: req.user._id, readAt: null });
    emitUserEvent(req.user._id, 'notifications.changed', { unreadCount });
    res.status(200).json({ success: true, data: notification, unreadCount });
  } catch (error) {
    next(error);
  }
}

export async function markAllNotificationsRead(req, res, next) {
  try {
    const { modifiedCount } = await Notification.updateMany(
      { userId: req.user._id, readAt: null },
      { $set: { readAt: new Date() } }
    );
    const unreadCount = await Notification.countDocuments({ userId: req.user._id, readAt: null });
    if (modifiedCount > 0) {
      emitUserEvent(req.user._id, 'notifications.changed', { unreadCount });
    }
    res.status(200).json({ success: true, data: { modifiedCount }, unreadCount });
  } catch (error) {
    next(error);
  }
}

export async function deleteNotification(req, res, next) {
  try {
    const notification = await Notification.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id
    });
    if (!notification) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Notification was not found.' }
      });
    }

    const unreadCount = await Notification.countDocuments({ userId: req.user._id, readAt: null });
    emitUserEvent(req.user._id, 'notifications.changed', { unreadCount });
    res.status(200).json({ success: true, data: { id: req.params.id }, unreadCount });
  } catch (error) {
    next(error);
  }
}

export async function clearNotifications(req, res, next) {
  try {
    const { deletedCount } = await Notification.deleteMany({ userId: req.user._id });
    if (deletedCount > 0) {
      emitUserEvent(req.user._id, 'notifications.changed', { unreadCount: 0 });
    }
    res.status(200).json({ success: true, data: { deletedCount }, unreadCount: 0 });
  } catch (error) {
    next(error);
  }
}
