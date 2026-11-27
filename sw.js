// Snow View — funciona offline: guarda o app e os pedaços de mapa que você já viu.
const APP = 'snowview-app-v1';
const TILES = 'snowview-tiles-v1';
const MAX_TILES = 3000;
const SHELL = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/builder.js', 'js/analysis.js', 'resorts.json', 'manifest.webmanifest', 'icon.svg',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css', 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => ![APP, TILES].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trim() {
  const c = await caches.open(TILES); const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'wmts.geo.admin.ch') { // mapa: usa o que já tem, senão baixa e guarda
    e.respondWith(caches.open(TILES).then(async (c) => {
      const hit = await c.match(e.request); if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') { c.put(e.request, r.clone()); trim(); }
      return r;
    }));
    return;
  }
  if (url.origin === location.origin || url.hostname === 'cdnjs.cloudflare.com' || url.hostname.includes('fonts.')) {
    // app: tenta a versão nova, cai para a guardada se estiver offline
    e.respondWith(fetch(e.request).then((r) => { if (r.ok) caches.open(APP).then((c) => c.put(e.request, r.clone())); return r; })
      .catch(() => caches.match(e.request)));
  }
});
