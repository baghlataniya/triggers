import { processTriggerEvent } from '../services/eventProcessor.js';

export async function receiveDeviceTriggerEvent(req, res, next) {
  const { triggerType, eventId, event, deviceId: bodyDeviceId } = req.body || {};

  try {
    const sourceDeviceId = req.agentDevice?.deviceId || (typeof bodyDeviceId === 'string' ? bodyDeviceId : '');
    const source = req.agentDevice ? 'desktop' : 'browser';

    const outcome = await processTriggerEvent({
      userId: req.user._id,
      triggerType,
      eventId,
      event,
      sourceDeviceId,
      source
    });

    if (!outcome.valid) {
      return res.status(400).json({
        success: false,
        error: {
          code: outcome.errorCode || 'INVALID_TRIGGER_EVENT',
          message: outcome.message || 'Invalid trigger event payload.'
        }
      });
    }

    return res.status(outcome.httpStatus || 200).json({
      success: true,
      data: outcome.data
    });
  } catch (error) {
    return next(error);
  }
}
