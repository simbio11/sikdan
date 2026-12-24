// 앱 화면 파일을 저장해 두고 오프라인에서도 열리게 한다.
// 하루 한 번 알림(Periodic Background Sync, 설치한 안드로이드 크롬 앱 등)도 여기서 보낸다.
// 파일을 바꾸면 VERSION 을 올린다.
const VERSION = 'sikdan-v14';
importScripts('./js/alerts.js');

const FILES = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/ai.js',
  './js/dashboard.js',
  './js/sync.js',
  './js/kitchen.js',
  './js/names.js',
  './js/basics.js',
  './js/model.js',
  './js/store.js',
  './js/extras.js',
  './js/helios.js',
  './js/nutrition.js',
  './js/alerts.js',
  './js/native.js',
  './js/media.js',
  './js/planner.js',
  './js/player.js',
  './player.html',
  './js/player-frame.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 같은 사이트 파일만: 네트워크 먼저, 안 되면 저장본
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
  );
});

// ---------- 하루 한 번 알림 ----------

function idbGet(key) {
  return new Promise((resolve) => {
    const open = indexedDB.open('sikdan', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      try {
        const req = open.result.transaction('kv').objectStore('kv').get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    };
  });
}

function idbSet(key, value) {
  return new Promise((resolve) => {
    const open = indexedDB.open('sikdan', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => resolve(false);
    open.onsuccess = () => {
      try {
        const tx = open.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    };
  });
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function dailyAlerts() {
  const state = await idbGet('state');
  if (!state?.settings?.notify) return;
  const today = localToday();
  if ((await idbGet('notified')) === today) return;
  const list = self.sikdanAlerts(state, today);
  for (const a of list) {
    await self.registration.showNotification(a.title, { body: a.body, tag: `sikdan-${a.id}`, icon: 'icons/icon-192.png', data: { url: a.url } });
  }
  await idbSet('notified', today);
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'sikdan-daily') e.waitUntil(dailyAlerts());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const win = list.find((c) => c.url.startsWith(self.registration.scope));
      if (win) return win.navigate(url).then((w) => (w || win).focus()).catch(() => win.focus());
      return self.clients.openWindow(url);
    }),
  );
});
