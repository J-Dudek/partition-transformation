import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { JobResult } from '../core/api.models';
import { JobFiles } from '../core/job-files';
import { quartersLabel } from '../core/labels';
import { measurePlaces, noteAt, NotePlace, notePlaces } from './measure-places';
import {
  Accidental,
  ACCIDENTALS,
  MeasureFill,
  NOTE_TYPES,
  NoteType,
  Step,
  STEPS,
} from './note-edits';
import {
  ACCIDENTAL_NAMES,
  ACCIDENTAL_SIGNS,
  FIGURE_NAMES,
  noteName,
  STEP_NAMES,
} from './note-names';
import { OriginalPages } from './original-pages';
import { NoteFacts, Placement, Revision, ScoreDraft } from './score-draft';
import { AUDIO_CONTEXT, ScorePlayer } from './score-player';
import { svgPages } from './svg-pages';
import { highlightMeasures, Performance, SCORE_ENGINE } from './verovio';

type Rendering = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string };

/** Une correction à annuler : le brouillon d'avant, et la note qui était choisie. */
interface Undoable {
  draft: ScoreDraft;
  selected: string | null;
}

/** Touches des figures, celles de MuseScore : 7 pour la ronde… 2 pour la triple croche. */
const FIGURE_KEYS: Readonly<Record<string, NoteType>> = {
  '7': 'whole',
  '6': 'half',
  '5': 'quarter',
  '4': 'eighth',
  '3': '16th',
  '2': '32nd',
};

const UNREADABLE =
  'Cette partition ne peut pas être corrigée ici. Téléchargez le MusicXML pour la corriger dans MuseScore.';

/**
 * Correction des notes reconnues, en plein écran à côté de l'original : on touche une note de la
 * gravure (ou on va à une mesure), puis on change son nom, son octave, son altération ou sa figure,
 * on la supprime, ou on ajoute une note, un silence ou une mesure à côté. Chaque correction regrave la partie dans le navigateur ; les mesures dont la
 * durée ne tombe pas juste restent en rouge, et la mesure de la note choisie est encadrée sur
 * l'original. « Enregistrer » envoie le MusicXML corrigé : le serveur le contrôle et le grave comme
 * celui corrigé dans MuseScore.
 */
