import { TestBed } from '@angular/core/testing';
import { keepable, MemoryCaches } from '../../testing/offline';
import { FILE_CACHES, KEPT_KEY, OfflineService } from './offline.service';

describe('OfflineService', () => {
  let caches: MemoryCaches;
  const server = vi.fn<typeof fetch>();

  beforeEach(() => {
    localStorage.removeItem(KEPT_KEY);
    caches = new MemoryCaches();
    server.mockReset().mockImplementation(async (url) => new Response(`PDF ${url}`));
    vi.stubGlobal('fetch', server);
  });

  afterEach(() => vi.unstubAllGlobals());

  /** Une visite du site : la liste est relue dans le navigateur. */
  function visit(available: MemoryCaches | null = caches): OfflineService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: FILE_CACHES, useValue: available }],
    });
    return TestBed.inject(OfflineService);
  }

  it('garde les deux sens d’une partie, d’une visite à l’autre', async () => {
    await visit().keep(keepable('p1', 'Valse'));
    await visit().keep(keepable('p2', 'Marche'));

    const offline = visit();
    expect(offline.items().map(({ title }) => title)).toEqual(['Marche', 'Valse']);
    expect(offline.isKept('p1')).toBe(true);
    expect(caches.urls()).toEqual([
      '/p1/portrait',
      '/p1/landscape',
      '/p2/portrait',
      '/p2/landscape',
    ]);
    // la version du serveur, pas la copie que rendrait le service worker
    expect(server.mock.calls.every(([, init]) => init?.cache === 'no-store')).toBe(true);
  });

  it('ne garde rien si un des PDF manque', async () => {
    server
      .mockResolvedValueOnce(new Response('ok'))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    const offline = visit();
    await expect(offline.keep(keepable('p1'))).rejects.toThrow('404');
    expect(offline.items()).toEqual([]);
    expect(caches.urls()).toEqual([]);
  });

  it('retire une partie et ses fichiers', async () => {
    const offline = visit();
    await offline.keep(keepable('p1'));
    await offline.keep(keepable('p2'));
    await offline.remove('p1');
    expect(offline.isKept('p1')).toBe(false);
    expect(caches.urls()).toEqual(['/p2/portrait', '/p2/landscape']);
  });

  it('met à jour les copies ; sans réponse, garde l’ancienne', async () => {
    const offline = visit();
    await offline.keep(keepable('p1'));
    await offline.keep(keepable('p2'));
    server.mockImplementation(async (url) => {
      if (String(url).startsWith('/p2')) {
        throw new TypeError('réseau');
      }
      return new Response('nouvelle version');
    });
    await offline.refresh();
    expect(await caches.text('/p1/portrait')).toBe('nouvelle version');
    expect(await caches.text('/p2/portrait')).toBe('PDF /p2/portrait');
    expect(offline.items()).toHaveLength(2);
  });

  it('reste au même membre et s’efface pour un autre', async () => {
    const offline = visit();
    await offline.claim('léa');
    await offline.keep(keepable('p1'));
    await offline.claim('léa');
    expect(offline.isKept('p1')).toBe(true);
    await offline.claim('paul');
    expect(offline.items()).toEqual([]);
    expect(caches.urls()).toEqual([]);
  });

  it('se passe de stockage : navigateur trop ancien, liste illisible', async () => {
    localStorage.setItem(KEPT_KEY, '{');
    const offline = visit(null);
    expect(offline.supported).toBe(false);
    expect(offline.items()).toEqual([]);
    await expect(offline.keep(keepable('p1'))).rejects.toThrow('hors ligne');
    await offline.clear();
  });
});
