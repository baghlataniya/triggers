import { Router } from 'express';
import { getActivities, getActivityById } from '../controllers/activityController.js';
import { validateObjectId } from '../middleware/validateObjectId.js';
import { requireAuth } from '../middleware/requireAuth.js';

const router = Router();

router.use(requireAuth);

router.get('/', getActivities);
router.get('/:id', validateObjectId('id'), getActivityById);

export default router;
