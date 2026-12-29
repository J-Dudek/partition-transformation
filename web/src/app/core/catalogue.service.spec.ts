import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CatalogueService } from './catalogue.service';

describe('CatalogueService', () => {
  let service: CatalogueService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CatalogueService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('cherche par texte, ou liste tout sans texte', async () => {
    const found = service.search('  marche ');
    http.expectOne('/api/pieces?q=marche').flush([]);
    await found;

    const all = service.search('   ');
    http.expectOne('/api/pieces').flush([]);
    await all;
  });

  it('ne lit le catalogue des instruments qu’une fois', async () => {
    const first = service.allInstruments();
    const second = service.allInstruments();
    http
      .expectOne('/api/instruments')
      .flush([{ key: 'tuba', name: 'Tuba', tonality: 'Ut', transposable: true }]);
    expect(await first).toHaveLength(1);
    expect(await second).toBe(await first);
    http.expectNone('/api/instruments');
  });

  it('relit les instruments après un échec', async () => {
    const failed = service.allInstruments();
    http.expectOne('/api/instruments').flush({}, { status: 500, statusText: '' });
    await expect(failed).rejects.toBeTruthy();

    const retried = service.allInstruments();
    http.expectOne('/api/instruments').flush([]);
    expect(await retried).toEqual([]);
  });

  it('donne l’archive d’un morceau, entière ou pour un instrument', () => {
    expect(service.pieceArchiveUrl('p1', 'portrait')).toBe(
      '/api/pieces/p1/archive?orientation=portrait',
    );
    expect(service.pieceArchiveUrl('p1', 'landscape', 'cor-fa')).toBe(
      '/api/pieces/p1/archive?orientation=landscape&instrument=cor-fa',
    );
  });

  it('retire une partie et donne ses fichiers', async () => {
    const removed = service.deletePart('p1');
    const request = http.expectOne('/api/parts/p1');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: '' });
    await removed;
    expect(service.partPdfUrl('p1', 'portrait')).toBe('/api/parts/p1/pdf?orientation=portrait');
    expect(service.partPdfUrl('p1', 'landscape')).toBe('/api/parts/p1/pdf?orientation=landscape');
    expect(service.partMusicXmlUrl('p1')).toBe('/api/parts/p1/musicxml');

    const xml = service.partMusicXml('p1');
    http.expectOne('/api/parts/p1/musicxml').flush('<x/>');
    expect(await xml).toBe('<x/>');
  });
});
