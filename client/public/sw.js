/* Framity service worker.
 *
 * Makes the installed app (and the website) start and switch screens like a native app:
 *  - app code (/_next/static, content-hashed and immutable) is served straight from disk
 *  - fonts, icons and the MediaPipe AI runtime + models are cached after first use, so the
 *    Studio's preview / background removal don't re-download ~20 MB every session
 *  - pages are always fetched fresh, falling back to the last copy (or an offline screen)
 *    when there is no connection
 *  - /api, uploads, video range requests and Next.js data requests are never touched
 *
 * Plain JS with no build step on purpose: Next 16 builds with Turbopack, which the PWA plugins
 * (next-pwa, @serwist/next) don't support. Bump VERSION to drop the old runtime caches.
 * The editor's own video cache (capflow-editor-video-*) is left alone.
 */
const VERSION = 'v2';
const PREFIX = 'capflow-app-';
const STATIC_CACHE = `${PREFIX}static-${VERSION}`; // hashed app code: cache-first
const ASSET_CACHE = `${PREFIX}assets-${VERSION}`; // fonts, icons, AI runtime/models
const PAGE_CACHE = `${PREFIX}pages-${VERSION}`; // last good copy of each page, offline only
const KEEP = [STATIC_CACHE, ASSET_CACHE, PAGE_CACHE];

const LIMITS = { [STATIC_CACHE]: 600, [ASSET_CACHE]: 120, [PAGE_CACHE]: 30 };

const PRECACHE = ['/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png', '/logo/framity.svg', '/logo/framity-mark.svg', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(ASSET_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => {})
      // content-hashed assets can't go stale, so a new worker can take over right away
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(PREFIX) && !KEEP.includes(n)).map((n) => caches.delete(n)));
      // start the page request in parallel with booting this worker
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
      await self.clients.claim();
    })(),
  );
});

/* ---------------------------------------------------------------------------------------- */

const sameOrigin = (url) => url.origin === self.location.origin;

const isNextData = (request, url) =>
  request.headers.get('RSC') === '1' || request.headers.has('Next-Router-Prefetch') || url.searchParams.has('_rsc');

const ASSET_EXT = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|wasm|tflite|task|json|lottie)$/i;

async function trim(cacheName) {
  const max = LIMITS[cacheName];
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  // oldest first (Cache Storage keeps insertion order)
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

const cacheable = (res) => res && (res.ok || res.type === 'opaque');

async function put(cacheName, request, response) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response);
    trim(cacheName);
  } catch {
    // storage full or blocked: serving from the network is fine
  }
}

async function cacheFirst(event, cacheName) {
  const cached = await caches.match(event.request, { cacheName });
  if (cached) return cached;
  const res = await fetch(event.request);
  if (cacheable(res)) event.waitUntil(put(cacheName, event.request, res.clone()));
  return res;
}

async function staleWhileRevalidate(event, cacheName) {
  const cached = await caches.match(event.request, { cacheName });
  const network = fetch(event.request)
    .then((res) => {
      if (cacheable(res)) event.waitUntil(put(cacheName, event.request, res.clone()));
      return res;
    })
    .catch((err) => {
      if (cached) return cached;
      throw err;
    });
  if (cached) {
    event.waitUntil(network.catch(() => {}));
    return cached;
  }
  return network;
}

async function networkFirstPage(event) {
  try {
    const res = (await event.preloadResponse) || (await fetch(event.request));
    // keep only real pages, not the redirect to /login or an error page
    if (res.ok && !res.redirected && res.type === 'basic') event.waitUntil(put(PAGE_CACHE, event.request, res.clone()));
    return res;
  } catch {
    const cached = (await caches.match(event.request, { cacheName: PAGE_CACHE, ignoreSearch: true })) || (await caches.match('/dashboard', { cacheName: PAGE_CACHE }));
    return cached || offlinePage();
  }
}

