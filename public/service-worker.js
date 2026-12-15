self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data?.text() || '' };
  }
  if (!payload || typeof payload !== 'object') payload = {};

  const notificationId = String(payload.id || 'triggerx');
  event.waitUntil(
    self.registration.showNotification(payload.title || 'TriggerX automation', {
      body: payload.body || 'An automation event needs your attention.',
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      tag: notificationId,
      renotify: false,
      data: { url: payload.url || '/' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin);
  if (target.origin !== self.location.origin) target.href = self.location.origin;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      const client = clients.find((windowClient) => new URL(windowClient.url).origin === self.location.origin);
      if (client) {
        await client.navigate(target.href);
        return client.focus();
      }
      return self.clients.openWindow(target.href);
    })
  );
});