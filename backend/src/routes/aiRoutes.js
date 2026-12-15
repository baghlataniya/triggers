import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { applyAiProposal, executeAiCommand, getAiStatus, interpretPrompt } from '../controllers/aiController.js';

const router = Router();
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'ai' });

router.use(requireAuth);
router.get('/status', getAiStatus);
router.post('/interpret', aiLimiter, interpretPrompt);
router.post('/execute', aiLimiter, executeAiCommand);
router.post('/apply', aiLimiter, applyAiProposal);

export default router;
