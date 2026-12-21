/* ==========================================================================
   Notes Ale — Service Worker (PWA Instalable y Offline en Teléfono)
   ========================================================================== */

const CACHE_NAME = 'notes-ale-cache-v9';
const DAILY_CFG_CACHE = 'notes-ale-daily-verse';
const DAILY_CFG_URL = './daily-verse-config.json';
const CORE_ASSETS = [
  './',
  './index.html',
  './descargar.html',
  './manifest.json',
  './css/styles.css',
  './css/bible-floral.css',
  './js/db.js',
  './js/pin.js',
  './js/device-media.js',
  './js/backup.js',
  './js/audio.js',
  './js/notifications.js',
  './js/characters.js',
  './js/data/bible-data.js',
  './js/data/bible-rvr60.js',
  './js/data/hp-books.js',
  './js/data/josue-photos.js',
  './js/modules/dashboard.js',
  './js/modules/diary.js',
  './js/modules/alarms.js',
  './js/modules/calendar.js',
  './js/modules/tasks.js',
  './js/modules/gallery.js',
  './js/modules/music.js',
  './js/modules/bible.js',
  './js/modules/hp-library.js',
  './js/modules/josue.js',
  './js/modules/tutorial.js',
  './js/updater.js',
  './js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('version.json') || url.pathname.endsWith('bundle.zip')) return;

  // Network-first para que siempre muestre los últimos cambios y funcione offline si no hay red
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const clone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});

self.addEventListener('notificationclick', (event) => {
  const action = event.action || 'open';
  const extra = (event.notification && event.notification.data) || {};
  event.notification.close();

  const targetUrl = extra.kind === 'daily-verse'
    ? `./index.html?openSection=bible&bookId=${encodeURIComponent(extra.bookId || 19)}&ch=${encodeURIComponent(extra.ch || 23)}`
    : './index.html';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) {
        clients[0].focus();
        clients[0].postMessage({
          type: 'NOTIFICATION_ACTION',
          action: (action === 'open' && extra.kind === 'daily-verse') ? 'read-verse' : action,
          extra
        });
      } else {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

function swTodayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function swPickDailyVerse(verses, dateISO) {
  if (!Array.isArray(verses) || verses.length === 0) return null;
  let h = 0;
  for (let i = 0; i < dateISO.length; i++) {
    h = (h * 31 + dateISO.charCodeAt(i)) >>> 0;
  }
  return verses[h % verses.length];
}

async function handleBackgroundDailyVerse() {
  try {
    const cache = await caches.open(DAILY_CFG_CACHE);
    const res = await cache.match(DAILY_CFG_URL);
    if (!res) return;
    const cfg = await res.json();
    if (!cfg || cfg.enabled === false) return;

    const today = swTodayISO();
    if (cfg.lastSentDate === today) return;

    const now = new Date();
    const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (nowHHMM < (cfg.time || '08:00')) return;

    const verse = swPickDailyVerse(cfg.verses, today);
    if (!verse) return;

    cfg.lastSentDate = today;
    await cache.put(DAILY_CFG_URL, new Response(JSON.stringify(cfg), {
      headers: { 'Content-Type': 'application/json' }
    }));

    await self.registration.showNotification(`🌸 Versículo del Día • ${verse.ref}`, {
      body: `“${verse.text}”`,
      tag: `notes-ale-daily-verse-${today}`,
      icon: './assets/icons/icon-192.png',
      badge: './assets/icons/icon-192.png',
      vibrate: [180, 90, 180],
      data: { kind: 'daily-verse', bookId: verse.bookId, ch: verse.ch, v: verse.v, ref: verse.ref, dateISO: today },
      actions: [{ action: 'read-verse', title: '📖 Leer capítulo' }]
    });
  } catch (_) {}
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'notes-ale-daily-verse') {
    event.waitUntil(handleBackgroundDailyVerse());
  }
});
