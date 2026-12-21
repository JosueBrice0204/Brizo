// Brizo Service Worker - Network-First en línea + 100% Offline en caché
const CACHE_NAME = 'brizo-cache-v17';
const ASSETS = [
  './',
  './index.html',
  './manifest.json?v=3.4.0',
  './icon-192.png?v=3.4.0',
  './icon-512.png?v=3.4.0'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        ASSETS.map(async (url) => {
          try {
            const req = new Request(url, { cache: 'no-store' });
            const res = await fetch(req);
            if (res && res.ok) {
              await cache.put(url, res);
            }
          } catch (err) {
            console.log('Pre-cache skip:', url, err);
          }
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = event.request.url;
  if (url.includes('/api/') || url.includes('version.json') || url.endsWith('/sw.js')) {
    return;
  }

  if (url.startsWith(self.location.origin)) {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match(event.request, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            if (event.request.mode === 'navigate') {
              return caches.match('./index.html', { ignoreSearch: true })
                .then((res) => res || caches.match('./', { ignoreSearch: true }));
            }
          });
        })
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  const action = event.action;
  const data = (event.notification && event.notification.data) || {};
  event.notification.close();

  const chosenStatus = action === 'mark-done' ? 'done' : (action === 'mark-not-done' ? 'not_done' : '');

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      if (chosenStatus && data.itemKind && data.itemId) {
        let posted = false;
        for (const client of clientList) {
          client.postMessage({
            type: 'BRIZO_MARK_TASK_STATUS',
            itemKind: data.itemKind,
            itemId: data.itemId,
            itemDate: data.itemDate || '',
            status: chosenStatus
          });
          posted = true;
          if ('focus' in client) client.focus();
        }
        if (posted) return;
        if (clients.openWindow) {
          const q = `?markAction=${encodeURIComponent(chosenStatus)}&kind=${encodeURIComponent(data.itemKind)}&id=${encodeURIComponent(data.itemId)}&date=${encodeURIComponent(data.itemDate || '')}`;
          return clients.openWindow('./index.html' + q);
        }
      }
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('./index.html');
    })
  );
});
