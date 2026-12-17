// Service worker i JUZ — punon plotësisht pa internet pa bllokuar hapjen e faqes.
// RRITE VERSIONIN me çdo publikim të ri (p.sh. juz-v7.13.40-cf), që pajisjet të marrin skedarët e rinj.
const VERSION = 'juz-v7.13.40-cf';
const FONT_CACHE = 'juz-font-1'; // mbetet mes versioneve
const QCF_CACHE = 'juz-qcf-1';   // fontet dhe kodet e texhvidit (QCF V4), mbeten mes versioneve
const AUDIO_CACHE = 'juz-audio-1'; // audioja e fjalëve dhe ajeteve (ruhet pas dëgjimit të parë)
const NET_TIMEOUT_MS = 12000;

const JUZ = Array.from({ length: 30 }, (_, i) => `/data/juz-${String(i + 1).padStart(2, '0')}.json`);
const CORE_PRECACHE = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/merge.js',
  '/paper.js',
  '/waqf.js',
  '/manifest.json',
  '/icons/logo.svg',
  '/icons/favicon.png',
  '/data/meta.json',
  '/data/pages.json',
];
const BG_PRECACHE = [
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/fonts/inter-latin-ext-wght-normal.woff2',
  '/fonts/inter-latin-wght-normal.woff2',
  '/fonts/literata-latin-ext-wght-normal.woff2',
  '/fonts/literata-latin-wght-normal.woff2',
  '/fonts/lora-latin-ext-wght-normal.woff2',
  '/fonts/lora-latin-wght-normal.woff2',
  '/fonts/noto-naskh-arabic-arabic-wght-normal.woff2',
  '/fonts/harmattan-arabic-400-normal.woff2',
  '/fonts/harmattan-arabic-700-normal.woff2',
  '/fonts/noto-sans-arabic-arabic-wght-normal.woff2',
  '/fonts/noto-kufi-arabic-arabic-wght-normal.woff2',
  '/fonts/scheherazade-new-arabic-400-normal.woff2',
  '/fonts/scheherazade-new-arabic-500-normal.woff2',
  '/fonts/scheherazade-new-arabic-600-normal.woff2',
  '/fonts/scheherazade-new-arabic-700-normal.woff2',
  '/textures/grain-day.webp',
  '/textures/grain-night.webp',
  ...JUZ,
];

function isGoodResponse(res) {
  return !!(res && res.ok && !res.redirected && (res.type === 'basic' || res.type === 'default'));
}

function isGoodHtml(res) {
  if (!isGoodResponse(res)) return false;
  return (res.headers.get('content-type') || '').toLowerCase().includes('text/html');
}

function fetchWithTimeout(request, ms = NET_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(request, { signal: ctrl.signal }).finally(() => clearTimeout(t));
}

