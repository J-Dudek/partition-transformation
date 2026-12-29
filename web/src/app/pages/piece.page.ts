import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Orientation, ORIENTATIONS, Part, Piece } from '../core/api.models';
import { AuthService } from '../core/auth.service';
import { CatalogueService } from '../core/catalogue.service';
import {
  dateLabel,
  musicXmlFileName,
  orientationLabel,
  pagesLabel,
  pdfFileName,
} from '../core/labels';
import { partGroups, voiceLabel } from '../core/part-groups';
import { errorMessage } from '../core/problem';
import { ConfirmButton } from '../shared/confirm-button';
import { ScorePreview } from '../shared/score-preview';
import { SharePdf } from '../shared/share-pdf';

/**
 * Un morceau et ses parties, rangées par instrument (des aigus aux percussions) puis par voix :
 * téléchargement du PDF A5 vertical ou horizontal et du MusicXML, aperçu, modification (membre qui
 * l'a déposée, administrateur), retrait (administrateur).
 */
@Component({
  selector: 'app-piece-page',
  imports: [ConfirmButton, RouterLink, ScorePreview, SharePdf],
  template: `
    <section class="j6n-container j6n-stack j6n-gap-5">
      <nav class="j6n-breadcrumb" aria-label="Fil d'Ariane">
        <ol>
          <li><a routerLink="/catalogue">Catalogue</a></li>
          <li aria-current="page">{{ piece()?.title ?? '…' }}</li>
        </ol>
      </nav>

      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      }

      @if (piece(); as piece) {
        <header class="j6n-stack j6n-gap-2">
          <h1>{{ piece.title }}</h1>
          @if (piece.composer || piece.arranger) {
            <p class="j6n-muted">
              {{ piece.composer }}
              @if (piece.arranger) {
                · arrangement {{ piece.arranger }}
              }
            </p>
          }
        </header>

        @if (piece.parts.length === 0) {
          <p class="j6n-muted">Ce morceau n'a plus de partie.</p>
        } @else {
          @for (group of groups(); track group.instrument) {
            <section class="j6n-card instrument" [attr.aria-labelledby]="'instrument-' + $index">
              <h2 class="j6n-card__title" [id]="'instrument-' + $index">{{ group.name }}</h2>
              <ul class="plain-list voices" role="list">
                @for (part of group.parts; track part.id) {
                  <li class="part-row">
                    <div class="j6n-stack j6n-gap-1">
                      <h3 class="voice">{{ voiceLabel(part) }}</h3>
                      <p class="j6n-card__meta">
                        {{ formats(part) }} · publiée le {{ date(part.createdAt) }}
                      </p>
                    </div>
                    <div class="j6n-row j6n-gap-2 actions">
                      @for (orientation of orientations; track orientation) {
                        <a
                          class="j6n-btn j6n-btn--sm"
                          [href]="pdfUrl(part, orientation)"
                          [attr.download]="fileName(piece, part, orientation)"
                          >PDF {{ orientationLabel(orientation) }}</a
                        >
                        <app-share-pdf
                          small
                          [url]="pdfUrl(part, orientation)"
                          [fileName]="fileName(piece, part, orientation)"
                          [label]="'Partager le PDF ' + orientationLabel(orientation)"
                        />
                      }
                      <a
                        class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                        [href]="musicXmlUrl(part)"
                        [attr.download]="musicXmlFileName(piece.title, part.label)"
                        >MusicXML</a
                      >
                      <button
                        type="button"
                        class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                        [attr.aria-expanded]="previewed() === part.id"
                        (click)="togglePreview(part)"
                      >
                        {{ previewed() === part.id ? 'Masquer' : 'Aperçu' }}
                      </button>
                      @if (part.jobId) {
                        <a
                          class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                          [routerLink]="['/depots', part.jobId]"
                          >Modifier</a
                        >
                      }
                      @if (isAdmin()) {
                        <app-confirm-button
                          label="Retirer"
                          confirmLabel="Confirmer le retrait"
                          (confirmed)="remove(part)"
                        />
                      }
                    </div>
                    @if (previewed() === part.id) {
                      <div class="preview">
                        <app-score-preview [musicXml]="previewXml()" />
                      </div>
                    }
                  </li>
                }
              </ul>
            </section>
          }
        }
      } @else if (!error()) {
        <div class="j6n-skeleton" style="height: 8rem" aria-label="Chargement"></div>
      }
    </section>
  `,
  styles: `
    .instrument {
      display: grid;
      gap: var(--j6n-space-2);
    }
    .voices > li + li {
      border-block-start: 1px solid var(--j6n-border);
    }
    .voices > li:last-child {
      padding-block-end: 0;
    }
    .voice {
      margin: 0;
      font-size: var(--j6n-text-base);
      font-weight: 600;
    }
    .part-row {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: var(--j6n-space-3, 0.75rem);
      align-items: center;
      padding-block: var(--j6n-space-3);
    }
    .preview {
      grid-column: 1 / -1;
    }
    @media (max-width: 56rem) {
      .part-row {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class PiecePage implements OnInit {
  readonly id = input.required<string>();

  private readonly catalogue = inject(CatalogueService);
  private readonly auth = inject(AuthService);

  protected readonly piece = signal<Piece | null>(null);
  protected readonly error = signal('');
  protected readonly previewed = signal<string | null>(null);
  protected readonly previewXml = signal<string | null>(null);
  protected readonly isAdmin = this.auth.isAdmin;
  protected readonly date = dateLabel;
  protected readonly orientations = ORIENTATIONS;
  protected readonly orientationLabel = orientationLabel;
  protected readonly musicXmlFileName = musicXmlFileName;
  protected readonly voiceLabel = voiceLabel;
  /** Nom de chaque instrument du catalogue ; sans lui, celui de la partie. */
  private readonly names = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly groups = computed(() => partGroups(this.piece()?.parts ?? [], this.names()));

  ngOnInit(): void {
    void this.load();
    this.catalogue
      .allInstruments()
      .then((instruments) =>
        this.names.set(new Map(instruments.map(({ key, name }) => [key, name]))),
      )
      .catch(() => undefined);
  }

  protected pdfUrl(part: Part, orientation: Orientation): string {
    return this.catalogue.partPdfUrl(part.id, orientation);
  }

  protected musicXmlUrl(part: Part): string {
    return this.catalogue.partMusicXmlUrl(part.id);
  }

  protected fileName(piece: Piece, part: Part, orientation: Orientation): string {
    return pdfFileName(piece.title, part.label, orientation);
  }

  protected formats(part: Part): string {
    const { portrait, landscape } = part.pageCounts;
    return `A5 vertical : ${pagesLabel(portrait)} · horizontal : ${pagesLabel(landscape)}`;
  }

  protected async togglePreview(part: Part): Promise<void> {
    if (this.previewed() === part.id) {
      this.previewed.set(null);
      return;
    }
    this.previewed.set(part.id);
    this.previewXml.set(null);
    try {
      this.previewXml.set(await this.catalogue.partMusicXml(part.id));
    } catch (error) {
      this.error.set(errorMessage(error));
      this.previewed.set(null);
    }
  }

  protected async remove(part: Part): Promise<void> {
    try {
      await this.catalogue.deletePart(part.id);
      await this.load();
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  private async load(): Promise<void> {
    this.error.set('');
    try {
      this.piece.set(await this.catalogue.piece(this.id()));
    } catch (error) {
      this.piece.set(null);
      this.error.set(errorMessage(error));
    }
  }
}
