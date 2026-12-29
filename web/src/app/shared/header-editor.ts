import { Component, input, linkedSignal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HeaderRequest, JobResult } from '../core/api.models';
import { InstrumentPicker } from './instrument-picker';

/** Correction de l'en-tête d'une partie prête : la page l'envoie, et la partie est regravée. */
@Component({
  selector: 'app-header-editor',
  imports: [FormsModule, InstrumentPicker],
  template: `
    <form class="j6n-card j6n-stack j6n-gap-4" (ngSubmit)="submit()">
      <div class="j6n-field">
        <label class="j6n-label" for="header-title">Titre</label>
        <input
          id="header-title"
          name="title"
          class="j6n-input"
          maxlength="200"
          required
          [ngModel]="title()"
          (ngModelChange)="title.set($event)"
        />
      </div>
      <div class="two-cols">
        <div class="j6n-field">
          <label class="j6n-label" for="header-composer">Compositeur</label>
          <input
            id="header-composer"
            name="composer"
            class="j6n-input"
            maxlength="200"
            [ngModel]="composer()"
            (ngModelChange)="composer.set($event)"
          />
        </div>
        <div class="j6n-field">
          <label class="j6n-label" for="header-arranger">Arrangeur</label>
          <input
            id="header-arranger"
            name="arranger"
            class="j6n-input"
            maxlength="200"
            [ngModel]="arranger()"
            (ngModelChange)="arranger.set($event)"
          />
        </div>
      </div>
      <app-instrument-picker
        [emptyLabel]="metadata().partName ?? 'Inconnu'"
        [(instrument)]="instrument"
        [(pupitre)]="pupitre"
      />
      <p class="j6n-hint">
        Changer l’instrument corrige le nom de la partie, sans transposer les notes.
      </p>
      <div class="j6n-row j6n-gap-3">
        <button type="submit" class="j6n-btn" [disabled]="!title().trim()">Regraver les PDF</button>
        <button type="button" class="j6n-btn j6n-btn--ghost" (click)="cancelled.emit()">
          Annuler
        </button>
      </div>
    </form>
  `,
})
export class HeaderEditor {
  readonly metadata = input.required<JobResult['metadata']>();
  readonly corrected = output<HeaderRequest>();
  readonly cancelled = output<void>();

  protected readonly title = linkedSignal(() => this.metadata().title);
  protected readonly composer = linkedSignal(() => this.metadata().composer ?? '');
  protected readonly arranger = linkedSignal(() => this.metadata().arranger ?? '');
  protected readonly instrument = linkedSignal(() => this.metadata().instrument ?? '');
  protected readonly pupitre = linkedSignal(() => this.metadata().pupitre);

  protected submit(): void {
    if (!this.title().trim()) {
      return;
    }
    this.corrected.emit({
      title: this.title().trim(),
      composer: this.composer().trim() || null,
      arranger: this.arranger().trim() || null,
      instrument: this.instrument() || null,
      pupitre: this.pupitre(),
    });
  }
}
