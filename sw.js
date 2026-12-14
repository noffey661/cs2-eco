/* 敌方经济 · Service Worker：首次联网打开后缓存全部页面文件，支持断网离线使用
 * 注意：VibeDrop 等托管会把 /index.html 308 重定向到 /，缓存重定向响应会导致导航 ERR_FAILED，
 * 所以预缓存与导航回退一律使用作用域根路径 './'（返回 200，非重定向）。 */
const CACHE = 'enemy-eco-v10';
const PRECACHE = [
  './',
  './styles.css',
  './engine.js',
  './app.js',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './manifest.webmanifest'
];

function absPath(p) {
  return new URL(p, self.registration.scope).href;
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(PRECACHE.map(absPath)); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 页面导航（打开页面 / 刷新）：缓存优先（缓存键为根路径 '/'，不要用会重定向的 /index.html）
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match(absPath('./'), { ignoreSearch: true }).then(function (cached) {
        if (cached) return cached;
        return fetch(req).then(function (res) {
          if (res && res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(CACHE).then(function (cache) { cache.put(absPath('./'), copy); }).catch(function () {});
          }
          return res;
        });
      })
    );
    return;
  }

  // 其他同源静态资源：缓存优先；未命中再走网络并写入缓存（重定向响应不入缓存）
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (res) {
        if (res && res.ok && !res.redirected) {
          const copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); }).catch(function () {});
        }
        return res;
      });
    })
  );
});