function offlineFallbackHtml() {
  return new Response(
    '<!doctype html><html lang="sq"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>JUZ</title>' +
    '<style>body{font-family:system-ui,-apple-system,sans-serif;background:#ece2cb;color:#14261f;margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;text-align:center}' +
    '.box{max-width:340px;background:#faf5e8;border:1px solid #d9ccb0;border-radius:18px;padding:24px;box-shadow:0 10px 28px -10px rgba(20,38,31,.16)}' +
    'h1{font-size:19px;margin:0 0 8px}p{font-size:14px;opacity:.8;margin:0 0 18px;line-height:1.5}' +
    'button{background:#1c4a39;color:#fff;border:0;border-radius:12px;padding:12px 20px;font-size:15px;font-weight:600;cursor:pointer;width:100%}</style></head>' +
    '<body><div class="box"><h1>JUZ po lidhet…</h1><p>Lidhja me internetin po vonon. Do të provohet vetë pas pak sekondash.</p>' +
    '<button type="button" onclick="location.reload()">Provo përsëri tani</button></div>' +
    '<script>setTimeout(function(){location.reload();},4000);</script></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  );
}

async function warmBackground(cache) {
  const BATCH = 4;
  for (let i = 0; i < BG_PRECACHE.length; i += BATCH) {
    const slice = BG_PRECACHE.slice(i, i + BATCH);
    await Promise.allSettled(slice.map(async (u) => {
      if (await cache.match(u)) return;
      const res = await fetchWithTimeout(new Request(u, { cache: 'reload' }), NET_TIMEOUT_MS);
      if (isGoodResponse(res)) await cache.put(u, res);
    }));
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Ruajmë vetëm skedarët thelbësorë (~300 KB) gjatë instalimit, që rrjeti të mos ngarkohet me 64 kërkesa njëherësh.
    await Promise.allSettled(CORE_PRECACHE.map(async (u) => {
      const res = await fetchWithTimeout(new Request(u, { cache: 'reload' }), NET_TIMEOUT_MS);
      if (isGoodResponse(res)) await cache.put(u, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION && k !== FONT_CACHE && k !== QCF_CACHE && k !== AUDIO_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
    // 30 xhuzet dhe fontet ruhen me qetësi në grupe të vogla në sfond, pa penguar hapjen e faqes.
    const cache = await caches.open(VERSION);
    warmBackground(cache).catch(() => {});
  })());
});

function refresh(cache, request, key) {
  return fetchWithTimeout(request, NET_TIMEOUT_MS).then((res) => {
    if (!isGoodResponse(res)) return null;
    cache.put(key, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Fonti i Diyanetit: ruhet pas ngarkimit të parë që të punojë pa internet.
  if (url.pathname === '/api/font') {
    event.respondWith((async () => {
      const cache = await caches.open(FONT_CACHE);
      const hit = await cache.match('/api/font');
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put('/api/font', res.clone());
      return res;
    })());
    return;
  }
  // Texhvidi (QCF V4): ruhet pas herës së parë, që xhuzet e lexuara të hapen edhe pa internet.
  if (url.pathname === '/api/qcf-text' || url.pathname === '/api/qcf-font') {
    event.respondWith((async () => {
      const cache = await caches.open(QCF_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      // një përgjigje e pjesshme ("more") nuk ruhet: vjen e plotë herën tjetër
      if (res.ok && !/no-store/.test(res.headers.get('Cache-Control') || '')) cache.put(req, res.clone());
      return res;
    })());
    return;
  }
  if (url.pathname.startsWith('/api/')) return; // sinkronizimi asnjëherë në cache

  // Manifesti: gjithmonë nga rrjeti (Chrome e lexon për të përditësuar aplikacionin e instaluar).
  if (url.pathname === '/manifest.json') {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const net = await refresh(cache, req, '/manifest.json');
      return net || (await cache.match('/manifest.json')) || Response.error();
    })());
    return;
  }

  // Navigimi: gjithmonë shell-i HTML (edhe me ?k=KODI ose #/j/5), cache-first me rifreskim të sigurt nga '/'.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const cached = (await cache.match('/index.html')) || (await cache.match('/')) || (await caches.match('/index.html')) || (await caches.match('/'));
      const net = fetchWithTimeout('/', NET_TIMEOUT_MS).then((res) => {
        if (!isGoodHtml(res)) return null;
        cache.put('/', res.clone()).catch(() => {});
        cache.put('/index.html', res.clone()).catch(() => {});
        return res;
      }).catch(() => null);
      if (cached) {
        event.waitUntil(net);
        return cached;
      }
      return (await net) || offlineFallbackHtml();
    })());
    return;
  }

  // Gjithçka tjetër: cache-first me rifreskim në sfond.
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = (await cache.match(req, { ignoreSearch: true })) || (await caches.match(req, { ignoreSearch: true }));
    const net = refresh(cache, req, url.pathname);
    if (cached) {
      event.waitUntil(net);
      return cached;
    }
    return (await net) || Response.error();
  })());
});
