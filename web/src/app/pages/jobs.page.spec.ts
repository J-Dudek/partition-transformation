import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { job, result } from '../../testing/fixtures';
import { AuthService } from '../core/auth.service';
import { JobsService } from '../core/jobs.service';
import { POLL_INTERVAL } from '../core/poller';
import { JobsPage } from './jobs.page';

describe('JobsPage', () => {
  const service = { list: vi.fn(), delete: vi.fn() };

  async function open({ admin = false } = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: JobsService, useValue: service },
        { provide: AuthService, useValue: { isAdmin: signal(admin) } },
        { provide: POLL_INTERVAL, useValue: 5 },
      ],
    });
    const fixture = TestBed.createComponent(JobsPage);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    service.list.mockReset();
    service.delete.mockReset().mockResolvedValue(null);
  });

  function buttons(element: HTMLElement, text: string): HTMLButtonElement[] {
    return [...element.querySelectorAll('button')].filter((b) => b.textContent?.trim() === text);
  }

  it('invite à déposer quand il n’y a rien', async () => {
    service.list.mockResolvedValue([]);
    const { element } = await open();
    expect(element.textContent).toContain("Aucun dépôt pour l'instant.");
  });

  it('nomme chaque dépôt et son état, et se rafraîchit tant qu’un traitement tourne', async () => {
    service.list
      .mockResolvedValueOnce([job({ status: 'RUNNING' })])
      .mockResolvedValue([
        job({ status: 'SUCCEEDED', result: result({ needsReview: true }), partId: null }),
      ]);
    const { fixture, element } = await open();
    expect(element.textContent).toContain('marche.pdf');
    expect(element.textContent).toContain('En traitement');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('À vérifier');
    });
    expect(element.textContent).toContain('Marche');
    expect(element.textContent).toContain('Trompette Sib 2');
  });

  it('montre à un administrateur tous les dépôts, avec leur auteur', async () => {
    service.list.mockResolvedValue([
      job({ id: 'a', submitterName: 'Léa – clarinette' }),
      job({ id: 'b', submitterName: 'Karim – soubassophone' }),
    ]);
    const { element } = await open({ admin: true });

    expect(element.querySelector('h1')?.textContent).toContain('Tous les dépôts');
    const authors = [...element.querySelectorAll('td[data-label="Par"]')].map((cell) =>
      cell.textContent?.trim(),
    );
    expect(authors).toEqual(['Léa – clarinette', 'Karim – soubassophone']);
  });

  it('ne répète pas son nom à un musicien', async () => {
    service.list.mockResolvedValue([job()]);
    const { element } = await open();

    expect(element.querySelector('h1')?.textContent).toContain('Mes dépôts');
    expect(element.querySelector('td[data-label="Par"]')).toBeNull();
  });

  it('supprime un dépôt après confirmation et met la liste à jour', async () => {
    service.list
      .mockResolvedValueOnce([
        job({ id: 'a', status: 'FAILED' }),
        job({ id: 'b', status: 'FAILED' }),
      ])
      .mockResolvedValue([job({ id: 'b', status: 'FAILED' })]);
    const { fixture, element } = await open();

    buttons(element, 'Supprimer')[0].click();
    await fixture.whenStable();
    buttons(element, 'Confirmer la suppression')[0].click();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelectorAll('tbody tr')).toHaveLength(1);
    });
    expect(service.delete).toHaveBeenCalledWith('a');
  });

  it('ne propose pas de supprimer un dépôt en traitement ou publié', async () => {
    service.list.mockResolvedValue([
      job({ id: 'a', status: 'SUCCEEDED', result: result(), partId: 'part-1' }),
      job({ id: 'b', status: 'RUNNING' }),
    ]);
    const { element } = await open();
    expect(buttons(element, 'Supprimer')).toHaveLength(0);
  });

  it('explique un refus de suppression', async () => {
    service.list.mockResolvedValue([job({ status: 'PENDING' })]);
    service.delete.mockRejectedValue(new Error('Cette partition est en cours de traitement.'));
    const { fixture, element } = await open();

    buttons(element, 'Supprimer')[0].click();
    await fixture.whenStable();
    buttons(element, 'Confirmer la suppression')[0].click();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('[role=alert]')).not.toBeNull();
    });
  });
});
