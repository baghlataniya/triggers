import { Router } from 'express';
import {
  cancelExecutionById,
  getExecution,
  getExecutionStats,
  listExecutions,
  retryExecutionById
} from '../controllers/executionController.js';
import { validateObjectId } from '../middleware/validateObjectId.js';
import { requireAuth } from '../middleware/requireAuth.js';

const router = Router();

router.use(requireAuth);
router.get('/', listExecutions);
router.get('/stats', getExecutionStats);
router.get('/:id', validateObjectId('id'), getExecution);
router.post('/:id/cancel', validateObjectId('id'), cancelExecutionById);
router.post('/:id/retry', validateObjectId('id'), retryExecutionById);

export default router;
