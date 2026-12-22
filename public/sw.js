/*
 * Kabooom's service worker. It has one job: when a page can't be fetched because there is no connection, show a friendly
 * "You're offline" page instead of the browser's error page (review #16).
 *
 * It never keeps a page. What Kabooom shows depends on who is signed in, so a page kept for later could show one person's events,
 * bills and email address to the next person on the same phone. Everything else goes straight to the network, and so does every
 * page that loads. Only /offline.html is kept, and it is the same for everyone.
 */
// The number goes up whenever /offline.html changes, so a phone that kept the old one fetches the new one.
const KEPT = 'kabooom-offline-3';
const OFFLINE = '/offline.html';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(KEPT).then(cache => cache.addAll([OFFLINE])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  // A newer version of this file may keep something else: whatever an older one kept goes.
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names.filter(name => name !== KEPT).map(name => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  // Only a page being opened. A form that was sent (a POST), a photo or a script is the network's business: a form that could
  // not be sent stays on its page with what was typed, and the page says so (src/scripts/send-failed.ts).
  if (request.mode !== 'navigate' || request.method !== 'GET') return;
  event.respondWith(fetch(request).catch(() => caches.match(OFFLINE).then(kept => kept || Response.error())));
});
