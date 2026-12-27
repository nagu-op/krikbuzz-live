// Service worker: keeps the app itself available offline.
// The scorecard data is saved separately by the app, in localStorage.
const CACHE = 'krikbuzz-v2';

// Saves the page together with the files it needs. The page goes in last, so the saved copy is complete.
async function savePage(page) {
  if (!page.ok || !page.headers.get('content-type')?.includes('text/html')) return;
  const cache = await caches.open(CACHE);
  // Read the built file names out of the page, because they change with every release.
  const assets = [...(await page.clone().text()).matchAll(/\/assets\/[^"']+/g)].map((match) => match[0]);
  await cache.addAll([...assets, '/manifest.webmanifest', '/icon-192.png']);
  await cache.put('/', page);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      await savePage(await fetch('/', { cache: 'reload' }));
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
    // Newest page when online (and remember it), saved page when not.
    event.respondWith(
      fetch(request)
        .then((page) => {
          event.waitUntil(savePage(page.clone()));
          return page;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }
  // Built files never change under the same name, so the saved copy is always right.
  event.respondWith(caches.match(request).then((saved) => saved ?? fetch(request)));
});
