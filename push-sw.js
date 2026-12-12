self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    await Promise.all(windows.map(async (client) => {
      try {
        const url = new URL(client.url);
        if (url.searchParams.get('alert') === '3') return;
        url.searchParams.set('alert', '3');
        if (client.navigate) await client.navigate(url.href);
      } catch { /* keep the open window */ }
    }));
  })());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const note = data.notification || data;
  const title = note.title || data.title || 'Close NHL game';
  event.waitUntil(self.registration.showNotification(title, {
    body: note.body || data.body || '',
    tag: data.tag || 'nhl-close',
    renotify: false,
    icon: '/icons/icon-192x192.png',
    badge: '/icons/icon-192x192.png',
    data: { url: note.navigate || data.url || '/#/scores' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/#/scores', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (!client.url.startsWith(self.location.origin) || !client.focus) continue;
      await client.focus();
      if (client.navigate) {
        try { await client.navigate(target); } catch { /* keep the focused window */ }
      }
      return;
    }
    await self.clients.openWindow(target);
  })());
});
