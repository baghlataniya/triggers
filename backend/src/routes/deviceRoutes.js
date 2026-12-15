import { Router } from 'express';
import { requireAuth, requireAuthOrAgent } from '../middleware/requireAuth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  claimPairingCode,
  createPairingCode,
  deleteDevice,
  listDevices,
  registerDevice,
  revokeDevice,
  rotateDeviceToken,
  submitActionResultHttp,
  syncDeviceState,
  updateDevice
} from '../controllers/deviceController.js';

const router = Router();
const pairingLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'device-auth' });
const claimCodeLimiter = createRateLimiter({ windowMs: 60_000, max: 10, keyPrefix: 'device-claim-code' });

router.post('/claim-code', claimCodeLimiter, claimPairingCode);
router.post('/:deviceId/sync', requireAuthOrAgent, syncDeviceState);
router.post('/:deviceId/action-result', requireAuthOrAgent, submitActionResultHttp);

router.use(requireAuth);
router.get('/', listDevices);
router.post('/pairing-code', pairingLimiter, createPairingCode);
router.post('/register', pairingLimiter, registerDevice);
router.patch('/:deviceId', updateDevice);
router.post('/:deviceId/revoke', pairingLimiter, revokeDevice);
router.post('/:deviceId/rotate-token', pairingLimiter, rotateDeviceToken);
router.delete('/:deviceId', deleteDevice);

export default router;
