// Réseau d'abord, copie locale si le court n'a pas de réseau.
const CACHE = 'ball-antine-5';
const FICHIERS = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'icone.svg',
  'js/app.js', 'js/machine.js', 'js/protocole.js', 'js/bluetooth.js', 'js/simulateur.js',
  'js/carnet.js', 'js/seance.js', 'js/vues.js', 'js/limites.js', 'js/balayage.js',
  'js/parametres.js', 'js/vue-mesures.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((cles) => Promise.all(cles.filter((c) => c.startsWith('ball-antine-') && c !== CACHE).map((c) => caches.delete(c))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) {
      const copie = r.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copie)));
    }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
