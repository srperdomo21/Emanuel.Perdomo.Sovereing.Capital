const CACHE_NAME = 'perdomo-app-v26';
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
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(urlsToCache);
    await self.skipWaiting();
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.filter(name => name.startsWith('perdomo-app-') && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Supabase y otros servicios externos nunca pasan por la caché de la aplicación.
  if (url.hostname.endsWith('supabase.co') || url.hostname.endsWith('supabase.com')) return;

  const isAppDocument = request.mode === 'navigate' ||
    (url.origin === self.location.origin && /\/(?:index\.html)?$/.test(url.pathname));

  if (isAppDocument) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { cache: 'no-store' });
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        return (await caches.match(request)) || (await caches.match('./index.html')) || Response.error();
      }
    })());
    return;
  }

  // Recursos del mismo sitio: prioriza la versión publicada y conserva caché para uso sin conexión.
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { cache: 'no-store' });
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        return (await caches.match(request)) || Response.error();
      }
    })());
    return;
  }

  // Bibliotecas externas precargadas: caché primero para acelerar el inicio.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    return fetch(request);
  })());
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
