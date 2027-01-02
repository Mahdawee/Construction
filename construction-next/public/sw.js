// Only this public offline notice is cached. API, sign-in, and documents stay online-only.
const CACHE = 'bonyaad-offline-v3';
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll([
        '/offline.html',
        '/favicon.svg',
        '/favicon.ico',
        // The notice's own mark. Without it the offline page reached its reader with a broken image,
        // which is the one screen where the app should still look like itself.
        '/icon-192.png',
        '/apple-touch-icon.png',
      ]),
    ),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('bonyaad-offline-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      ),
  );
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  )
    return;
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(async () => (await caches.match('/offline.html')) || Response.error()),
    );
  } else if (/^\/(favicon\.(svg|ico)|icon-192\.png|apple-touch-icon\.png)$/.test(url.pathname)) {
    // The mark the tab draws: an offline page that cannot fetch it shows the browser's own blank sheet
    // icon, which is the one moment the app looks like it has no identity at all.
    event.respondWith(
      fetch(event.request).catch(async () => (await caches.match(url.pathname)) || Response.error()),
    );
  }
});
