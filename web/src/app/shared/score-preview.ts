import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { measureAt, MeasurePlace, measurePlaces } from './measure-places';
import { AUDIO_CONTEXT, ScorePlayer } from './score-player';
import { svgPages } from './svg-pages';
import { highlightMeasures, Performance, SCORE_ENGINE } from './verovio';

type State =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string };

const SPEEDS = [
  { value: 0.6, label: 'Lent' },
  { value: 1, label: 'Normal' },
] as const;

/**
 * Aperçu à l'écran du MusicXML reconnu (Verovio), mesures signalées en rouge. On peut l'écouter :
 * la mesure jouée est surlignée et suivie, et un appui sur une mesure fait écouter à partir d'elle.
 */
@Component({
  selector: 'app-score-preview',
  template: `
    @switch (state().kind) {
      @case ('loading') {
        <div class="j6n-stack j6n-gap-2" aria-live="polite">
          <div class="j6n-progress j6n-progress--indeterminate" aria-hidden="true">
            <span class="j6n-progress__bar"></span>
          </div>
          <p class="j6n-muted">Gravure de l'aperçu…</p>
        </div>
      }
      @case ('error') {
        <div class="j6n-alert j6n-alert--warning" role="status">
          <div class="j6n-alert__body">{{ errorText() }}</div>
        </div>
      }
      @case ('ready') {
        @if (performance()?.notes?.length) {
          <div class="player" role="group" aria-label="Écoute">
            <button
              type="button"
              class="j6n-btn j6n-btn--secondary j6n-btn--sm"
              [attr.aria-pressed]="playing()"
              (click)="toggle()"
            >
              {{ playing() ? 'Arrêter' : 'Écouter' }}
            </button>
            <label class="from">
              depuis la mesure
              <input
                type="number"
                class="j6n-input"
                inputmode="numeric"
                min="1"
                [value]="from()"
                (change)="from.set(asMeasure($event))"
              />
            </label>
            <div class="j6n-segmented" role="radiogroup" aria-label="Vitesse">
              @for (option of speeds; track option.value) {
                <input
                  type="radio"
                  [id]="'vitesse-' + option.value + '-' + uid"
                  [name]="'vitesse-' + uid"
                  [checked]="speed() === option.value"
                  (change)="changeSpeed(option.value)"
                />
                <label [for]="'vitesse-' + option.value + '-' + uid">{{ option.label }}</label>
              }
            </div>
            <span class="j6n-muted" aria-live="polite">
              @if (playing() && currentPlace()?.n; as n) {
                Mesure {{ n }}
              } @else {
                Touchez une mesure pour l’écouter à partir d’elle.
              }
            </span>
          </div>
        }
        <div class="score-pages">
          @for (url of urls(); track $index) {
            <div class="score-frame">
              <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- raccourci au pointeur ; au clavier, le champ « depuis la mesure » -->
              <img
                class="score-page"
                [src]="url"
                [alt]="'Aperçu, page ' + ($index + 1) + ' sur ' + urls().length"
                (click)="playFromPoint($index, $event)"
              />
              @if (currentPlace(); as place) {
                @if (place.page === $index) {
                  <div
                    #playingMark
                    class="playing"
                    aria-hidden="true"
                    [style.left.%]="place.box.x * 100"
                    [style.top.%]="place.box.y * 100"
                    [style.width.%]="place.box.width * 100"
                    [style.height.%]="place.box.height * 100"
                  ></div>
                }
              }
            </div>
          }
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .player {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--j6n-space-2, 0.5rem) var(--j6n-space-3, 0.75rem);
      margin-bottom: var(--j6n-space-3, 0.75rem);
    }
    .from {
      display: inline-flex;
      align-items: center;
      gap: var(--j6n-space-2, 0.5rem);
    }
    .from input {
      width: 5rem;
    }
    .score-pages {
      display: grid;
      gap: var(--j6n-space-4, 1rem);
    }
    .score-frame {
      position: relative;
    }
    .score-page {
      display: block;
      width: 100%;
      background: #fff;
      border-radius: var(--j6n-radius-2, 8px);
      border: 1px solid var(--j6n-border, #ccc);
    }
    .playing {
      position: absolute;
      border-radius: var(--j6n-radius-2, 8px);
      background: color-mix(in oklab, var(--j6n-accent) 18%, transparent);
      box-shadow: inset 0 0 0 2px color-mix(in oklab, var(--j6n-accent) 55%, transparent);
      pointer-events: none;
      transition:
        left 120ms ease,
        top 120ms ease,
        width 120ms ease;
    }
    @media (prefers-reduced-motion: reduce) {
      .playing {
        transition: none;
      }
    }
  `,
})
export class ScorePreview {
  private static count = 0;

