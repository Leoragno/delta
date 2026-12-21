/* Delta: aggiornamento automatico.
   Prima prova sempre la rete (così prendi l'ultima versione), senza rete usa la copia salvata. */
const V = 'delta-2026.12.21-1716';
const CORE = ['./', './index.html', './shim.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('delta-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, {cache:'no-cache'}).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, {ignoreSearch:true}).then(r => r || (e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});

/* tocco sulla notifica: apre Delta sulla chat giusta */
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const chat = e.notification.data?.chat;
  e.waitUntil(self.clients.matchAll({type:'window', includeUncontrolled:true}).then(list => {
    const c = list[0];
    if (c) { c.postMessage({open:chat}); return c.focus(); }
    return self.clients.openWindow('./#chat=' + encodeURIComponent(chat || ''));
  }));
});
