import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  input,
  viewChild,
} from '@angular/core';
import { MeasureBox } from '../core/api.models';
import { JobFiles } from '../core/job-files';

/**
 * Pages de l'original déposé, l'une sous l'autre (chacune s'ouvre en grand dans un onglet). La
 * mesure `located` y est encadrée, assombrissant le reste, et amenée sous les yeux.
 */
@Component({
  selector: 'app-original-pages',
  template: `
    <p class="j6n-sr-only" aria-live="polite">
      @if (located(); as box) {
        Mesure {{ box.measure }} encadrée, page {{ box.page }}.
      }
    </p>
    @for (page of pages(); track page) {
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
  `,
  styles: `
    :host {
      display: grid;
      align-content: start;
      gap: var(--j6n-space-3);
    }
    img {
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
export class OriginalPages {
  readonly files = input.required<JobFiles>();
  /** Nombre de pages de l'original. */
  readonly count = input.required<number>();
  /** Mesure à encadrer. */
  readonly located = input<MeasureBox | null>(null);

  protected readonly pages = computed(() =>
    Array.from({ length: this.count() }, (_, index) => index + 1),
  );
  private readonly locatedMark = viewChild<ElementRef<HTMLElement>>('locatedMark');

  constructor() {
    // à chaque nouvelle mesure encadrée, une fois le cadre posé sur sa page
    afterRenderEffect(() => {
      if (this.located()) {
        this.locatedMark()?.nativeElement.scrollIntoView?.({ block: 'center' });
      }
    });
  }
}
