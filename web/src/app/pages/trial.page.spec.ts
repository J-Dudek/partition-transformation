import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { engravingRules, publicJob, result } from '../../testing/fixtures';
import { AUTOMATIC_LAYOUT } from '../core/api.models';
import { EngravingRulesService } from '../core/engraving-rules.service';
import { POLL_INTERVAL } from '../core/poller';
import { PublicJobsService } from '../core/public-jobs.service';
import { PDF_INLINE } from '../shared/pdf-inline';
import { SCORE_ENGINE } from '../shared/verovio';
import { TrialPage } from './trial.page';

describe('TrialPage', () => {
  const service = {
    get: vi.fn(),
    engrave: vi.fn(),
    files: (token: string, part: number) => ({
      pdfUrl: (orientation: string) =>
        `/api/public/jobs/${token}/pdf?orientation=${orientation}&part=${part}`,
      musicXmlUrl: `/api/public/jobs/${token}/musicxml?part=${part}`,
      originalUrl: (page: number) => `/api/public/jobs/${token}/original/${page}?part=${part}`,
      archiveUrl: `/api/public/jobs/${token}/file/archive?part=${part}`,
      musicXml: () => Promise.resolve('<score-partwise/>'),
    }),
  };

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PublicJobsService, useValue: service },
        {
          provide: EngravingRulesService,
          useValue: { get: () => Promise.resolve(engravingRules()) },
        },
        { provide: SCORE_ENGINE, useValue: () => new Promise(() => undefined) },
        { provide: POLL_INTERVAL, useValue: 5 },
        { provide: PDF_INLINE, useValue: false },
      ],
    });
    const fixture = TestBed.createComponent(TrialPage);
    fixture.componentRef.setInput('token', 'jeton');
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    service.get.mockReset();
    service.engrave.mockReset();
  });

  it('regrave l’essai avec d’autres réglages de mise en page', async () => {
    const done = publicJob({
      status: 'SUCCEEDED',
      result: result(),
      expiresAt: '2026-12-14T09:00:00Z',
    });
    service.get.mockResolvedValue(done);
    service.engrave.mockResolvedValue({ ...done, status: 'PENDING', reengraving: true });
    const { fixture, element } = await open();

    clickButton(element, 'Ajuster la mise en page');
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('app-layout-editor button')).not.toBeNull();
    });
    clickButton(element, 'Regraver les PDF');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(service.engrave).toHaveBeenCalledWith('jeton', 1, {
        portrait: AUTOMATIC_LAYOUT,
        landscape: AUTOMATIC_LAYOUT,
      });
    });
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Télécharger le PDF vertical');
    });
  });

  function clickButton(element: HTMLElement, label: string): void {
    [...element.querySelectorAll('button')]
      .find((candidate) => candidate.textContent?.includes(label))!
      .click();
  }

  it('suit l’essai puis propose ses PDF jusqu’à son effacement', async () => {
    service.get.mockResolvedValueOnce(publicJob({ status: 'PENDING' })).mockResolvedValue(
      publicJob({
        status: 'SUCCEEDED',
        result: result(),
        finishedAt: '2026-12-13T09:00:00Z',
        expiresAt: '2026-12-14T09:00:00Z',
      }),
    );
    const { fixture, element } = await open();
    expect(service.get).toHaveBeenCalledWith('jeton', 1);
    expect(element.textContent).toContain('En file d’attente');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Trompette Sib 2');
    });
    expect(element.textContent).toContain('Disponible jusqu’au 14 déc., 10:00');
    const downloads = [...element.querySelectorAll<HTMLAnchorElement>('a[download]')].map((link) =>
      link.getAttribute('href'),
    );
    expect(downloads).toEqual([
      '/api/public/jobs/jeton/pdf?orientation=portrait&part=1',
      '/api/public/jobs/jeton/pdf?orientation=landscape&part=1',
      '/api/public/jobs/jeton/musicxml?part=1',
    ]);
    expect(element.textContent).not.toContain('Publier');
    expect(element.textContent).not.toContain('Corriger les notes');
  });

  it('ouvre chaque partie découpée dans le fichier par le même lien', async () => {
    service.get.mockImplementation((_token: string, part: number) =>
      Promise.resolve(
        publicJob({
          status: 'SUCCEEDED',
          result: result(),
          partNumber: part,
          fileParts: [
            { number: 1, label: 'Clarinette Sib 1' },
            { number: 2, label: 'Clarinette Sib 2' },
          ],
        }),
      ),
    );
    const { fixture, element } = await open();

    const links = () => [
      ...element.querySelectorAll('nav[aria-label="Parties du fichier déposé"] a'),
    ];
    expect(links().map((link) => link.getAttribute('href'))).toEqual([
      '/essai/jeton',
      '/essai/jeton?partie=2',
    ]);

    fixture.componentRef.setInput('partie', '2'); // comme le routeur, depuis l'adresse
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(service.get).toHaveBeenLastCalledWith('jeton', 2);
      expect(links().map((link) => link.getAttribute('aria-current'))).toEqual([null, 'page']);
    });
    expect(element.querySelector('a[download][href*="/pdf"]')?.getAttribute('href')).toBe(
      '/api/public/jobs/jeton/pdf?orientation=portrait&part=2',
    );
    const archive = element.querySelector('a[download][href*="/file/archive"]');
    expect(archive?.textContent?.trim()).toBe('Télécharger les PDF de toutes les parties (ZIP)');
  });

  it('copie le lien, seul moyen de revenir à l’essai', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    service.get.mockResolvedValue(publicJob({ status: 'PENDING' }));
    const { fixture, element } = await open();

    const copy = [...element.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Copier le lien'),
    )!;
    copy.click();
    await fixture.whenStable();

    expect(writeText).toHaveBeenCalledWith(location.href);
    expect(element.textContent).toContain('Lien copié');
  });

  it('explique un lien expiré et propose un nouvel essai', async () => {
    service.get.mockRejectedValue(
      new HttpErrorResponse({
        status: 404,
        error: { detail: "Ce lien d'essai a expiré ou n'existe pas." },
      }),
    );
    const { element } = await open();
    expect(element.textContent).toContain("Ce lien d'essai a expiré ou n'existe pas.");
    expect(element.querySelector('a[href="/essai"]')).not.toBeNull();
  });
});