@Component({
  selector: 'app-note-editor',
  imports: [OriginalPages],
  // raccourcis de la fenêtre : ses évènements clavier remontent jusqu'ici
  host: { style: 'display: contents', '(keydown)': 'key($event)' },
  template: `
    <dialog
      #dialog
      class="j6n-modal fullscreen-dialog"
      aria-labelledby="note-editor-title"
      (cancel)="cancel($event)"
      (close)="closed.emit()"
    >
      <header class="j6n-modal__header fullscreen-dialog__header">
        <h2 id="note-editor-title" class="j6n-modal__title">
          Corriger les notes : {{ result().metadata.partLabel }}
        </h2>
        <div class="header-actions">
          <button
            type="button"
            class="j6n-btn j6n-btn--ghost"
            aria-keyshortcuts="Control+Z"
            [disabled]="!history().length"
            (click)="undo()"
          >
            Annuler<span class="j6n-sr-only"> la dernière correction</span>
          </button>
          <button type="button" class="j6n-btn" [disabled]="!history().length" (click)="save()">
            Enregistrer<span class="j6n-sr-only"> la correction</span>
          </button>
          <button
            type="button"
            class="j6n-btn j6n-btn--secondary"
            aria-keyshortcuts="Escape"
            (click)="quit()"
          >
            Quitter <kbd>Échap</kbd>
          </button>
        </div>
        @if (leaving()) {
          <div class="j6n-alert j6n-alert--warning leaving" role="alert">
            <div class="j6n-alert__body">
              <p>Vos corrections ne sont pas enregistrées.</p>
              <div class="leaving__actions">
                <button type="button" class="j6n-btn j6n-btn--sm" (click)="leaving.set(false)">
                  Continuer à corriger
                </button>
                <button type="button" class="j6n-btn j6n-btn--ghost j6n-btn--sm" (click)="close()">
                  Abandonner les corrections
                </button>
              </div>
            </div>
          </div>
        }
      </header>

      <div class="fullscreen-dialog__body" [class.is-split]="!!result().originalPages">
        <section class="score-pane" aria-label="Gravure à corriger">
          <div class="toolbar">
            <div class="selection">
              <p id="note-editor-selection" aria-live="polite">
                @if (facts(); as note) {
                  <strong>Mesure {{ note.measure }}</strong> · {{ noteName(note) }}
                } @else {
                  Touchez une note de la gravure pour la corriger.
                }
              </p>
              @if (fill(); as fill) {
                <span
                  class="j6n-badge"
                  [class.j6n-badge--success]="filled(fill)"
                  [class.j6n-badge--warning]="!filled(fill)"
                  >{{ fillLabel(fill) }}</span
                >
              }
            </div>

            @if (facts(); as note) {
              <div class="controls">
                <div class="control">
                  <span class="j6n-label" id="note-editor-step">Note</span>
                  <div class="j6n-segmented" role="radiogroup" aria-labelledby="note-editor-step">
                    @for (step of steps; track step) {
                      <input
                        type="radio"
                        name="note-editor-step"
                        [id]="'note-editor-step-' + step"
                        [checked]="note.pitch?.step === step"
                        (change)="setStep(step)"
                      />
                      <label [for]="'note-editor-step-' + step">{{ stepNames[step] }}</label>
                    }
                  </div>
                </div>

                <div class="control">
                  <span class="j6n-label" id="note-editor-octave">Octave</span>
                  <div class="buttons" role="group" aria-labelledby="note-editor-octave">
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                      aria-keyshortcuts="Control+ArrowDown"
                      [disabled]="!note.pitch"
                      (click)="move(-7)"
                    >
                      Plus bas
                    </button>
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                      aria-keyshortcuts="Control+ArrowUp"
                      [disabled]="!note.pitch"
                      (click)="move(7)"
                    >
                      Plus haut
                    </button>
                  </div>
                </div>

                <div class="control">
                  <span class="j6n-label" id="note-editor-accidental">Altération</span>
                  <div
                    class="j6n-segmented"
                    role="radiogroup"
                    aria-labelledby="note-editor-accidental"
                  >
                    @for (accidental of accidentals; track accidental) {
                      <input
                        type="radio"
                        name="note-editor-accidental"
                        [id]="'note-editor-accidental-' + (accidental ?? 'sans')"
                        [checked]="!!note.pitch && note.accidental === accidental"
                        [disabled]="!note.pitch"
                        (change)="setAccidental(accidental)"
                      />
                      <label
                        [for]="'note-editor-accidental-' + (accidental ?? 'sans')"
                        [attr.aria-label]="accidental ? accidentalNames[accidental] : null"
                        >{{ accidental ? accidentalSigns[accidental] : 'sans' }}</label
                      >
                    }
                  </div>
                </div>

                <div class="control">
                  <span class="j6n-label" id="note-editor-figure">Figure</span>
                  <div class="figure">
                    <div
                      class="j6n-segmented"
                      role="radiogroup"
                      aria-labelledby="note-editor-figure"
                    >
                      @for (type of types; track type) {
                        <input
                          type="radio"
                          name="note-editor-figure"
                          [id]="'note-editor-figure-' + type"
                          [checked]="note.type === type"
                          (change)="setFigure(type, note.dots)"
                        />
                        <label [for]="'note-editor-figure-' + type">{{ figureNames[type] }}</label>
                      }
                    </div>
                    <label class="j6n-check">
                      <input
                        type="checkbox"
                        aria-keyshortcuts="."
                        [checked]="note.dots > 0"
                        [disabled]="!note.type"
                        (change)="toggleDot()"
                      />
                      Pointée
                    </label>
                  </div>
                </div>

                <div class="control">
                  <span class="j6n-label" id="note-editor-add">Ajouter</span>
                  <div class="buttons" role="group" aria-labelledby="note-editor-add">
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                      aria-keyshortcuts="Plus Insert"
                      (click)="insert('note', 'after')"
                    >
                      Note après
                    </button>
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                      aria-keyshortcuts="0"
                      (click)="insert('rest', 'after')"
                    >
                      Silence après
                    </button>
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                      (click)="insert('note', 'before')"
                    >
                      Note avant
                    </button>
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                      (click)="insert('rest', 'before')"
                    >
                      Silence avant
                    </button>
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                      [disabled]="!note.pitch || note.grace"
                      (click)="addToChord()"
                    >
                      Note à l’accord
                    </button>
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                      (click)="addMeasure()"
                    >
                      Mesure après
                    </button>
                  </div>
                </div>
              </div>
            }

            <div class="footer">
              @if (facts(); as note) {
                <div class="buttons">
                  <button
                    type="button"
                    class="j6n-btn j6n-btn--ghost j6n-btn--sm"
                    aria-keyshortcuts="Delete"
                    (click)="remove()"
                  >
                    {{ removeLabel(note) }}
                  </button>
                  @if (performance()?.notes?.length) {
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--ghost j6n-btn--sm"
                      [attr.aria-pressed]="playing()"
                      (click)="listen()"
                    >
                      {{ playing() ? 'Arrêter' : 'Écouter la mesure' }}
                    </button>
                  }
                  <button
                    type="button"
                    class="j6n-btn j6n-btn--ghost j6n-btn--sm"
                    aria-keyshortcuts="ArrowLeft"
                    (click)="go(-1)"
                  >
                    Note précédente
                  </button>
                  <button
                    type="button"
                    class="j6n-btn j6n-btn--ghost j6n-btn--sm"
                    aria-keyshortcuts="ArrowRight"
                    (click)="go(1)"
                  >
                    Note suivante
                  </button>
                </div>
              }
              <label class="goto">
                Aller à la mesure
                <input
                  type="number"
                  class="j6n-input"
                  inputmode="numeric"
                  min="1"
                  (change)="goTo($event)"
                />
              </label>
              <details class="keys" id="note-editor-keys">
                <summary>Raccourcis clavier</summary>
                <ul>
                  <li><kbd>←</kbd> <kbd>→</kbd> note précédente, suivante</li>
                  <li><kbd>↑</kbd> <kbd>↓</kbd> un degré plus haut, plus bas (do vers ré)</li>
                  <li><kbd>Ctrl</kbd> + <kbd>↑</kbd> <kbd>↓</kbd> une octave</li>
                  <li>
                    <kbd>7</kbd> ronde, <kbd>6</kbd> blanche, <kbd>5</kbd> noire,
                    <kbd>4</kbd> croche, <kbd>3</kbd> double, <kbd>2</kbd> triple ;
                    <kbd>.</kbd> pointée
                  </li>
                  <li>
                    <kbd>+</kbd> (ou <kbd>Inser</kbd>) ajouter une note après, <kbd>0</kbd> un
                    silence après, de la même figure
                  </li>
                  <li><kbd>Suppr</kbd> supprimer ; <kbd>Ctrl</kbd> + <kbd>Z</kbd> annuler</li>
                </ul>
              </details>
            </div>
          </div>

          <div #pane class="fullscreen-pane score-scroll">
            @switch (rendering().kind) {
              @case ('loading') {
                <div class="j6n-progress j6n-progress--indeterminate" aria-label="Gravure en cours">
                  <span class="j6n-progress__bar"></span>
                </div>
              }
              @case ('error') {
                <div class="j6n-alert j6n-alert--warning" role="status">
                  <div class="j6n-alert__body">{{ errorText() }}</div>
                </div>
              }
            }
            <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events -- au clavier, les touches de la fenêtre (flèches, figures) et « Aller à la mesure » -->
            <div
              #score
              class="score"
              tabindex="0"
              role="application"
              aria-label="Gravure : touchez une note pour la choisir"
              aria-describedby="note-editor-selection note-editor-keys"
              (click)="pick($event)"
            >
              @for (url of urls(); track $index) {
                <div class="score-frame">
                  <img
                    class="score-page"
                    [src]="url"
                    [attr.data-page]="$index"
                    [alt]="'Gravure, page ' + ($index + 1) + ' sur ' + urls().length"
                    (load)="reveal()"
                  />
                  @if (selectedPlace(); as place) {
                    @if (place.page === $index) {
                      <span
                        #selectedMark
                        class="selected"
                        aria-hidden="true"
                        [style.left.%]="place.box.x * 100"
                        [style.top.%]="place.box.y * 100"
                        [style.width.%]="place.box.width * 100"
                        [style.height.%]="place.box.height * 100"
                      ></span>
                    }
                  }
                </div>
              }
            </div>
            <p class="j6n-hint">
              En rouge : les mesures dont la durée ne correspond pas au chiffrage. Octaves comptées
              à la française (do 3 au milieu du piano).
            </p>
          </div>
        </section>

        @if (result().originalPages) {
          <section class="fullscreen-pane fullscreen-pane--muted" aria-label="Original déposé">
            <app-original-pages
              [files]="files()"
              [count]="result().originalPages"
              [located]="located()"
            />
          </section>
        }
      </div>
    </dialog>
  `,
  styles: `
    .header-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--j6n-space-2);
    }
    @media (max-width: 30rem) {
      .header-actions .j6n-btn {
        padding-inline: var(--j6n-space-3);
      }
    }
    .leaving {
      flex: 1 1 100%;
    }
    .leaving__actions,
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--j6n-space-2);
    }
    .leaving__actions {
      margin-top: var(--j6n-space-2);
    }
    /* la gravure prend la plus grande part ; l'original, le reste */
    .is-split {
      grid-template-rows: minmax(0, 5fr) minmax(0, 2fr);
    }
    @media (min-width: 48rem) {
      .is-split {
        grid-template-rows: minmax(0, 1fr);
        grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      }
      .score-pane + .fullscreen-pane {
        border-inline-start: 1px solid var(--j6n-border);
      }
    }
    /* les commandes restent en place, seule la gravure défile */
    .score-pane {
      display: grid;
      grid-template-rows: fit-content(60%) minmax(0, 1fr);
      min-height: 0;
    }
    .toolbar {
      display: grid;
      gap: var(--j6n-space-3);
      overflow: auto;
      padding: var(--j6n-space-3) var(--j6n-space-4);
      border-block-end: 1px solid var(--j6n-border);
      background: var(--j6n-surface);
    }
    .score-scroll {
      display: grid;
      align-content: start;
      gap: var(--j6n-space-3);
    }
    .selection {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--j6n-space-2) var(--j6n-space-3);
    }
    .selection p {
      margin: 0;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: var(--j6n-space-3) var(--j6n-space-5);
    }
    .control {
      display: grid;
      align-content: start;
      gap: var(--j6n-space-1);
    }
    .j6n-segmented {
      flex-wrap: wrap;
    }
    .j6n-segmented label {
      min-height: 32px;
      padding-inline: var(--j6n-space-3);
    }
    .j6n-segmented input:disabled + label {
      cursor: not-allowed;
      opacity: 0.5;
    }
    .figure {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--j6n-space-3);
    }
    /* téléphone : une ligne par réglage, son nom à gauche, ses choix défilent */
    @media (max-width: 47.99rem) {
      .controls {
        display: grid;
        gap: var(--j6n-space-2);
      }
      .control {
        grid-template-columns: 5.5rem minmax(0, 1fr);
        align-items: center;
      }
      .figure {
        flex-wrap: nowrap;
        min-width: 0;
      }
      .j6n-segmented {
        flex-wrap: nowrap;
        min-width: 0;
        overflow-x: auto;
      }
      .j6n-segmented label {
        flex: none;
      }
    }
    .footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--j6n-space-2) var(--j6n-space-5);
    }
    .goto {
      display: inline-flex;
      align-items: center;
      gap: var(--j6n-space-2);
    }
    .goto input {
      width: 5rem;
    }
    .keys {
      font-size: var(--j6n-text-sm);
      color: var(--j6n-text-muted);
    }
    @media (pointer: coarse) {
      .keys {
        display: none;
      }
    }
    .keys ul {
      margin: var(--j6n-space-2) 0 0;
      padding-inline-start: var(--j6n-space-4);
    }
    kbd {
      font-family: var(--j6n-font-mono), monospace;
      font-size: var(--j6n-text-xs);
    }
    .score {
      display: grid;
      gap: var(--j6n-space-3);
      border-radius: var(--j6n-radius-md);
    }
    .score:focus-visible {
      outline: none;
      box-shadow: var(--j6n-ring);
    }
    .score-frame {
      position: relative;
    }
    .score-page {
      display: block;
      width: 100%;
      background: #fff;
      border: 1px solid var(--j6n-border);
      border-radius: var(--j6n-radius-md);
      cursor: pointer;
    }
    .selected {
      position: absolute;
      scroll-margin: var(--j6n-space-6);
      border-radius: var(--j6n-radius-pill);
      background: color-mix(in oklab, var(--j6n-accent) 22%, transparent);
      box-shadow: 0 0 0 2px var(--j6n-accent);
      pointer-events: none;
    }
  `,
})
export class NoteEditor {
  /** MusicXML reconnu (ou déjà corrigé) de la partie. */
  readonly musicXml = input.required<string>();
  readonly result = input.required<JobResult>();
  readonly files = input.required<JobFiles>();
  /** Mesure dont la première note est choisie à l'ouverture (celle d'une anomalie). */
  readonly measure = input<number | null>(null);
  /** MusicXML corrigé, à envoyer au serveur. */
  readonly corrected = output<File>();
  readonly closed = output<void>();

