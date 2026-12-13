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
    partMusicXml: vi.fn(),
    deletePart: vi.fn(),
  };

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

  it('propose chaque partie en A5 vertical et en A5 horizontal', async () => {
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
    ]);
  });

  it('accorde le nombre de pages de chaque sens', async () => {
    catalogue.piece.mockResolvedValue(
      piece({ parts: [part({ pageCounts: { portrait: 2, landscape: 1 } })] }),
    );
    const element = await open();
    expect(element.textContent).toContain('A5 vertical : 2 pages · horizontal : 1 page');
  });
});
