import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { programme } from '../../testing/fixtures';
import { ProgrammesService } from './programmes.service';

describe('ProgrammesService', () => {
  let service: ProgrammesService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ProgrammesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lit un programme, pour un instrument et une voix s’ils sont choisis', async () => {
    const plain = service.get('p1');
    http.expectOne('/api/programmes/p1').flush(programme());
    await plain;

    const mine = service.get('p1', 'cor-fa', 2);
    http.expectOne('/api/programmes/p1?instrument=cor-fa&pupitre=2').flush(programme());
    expect((await mine).name).toBe('Fête de la musique');
  });

  it('liste, crée, modifie et supprime', async () => {
    const request = { name: 'Carnaval', date: null, pieceIds: ['a', 'b'] };
    const calls: [Promise<unknown>, string, string][] = [
      [service.list(), 'GET', '/api/programmes'],
      [service.create(request), 'POST', '/api/programmes'],
      [service.update('p1', request), 'PUT', '/api/programmes/p1'],
      [service.delete('p1'), 'DELETE', '/api/programmes/p1'],
    ];
    for (const [call, method, url] of calls) {
      const sent = http.expectOne({ method, url });
      expect(sent.request.body).toEqual(method === 'POST' || method === 'PUT' ? request : null);
      sent.flush(null);
      await call;
    }
  });

  it('donne le PDF de toutes les parties d’un musicien', () => {
    expect(service.pdfUrl('p1', 'cor-fa', 2, 'portrait')).toBe(
      '/api/programmes/p1/pdf?instrument=cor-fa&pupitre=2&orientation=portrait',
    );
    expect(service.pdfUrl('p1', 'cor-fa', null, 'landscape')).toBe(
      '/api/programmes/p1/pdf?instrument=cor-fa&orientation=landscape',
    );
  });
});