  protected readonly steps = STEPS;
  protected readonly types = NOTE_TYPES;
  protected readonly accidentals: readonly (Accidental | null)[] = [null, ...ACCIDENTALS];
  protected readonly stepNames = STEP_NAMES;
  protected readonly figureNames = FIGURE_NAMES;
  protected readonly accidentalNames = ACCIDENTAL_NAMES;
  protected readonly accidentalSigns = ACCIDENTAL_SIGNS;
  protected readonly noteName = noteName;

  /** Partition reçue ; `null` si elle ne se lit pas. */
  private readonly initial = computed(() => {
    try {
      return ScoreDraft.parse(this.musicXml());
    } catch {
      return null;
    }
  });
  protected readonly draft = linkedSignal(() => this.initial());
  /** Corrections faites, de la plus ancienne à la plus récente, pour les annuler. */
  protected readonly history = signal<readonly Undoable[]>([]);
  protected readonly selected = linkedSignal(() => {
    const measure = this.measure();
    return measure === null ? null : (this.initial()?.firstOf(String(measure)) ?? null);
  });
  protected readonly facts = computed(() => {
    const id = this.selected();
    return id ? (this.draft()?.facts(id) ?? null) : null;
  });
  protected readonly fill = computed(() => {
    const id = this.selected();
    return id ? (this.draft()?.fill(id) ?? null) : null;
  });
  /** Mesure de la note choisie, encadrée sur l'original (d'après son numéro de départ : une
   * mesure ajoutée n'y est pas). */
  protected readonly located = computed(() => {
    const source = this.facts()?.sourceMeasure;
    return source
      ? (this.result().measures.find((box) => String(box.measure) === source) ?? null)
      : null;
  });
  protected readonly leaving = signal(false);
  protected readonly playing = signal(false);

