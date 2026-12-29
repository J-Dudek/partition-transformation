import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProgrammeSummary } from '../core/api.models';
import { dayLabel, piecesLabel } from '../core/labels';
import { errorMessage } from '../core/problem';
import { ProgrammesService } from '../core/programmes.service';

/** Programmes de concert de l'orchestre. */
@Component({
  selector: 'app-programmes-page',
  imports: [RouterLink],
  template: `
    <section class="j6n-container j6n-stack j6n-gap-5">
      <header class="page-head">
        <div class="j6n-stack j6n-gap-2">
          <p class="j6n-eyebrow">Programmes</p>
          <h1>Programmes de concert</h1>
          <p class="j6n-muted">
            Les morceaux d’un concert dans l’ordre, et toutes vos parties en un seul PDF.
          </p>
        </div>
        <a class="j6n-btn" routerLink="/programmes/nouveau">Nouveau programme</a>
      </header>

      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      } @else {
        @if (programmes(); as programmes) {
          <ul class="card-grid" role="list">
            @for (programme of programmes; track programme.id) {
              <li>
                <article class="j6n-card j6n-card--interactive">
                  <h2 class="j6n-card__title">
                    <a class="j6n-card__link" [routerLink]="['/programmes', programme.id]">{{
                      programme.name
                    }}</a>
                  </h2>
                  @if (programme.date) {
                    <p class="j6n-card__meta">{{ dayLabel(programme.date) }}</p>
                  }
                  <span class="j6n-badge j6n-badge--pine">{{
                    piecesLabel(programme.pieceCount)
                  }}</span>
                </article>
              </li>
            } @empty {
              <li class="j6n-empty">
                <p class="j6n-empty__title">Aucun programme pour l’instant.</p>
                <p class="j6n-empty__text">Créez celui du prochain concert.</p>
              </li>
            }
          </ul>
        } @else {
          <div class="j6n-skeleton" style="height: 6rem" aria-label="Chargement"></div>
        }
      }
    </section>
  `,
  styles: `
    .j6n-empty {
      grid-column: 1 / -1;
    }
  `,
})
export class ProgrammesPage implements OnInit {
  private readonly service = inject(ProgrammesService);

  protected readonly programmes = signal<ProgrammeSummary[] | null>(null);
  protected readonly error = signal('');
  protected readonly dayLabel = dayLabel;
  protected readonly piecesLabel = piecesLabel;

  ngOnInit(): void {
    this.service.list().then(
      (programmes) => this.programmes.set(programmes),
      (error: unknown) => this.error.set(errorMessage(error)),
    );
  }
}
