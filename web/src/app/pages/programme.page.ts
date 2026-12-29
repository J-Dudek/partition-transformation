import { Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Instrument, Orientation, ORIENTATIONS, Programme } from '../core/api.models';
import { AuthService } from '../core/auth.service';
import { CatalogueService } from '../core/catalogue.service';
import { dayLabel, orientationLabel, pagesLabel, pdfFileName } from '../core/labels';
import { Keepable } from '../core/offline.service';
import { errorMessage } from '../core/problem';
import { ProgrammesService } from '../core/programmes.service';
import { ConfirmButton } from '../shared/confirm-button';
import { InstrumentPicker } from '../shared/instrument-picker';
import { KeepOffline } from '../shared/keep-offline';
import { SharePdf } from '../shared/share-pdf';

/**
 * Un programme de concert : ses morceaux dans l'ordre et, pour l'instrument et la voix choisis (ceux
 * du profil au départ), toutes les parties en un seul PDF.
 */
@Component({
  selector: 'app-programme-page',
  imports: [ConfirmButton, InstrumentPicker, KeepOffline, RouterLink, SharePdf],
  template: `
    <section class="j6n-container j6n-stack j6n-gap-5">
      <nav class="j6n-breadcrumb" aria-label="Fil d'Ariane">
        <ol>
          <li><a routerLink="/programmes">Programmes</a></li>
          <li aria-current="page">{{ programme()?.name ?? '…' }}</li>
        </ol>
      </nav>

      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      }

      @if (programme(); as programme) {
        <header class="page-head">
          <div class="j6n-stack j6n-gap-2">
            @if (programme.date) {
              <p class="j6n-eyebrow">{{ dayLabel(programme.date) }}</p>
            }
            <h1>{{ programme.name }}</h1>
            @if (programme.authorName) {
              <p class="j6n-muted">Préparé par {{ programme.authorName }}</p>
            }
          </div>
          @if (programme.editable) {
            <div class="j6n-row j6n-gap-2 wrap">
              <a
                class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                [routerLink]="['/programmes', programme.id, 'modifier']"
                >Modifier</a
              >
              <app-confirm-button
                label="Supprimer"
                confirmLabel="Confirmer la suppression"
                (confirmed)="remove(programme)"
              />
            </div>
          }
        </header>

        <section class="j6n-card j6n-stack j6n-gap-4" aria-labelledby="mes-parties">
          <h2 class="j6n-card__title" id="mes-parties">Mes parties en un seul PDF</h2>
          <app-instrument-picker
            emptyLabel="Choisissez votre instrument"
            hint="Sans partie pour votre voix, la plus proche est choisie."
            [(instrument)]="instrument"
            [(pupitre)]="pupitre"
          />
          @if (instrument()) {
            @if (found()) {
              <div class="j6n-row j6n-gap-3 wrap downloads">
                @for (orientation of orientations; track orientation) {
                  <span class="j6n-row j6n-gap-2">
                    <a
                      class="j6n-btn"
                      [href]="pdfUrl(orientation)"
                      [attr.download]="fileName(programme, orientation)"
                      >PDF {{ orientationLabel(orientation) }}</a
                    >
                    <!-- recréé quand le PDF change : il garde celui qu'il a déjà chargé -->
                    @for (url of [pdfUrl(orientation)]; track url) {
                      <app-share-pdf
                        [url]="url"
                        [fileName]="fileName(programme, orientation)"
                        [label]="'Partager le PDF ' + orientationLabel(orientation)"
                      />
                    }
                    <span class="j6n-muted">{{ pagesLabel(pages(orientation)) }}</span>
                  </span>
                }
              </div>
              <div><app-keep-offline [item]="keepable(programme)" /></div>
              @if (found() < programme.pieces.length) {
                <p class="j6n-muted" role="status">
                  {{ found() }} morceau{{ found() > 1 ? 'x' : '' }} sur
                  {{ programme.pieces.length }} : les autres n’ont pas encore de partie pour cet
                  instrument.
                </p>
              }
            } @else if (programme.pieces.length) {
              <p class="j6n-muted" role="status">
                Aucun morceau de ce programme n’a encore de partie pour cet instrument.
              </p>
            }
          }
        </section>

        @if (programme.pieces.length) {
          <ol class="plain-list pieces">
            @for (piece of programme.pieces; track piece.id) {
              <li class="j6n-row j6n-gap-3">
                <span class="rank" aria-hidden="true">{{ $index + 1 }}</span>
                <span class="j6n-stack j6n-gap-1 piece">
                  <a class="j6n-link" [routerLink]="['/catalogue', piece.id]">{{ piece.title }}</a>
                  @if (piece.composer) {
                    <span class="j6n-card__meta">{{ piece.composer }}</span>
                  }
                </span>
                @if (piece.part; as part) {
                  <span class="j6n-badge j6n-badge--pine">{{ part.label }}</span>
                } @else if (instrument()) {
                  <span class="j6n-badge j6n-badge--warning">Pas de partie</span>
                }
              </li>
            }
          </ol>
        } @else {
          <p class="j6n-muted">Ce programme n’a pas encore de morceau.</p>
        }
      } @else if (!error()) {
        <div class="j6n-skeleton" style="height: 8rem" aria-label="Chargement"></div>
      }
    </section>
  `,
  styles: `
    .wrap {
      flex-wrap: wrap;
      align-items: center;
    }
    .downloads {
      column-gap: var(--j6n-space-5);
    }
    .pieces > li {
      align-items: center;
      padding-block: var(--j6n-space-3);
    }
    .pieces > li + li {
      border-block-start: 1px solid var(--j6n-border);
    }
    .rank {
      flex: none;
      min-width: 2ch;
      font-family: var(--j6n-font-mono), monospace;
      color: var(--j6n-text-muted);
      text-align: end;
    }
    .piece {
      flex: 1;
      min-width: 0;
      align-items: flex-start;
    }
  `,
})
export class ProgrammePage {
  readonly id = input.required<string>();

