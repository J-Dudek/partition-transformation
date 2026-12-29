/*
 * Service worker de l'application : les PDF gardés hors ligne, puis celui d'Angular (ngsw) pour
 * l'application elle-même. Ce gestionnaire passe en premier : il est enregistré avant l'autre.
 *
 * KEPT est le cache que remplit src/app/core/offline.service.ts : garder le même nom.
 */
const KEPT = 'partitions-gardees';
const PDF = /^\/api\/(parts|programmes)\/[^/]+\/pdf$/;
/** Réseau trop lent (salle, plein air) : au-delà, la copie gardée s'affiche. */
const PATIENCE_MS = 4000;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/api/')) {
    return;
  }
  // l'API ne passe pas par ngsw : le navigateur s'en charge comme sans service worker
  event.stopImmediatePropagation();
  // « no-store » : l'application demande la version du serveur, pour la garder
  if (request.method === 'GET' && request.cache !== 'no-store' && PDF.test(url.pathname)) {
    event.respondWith(keptOrFresh(event));
  }
});

/** Le PDF du serveur, qui remplace la copie gardée ; à défaut de réponse, cette copie. */
async function keptOrFresh(event) {
  const { request } = event;
  const cache = await caches.open(KEPT);
  const kept = await cache.match(request.url, { ignoreVary: true });
  if (!kept) {
    return fetch(request);
  }
  const fresh = fetch(request).then(async (response) => {
    if (
      response.status === 200 &&
      response.headers.get('Content-Type')?.startsWith('application/pdf')
    ) {
      await cache.put(request.url, response.clone());
      return response;
    }
    return null;
  });
  const answered = fresh.catch(() => null);
  event.waitUntil(answered); // une réponse tardive met quand même la copie à jour
  const patience = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS, null));
  return (await Promise.race([answered, patience])) ?? kept;
}

importScripts('./ngsw-worker.js');
