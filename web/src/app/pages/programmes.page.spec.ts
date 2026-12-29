import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ProgrammesService } from '../core/programmes.service';
import { ProgrammesPage } from './programmes.page';

describe('ProgrammesPage', () => {
  async function open(list: () => Promise<unknown>) {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ProgrammesService, useValue: { list } }],
    });
    const fixture = TestBed.createComponent(ProgrammesPage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('montre chaque programme, sa date et son nombre de morceaux', async () => {
    const element = await open(() =>
      Promise.resolve([{ id: 'p1', name: 'Carnaval', date: '2027-02-10', pieceCount: 3 }]),
    );
    expect(element.querySelector('a[href="/programmes/p1"]')!.textContent).toBe('Carnaval');
    expect(element.textContent).toContain('mercredi 10 février 2027');
    expect(element.textContent).toContain('3 morceaux');
  });

  it('invite à créer le premier', async () => {
    const element = await open(() => Promise.resolve([]));
    expect(element.textContent).toContain('Aucun programme');
    expect(element.querySelector('a[href="/programmes/nouveau"]')).not.toBeNull();
  });

  it('signale un échec', async () => {
    const element = await open(() => Promise.reject(new Error('panne')));
    expect(element.querySelector('[role=alert]')).not.toBeNull();
  });
});
