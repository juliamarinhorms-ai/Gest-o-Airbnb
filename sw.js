/* Apto 206 — deixa o app abrir mesmo sem internet. Os dados não ficam aqui: vão para a sua planilha no Drive. */
const VERSAO = 'apto206-v1';
const BASE = ['./', './index.html', './conexao.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png', './icons/icone.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/(^|\.)google\.com$|googleusercontent\.com$/.test(url.hostname) && !/fonts\./.test(url.hostname)) return; // conexão com o Google: sempre pela rede
  const mesmo = url.origin === self.location.origin;
  // páginas e código do app: tenta a versão nova primeiro, usa a guardada se estiver sem internet
  if (mesmo && (req.mode === 'navigate' || /\.(html|js|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/'))) {
    e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(VERSAO).then((k) => k.put(req, c)); return r; })
      .catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))));
    return;
  }
  // fontes, ícones e bibliotecas: usa a guardada e atualiza por trás
  if (mesmo || /fonts\.(googleapis|gstatic)\.com$|cdnjs\.cloudflare\.com$/.test(url.hostname)) {
    e.respondWith(caches.match(req).then((guardada) => {
      const rede = fetch(req).then((r) => { if (r && (r.ok || r.type === 'opaque')) { const c = r.clone(); caches.open(VERSAO).then((k) => k.put(req, c)); } return r; }).catch(() => guardada);
      return guardada || rede;
    }));
  }
});
