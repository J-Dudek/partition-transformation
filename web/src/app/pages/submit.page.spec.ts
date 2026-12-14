import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { job } from '../../testing/fixtures';
import { Instrument } from '../core/api.models';
import { CatalogueService } from '../core/catalogue.service';
import { JobsService } from '../core/jobs.service';
import { PublicJobsService } from '../core/public-jobs.service';
import { SubmitPage } from './submit.page';

const INSTRUMENTS: Instrument[] = [
  { key: 'trompette-ut', name: 'Trompette Ut', tonality: 'Ut', transposable: true },
  { key: 'trompette-sib', name: 'Trompette Sib', tonality: 'Sib', transposable: true },
  { key: 'percussions', name: 'Percussions', tonality: 'Ut', transposable: false },
];

describe('SubmitPage', () => {
  const jobs = { submit: vi.fn() };
  const publicJobs = { submit: vi.fn() };
  const catalogue = { allInstruments: vi.fn() };

  async function open(trial = false) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: JobsService, useValue: jobs },
        { provide: PublicJobsService, useValue: publicJobs },
        { provide: CatalogueService, useValue: catalogue },
      ],
    });
    const fixture = TestBed.createComponent(SubmitPage);
    fixture.componentRef.setInput('trial', trial);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const choose = async (file: File) => {
      const input = element.querySelector<HTMLInputElement>('#file')!;
      Object.defineProperty(input, 'files', {
        value: { item: () => file, length: 1 },
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    };
    const select = async (id: string, value: string) => {
      const field = element.querySelector<HTMLSelectElement>(id)!;
      field.value = value;
      field.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    };
    const submit = async () => {
      element.querySelector('form')!.dispatchEvent(new Event('submit'));
      await fixture.whenStable();
    };
    return { fixture, element, choose, select, submit };
  }

  beforeEach(() => {
    jobs.submit.mockReset().mockResolvedValue(job({ id: 'nouveau' }));
    publicJobs.submit.mockReset().mockResolvedValue({ token: 'jeton' });
    catalogue.allInstruments.mockReset().mockResolvedValue(INSTRUMENTS);
  });

  it('ne propose la transposition que vers les instruments transposables', async () => {
    const { element, select } = await open();
    await select('#instrument', 'trompette-ut');
    const targets = [...element.querySelectorAll<HTMLOptionElement>('#target option')].map(
      (option) => option.value,
    );
    expect(targets).toEqual(['', 'trompette-sib']);
  });

  it('dépose le fichier avec la saisie, puis ouvre le suivi', async () => {
    const { element, choose, select, submit } = await open();
    const router = TestBed.inject(Router);
    const file = new File(['%PDF'], 'marche.pdf', { type: 'application/pdf' });

    await choose(file);
    expect(element.textContent).toContain('marche.pdf');
    await select('#instrument', 'trompette-ut');
    await select('#target', 'trompette-sib');
    await submit();

    expect(jobs.submit).toHaveBeenCalledWith(
      file,
      expect.objectContaining({
        instrument: 'trompette-ut',
        targetInstrument: 'trompette-sib',
        notifyByEmail: true,
      }),
    );
    await vi.waitFor(() => expect(router.url).toBe('/depots/nouveau'));
  });

  it('propose un courriel de fin de traitement, que le membre peut refuser', async () => {
    const { fixture, element, choose, submit } = await open();
    const notify = element.querySelector<HTMLInputElement>('input[name=notifyByEmail]')!;
    expect(notify.closest('label')!.textContent).toContain('Me prévenir par courriel');
    await vi.waitFor(() => expect(notify.checked).toBe(true));

    notify.click();
    await fixture.whenStable();
    await choose(new File(['%PDF'], 'marche.pdf'));
    await submit();

    expect(jobs.submit).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ notifyByEmail: false }),
    );
  });

  it('en essai sans compte, dépose sans session puis ouvre le lien secret', async () => {
    const { element, choose, submit } = await open(true);
    const router = TestBed.inject(Router);
    expect(element.querySelector('h1')!.textContent).toContain('Essayer sans compte');
    expect(element.textContent).toContain('24 h');
    expect(element.textContent).toContain("le droit d'utiliser");
    expect(element.querySelector('.j6n-breadcrumb')).toBeNull();
    expect(element.querySelector('input[name=notifyByEmail]')).toBeNull();

    const file = new File(['%PDF'], 'marche.pdf');
    await choose(file);
    await submit();

    expect(publicJobs.submit).toHaveBeenCalledWith(
      file,
      expect.objectContaining({ notifyByEmail: null }),
    );
    expect(jobs.submit).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(router.url).toBe('/essai/jeton'));
  });

  it('refuse un fichier HEIC avant envoi', async () => {
    const { element, choose } = await open();
    await choose(new File(['x'], 'photo.heic'));
    expect(element.textContent).toContain('exportez-les en JPEG');
    expect(element.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
  });

  it("affiche l'erreur de l'API", async () => {
    jobs.submit.mockRejectedValue(
      new HttpErrorResponse({
        status: 400,
        error: { detail: 'Saisie invalide.', errors: { title: 'trop long' } },
      }),
    );
    const { element, choose, submit } = await open();
    await choose(new File(['%PDF'], 'marche.pdf'));
    await submit();
    expect(element.textContent).toContain('Saisie invalide.');
    expect(element.textContent).toContain('trop long');
  });
});
