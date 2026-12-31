const VERSION = 'bonteiler-1798726800';
// Texterkennung (21 MB): erst beim ersten Foto geladen und über Updates hinweg behalten.
// Nur erhöhen, wenn sich etwas in vendor/ocr ändert.
const OCR = 'bonteiler-ocr-1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'core.js', 'pages.js', 'list.js', 'list-data.js', 'stock-data.js', 'use-data.js', 'keep-data.js', 'remind.js', 'eat.js', 'tracker.js', 'sync.js', 'share.js', 'stock.js', 'data.js', 'food.js', 'names.js', 'places.js', 'facts.js', 'scan.js', 'select.js', 'words.js', 'keyboard.js', 'categories.js', 'parser.js', 'reader.js', 'receipt.js', 'rows.js', 'ocr-worker.js', 'version.js', 'manifest.webmanifest',
  'backup.js', 'vendor/inter.woff2', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'icons/vorrat-192.png', 'icons/vorrat-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // Nur eigene Speicher aufräumen: der Trainingsplan liegt unter derselben Adresse
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith('bonteiler-') && k !== VERSION && k !== OCR).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});

// Erinnerung vom Server. Die Antwort führt in die App, siehe answered() in remind.js
self.addEventListener('push', e => {
  const m = e.data?.json() || { title: 'Etwas wird knapp', body: '', ids: [] };
  e.waitUntil(self.registration.showNotification(m.title, {
    body: m.body, tag: 'knapp', icon: 'icons/vorrat-192.png', data: m.view ? 'ablauf' : m.ids, lang: 'de',
    actions: m.view ? [] : [{ action: 'liste', title: 'Auf die Liste' }, { action: 'genug', title: 'Noch genug' }],
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  if (e.notification.data === 'ablauf') return e.waitUntil(clients.openWindow('./#ablauf'));
  e.waitUntil(clients.openWindow(`./#knapp=${e.action || 'zeigen'}:${(e.notification.data || []).join(',')}`));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  // Share Target: geteilte Bons zwischenspeichern und App öffnen
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const form = await e.request.formData();
      const cache = await caches.open('share-inbox');
      let n = 0;
      for (const f of form.getAll('bon')) {
        if (f && f.size) await cache.put(`./inbox/${Date.now()}-${n++}-${encodeURIComponent(f.name || 'bon.pdf')}`, new Response(f));
      }
      return Response.redirect('./?shared=1', 303);
    })());
    return;
  }

  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/ocr/')) {
    e.respondWith(caches.open(OCR).then(async c => {
      const hit = await c.match(e.request.url);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) await c.put(e.request.url, res.clone()).catch(() => {});
      return res;
    }));
    return;
  }
  // Netzwerk zuerst (damit Updates ankommen), offline aus dem Cache. „no-cache“ fragt immer beim
  // Server nach: sonst mischt der Browser bis zu zehn Minuten lang alte und neue Dateien.
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
