const CACHE_VERSION = 'electromen-pwa-v9';
const APP_SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const MEDIA_CACHE = `${CACHE_VERSION}-media`;
const MAX_MEDIA_CACHE_ENTRIES = 180;
const VALID_CACHES = new Set([APP_SHELL_CACHE, RUNTIME_CACHE, MEDIA_CACHE]);

function shouldBypassCache(request) {
  if (request.method !== 'GET') return true;
  const url = new URL(request.url);
  return url.hostname.endsWith('.supabase.co') || url.hostname === 'supabase.co';
}
async function trimCacheEntries(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    for (let i = 0; i < excess; i += 1) {
      await cache.delete(keys[i]);
    }
  } catch {
    // Ignore cache pruning failures
  }
}

const APP_SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/assets/aistudio/Image_1_397aca35.jpeg'
];

const { request } = event;
  if (shouldBypassCache(request)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const shellCache = await caches.open(APP_SHELL_CACHE);
        return (await shellCache.match('/index.html')) || (await shellCache.match('/'));
      })
    );
    return;
  }
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE).then(async (cache) => {
      await Promise.allSettled(
        APP_SHELL_URLS.map(async (url) => {
          try {
            const response = await fetch(new Request(url, { cache: 'reload' }));
            if (response && response.ok) {
              await cache.put(url, response);
            }
          } catch {
            // Keep SW installation resilient even if an optional asset fails momentarily
          }
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (!VALID_CACHES.has(key)) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Ignore non-GET and byte-range requests
  if (request.method !== 'GET' || request.headers.has('range')) {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  
if (shouldBypassCache(request)) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const shellCache = await caches.open(APP_SHELL_CACHE);
        return (await shellCache.match('/index.html')) || (await shellCache.match('/'));
      })
    );
    return;
  }
  // Only handle http/https
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;

  const lowerPath = url.pathname.toLowerCase();
  const isVideoAsset =
    request.destination === 'video' ||
    lowerPath.endsWith('.mp4') ||
    lowerPath.endsWith('.webm') ||
    lowerPath.endsWith('.mov');

  const isViteDevAsset =
    isSameOrigin &&
    (url.pathname.startsWith('/node_modules/') ||
      url.pathname.startsWith('/src/') ||
      url.pathname.startsWith('/@vite/') ||
      url.pathname.startsWith('/@fs/') ||
      url.pathname.startsWith('/@id/') ||
      url.pathname.startsWith('/@react-refresh'));

  // Never cache or intercept API calls, Vite dev modules, or video streams
  if (
    isVideoAsset ||
    isViteDevAsset ||
    (isSameOrigin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/assets/videos/')))
  ) {
    return;
  }

  // Navigation requests (App Shell SPA): Network-First using fetch(request) directly
  // (constructing `new Request(request, { cache })` on navigate requests throws TypeError in browsers).
  if (request.mode === 'navigate' && isSameOrigin) {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok && networkResponse.headers.get('X-Admin-Route') !== 'active') {
            const shellCache = await caches.open(APP_SHELL_CACHE);
            shellCache.put('/index.html', networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch {
          const cachedIndex =
            (await caches.match('/index.html')) ||
            (await caches.match('/'));
          if (cachedIndex) return cachedIndex;
          return new Response(
            '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ELECTRO-MEN | Mode hors ligne</title></head><body style="font-family:sans-serif;padding:24px;text-align:center;color:#0f172a"><h1>ELECTRO-MEN</h1><p>Vous êtes actuellement hors ligne. Reconnectez-vous pour charger cette page.</p></body></html>',
            {
              status: 503,
              headers: { 'Content-Type': 'text/html; charset=utf-8' }
            }
          );
        }
      })()
    );
    return;
  }

  const isSupabaseHost =
    url.hostname.endsWith('.supabase.co') || url.hostname.endsWith('.supabase.in');

  // Never cache Supabase REST/Auth/Realtime/Functions API calls
  if (
    isSupabaseHost &&
    (url.pathname.startsWith('/rest/') ||
      url.pathname.startsWith('/auth/') ||
      url.pathname.startsWith('/realtime/') ||
      url.pathname.startsWith('/functions/'))
  ) {
    return;
  }

  // Uploaded media (/uploads/*) & external/Supabase Storage public images: Cache-First so images are downloaded once
  const isExternalProductImage =
    !isSameOrigin &&
    url.protocol === 'https:' &&
    (request.destination === 'image' ||
      (isSupabaseHost && url.pathname.startsWith('/storage/v1/object/public/')));

  if ((isSameOrigin && url.pathname.startsWith('/uploads/')) || isExternalProductImage) {
    event.respondWith(
      (async () => {
        const mediaCache = await caches.open(MEDIA_CACHE);
        const cached = await mediaCache.match(request);
        if (cached) {
          return cached;
        }
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && (networkResponse.ok || networkResponse.type === 'opaque')) {
            mediaCache
              .put(request, networkResponse.clone())
              .then(() => trimCacheEntries(MEDIA_CACHE, MAX_MEDIA_CACHE_ENTRIES))
              .catch(() => {});
          }
          return networkResponse;
        } catch {
          return new Response('', { status: 404, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  // Static App Shell / Vite bundles:
  // - Hashed Vite assets (/assets/*) -> Cache-First (content hash guarantees immutability)
  // - Unhashed static files (manifest, icons, root css/js) -> Network-First with cache fallback
  if (isSameOrigin) {
    if (url.pathname.startsWith('/assets/')) {
      event.respondWith(
        (async () => {
          const cached = await caches.match(request);
          if (cached) {
            return cached;
          }
          try {
            const networkResponse = await fetch(request);
            if (networkResponse && networkResponse.ok) {
              const runtimeCache = await caches.open(RUNTIME_CACHE);
              runtimeCache.put(request, networkResponse.clone()).catch(() => {});
            }
            return networkResponse;
          } catch {
            return new Response('', { status: 504, statusText: 'Offline' });
          }
        })()
      );
      return;
    }

    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' });
          if (networkResponse && networkResponse.ok) {
            const shellCache = await caches.open(APP_SHELL_CACHE);
            shellCache.put(request, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch {
          const cached = await caches.match(request);
          if (cached) return cached;
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  // Google Fonts: Stale-While-Revalidate
  if (
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  ) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        const networkPromise = fetch(request)
          .then(async (res) => {
            if (res && res.ok) {
              const runtimeCache = await caches.open(RUNTIME_CACHE);
              await runtimeCache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          return cached;
        }
        const net = await networkPromise;
        return net || new Response('', { status: 504, statusText: 'Offline' });
      })()
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
