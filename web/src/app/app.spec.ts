import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ADMIN, MUSICIAN } from '../testing/fixtures';
import { App } from './app';
import { Member } from './core/api.models';
import { AuthService } from './core/auth.service';

describe('App', () => {
  const member = signal<Member | null>(null);
  const auth = {
    member,
    isAdmin: computed(() => member()?.role === 'ADMIN'),
    logOut: vi.fn(async () => member.set(null)),
  };

  async function render() {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: AuthService, useValue: auth },
      ],
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => member.set(null));

  it('signe le pied de page avec un lien vers me.byj6n.fr', async () => {
    const { element } = await render();
    const link = element.querySelector<HTMLAnchorElement>('footer a[href="https://me.byj6n.fr"]');
    expect(link).not.toBeNull();
  });

  it("porte le logo dans l'en-tête, lien vers l'accueil", async () => {
    const { element } = await render();
    const brand = element.querySelector<HTMLAnchorElement>('header a.j6n-brand')!;
    expect(brand.getAttribute('href')).toBe('/');
    expect(brand.querySelector('img')?.getAttribute('src')).toBe('icons/icon-192.png');
  });

  it("propose l'apparence aux visiteurs comme aux membres", async () => {
    const { fixture, element } = await render();
    const appearance = () => element.querySelector('header app-appearance-menu button');
    expect(appearance()?.textContent?.trim()).toBe('Apparence');
    member.set(MUSICIAN);
    await fixture.whenStable();
    expect(appearance()?.textContent?.trim()).toBe('Apparence');
  });

  it('cache la navigation aux visiteurs', async () => {
    const { element } = await render();
    expect(element.querySelector('nav')).toBeNull();
  });

  it("n'affiche l'administration qu'aux administrateurs", async () => {
    member.set(MUSICIAN);
    const { fixture, element } = await render();
    expect(element.textContent).not.toContain('Administration');
    member.set(ADMIN);
    await fixture.whenStable();
    expect(element.textContent).toContain('Administration');
  });

  it('déconnecte et revient à la connexion', async () => {
    member.set(MUSICIAN);
    const { fixture, element } = await render();
    const router = TestBed.inject(Router);
    [...element.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Déconnexion'))!
      .click();
    await fixture.whenStable();
    expect(auth.logOut).toHaveBeenCalled();
    await vi.waitFor(() => expect(router.url).toBe('/connexion'));
  });

  describe('menu mobile', () => {
    async function openMenu() {
      member.set(MUSICIAN);
      const rendered = await render();
      const toggle = rendered.element.querySelector<HTMLButtonElement>('.j6n-nav__toggle')!;
      toggle.click();
      await rendered.fixture.whenStable();
      return { ...rendered, toggle };
    }

    it("s'ouvre et se ferme par son bouton", async () => {
      const { fixture, element, toggle } = await openMenu();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(element.querySelector('#nav')!.classList).toContain('is-open');
      expect(document.body.classList).toContain('menu-open');

      element.querySelector<HTMLButtonElement>('.nav-close')!.click();
      await fixture.whenStable();
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(document.body.classList).not.toContain('menu-open');
      expect(document.activeElement).toBe(toggle);
    });

    it('se ferme avec Échap et rend le focus au bouton', async () => {
      const { fixture, element, toggle } = await openMenu();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await fixture.whenStable();
      expect(element.querySelector('#nav')!.classList).not.toContain('is-open');
      expect(document.activeElement).toBe(toggle);
    });

    it('se ferme par un clic à côté', async () => {
      const { fixture, element } = await openMenu();
      element.querySelector<HTMLElement>('.nav-backdrop')!.click();
      await fixture.whenStable();
      expect(element.querySelector('.nav-backdrop')).toBeNull();
    });

    it('se ferme quand le focus quitte le tiroir', async () => {
      const { fixture, element } = await openMenu();
      const outside = element.querySelector<HTMLElement>('.j6n-skiplink')!;
      element
        .querySelector('#nav')!
        .dispatchEvent(new FocusEvent('focusout', { relatedTarget: outside, bubbles: true }));
      await fixture.whenStable();
      expect(element.querySelector('#nav')!.classList).not.toContain('is-open');
    });

    it('se ferme en changeant de page', async () => {
      const { fixture, element } = await openMenu();
      await TestBed.inject(Router).navigateByUrl('/depots');
      await fixture.whenStable();
      expect(element.querySelector('#nav')!.classList).not.toContain('is-open');
    });
  });
});
