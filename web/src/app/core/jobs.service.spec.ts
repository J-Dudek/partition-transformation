import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { job } from '../../testing/fixtures';
import { AUTOMATIC_LAYOUT } from './api.models';
import {
  isActive,
  isDeletable,
  JobsService,
  MAX_UPLOAD_BYTES,
  submissionBody,
  uploadProblem,
} from './jobs.service';

function file(name: string, size: number): File {
  const content = new Uint8Array(Math.min(size, 16));
  const created = new File([content], name);
  Object.defineProperty(created, 'size', { value: size });
  return created;
}

describe('submissionBody', () => {
  it("n'envoie que les champs renseignés, sans espaces superflus", () => {
    const body = submissionBody(file('marche.pdf', 10), {
      title: '  Marche  ',
      composer: '',
      arranger: null,
      instrument: 'trompette-sib',
      pupitre: 2,
      targetInstrument: undefined,
      octaveShift: 0,
    });
    expect(body.get('file')).toBeInstanceOf(File);
    expect(body.get('title')).toBe('Marche');
    expect(body.get('instrument')).toBe('trompette-sib');
    expect(body.get('pupitre')).toBe('2');
    expect(body.get('octaveShift')).toBe('0');
    expect(body.has('composer')).toBe(false);
    expect(body.has('arranger')).toBe(false);
    expect(body.has('targetInstrument')).toBe(false);
  });
});

describe('uploadProblem', () => {
  it('accepte un fichier normal', () => {
    expect(uploadProblem(file('marche.pdf', 1000))).toBeNull();
  });

  it('refuse un fichier vide ou trop lourd', () => {
    expect(uploadProblem(file('vide.pdf', 0))).toContain('vide');
    expect(uploadProblem(file('gros.pdf', MAX_UPLOAD_BYTES + 1))).toContain('40 Mo');
  });

  it('explique quoi faire des photos HEIC', () => {
    expect(uploadProblem(file('IMG_0001.HEIC', 1000))).toContain('JPEG');
  });
});

describe('isActive', () => {
  it('suit les traitements en attente ou en cours seulement', () => {
    expect(isActive({ status: 'PENDING' })).toBe(true);
    expect(isActive({ status: 'RUNNING' })).toBe(true);
    expect(isActive({ status: 'SUCCEEDED' })).toBe(false);
    expect(isActive({ status: 'FAILED' })).toBe(false);
  });
});

describe('isDeletable', () => {
  it('garde les dépôts en cours de traitement ou publiés', () => {
    expect(isDeletable(job({ status: 'PENDING' }))).toBe(true);
    expect(isDeletable(job({ status: 'FAILED' }))).toBe(true);
    expect(isDeletable(job({ status: 'SUCCEEDED' }))).toBe(true);
    expect(isDeletable(job({ status: 'RUNNING' }))).toBe(false);
    expect(isDeletable(job({ status: 'SUCCEEDED', partId: 'part-1' }))).toBe(false);
  });
});

describe('JobsService', () => {
  let service: JobsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(JobsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('dépose le fichier en multipart', async () => {
    const pending = service.submit(file('marche.pdf', 10), { pupitre: 1 });
    const request = http.expectOne('/api/jobs');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBeInstanceOf(FormData);
    request.flush(job());
    expect((await pending).id).toBe('job-1');
  });

  it('lit un dépôt et son MusicXML', async () => {
    const pending = service.get('a/b');
    http.expectOne('/api/jobs/a%2Fb').flush(job({ status: 'RUNNING' }));
    expect((await pending).status).toBe('RUNNING');

    const xml = service.files('job-1').musicXml();
    const request = http.expectOne('/api/jobs/job-1/musicxml');
    expect(request.request.responseType).toBe('text');
    request.flush('<score-partwise/>');
    expect(await xml).toBe('<score-partwise/>');
  });

  it('publie au catalogue', async () => {
    const pending = service.publish('job-1');
    const request = http.expectOne('/api/jobs/job-1/publication');
    expect(request.request.method).toBe('POST');
    request.flush({ id: 'part-1' });
    expect((await pending).id).toBe('part-1');
  });

  it('publie ou supprime d’un coup toutes les parties du fichier', async () => {
    const published = service.publishFile('job-1');
    const publication = http.expectOne('/api/jobs/job-1/file/publication');
    expect(publication.request.method).toBe('POST');
    publication.flush([{ id: 'part-1' }, { id: 'part-2' }]);
    expect((await published).map((part) => part.id)).toEqual(['part-1', 'part-2']);

    const deleted = service.deleteFile('job-1');
    const deletion = http.expectOne('/api/jobs/job-1/file');
    expect(deletion.request.method).toBe('DELETE');
    deletion.flush(null, { status: 204, statusText: '' });
    await deleted;
  });

  it('demande une regravure avec les réglages des deux sens', async () => {
    const settings = {
      portrait: {
        staffHeightMm: 7.2,
        systemSpacing: null,
        measuresPerSystem: 4,
        singlePage: false,
      },
      landscape: AUTOMATIC_LAYOUT,
    };
    const pending = service.engrave('job-1', settings);
    const request = http.expectOne('/api/jobs/job-1/engraving');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(settings);
    request.flush(job({ status: 'PENDING', reengraving: true }));
    expect((await pending).reengraving).toBe(true);
  });

  it('envoie l’en-tête corrigé de la partie', async () => {
    const header = {
      title: 'Marche',
      composer: null,
      arranger: null,
      instrument: 'cor-fa',
      pupitre: 1,
    };
    const pending = service.correctHeader('job-1', header);
    const request = http.expectOne('/api/jobs/job-1/header');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual(header);
    request.flush(job({ status: 'PENDING', reengraving: true, kind: 'ENGRAVE' }));
    expect((await pending).reengraving).toBe(true);
  });

  it('envoie le MusicXML corrigé de la partie', async () => {
    const file = new File(['<score-partwise/>'], 'partie.musicxml');
    const pending = service.correct('job-1', file);
    const request = http.expectOne('/api/jobs/job-1/musicxml');
    expect(request.request.method).toBe('POST');
    expect(((request.request.body as FormData).get('file') as File).name).toBe('partie.musicxml');
    request.flush(job({ status: 'PENDING', reengraving: true, kind: 'CORRECT' }));
    expect((await pending).kind).toBe('CORRECT');
  });

  it('supprime un dépôt', async () => {
    const pending = service.delete('job-1');
    const request = http.expectOne('/api/jobs/job-1');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: '' });
    await pending;
  });

  it('donne l’adresse des fichiers produits', () => {
    const files = service.files('job-1');
    expect(files.pdfUrl('portrait')).toBe('/api/jobs/job-1/pdf?orientation=portrait');
    expect(files.pdfUrl('landscape')).toBe('/api/jobs/job-1/pdf?orientation=landscape');
    expect(files.musicXmlUrl).toBe('/api/jobs/job-1/musicxml');
    expect(files.originalUrl(2)).toBe('/api/jobs/job-1/original/2');
    expect(files.archiveUrl).toBe('/api/jobs/job-1/file/archive');
  });
});
