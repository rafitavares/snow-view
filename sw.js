// Versões antigas do app guardavam os arquivos no aparelho e podiam continuar mostrando o app velho.
// Este worker apaga essas cópias, se remove e recarrega as janelas que ainda controlava.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  const open = await self.clients.matchAll({ type: 'window' });
  await self.registration.unregister();
  for (const c of open) c.navigate(c.url).catch(() => {});
})()));
