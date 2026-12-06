/* Service worker: funzionamento senza internet + clic sulle notifiche */
const CACHE = 'lemiemedicine-v2';
const ASSETS = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/base.js', './js/aifa.js', './js/foto.js', './js/inserimento.js', './js/allarmi.js', './js/viste.js', './js/azioni.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Prima la rete (così l'app è sempre aggiornata), se manca internet usa la copia salvata.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html')))
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  const action = e.action || 'open';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      c.postMessage({ type: 'notif', action, ...data });
      if ('focus' in c) return c.focus();
    }
    const q = new URLSearchParams({ notif: action, dk: data.dk || '', t: data.t || '', stock: data.stock || '' });
    return self.clients.openWindow('./?' + q.toString());
  })());
});
