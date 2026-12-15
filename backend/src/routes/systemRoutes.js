import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  addCalendarEvent,
  deleteCalendarEvent,
  emergencyStop,
  getAuditLogs,
  getCalendarState,
  getIntegrationsStatus,
  importIcsCalendar,
  sendTestEmail,
  setGlobalPause,
  submitContactInquiry
} from '../controllers/systemController.js';

const router = Router();
const contactLimiter = createRateLimiter({ windowMs: 60_000, max: 10, keyPrefix: 'system-contact' });
const testEmailLimiter = createRateLimiter({ windowMs: 60_000, max: 5, keyPrefix: 'system-test-email' });

router.post('/contact', contactLimiter, submitContactInquiry);

router.use(requireAuth);
router.get('/integrations', getIntegrationsStatus);
router.post('/email/test', testEmailLimiter, sendTestEmail);
router.post('/emergency-stop', emergencyStop);
router.post('/pause', setGlobalPause);
router.get('/audit-logs', getAuditLogs);
router.get('/calendar', getCalendarState);
router.post('/calendar/events', addCalendarEvent);
router.delete('/calendar/events/:eventId', deleteCalendarEvent);
router.post('/calendar/sync-ics', importIcsCalendar);

export default router;
