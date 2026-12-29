import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  Component,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { ASSOCIATION } from './core/association';
import { AuthService } from './core/auth.service';
import { OfflineService } from './core/offline.service';
import { AppearanceMenu } from './shared/appearance-menu';

/**
 * Gabarit commun : en-tête (navigation des membres, apparence), pied de page signé.
 *
 * Sous 960 px, design-j6n affiche la navigation en tiroir latéral : il se ferme par son bouton,
 * par Échap (le focus revient au bouton du menu), par un clic à côté ou en changeant de page.
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, AppearanceMenu],
  host: { '(document:keydown.escape)': 'closeMenu(true)' },
  template: `
    <a class="j6n-skiplink" href="#contenu">Aller au contenu</a>
    <header class="j6n-header">
      <a class="j6n-brand" routerLink="/" aria-label="Partitions, accueil">
        <img class="j6n-brand__logo" src="icons/icon-192.png" alt="" /> Partitions
      </a>
      @if (auth.member(); as member) {
        <button
          #toggle
          type="button"
          class="j6n-nav__toggle"
          [attr.aria-expanded]="menuOpen()"
          aria-controls="nav"
          (click)="toggleMenu()"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M4 7h16M4 12h16M4 17h16"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
          <span class="j6n-sr-only">Menu</span>
        </button>
        @if (menuOpen()) {
          <div class="nav-backdrop" aria-hidden="true" (click)="closeMenu()"></div>
        }
        <nav
          #nav
          id="nav"
          class="j6n-nav"
          [class.is-open]="menuOpen()"
          aria-label="Navigation principale"
          (focusout)="focusLeft($event)"
        >
          <button type="button" class="nav-close" (click)="closeMenu(true)">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
            <span class="j6n-sr-only">Fermer le menu</span>
          </button>
          <a
            class="j6n-nav__link"
            routerLink="/catalogue"
            routerLinkActive="is-active"
            ariaCurrentWhenActive="page"
            >Catalogue</a
          >
          <a
            class="j6n-nav__link"
            routerLink="/programmes"
            routerLinkActive="is-active"
            ariaCurrentWhenActive="page"
            >Programmes</a
          >
          <a
            class="j6n-nav__link"
            routerLink="/depots"
            routerLinkActive="is-active"
            ariaCurrentWhenActive="page"
            >Dépôts</a
          >
          @if (offline.items().length) {
            <a
              class="j6n-nav__link"
              routerLink="/hors-ligne"
              routerLinkActive="is-active"
              ariaCurrentWhenActive="page"
              >Hors ligne</a
            >
          }
          @if (auth.isAdmin()) {
            <a
              class="j6n-nav__link"
              routerLink="/admin"
              routerLinkActive="is-active"
              ariaCurrentWhenActive="page"
              >Administration</a
            >
          }
          <div class="nav-member">
            <a
              class="nav-member__name j6n-link"
              routerLink="/profil"
              routerLinkActive="is-active"
              ariaCurrentWhenActive="page"
              ><span class="j6n-sr-only">Mon profil : </span>{{ member.displayName }}</a
            >
            <button type="button" class="j6n-btn j6n-btn--ghost j6n-btn--sm" (click)="logOut()">
              Déconnexion
            </button>
          </div>
        </nav>
      }
      <app-appearance-menu />
    </header>

    <main id="contenu" class="page" tabindex="-1">
      <router-outlet />
    </main>

    <footer class="j6n-footer site-footer">
      <div class="j6n-container j6n-footer__bottom">
        <span>Partitions A5 pour les lyres de {{ association }} · usage interne</span>
        <a class="j6n-link" href="https://me.byj6n.fr" rel="author">Réalisé par J. Dudek</a>
      </div>
    </footer>
  `,
})
export class App {
  protected readonly association = ASSOCIATION;
  protected readonly auth = inject(AuthService);
  protected readonly offline = inject(OfflineService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly toggle = viewChild<ElementRef<HTMLButtonElement>>('toggle');
  private readonly nav = viewChild<ElementRef<HTMLElement>>('nav');
  protected readonly menuOpen = signal(false);

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeMenu());
    // Menu ouvert : la page derrière ne défile plus.
    effect(() => this.document.body.classList.toggle('menu-open', this.menuOpen()));
  }

  protected toggleMenu(): void {
    this.menuOpen.update((open) => !open);
    if (this.menuOpen()) {
      // premier lien du tiroir, une fois affiché
      afterNextRender(
        () => {
          if (this.menuOpen()) {
            this.document.querySelector<HTMLElement>('#nav .j6n-nav__link')?.focus();
          }
        },
        { injector: this.injector },
      );
    }
  }

  /** Tab hors du tiroir ouvert le referme, comme un clic à côté. */
  protected focusLeft(event: FocusEvent): void {
    const target = event.relatedTarget as Node | null;
    const nav = this.nav()?.nativeElement;
    if (target && nav && !nav.contains(target) && target !== this.toggle()?.nativeElement) {
      this.closeMenu();
    }
  }

  protected closeMenu(restoreFocus = false): void {
    if (!this.menuOpen()) {
      return;
    }
    this.menuOpen.set(false);
    if (restoreFocus) {
      this.toggle()?.nativeElement.focus();
    }
  }

  protected async logOut(): Promise<void> {
    this.closeMenu();
    try {
      await this.auth.logOut();
    } finally {
      await this.router.navigateByUrl('/connexion');
    }
  }
}
