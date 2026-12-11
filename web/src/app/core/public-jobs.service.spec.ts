import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { publicJob } from '../../testing/fixtures';
import { AUTOMATIC_LAYOUT } from './api.models';
import { PublicJobsService } from './public-jobs.service';

describe('PublicJobsService', () => {
  let service: PublicJobsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(PublicJobsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('dépose un essai sans compte et rend le jeton de son lien', async () => {
    const pending = service.submit(new File(['%PDF'], 'marche.pdf'), { pupitre: 2 });
    const request = http.expectOne('/api/public/jobs');
    expect(request.request.method).toBe('POST');
    expect((request.request.body as FormData).get('pupitre')).toBe('2');
    request.flush({ token: 'jeton' });
    expect(await pending).toEqual({ token: 'jeton' });
  });

  it('regrave un essai par son jeton', async () => {
    const settings = { portrait: AUTOMATIC_LAYOUT, landscape: AUTOMATIC_LAYOUT };
    const pending = service.engrave('jeton', settings);
    const request = http.expectOne('/api/public/jobs/jeton/engraving');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(settings);
    request.flush(publicJob({ status: 'PENDING', reengraving: true }));
    expect((await pending).reengraving).toBe(true);
  });

  it('suit un essai et ses fichiers par le jeton', async () => {
    const pending = service.get('a/b');
    http.expectOne('/api/public/jobs/a%2Fb').flush(publicJob({ status: 'RUNNING' }));
    expect((await pending).status).toBe('RUNNING');

    const files = service.files('jeton');
    expect(files.pdfUrl('landscape')).toBe('/api/public/jobs/jeton/pdf?orientation=landscape');
    expect(files.musicXmlUrl).toBe('/api/public/jobs/jeton/musicxml');
    const xml = files.musicXml();
    http.expectOne('/api/public/jobs/jeton/musicxml').flush('<score-partwise/>');
    expect(await xml).toBe('<score-partwise/>');
  });
});
