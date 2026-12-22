// DAILY2KART Lightweight Network-First PWA Service Worker (V6.20.97)
// Ensures Chrome/Android Add-to-Home-Screen install prompt works without ever serving stale HTML/API data.
const CACHE_NAME = 'd2k-pwa-shell-v62097';
const SHELL_ASSETS = ['manifest.json', 'assets/icon-192.png', 'assets/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = event.request.url || '';
  // Never intercept Google Apps Script or Cashfree live API requests
  if (url.includes('script.google.com') || url.includes('cashfree.com') || url.includes('nominatim.openstreetmap.org')) return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
