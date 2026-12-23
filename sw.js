// Gaze Overlay Studio Service Worker (PWA + controlled cache updates)
const SW_VERSION = '1.7.1';
const CACHE_VERSION = `gaze-studio-v${SW_VERSION}`;
const RUNTIME_CACHE = `gaze-studio-runtime-v${SW_VERSION}`;

const APP_SHELL_URLS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icons/icon.svg',
  './icons/apple-touch-icon.png',
  './icons/pwa-192x192.png',
  './icons/pwa-512x512.png',
  './icons/pwa-maskable-512x512.png',
  './js/analytics.js',
  './js/app.js',
  './js/annotations.js',
  './js/config.js',
  './js/debugConsole.js',
  './js/demo.js',
  './js/dwellCursor.js',
  './js/exporter.js',
  './js/i18n.js',
  './js/keyframes.js',
  './js/models3d.js',
  './js/nativeBridge.js',
  './js/overlay.js',
  './js/pwa.js',
  './js/recording.js',
  './js/storage.js',
  './js/telemetry.js',
  './js/tracker.js',
  './js/ui.js',
  './js/vendor/three.module.js',
  './js/vendor/three.core.js',
  './js/vendor/OrbitControls.js',
  './js/vendor/RoomEnvironment.js',
  './js/vendor/faceTriangulation.js',
];

function isCacheableResponse(res) {
  return res && res.status === 200 && (res.type === 'basic' || res.type === 'cors' || res.type === 'opaque');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async (cache) => {
      // Cache individually so one optional asset never breaks full SW install
      await Promise.all(
        APP_SHELL_URLS.map(async (url) => {
          try {
            const req = new Request(url, { cache: 'reload' });
            const res = await fetch(req);
            if (isCacheableResponse(res)) {
              await cache.put(url, res);
            }
          } catch {
            // ignore offline/transient fetch errors during install
          }
        })
      );
    })
  );
  // Activate immediately so older cached PWAs never get trapped on stale versions
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_VERSION && k !== RUNTIME_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'GET_VERSION') {
    event.ports?.[0]?.postMessage({ version: CACHE_VERSION });
    return;
  }
  if (data.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {})
        .then(() => {
          try {
            event.ports?.[0]?.postMessage({ cleared: true });
          } catch {
            // ignore closed MessagePort
          }
        })
    );
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;
  const isMediaPipeAsset =
    url.hostname.includes('cdn.jsdelivr.net') ||
    url.hostname.includes('storage.googleapis.com');

  // Heavy external MediaPipe WASM/model files: cache-first for fast offline reuse
  if (isMediaPipeAsset) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (isCacheableResponse(res)) {
            cache.put(req, res.clone());
          }
          return res;
        } catch {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  if (!isSameOrigin) return;

  // Never serve stale sw.js or version.json from Service Worker cache
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/version.json')) return;

  // Static icons: cache-first with background refresh
  if (url.pathname.includes('/icons/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req)
          .then((res) => {
            if (isCacheableResponse(res)) {
              const copy = res.clone();
              caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || net;
      })
    );
    return;
  }

  // HTML, JS, CSS, manifest: network-first with no-store bypass on navigation so updates apply reliably
  const indexUrl = new URL('./index.html', self.registration.scope).href;
  const cacheKey = req.mode === 'navigate' ? indexUrl : url.pathname;
  const netPromise = req.mode === 'navigate'
    ? fetch(url.href, { cache: 'no-store' })
    : fetch(req);
  event.respondWith(
    netPromise
      .then((res) => {
        if (isCacheableResponse(res)) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(cacheKey, copy));
        }
        return res;
      })
      .catch(async () => {
        const exact = await caches.match(req, { ignoreSearch: true });
        if (exact) return exact;
        const fallback = await caches.match(cacheKey);
        if (fallback) return fallback;
        if (req.mode === 'navigate') {
          return (await caches.match(indexUrl)) || Response.error();
        }
        return Response.error();
      })
  );
});
