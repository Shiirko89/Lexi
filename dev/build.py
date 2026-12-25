import json, pathlib, datetime
from PIL import Image, ImageDraw

root = pathlib.Path(__file__).parent
src = root / 'src'
out = root / 'dist'
out.mkdir(exist_ok=True)

BUILD = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
CACHE = 'lexi-' + BUILD.replace(' ', '_').replace(':', '')

css = (src / 'style.css').read_text()
parts = ['01-core.js', '02-session.js', '03-views.js', '04-data.js', '07-speak.js', '06-sync.js', '05-init.js']
js = "const BUILD = '" + BUILD + "';\n" + '\n'.join((src / f).read_text() for f in parts)
html = (src / 'index.template.html').read_text().replace('/*CSS*/', css).replace('/*JS*/', js.replace('</script', '<\\/script'))
(out / 'index.html').write_text(html)

(out / 'manifest.webmanifest').write_text(json.dumps({
    "name": "Lexi — vocabulary trainer", "short_name": "Lexi", "start_url": "./?v=" + CACHE, "scope": "./",
    "display": "standalone", "background_color": "#f4f4f7", "theme_color": "#4338ca",
    "description": "Learn vocabulary with spaced repetition, context, listening and grammar practice.",
    "icons": [
        {"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
        {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
        {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]}, indent=1))

(out / 'version.json').write_text(json.dumps({"build": BUILD}))

SW = r"""const CACHE='__CACHE__';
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
"""
(out / 'sw.js').write_text(SW.replace('__CACHE__', CACHE))


def icon(size):
    im = Image.new('RGB', (size, size), (67, 56, 202))
    d = ImageDraw.Draw(im)
    bw = size * 0.17
    gap = size * 0.07
    base = size * 0.78
    x0 = (size - (3 * bw + 2 * gap)) / 2
    for i, hh in enumerate([0.22, 0.4, 0.58]):
        x = x0 + i * (bw + gap)
        d.rounded_rectangle([x, base - size * hh, x + bw, base], radius=bw * 0.35, fill=(255, 255, 255))
    return im


icon(512).save(out / 'icon-512.png')
icon(192).save(out / 'icon-192.png')
icon(180).save(out / 'apple-touch-icon.png')
print('built', BUILD, (out / 'index.html').stat().st_size, 'bytes')
