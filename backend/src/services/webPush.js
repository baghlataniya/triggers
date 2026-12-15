import { sendNotification, setVapidDetails } from 'web-push';
import { PushSubscription } from '../models/PushSubscription.js';
import { UserSettings } from '../models/UserSettings.js';

let vapidConfigured = false;
let configurationWarningLogged = false;

function configureVapid() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return false;
  if (vapidConfigured) return true;

  try {
    setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
    return true;
  } catch (error) {
    if (!configurationWarningLogged) {
      console.error(`[Push] VAPID configuration is invalid (${error.name || 'unknown error'}).`);
      configurationWarningLogged = true;
    }
    return false;
  }
}

export function getWebPushConfig() {
  const configured = configureVapid();
  return {
    configured,
    publicKey: configured ? process.env.VAPID_PUBLIC_KEY : null
  };
}

function isRetryablePushError(error) {
  return (
    !error.statusCode ||
    error.statusCode === 408 ||
    error.statusCode === 429 ||
    error.statusCode >= 500
  );
}

async function sendWithRetry(subscription, payload, eventId, userId) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: subscription.keys
        },
        payload,
        {
          TTL: 60,
          urgency: 'high',
          topic: eventId.toString()
        }
      );
      return true;
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        await PushSubscription.deleteOne({
          _id: subscription._id,
          userId
        });
        console.info(`[Push] Removed expired subscription ${subscription._id}.`);
        return false;
      }
      if (attempt < 2 && isRetryablePushError(error)) {
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
        continue;
      }
      console.error(
        `[Push] Delivery failed for subscription ${subscription._id} (status=${error.statusCode || 'unknown'}).`
      );
      return false;
    }
  }
  return false;
}

export async function sendDesktopPush({ userId, eventId, title, message, status, url = '/activity' }) {
  if (!configureVapid()) {
    if (!configurationWarningLogged) {
      console.warn('[Push] Desktop push is not configured; set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT.');
      configurationWarningLogged = true;
    }
    return { outcome: 'not_configured', delivered: 0, total: 0 };
  }

  const settings = await UserSettings.findOne({ userId }).select('desktopBanners').lean();
  if (!settings?.desktopBanners) {
    console.info('[Push] Skipping completion notification: desktop notifications are disabled.');
    return { outcome: 'disabled', delivered: 0, total: 0 };
  }

  const subscriptions = await PushSubscription.find({ userId })
    .select('+endpoint +keys +keys.p256dh +keys.auth')
    .lean();
  if (!subscriptions.length) {
    console.warn('[Push] No registered browser subscriptions; desktop notification was not delivered.');
    return { outcome: 'no_subscriptions', delivered: 0, total: 0 };
  }

  const payload = JSON.stringify({
    id: eventId.toString(),
    title: String(title || 'TriggerX automation').slice(0, 120),
    body: String(message || '').slice(0, 600),
    status,
    url
  });

  const results = await Promise.all(subscriptions.map((subscription) =>
    sendWithRetry(subscription, payload, eventId, userId)
  ));
  const delivered = results.filter(Boolean).length;
  const outcome = delivered === subscriptions.length
    ? 'delivered'
    : delivered > 0
      ? 'partially_delivered'
      : 'failed';
  console.info(
    `[Push] Completion notification for event ${eventId}: outcome=${outcome}, delivered=${delivered}/${subscriptions.length}.`
  );
  return { outcome, delivered, total: subscriptions.length };
}