  private readonly programmes = inject(ProgrammesService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly programme = signal<Programme | null>(null);
  protected readonly error = signal('');
  protected readonly instrument = linkedSignal(() => this.auth.member()?.instrument ?? '');
  protected readonly pupitre = linkedSignal(() => this.auth.member()?.pupitre ?? null);
  private readonly instruments = signal<Instrument[]>([]);

  private readonly parts = computed(() =>
    (this.programme()?.pieces ?? []).flatMap(({ part }) => (part ? [part] : [])),
  );
  /** Morceaux qui ont une partie pour l'instrument choisi. */
  protected readonly found = computed(() => this.parts().length);
  /** « Trompette Sib 2 », comme dans le nom donné par l'API. */
  private readonly playerLabel = computed(() => {
    const name =
      this.instruments().find(({ key }) => key === this.instrument())?.name ?? this.instrument();
    return [name, this.pupitre()].filter(Boolean).join(' ');
  });

  protected readonly orientations = ORIENTATIONS;
  protected readonly orientationLabel = orientationLabel;
  protected readonly pagesLabel = pagesLabel;
  protected readonly dayLabel = dayLabel;

  constructor() {
    inject(CatalogueService)
      .allInstruments()
      .then((instruments) => this.instruments.set(instruments))
      .catch(() => undefined);
    effect((onCleanup) => {
      let outdated = false; // un autre instrument a été choisi avant la réponse
      onCleanup(() => (outdated = true));
      this.programmes.get(this.id(), this.instrument(), this.pupitre()).then(
        (programme) => {
          if (!outdated) {
            this.error.set('');
            this.programme.set(programme);
          }
        },
        (error: unknown) => {
          if (!outdated) {
            this.error.set(errorMessage(error));
          }
        },
      );
    });
  }

  protected pages(orientation: Orientation): number {
    return this.parts().reduce((total, part) => total + part.pageCounts[orientation], 0);
  }

  protected pdfUrl(orientation: Orientation): string {
    return this.programmes.pdfUrl(this.id(), this.instrument(), this.pupitre(), orientation);
  }

  protected fileName(programme: Programme, orientation: Orientation): string {
    return pdfFileName(programme.name, this.playerLabel(), orientation);
  }

  /** Le PDF de ce musicien dans les deux sens, à garder sur l'appareil. */
  protected keepable(programme: Programme): Keepable {
    return {
      id: `${programme.id}/${this.instrument()}/${this.pupitre() ?? ''}`,
      title: programme.name,
      label: this.playerLabel(),
      files: ORIENTATIONS.map((orientation) => ({
        orientation,
        url: this.pdfUrl(orientation),
        fileName: this.fileName(programme, orientation),
      })),
    };
  }

  protected async remove(programme: Programme): Promise<void> {
    try {
      await this.programmes.delete(programme.id);
      await this.router.navigateByUrl('/programmes');
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}