  protected readonly rendering = signal<Rendering>({ kind: 'loading' });
  private readonly pages = svgPages();
  protected readonly urls = this.pages.urls;
  private readonly places = signal<NotePlace[]>([]);
  protected readonly selectedPlace = computed(
    () => this.places().find(({ id }) => id === this.selected()) ?? null,
  );
  protected readonly performance = signal<Performance | null>(null);
  /** Identifiant Verovio de chaque mesure, par numéro, pour l'écouter. */
  private readonly measureIds = signal<ReadonlyMap<string, string>>(new Map());

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly pane = viewChild.required<ElementRef<HTMLElement>>('pane');
  private readonly score = viewChild.required<ElementRef<HTMLElement>>('score');
  private readonly selectedMark = viewChild<ElementRef<HTMLElement>>('selectedMark');
  private readonly load = inject(SCORE_ENGINE);
  private readonly player = new ScorePlayer(inject(AUDIO_CONTEXT));
  private run = 0;

  constructor() {
    afterNextRender(() => {
      this.dialog().nativeElement.showModal();
      // les raccourcis répondent tout de suite
      this.score().nativeElement.focus({ preventScroll: true });
    });
    effect(() => {
      const draft = this.draft();
      if (draft) {
        void this.render(draft);
      } else {
        this.rendering.set({ kind: 'error', message: UNREADABLE });
      }
    });
    afterRenderEffect(() => {
      this.selected();
      this.reveal();
    });
    inject(DestroyRef).onDestroy(() => this.player.stop());
  }

