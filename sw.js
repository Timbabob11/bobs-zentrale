// Hält die App-Dateien bereit, damit sie auch ohne Netz startet. Daten (Mails, Wetter …) werden nie hier gespeichert.
const C = 'wichtig-v69';
const FILES = ['./', 'index.html', 'manifest.json', 'logo.png', 'icon-512.png', 'arena.jpg', 'audi.webp', 'inter.woff2', 'zeichen.webp', 'icon-mono-512.png', 'icon-mono-192.png', 'xlsx.mini.min.js', 'cinzel.woff2', 'marmor-hell.webp', 'marmor-dunkel.webp', 'platte-hell.webp', 'platte-dunkel.webp', 'adern-fein.webp', 'dreh3d.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && x !== 'audi-modell').map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET' || u.pathname.endsWith('.enc')) return; // das 3D-Modell verwaltet die App selbst
  // Erst Netz (immer neueste Version), sonst Zwischenspeicher. no-cache = immer nachfragen, sonst liefert der Browser bis zu 10 Min. die alte Seite
  e.respondWith((e.request.mode === 'navigate' ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request, { cache: 'no-cache' })).then(r => { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});

// Push vom Pi (PayPal, Fenster, Mails …): direkt als Handy-Benachrichtigung
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { d = { t: "Bob's Assistent", b: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.t || "Bob's Assistent", { body: d.b || '', icon: 'icon-512.png', badge: 'logo.png',
    tag: d.tag ? d.tag + '-' + Date.now() : undefined, requireInteraction: d.p === 'urgent', vibrate: d.p === 'high' || d.p === 'urgent' ? [200, 100, 200] : undefined }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => l.length ? l[0].focus() : clients.openWindow('./')));
});
