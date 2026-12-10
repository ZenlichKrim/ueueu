const CACHE = 'chess-trainer-v2';
const CORE = [
  './', './index.html', './app.css', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png',
  './js/chess.global.js', './js/pieces.js', './js/board.js', './js/engine.js',
  './js/engine/stockfish-source.js', './js/app.js', './js/openings.js',
  './js/puzzles.js', './js/learn.js', './js/profile.js', './js/boot.js',
  './data/opening-families.js', './data/openings-db.js', './data/openings-curated.js',
  './data/opening-book.js', './data/puzzles.js', './data/lessons.js'
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request).then(response => {
    const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(event.request, copy)); return response;
  }).catch(() => caches.match('./index.html'))));
});