  /** Garde la note choisie sous les yeux, aussi quand sa page regravée finit de s'afficher. */
  protected reveal(): void {
    this.selectedMark()?.nativeElement.scrollIntoView?.({ block: 'nearest' });
  }

  protected errorText(): string {
    const rendering = this.rendering();
    return rendering.kind === 'error' ? rendering.message : '';
  }

  protected filled(fill: MeasureFill): boolean {
    return fill.actual === fill.expected || (fill.edge && fill.actual < fill.expected);
  }

  protected fillLabel(fill: MeasureFill): string {
    return fill.actual === fill.expected
      ? `Mesure complète : ${quartersLabel(fill.actual)}`
      : `${quartersLabel(fill.actual)} au lieu de ${quartersLabel(fill.expected)}`;
  }

  protected removeLabel(note: NoteFacts): string {
    if (!note.pitch) {
      return 'Supprimer le silence';
    }
    return note.chord > 1 ? 'Retirer de l’accord' : 'Remplacer par un silence';
  }

  /** Note touchée sur une page de la gravure. */
  protected pick(event: MouseEvent): void {
    const image = (event.target as Element).closest<HTMLElement>('img[data-page]');
    if (!image) {
      return;
    }
    const { left, top, width, height } = image.getBoundingClientRect();
    const id =
      width && height
        ? noteAt(
            this.places(),
            Number(image.dataset['page']),
            (event.clientX - left) / width,
            (event.clientY - top) / height,
          )
        : null;
    if (id) {
      this.select(id);
      this.score().nativeElement.focus({ preventScroll: true });
    }
  }

