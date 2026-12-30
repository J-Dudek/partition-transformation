import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { INSTRUMENTS, MUSICIAN, part, programme } from '../../testing/fixtures';
import { Member } from '../core/api.models';
import { AuthService } from '../core/auth.service';
import { CatalogueService } from '../core/catalogue.service';
import { ProgrammesService } from '../core/programmes.service';
import { ProgrammePage } from './programme.page';

describe('ProgrammePage', () => {
  const member = signal<Member | null>(null);
  const programmes = {
    get: vi.fn(),
    delete: vi.fn(),
    pdfUrl: (id: string, instrument: string, pupitre: number | null, orientation: string) =>
      `/pdf/${id}/${instrument}/${pupitre}/${orientation}`,
  };

  beforeEach(() => {
    member.set({ ...MUSICIAN, instrument: 'trompette-sib', pupitre: 2 });
    programmes.get.mockReset().mockResolvedValue(programme());
    programmes.delete.mockReset().mockResolvedValue(undefined);
  });

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: AuthService, useValue: { member } },
        { provide: ProgrammesService, useValue: programmes },
        {
          provide: CatalogueService,
          useValue: { allInstruments: () => Promise.resolve(INSTRUMENTS) },
        },
      ],
    });
    const fixture = TestBed.createComponent(ProgrammePage);
    fixture.componentRef.setInput('id', 'programme-1');
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('propose en un PDF toutes les parties de l’instrument du profil', async () => {
    const { element } = await open();

    expect(programmes.get).toHaveBeenCalledExactlyOnceWith('programme-1', 'trompette-sib', 2);
    expect(element.textContent).toContain('lundi 21 juin 2027');
    const links = [...element.querySelectorAll('a[download]')].map((link) => [
      link.getAttribute('href'),
      link.getAttribute('download'),
    ]);
    expect(links).toEqual([
      [
        '/pdf/programme-1/trompette-sib/2/portrait',
        'Fête de la musique - Trompette Sib 2 (vertical).pdf',
      ],
      [
        '/pdf/programme-1/trompette-sib/2/landscape',
        'Fête de la musique - Trompette Sib 2 (horizontal).pdf',
      ],
    ]);
    expect(element.textContent).toMatch(/1 morceau sur\s+2/);
    const pieces = [...element.querySelectorAll('.pieces > li')].map((row) =>
      row.querySelector('.j6n-badge')!.textContent!.trim(),
    );
    expect(pieces).toEqual(['Trompette Sib 2', 'Pas de partie']);
  });

  it('additionne les pages des parties', async () => {
    const [first] = programme().pieces;
    programmes.get.mockResolvedValue(
      programme({
        pieces: [first, { ...first, id: 'piece-3', part: part({ id: 'part-3' }) }],
      }),
    );
    const { element } = await open();
    const downloads = element.querySelector('.downloads')!.textContent;
    expect(downloads).toContain('2 pages');
    expect(downloads).toContain('4 pages');
  });

  it('relit les parties quand le musicien change d’instrument', async () => {
    member.set(MUSICIAN);
    const { fixture, element } = await open();
    expect(element.querySelector('a[download]')).toBeNull();
    expect(element.textContent).not.toContain('Pas de partie');

    const select = element.querySelector<HTMLSelectElement>('#instrument')!;
    select.value = 'cor-fa';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(programmes.get).toHaveBeenLastCalledWith('programme-1', 'cor-fa', null);
    expect(element.querySelector('a[download]')!.getAttribute('download')).toBe(
      'Fête de la musique - Cor Fa (vertical).pdf',
    );
  });

  it('se modifie et se supprime si on en a le droit', async () => {
    const { fixture, element } = await open();
    expect(element.querySelector('a[href="/programmes/programme-1/modifier"]')).not.toBeNull();
    const click = async (text: string) => {
      [...element.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === text)!
        .click();
      await fixture.whenStable();
    };
    await click('Supprimer');
    await click('Confirmer la suppression');
    expect(programmes.delete).toHaveBeenCalledWith('programme-1');
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/programmes'));
  });

  it('se lit seulement, sinon', async () => {
    programmes.get.mockResolvedValue(programme({ editable: false }));
    const { element } = await open();
    expect(element.textContent).not.toContain('Modifier');
    expect(element.textContent).not.toContain('Supprimer');
  });

  it('signale un programme disparu', async () => {
    programmes.get.mockRejectedValue(new Error('absent'));
    const { element } = await open();
    expect(element.querySelector('[role=alert]')).not.toBeNull();
  });
});
