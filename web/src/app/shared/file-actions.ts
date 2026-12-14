import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { JobFilePart } from '../core/api.models';
import { isPartDeletable } from '../core/jobs.service';
import { filePartLabel } from '../core/labels';
import { ConfirmButton } from './confirm-button';

/**
 * Actions sur toutes les parties tirées d'un même fichier : télécharger leurs PDF en une archive,
 * publier celles qui sont prêtes (après relecture de celles à vérifier), supprimer le fichier
 * entier. Rien pour un fichier d'une seule partie.
 */
@Component({
  selector: 'app-file-actions',
  imports: [ConfirmButton],
  template: `
    @if (parts().length > 1) {
      <div class="file-actions j6n-stack j6n-gap-3" role="group" aria-label="Toutes les parties">
        @if (publishable().length && toReview().length) {
          <label class="j6n-check">
            <input type="checkbox" [checked]="checked()" (change)="review($event)" />
            J’ai relu {{ names(toReview()) }} et
            {{ toReview().length > 1 ? 'elles sont' : 'elle est' }} jouable{{
              toReview().length > 1 ? 's' : ''
            }}.
          </label>
        }
        @if (publishable().length && inProgress()) {
          <p class="j6n-muted">Tout publier sera possible une fois chaque partie traitée.</p>
        }
        <div class="file-actions__row">
          @if (publishable().length) {
            <button
              type="button"
              class="j6n-btn j6n-btn--sm"
              [class.is-loading]="publishing()"
              [disabled]="publishing() || inProgress() || (toReview().length > 0 && !checked())"
              (click)="publishAll.emit()"
            >
              Publier {{ count(publishable().length) }}
            </button>
          }
          @if (ready().length) {
            <a class="j6n-btn j6n-btn--secondary j6n-btn--sm" [href]="archiveUrl()" download>
              {{ archiveLabel() }}
            </a>
          }
          @if (deletable()) {
            <app-confirm-button
              label="Supprimer le fichier entier"
              [confirmLabel]="'Confirmer : supprimer ' + count(parts().length)"
              (confirmed)="deleteAll.emit()"
            />
          }
        </div>
      </div>
    }
  `,
  styles: `
    .file-actions__row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--j6n-space-2) var(--j6n-space-3);
    }
    p,
    label {
      margin: 0;
    }
  `,
})
export class FileActions {
  readonly parts = input.required<JobFilePart[]>();
  readonly archiveUrl = input.required<string>();
  readonly publishing = input(false);
  readonly publishAll = output<void>();
  readonly deleteAll = output<void>();

  protected readonly ready = computed(() =>
    this.parts().filter((part) => part.status === 'SUCCEEDED'),
  );
  protected readonly publishable = computed(() => this.ready().filter((part) => !part.published));
  protected readonly toReview = computed(() =>
    this.publishable().filter((part) => part.needsReview),
  );
  protected readonly inProgress = computed(() =>
    this.parts().some((part) => part.status === 'PENDING' || part.status === 'RUNNING'),
  );
  protected readonly deletable = computed(() => this.parts().every(isPartDeletable));
  protected readonly archiveLabel = computed(() => {
    const ready = this.ready().length;
    if (ready === this.parts().length) {
      return 'Télécharger toutes les parties (ZIP)';
    }
    return ready > 1
      ? `Télécharger les ${ready} parties prêtes (ZIP)`
      : 'Télécharger la partie prête (ZIP)';
  });
  /** Relecture confirmée, à refaire quand les parties à relire changent. */
  protected readonly checked = linkedSignal({
    source: () =>
      this.toReview()
        .map((part) => part.id)
        .join(),
    computation: () => false,
  });

  protected review(event: Event): void {
    this.checked.set((event.target as HTMLInputElement).checked);
  }

  protected count(parts: number): string {
    return parts > 1 ? `les ${parts} parties` : 'la partie';
  }

  protected names(parts: JobFilePart[]): string {
    const labels = parts.map(filePartLabel);
    return labels.length > 1
      ? `${labels.slice(0, -1).join(', ')} et ${labels[labels.length - 1]}`
      : labels[0];
  }
}
