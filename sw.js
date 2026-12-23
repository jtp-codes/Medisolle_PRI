// ============================================================================
// Medisolle ERP — service worker (offline-first PWA shell)
// Pre-caches the app shell + vendored libraries so the ERP works fully
// offline. All customer data lives in IndexedDB (never cached here).
// ============================================================================

const CACHE = 'medisolle-v2';
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './assets/css/styles.css',
  './assets/img/logo.svg',
  './assets/img/icon.svg',
  './assets/img/favicon.png',
  './assets/img/icon-192.png',
  './assets/img/icon-512.png',
  './assets/img/maskable-512.png',
  // vendored libraries (local-first, no CDN dependency)
  './assets/vendor/bootstrap.min.css',
  './assets/vendor/bootstrap.bundle.min.js',
  './assets/vendor/crypto-js.js',
  './assets/vendor/xlsx.full.min.js',
  './assets/vendor/chart.umd.js',
  './assets/vendor/jspdf.umd.min.js',
  './assets/vendor/qrcode-generator.js',
  './assets/vendor/html5-qrcode.min.js',
  // app modules
  './src/app.js',
  './src/utils/formatters.js',
  './src/utils/crypto.js',
  './src/utils/gst.js',
  './src/utils/pdf.js',
  './src/db/indexeddb.js',
  './src/db/backup.js',
  './src/db/importer.js',
  './src/modules/auth.js',
  './src/modules/dashboard.js',
  './src/modules/equipment.js',
  './src/modules/customers.js',
  './src/modules/rentals.js',
  './src/modules/alerts.js',
  './src/modules/maintenance.js',
  './src/modules/vendors.js',
  './src/modules/reports.js',
  './src/modules/settings.js',
  './src/ui/icons.js',
  './src/ui/i18n.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never cache API-like or cross-origin POSTs; only handle same-origin GET.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        // Cache successful same-origin responses for offline resilience.
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => {
        // Offline + uncached navigation -> serve app shell.
        if (req.mode === 'navigate') return caches.match('./index.html');
        return cached;
      });
    })
  );
});
