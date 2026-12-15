import { Router } from 'express';
import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  clearNotifications
} from '../controllers/notificationController.js';
import { validateObjectId } from '../middleware/validateObjectId.js';
import { requireAuth } from '../middleware/requireAuth.js';

const router = Router();

router.use(requireAuth);
router.get('/', getNotifications);
router.patch('/read-all', markAllNotificationsRead);
router.delete('/', clearNotifications);
router.patch('/:id/read', validateObjectId('id'), markNotificationRead);
router.delete('/:id', validateObjectId('id'), deleteNotification);

export default router;
