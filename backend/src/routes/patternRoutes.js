import { Router } from 'express';
import { requireAuth, requireAuthOrAgent } from '../middleware/requireAuth.js';
import { validateObjectId } from '../middleware/validateObjectId.js';
import {
  acceptRecommendation,
  clearPatternHistory,
  dismissRecommendation,
  getRecommendations,
  logObservation
} from '../controllers/patternController.js';

const router = Router();

router.post('/observations', requireAuthOrAgent, logObservation);

router.use(requireAuth);
router.get('/recommendations', getRecommendations);
router.post('/recommendations/:id/accept', validateObjectId('id'), acceptRecommendation);
router.post('/recommendations/:id/dismiss', validateObjectId('id'), dismissRecommendation);
router.delete('/history', clearPatternHistory);

export default router;
