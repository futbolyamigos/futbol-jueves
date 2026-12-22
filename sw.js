// Service worker: hace que la página se pueda instalar como app (PWA / APK) y muestra los avisos al celular.
// No guarda nada en caché: siempre trae los datos frescos de internet.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

// Llega un aviso (lo manda la función "avisar" de Supabase)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Fútbol con amigos', {
    body: d.body || '',
    icon: 'icon-192.png',
    badge: 'badge-96.png',   // silueta blanca para la barra de Android (si no, sale un cuadrado blanco)
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || './' },
  }));
});

// Al tocar el aviso se abre la app (o se trae al frente si ya estaba abierta)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil((async () => {
    const L = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of L) {
      if (c.url.split('#')[0].split('?')[0] === new URL(url, self.location).href.split('#')[0].split('?')[0] && 'focus' in c) {
        try { await c.navigate(url); } catch (_) { /* sigue */ }
        return c.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