  protected go(offset: number): void {
    const ids = this.draft()?.ids() ?? [];
    const next = ids[ids.indexOf(this.selected() ?? '') + offset];
    if (next) {
      this.select(next);
    }
  }

  protected goTo(event: Event): void {
    const id = this.draft()?.firstOf((event.target as HTMLInputElement).value.trim());
    if (id) {
      this.select(id);
    }
  }

  protected setStep(step: Step): void {
    this.apply((draft, id) => draft.withStep(id, step));
  }

  protected move(degrees: number): void {
    this.apply((draft, id) => draft.moved(id, degrees));
  }

  protected setAccidental(accidental: Accidental | null): void {
    this.apply((draft, id) => draft.withAccidental(id, accidental));
  }

  protected setFigure(type: NoteType, dots: number): void {
    this.apply((draft, id) => draft.withDuration(id, type, dots));
  }

  protected toggleDot(): void {
    const note = this.facts();
    if (note?.type) {
      this.setFigure(note.type, note.dots > 0 ? 0 : 1);
    }
  }

  protected remove(): void {
    this.apply((draft, id) => draft.without(id));
  }

  protected insert(kind: 'note' | 'rest', placement: Placement): void {
    this.apply((draft, id) => draft.inserted(id, kind, placement));
  }

  protected addToChord(): void {
    this.apply((draft, id) => draft.withChordNote(id));
  }

  protected addMeasure(): void {
    this.apply((draft, id) => draft.withMeasureAfter(id));
  }

  protected undo(): void {
    const last = this.history().at(-1);
    if (last) {
      this.history.update((history) => history.slice(0, -1));
      this.draft.set(last.draft);
      this.selected.set(last.selected);
    }
  }

  /** Écoute la mesure de la note choisie, jusqu'à la suivante. */
  protected listen(): void {
    const measure = this.measureIds().get(this.facts()?.measure ?? '');
    const performance = this.performance();
    const start = performance?.measures.find(({ id }) => id === measure);
    if (this.playing() || !performance || !start) {
      this.stopListening();
      return;
    }
    this.playing.set(true);
    this.player.play(performance, {
      from: start.start,
      onMeasure: (id) => {
        if (id !== measure) {
          this.stopListening();
        }
      },
      onEnd: () => this.stopListening(),
    });
  }

