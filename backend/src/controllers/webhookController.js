import { createHash, timingSafeEqual } from 'node:crypto';
import { Automation } from '../models/Automation.js';
import { resolveTargetDevicesForTrigger, startExecution } from '../services/executionEngine.js';

function hashSecret(secret) {
  return createHash('sha256').update(secret).digest();
}

export async function receiveAutomationWebhook(req, res, next) {
  try {
    const secret = req.get('X-TriggerX-Webhook-Secret');
    const eventId = req.get('X-Webhook-Event-Id');
    if (
      typeof secret !== 'string' ||
      secret.length < 32 ||
      secret.length > 512 ||
      typeof eventId !== 'string' ||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(eventId)
    ) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_WEBHOOK_REQUEST', message: 'A valid webhook secret and event ID are required.' }
      });
    }

    const automation = await Automation.findOne({
      _id: req.params.id,
      enabled: true,
      'trigger.type': 'webhook'
    }).select('+userId +webhookSecretHash');

    if (!automation) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Webhook automation was not found or is disabled.' }
      });
    }

    const suppliedHash = hashSecret(secret);
    const storedHash = Buffer.from(automation.webhookSecretHash || '', 'hex');
    if (storedHash.length !== suppliedHash.length || !timingSafeEqual(storedHash, suppliedHash)) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_WEBHOOK_SECRET', message: 'Webhook authentication failed.' }
      });
    }

    const targetDevices = await resolveTargetDevicesForTrigger({
      userId: automation.userId,
      automation
    });
    const started = [];
    for (const targetDeviceId of targetDevices) {
      const baseKey = `webhook:${automation._id}:${eventId}`;
      const out = await startExecution({
        automation,
        userId: automation.userId,
        deviceId: targetDeviceId,
        triggerSource: 'webhook',
        dedupeKey: targetDevices.length > 1 && targetDeviceId ? `${baseKey}:${targetDeviceId}` : baseKey
      });
      started.push(out);
    }

    res.status(202).json({
      success: true,
      data: {
        execution: started[0].execution,
        executions: started.map((s) => s.execution),
        duplicate: started[0].duplicate
      }
    });
  } catch (error) {
    if (error.code === 'EXECUTION_IN_PROGRESS') {
      return res.status(409).json({
        success: false,
        error: { code: error.code, message: error.message }
      });
    }
    next(error);
  }
}
