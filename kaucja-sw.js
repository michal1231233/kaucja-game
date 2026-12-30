'use strict';
// Kaucja PWA 2.7.1
const ROOT = new URL(self.registration.scope);
const GAME = new URL('Kaucja.html', ROOT).href;
const CACHE_PREFIX = 'kaucja-pwa:' + ROOT.pathname + ':';
const CACHE_NAME = CACHE_PREFIX + '2.7.1';
const NETWORK_TIMEOUT = 6000;
const CACHE_TIMEOUT = 1000;

function within(promise, ms, fallback) {
  let timer;
  return Promise.race([
    promise,
    new Promise(resolve => {
      timer = setTimeout(() => resolve(fallback), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

async function networkGame(request) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    NETWORK_TIMEOUT
  );

  try {
    const response = await fetch(request, {
      cache: 'no-store',
      signal: controller.signal
    });

    if (!response.ok || response.redirected ||
        !/^text\/html\b/i.test(
          response.headers.get('content-type') || ''
        )) return null;

    await response.clone().arrayBuffer();
    return response;

  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function cachedGame() {
  try {
    const current = await caches.open(CACHE_NAME);
    const fresh = await current.match(GAME);

    if (fresh) return fresh;

    const keys = await caches.keys();

    for (const key of keys.filter(
      k => k.startsWith(CACHE_PREFIX) &&
           k !== CACHE_NAME
    ).reverse()) {
      const previous =
        await (await caches.open(key)).match(GAME);

      if (previous && previous.ok) return previous;
    }
  } catch (_) {}

  return null;
}

async function saveGame(response) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(GAME, response);
  } catch (_) {}
}

function unavailable() {
  return new Response(`
    <!doctype html>
    <html lang="pl">
    <meta charset="utf-8">
    <meta name="viewport"
      content="width=device-width,initial-scale=1">
    <meta name="theme-color" content="#073b1e">
    <title>Kaucja Game</title>
    <style>
      body {
        margin:0;
        padding:24px;
        min-height:100vh;
        box-sizing:border-box;
        display:grid;
        place-items:center;
        background:#073b1e;
        color:white;
        font:18px system-ui;
      }
      main {
        max-width:380px;
        text-align:center;
      }
      a {
        display:block;
        color:#073b1e;
        background:#b9f5ae;
        border-radius:12px;
        padding:14px;
        margin:12px 0;
        font-weight:bold;
        text-decoration:none;
      }
      p {line-height:1.5}
    </style>
    <main>
      <h1>Kaucja Game</h1>
      <p>Nie udało się teraz pobrać gry.
      Sprawdź połączenie z internetem
      i spróbuj ponownie.</p>
      <a href="./Kaucja.html">
        Spróbuj ponownie
      </a>
      <a href="./Kaucja.html?pwa-repair=271">
        Otwórz aktualną grę z internetu
      </a>
      <p>Twoje dane gry nie zostały usunięte.</p>
    </main>
    </html>
  `, {
    status:503,
    headers:{
      'Content-Type':'text/html; charset=utf-8',
      'Cache-Control':'no-store'
    }
  });
}

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const request = event.request;

  if (request.method !== 'GET' ||
      request.mode !== 'navigate' ||
      request.url !== GAME) return;

  const backup = within(
    cachedGame(), CACHE_TIMEOUT, null
  ).catch(() => null);

  const result = (async () => {
    const latest = await networkGame(request);

    if (latest) {
      return {
        response: latest,
        copy: latest.clone()
      };
    }

    const previous = await backup;

    return {
      response: previous || unavailable(),
      copy: previous ? previous.clone() : null
    };
  })();

  event.respondWith(
    result.then(item => item.response)
  );

  event.waitUntil(
    result.then(item =>
      item.copy ? saveGame(item.copy) : undefined
    ).catch(() => {})
  );
});
