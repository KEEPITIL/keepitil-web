// Find My Weed lives only at https://findmyweedapp.com; nothing else of it is served here. A device that still has the old copy's worker installed gets
// this one, which deletes the old copy's caches (only "fmw-*"), unregisters itself and reloads its open pages, so they reach findmyweedapp.com.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('fmw-') === 0; }).map(function (k) { return caches.delete(k); })); })
    .then(function () { return self.registration.unregister(); })
    .then(function () { return self.clients.matchAll({ type: 'window' }); })
    .then(function (cs) { cs.forEach(function (c) { if (c.navigate) c.navigate(c.url); }); }));
});
