const CACHE = "daymark-1";
const FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./logic.js",
  "./desktop.js",
  "./manifest.webmanifest",
  "./favicon.svg",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./fonts/fraunces-600.woff2",
  "./fonts/figtree-400.woff2",
  "./fonts/figtree-500.woff2",
  "./fonts/figtree-600.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await Promise.all(FILES.map((file) => cache.add(file).catch(() => null)));
      await self.skipWaiting();
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
