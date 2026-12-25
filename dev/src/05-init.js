// ===== updates =====
// iOS keeps an installed web app's cached copy for a long time, so the page checks
// a tiny uncached file on every launch and heals itself if it is behind.
// True while a reload or redraw would interrupt something: a session, an open sheet or typing.
function busyUI() {
  const a = document.activeElement;
  return !!document.querySelector('.full,.sheet-wrap') || !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox');
}
function whenIdle(fn) { if (!busyUI()) fn(); else setTimeout(() => whenIdle(fn), 2000); }

async function forceUpdate(quiet) {
  if (!quiet) {
    toast('Checking for an update…');
    let j = null;
    try { j = await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json(); } catch (e) { /* offline */ }
    if (!j || !j.build) { toast('No connection. The app keeps working offline.'); return; }   // never drop the offline copy without a new one
    if (j.build === BUILD) { toast('You have the latest version'); return; }
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.update();
    const keys = (await caches.keys()).filter(k => k.startsWith('lexi-'));   // other apps share this address
    await Promise.all(keys.map(k => caches.delete(k)));
  } catch (e) { /* ignore */ }
  const u = new URL(location.href);
  u.searchParams.set('u', Date.now().toString(36));   // a URL no cache holds
  setTimeout(() => location.replace(u.toString()), 300);
}

function updateBanner(build) {
  if (document.getElementById('updbar')) return;
  document.body.append(h('div', { class: 'toast', id: 'updbar', style: 'bottom:calc(env(safe-area-inset-bottom) + 150px)' },
    'Version ' + build + ' is ready. ',
    h('b', { style: 'text-decoration:underline', onclick: () => forceUpdate() }, 'Update now')));
}

async function checkVersion() {
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!j.build || j.build === BUILD) { sessionStorage.removeItem('lexi.upd'); return; }
    if (sessionStorage.getItem('lexi.upd') === j.build) { updateBanner(j.build); return; }  // healing once was not enough
    whenIdle(() => { sessionStorage.setItem('lexi.upd', j.build); forceUpdate(true); });
  } catch (e) { /* offline: keep what we have */ }
}

// ===== init =====
render();
if (location.search) history.replaceState(null, '', location.pathname + location.hash);   // drop cache-busting params
checkVersion();
if (typeof syncOn === 'function' && syncOn()) syncNow(true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (syncOn() && syncTimer) syncNow(true); return; }   // leaving the app: send what's pending
  checkVersion();
  if (typeof syncOn === 'function' && syncOn()) syncNow(true);
});

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true; whenIdle(() => location.reload());
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    reg.update();
    setInterval(() => reg.update(), 9e5);
  }).catch(() => { /* offline cache is optional */ });
}
