import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  EngravingRequest,
  HeaderRequest,
  Issue,
  JobState,
  MeasureBox,
  ORIENTATIONS,
} from '../core/api.models';
import { JobFiles } from '../core/job-files';
import {
  flaggedMeasures,
  orientationLabel,
  pagesLabel,
  pdfFileName,
  sortIssues,
  transpositionLabel,
} from '../core/labels';
import { errorMessage } from '../core/problem';
import { EngravingPane, View, VIEWS } from './engraving-pane';
import { HeaderEditor } from './header-editor';
import { LayoutEditor } from './layout-editor';
import { NoteEditor } from './note-editor';
import { NotesLoader } from './notes-loader';
import { OriginalPages } from './original-pages';
import { SharePdf } from './share-pdf';

/**
 * Résultat d'un traitement, déposé par un membre ou lors d'un essai sans compte : avancement ou
 * échec, puis caractéristiques, anomalies, téléchargements et aperçu (PDF ou notes reconnues). Le
 * contenu projeté prend place en tête des actions (publication pour un membre). Une partie
 * modifiable se regrave avec d'autres réglages de mise en page (`engrave`) ; celle d'un membre se
 * corrige : son en-tête (`correctHeader`), et ses notes dans l'éditeur de notes, ou par un MusicXML corrigé dans MuseScore
 * (`correct`). Quand le traitement a gardé l'original, gravure et original se comparent côte à côte
 * en plein écran, et la mesure qu'une anomalie signale s'y montre encadrée.
 */
