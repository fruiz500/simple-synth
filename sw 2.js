/* Simple Synth — sw.js
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
const CACHE = 'simple-synth-2026-11-28o';
const ASSETS = [
  './', './index.html', './style.css',
  './presets.js', './fx.js', './soundfont.js', './recorder.js', './engine.js', './midi.js', './extractor.js', './samples.js', './ai.js', './play.js', './app.js',
  './help.html', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || e.request.url.includes('?check=')) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok && e.request.url.startsWith(self.location.origin)) {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() => caches.match(e.request))
  );
});
