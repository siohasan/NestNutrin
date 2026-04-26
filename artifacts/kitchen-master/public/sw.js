const CACHE_NAME = 'kitchen-master-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    )
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith(self.location.origin)) return;
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request).then((cached) =>
        cached || fetch(event.request).then((response) => {
          if (response.ok && !event.request.url.includes('/api/')) {
            cache.put(event.request, response.clone());
          }
          return response;
        })
      )
    )
  );
});
