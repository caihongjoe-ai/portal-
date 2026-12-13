// Minimal service worker: lets the portal be installed like an app.
// Live data (Firebase) always goes to the network; only the app icons are cached.
const CACHE = "portal-shell-v1";
const SHELL = ["./icon-192.png", "./icon-512.png", "./manifest.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
  ).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;   // Firebase, fonts etc. go straight to network
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
