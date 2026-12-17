/**
 * AvengersAssemble — Service Worker
 * Handles offline app-shell caching and native Web Push Notifications.
 */

const CACHE_NAME = 'avengers-hr-1.0.0-beta.8';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './version.json',
  './assets/css/ornate.css',
  './assets/icons/logo-white.png',
  './assets/icons/logo-dark.png',
  './assets/icons/teamsync-mark.png',
  './assets/icons/teamsync-mark-dark.png',
  './assets/icons/teamsync-icon-outline.svg',
  './assets/icons/teamsync-icon-filled.svg',
  './assets/icons/quotestation-mark.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/js/theme.js',
  './assets/js/select.js',
  './assets/js/calendar-engine.js',
  './assets/js/email-templates.js',
  './assets/js/api.js',
  './assets/js/push.js',
  './assets/js/ui.js',
  './assets/js/app.js',
  './assets/js/views/login.js',
  './assets/js/views/dashboard.js',
  './assets/js/views/leaves.js',
  './assets/js/views/extra-work.js',
  './assets/js/views/passbook.js',
  './assets/js/views/calendar.js',
  './assets/js/views/approvals.js',
  './assets/js/views/admin.js',
  './assets/js/views/audit-log.js',
  './assets/js/views/people.js',
  './assets/js/views/notifications.js',
  './assets/js/views/notices.js',
  './assets/js/views/profile.js',
  './assets/js/views/travel.js',
  './assets/js/views/apps.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache API responses
  if (url.pathname.includes('/api/')) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});

// Web Push Notification handler
self.addEventListener('push', (event) => {
  let data = {
    title: 'AvengersAssemble',
    body: 'You have a new update on AvengersAssemble.',
    url: '#/notifications',
    icon: 'assets/icons/icon-192.png',
    badge: 'assets/icons/icon-192.png',
    tag: 'ornate-' + Date.now()
  };

  try {
    if (event.data) {
      data = Object.assign(data, event.data.json());
    }
  } catch (e) {
    if (event.data) data.body = event.data.text();
  }

  const iconUrl = new URL(data.icon || 'assets/icons/icon-192.png', self.registration.scope).href;
  const badgeUrl = new URL(data.badge || 'assets/icons/icon-192.png', self.registration.scope).href;

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title, {
        body: data.body,
        icon: iconUrl,
        badge: badgeUrl,
        tag: data.tag || ('ornate-' + Date.now()),
        renotify: true,
        vibrate: [120, 60, 120],
        data: { url: data.url || '#/notifications' }
      }),
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
        for (const client of windowClients) {
          client.postMessage({ type: 'STARK_PUSH_RECEIVED', payload: data });
        }
      })
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetHash = (event.notification.data && event.notification.data.url) || '#/notifications';
  const targetUrl = new URL('./' + targetHash.replace(/^\/+/, ''), self.registration.scope).href;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          if ('navigate' in client) {
            return client.navigate(targetUrl).then((c) => (c ? c.focus() : client.focus())).catch(() => client.focus());
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
