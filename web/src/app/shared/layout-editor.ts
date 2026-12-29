import {
  Component,
  computed,
  effect,
  inject,
  InjectionToken,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import {
  AUTOMATIC_LAYOUT,
  Bounds,
  EngravingRequest,
  EngravingRules,
  JobResult,
  LayoutSettings,
  Orientation,
  ORIENTATIONS,
} from '../core/api.models';
import { engravingSource, fitSinglePage, ResolvedLayout, verovioOptions } from '../core/engraving';
import { EngravingRulesService } from '../core/engraving-rules.service';
import { orientationLabel, pagesLabel } from '../core/labels';
import { svgPages } from './svg-pages';
import { SCORE_ENGINE } from './verovio';

/** Délai avant de regraver l'aperçu : on ne grave pas à chaque cran du curseur. */
export const PREVIEW_DELAY = new InjectionToken<number>('PREVIEW_DELAY', {
  providedIn: 'root',
  factory: () => 250,
});

type Preview = 'loading' | 'ready' | 'error';

/**
 * Réglages de mise en page d'une partie reconnue, sens par sens : taille de la musique, espacement
 * entre les lignes, mesures par ligne, ou tout calculé pour tenir sur une seule page. L'aperçu est gravé dans le navigateur avec les options du
 * worker, page A5 comprise ; « Regraver » demande au serveur les nouveaux PDF des deux sens.
 */
@Component({
  selector: 'app-layout-editor',
  template: `
    <div class="j6n-stack j6n-gap-4">
      <div class="j6n-segmented is-fluid" role="radiogroup" aria-label="Sens de la page">
        @for (option of orientations; track option) {
          <input
            type="radio"
            [id]="'layout-' + option"
            name="layout-orientation"
            [value]="option"
            [checked]="orientation() === option"
            (change)="orientation.set(option)"
          />
          <label [for]="'layout-' + option">A5 {{ orientationLabel(option) }}</label>
        }
      </div>

      @if (rules(); as rules) {
        <div class="j6n-card settings">
          <div class="single-page j6n-stack j6n-gap-1">
            <label class="j6n-toggle">
              <input
                id="layout-single-page"
                type="checkbox"
                role="switch"
                aria-describedby="layout-single-page-hint"
                [checked]="layout().singlePage"
                (change)="singlePage($event)"
              />
              <span class="j6n-toggle__track"></span>
              Tout sur une seule page
            </label>
            <p class="j6n-hint" id="layout-single-page-hint">
              Taille de la musique, écart entre les notes et entre les lignes sont calculés ensemble
              pour la page la plus lisible possible.
            </p>
          </div>
          @if (!layout().singlePage) {
            <div class="j6n-range-field">
              <div class="j6n-range-field__top">
                <label class="j6n-label" for="layout-staff">Taille de la musique</label>
                <span class="j6n-range-field__value">{{ mm(staffHeight()) }} mm</span>
              </div>
              <input
                id="layout-staff"
                type="range"
                class="j6n-range"
                step="0.1"
                [min]="rules.staffHeightMm.min"
                [max]="rules.staffHeightMm.max"
                [value]="staffHeight()"
                [style.--_fill]="fill(staffHeight(), rules.staffHeightMm)"
                aria-describedby="layout-staff-hint"
                (input)="change({ staffHeightMm: number($event) })"
              />
              <label class="j6n-toggle">
                <input
                  id="layout-automatic-size"
                  type="checkbox"
                  role="switch"
                  [checked]="layout().staffHeightMm === null"
                  (change)="automaticSize($event)"
                />
                <span class="j6n-toggle__track"></span>
                Taille automatique
              </label>
              <p class="j6n-hint" id="layout-staff-hint">
                Hauteur de la portée (interligne {{ mm(staffHeight() / 4) }} mm).
                @if (layout().staffHeightMm === null) {
                  Le serveur recalcule la plus grande qui tient sans page de plus ; l’aperçu garde
                  l’actuelle.
                }
              </p>
            </div>

            <div class="j6n-range-field">
              <div class="j6n-range-field__top">
                <label class="j6n-label" for="layout-spacing">Espace entre les lignes</label>
                <span class="j6n-range-field__value"
                  >≥ {{ mm((spacing() * staffHeight()) / 8) }} mm</span
                >
              </div>
              <input
                id="layout-spacing"
                type="range"
                class="j6n-range"
                step="1"
                [min]="rules.systemSpacing.min"
                [max]="rules.systemSpacing.max"
                [value]="spacing()"
                [style.--_fill]="fill(spacing(), rules.systemSpacing)"
                (input)="change({ systemSpacing: number($event) })"
              />
            </div>

            <div class="j6n-field">
              <label class="j6n-label" for="layout-measures">Mesures par ligne</label>
              <select id="layout-measures" class="j6n-select" (change)="measures($event)">
                <option value="" [selected]="layout().measuresPerSystem === null">
                  Automatique
                </option>
                @for (count of measureCounts(); track count) {
                  <option [value]="count" [selected]="layout().measuresPerSystem === count">
                    {{ count }}
                  </option>
                }
              </select>
            </div>
          }
        </div>
      }

      @switch (preview()) {
        @case ('error') {
          <div class="j6n-alert j6n-alert--warning" role="status">
            <div class="j6n-alert__body">
              L’aperçu n’a pas pu être gravé dans le navigateur. La regravure reste possible.
            </div>
          </div>
        }
        @default {
          <p class="pages-count" aria-live="polite">
            @if (urls().length) {
              {{ pagesLabel(urls().length) }} en A5 {{ orientationLabel(orientation()) }}
              <span class="j6n-muted">(actuellement {{ currentPages() }})</span>
              @if (fittedHeight(); as height) {
                · portée de {{ mm(height) }} mm
              }
            }
          </p>
          @if (urls().length && singlePageWarning(); as warning) {
            <div class="j6n-alert j6n-alert--warning" role="status">
              <div class="j6n-alert__body">{{ warning }}</div>
            </div>
          }
          @if (!urls().length) {
            <div class="j6n-progress j6n-progress--indeterminate" aria-hidden="true">
              <span class="j6n-progress__bar"></span>
            </div>
          }
          <div
            class="pages"
            [class.pages--landscape]="orientation() === 'landscape'"
            [class.is-stale]="preview() === 'loading'"
          >
            @for (url of urls(); track $index) {
              <img
                class="sheet"
                [style.aspect-ratio]="pageRatio()"
                [src]="url"
                [alt]="
                  'Aperçu A5 ' +
                  orientationLabel(orientation()) +
                  ', page ' +
                  ($index + 1) +
                  ' sur ' +
                  urls().length
                "
              />
            }
          </div>
        }
      }

      <div class="actions">
        <button type="button" class="j6n-btn" [disabled]="!rules()" (click)="submit()">
          Regraver les PDF
        </button>
        <button type="button" class="j6n-btn j6n-btn--ghost" (click)="cancelled.emit()">
          Annuler
        </button>
      </div>
    </div>
  `,
  styles: `
    .settings {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
      align-items: start;
      gap: var(--j6n-space-5);
    }
    .single-page {
      grid-column: 1 / -1;
    }
    .pages-count {
      margin: 0;
      font-weight: 600;
    }
    .pages {
      display: grid;
      gap: var(--j6n-space-4);
      grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
      align-items: start;
      transition: opacity var(--j6n-dur-2, 0.2s);
    }
    .pages--landscape {
      grid-template-columns: repeat(auto-fill, minmax(24rem, 1fr));
    }
    .pages.is-stale {
      opacity: 0.6;
    }
    /* proportion de la page imposée : la grille ne doit pas étirer le cadre autour du SVG */
    .sheet {
      display: block;
      width: 100%;
      height: auto;
      background: #fff;
      border: 1px solid var(--j6n-border);
      border-radius: var(--j6n-radius-md);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--j6n-space-3);
    }
  `,
})
export class LayoutEditor {
  /** MusicXML reconnu, gravé à nouveau par le worker avec ces réglages. */
  readonly musicXml = input.required<string>();
  /** Gravure actuelle : point de départ des réglages et taille de l'aperçu en automatique. */
  readonly result = input.required<JobResult>();
  readonly engrave = output<EngravingRequest>();
  readonly cancelled = output<void>();

  private readonly load = inject(SCORE_ENGINE);
  private readonly delay = inject(PREVIEW_DELAY);
  private readonly pages = svgPages();
  private run = 0;

  protected readonly orientations = ORIENTATIONS;
  protected readonly orientationLabel = orientationLabel;
  protected readonly pagesLabel = pagesLabel;
  protected readonly urls = this.pages.urls;
  protected readonly preview = signal<Preview>('loading');
  protected readonly rules = signal<EngravingRules | null>(null);
  protected readonly orientation = signal<Orientation>('portrait');

  /** Réglages des deux sens, repris de la gravure actuelle. */
  protected readonly layouts = linkedSignal<EngravingRequest>(() => {
    const { portrait, landscape } = this.result().engravings;
    return {
      portrait: portrait.layout ?? AUTOMATIC_LAYOUT,
      landscape: landscape.layout ?? AUTOMATIC_LAYOUT,
    };
  });
  protected readonly layout = computed(() => this.layouts()[this.orientation()]);
  /**
   * Imposée, sinon celle que le serveur a calculée pour la gravure actuelle, ramenée dans les bornes
   * du curseur (une seule page peut descendre plus bas).
   */
  protected readonly staffHeight = computed(() => {
    const height =
      this.layout().staffHeightMm ?? this.result().engravings[this.orientation()].staffHeightMm;
    const bounds = this.rules()?.staffHeightMm;
    return bounds ? Math.min(Math.max(height, bounds.min), bounds.max) : height;
  });
  /** Portée trouvée pour l'aperçu d'une seule page ; `null` si la partie n'y tient pas. */
  protected readonly fittedHeight = signal<number | null>(null);
  protected readonly singlePageWarning = computed(() => {
    const rules = this.rules();
    if (!rules || !this.layout().singlePage || this.preview() !== 'ready') {
      return '';
    }
    const height = this.fittedHeight();
    if (height === null) {
      return 'Cette partie est trop longue pour une seule page A5 : elle garde la mise en page automatique.';
    }
    return height < rules.staffHeightMm.min
      ? 'La musique est très petite : vérifiez qu’elle se lit une fois imprimée, ou gardez deux pages.'
      : '';
  });
  protected readonly spacing = computed(
    () => this.layout().systemSpacing ?? this.rules()?.systemSpacing.default ?? 0,
  );
  protected readonly measureCounts = computed(() => {
    const bounds = this.rules()?.measuresPerSystem;
    return bounds ? range(bounds.min, bounds.max) : [];
  });
  /** Proportion de la page A5 dans ce sens, d'après les options du worker. */
  protected readonly pageRatio = computed(() => {
    const page = this.rules()?.verovio[this.orientation()];
    return page ? `${String(page['pageWidth'])} / ${String(page['pageHeight'])}` : null;
  });
  protected readonly currentPages = computed(() =>
    pagesLabel(this.result().engravings[this.orientation()].pageCount),
  );

  constructor() {
    inject(EngravingRulesService)
      .get()
      .then(
        (rules) => this.rules.set(rules),
        () => this.preview.set('error'),
      );

    effect((onCleanup) => {
      const rules = this.rules();
      if (!rules) {
        return;
      }
      const xml = this.musicXml();
      const orientation = this.orientation();
      const layout: ResolvedLayout = { ...this.layout(), staffHeightMm: this.staffHeight() };
      this.preview.set('loading');
      const timer = setTimeout(() => this.render(xml, rules, orientation, layout), this.delay);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected change(settings: Partial<LayoutSettings>): void {
    const orientation = this.orientation();
    this.layouts.update((layouts) => ({
      ...layouts,
      [orientation]: { ...layouts[orientation], ...settings },
    }));
  }

  protected singlePage(event: Event): void {
    this.change({ singlePage: (event.target as HTMLInputElement).checked });
  }

  protected automaticSize(event: Event): void {
    const automatic = (event.target as HTMLInputElement).checked;
    this.change({ staffHeightMm: automatic ? null : this.staffHeight() });
  }

  protected measures(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.change({ measuresPerSystem: value === '' ? null : Number(value) });
  }

  protected number(event: Event): number {
    return Number((event.target as HTMLInputElement).value);
  }

  protected mm(value: number): string {
    return value.toFixed(1).replace('.', ',');
  }

  /** Remplissage de la piste du curseur (design-j6n). */
  protected fill(value: number, bounds: Bounds): string {
    return `${((value - bounds.min) / (bounds.max - bounds.min)) * 100}%`;
  }

  protected submit(): void {
    this.engrave.emit(this.layouts());
  }

  private async render(
    xml: string,
    rules: EngravingRules,
    orientation: Orientation,
    layout: ResolvedLayout,
  ): Promise<void> {
    const run = ++this.run;
    try {
      const engine = await this.load();
      const { singlePage } = layout;
      const source = engravingSource(xml, singlePage ? null : layout.measuresPerSystem);
      const fit = singlePage ? fitSinglePage(rules, orientation, source, engine.pageCounter) : null;
      const automatic = { ...AUTOMATIC_LAYOUT, staffHeightMm: layout.staffHeightMm };
      const options =
        fit?.options ?? verovioOptions(rules, orientation, singlePage ? automatic : layout);
      const svgs = engine.engrave(source, options);
      if (run === this.run) {
        this.fittedHeight.set(fit?.staffHeightMm ?? null);
        this.pages.show(svgs);
        this.preview.set('ready');
      }
    } catch {
      if (run === this.run) {
        this.preview.set('error');
      }
    }
  }
}

function range(min: number, max: number): number[] {
  return Array.from({ length: max - min + 1 }, (_, index) => min + index);
}
