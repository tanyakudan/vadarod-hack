//минимальный Service Worker для установки Демобанка как PWA по HTTPS
globalThis.addEventListener('install', (event) => {
  event.waitUntil(globalThis.skipWaiting());
});

globalThis.addEventListener('activate', (event) => {
  event.waitUntil(globalThis.clients.claim());
});

globalThis.addEventListener('fetch', (event) => {
  const url = new globalThis.URL(event.request.url);
  //запросы к API всегда идут в сеть, не кэшируются
  if (url.pathname.startsWith('/api/')) return;
  event.respondWith(globalThis.fetch(event.request));
});
