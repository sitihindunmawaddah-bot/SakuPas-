const CACHE_NAME = 'sakupas-shell-v1';
const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/css/styles.css',
  './assets/css/finance.css',
  './assets/js/app.js',
  './assets/js/account.js',
  './assets/js/budget.js',
  './assets/js/storage.js',
  './assets/js/export.js',
  './assets/icons/sakupas.svg',
  './data/data-umr.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL_FILES.map((path) => new URL(path, self.registration.scope)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith('sakupas-shell-') && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin
      || url.pathname.endsWith('/supabase-config.json')) return;

  const isNavigation = request.mode === 'navigate';
  const isAppAsset = ['script', 'style', 'image', 'font', 'manifest'].includes(request.destination)
    || url.pathname.endsWith('/data/data-umr.json');
  if (!isNavigation && !isAppAsset) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      const cache = await caches.open(CACHE_NAME);
      const cachedResponse = await cache.match(request)
        || (isNavigation ? await cache.match(new URL('./index.html', self.registration.scope)) : null);
      if (cachedResponse) return cachedResponse;
      return new Response('SakuPas belum tersedia offline. Buka kembali saat terhubung ke internet.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
