// Service Worker：預先快取整個 App shell，離線可用
// 改版時把 VERSION 加一，舊快取會自動清掉
const VERSION = 'v25';
const CACHE = `forge-${VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/store.js',
  './js/engine.js',
  './js/feedback.js',
  './js/drag-sort.js',
  './js/media-keys.js',
  './js/ui-timer.js',
  './js/ui-editor.js',
  './js/daily-menu.js',
  './js/loads.js',
  './js/workouts.js',
  './js/sync.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))   // 跳過 HTTP 快取，免得新舊檔混在一起
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;

  // 每日菜單：一定先問網路（每天都會推新的），斷線才用上次抓到的那份
  if (new URL(request.url).pathname.includes('/menus/')) {
    e.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(request.url, copy));
          }
          return res;
        })
        .catch(() => caches.match(request.url).then((hit) => hit || new Response('', { status: 504 })))
    );
    return;
  }

  // 導覽請求：優先連線取新版，失敗就吃快取（離線也開得起來）
  if (request.mode === 'navigate') {
    e.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // 其他靜態資源：快取優先，背景補上新版
  e.respondWith(
    caches.match(request).then((hit) => {
      const net = fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(request, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
