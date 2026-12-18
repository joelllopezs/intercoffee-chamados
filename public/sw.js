// Service worker: só recebe os avisos push e abre o chamado ao tocar. Não guarda nada em cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* aviso sem conteúdo legível */ }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Chamados TI', {
    body: d.corpo || '',
    icon: 'icone-192.png',
    tag: d.tag,          // o mesmo chamado substitui o aviso anterior em vez de empilhar
    renotify: true,
    data: { url: typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin);
  e.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const aberta = janelas.find((j) => new URL(j.url).origin === self.location.origin);
    if (aberta) { await aberta.focus(); aberta.postMessage({ ir: url.hash || '#/chamados' }); return; }
    await self.clients.openWindow(url.href);
  })());
});
