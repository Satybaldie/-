/* ==========================================================================
   service-worker.js
   Кэширует все файлы приложения, чтобы оно полностью работало без интернета
   после первого открытия/установки.
   ========================================================================== */

/* Меняйте номер версии при обновлении файлов приложения —
   это заставит service worker пересохранить кэш. */
const CACHE_VERSION = 'life-tracker-v2';

/* Список файлов, которые нужно закэшировать для офлайн-работы.
   Пути указаны относительно расположения service-worker.js. */
const APP_SHELL_FILES = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './database.js',
  './charts.js',
  './reminders.js',
  './calendar.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.png',
];

/* ---------- Установка: кэшируем весь "каркас" приложения ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL_FILES))
  );
  self.skipWaiting(); // активировать новую версию сразу, не дожидаясь закрытия всех вкладок
});

/* ---------- Активация: удаляем старые версии кэша ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim(); // сразу начать контролировать открытые страницы
});

/* ---------- Обработка запросов: "Cache First, then Network" ----------
   Сначала пытаемся отдать файл из кэша (мгновенно и офлайн),
   и только если его там нет — идём в сеть и кэшируем результат. */
self.addEventListener('fetch', (event) => {
  // Кэшируем только GET-запросы (POST/PUT и т.п. не трогаем)
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) return cachedResponse;

      return fetch(event.request)
        .then((networkResponse) => {
          // Кэшируем новый файл "на будущее", если запрос успешен
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, responseClone));
          }
          return networkResponse;
        })
        .catch(() => {
          // Если сети нет и файла нет в кэше — для навигации отдаём главную страницу
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
        });
    })
  );
});
