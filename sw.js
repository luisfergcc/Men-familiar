/* Service worker de Menú Casa: funciona sin cobertura. Subir VERSION cuando se cambien archivos de la app. */
const VERSION = 'menucasa-v4';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'manifest.webmanifest', 'menu.json', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  // datos y código: red primero (para ver cambios al subir a GitHub), con respaldo en caché
  if (/\.(json|js|css|html|webmanifest)$|\/$/.test(url.pathname)) {
    e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); return r; }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
    return;
  }
  // imágenes e iconos: caché primero, y se guardan al verlas
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); } return r; })));
});