@Component({
  selector: 'app-job-view',
  imports: [
    EngravingPane,
    HeaderEditor,
    LayoutEditor,
    NgTemplateOutlet,
    NoteEditor,
    NotesLoader,
    OriginalPages,
    RouterLink,
    SharePdf,
  ],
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
                    @if (job().kind === 'CORRECT') {
                      <p class="j6n-alert__title">Le MusicXML corrigé n’a pas été pris en compte</p>
                      <p>{{ failure }} La partie précédente est conservée.</p>
                    } @else {
                      <p class="j6n-alert__title">La dernière regravure a échoué</p>
                      <p>{{ failure }} La mise en page précédente est conservée.</p>
                    }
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
                @if (result.corrected) {
                  <div class="facts__item facts__item--wide">
                    <dt>Notes</dt>
                    <dd>MusicXML corrigé par vos soins</dd>
                  </div>
                }
              </dl>

              @if (result.needsReview) {
                <div class="j6n-alert j6n-alert--warning" role="status">
                  <div class="j6n-alert__body">
                    <p class="j6n-alert__title">Reconnaissance à vérifier</p>
                    <p>
                      Beaucoup de mesures semblent mal reconnues. Comparez avec l'original ; au
                      besoin,
                      @if (correctable()) {
                        corrigez les notes (« Corriger les notes »), ou le MusicXML dans MuseScore
                        puis envoyez-le avec « Remplacer par un MusicXML corrigé ».
                      } @else {
                        corrigez le MusicXML dans MuseScore puis déposez-le à nouveau.
                      }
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
                          @if (boxFor(issue) || (correctable() && issue.measure !== null)) {
                            <div class="issue-actions">
                              @if (correctable() && issue.measure !== null) {
                                <button
                                  type="button"
                                  class="j6n-btn j6n-btn--ghost j6n-btn--sm"
                                  aria-haspopup="dialog"
                                  (click)="correctNotes(issue.measure)"
                                >
                                  Corriger
                                  <span class="j6n-sr-only">la mesure {{ issue.measure }}</span>
                                </button>
                              }
                              @if (boxFor(issue); as box) {
                                <button
                                  type="button"
                                  class="j6n-btn j6n-btn--ghost j6n-btn--sm locate"
                                  aria-haspopup="dialog"
                                  (click)="locate(box)"
                                >
                                  Voir sur l’original
                                  <span class="j6n-sr-only">(mesure {{ box.measure }})</span>
                                </button>
                              }
                            </div>
                          }
                        </li>
                      }
                    </ul>
                  </details>
                </div>
              }

              <div class="j6n-card j6n-stack j6n-gap-3 actions">
                <ng-content />
                @if (editable() && editing() !== 'layout') {
                  <button
                    type="button"
                    class="j6n-btn j6n-btn--secondary j6n-btn--block"
                    (click)="editLayout()"
                  >
                    Ajuster la mise en page
                  </button>
                }
                @if (correctable() && editing() !== 'header') {
                  <button
                    type="button"
                    class="j6n-btn j6n-btn--secondary j6n-btn--block"
                    (click)="editing.set('header')"
                  >
                    Corriger l’en-tête
                  </button>
                }
                @if (correctable()) {
                  <button
                    type="button"
                    class="j6n-btn j6n-btn--secondary j6n-btn--block"
                    aria-haspopup="dialog"
                    (click)="correctNotes(null)"
                  >
                    Corriger les notes
                  </button>
                }
                @for (orientation of orientations; track orientation) {
                  <div class="download">
                    <a
                      class="j6n-btn j6n-btn--secondary"
                      [href]="files().pdfUrl(orientation)"
                      download
                    >
                      Télécharger le PDF {{ orientationLabel(orientation) }}
                    </a>
                    <app-share-pdf
                      [url]="files().pdfUrl(orientation)"
                      [fileName]="
                        pdfFileName(result.metadata.title, result.metadata.partLabel, orientation)
                      "
                      [label]="'Partager le PDF ' + orientationLabel(orientation)"
                    />
                  </div>
                }
                <a
                  class="j6n-btn j6n-btn--ghost j6n-btn--block"
                  [href]="files().musicXmlUrl"
                  download
                >
                  Télécharger le MusicXML
                </a>
                @if (correctable()) {
                  <label class="j6n-btn j6n-btn--ghost j6n-btn--block correct">
                    Remplacer par un MusicXML corrigé
                    <input
                      type="file"
                      class="j6n-sr-only"
                      accept=".musicxml,.mxl,.xml"
                      aria-describedby="correct-hint"
                      (change)="sendCorrection($event)"
                    />
                  </label>
                  <p id="correct-hint" class="j6n-hint">
                    Ouvrez le MusicXML dans MuseScore, corrigez les notes, puis exportez-le (Fichier
                    › Exporter › MusicXML) : la partie est contrôlée et regravée, sans nouvelle
                    reconnaissance.
                  </p>
                }
              </div>
            </div>

            <div class="job-preview j6n-stack j6n-gap-3">
              @if (editing() === 'header') {
                <h2 class="j6n-h4">Corriger l’en-tête</h2>
                <app-header-editor
                  [metadata]="result.metadata"
                  (corrected)="submitHeader($event)"
                  (cancelled)="editing.set(null)"
                />
              } @else if (editing() === 'layout') {
                <h2 class="j6n-h4">Ajuster la mise en page</h2>
                @if (musicXml(); as xml) {
                  <app-layout-editor
                    [musicXml]="xml"
                    [result]="result"
                    (engrave)="submit($event)"
                    (cancelled)="editing.set(null)"
                  />
                } @else {
                  <div class="j6n-skeleton" style="height: 10rem" aria-label="Chargement"></div>
                }
              } @else {
                <div class="preview-bar">
                  <ng-container *ngTemplateOutlet="viewSwitch; context: { $implicit: 'view' }" />
                  @if (result.originalPages) {
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--secondary"
                      aria-haspopup="dialog"
                      (click)="compare()"
                    >
                      Comparer avec l’original
                    </button>
                  }
                </div>
                <app-engraving-pane
                  [result]="result"
                  [files]="files()"
                  [view]="view()"
                  [musicXml]="musicXml()"
                  [flagged]="flagged()"
                />

                @if (result.originalPages) {
                  <dialog
                    #compareDialog
                    class="j6n-modal fullscreen-dialog"
                    aria-labelledby="compare-title"
                    (close)="closeCompare()"
                  >
                    <header class="j6n-modal__header fullscreen-dialog__header compare-header">
                      <h2 id="compare-title" class="j6n-modal__title">
                        {{ result.metadata.partLabel }} : gravure et original
                      </h2>
                      <ng-container
                        *ngTemplateOutlet="viewSwitch; context: { $implicit: 'compare-view' }"
                      />
                      <button
                        type="button"
                        class="j6n-btn j6n-btn--secondary"
                        aria-keyshortcuts="Escape"
                        autofocus
                        (click)="compareDialog.close()"
                      >
                        Quitter <kbd>Échap</kbd>
                      </button>
                    </header>
                    @if (comparing()) {
                      <div class="fullscreen-dialog__body">
                        <section class="fullscreen-pane" aria-label="Gravure">
                          <app-engraving-pane
                            fill
                            [result]="result"
                            [files]="files()"
                            [view]="view()"
                            [musicXml]="musicXml()"
                            [flagged]="flagged()"
                          />
                        </section>
                        <section
                          class="fullscreen-pane fullscreen-pane--muted"
                          aria-label="Original déposé"
                        >
                          <app-original-pages
                            [files]="files()"
                            [count]="result.originalPages"
                            [located]="located()"
                          />
                        </section>
                      </div>
                    }
                  </dialog>
                }
              }
            </div>
          </div>
          @if (correcting(); as session) {
            @if (musicXml(); as xml) {
              <app-note-editor
                [musicXml]="xml"
                [result]="result"
                [files]="files()"
                [measure]="session.measure"
                (corrected)="sendEditedCorrection($event)"
                (closed)="correcting.set(null)"
              />
            }
          }
        }
      }
      @default {
        <div class="waiting j6n-stack j6n-gap-4" aria-live="polite">
          <app-notes-loader />
          <p>
            @if (job().reengraving && job().kind === 'CORRECT') {
              Contrôle et gravure de votre MusicXML corrigé : les nouveaux PDF arrivent dans
              quelques secondes.
            } @else if (job().reengraving) {
              Regravure de la partie : les nouveaux PDF arrivent dans quelques secondes.
            } @else if (job().status === 'PENDING') {
              En file d’attente : le traitement démarre dès que le serveur est libre.
            } @else {
              Reconnaissance des notes et gravure en A5… En fonction de la complexité de la
              partition cela peut prendre du temps...
            }
          </p>
          @if (notifyByEmail() && !job().reengraving) {
            <p class="j6n-hint">
              Vous recevrez un courriel à la fin du traitement : vous pouvez fermer cette page.
            </p>
          }
        </div>
      }
    }

    <ng-template #viewSwitch let-group>
      <div class="j6n-segmented is-fluid" role="radiogroup" aria-label="Affichage">
        @for (option of views; track option.value) {
          <input
            type="radio"
            [id]="group + '-' + option.value"
            [name]="group"
            [value]="option.value"
            [checked]="view() === option.value"
            (change)="show(option.value)"
          />
          <label [for]="group + '-' + option.value">{{ option.label }}</label>
        }
      </div>
    </ng-template>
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
    .issue-actions {
      grid-column: 2;
      display: flex;
      flex-wrap: wrap;
      gap: var(--j6n-space-2);
    }
    @media (max-width: 30rem) {
      .issues li {
        grid-template-columns: 1fr;
        gap: var(--j6n-space-1);
      }
      .issue-actions {
        grid-column: 1;
      }
    }
    .download {
      display: flex;
      gap: var(--j6n-space-2, 0.5rem);
    }
    .download > a {
      flex: 1;
    }
    .correct:focus-within {
      outline: 2px solid var(--j6n-accent);
      outline-offset: 2px;
    }
    .waiting {
      padding-block: var(--j6n-space-6);
      text-align: center;
    }
    .waiting p {
      max-width: 36rem;
      margin: 0 auto;
    }
    .preview-bar {
      display: flex;
      flex-wrap: wrap;
      gap: var(--j6n-space-3);
      align-items: center;
    }
    .preview-bar .j6n-segmented {
      flex: 1 1 18rem;
    }
    /* petit écran : Quitter à côté du titre, le choix de la vue dessous sur toute la largeur */
    .compare-header .j6n-segmented {
      order: 1;
      flex: 1 1 100%;
    }
    @media (min-width: 48rem) {
      .compare-header .j6n-segmented {
        order: 0;
        flex: 0 1 26rem;
      }
    }
  `,
})
export class JobView {
  readonly job = input.required<JobState>();
  readonly files = input.required<JobFiles>();
  /** Où déposer à nouveau après un échec. */
  readonly retryLink = input.required<string>();
  /** La mise en page peut être réglée. */
  readonly editable = input(false);
  /** L'en-tête et les notes se corrigent (membre, partie publiée ou non). */
  readonly correctable = input(false);
  /** Le membre a demandé un courriel à la fin du traitement. */
  readonly notifyByEmail = input(false);
  /** Regravure demandée avec ces réglages ; la page l'envoie puis suit le dépôt. */
  readonly engrave = output<EngravingRequest>();
  /** En-tête corrigé, à graver ; la page l'envoie puis suit le dépôt. */
  readonly correctHeader = output<HeaderRequest>();
  /** MusicXML corrigé à graver à la place de la lecture ; la page l'envoie puis suit le dépôt. */
  readonly correct = output<File>();

  protected readonly error = signal('');
  protected readonly musicXml = signal<string | null>(null);
  protected readonly view = signal<View>('portrait');
  /** Formulaire ouvert à la place de l'aperçu. */
  protected readonly editing = signal<'layout' | 'header' | null>(null);
  /** Gravure et original côte à côte, en plein écran. */
  protected readonly comparing = signal(false);
  private readonly compareDialog = viewChild<ElementRef<HTMLDialogElement>>('compareDialog');
  /** Mesure montrée encadrée sur l'original, en plein écran. */
  protected readonly located = signal<MeasureBox | null>(null);
  /** Éditeur de notes ouvert, sur la mesure d'une anomalie ou au début. */
  protected readonly correcting = signal<{ measure: number | null } | null>(null);
  private readonly boxes = computed(
    () => new Map((this.job().result?.measures ?? []).map((box) => [box.measure, box])),
  );
  protected readonly views = VIEWS;
  protected readonly orientations = ORIENTATIONS;
  protected readonly orientationLabel = orientationLabel;
  protected readonly pdfFileName = pdfFileName;
  protected readonly pagesLabel = pagesLabel;

  protected readonly issues = computed(() => sortIssues(this.job().result?.issues ?? []));
  protected readonly flagged = computed(() => flaggedMeasures(this.job().result?.issues ?? []));
  protected readonly transposition = computed(() =>
    transpositionLabel(this.job().result?.transposition ?? null),
  );
  protected staff(mm: number): string {
    return mm.toFixed(1).replace('.', ',');
  }

  protected compare(): void {
    this.comparing.set(true);
    this.compareDialog()?.nativeElement.showModal();
  }

  protected boxFor(issue: Issue): MeasureBox | undefined {
    return issue.measure === null ? undefined : this.boxes().get(issue.measure);
  }

  /** Plein écran avec la mesure signalée encadrée sur sa page de l'original. */
  protected locate(box: MeasureBox): void {
    this.located.set(box);
    this.compare();
  }

  protected closeCompare(): void {
    this.comparing.set(false);
    this.located.set(null);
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

  protected editLayout(): void {
    this.editing.set('layout');
    void this.loadMusicXml();
  }

  protected submit(request: EngravingRequest): void {
    this.editing.set(null);
    this.engrave.emit(request);
  }

  protected submitHeader(header: HeaderRequest): void {
    this.editing.set(null);
    this.correctHeader.emit(header);
  }

  /** Ouvre l'éditeur de notes dès le MusicXML chargé ; s'il ne se charge pas, l'erreur reste seule. */
  protected async correctNotes(measure: number | null): Promise<void> {
    this.correcting.set({ measure });
    await this.loadMusicXml();
    if (this.musicXml() === null) {
      this.correcting.set(null);
    }
  }

  /** MusicXML corrigé dans MuseScore. */
  protected sendCorrection(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      this.submitCorrection(file);
    }
  }

  /** MusicXML corrigé dans l'éditeur de notes. */
  protected sendEditedCorrection(file: File): void {
    this.correcting.set(null);
    this.submitCorrection(file);
  }

  /** Les notes vont changer : l'aperçu les rechargera depuis la gravure du MusicXML corrigé. */
  private submitCorrection(file: File): void {
    this.musicXml.set(null);
    this.view.set('portrait');
    this.correct.emit(file);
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
