'use strict';
// Kaucja PWA — naprawa 3.1.0 (nie zmienia zapisu gry).
const ROOT = new URL(self.registration.scope);
const GAME = new URL('kaucja.html', ROOT);
const OLD_GAME = new URL('Kaucja.html', ROOT);
const PREFIX = 'kaucja-pwa:' + ROOT.pathname + ':';
const CACHE = PREFIX + '3.1.0-casefix1';
const MIN = [3, 0, 0];
const PARAMS = new Set(['update', 'pwa-update', 'pwa-repair', 'pwa-launch', 'utm_source']);
let writes = Promise.resolve();

function compare(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

async function version(response) {
  if (!response || !response.ok ||
      !/^text\/html\b/i.test(response.headers.get('content-type') || '')) return null;
  try {
    const html = await response.clone().text();
    const m = html.match(/PROTOTYP\s+(\d+)\.(\d+)(?:\.(\d+))?/i);
    if (!m || !/\bid\s*=\s*["']game["']/i.test(html) ||
        !html.includes('kaucja_save_')) return null;
    const v = [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
    return compare(v, MIN) >= 0 ? v : null;
  } catch (_) { return null; }
}

async function cachedGame() {
  try {
    const keys = await caches.keys();
    let best = null;
    for (const key of [CACHE, ...keys.filter(k => k.startsWith(PREFIX) && k !== CACHE)]) {
      const cache = await caches.open(key);
      for (const url of [GAME.href, OLD_GAME.href]) {
        const response = await cache.match(url);
        const v = await version(response);
        if (v && (!best || compare(v, best.v) > 0)) best = {response, v};
      }
    }
    return best;
  } catch (_) { return null; }
}

async function download() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    // W repozytorium prawdziwa gra ma nazwę kaucja.html.
    const url = new URL(GAME.href);
    url.searchParams.set('_pwa', String(Date.now()));
    const response = await fetch(url.href, {
      cache: 'no-store', credentials: 'same-origin',
      redirect: 'error', signal: controller.signal
    });
    const v = await version(response);
    return v ? {response, v} : null;
  } catch (_) { return null; }
  finally { clearTimeout(timer); }
}

function save(item) {
  if (!item) return Promise.resolve();
  let copy;
  try { copy = item.response.clone(); } catch (_) { return Promise.resolve(); }
  writes = writes.then(async () => {
    const cache = await caches.open(CACHE);
    const previous = await version(await cache.match(GAME.href));
    if (!previous || compare(item.v, previous) >= 0) await cache.put(GAME.href, copy);
  }).catch(() => {});
  return writes;
}

function unavailable() {
  return new Response(`<!doctype html><html lang="pl"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Kaucja Game – aktualizacja</title>
  <style>body{margin:0;padding:24px;min-height:100vh;box-sizing:border-box;display:grid;place-items:center;background:#073b1e;color:white;font:18px system-ui}main{max-width:380px;text-align:center}a{display:block;color:#073b1e;background:#b9f5ae;border-radius:12px;padding:14px;margin:12px 0;font-weight:bold;text-decoration:none}</style>
  <main><h1>Kaucja Game</h1><p>Brak dostępnej kopii gry. Połącz się z internetem i spróbuj ponownie.</p>
  <a href="./kaucja.html?pwa-update=310">Sprawdź aktualizację</a><p>Mechanizm aktualizacji nie usuwa zapisów gry.</p></main></html>`, {
    status: 503,
    headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}
  });
}

function within(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise(resolve => {
    timer = setTimeout(() => resolve(null), ms);
  })]).finally(() => clearTimeout(timer));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    await download().then(save).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  // Bez kasowania cache poprzednich wydań ani danych localStorage/IndexedDB.
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== ROOT.origin ||
      (url.pathname !== GAME.pathname && url.pathname !== OLD_GAME.pathname)) return;
  // Pozostałe strony, połączenia Supabase, API i zapisy nie są przechwytywane.
  if ([...url.searchParams.keys()].some(k => !PARAMS.has(k))) return;

  const refresh = url.searchParams.has('pwa-update') || url.searchParams.has('update');
  const backup = cachedGame();
  const network = download();
  event.waitUntil(network.then(save).catch(() => {}));

  event.respondWith((async () => {
    const cached = await backup;
    const latest = cached && !refresh ? await within(network, 8000) : await network;
    if (latest && (!cached || compare(latest.v, cached.v) >= 0)) return latest.response;
    return cached ? cached.response : unavailable();
  })());
});
