import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { keepable } from '../../testing/offline';
import { AuthService } from '../core/auth.service';
import { Kept, OfflineService } from '../core/offline.service';
import { OfflinePage } from './offline.page';

describe('OfflinePage', () => {
  const unreachable = signal(false);
  const loggedIn = signal(false);
  const items = signal<Kept[]>([]);
  const auth = { unreachable, isLoggedIn: loggedIn, restore: vi.fn() };
  const offline = { items, refresh: vi.fn(), remove: vi.fn() };

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: AuthService, useValue: auth },
        { provide: OfflineService, useValue: offline },
      ],
    });
    const fixture = TestBed.createComponent(OfflinePage);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const click = async (text: string) => {
      [...element.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === text)!
        .click();
      await fixture.whenStable();
    };
    return { element, click };
  }

  beforeEach(() => {
    unreachable.set(true);
    loggedIn.set(false);
    items.set([{ ...keepable('p1'), keptAt: '2026-12-12T21:38:00Z' }]);
    vi.clearAllMocks();
  });

  it('ouvre sans réseau chaque partition gardée, dans les deux sens', async () => {
    const { element } = await open();
    expect(element.textContent).toContain('Le site ne répond pas');
    expect(element.querySelector('h2')!.textContent).toBe('Marche');
    expect([...element.querySelectorAll('li a')].map((link) => link.getAttribute('href'))).toEqual([
      '/p1/portrait',
      '/p1/landscape',
    ]);
    expect(offline.refresh).not.toHaveBeenCalled();
  });

  it('revient au catalogue quand le serveur répond de nouveau', async () => {
    const { click } = await open();
    await click('Réessayer');
    expect(TestBed.inject(Router).url).toBe('/');

    auth.restore.mockImplementation(async () => unreachable.set(false));
    await click('Réessayer');
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/catalogue'));
  });

  it('met les copies à jour pour un membre connecté', async () => {
    unreachable.set(false);
    loggedIn.set(true);
    const { element } = await open();
    expect(offline.refresh).toHaveBeenCalled();
    expect(element.textContent).not.toContain('Le site ne répond pas');
  });

  it('retire une partition de l’appareil', async () => {
    const { click } = await open();
    await click('Retirer');
    await click('Retirer de cet appareil');
    expect(offline.remove).toHaveBeenCalledWith('p1');
  });

  it('explique comment garder une partition', async () => {
    items.set([]);
    const { element } = await open();
    expect(element.textContent).toContain('« Garder hors ligne »');
  });
});
