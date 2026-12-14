import { booleanAttribute, Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { JobResult, Orientation } from '../core/api.models';
import { JobFiles } from '../core/job-files';
import { orientationLabel, pagesLabel } from '../core/labels';
import { PDF_INLINE } from './pdf-inline';
import { ScorePreview } from './score-preview';

/** PDF dans un sens de page, ou notes reconnues. */
export type View = Orientation | 'apercu';
export const VIEWS: readonly { value: View; label: string }[] = [
  { value: 'portrait', label: 'Vertical' },
  { value: 'landscape', label: 'Horizontal' },
  { value: 'apercu', label: 'Notes reconnues' },
];

/**
 * Gravure d'une partie dans la vue choisie : PDF dans la page (ou lien vers la visionneuse du
 * téléphone), ou notes reconnues avec les mesures signalées. `fill` : occupe toute la hauteur de
 * son conteneur (comparaison en plein écran).
 */
@Component({
  selector: 'app-engraving-pane',
  imports: [ScorePreview],
  host: { '[class.fill]': 'fill()' },
  template: `
    @if (shownPdf(); as orientation) {
      @if (pdfInline) {
        <object
          class="pdf"
          [class.pdf--landscape]="orientation === 'landscape'"
          type="application/pdf"
          [data]="pdfResources()[orientation]"
          [attr.aria-label]="
            'PDF ' + orientationLabel(orientation) + ' de ' + result().metadata.partLabel
          "
        >
          <a class="j6n-btn j6n-btn--secondary" [href]="files().pdfUrl(orientation)" target="_blank"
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
            {{ result().metadata.partLabel }} ·
            {{ pagesLabel(result().engravings[orientation].pageCount) }} A5
            {{ orientationLabel(orientation) }}
          </p>
          <a class="j6n-btn j6n-btn--block" [href]="files().pdfUrl(orientation)" target="_blank"
            >Ouvrir le PDF</a
          >
        </div>
      }
    } @else {
      <div class="j6n-stack j6n-gap-3">
        <p class="j6n-muted">
          @if (flagged().length) {
            Mesures signalées en rouge : {{ flagged().join(', ') }}
          } @else {
            Aucune mesure signalée par le contrôle.
          }
        </p>
        <app-score-preview [musicXml]="musicXml()" [flagged]="flagged()" />
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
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
    :host(.fill) {
      height: 100%;
    }
    :host(.fill) .pdf {
      height: 100%;
      max-height: none;
      aspect-ratio: auto;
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
export class EngravingPane {
  readonly result = input.required<JobResult>();
  readonly files = input.required<JobFiles>();
  readonly view = input.required<View>();
  /** MusicXML reconnu ; `null` tant qu'il n'est pas chargé. */
  readonly musicXml = input<string | null>(null);
  /** Mesures signalées par le contrôle. */
  readonly flagged = input<readonly number[]>([]);
  readonly fill = input(false, { transform: booleanAttribute });

  private readonly sanitizer = inject(DomSanitizer);
  protected readonly pdfInline = inject(PDF_INLINE);
  protected readonly orientationLabel = orientationLabel;
  protected readonly pagesLabel = pagesLabel;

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
}
