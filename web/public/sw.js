// Service worker: keeps the app itself available offline.
// The scorecard data is saved separately by the app, in localStorage.
const CACHE = 'krikbuzz-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const page = await fetch('/', { cache: 'reload' });
      // Read the built file names out of the page, because they change with every release.
      const assets = [...(await page.clone().text()).matchAll(/\/assets\/[^"']+/g)].map((match) => match[0]);
      await cache.put('/', page);
      await cache.addAll([...assets, '/manifest.webmanifest', '/icon-192.png']);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    // Newest page when online, saved page when not.
    event.respondWith(fetch(request).catch(() => caches.match('/')));
    return;
  }
  // Built files never change under the same name, so the saved copy is always right.
  event.respondWith(caches.match(request).then((saved) => saved ?? fetch(request)));
});
