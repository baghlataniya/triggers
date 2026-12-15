import { Router } from 'express';
import { getCurrentUser, login, logout, revokeAllSessions, signup } from '../controllers/authController.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = Router();
const authLimiter = createRateLimiter({ windowMs: 60_000, max: 25, keyPrefix: 'auth' });

router.post('/signup', authLimiter, signup);
router.post('/login', authLimiter, login);
router.get('/me', requireAuth, getCurrentUser);
router.post('/logout', logout);
router.post('/logout-all', requireAuth, revokeAllSessions);

export default router;
