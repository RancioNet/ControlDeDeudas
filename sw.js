// Subí este número cuando cambies archivos, para renovar la copia guardada
const CACHE = 'deudas-v1';
const PROPIOS = ['./', 'index.html', 'styles.css', 'app.js', 'tailwind.config.js', 'InAPP/inapp.css', 'InAPP/inapp.js'];
const EXTERNOS = [
  'https://cdn.tailwindcss.com/',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap',
];
const HOSTS = ['cdn.tailwindcss.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(async (cache) => {
    // allSettled: si falta un archivo, los demás se guardan igual
    await Promise.allSettled([
      ...PROPIOS.map((url) => cache.add(url)),
      ...EXTERNOS.map(async (url) => cache.put(url, await fetch(url, { mode: 'no-cors' }))),
    ]);
    await self.skipWaiting();
  }));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('deudas-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function guardar(request, response) {
  if (response.ok || response.type === 'opaque') {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.endsWith('.apk')) return;
    // Archivos propios: primero la red (para recibir cambios), si falla, la copia
    e.respondWith(fetch(req).then((res) => guardar(req, res))
      .catch(async () => (await caches.match(req, { ignoreSearch: true })) || Response.error()));
  } else if (HOSTS.includes(url.hostname)) {
    // Librerías y fuentes: primero la copia
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => guardar(req, res))));
  }
  // Google Sheets no se intercepta ni se guarda
});