  /** MusicXML à graver ; `null` tant qu'il n'est pas chargé. */
  readonly musicXml = input<string | null>(null);
  readonly flagged = input<readonly number[]>([]);

  protected readonly uid = ++ScorePreview.count;
  protected readonly speeds = SPEEDS;
  protected readonly state = signal<State>({ kind: 'idle' });
  protected readonly performance = signal<Performance | null>(null);
  protected readonly playing = signal(false);
  protected readonly speed = signal<number>(1);
  /** Numéro de la mesure où commence l'écoute. */
  protected readonly from = signal(1);
  private readonly places = signal<ReadonlyMap<string, MeasurePlace>>(new Map());
  private readonly current = signal<string | null>(null);
  protected readonly currentPlace = computed(() => {
    const id = this.current();
    return id ? (this.places().get(id) ?? null) : null;
  });
  private readonly pages = svgPages();
  protected readonly urls = this.pages.urls;

  private readonly load = inject(SCORE_ENGINE);
  private readonly player = new ScorePlayer(inject(AUDIO_CONTEXT));
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly playingMark = viewChild<ElementRef<HTMLElement>>('playingMark');
  private run = 0;

  constructor() {
    effect(() => {
      const xml = this.musicXml();
      const flagged = this.flagged();
      if (xml) {
        void this.render(xml, flagged);
      }
    });
    // la mesure jouée reste visible, y compris dans un panneau qui défile
    effect(() => {
      const mark = this.playingMark()?.nativeElement;
      if (mark && typeof mark.scrollIntoView === 'function') {
        mark.scrollIntoView({ block: 'nearest', behavior: smoothScroll() });
      }
    });
    inject(DestroyRef).onDestroy(() => this.player.stop());
  }

  protected errorText(): string {
    const state = this.state();
    return state.kind === 'error' ? state.message : '';
  }

  protected toggle(): void {
    if (this.playing()) {
      this.stop();
    } else {
      this.play(this.startOf(String(this.from())));
    }
  }

  protected asMeasure(event: Event): number {
    const value = Math.round(Number((event.target as HTMLInputElement).value));
    return Number.isFinite(value) && value >= 1 ? value : 1;
  }

  /** Nouvelle vitesse : l'écoute en cours reprend au début de la mesure jouée. */
  protected changeSpeed(speed: number): void {
    this.speed.set(speed);
    const performance = this.performance();
    const current = this.current();
    if (this.playing() && performance) {
      const measure = performance.measures.find(({ id }) => id === current);
      this.play(measure?.start ?? 0);
    }
  }

  protected playFromPoint(page: number, event: MouseEvent): void {
    const image = event.currentTarget as HTMLElement;
    const { width, height } = image.getBoundingClientRect();
    if (!width || !height) {
      return;
    }
    const id = measureAt(this.places(), page, event.offsetX / width, event.offsetY / height);
    const measure = this.performance()?.measures.find((start) => start.id === id);
    if (measure) {
      const n = Number(this.places().get(measure.id)?.n);
      if (n >= 1) {
        this.from.set(n);
      }
      this.play(measure.start);
    }
  }

  /** Début de la mesure qui porte ce numéro (la première, s'il revient), sinon du morceau. */
  private startOf(n: string): number {
    const places = this.places();
    return this.performance()?.measures.find(({ id }) => places.get(id)?.n === n)?.start ?? 0;
  }

  private play(from: number): void {
    const performance = this.performance();
    if (!performance) {
      return;
    }
    this.playing.set(true);
    this.player.play(performance, {
      from,
      speed: this.speed(),
      onMeasure: (id) => this.current.set(id),
      onEnd: () => this.stop(),
    });
  }

  private stop(): void {
    this.player.stop();
    this.playing.set(false);
    this.current.set(null);
  }

  private async render(xml: string, flagged: readonly number[]): Promise<void> {
    const run = ++this.run;
    this.stop();
    this.state.set({ kind: 'loading' });
    try {
      const engine = await this.load();
      const width = this.host.nativeElement.clientWidth || 720;
      const { pages, performance } = engine.render(xml, width);
      if (run !== this.run) {
        return;
      }
      this.pages.show(pages.map((svg) => highlightMeasures(svg, flagged)));
      this.places.set(measurePlaces(pages));
      this.performance.set(performance);
      this.state.set({ kind: 'ready' });
    } catch {
      if (run === this.run) {
        this.state.set({
          kind: 'error',
          message: "L'aperçu n'a pas pu être gravé dans le navigateur. Le PDF reste disponible.",
        });
      }
    }
  }
}

function smoothScroll(): ScrollBehavior {
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return reduced ? 'auto' : 'smooth';
}
