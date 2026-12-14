import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { EngravingRequest, Issue, JobState, MeasureBox, ORIENTATIONS } from '../core/api.models';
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
import { LayoutEditor } from './layout-editor';
import { NotesLoader } from './notes-loader';
import { SharePdf } from './share-pdf';

/**
 * Résultat d'un traitement, déposé par un membre ou lors d'un essai sans compte : avancement ou
 * échec, puis caractéristiques, anomalies, téléchargements et aperçu (PDF ou notes reconnues). Le
 * contenu projeté prend place en tête des actions (publication pour un membre). Une partie
 * modifiable se regrave avec d'autres réglages de mise en page (`engrave`) ; celle d'un membre se
 * remplace par un MusicXML corrigé dans MuseScore (`correct`). Quand le traitement a
 * gardé l'original, gravure et original se comparent côte à côte en plein écran, et la mesure
 * qu'une anomalie signale s'y montre encadrée.
 */
@Component({
  selector: 'app-job-view',
  imports: [EngravingPane, LayoutEditor, NgTemplateOutlet, NotesLoader, RouterLink, SharePdf],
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
                      besoin, corrigez le MusicXML dans MuseScore
                      @if (correctable()) {
                        puis envoyez-le avec « Remplacer par un MusicXML corrigé ».
                      } @else {
                        puis déposez-le à nouveau.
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
                    class="j6n-modal compare-dialog"
                    aria-labelledby="compare-title"
                    (close)="closeCompare()"
                  >
                    <header class="j6n-modal__header compare-dialog__header">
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
                      <div class="compare-dialog__body">
                        <section class="compare-pane" aria-label="Gravure">
                          <app-engraving-pane
                            fill
                            [result]="result"
                            [files]="files()"
                            [view]="view()"
                            [musicXml]="musicXml()"
                            [flagged]="flagged()"
                          />
                        </section>
                        <section class="compare-pane originals" aria-label="Original déposé">
                          <p class="j6n-sr-only" aria-live="polite">
                            @if (located(); as box) {
                              Mesure {{ box.measure }} encadrée, page {{ box.page }}.
                            }
                          </p>
                          @for (page of pages(result.originalPages); track page) {
                            <a class="original" [href]="files().originalUrl(page)" target="_blank">
                              <img
                                [src]="files().originalUrl(page)"
                                [alt]="'Original, page ' + page"
                                [attr.loading]="located()?.page === page ? null : 'lazy'"
                              />
                              @if (located(); as box) {
                                @if (box.page === page) {
                                  <span
                                    #locatedMark
                                    class="located"
                                    aria-hidden="true"
                                    [style.left.%]="box.x * 100"
                                    [style.top.%]="box.y * 100"
                                    [style.width.%]="box.width * 100"
                                    [style.height.%]="box.height * 100"
                                  ></span>
                                }
                              }
                            </a>
                          }
                        </section>
                      </div>
                    }
                  </dialog>
                }
              }
            </div>
          </div>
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
              Regravure avec vos réglages : les nouveaux PDF arrivent dans quelques secondes.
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
    .issues .locate {
      grid-column: 2;
      justify-self: start;
    }
    @media (max-width: 30rem) {
      .issues li {
        grid-template-columns: 1fr;
        gap: var(--j6n-space-1);
      }
      .issues .locate {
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
    dialog.compare-dialog {
      width: 100%;
      max-width: none;
      height: 100%;
      max-height: none;
      border-radius: 0;
    }
    dialog.compare-dialog[open] {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
    }
    .compare-dialog__header {
      flex-wrap: wrap;
      align-items: center;
      padding-block-end: var(--j6n-space-4);
      border-block-end: 1px solid var(--j6n-border);
    }
    .compare-dialog__header h2 {
      flex: 1 1 0;
      min-width: 0;
    }
    /* petit écran : Quitter à côté du titre, le choix de la vue dessous sur toute la largeur */
    .compare-dialog__header .j6n-segmented {
      order: 1;
      flex: 1 1 100%;
    }
    .compare-dialog__header kbd {
      margin-inline-start: var(--j6n-space-2);
      font-family: var(--j6n-font-mono), monospace;
      font-size: var(--j6n-text-xs);
      color: var(--j6n-text-muted);
    }
    @media (pointer: coarse) {
      .compare-dialog__header kbd {
        display: none;
      }
    }
    .compare-dialog__body {
      display: grid;
      grid-template-rows: 1fr 1fr;
      min-height: 0;
    }
    @media (min-width: 48rem) {
      .compare-dialog__header .j6n-segmented {
        order: 0;
        flex: 0 1 26rem;
      }
      .compare-dialog__body {
        grid-template-rows: none;
        grid-template-columns: 1fr 1fr;
      }
      .compare-pane + .compare-pane {
        border-inline-start: 1px solid var(--j6n-border);
      }
    }
    .compare-pane {
      min-height: 0;
      overflow: auto;
      overscroll-behavior: contain;
      padding: var(--j6n-space-4);
    }
    .originals {
      display: grid;
      align-content: start;
      gap: var(--j6n-space-3);
      background: var(--j6n-surface-2);
    }
    .originals img {
      display: block;
      width: 100%;
      height: auto;
      border: 1px solid var(--j6n-border);
      border-radius: var(--j6n-radius-md);
      background: #fff;
    }
    .original {
      position: relative;
      display: block;
    }
    .located {
      position: absolute;
      border: 3px solid var(--j6n-danger);
      border-radius: var(--j6n-radius-sm);
      background: color-mix(in srgb, var(--j6n-danger) 12%, transparent);
      box-shadow: 0 0 0 9999px color-mix(in srgb, var(--j6n-text) 18%, transparent);
      pointer-events: none;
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
  /** La lecture d'Audiveris peut être remplacée par un MusicXML corrigé (membre, avant publication). */
  readonly correctable = input(false);
  /** Le membre a demandé un courriel à la fin du traitement. */
  readonly notifyByEmail = input(false);
  /** Regravure demandée avec ces réglages ; la page l'envoie puis suit le dépôt. */
  readonly engrave = output<EngravingRequest>();
  /** MusicXML corrigé à graver à la place de la lecture ; la page l'envoie puis suit le dépôt. */
  readonly correct = output<File>();

  protected readonly error = signal('');
  protected readonly musicXml = signal<string | null>(null);
  protected readonly view = signal<View>('portrait');
  protected readonly editing = signal(false);
  /** Gravure et original côte à côte, en plein écran. */
  protected readonly comparing = signal(false);
  private readonly compareDialog = viewChild<ElementRef<HTMLDialogElement>>('compareDialog');
  /** Mesure montrée encadrée sur l'original, en plein écran. */
  protected readonly located = signal<MeasureBox | null>(null);
  private readonly locatedMark = viewChild<ElementRef<HTMLElement>>('locatedMark');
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

  constructor() {
    // la mesure encadrée vient sous les yeux dès que sa page est affichée
    effect(() => this.locatedMark()?.nativeElement.scrollIntoView?.({ block: 'center' }));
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

  /** Les notes vont changer : l'aperçu les rechargera depuis la gravure du MusicXML corrigé. */
  protected sendCorrection(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      this.musicXml.set(null);
      this.view.set('portrait');
      this.correct.emit(file);
    }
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
