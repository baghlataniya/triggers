import type { BrowserPushSubscriptionPayload } from './api';

export function supportsBrowserNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function supportsDesktopPush(): boolean {
  return (
    supportsBrowserNotifications() &&
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export async function requestDesktopNotificationPermission(): Promise<NotificationPermission> {
  if (!supportsBrowserNotifications()) {
    throw new Error('This browser does not support desktop notifications.');
  }

  const previousPermission = Notification.permission;
  if (previousPermission !== 'default') return previousPermission;

  console.info(`[Desktop notifications] Requesting browser permission for ${window.location.origin}.`);
  try {
    const permission = await Notification.requestPermission();
    console.info(`[Desktop notifications] Permission request result: ${permission}.`);
    return permission;
  } catch (error) {
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown browser error.';
    console.error(`[Desktop notifications] Permission request failed: ${detail}`);
    throw error;
  }
}

export function sendTestDesktopNotification(): Notification {
  if (!supportsBrowserNotifications()) {
    throw new Error('This browser does not support desktop notifications.');
  }
  if (Notification.permission !== 'granted') {
    throw new Error(`Browser notification permission is ${Notification.permission}.`);
  }

  console.info(
    `[Desktop notifications] Creating test notification (visibility=${document.visibilityState}).`
  );
  const notification = new Notification('TriggerX desktop notification test', {
    body: 'Your browser accepted a real TriggerX desktop notification.',
    icon: '/favicon.svg',
    tag: 'triggerx-desktop-test'
  });
  notification.addEventListener('show', () => {
    console.info('[Desktop notifications] Browser reported that the test notification was shown.');
  }, { once: true });
  notification.addEventListener('error', () => {
    console.error('[Desktop notifications] Browser reported an error showing the test notification.');
  }, { once: true });
  return notification;
}

export async function getDesktopPushSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration?.pushManager.getSubscription() ?? null;
}

export function serializePushSubscription(
  subscription: PushSubscription
): BrowserPushSubscriptionPayload {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    throw new Error('The browser returned an incomplete push subscription.');
  }
  return {
    endpoint: json.endpoint,
    expirationTime: json.expirationTime ?? null,
    keys: {
      p256dh: json.keys.p256dh,
      auth: json.keys.auth
    }
  };
}

function decodeVapidKey(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes;
}

export async function enableDesktopPush(publicKey: string): Promise<PushSubscription> {
  const registration = await navigator.serviceWorker.register('/service-worker.js');
  await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing || await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: decodeVapidKey(publicKey)
  });
  return subscription;
}
