// Service Worker: guarda o app e o modelo de voz para funcionar offline.
// Ao mudar qualquer arquivo do app, aumente VERSAO para os celulares atualizarem.

const VERSAO = 'v2';
const CACHE_APP = 'tp-app-' + VERSAO;

const ARQUIVOS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/aligner.js',
  'js/scroller.js',
  'js/recognizer.js',
  'js/recorder.js',
  'vendor/vosk/vosk.js',
  'vendor/mediabunny/mediabunny.min.mjs',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-512-maskable.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE_APP).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil((async () => {
    for (const nome of await caches.keys()) {
      if (nome !== CACHE_APP) await caches.delete(nome);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // O modelo de voz é guardado pelo próprio vosk-browser (IndexedDB), não aqui.
  if (url.pathname.endsWith('.tar.gz')) return;
  if (req.mode === 'navigate') {
    ev.respondWith(redePrimeiro(req));
  } else {
    ev.respondWith(cachePrimeiro(req, CACHE_APP));
  }
});

async function cachePrimeiro(req, nomeCache) {
  const achado = await caches.match(req, { ignoreSearch: true });
  if (achado) return achado;
  const resp = await fetch(req);
  if (resp.ok) (await caches.open(nomeCache)).put(req, resp.clone());
  return resp;
}

// Páginas: tenta a rede (para pegar atualizações) e cai no cache se offline.
async function redePrimeiro(req) {
  try {
    const resp = await fetch(req);
    if (resp.ok) (await caches.open(CACHE_APP)).put(req, resp.clone());
    return resp;
  } catch {
    return (await caches.match(req, { ignoreSearch: true })) || caches.match('index.html');
  }
}
