// Service worker mínimo: hace que la página se pueda instalar como app (PWA / APK).
// No guarda nada en caché: siempre trae los datos frescos de internet.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
