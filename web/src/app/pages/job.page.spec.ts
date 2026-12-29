import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { engravingRules, filePart, INSTRUMENTS, job, result } from '../../testing/fixtures';
import { AUTOMATIC_LAYOUT, Issue, JobFilePart } from '../core/api.models';
import { CatalogueService } from '../core/catalogue.service';
import { EngravingRulesService } from '../core/engraving-rules.service';
import { JobsService } from '../core/jobs.service';
import { POLL_INTERVAL } from '../core/poller';
import { PDF_INLINE } from '../shared/pdf-inline';
import { SCORE_ENGINE } from '../shared/verovio';
import { emulateDialogs } from '../../testing/dialog';
import { JobPage } from './job.page';

describe('JobPage', () => {
  const musicXml = vi.fn();
  const service = {
    get: vi.fn(),
    publish: vi.fn(),
    delete: vi.fn(),
    engrave: vi.fn(),
    correct: vi.fn(),
    correctHeader: vi.fn(),
    publishFile: vi.fn(),
    deleteFile: vi.fn(),
    files: vi.fn((id: string) => ({
      pdfUrl: (orientation: string) => `/api/jobs/${id}/pdf?orientation=${orientation}`,
      musicXmlUrl: `/api/jobs/${id}/musicxml`,
      originalUrl: (page: number) => `/api/jobs/${id}/original/${page}`,
      archiveUrl: `/api/jobs/${id}/file/archive`,
      musicXml,
    })),
  };

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: JobsService, useValue: service },
        {
          provide: CatalogueService,
          useValue: { allInstruments: () => Promise.resolve(INSTRUMENTS) },
        },
        {
          provide: EngravingRulesService,
          useValue: { get: () => Promise.resolve(engravingRules()) },
        },
        { provide: SCORE_ENGINE, useValue: () => new Promise(() => undefined) },
        { provide: POLL_INTERVAL, useValue: 5 },
        { provide: PDF_INLINE, useValue: false },
      ],
    });
    const fixture = TestBed.createComponent(JobPage);
    fixture.componentRef.setInput('id', 'job-1');
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    service.get.mockReset();
    service.publish.mockReset().mockResolvedValue({ id: 'part-1' });
    musicXml.mockReset().mockResolvedValue('<score-partwise/>');
    service.delete.mockReset().mockResolvedValue(null);
    service.engrave.mockReset();
    service.correct.mockReset();
    service.publishFile.mockReset().mockResolvedValue([]);
    service.deleteFile.mockReset().mockResolvedValue(null);
  });

  it('rappelle pendant l’attente que le courriel demandé préviendra de la fin', async () => {
    service.get.mockResolvedValue(job({ status: 'RUNNING', notifyByEmail: true }));
    const { element } = await open();
    expect(element.textContent).toContain(
      'Vous recevrez un courriel à la fin du traitement : vous pouvez fermer cette page.',
    );
  });

  it("suit le traitement jusqu'au résultat", async () => {
    service.get
      .mockResolvedValueOnce(job({ status: 'PENDING' }))
      .mockResolvedValueOnce(job({ status: 'RUNNING' }))
      .mockResolvedValue(
        job({ status: 'SUCCEEDED', result: result(), finishedAt: '2026-12-11T20:00:08Z' }),
      );
    const { fixture, element } = await open();
    expect(element.textContent).toContain('En file d’attente');
    expect(element.querySelector('app-notes-loader')).not.toBeNull();
    expect(element.textContent).not.toContain('Vous recevrez un courriel');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Trompette Sib 2');
    });
    expect(element.querySelector('app-notes-loader')).toBeNull();
    expect(element.textContent).toContain('traitée en 8 s');

    // terminé : plus aucun appel
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(service.get).toHaveBeenCalledTimes(3);
  });

  it("montre le message d'échec", async () => {
    service.get.mockResolvedValue(
      job({ status: 'FAILED', errorMessage: 'Aucune portée trouvée sur la page.' }),
    );
    const { element } = await open();
    expect(element.textContent).toContain('Aucune portée trouvée sur la page.');
  });

  it('publie un résultat sans anomalie', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result() }));
    const { fixture, element } = await open();
    const publish = [...element.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Publier'),
    )!;
    publish.click();
    await fixture.whenStable();
    expect(service.publish).toHaveBeenCalledWith('job-1');
    expect(element.textContent).toContain('publiée au catalogue');
  });

  it('demande une relecture explicite quand le résultat est douteux', async () => {
    service.get.mockResolvedValue(
      job({
        status: 'SUCCEEDED',
        result: result({
          needsReview: true,
          issues: [
            {
              severity: 'erreur',
              code: 'duree-mesure',
              message: 'Mesure 4 trop longue',
              measure: 4,
              part: null,
            },
          ],
        }),
      }),
    );
    const { fixture, element } = await open();
    expect(element.textContent).toContain('Reconnaissance à vérifier');
    expect(element.textContent).toContain('Mesure 4 trop longue');

    const publish = [...element.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Publier'),
    )!;
    expect(publish.disabled).toBe(true);

    const check = element.querySelector<HTMLInputElement>('input[name=checked]')!;
    check.click();
    await fixture.whenStable();
    expect(publish.disabled).toBe(false);
  });

  it('présente la partie gravée en vertical et en horizontal', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result() }));
    const { fixture, element } = await open();

    const facts = element.querySelector('dl.facts')!.textContent!;
    expect(facts).toContain('A5 vertical');
    expect(facts).toContain('1 page · portée 7,4 mm');
    expect(facts).toContain('A5 horizontal');
    expect(facts).toContain('2 pages · portée 6,8 mm');
    const downloads = [...element.querySelectorAll<HTMLAnchorElement>('a[download]')].map((link) =>
      link.getAttribute('href'),
    );
    expect(downloads).toContain('/api/jobs/job-1/pdf?orientation=portrait');
    expect(downloads).toContain('/api/jobs/job-1/pdf?orientation=landscape');

    const opened = () =>
      [...element.querySelectorAll<HTMLAnchorElement>('a')]
        .find((link) => link.textContent?.includes('Ouvrir le PDF'))!
        .getAttribute('href');
    expect(opened()).toBe('/api/jobs/job-1/pdf?orientation=portrait');
    element.querySelector<HTMLInputElement>('input[value=landscape]')!.click();
    await fixture.whenStable();
    expect(opened()).toBe('/api/jobs/job-1/pdf?orientation=landscape');
    expect(element.textContent).toContain('2 pages A5 horizontal');
  });

  it('compare la gravure à l’original en plein écran, jusqu’à ce qu’on le quitte', async () => {
    emulateDialogs();
    service.get.mockResolvedValue(
      job({ status: 'SUCCEEDED', result: result({ originalPages: 2 }) }),
    );
    const { fixture, element } = await open();
    const dialog = element.querySelector('dialog')!;
    const click = async (target: HTMLElement) => {
      target.click();
      await fixture.whenStable();
    };
    const button = (root: HTMLElement, text: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
    const originals = () =>
      [...dialog.querySelectorAll<HTMLImageElement>('app-original-pages img')].map((page) => [
        page.getAttribute('src'),
        page.alt,
      ]);
    expect(dialog.open).toBe(false);
    expect(originals()).toEqual([]);

    await click(button(element, 'Comparer avec l’original'));
    expect(dialog.open).toBe(true);
    expect(originals()).toEqual([
      ['/api/jobs/job-1/original/1', 'Original, page 1'],
      ['/api/jobs/job-1/original/2', 'Original, page 2'],
    ]);
    // en face, la gravure dans la vue choisie, qui se change sans quitter le plein écran
    expect(dialog.textContent).toContain('1 page A5 vertical');
    await click(dialog.querySelector<HTMLInputElement>('input[value=landscape]')!);
    expect(dialog.textContent).toContain('2 pages A5 horizontal');

    await click(button(dialog, 'Quitter'));
    expect(dialog.open).toBe(false);
    expect(originals()).toEqual([]);
    // la page garde la vue choisie en plein écran
    expect(element.querySelector<HTMLInputElement>('input#view-landscape')!.checked).toBe(true);
  });

  it('montre sur l’original la mesure qu’une anomalie signale', async () => {
    emulateDialogs();
    const flagged: Issue = {
      severity: 'avertissement',
      code: 'duree-mesure',
      message: 'Mesure 4 : 3 temps au lieu de 4.',
      measure: 4,
      part: null,
    };
    const unplaced: Issue = { ...flagged, message: 'Mesure 9 : note hors tessiture.', measure: 9 };
    service.get.mockResolvedValue(
      job({
        status: 'SUCCEEDED',
        result: result({
          originalPages: 2,
          issues: [flagged, unplaced],
          measures: [{ measure: 4, page: 2, x: 0.1, y: 0.25, width: 0.3, height: 0.05 }],
        }),
      }),
    );
    const { fixture, element } = await open();
    const dialog = element.querySelector('dialog')!;
    const located = () => dialog.querySelector<HTMLElement>('.located');
    const locate = [...element.querySelectorAll<HTMLButtonElement>('.issues button.locate')];
    expect(locate.map((candidate) => candidate.textContent?.trim())).toEqual([
      'Voir sur l’original (mesure 4)',
    ]);

    locate[0].click();
    await fixture.whenStable();

    expect(dialog.open).toBe(true);
    const frame = located()!;
    expect(frame.closest('a')!.getAttribute('href')).toBe('/api/jobs/job-1/original/2');
    expect([frame.style.left, frame.style.top, frame.style.width, frame.style.height]).toEqual([
      '10%',
      '25%',
      '30%',
      '5%',
    ]);
    expect(dialog.querySelector('app-original-pages [aria-live]')!.textContent).toContain(
      'Mesure 4 encadrée, page 2',
    );

    button(dialog, 'Quitter').click();
    await fixture.whenStable();
    button(element, 'Comparer avec l’original').click();
    await fixture.whenStable();
    expect(located()).toBeNull();
  });

  it('ne propose pas l’original quand le traitement ne l’a pas gardé', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result() }));
    const { element } = await open();
    expect(element.textContent).not.toContain('Comparer avec l’original');
    expect(element.querySelector('dialog')).toBeNull();
  });

  it('supprime le dépôt après confirmation et revient à la liste', async () => {
    service.get.mockResolvedValue(job({ status: 'FAILED', errorMessage: 'Illisible.' }));
    const { fixture, element } = await open();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const button = (text: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

    button('Supprimer ce dépôt').click();
    await fixture.whenStable();
    button('Confirmer la suppression').click();
    await fixture.whenStable();

    expect(service.delete).toHaveBeenCalledWith('job-1');
    expect(navigate).toHaveBeenCalledWith('/depots');
  });

  it('ne propose pas de supprimer un dépôt publié', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result(), partId: 'part-1' }));
    const { element } = await open();
    expect(element.textContent).not.toContain('Supprimer ce dépôt');
  });

  it('regrave la partie avec les réglages choisis puis suit la regravure', async () => {
    const done = job({ status: 'SUCCEEDED', result: result() });
    service.get.mockResolvedValue(done);
    service.engrave.mockResolvedValue(
      job({ status: 'PENDING', reengraving: true, result: result() }),
    );
    const { fixture, element } = await open();

    button(element, 'Ajuster la mise en page').click();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('app-layout-editor button')).not.toBeNull();
    });
    expect(musicXml).toHaveBeenCalled();
    service.get.mockResolvedValueOnce(
      job({ status: 'RUNNING', reengraving: true, result: result() }),
    );
    button(element, 'Regraver les PDF').click();

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Regravure de la partie');
    });
    expect(service.engrave).toHaveBeenCalledWith('job-1', {
      portrait: AUTOMATIC_LAYOUT,
      landscape: AUTOMATIC_LAYOUT,
    });
    expect(element.querySelector('.j6n-stepper__step.is-current')?.textContent).toContain(
      'Relecture',
    );
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Télécharger le PDF vertical');
    });
  });

  it('signale l’échec de la dernière regravure, la mise en page précédente restant valable', async () => {
    service.get.mockResolvedValue(
      job({
        status: 'SUCCEEDED',
        kind: 'ENGRAVE',
        result: result(),
        errorMessage: 'Mise en page impossible.',
      }),
    );
    const { element } = await open();
    expect(element.textContent).toContain('La dernière regravure a échoué');
    expect(element.textContent).toContain('Mise en page impossible.');
    expect(element.textContent).toContain('Télécharger le PDF vertical');
  });

  it('ajuste et corrige encore une partie publiée', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result(), partId: 'part-1' }));
    const { element } = await open();
    expect(element.textContent).toContain('Ajuster la mise en page');
    expect(element.textContent).toContain('Corriger l’en-tête');
    expect(element.textContent).toContain('Corriger les notes');
    expect(element.textContent).toContain('Remplacer par un MusicXML corrigé');
    expect(element.textContent).toContain(
      'Une correction ou une nouvelle mise en page l’y remplace',
    );
  });

  it('corrige l’en-tête de la partie puis suit sa regravure', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result(), partId: 'part-1' }));
    const pending = job({
      status: 'PENDING',
      reengraving: true,
      kind: 'ENGRAVE',
      result: result(),
    });
    service.correctHeader.mockResolvedValue(pending);
    const { fixture, element } = await open();

    button(element, 'Corriger l’en-tête').click();
    await fixture.whenStable();
    const field = (id: string) => element.querySelector<HTMLInputElement>(id)!;
    const type = (id: string, value: string) => {
      field(id).value = value;
      field(id).dispatchEvent(new Event('input'));
    };
    expect(field('#header-title').value).toBe('Marche');
    expect(field('#instrument').value).toBe('trompette-sib');
    type('#header-title', ' La Marche ');
    type('#header-composer', '');
    field('#instrument').value = 'cor-fa';
    field('#instrument').dispatchEvent(new Event('change'));
    await fixture.whenStable();
    service.get.mockResolvedValueOnce(pending);
    button(element, 'Regraver les PDF').click();
    await fixture.whenStable();

    expect(service.correctHeader).toHaveBeenCalledWith('job-1', {
      title: 'La Marche',
      composer: null,
      arranger: null,
      instrument: 'cor-fa',
      pupitre: 2,
    });
    expect(element.textContent).toContain('Regravure de la partie');
  });

  it('demande un titre pour corriger l’en-tête', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result() }));
    const { fixture, element } = await open();
    button(element, 'Corriger l’en-tête').click();
    await fixture.whenStable();

    const title = element.querySelector<HTMLInputElement>('#header-title')!;
    title.value = ' ';
    title.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(button(element, 'Regraver les PDF').disabled).toBe(true);

    button(element, 'Annuler').click();
    await fixture.whenStable();
    expect(element.querySelector('app-header-editor')).toBeNull();
  });

  it('remplace la lecture par le MusicXML corrigé puis suit sa gravure', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result() }));
    const pending = job({
      status: 'PENDING',
      reengraving: true,
      kind: 'CORRECT',
      result: result(),
    });
    service.correct.mockResolvedValue(pending);
    const { fixture, element } = await open();
    const input = element.querySelector<HTMLInputElement>('.correct input[type="file"]')!;
    expect(input.closest('label')!.textContent).toContain('Remplacer par un MusicXML corrigé');
    expect(input.accept).toBe('.musicxml,.mxl,.xml');
    const file = new File(['<score-partwise/>'], 'partie.musicxml');
    service.get.mockResolvedValueOnce(pending);

    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Contrôle et gravure de votre MusicXML corrigé');
    });
    expect(service.correct).toHaveBeenCalledWith('job-1', file);
    service.get.mockResolvedValue(
      job({ status: 'SUCCEEDED', kind: 'CORRECT', result: result({ corrected: true }) }),
    );
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('MusicXML corrigé par vos soins');
    });
  });

  it('corrige les notes dans l’éditeur, depuis la mesure qu’une anomalie signale', async () => {
    emulateDialogs();
    musicXml.mockResolvedValue(
      '<score-partwise><part-list><score-part id="P1"/></part-list><part id="P1">' +
        '<measure number="4"><attributes><divisions>1</divisions>' +
        '<time><beats>4</beats><beat-type>4</beat-type></time>' +
        '<clef><sign>G</sign><line>2</line></clef></attributes>' +
        '<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration>' +
        '<type>whole</type></note></measure></part></score-partwise>',
    );
    const flagged: Issue = {
      severity: 'avertissement',
      code: 'duree-mesure',
      message: 'Mesure 4 : 3 temps au lieu de 4.',
      measure: 4,
      part: null,
    };
    service.get.mockResolvedValue(
      job({ status: 'SUCCEEDED', result: result({ issues: [flagged] }) }),
    );
    const pending = job({
      status: 'PENDING',
      reengraving: true,
      kind: 'CORRECT',
      result: result(),
    });
    service.correct.mockResolvedValue(pending);
    const { fixture, element } = await open();
    const editor = () => element.querySelector<HTMLElement>('app-note-editor');

    button(element, 'Corriger la mesure 4').click();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(editor()?.querySelector('dialog')?.open).toBe(true);
    });
    expect(editor()!.querySelector('#note-editor-selection')!.textContent).toContain(
      'Mesure 4 · ronde · do 4',
    );

    service.get.mockResolvedValueOnce(pending);
    editor()!
      .querySelector('.score')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    await fixture.whenStable();
    button(editor()!, 'Enregistrer').click();

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Contrôle et gravure de votre MusicXML corrigé');
    });
    expect(editor()).toBeNull();
    const [id, file] = service.correct.mock.calls[0] as [string, File];
    expect(id).toBe('job-1');
    expect(await file.text()).toContain('<step>D</step>');
  });

  it('explique pourquoi le MusicXML corrigé n’a pas été pris en compte', async () => {
    service.get.mockResolvedValue(
      job({
        status: 'SUCCEEDED',
        kind: 'CORRECT',
        result: result(),
        errorMessage: 'Ce fichier n’est pas un MusicXML lisible.',
      }),
    );
    const { element } = await open();
    expect(element.textContent).toContain('Le MusicXML corrigé n’a pas été pris en compte');
    expect(element.textContent).toContain('Ce fichier n’est pas un MusicXML lisible.');
    expect(element.textContent).toContain('La partie précédente est conservée.');
    expect(element.textContent).not.toContain('La dernière regravure a échoué');
  });

  it('propose d’envoyer la partie corrigée quand la reconnaissance est douteuse', async () => {
    service.get.mockResolvedValue(
      job({ status: 'SUCCEEDED', result: result({ needsReview: true }) }),
    );
    const { element } = await open();
    expect(element.textContent).toContain('« Remplacer par un MusicXML corrigé »');
  });

  it('mène aux autres parties découpées dans le même fichier', async () => {
    service.get.mockResolvedValue(
      job({
        status: 'SUCCEEDED',
        result: result(),
        fileParts: [
          filePart({ id: 'job-1', number: 1, label: 'Clarinette Sib 1' }),
          filePart({ id: 'job-2', number: 2, label: 'Clarinette Sib 2' }),
        ],
      }),
    );
    const { element } = await open();

    const links = [...element.querySelectorAll('nav[aria-label="Parties du fichier déposé"] a')];
    expect(links.map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['Clarinette Sib 1', '/depots/job-1'],
      ['Clarinette Sib 2', '/depots/job-2'],
    ]);
    expect(links.map((link) => link.getAttribute('aria-current'))).toEqual(['page', null]);
  });

  describe('sur toutes les parties du fichier', () => {
    const clarinets = (...overrides: Partial<JobFilePart>[]) =>
      overrides.map((override, index) =>
        filePart({
          id: `job-${index + 1}`,
          number: index + 1,
          label: `Clarinette Sib ${index + 1}`,
          ...override,
        }),
      );
    const fileJob = (...overrides: Partial<JobFilePart>[]) =>
      job({ status: 'SUCCEEDED', result: result(), fileParts: clarinets(...overrides) });
    const actions = (element: HTMLElement) =>
      element.querySelector<HTMLElement>('[aria-label="Toutes les parties"]');
    const button = (element: HTMLElement, text: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);

    it('télécharge les PDF de toutes les parties en une archive', async () => {
      service.get.mockResolvedValue(fileJob({}, {}));
      const { element } = await open();
      const archive = actions(element)!.querySelector('a')!;
      expect(archive.textContent?.trim()).toBe('Télécharger toutes les parties (ZIP)');
      expect(archive.getAttribute('href')).toBe('/api/jobs/job-1/file/archive');
    });

    it('n’annonce dans l’archive que les parties prêtes', async () => {
      service.get.mockResolvedValue(fileJob({}, {}, { status: 'FAILED' }));
      const { element } = await open();
      expect(actions(element)!.querySelector('a')!.textContent?.trim()).toBe(
        'Télécharger les 2 parties prêtes (ZIP)',
      );
    });

    it('publie d’un coup les parties prêtes, après relecture de celles à vérifier', async () => {
      service.get.mockResolvedValue(
        fileJob({}, { published: true }, { needsReview: true, label: 'Clarinette Sib 3' }),
      );
      const { fixture, element } = await open();
      const publish = () => button(actions(element)!, 'Publier les 2 parties')!;
      expect(publish().disabled).toBe(true);

      const review = [...actions(element)!.querySelectorAll('label')].find((label) =>
        label.textContent?.includes('J’ai relu Clarinette Sib 3 et elle est jouable.'),
      )!;
      review.querySelector('input')!.click();
      await fixture.whenStable();
      expect(publish().disabled).toBe(false);

      service.get
        .mockClear()
        .mockResolvedValue(fileJob({ published: true }, { published: true }, {}));
      publish().click();
      await fixture.whenStable();
      expect(service.publishFile).toHaveBeenCalledWith('job-1');
      expect(service.get).toHaveBeenCalledWith('job-1');
    });

    it('attend la fin de chaque traitement pour tout publier ou tout supprimer', async () => {
      service.get.mockResolvedValue(fileJob({}, { status: 'RUNNING' }));
      const { element } = await open();
      expect(button(actions(element)!, 'Publier la partie')!.disabled).toBe(true);
      expect(actions(element)!.textContent).toContain(
        'Tout publier sera possible une fois chaque partie traitée.',
      );
      expect(button(element, 'Supprimer le fichier entier')).toBeUndefined();
    });

    it('supprime le fichier entier après confirmation et revient à la liste', async () => {
      service.get.mockResolvedValue(fileJob({}, {}));
      const { fixture, element } = await open();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      expect(button(element, 'Supprimer cette partie')).toBeDefined();

      button(element, 'Supprimer le fichier entier')!.click();
      await fixture.whenStable();
      button(element, 'Confirmer : supprimer les 2 parties')!.click();
      await fixture.whenStable();

      expect(service.deleteFile).toHaveBeenCalledWith('job-1');
      expect(navigate).toHaveBeenCalledWith('/depots');
    });

    it('ne propose pas de supprimer un fichier dont une partie est publiée', async () => {
      service.get.mockResolvedValue(fileJob({}, { published: true }));
      const { element } = await open();
      expect(button(element, 'Supprimer le fichier entier')).toBeUndefined();
    });
  });

  it('ne montre pas de parties pour un fichier qui n’en contenait qu’une', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result() }));
    const { element } = await open();
    expect(element.querySelector('nav[aria-label="Parties du fichier déposé"]')).toBeNull();
  });

  it('recharge tout quand une autre partie du fichier s’ouvre dans la page', async () => {
    service.get.mockImplementation((id: string) =>
      Promise.resolve(
        job({
          id,
          status: 'SUCCEEDED',
          result: result({ needsReview: true }),
          partNumber: id === 'job-1' ? 1 : 2,
        }),
      ),
    );
    const { fixture, element } = await open();
    const review = () => element.querySelector<HTMLInputElement>('input[name="checked"]')!;
    review().click();
    await fixture.whenStable();
    expect(review().checked).toBe(true);

    fixture.componentRef.setInput('id', 'job-2');
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(service.get).toHaveBeenLastCalledWith('job-2');
      expect(review().checked).toBe(false); // chaque partie se relit à part
    });
  });

  it('charge le MusicXML pour l’aperçu des notes', async () => {
    service.get.mockResolvedValue(job({ status: 'SUCCEEDED', result: result() }));
    const { fixture, element } = await open();
    const radio = element.querySelector<HTMLInputElement>('input[value=apercu]')!;
    radio.click();
    await fixture.whenStable();
    expect(service.files).toHaveBeenCalledWith('job-1');
    expect(musicXml).toHaveBeenCalled();
    expect(element.querySelector('app-score-preview')).not.toBeNull();
  });

  function button(element: HTMLElement, label: string): HTMLButtonElement {
    return [...element.querySelectorAll('button')].find((candidate) =>
      candidate.textContent?.includes(label),
    )!;
  }
});
