// 新しい版を優先し、電波がないときは前回の版で開く
const C = 'body-control-v1';
const FILES = ['./', 'index.html', 'shell.js', 'config.js', 'private.enc', 'manifest.webmanifest', 'vendor/supabase.js', 'vendor/motion.js', 'vendor/number-flow.js', 'icons/icon-180.png', 'icons/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('body-control-') && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  const own = u.origin === location.origin && u.href.startsWith(self.registration.scope), font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname); if (!own && !font) return;
  const key = own ? u.origin + u.pathname : e.request;
  e.respondWith((async () => { const c = await caches.open(C);
    if (font) { const h = await c.match(key); if (h) return h; }
    try { const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000); const r = await fetch(own ? new Request(u.href, { cache: 'no-cache', signal: ctl.signal }) : e.request); clearTimeout(t); if (r.ok || r.type === 'opaque') c.put(key, r.clone()); return r; }
    catch (err) { const h = await c.match(key) || (e.request.mode === 'navigate' && await c.match(new URL('./', self.registration.scope).href)); if (h) return h; throw err; } })());
});
