import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { part, piece } from '../../testing/fixtures';
import { AuthService } from '../core/auth.service';
import { CatalogueService } from '../core/catalogue.service';
import { SCORE_ENGINE } from '../shared/verovio';
import { PiecePage } from './piece.page';

describe('PiecePage', () => {
  const catalogue = {
    piece: vi.fn(),
    partPdfUrl: (id: string, orientation: string) =>
      `/api/parts/${id}/pdf?orientation=${orientation}`,
    partMusicXmlUrl: (id: string) => `/api/parts/${id}/musicxml`,
    partMusicXml: vi.fn(),
    deletePart: vi.fn(),
    allInstruments: vi.fn(),
  };

  beforeEach(() => {
    catalogue.allInstruments.mockResolvedValue([
      { key: 'clarinette-sib', name: 'Clarinette Sib', tonality: 'Sib', transposable: true },
      { key: 'trompette-sib', name: 'Trompette Sib', tonality: 'Sib', transposable: true },
    ]);
  });

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: CatalogueService, useValue: catalogue },
        { provide: AuthService, useValue: { isAdmin: signal(false) } },
        { provide: SCORE_ENGINE, useValue: () => new Promise(() => undefined) },
      ],
    });
    const fixture = TestBed.createComponent(PiecePage);
    fixture.componentRef.setInput('id', 'piece-1');
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('propose chaque partie en A5 vertical, en A5 horizontal et en MusicXML', async () => {
    catalogue.piece.mockResolvedValue(piece());
    const element = await open();

    expect(element.textContent).toContain('A5 vertical : 1 page · horizontal : 2 pages');
    const links = [...element.querySelectorAll<HTMLAnchorElement>('a[download]')].map((link) => ({
      text: link.textContent?.trim(),
      href: link.getAttribute('href'),
      file: link.getAttribute('download'),
    }));
    expect(links).toEqual([
      {
        text: 'PDF vertical',
        href: '/api/parts/part-1/pdf?orientation=portrait',
        file: 'Marche - Trompette Sib 2 (vertical).pdf',
      },
      {
        text: 'PDF horizontal',
        href: '/api/parts/part-1/pdf?orientation=landscape',
        file: 'Marche - Trompette Sib 2 (horizontal).pdf',
      },
      {
        text: 'MusicXML',
        href: '/api/parts/part-1/musicxml',
        file: 'Marche - Trompette Sib 2.musicxml',
      },
    ]);
  });

  it('range les parties par instrument, puis par voix', async () => {
    catalogue.piece.mockResolvedValue(
      piece({
        parts: [
          part({ id: 'cl1', instrument: 'clarinette-sib', pupitre: 1, label: 'Clarinette Sib 1' }),
          part({ id: 'cl2', instrument: 'clarinette-sib', pupitre: 2, label: 'Clarinette Sib 2' }),
          part({ id: 'tp1', instrument: 'trompette-sib', pupitre: 1, label: 'Trompette Sib 1' }),
        ],
      }),
    );
    const element = await open();

    const sections = [...element.querySelectorAll('section[aria-labelledby]')].map((section) => [
      section.querySelector('h2')!.textContent!.trim(),
      [...section.querySelectorAll('h3')].map((voice) => voice.textContent!.trim()),
    ]);
    expect(sections).toEqual([
      ['Clarinette Sib', ['1re voix', '2e voix']],
      ['Trompette Sib', ['1re voix']],
    ]);
    // le fichier garde le nom complet de la partie
    expect(element.querySelector('a[download]')!.getAttribute('download')).toBe(
      'Marche - Clarinette Sib 1 (vertical).pdf',
    );
  });

  it('mène au dépôt d’une partie pour ceux qui peuvent la modifier', async () => {
    catalogue.piece.mockResolvedValue(
      piece({ parts: [part({ jobId: 'job-1' }), part({ id: 'part-2', pupitre: 3 })] }),
    );
    const element = await open();
    const links = [...element.querySelectorAll('a')].filter(
      (link) => link.textContent?.trim() === 'Modifier',
    );
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/depots/job-1']);
  });

  it('accorde le nombre de pages de chaque sens', async () => {
    catalogue.piece.mockResolvedValue(
      piece({ parts: [part({ pageCounts: { portrait: 2, landscape: 1 } })] }),
    );
    const element = await open();
    expect(element.textContent).toContain('A5 vertical : 2 pages · horizontal : 1 page');
  });
});
