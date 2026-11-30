const CACHE = "fridgeflow-sites-v1";
const assets = [
  "/static/app.css", "/static/app.js", "/static/fonts/manrope-latin.woff2",
  "/static/manifest.webmanifest", "/static/icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(assets)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith("fridgeflow-") && key !== CACHE).map((key) => caches.delete(key)),
  )));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (assets.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match(request)));
  } else if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>FridgeFlow</title><h1>You’re offline</h1><p>Reconnect and reload to open your grocery list.</p>',
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    )));
  }
});
