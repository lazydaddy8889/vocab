/* 離線快取：有網路時一定向網站確認最新的檔案，沒網路時用上次存下的版本。 */
var VERSION = 'v4';
var CACHE = 'vocab1200-' + VERSION;
var FILES = ['./', 'index.html', 'style.css', 'srs.js', 'app.js', 'words.json', 'credits.html',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', function (e) {
  // cache: 'reload'：不用瀏覽器裡的舊檔，直接向網站拿
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(FILES.map(function (f) {
      return fetch(new Request(f, { cache: 'reload' })).then(function (res) { if (res.ok) return c.put(f, res); });
    }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  // cache: 'no-cache'：每次都向網站確認有沒有新版，不直接用瀏覽器暫存的舊檔
  e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(function (res) {
    var copy = res.clone();
    if (res.ok) caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    return res;
  }).catch(function () {
    return caches.match(e.request, { ignoreSearch: true });
  }));
});