  protected save(): void {
    const draft = this.draft();
    if (draft && this.history().length) {
      this.corrected.emit(
        new File([draft.file()], 'correction.musicxml', {
          type: 'application/vnd.recordare.musicxml+xml',
        }),
      );
      this.close();
    }
  }

  /** Quitter : sans corrections en cours, aussitôt ; sinon, après confirmation. */
  protected quit(): void {
    if (this.history().length && !this.leaving()) {
      this.leaving.set(true);
    } else {
      this.close();
    }
  }

  /** Échap : comme « Quitter ». */
  protected cancel(event: Event): void {
    if (this.history().length) {
      event.preventDefault();
      this.leaving.set(true);
    }
  }

  protected close(): void {
    this.stopListening();
    this.dialog().nativeElement.close();
  }

  /** Raccourcis de la fenêtre ; les champs (boutons radio, numéro de mesure) gardent leurs touches. */
  protected key(event: KeyboardEvent): void {
    if ((event.target as Element).closest('input, select, textarea')) {
      return;
    }
    const command = this.command(event);
    if (command) {
      event.preventDefault();
      command();
    }
  }

  private command(event: KeyboardEvent): (() => void) | null {
    const control = event.ctrlKey || event.metaKey;
    if (event.altKey) {
      return null;
    }
    if (control && event.key.toLowerCase() === 'z') {
      return () => this.undo();
    }
    const moves: Record<string, () => void> = {
      ArrowRight: () => this.go(1),
      ArrowLeft: () => this.go(-1),
    };
    // sans note choisie, → prend la première ; les autres touches gardent leur effet (défilement)
    if (!this.selected()) {
      return moves[event.key] ?? null;
    }
    const figure = FIGURE_KEYS[event.key];
    if (figure && !control) {
      return () => this.setFigure(figure, this.facts()?.dots ?? 0);
    }
    const commands: Record<string, () => void> = {
      ...moves,
      ArrowUp: () => this.move(control ? 7 : 1),
      ArrowDown: () => this.move(control ? -7 : -1),
      Delete: () => this.remove(),
      Backspace: () => this.remove(),
      '.': () => this.toggleDot(),
      '+': () => this.insert('note', 'after'),
      Insert: () => this.insert('note', 'after'),
      '0': () => this.insert('rest', 'after'),
    };
    return commands[event.key] ?? null;
  }

  private select(id: string): void {
    this.stopListening();
    this.selected.set(id);
  }

  /** Applique une correction à la note choisie, en gardant de quoi l'annuler. */
  private apply(change: (draft: ScoreDraft, id: string) => ScoreDraft | Revision): void {
    const draft = this.draft();
    const id = this.selected();
    if (!draft || !id) {
      return;
    }
    const outcome = change(draft, id);
    const next = outcome instanceof ScoreDraft ? outcome : outcome.draft;
    if (next === draft) {
      return;
    }
    this.stopListening();
    this.history.update((history) => [...history, { draft, selected: id }]);
    this.draft.set(next);
    if (!(outcome instanceof ScoreDraft)) {
      this.selected.set(outcome.selected);
    }
  }

  private stopListening(): void {
    this.player.stop();
    this.playing.set(false);
  }

  /** Grave le brouillon dans le navigateur ; les pages précédentes restent jusqu'aux nouvelles. */
  private async render(draft: ScoreDraft): Promise<void> {
    const run = ++this.run;
    try {
      const engine = await this.load();
      const width = this.pane().nativeElement.clientWidth || 720;
      const { pages, performance } = engine.render(draft.engraving(), width);
      if (run !== this.run) {
        return;
      }
      const unfilled = draft.unfilled().map(Number).filter(Number.isFinite);
      this.pages.show(pages.map((svg) => highlightMeasures(svg, unfilled)));
      this.places.set(notePlaces(pages));
      this.measureIds.set(
        new Map([...measurePlaces(pages)].reverse().map(([id, place]) => [place.n ?? '', id])),
      );
      this.performance.set(performance);
      this.rendering.set({ kind: 'ready' });
    } catch {
      if (run === this.run) {
        this.rendering.set({ kind: 'error', message: UNREADABLE });
      }
    }
  }
}
