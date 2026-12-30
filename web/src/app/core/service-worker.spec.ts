// @ts-expect-error : lu comme un texte, tel que le navigateur le reçoit
import source from '../../../public/sw.js' with { loader: 'text' };
import { MemoryCaches } from '../../testing/offline';

const ORIGIN = 'https://partitions.test';
const PDF_URL = `${ORIGIN}/api/parts/p1/pdf?orientation=portrait`;

/** public/sw.js, exécuté avec un navigateur simulé. */
describe('service worker', () => {
  const server = vi.fn();
  let caches: MemoryCaches;
  let handler: (event: unknown) => void;

  const pdf = (text: string) =>
    new Response(text, { headers: { 'Content-Type': 'application/pdf' } });

  beforeEach(() => {
    caches = new MemoryCaches();
    server.mockReset();
    const self = {
      location: { origin: ORIGIN },
      addEventListener: (_type: string, listener: typeof handler) => (handler = listener),
    };
    const importScripts = vi.fn();
    new Function('self', 'caches', 'fetch', 'importScripts', source)(
      self,
      caches,
      server,
      importScripts,
    );
    expect(importScripts).toHaveBeenCalledWith('./ngsw-worker.js');
  });

  afterEach(() => vi.useRealTimers());

  function request(url: string, init: Partial<Request> = {}) {
    const event = {
      request: { url, method: 'GET', cache: 'default', ...init },
      stopImmediatePropagation: vi.fn(),
      respondWith: vi.fn<(answer: Promise<Response>) => void>(),
      waitUntil: vi.fn<(work: Promise<unknown>) => void>(),
    };
    handler(event);
    return event;
  }

  const answerTo = async (url: string) => (await request(url).respondWith.mock.calls[0][0]).text();

  const keep = async (text: string) => (await caches.open()).put(PDF_URL, pdf(text));

  it('laisse l’application à ngsw et le reste de l’API au navigateur', () => {
    const page = request(`${ORIGIN}/catalogue`);
    expect(page.stopImmediatePropagation).not.toHaveBeenCalled();
    for (const event of [
      request(`${ORIGIN}/api/me`),
      request(`${ORIGIN}/api/jobs`, { method: 'POST' }),
      request(PDF_URL, { cache: 'no-store' }),
    ]) {
      expect(event.stopImmediatePropagation).toHaveBeenCalled();
      expect(event.respondWith).not.toHaveBeenCalled();
    }
  });

  it('ne garde pas un PDF que le musicien n’a pas choisi de garder', async () => {
    server.mockResolvedValue(pdf('du serveur'));
    expect(await answerTo(PDF_URL)).toBe('du serveur');
    expect(caches.urls()).toEqual([]);
  });

  it('rend la version du serveur et met la copie à jour', async () => {
    await keep('ancienne');
    server.mockImplementation(async () => pdf('nouvelle'));
    expect(await answerTo(PDF_URL)).toBe('nouvelle');
    expect(await caches.text(PDF_URL)).toBe('nouvelle');
  });

  it('rend la copie sans réseau, sans session ou sans API', async () => {
    await keep('gardée');
    server.mockRejectedValueOnce(new TypeError('réseau'));
    expect(await answerTo(PDF_URL)).toBe('gardée');
    server.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    expect(await answerTo(PDF_URL)).toBe('gardée');
    server.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    expect(await answerTo(PDF_URL)).toBe('gardée');
    expect(await caches.text(PDF_URL)).toBe('gardée');
  });

  it('n’attend pas un réseau trop lent', async () => {
    await keep('gardée');
    vi.useFakeTimers();
    server.mockReturnValue(new Promise(() => undefined));
    const answer = answerTo(PDF_URL);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await answer).toBe('gardée');
  });
});
