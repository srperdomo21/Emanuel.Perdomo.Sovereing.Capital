const CACHE_NAME = 'perdomo-app-v25';   // versión de caché actual
const urlsToCache = [
  './',
  './index.html',
  './Logosv.png',
  'https://cdnjs.cloudflare.com/ajax/libs/bcryptjs/2.4.3/bcrypt.min.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(urlsToCache);
    })
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const isAppDocument = request.mode === 'navigate' ||
    (new URL(request.url).origin === self.location.origin &&
     /\/(?:index\.html)?$/.test(new URL(request.url).pathname));

  if (isAppDocument) {
    // Network-first for HTML: prevent a stale login screen from surviving deployments.
    event.respondWith(
      fetch(request, { cache: 'no-store' }).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() => caches.match(request).then(cached => cached || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(response => response || fetch(request))
  );
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  const kind = data.kind === 'cliente' ? 'cliente' : 'prestamo';
  const title = data.title || (kind === 'cliente' ? 'Nueva solicitud de cliente' : 'Nueva solicitud de préstamo');
  const options = { body: data.body || 'Tienes una nueva solicitud pendiente en Perdomo Capital.', icon: './Logosv.png', badge: './Logosv.png', tag: data.tag || ('psc-solicitud-' + (data.id || Date.now())), renotify: false, requireInteraction: true, vibrate: [250,120,250,120,400], data: { url: data.url || './' } };
  event.waitUntil((async () => { try { if (self.registration.setAppBadge) await self.registration.setAppBadge(Number(data.pending_count || 1)); } catch (e) {} await self.registration.showNotification(title, options); })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || './', self.location.origin).href;
  event.waitUntil((async () => { const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); for (const client of clientsList) { if (client.url.startsWith(self.location.origin) && 'focus' in client) return client.focus(); } if (self.clients.openWindow) return self.clients.openWindow(target); })());
});

self.addEventListener('activate', event => {
  const cacheWhitelist = [CACHE_NAME];
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheWhitelist.indexOf(cacheName) === -1) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
});
