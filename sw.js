// POW 713 service worker. Network first, always: online, every page and file comes fresh from the site.
// Pages, scripts, styles and data that loaded once are kept so the installed app still opens offline.
// Artwork, badges, music and video are never stored here (they are large and change rarely).
// Planner progress is not in this cache; it lives in the browser's own storage.
'use strict';
var CACHE = 'pow713-app-v5';
var LIMIT = 150;

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('pow713-app-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function keep(req) {
  var url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return false;
  if (/\/(badges|characters|media|guides)\//.test(url.pathname)) return false;
  // The screenshot reader (about 7 MB) is fetched only when a player opens the import; it is not kept here.
  if (/\/vendor\/tesseract\//.test(url.pathname)) return false;
  return req.mode === 'navigate' || /\.(js|css|json|webmanifest)$/.test(url.pathname) || /\/icons\/|\/favicon\.ico$/.test(url.pathname);
}

function trim(cache) {
  return cache.keys().then(function (keys) {
    if (keys.length <= LIMIT) return;
    return Promise.all(keys.slice(0, keys.length - LIMIT).map(function (k) { return cache.delete(k); }));
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (!keep(req)) return;
  e.respondWith(fetch(req).then(function (res) {
    if (res.ok && res.type === 'basic') {
      var copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(function (c) { return c.delete(req, {ignoreSearch: req.mode === 'navigate'}).then(function () { return c.put(req, copy); }).then(function () { return trim(c); }); }));
    }
    return res;
  }).catch(function () {
    return caches.match(req, {ignoreSearch: req.mode === 'navigate'}).then(function (hit) {
      if (hit || req.mode !== 'navigate') return hit || Response.error();
      return caches.match('./', {ignoreSearch: true}).then(function (home) { return home || Response.error(); });
    });
  }));
});
