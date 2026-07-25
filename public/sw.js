// Floor Plannito — minimal PWA service worker
// SPDX-License-Identifier: MIT
//
// Design rationale (D-024):
// - Same-origin versioned cache, no project data stored in the cache.
// - Cache-first for /assets/* (immutable content-hash filenames).
// - Network-first for index.html (mutable; updated on each deploy).
// - All other requests (blob:, data:, or unknown) pass through uncached.
// - On activate, stale caches are deleted so updates are clean.
// - The SW does NOT skipWaiting automatically; updates wait for user
//   consent via a message from the update banner (SKIP_WAITING).
// - On controllerchange the client reloads (see registerSw.ts).
// - No clients.claim — old tabs keep their active SW to avoid breaking
//   lazy chunks still in flight.
//
// Update-pinning risk is managed by:
//   1. A versioned CACHE_NAME (bump to invalidate).
//   2. Activate cleans orphan caches.
//   3. SW never caches user project data (IndexedDB is untouched).
//   4. Server serves sw.js with no-cache headers (see nginx.conf).
//   5. RegisterSw posts 'swUpdate' to the client, which may show a
//      banner directing the user to reload for the new version.

const CACHE_NAME = 'floor-plannito-v1';

const ASSET_CACHE = CACHE_NAME + '-assets';
const HTML_CACHE = CACHE_NAME + '-html';

// Install-time app shell entries. Hashed assets are cached lazily after
// their first successful request.
const PRECACHE = [
  '/',
  '/index.html',
];

function offlineResponse() {
  return new Response('Offline', {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(HTML_CACHE).then((cache) => cache.addAll(PRECACHE))
  );
});

self.addEventListener('activate', (event) => {
  // Clean up caches from previous versions.
  // Do not call clients.claim() — let old pages keep their SW.
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('floor-plannito-') && key !== ASSET_CACHE && key !== HTML_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only handle same-origin requests (no third-party or blob: fetches).
  if (url.origin !== self.location.origin) return;

  // Never cache project data — IndexedDB is the storage layer.
  // Skip non-GET requests and browser extension requests.
  if (request.method !== 'GET') return;
  if (url.protocol === 'blob:') return;

  // Cache-first for immutable content-hashed assets.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Network-first for index.html (the app shell — changes per deploy).
  if (url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(HTML_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() =>
        // Fall back to cached HTML when offline.
        caches.match(request).then((cached) => cached || offlineResponse())
      )
    );
    return;
  }

  // All other requests (manifest, icons, etc.): stale-while-revalidate.
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached || offlineResponse());
      return cached || fetchPromise;
    })
  );
});
