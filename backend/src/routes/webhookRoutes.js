import { Router } from 'express';
import { receiveAutomationWebhook } from '../controllers/webhookController.js';
import { validateObjectId } from '../middleware/validateObjectId.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = Router();
const webhookLimiter = createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: 'webhook' });

router.post('/automations/:id', webhookLimiter, validateObjectId('id'), receiveAutomationWebhook);

export default router;
