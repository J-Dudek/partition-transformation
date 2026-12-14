import { Component, computed, inject, input, output, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { EngravingRequest, JobState, Orientation, ORIENTATIONS } from '../core/api.models';
import { JobFiles } from '../core/job-files';
import {
  flaggedMeasures,
  orientationLabel,
  pagesLabel,
  sortIssues,
  transpositionLabel,
} from '../core/labels';
import { errorMessage } from '../core/problem';
import { LayoutEditor } from './layout-editor';
import { NotesLoader } from './notes-loader';
import { PDF_INLINE } from './pdf-inline';
import { ScorePreview } from './score-preview';

/** PDF dans un sens de page, ou notes reconnues. */
type View = Orientation | 'apercu';
const VIEWS: readonly { value: View; label: string }[] = [
  { value: 'portrait', label: 'Vertical' },
  { value: 'landscape', label: 'Horizontal' },
  { value: 'apercu', label: 'Notes reconnues' },
];

/**
 * Résultat d'un traitement, déposé par un membre ou lors d'un essai sans compte : avancement ou
 * échec, puis caractéristiques, anomalies, téléchargements et aperçu (PDF ou notes reconnues). Le
 * contenu projeté prend place en tête des actions (publication pour un membre). Une partie
 * modifiable se regrave avec d'autres réglages de mise en page (`engrave`).
 */
@Component({
  selector: 'app-job-view',
  imports: [LayoutEditor, NotesLoader, RouterLink, ScorePreview],
  template: `
    @if (error()) {
      <div class="j6n-alert j6n-alert--danger" role="alert">
        <div class="j6n-alert__body">{{ error() }}</div>
      </div>
    }

    @switch (job().status) {
      @case ('FAILED') {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">
            <p class="j6n-alert__title">Le traitement a échoué</p>
            <p>{{ job().errorMessage ?? 'Erreur inconnue.' }}</p>
          </div>
        </div>
        <div>
          <a class="j6n-btn" [routerLink]="retryLink()">Déposer à nouveau</a>
        </div>
      }
      @case ('SUCCEEDED') {
        @if (job().result; as result) {
          <div class="job-layout">
            <div class="job-details j6n-stack j6n-gap-5">
              @if (job().errorMessage; as failure) {
                <div class="j6n-alert j6n-alert--warning" role="status">
                  <div class="j6n-alert__body">
                    <p class="j6n-alert__title">La dernière regravure a échoué</p>
                    <p>{{ failure }} La mise en page précédente est conservée.</p>
                  </div>
                </div>
              }
              <dl class="facts">
                <div class="facts__item facts__item--wide">
                  <dt>Partie</dt>
                  <dd>{{ result.metadata.partLabel }}</dd>
                </div>
                @for (orientation of orientations; track orientation) {
                  <div class="facts__item">
                    <dt>A5 {{ orientationLabel(orientation) }}</dt>
                    <dd>
                      {{ pagesLabel(result.engravings[orientation].pageCount) }} · portée
                      {{ staff(result.engravings[orientation].staffHeightMm) }} mm
                    </dd>
                  </div>
                }
                @if (transposition()) {
                  <div class="facts__item facts__item--wide">
                    <dt>Transposition</dt>
                    <dd>{{ transposition() }}</dd>
                  </div>
                }
              </dl>

              @if (result.needsReview) {
                <div class="j6n-alert j6n-alert--warning" role="status">
                  <div class="j6n-alert__body">
                    <p class="j6n-alert__title">Reconnaissance à vérifier</p>
                    <p>
                      Beaucoup de mesures semblent mal reconnues. Comparez avec l'original ; au
                      besoin, corrigez le MusicXML dans MuseScore puis déposez-le à nouveau.
                    </p>
                  </div>
                </div>
              }
              @if (result.skippedPages.length) {
                <p class="j6n-muted">
                  Pages ignorées (sans portée lisible) : {{ skipped(result.skippedPages) }}.
                </p>
              }

              @if (issues().length) {
                <div class="j6n-accordion">
                  <details class="j6n-accordion__item" [open]="result.needsReview">
                    <summary class="j6n-accordion__trigger">
                      {{ issues().length }} point{{ issues().length > 1 ? 's' : '' }} à contrôler
                    </summary>
                    <ul class="j6n-accordion__panel issues">
                      @for (issue of issues(); track $index) {
                        <li>
                          <span
                            [class]="
                              'j6n-badge j6n-badge--' +
                              (issue.severity === 'erreur' ? 'danger' : 'warning')
                            "
                            >{{ issue.severity }}</span
                          >
                          <span>{{ issue.message }}</span>
                        </li>
                      }
                    </ul>
                  </details>
                </div>
              }

              <div class="j6n-card j6n-stack j6n-gap-3 actions">
                <ng-content />
                @if (editable() && !editing()) {
                  <button
                    type="button"
                    class="j6n-btn j6n-btn--secondary j6n-btn--block"
                    (click)="edit()"
                  >
                    Ajuster la mise en page
                  </button>
                }
                @for (orientation of orientations; track orientation) {
                  <a
                    class="j6n-btn j6n-btn--secondary j6n-btn--block"
                    [href]="files().pdfUrl(orientation)"
                    download
                  >
                    Télécharger le PDF {{ orientationLabel(orientation) }}
                  </a>
                }
                <a
                  class="j6n-btn j6n-btn--ghost j6n-btn--block"
                  [href]="files().musicXmlUrl"
                  download
                >
                  Télécharger le MusicXML
                </a>
              </div>
            </div>

            <div class="job-preview j6n-stack j6n-gap-3">
              @if (editing()) {
                <h2 class="j6n-h4">Ajuster la mise en page</h2>
                @if (musicXml(); as xml) {
                  <app-layout-editor
                    [musicXml]="xml"
                    [result]="result"
                    (engrave)="submit($event)"
                    (cancelled)="editing.set(false)"
                  />
                } @else {
                  <div class="j6n-skeleton" style="height: 10rem" aria-label="Chargement"></div>
                }
              } @else {
                <div class="j6n-segmented is-fluid" role="radiogroup" aria-label="Affichage">
                  @for (option of views; track option.value) {
                    <input
                      type="radio"
                      [id]="'view-' + option.value"
                      name="view"
                      [value]="option.value"
                      [checked]="view() === option.value"
                      (change)="show(option.value)"
                    />
                    <label [for]="'view-' + option.value">{{ option.label }}</label>
                  }
                </div>

                @if (result.originalPages) {
                  <label class="j6n-toggle">
                    <input
                      type="checkbox"
                      role="switch"
                      [checked]="showOriginal()"
                      (change)="compare($event)"
                    />
                    <span class="j6n-toggle__track" aria-hidden="true"></span>
                    Original à côté
                  </label>
                }

                <div class="compare" [class.compare--split]="showOriginal()">
                  <div class="j6n-stack j6n-gap-3">
                    @if (shownPdf(); as orientation) {
                      @if (pdfInline) {
                        <object
                          class="pdf"
                          [class.pdf--landscape]="orientation === 'landscape'"
                          type="application/pdf"
                          [data]="pdfResources()[orientation]"
                          [attr.aria-label]="
                            'PDF ' +
                            orientationLabel(orientation) +
                            ' de ' +
                            result.metadata.partLabel
                          "
                        >
                          <a
                            class="j6n-btn j6n-btn--secondary"
                            [href]="files().pdfUrl(orientation)"
                            target="_blank"
                            >Ouvrir le PDF</a
                          >
                        </object>
                      } @else {
                        <div class="pdf-card j6n-card">
                          <svg viewBox="0 0 48 64" width="48" height="64" aria-hidden="true">
                            <path
                              d="M4 2h28l12 12v46a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2.5"
                            />
                            <path
                              d="M12 26h24M12 34h24M12 42h24M12 50h16"
                              stroke="currentColor"
                              stroke-width="2.5"
                            />
                          </svg>
                          <p>
                            {{ result.metadata.partLabel }} ·
                            {{ pagesLabel(result.engravings[orientation].pageCount) }} A5
                            {{ orientationLabel(orientation) }}
                          </p>
                          <a
                            class="j6n-btn j6n-btn--block"
                            [href]="files().pdfUrl(orientation)"
                            target="_blank"
                            >Ouvrir le PDF</a
                          >
                        </div>
                      }
                    } @else {
                      <p class="j6n-muted">
                        @if (flagged().length) {
                          Mesures signalées en rouge : {{ flagged().join(', ') }}
                        } @else {
                          Aucune mesure signalée par le contrôle.
                        }
                      </p>
                      <app-score-preview [musicXml]="musicXml()" [flagged]="flagged()" />
                    }
                  </div>
                  @if (showOriginal() && result.originalPages) {
                    <div class="originals" role="group" aria-label="Original déposé">
                      @for (page of pages(result.originalPages); track page) {
                        <a [href]="files().originalUrl(page)" target="_blank">
                          <img
                            [src]="files().originalUrl(page)"
                            [alt]="'Original, page ' + page"
                            loading="lazy"
                          />
                        </a>
                      }
                    </div>
                  }
                </div>
              }
            </div>
          </div>
        }
      }
      @default {
        <div class="waiting j6n-stack j6n-gap-4" aria-live="polite">
          <app-notes-loader />
          <p>
            @if (job().reengraving) {
              Regravure avec vos réglages : les nouveaux PDF arrivent dans quelques secondes.
            } @else if (job().status === 'PENDING') {
              En file d’attente : le traitement démarre dès que le serveur est libre.
            } @else {
              Reconnaissance des notes et gravure en A5… En fonction de la complexité de la
              partition cela peut prendre du temps...
            }
          </p>
        </div>
      }
    }
  `,
  styles: `
    .job-layout {
      display: grid;
      gap: var(--j6n-space-6);
      align-items: start;
    }
    @media (min-width: 64rem) {
      .job-layout {
        grid-template-columns: minmax(0, 1fr) minmax(19rem, 24rem);
      }
      .job-preview {
        grid-column: 1;
        grid-row: 1;
      }
      .job-details {
        grid-column: 2;
        position: sticky;
        top: calc(var(--j6n-space-8) + var(--j6n-space-4));
      }
    }
    .facts {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--j6n-space-4);
      margin: 0;
    }
    .facts__item--wide {
      grid-column: 1 / -1;
    }
    .facts dt {
      font-family: var(--j6n-font-mono), monospace;
      font-size: var(--j6n-text-xs);
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--j6n-text-muted);
    }
    .facts dd {
      margin: var(--j6n-space-1) 0 0;
      font-size: var(--j6n-text-lg);
      font-weight: 600;
      color: var(--j6n-text);
    }
    .issues {
      display: grid;
      gap: var(--j6n-space-3);
      margin: 0;
      list-style: none;
    }
    .issues li {
      display: grid;
      grid-template-columns: 7.5rem 1fr;
      gap: var(--j6n-space-3);
      align-items: start;
      color: var(--j6n-text);
    }
    .issues .j6n-badge {
      justify-self: start;
    }
    @media (max-width: 30rem) {
      .issues li {
        grid-template-columns: 1fr;
        gap: var(--j6n-space-1);
      }
    }
    .waiting {
      padding-block: var(--j6n-space-6);
      text-align: center;
    }
    .waiting p {
      max-width: 36rem;
      margin: 0 auto;
    }
    .compare {
      display: grid;
      gap: var(--j6n-space-4);
      align-items: start;
    }
    @media (min-width: 48rem) {
      .compare--split {
        grid-template-columns: 1fr 1fr;
      }
    }
    .originals {
      display: grid;
      gap: var(--j6n-space-3);
      max-height: calc(100dvh - 10rem);
      overflow-y: auto;
    }
    .originals img {
      display: block;
      width: 100%;
      height: auto;
      border: 1px solid var(--j6n-border);
      border-radius: var(--j6n-radius-md);
      background: #fff;
    }
    .pdf {
      display: block;
      width: 100%;
      aspect-ratio: 148 / 210;
      max-height: calc(100dvh - 10rem);
      border: 1px solid var(--j6n-border);
      border-radius: var(--j6n-radius-md);
      background: var(--j6n-surface-2);
    }
    .pdf--landscape {
      aspect-ratio: 210 / 148;
    }
    .pdf-card {
      display: grid;
      justify-items: center;
      gap: var(--j6n-space-3);
      padding-block: var(--j6n-space-6);
      text-align: center;
      color: var(--j6n-text-muted);
    }
    .pdf-card p {
      margin: 0;
      color: var(--j6n-text);
      font-weight: 600;
    }
  `,
})
export class JobView {
  readonly job = input.required<JobState>();
  readonly files = input.required<JobFiles>();
  /** Où déposer à nouveau après un échec. */
  readonly retryLink = input.required<string>();
  /** La mise en page peut encore être réglée (pas une fois la partie publiée). */
  readonly editable = input(false);
  /** Regravure demandée avec ces réglages ; la page l'envoie puis suit le dépôt. */
  readonly engrave = output<EngravingRequest>();

  private readonly sanitizer = inject(DomSanitizer);
  protected readonly pdfInline = inject(PDF_INLINE);

  protected readonly error = signal('');
  protected readonly musicXml = signal<string | null>(null);
  protected readonly view = signal<View>('portrait');
  protected readonly editing = signal(false);
  /** Pages de l'original montrées à côté de la gravure (ou dessous sur un petit écran). */
  protected readonly showOriginal = signal(false);
  protected readonly views = VIEWS;
  protected readonly orientations = ORIENTATIONS;
  protected readonly orientationLabel = orientationLabel;
  protected readonly pagesLabel = pagesLabel;

  protected readonly issues = computed(() => sortIssues(this.job().result?.issues ?? []));
  protected readonly flagged = computed(() => flaggedMeasures(this.job().result?.issues ?? []));
  protected readonly transposition = computed(() =>
    transpositionLabel(this.job().result?.transposition ?? null),
  );
  /** Sens du PDF affiché, ou rien quand ce sont les notes reconnues. */
  protected readonly shownPdf = computed(() => {
    const view = this.view();
    return view === 'apercu' ? null : view;
  });
  /** Les adresses sont internes et construites ici : on peut les donner à `<object>`. */
  protected readonly pdfResources = computed(() => {
    const files = this.files();
    const resource = (orientation: Orientation) =>
      // visionneuse intégrée : sans panneau de vignettes, page à la largeur du cadre
      this.sanitizer.bypassSecurityTrustResourceUrl(
        `${files.pdfUrl(orientation)}#navpanes=0&view=FitH`,
      );
    return { portrait: resource('portrait'), landscape: resource('landscape') };
  });

  protected staff(mm: number): string {
    return mm.toFixed(1).replace('.', ',');
  }

  protected compare(event: Event): void {
    this.showOriginal.set((event.target as HTMLInputElement).checked);
  }

  /** Numéros des pages, de 1 à `count`. */
  protected pages(count: number): number[] {
    return Array.from({ length: count }, (_, index) => index + 1);
  }

  protected skipped(pages: number[]): string {
    return pages.map((page) => page + 1).join(', ');
  }

  protected show(view: View): void {
    this.view.set(view);
    if (view === 'apercu') {
      void this.loadMusicXml();
    }
  }

  protected edit(): void {
    this.editing.set(true);
    void this.loadMusicXml();
  }

  protected submit(request: EngravingRequest): void {
    this.editing.set(false);
    this.engrave.emit(request);
  }

  private async loadMusicXml(): Promise<void> {
    if (this.musicXml() !== null) {
      return;
    }
    try {
      this.musicXml.set(await this.files().musicXml());
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}
