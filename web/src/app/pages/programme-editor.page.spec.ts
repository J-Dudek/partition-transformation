import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { programme } from '../../testing/fixtures';
import { CatalogueService } from '../core/catalogue.service';
import { ProgrammesService } from '../core/programmes.service';
import { ProgrammeEditorPage } from './programme-editor.page';

describe('ProgrammeEditorPage', () => {
  const programmes = { get: vi.fn(), create: vi.fn(), update: vi.fn() };
  const summary = (id: string, title: string, composer: string | null = null) => ({
    id,
    title,
    composer,
    arranger: null,
    partCount: 1,
  });

  beforeEach(() => {
    programmes.get.mockReset().mockResolvedValue(programme());
    programmes.create.mockReset().mockResolvedValue(programme({ id: 'nouveau-1' }));
    programmes.update.mockReset().mockResolvedValue(programme());
  });

  async function open(id?: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: ProgrammesService, useValue: programmes },
        {
          provide: CatalogueService,
          useValue: {
            search: () =>
              Promise.resolve([
                summary('piece-1', 'Marche'),
                summary('piece-2', 'Valse'),
                summary('piece-3', 'Été indien', 'Dvořák'),
              ]),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(ProgrammeEditorPage);
    fixture.componentRef.setInput('id', id);
    document.body.append(fixture.nativeElement);
    const element = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => expect(element.querySelector('form')).not.toBeNull());
    const click = async (label: string) => {
      element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
      await fixture.whenStable();
    };
    const type = async (selector: string, value: string) => {
      const field = element.querySelector<HTMLInputElement>(selector)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    const save = async () => {
      element.querySelector('form')!.dispatchEvent(new Event('submit'));
      await fixture.whenStable();
    };
    const titles = (list: string) =>
      [...element.querySelectorAll(`${list} .title`)].map((title) => title.textContent!.trim());
    return { element, click, type, save, titles };
  }

  it('crée un programme avec ses morceaux dans l’ordre choisi', async () => {
    const { click, type, save, titles } = await open();
    await type('#name', ' Carnaval ');
    await type('#date', '2027-02-10');
    await click('Ajouter Marche');
    await click('Ajouter Valse');
    await click('Monter Valse');
    expect(titles('ol.rows')).toEqual(['Valse', 'Marche']);
    await save();

    expect(programmes.create).toHaveBeenCalledWith({
      name: 'Carnaval',
      date: '2027-02-10',
      pieceIds: ['piece-2', 'piece-1'],
    });
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/programmes/nouveau-1'));
  });

  it('reprend un programme pour le modifier', async () => {
    const { element, click, save, titles } = await open('programme-1');
    expect(element.querySelector<HTMLInputElement>('#name')!.value).toBe('Fête de la musique');
    expect(titles('ol.rows')).toEqual(['Marche', 'Valse']);

    await click('Retirer Marche');
    await save();
    expect(programmes.update).toHaveBeenCalledWith('programme-1', {
      name: 'Fête de la musique',
      date: '2027-06-21',
      pieceIds: ['piece-2'],
    });
  });

  it('filtre le catalogue sans accents et sans les morceaux déjà choisis', async () => {
    const { type, titles } = await open('programme-1');
    expect(titles('.catalogue')).toHaveLength(1);
    await type('#filter', 'dvorak ete');
    expect(titles('.catalogue')[0]).toContain('Été indien');
    await type('#filter', 'marche');
    expect(titles('.catalogue')).toEqual([]);
  });

  it('garde le focus sur le morceau déplacé', async () => {
    const { click } = await open('programme-1');
    await click('Descendre Marche');
    // en bas de la liste, seul « Monter » reste possible
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Monter Marche');
  });

  it('n’enregistre pas sans nom, et signale un refus', async () => {
    const { element, type, save } = await open();
    await save();
    expect(programmes.create).not.toHaveBeenCalled();

    programmes.create.mockRejectedValue(new Error('refus'));
    await type('#name', 'Carnaval');
    await save();
    expect(element.querySelector('[role=alert]')).not.toBeNull();
  });
});