function offlinePage() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0b0908"><title>Framity · Offline</title>
<style>html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;background:#0b0908;color:#fafaf9;font:15px/1.5 Inter,system-ui,-apple-system,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
img{width:64px;height:64px;border-radius:16px;margin-bottom:18px}h1{font-size:20px;margin:0 0 6px}p{margin:0 0 22px;color:rgba(255,255,255,.55)}
button{border:0;border-radius:12px;padding:11px 20px;font:600 14px Inter,system-ui,sans-serif;color:#fff;background:linear-gradient(135deg,#ff6b35,#ff3970);cursor:pointer}</style></head>
<body><div><img src="/icons/icon-192.png" alt=""><h1>You're offline</h1><p>Framity will pick up where you left off as soon as you're back online.</p><button onclick="location.reload()">Try again</button></div>
<script>addEventListener('online',()=>location.reload())</script></body></html>`;
  return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** Files shared to Framity from the phone's gallery (share_target in the manifest): kept until the AI Editor takes them. */
async function takeShared(request) {
  try {
    const files = (await request.formData()).getAll('files').filter((f) => f && f.size).slice(0, 20);
    await caches.delete('framity-shared');
    const cache = await caches.open('framity-shared');
    await Promise.all(files.map((f, i) => cache.put(`/shared/${i}`, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || `file ${i + 1}`) } }))));
  } catch {
    // too large to keep: the page opens without them
  }
  return Response.redirect('/ai-editor', 303);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'POST' && new URL(request.url).pathname === '/ai-editor/share') {
    event.respondWith(takeShared(request));
    return;
  }
  if (request.method !== 'GET') return;
  // video seeking etc.: let the browser handle partial content itself
  if (request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (sameOrigin(url)) {
    if (url.pathname.startsWith('/api/')) return; // account data, uploads, exports: always live
    if (url.pathname === '/sw.js') return;
    if (isNextData(request, url)) return; // Next.js router data; it has its own cache

    if (request.mode === 'navigate') {
      event.respondWith(networkFirstPage(event));
      return;
    }
    if (url.pathname.startsWith('/_next/static/')) {
      event.respondWith(cacheFirst(event, STATIC_CACHE));
      return;
    }
    if (url.pathname.startsWith('/mediapipe/')) {
      event.respondWith(cacheFirst(event, ASSET_CACHE));
      return;
    }
    if (url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest' || ASSET_EXT.test(url.pathname)) {
      event.respondWith(staleWhileRevalidate(event, ASSET_CACHE));
    }
    return;
  }

  // third-party files that never change for a given URL
  if (url.hostname === 'fonts.gstatic.com' || (url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/mediapipe-models/'))) {
    event.respondWith(cacheFirst(event, ASSET_CACHE));
    return;
  }
  if (url.hostname === 'fonts.googleapis.com') {
    event.respondWith(staleWhileRevalidate(event, ASSET_CACHE));
  }
});

/* ---------------------------------------------------------------------------------------- */
/* Warm-up: the installed app asks for the main screens' code (and optionally the AI runtime)
   to be fetched in the background, so the first open of the Studio is instant too. */

const STATIC_REF = /\/_next\/static\/[^"'\s)\\]+?\.(?:js|css)/g;

async function warm({ pages = [], assets = [] }) {
  const staticCache = await caches.open(STATIC_CACHE);
  const assetCache = await caches.open(ASSET_CACHE);
  const found = new Set();

  for (const page of pages) {
    try {
      const res = await fetch(page, { credentials: 'same-origin' });
      if (!res.ok || res.redirected) continue;
      const html = await res.text();
      for (const m of html.match(STATIC_REF) || []) found.add(m);
    } catch {
      /* offline: try next time */
    }
  }

  for (const path of found) {
    if (await staticCache.match(path)) continue;
    try {
      const res = await fetch(path);
      if (res.ok) await staticCache.put(path, res);
    } catch {
      /* ignore */
    }
  }

  for (const path of assets) {
    if (await assetCache.match(path)) continue;
    try {
      const res = await fetch(path);
      if (res.ok) await assetCache.put(path, res);
    } catch {
      /* ignore */
    }
  }
  await trim(STATIC_CACHE);
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'WARM') event.waitUntil(warm(data));
  // signing out: forget the offline copies of signed-in pages
  if (data.type === 'CLEAR_PAGES') event.waitUntil(caches.delete(PAGE_CACHE));
});
