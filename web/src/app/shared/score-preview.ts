import { Component, ElementRef, effect, inject, input, signal } from '@angular/core';
import { svgPages } from './svg-pages';
import { highlightMeasures, SCORE_ENGINE } from './verovio';

type State =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string };

/** Aperçu à l'écran du MusicXML reconnu (Verovio), mesures signalées en rouge. */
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
        <div class="score-pages">
          @for (url of urls(); track $index) {
            <img
              class="score-page"
              [src]="url"
              [alt]="'Aperçu, page ' + ($index + 1) + ' sur ' + urls().length"
            />
          }
        </div>
      }
    }
  `,
  styles: `
    .score-pages {
      display: grid;
      gap: var(--j6n-space-4, 1rem);
    }
    .score-page {
      width: 100%;
      background: #fff;
      border-radius: var(--j6n-radius-2, 8px);
      border: 1px solid var(--j6n-border, #ccc);
    }
  `,
})
export class ScorePreview {
  /** MusicXML à graver ; `null` tant qu'il n'est pas chargé. */
  readonly musicXml = input<string | null>(null);
  readonly flagged = input<readonly number[]>([]);

  protected readonly state = signal<State>({ kind: 'idle' });
  private readonly pages = svgPages();
  protected readonly urls = this.pages.urls;

  private readonly load = inject(SCORE_ENGINE);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private run = 0;

  constructor() {
    effect(() => {
      const xml = this.musicXml();
      const flagged = this.flagged();
      if (xml) {
        void this.render(xml, flagged);
      }
    });
  }

  protected errorText(): string {
    const state = this.state();
    return state.kind === 'error' ? state.message : '';
  }

  private async render(xml: string, flagged: readonly number[]): Promise<void> {
    const run = ++this.run;
    this.state.set({ kind: 'loading' });
    try {
      const engine = await this.load();
      const width = this.host.nativeElement.clientWidth || 720;
      const pages = engine.render(xml, width).map((svg) => highlightMeasures(svg, flagged));
      if (run !== this.run) {
        return;
      }
      this.pages.show(pages);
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
