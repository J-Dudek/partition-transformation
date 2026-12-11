import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { PieceSummary } from '../core/api.models';
import { ASSOCIATION } from '../core/association';
import { CatalogueService } from '../core/catalogue.service';
import { errorMessage } from '../core/problem';

/** Catalogue privé : morceaux publiés, recherche par titre ou compositeur. */
@Component({
  selector: 'app-catalogue-page',
  imports: [FormsModule, RouterLink],
  template: `
    <section class="j6n-container j6n-stack j6n-gap-5">
      <header class="page-head">
        <div class="j6n-stack j6n-gap-2">
          <p class="j6n-eyebrow">Catalogue</p>
          <h1>Partitions de {{ association }}</h1>
        </div>
        <a class="j6n-btn" routerLink="/depots/nouveau">Déposer une partition</a>
      </header>

      <form class="j6n-search" role="search" (ngSubmit)="search()">
        <label class="j6n-sr-only" for="q">Rechercher un morceau</label>
        <input
          id="q"
          name="q"
          class="j6n-input j6n-search__input"
          type="search"
          enterkeyhint="search"
          placeholder="Titre ou compositeur"
          autocomplete="off"
          [(ngModel)]="query"
        />
        <button type="submit" class="j6n-btn j6n-search__btn">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2" />
            <path
              d="M16 16l4.5 4.5"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
          <span class="search-label">Rechercher</span>
        </button>
      </form>

      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      } @else if (pieces() === null) {
        <div class="j6n-skeleton" style="height: 6rem" aria-label="Chargement"></div>
      } @else {
        <p class="j6n-muted" aria-live="polite">{{ countLabel() }}</p>
        @if (pieces()!.length === 0) {
          <div class="j6n-empty">
            <p class="j6n-empty__title">
              {{ searched() ? 'Aucun morceau ne correspond.' : 'Le catalogue est encore vide.' }}
            </p>
            <p class="j6n-empty__text">
              Déposez une partition : une fois vérifiée, publiez-la pour la partager.
            </p>
          </div>
        } @else {
          <ul class="card-grid" role="list">
            @for (piece of pieces(); track piece.id) {
              <li>
                <article class="j6n-card j6n-card--interactive">
                  <h2 class="j6n-card__title">
                    <a class="j6n-card__link" [routerLink]="['/catalogue', piece.id]">{{
                      piece.title
                    }}</a>
                  </h2>
                  @if (piece.composer || piece.arranger) {
                    <p class="j6n-card__meta">
                      {{ piece.composer }}
                      @if (piece.arranger) {
                        · arr. {{ piece.arranger }}
                      }
                    </p>
                  }
                  <span class="j6n-badge j6n-badge--pine">
                    {{ piece.partCount }} partie{{ piece.partCount > 1 ? 's' : '' }}
                  </span>
                </article>
              </li>
            }
          </ul>
        }
      }
    </section>
  `,
  styles: `
    .j6n-search__btn {
      gap: var(--j6n-space-2);
    }
    @media (max-width: 30rem) {
      .search-label {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
      }
    }
  `,
})
export class CataloguePage implements OnInit {
  protected readonly association = ASSOCIATION;
  private readonly catalogue = inject(CatalogueService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected query = '';
  protected readonly pieces = signal<PieceSummary[] | null>(null);
  protected readonly searched = signal(false);
  protected readonly error = signal('');

  ngOnInit(): void {
    this.query = this.route.snapshot.queryParamMap.get('q') ?? '';
    void this.load();
  }

  protected search(): void {
    void this.router.navigate([], {
      queryParams: { q: this.query.trim() || null },
      replaceUrl: true,
    });
    void this.load();
  }

  protected countLabel(): string {
    const count = this.pieces()?.length ?? 0;
    return count <= 1 ? `${count} morceau` : `${count} morceaux`;
  }

  private async load(): Promise<void> {
    this.error.set('');
    this.pieces.set(null);
    try {
      this.pieces.set(await this.catalogue.search(this.query));
      this.searched.set(this.query.trim() !== '');
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}
