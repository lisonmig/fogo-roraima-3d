/* sw.js — Service Worker isolado do Beta Game (/beta-game/) */
const CACHE_NAME = 'guardiao-rr-beta-v6';

const SHELL_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './antigravity_lab/mundo_v2/jogo.html',
  './antigravity_lab/mundo_v2/jogo/jogo.css',
  './antigravity_lab/mundo_v2/jogo/icones/icon-180.png',
  './antigravity_lab/mundo_v2/jogo/icones/icon-192.png',
  './antigravity_lab/mundo_v2/jogo/icones/icon-512.png',
  './antigravity_lab/ibgl/index.html',
  './antigravity_lab/ibgl/playground.html'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      await Promise.allSettled(SHELL_URLS.map((u) => cache.add(u)));
    } catch (_) {}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('guardiao-rr-beta-') && k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;

  const p = url.pathname.toLowerCase();
  if (/\.(bin|webp|jpg|jpeg|gltf|mp4|zip)$/.test(p)) return;
  const ehAssetLeve = /\.(png|json)$/.test(p);

  if (ehAssetLeve) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const resp = await fetch(req);
        if (resp && resp.ok && resp.type === 'basic') cache.put(req, resp.clone()).catch(() => {});
        return resp;
      } catch (_) {
        return cached || new Response('', { status: 504, statusText: 'Offline' });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const resp = await fetch(req);
      if (resp && resp.ok && resp.type === 'basic') cache.put(req, resp.clone()).catch(() => {});
      return resp;
    } catch (_) {
      const cached = await cache.match(req);
      return cached || new Response('Offline', { status: 503, statusText: 'Offline' });
    }
  })());
});
