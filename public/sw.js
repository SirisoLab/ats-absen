// Service worker: simpan kerangka aplikasi agar cepat dibuka & bisa dipasang.
// Data (/api) tidak pernah disimpan di cache: selalu diambil langsung dari server.
const VERSION = 'absensi-v21';
const SHELL = [
  '/', '/index.html', '/app.css', '/manifest.webmanifest',
  '/js/core.js', '/js/admin.js', '/js/hr.js', '/js/self.js', '/js/excel.js',
  '/icons/logo.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/fonts/outfit-latin-wght-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/iclock/')) return;

  // Jaringan dulu, cadangan dari cache saat offline
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/index.html') : undefined)))
  );
});
