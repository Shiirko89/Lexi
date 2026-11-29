const CACHE='lexi-2026-11-29_1755';
const ASSETS=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin) return;
  const fresh=e.request.mode==='navigate'||u.pathname.endsWith('/')||/\.(html|js|json|webmanifest)$/.test(u.pathname);
  // 'reload' skips the browser HTTP cache, which on GitHub Pages holds index.html for 10 minutes
  const req=fresh?new Request(e.request.url,{cache:'reload',credentials:'same-origin'}):e.request;
  e.respondWith(caches.match(e.request).then(hit=>{
    const net=fetch(req).then(r=>{if(r.ok){const cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp));}return r;}).catch(()=>hit);
    return fresh?net.then(r=>r||hit):(hit||net);
  }));
});
