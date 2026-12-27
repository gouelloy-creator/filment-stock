// sw.js — Filament Stock iPhone
// Garde une copie de l'appli sur l'iPhone pour qu'elle s'ouvre sans réseau.
// À CHAQUE nouvelle version : changer VERSION ici ET dans noyau.js, sinon l'iPhone garde l'ancienne.
// Les bobines ne sont pas ici : elles sont dans la base de l'iPhone et ne sont jamais touchées.

const VERSION = '1.0';
const CACHE = 'filament-stock-' + VERSION;
const FICHIERS = [
  './', 'index.html', 'style.css', 'noyau.js', 'app.js', 'manifest.webmanifest',
  'icone-180.png', 'icone-192.png', 'icone-512.png',
  'marques_v1.json', 'matieres_v1.json', 'finitions_v1.json', 'compatibilite_v1.json', 'couleurs_v1.json'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(l => Promise.all(l.filter(n => n.startsWith('filament-stock-') && n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const garde = await c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true });
    return garde ?? fetch(e.request);
  })());
});
