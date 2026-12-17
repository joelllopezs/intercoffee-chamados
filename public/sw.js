// Modo app: sempre busca a versão nova; a cópia guardada só é usada sem internet.
// Nada da /api (chamados, anexos, sessão) é guardado no aparelho.
const CACHE = 'lopex-v1';
const BASE = ['/', '/index.html', '/app.js', '/instalar.js', '/estilo.css', '/manifest.webmanifest',
  '/icone-192.png', '/logo-intercoffee.png', '/logo-intercoffee-marrom.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api')) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copia))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || Response.error())));
});
