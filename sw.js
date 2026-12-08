// Offline support. The first visit saves every file the game needs, and after
// that the game always opens from the saved copy, with or without a connection.
//
// Each time the game starts, once all its scripts have loaded, the page asks for
// the whole file set to be downloaded again in the background. Only a complete
// set that differs from the saved one replaces it, so a page never mixes files
// from two versions, and an update takes effect the next time the game is
// opened, never in the middle of a game.

const PREFIX = 'ipl-auction-';
const DONE = '__complete__'; // written last, so a half-saved copy is never used
// Only what the game needs to run. The PNG icons are left out to keep the first
// download small on a slow connection: the browser fetches those itself when the
// game is installed, and the tab icon is the tiny icon.svg.
const FILES = [
  'index.html', 'css/style.css', 'manifest.webmanifest', 'icons/icon.svg',
  'js/data.js', 'js/engine.js', 'js/auction.js', 'js/season.js', 'js/trade.js', 'js/real.js', 'js/save.js', 'js/fx.js', 'js/sfx.js', 'js/app.js',
];
const PAGES = new Set(['/', '/index.html'].map(p => new URL('.' + p, self.registration.scope).pathname));

// the newest complete saved copy
async function saved() {
  const names = (await caches.keys()).filter(n => n.startsWith(PREFIX));
  for (let i = names.length - 1; i >= 0; i--) {
    const c = await caches.open(names[i]);
    if (await c.match(DONE)) return { name: names[i], cache: c };
  }
  return null;
}

async function sameBytes(a, b) {
  if (!a || !b) return false;
  const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
  if (x.byteLength !== y.byteLength) return false;
  const p = new Uint8Array(x), q = new Uint8Array(y);
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
  return true;
}

async function tell(msg) {
  for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) c.postMessage(msg);
}

// Downloads the full set and saves it if it changed. Rejects if any file fails,
// leaving the existing copy untouched.
let running = null;
function refresh() {
  running = running || (async () => {
    const res = await Promise.all(FILES.map(f => fetch(f, { cache: 'no-cache' })));
    const bad = res.findIndex(r => !r.ok || r.redirected);
    if (bad >= 0) throw new Error('could not download ' + FILES[bad]);
    const old = await saved();
    if (old) {
      const same = await Promise.all(res.map(async (r, i) => sameBytes(r.clone(), await old.cache.match(FILES[i]))));
      if (same.every(Boolean)) return;
    }
    const name = PREFIX + Date.now();
    const cache = await caches.open(name);
    await Promise.all(res.map((r, i) => cache.put(FILES[i], r)));
    await cache.put(DONE, new Response('ok'));
    for (const n of await caches.keys()) if (n.startsWith(PREFIX) && n !== name) await caches.delete(n);
    tell(old ? 'sw-updated' : 'sw-ready');
  })().finally(() => { running = null; });
  return running;
}

self.addEventListener('install', e => {
  self.skipWaiting(); // safe: the page loads every file up front and never fetches more later
  // first visit: save a copy now (a failure discards this worker and the next visit tries again);
  // a newer sw.js leaves the saved copy alone until a page asks for a check
  e.waitUntil(saved().then(s => s || refresh()));
});

self.addEventListener('activate', e => {
  e.waitUntil(self.clients.claim());
});

// sent by the page once it has started
self.addEventListener('message', e => {
  if (e.data === 'sw-check') e.waitUntil(refresh().catch(() => {})); // offline or a failed download: keep the saved copy
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const page = req.mode === 'navigate' && PAGES.has(url.pathname);
  e.respondWith((async () => {
    const copy = await saved();
    const hit = copy && await copy.cache.match(page ? 'index.html' : req, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
