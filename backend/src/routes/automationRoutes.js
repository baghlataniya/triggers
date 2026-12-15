import { Router } from 'express';
import {
  getAutomations,
  getAutomationById,
  createAutomation,
  updateAutomation,
  deleteAutomation,
  enableAutomation,
  disableAutomation,
  pauseAutomation,
  resumeAutomation,
  duplicateAutomation
} from '../controllers/automationController.js';
import { runAutomation } from '../controllers/executionController.js';
import { validateObjectId } from '../middleware/validateObjectId.js';
import { requireAuth } from '../middleware/requireAuth.js';

const router = Router();

router.use(requireAuth);

router.route('/')
  .get(getAutomations)
  .post(createAutomation);

router.route('/:id')
  .get(validateObjectId('id'), getAutomationById)
  .patch(validateObjectId('id'), updateAutomation)
  .delete(validateObjectId('id'), deleteAutomation);

router.post('/:id/run', validateObjectId('id'), runAutomation);
router.post('/:id/enable', validateObjectId('id'), enableAutomation);
router.post('/:id/disable', validateObjectId('id'), disableAutomation);
router.post('/:id/pause', validateObjectId('id'), pauseAutomation);
router.post('/:id/resume', validateObjectId('id'), resumeAutomation);
router.post('/:id/duplicate', validateObjectId('id'), duplicateAutomation);

export default router;
