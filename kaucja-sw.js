'use strict';
const CACHE_PREFIX='kaucja-pwa:'+new URL(self.registration.scope).pathname+':';
const CACHE_NAME=CACHE_PREFIX+'2.7.0';
const ROOT=new URL(self.registration.scope);
const CORE=['Kaucja.html','kaucja-manifest.webmanifest','kaucja-icon-192.png','kaucja-icon-512.png']
 .map(path=>new URL(path,ROOT).href);
const ALLOWED=new Set(CORE);

self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE_NAME);
  await cache.addAll(CORE.map(url=>new Request(url,{cache:'reload',credentials:'same-origin'})));
  await self.skipWaiting();
 })());
});

self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE_NAME).map(key=>caches.delete(key)));
  await self.clients.claim();
 })());
});

async function staticNetworkFirst(request){
 let cache=null;
 try{cache=await caches.open(CACHE_NAME)}catch(error){}
 let response;
 try{
  response=await fetch(request,{cache:'no-cache'});
  if(response.ok&&!response.redirected){
   try{if(cache)await cache.put(request,response.clone())}catch(error){}
   return response;
  }
 }catch(error){}
 let previous;
 try{if(cache)previous=await cache.match(request)}catch(error){}
 if(previous)return previous;
 if(response)return response;
 return new Response('Brak połączenia. Uruchom Kaucję raz z internetem, aby pobrać pliki gry.',{
  status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}
 });
}

self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||request.headers.has('range'))return;
 if(!ALLOWED.has(request.url))return;
 event.respondWith(staticNetworkFirst(request));
});
