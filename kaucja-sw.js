'use strict';
// Kaucja 5.0 — canonical case-sensitive URL; preserve saves and app identity.
const ROOT = new URL(self.registration.scope);
const GAME = new URL('Kaucja.html', ROOT);
const ALIAS = new URL('kaucja.html', ROOT);
const PREFIX = 'kaucja-pwa:' + ROOT.pathname + ':';
const CACHE = PREFIX + '500-enterprise-1';
const BUILD = '<meta name="kaucja-build" content="500-enterprise-1">';
let writes = Promise.resolve();
const ASSETS = ['kaucja-manifest.webmanifest', 'kaucja-icon-192.png', 'kaucja-icon-512.png'].map(x => new URL(x, ROOT).href);
// Reject error pages, redirect stubs and incomplete/older deployments.
async function verified(response) {
  if (!response || !response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') || '')) return false;
  try {
    const html = await response.clone().text();
    return html.includes(BUILD) && html.includes('id="game"') &&
      html.includes('kaucja_save_v28') && html.includes('kaucja_v46_state') && html.includes('id="duelPanel42"') && html.includes('id="marketPanel43"') && html.includes('features43:true') && html.includes('id="rankPanel44"') && html.includes('id="installPanel44"') && html.includes('id="genderPanel45"') && html.includes('/* AUDIO45 */') && html.includes('id="safetyPanel46"') && html.includes('kaucja_v46_map_send') && html.includes('id="businessPanel50"') && html.includes('const MAX_LEVEL=120') && html.includes('kaucja_v50_action') &&
      /<\/html>\s*$/i.test(html);
  } catch { return false; }
}
async function download() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const url = new URL(GAME);
    url.searchParams.set('_pwa', String(Date.now()));
    const response = await fetch(url.href, {cache:'no-store', credentials:'same-origin', redirect:'error', signal:controller.signal});
    return await verified(response) ? response : null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}
async function cachedGame() {
  try {
    const cache = await caches.open(CACHE);
    const response = await cache.match(GAME.href);
    return await verified(response) ? response : null;
  } catch { return null; }
}
function save(response) {
  if (!response) return Promise.resolve();
  const copy = response.clone();
  writes = writes.then(async () => (await caches.open(CACHE)).put(GAME.href, copy)).catch(()=>{});
  return writes;
}
function unavailable() {
  return new Response(`<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kaucja – aktualizacja</title><style>body{background:#073b1e;color:white;font:18px system-ui;padding:24px}a{color:#c6ffb5}</style><h1>Kaucja Game</h1><p>Nowa wersja nie jest jeszcze dostępna. Połącz się z internetem i ponów próbę. Zapis gry nie został usunięty.</p><a href="./Kaucja.html?release=500">Sprawdź ponownie</a></html>`,{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await download();
    // Do not activate if Pages has not finished deploying the game.
    if (!response) throw new Error('Kaucja 5.0 not deployed yet');
    const cache = await caches.open(CACHE);
    await cache.put(GAME.href, response);
    // Icons and manifest are also available offline; a missing icon must not block a game update.
    await Promise.allSettled(ASSETS.map(async href => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const asset = await fetch(href, {cache:'reload', credentials:'same-origin', signal:controller.signal});
        if (asset.ok) await cache.put(href, asset);
      } finally { clearTimeout(timer); }
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  // Never clear localStorage, IndexedDB, Supabase session or old caches.
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Only serve the game's own install assets; never intercept auth or database requests.
  const assetUrl = new URL(url); assetUrl.search = ''; assetUrl.hash = '';
  if (ASSETS.includes(assetUrl.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) { await cache.put(assetUrl.href, response.clone()).catch(()=>{}); return response; }
      } catch {}
      return await cache.match(assetUrl.href) || new Response('', {status:503});
    })());
    return;
  }
  if (request.mode !== 'navigate') return;
  if (url.origin !== ROOT.origin || ![GAME.pathname,ALIAS.pathname].includes(url.pathname)) return;
  // Only game-document navigation. Never intercept Supabase or other resources.
  if (url.pathname === ALIAS.pathname) {
    const target = new URL(GAME); target.search = url.search; target.hash = url.hash;
    event.respondWith(Response.redirect(target.href,302)); return;
  }
  const network = download();
  // Clone for cache before the body is handed to the browser.
  const stored = network.then(save).catch(()=>{});
  event.waitUntil(stored);
  event.respondWith((async () => {
    const fallback = await cachedGame();
    let timer;
    const latest = fallback ? await Promise.race([network,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),2500)})]).finally(()=>clearTimeout(timer)) : await network;
    return latest || fallback || unavailable();
  })());
});
