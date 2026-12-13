import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { MUSICIAN } from '../../testing/fixtures';
import { AuthService } from '../core/auth.service';
import { LoginPage } from './login.page';

describe('LoginPage', () => {
  const auth = { requestMagicLink: vi.fn(), logIn: vi.fn() };

  async function open(url: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'connexion', component: LoginPage },
          { path: '**', children: [] },
        ]),
        { provide: AuthService, useValue: auth },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(LoginPage);
    await fixture.whenStable();
    return { fixture, router, element: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    auth.requestMagicLink.mockReset().mockResolvedValue(null);
    auth.logIn.mockReset().mockResolvedValue(MUSICIAN);
  });

  it('envoie le lien et confirme sans dire si l’adresse existe', async () => {
    const { fixture, element } = await open('/connexion');
    const input = element.querySelector<HTMLInputElement>('#email')!;
    input.value = 'lea@fanfare.test';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(auth.requestMagicLink).toHaveBeenCalledWith('lea@fanfare.test');
    expect(element.textContent).toContain('Si lea@fanfare.test appartient à un membre');
  });

  it('propose un essai sans compte à qui n’est pas membre', async () => {
    const { element } = await open('/connexion');
    expect(element.querySelector('a[href="/essai"]')?.textContent).toContain('essayez sans compte');
  });

  it('consomme le jeton du lien puis revient à la page demandée', async () => {
    const { router } = await open('/connexion?token=abc&retour=%2Fdepots');
    await vi.waitFor(() => expect(router.url).toBe('/depots'));
    expect(auth.logIn).toHaveBeenCalledWith('abc');
  });

  it('ne suit pas un retour vers un autre site', async () => {
    const { router } = await open('/connexion?token=abc&retour=https:%2F%2Fpirate.example');
    await vi.waitFor(() => expect(router.url).toBe('/catalogue'));
  });

  it('explique un lien expiré', async () => {
    auth.logIn.mockRejectedValue(
      new HttpErrorResponse({
        status: 401,
        error: { detail: 'Ce lien a expiré ou a déjà servi.' },
      }),
    );
    const { fixture, element } = await open('/connexion?token=vieux');
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Ce lien a expiré ou a déjà servi.');
    });
  });

  it('signale une session expirée', async () => {
    const { element } = await open('/connexion?expire=1');
    expect(element.textContent).toContain('Votre session a expiré');
  });
});
