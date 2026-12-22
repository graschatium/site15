// Application installable. Rien n'est mis en cache : l'intranet a besoin du
// bot, et une page gardée en mémoire serait vite périmée. Ce fichier affiche
// seulement un message clair quand il n'y a pas de connexion.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
const OFFLINE = `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hors connexion</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08090C;color:#ECEDF1;font:16px/1.6 system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}button{margin-top:18px;padding:12px 20px;border:0;background:#6E76FF;color:#08090C;font:600 15px system-ui,sans-serif}</style><div><h1>Pas de connexion</h1><p>L'intranet a besoin d'internet. Vérifie ta connexion, puis réessaie.</p><button onclick="location.reload()">Réessayer</button></div></html>`;
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
