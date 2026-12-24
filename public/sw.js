/* Universal Billing — shell-only service worker.
 * Caches ONLY the public offline fallback, brand icon and manifest.
 * Authenticated pages, documents, tokens, exports and /api/* are never cached.
 * Offline billing is not enabled in this release; the app requires a server round-trip. */
const VERSION = "ub-shell-v1";
const PRECACHE = ["/offline", "/manifest.webmanifest", "/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // never intercept API traffic
  if (request.mode === "navigate") {
    // Network-first navigation: no stale data, offline gets a static fallback page.
    event.respondWith(
      fetch(request).catch(async () => (await caches.match("/offline")) || Response.error()),
    );
  }
});
