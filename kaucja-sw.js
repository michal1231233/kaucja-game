'use strict';
// Kaucja PWA — aktualizacja od wersji 2.8.2.
const ROOT = new URL(self.registration.scope);
const GAME = new URL('Kaucja.html', ROOT).href;
const PREFIX = 'kaucja-pwa:' + ROOT.pathname + ':';
const CACHE = PREFIX + '2.8.2-fix1';
const MIN = [2, 8, 2];

function compare(a, b) {
  for (let i = 0; i < 3; i++)
    if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

async function version(response) {
  if (!response || !response.ok ||
      !/^text\/html\b/i.test(response.headers.get('content-type') || '')) return null;
  try {
    const html = await response.clone().text();
    const m = html.match(/PROTOTYP\s+(\d+)\.(\d+)(?:\.(\d+))?/i);
    if (!m || !html.includes('id="game"') || !html.includes('kaucja_save_')) return null;
    const v = [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
    return compare(v, MIN) >= 0 ? v : null;
  } catch (_) { return null; }
}

async function getCached() {
  try {
    const keys = await caches.keys();
    let best = null;
    for (const key of [CACHE, ...keys.filter(k => k.startsWith(PREFIX) && k !== CACHE)]) {
      const response = await (await caches.open(key)).match(GAME);
      const v = await version(response);
      if (v && (!best || compare(v, best.v) > 0)) best = {response, v};
    }
    return best;
  } catch (_) { return null; }
}

async function download() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const url = new URL(GAME);
    url.searchParams.set('pwa-build', '282');
    url.searchParams.set('_', String(Date.now()));
    const response = await fetch(url.href, {
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: controller.signal
    });
    const v = await version(response);
    return v ? {response, v} : null;
  } catch (_) { return null; }
  finally { clearTimeout(timer); }
}

async function save(item) {
  if (!item) return;
  try {
    const copy = item.response.clone();
    const cache = await caches.open(CACHE);
    const previous = await version(await cache.match(GAME));
    if (!previous || compare(item.v, previous) >= 0) {
      await cache.put(GAME, copy);
    }
  } catch (_) {}
}

function unavailable() {
  return new Response(`<!doctype html>
  <html lang="pl">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Kaucja Game – aktualizacja</title>
  <style>
  body{margin:0;padding:24px;min-height:100vh;box-sizing:border-box;display:grid;place-items:center;background:#073b1e;color:white;font:18px system-ui}
  main{max-width:380px;text-align:center}
  a{display:block;color:#073b1e;background:#b9f5ae;border-radius:12px;padding:14px;margin:12px 0;font-weight:bold;text-decoration:none}
  </style>
  <main>
  <h1>Aktualizacja Kaucja Game</h1>
  <p>Nie mam jeszcze aktualnej kopii gry. Połącz się z internetem i spróbuj ponownie.</p>
  <a href="./Kaucja.html?pwa-update=282">Pobierz aktualną wersję</a>
  <p>Twoje postępy nie zostały usunięte.</p>
  </main></html>`, {
    status: 503,
    headers: {
      'Content-Type':'text/html; charset=utf-8',
      'Cache-Control':'no-store'
    }
  });
}

function within(promise, ms, fallback) {
  let timer;
  return Promise.race([
    promise,
    new Promise(resolve => {
      timer = setTimeout(() => resolve(fallback), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

self.addEventListener('install', event =>
  event.waitUntil(self.skipWaiting())
);

self.addEventListener('activate', event =>
  event.waitUntil(self.clients.claim())
);

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;

  const url = new URL(request.url);
  if (url.origin !== ROOT.origin ||
      url.pathname !== new URL(GAME).pathname) return;

  if ([...url.searchParams.keys()].some(k =>
    !['update','pwa-update','pwa-repair','utm_source'].includes(k))) return;

  const refresh = url.searchParams.has('pwa-update') ||
                  url.searchParams.has('update');

  const backup = getCached();
  const network = download();

  event.waitUntil(network.then(save).catch(() => {}));

  event.respondWith((async () => {
    const cached = await within(backup, 3000, null);
    const latest = cached && !refresh
      ? await within(network, 4000, null)
      : await network;

    if (latest && (!cached ||
        compare(latest.v, cached.v) >= 0)) return latest.response;

    return cached ? cached.response : unavailable();
  })());
});
