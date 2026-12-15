import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import {
  getPushConfiguration,
  savePushSubscription,
  removePushSubscription
} from '../controllers/pushController.js';

const router = Router();

router.use(requireAuth);
router.get('/config', getPushConfiguration);
router.post('/subscriptions', savePushSubscription);
router.delete('/subscriptions', removePushSubscription);

export default router;