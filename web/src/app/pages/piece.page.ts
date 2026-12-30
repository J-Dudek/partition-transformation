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
import { Keepable } from '../core/offline.service';
import { partGroups, voiceLabel } from '../core/part-groups';
import { errorMessage } from '../core/problem';
import { ConfirmButton } from '../shared/confirm-button';
import { KeepOffline } from '../shared/keep-offline';
import { ScorePreview } from '../shared/score-preview';
import { SharePdf } from '../shared/share-pdf';

/**
 * Un morceau et ses parties, rangées par instrument (celui du membre, puis des aigus aux percussions)
 * et par voix, à télécharger toutes ensemble ou une à une :
 * téléchargement du PDF A5 vertical ou horizontal et du MusicXML, aperçu, modification (membre qui
 * l'a déposée, administrateur), retrait (administrateur).
 */
@Component({
  selector: 'app-piece-page',
  imports: [ConfirmButton, KeepOffline, RouterLink, ScorePreview, SharePdf],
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
          @if (piece.parts.length > 1) {
            <div class="j6n-row j6n-gap-2 archives">
              <span class="j6n-muted">Toutes les parties (ZIP) :</span>
              @for (orientation of orientations; track orientation) {
                <a
                  class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                  [href]="archiveUrl(piece, orientation)"
                  download
                  >A5 {{ orientationLabel(orientation) }}</a
                >
              }
            </div>
          }
          @if (!mine()?.instrument) {
            <p class="j6n-hint">
              <a class="j6n-link" routerLink="/profil">Indiquez votre instrument</a> pour voir vos
              parties en premier.
            </p>
          }
        </header>

        @if (piece.parts.length === 0) {
          <p class="j6n-muted">Ce morceau n'a plus de partie.</p>
        } @else {
          @for (group of groups(); track group.instrument) {
            <section class="j6n-card instrument" [attr.aria-labelledby]="'instrument-' + $index">
              <div class="j6n-row j6n-gap-3 instrument__head">
                <h2 class="j6n-card__title" [id]="'instrument-' + $index">{{ group.name }}</h2>
                @if (group.mine) {
                  <span class="j6n-badge j6n-badge--pine">Votre instrument</span>
                }
                @if (group.instrument && group.parts.length > 1) {
                  <span class="j6n-row j6n-gap-2 archives">
                    <span class="j6n-muted">Toutes les voix (ZIP) :</span>
                    @for (orientation of orientations; track orientation) {
                      <a
                        class="j6n-link"
                        [href]="archiveUrl(piece, orientation, group.instrument)"
                        download
                        >{{ orientationLabel(orientation) }}</a
                      >
                    }
                  </span>
                }
              </div>
              <ul class="plain-list voices" role="list">
                @for (part of group.parts; track part.id) {
                  <li class="part-row">
                    <div class="j6n-stack j6n-gap-1">
                      <h3 class="voice">
                        {{ voiceLabel(part) }}
                        @if (group.mine && part.pupitre && part.pupitre === mine()?.pupitre) {
                          <span class="j6n-badge j6n-badge--pine">Votre voix</span>
                        }
                      </h3>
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
                      <app-keep-offline [item]="keepable(piece, part)" />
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
    .instrument__head,
    .archives {
      flex-wrap: wrap;
      align-items: center;
    }
    .instrument__head .archives {
      margin-inline-start: auto;
      font-size: var(--j6n-text-sm);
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
    .voice .j6n-badge {
      margin-inline-start: var(--j6n-space-2);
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
  /** Membre connecté, pour montrer d'abord ses parties. */
  protected readonly mine = this.auth.member;
  protected readonly date = dateLabel;
  protected readonly orientations = ORIENTATIONS;
  protected readonly orientationLabel = orientationLabel;
  protected readonly musicXmlFileName = musicXmlFileName;
  protected readonly voiceLabel = voiceLabel;
  /** Nom de chaque instrument du catalogue ; sans lui, celui de la partie. */
  private readonly names = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly groups = computed(() =>
    partGroups(this.piece()?.parts ?? [], this.names(), this.mine()?.instrument),
  );

  ngOnInit(): void {
    void this.load();
    this.catalogue
      .allInstruments()
      .then((instruments) =>
        this.names.set(new Map(instruments.map(({ key, name }) => [key, name]))),
      )
      .catch(() => undefined);
  }

  protected archiveUrl(piece: Piece, orientation: Orientation, instrument?: string): string {
    return this.catalogue.pieceArchiveUrl(piece.id, orientation, instrument);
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

  /** La partie dans les deux sens, à garder sur l'appareil. */
  protected keepable(piece: Piece, part: Part): Keepable {
    return {
      id: part.id,
      title: piece.title,
      label: part.label,
      files: ORIENTATIONS.map((orientation) => ({
        orientation,
        url: this.pdfUrl(part, orientation),
        fileName: this.fileName(piece, part, orientation),
      })),
    };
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
