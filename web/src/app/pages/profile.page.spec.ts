import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { INSTRUMENTS, MUSICIAN } from '../../testing/fixtures';
import { Member } from '../core/api.models';
import { AuthService } from '../core/auth.service';
import { CatalogueService } from '../core/catalogue.service';
import { ProfilePage } from './profile.page';

describe('ProfilePage', () => {
  const auth = { member: signal<Member | null>(null), chooseInstrument: vi.fn() };

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        {
          provide: CatalogueService,
          useValue: { allInstruments: () => Promise.resolve(INSTRUMENTS) },
        },
      ],
    });
    const fixture = TestBed.createComponent(ProfilePage);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const save = async () => {
      element.querySelector('form')!.dispatchEvent(new Event('submit'));
      await fixture.whenStable();
    };
    return { fixture, element, save };
  }

  beforeEach(() => {
    auth.member.set({ ...MUSICIAN, instrument: 'trompette-sib', pupitre: 2 });
    auth.chooseInstrument.mockReset().mockResolvedValue(undefined);
  });

  it('enregistre l’instrument et la voix du membre', async () => {
    const { fixture, element, save } = await open();
    const instrument = element.querySelector<HTMLSelectElement>('#instrument')!;
    expect(instrument.value).toBe('trompette-sib');

    instrument.value = 'cor-fa';
    instrument.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    await save();

    expect(auth.chooseInstrument).toHaveBeenCalledWith('cor-fa', 2);
    expect(element.querySelector('[role=status]')?.textContent).toContain('C’est enregistré');
  });

  it('signale un échec', async () => {
    auth.chooseInstrument.mockRejectedValue(new Error('panne'));
    const { element, save } = await open();
    await save();
    expect(element.querySelector('[role=alert]')).not.toBeNull();
    expect(element.querySelector('[role=status]')).toBeNull();
  });
});
