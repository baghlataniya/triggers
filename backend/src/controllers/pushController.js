import { PushSubscription } from '../models/PushSubscription.js';
import { getWebPushConfig } from '../services/webPush.js';

const ALLOWED_PUSH_HOSTS = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'push.apple.com',
  'notify.windows.com',
  'notify.windows.net'
];
const PUSH_KEY_PATTERN = /^[A-Za-z0-9_-]+$/;

function isAllowedPushEndpoint(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      ALLOWED_PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

function getSubscriptionInput(body) {
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
  const p256dh = typeof body?.keys?.p256dh === 'string' ? body.keys.p256dh : '';
  const auth = typeof body?.keys?.auth === 'string' ? body.keys.auth : '';
  const expirationTime = body?.expirationTime;

  if (
    endpoint.length > 2048 ||
    !isAllowedPushEndpoint(endpoint) ||
    !p256dh ||
    p256dh.length > 256 ||
    !PUSH_KEY_PATTERN.test(p256dh) ||
    !auth ||
    auth.length > 256 ||
    !PUSH_KEY_PATTERN.test(auth) ||
    (expirationTime !== null && expirationTime !== undefined && !Number.isFinite(expirationTime))
  ) {
    return null;
  }
  return { endpoint, keys: { p256dh, auth }, expirationTime: expirationTime ?? null };
}

export function getPushConfiguration(req, res) {
  const configuration = getWebPushConfig();
  res.status(200).json({ success: true, data: configuration });
}

export async function savePushSubscription(req, res, next) {
  const input = getSubscriptionInput(req.body);
  if (!input) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_PUSH_SUBSCRIPTION', message: 'A valid browser push subscription is required.' }
    });
  }

  try {
    const existing = await PushSubscription.findOne({ endpoint: input.endpoint }).select('+userId');
    if (existing && existing.userId.toString() !== req.user._id.toString()) {
      return res.status(409).json({
        success: false,
        error: { code: 'PUSH_SUBSCRIPTION_CONFLICT', message: 'This push subscription belongs to another account.' }
      });
    }

    await PushSubscription.findOneAndUpdate(
      { endpoint: input.endpoint },
      {
        $set: {
          userId: req.user._id,
          keys: input.keys,
          expirationTime: input.expirationTime
        }
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );
    return res.status(201).json({ success: true, data: { subscribed: true } });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        error: { code: 'PUSH_SUBSCRIPTION_CONFLICT', message: 'This push subscription could not be assigned to this account.' }
      });
    }
    return next(error);
  }
}

export async function removePushSubscription(req, res, next) {
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (!isAllowedPushEndpoint(endpoint)) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_PUSH_ENDPOINT', message: 'A valid browser push endpoint is required.' }
    });
  }

  try {
    await PushSubscription.deleteOne({ userId: req.user._id, endpoint });
    return res.status(200).json({ success: true, data: { subscribed: false } });
  } catch (error) {
    return next(error);
  }
}