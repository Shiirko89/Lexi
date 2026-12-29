const CACHE='lexi-2026-12-29_2353';
const ASSETS=['./','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(a=>new Request(a,{cache:'reload'})))).then(()=>self.skipWaiting()));});
// Only this app's caches: other apps on the same address have their own.
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('lexi-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.endsWith('version.json')) return;
  if(e.request.mode==='navigate'){
    // Newest page first, but on a weak signal open the saved copy after 3 seconds instead of waiting.
    e.respondWith((async()=>{
      const c=await caches.open(CACHE), saved=await c.match('./');
      const net=fetch(new Request('./',{cache:'reload'})).then(async r=>{if(r.ok) await c.put('./',r.clone());return r;});
      if(!saved) return net;
      e.waitUntil(net.catch(()=>{}));
      return Promise.race([net.then(r=>r.ok?r:saved).catch(()=>saved),new Promise(r=>setTimeout(()=>r(saved),3000))]);
    })());
    return;
  }
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request)));
});
