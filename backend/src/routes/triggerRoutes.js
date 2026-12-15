import { Router } from 'express';
import { requireAuthOrAgent } from '../middleware/requireAuth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { receiveDeviceTriggerEvent } from '../controllers/triggerController.js';

const router = Router();
const triggerLimiter = createRateLimiter({ windowMs: 60_000, max: 120, keyPrefix: 'triggers' });

router.use(requireAuthOrAgent);
router.post('/events', triggerLimiter, receiveDeviceTriggerEvent);

export default router;
