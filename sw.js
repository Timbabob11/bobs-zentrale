// Hält die App-Dateien bereit, damit sie auch ohne Netz startet. Daten (Mails, Wetter …) werden nie hier gespeichert.
const C = 'wichtig-v30';
const FILES = ['./', 'index.html', 'manifest.json', 'logo.png', 'icon-512.png', 'arena.jpg', 'audi.webp'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  // Erst Netz (immer neueste Version), sonst Zwischenspeicher
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
