// Service worker: makes Surat Mandi Rates installable and usable offline.
// - App shell (HTML/CSS/JS/icons) is precached; served network-first, from the cache when offline.
// - /api/* is network-first, falling back to the last copy seen (rates stay readable offline).
// - Page navigations are network-first, falling back to the cached shell.
// Bump VERSION when you change the list below or want every client to refetch the shell.
const VERSION = 'v7';
const SHELL = `shell-${VERSION}`;
const DATA = 'data-v1';
const FONTS = 'fonts-v1';

const SHELL_FILES = [
  '/', '/index.html', '/item.html', '/retail.html', '/retail.js',
  '/shop-rates.html', '/shop-rates.js', '/edit-log.html', '/edit-log.js', '/retail-common.js', '/auth.js',
  '/style.css', '/app.js', '/item.js', '/charts.js', '/pwa.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/favicon-32.png', '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  const keep = new Set([SHELL, DATA, FONTS]);
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google Fonts (CSS + font files)
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(req, FONTS));
    return;
  }
  if (url.origin !== self.location.origin) return;

  // Page navigations: always try the network so a fresh deploy shows up
  if (req.mode === 'navigate') {
    const PAGES = { '/retail': '/retail.html', '/shop-rates': '/shop-rates.html', '/edit-log': '/edit-log.html' };
    const shellPage = url.pathname.startsWith('/mandi/') ? '/item.html' : PAGES[url.pathname.replace(/\.html$/, '')] ?? '/index.html';
    event.respondWith(networkFirst(req, SHELL, shellPage));
    return;
  }

  // Data. The CSV export is a download, leave it to the browser.
  if (url.pathname.startsWith('/api/')) {
    if (url.pathname.endsWith('.csv')) return;
    event.respondWith(networkFirst(req, DATA));
    return;
  }

  // App files: network first, so a change shows up on the next load (cached copy only when offline)
  event.respondWith(networkFirst(req, SHELL));
});

async function networkFirst(req, cacheName, fallbackPath) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(fallbackPath ? stripQuery(req) : req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: !!fallbackPath })
      ?? (fallbackPath && (await caches.match(fallbackPath)));
    if (hit && !fallbackPath) return markOffline(hit);
    if (hit) return hit;
    if (!fallbackPath) {
      return new Response(JSON.stringify({ error: 'You are offline and this data has not been saved yet.' }), {
        status: 503, headers: { 'Content-Type': 'application/json' },
      });
    }
    throw err;
  }
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const fresh = fetch(req)
    .then((res) => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; })
    .catch(() => hit ?? Response.error());
  return hit ?? fresh;
}

// Tags a saved API copy so the page can say "server unreachable" instead of trusting old status.
async function markOffline(res) {
  const headers = new Headers(res.headers);
  headers.set('X-Offline-Copy', '1');
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers });
}

function stripQuery(req) {
  const u = new URL(req.url);
  u.search = '';
  return u.href;
}
