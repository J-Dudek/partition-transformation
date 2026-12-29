import { Component, inject, input, model, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Instrument } from '../core/api.models';
import { CatalogueService } from '../core/catalogue.service';
import { pupitreLabel } from '../core/labels';

const PUPITRES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** Choix d'un instrument du catalogue et d'un pupitre, tous deux facultatifs. */
@Component({
  selector: 'app-instrument-picker',
  imports: [FormsModule],
  template: `
    <div class="two-cols">
      <div class="j6n-field">
        <label class="j6n-label" for="instrument">{{ label() }}</label>
        <select
          id="instrument"
          class="j6n-select"
          [ngModel]="instrument()"
          (ngModelChange)="instrument.set($event)"
          [ngModelOptions]="{ standalone: true }"
        >
          <option value="">{{ emptyLabel() }}</option>
          @for (item of instruments(); track item.key) {
            <option [value]="item.key">{{ item.name }}</option>
          }
        </select>
      </div>
      <div class="j6n-field">
        <label class="j6n-label" for="pupitre">Pupitre</label>
        <select
          id="pupitre"
          class="j6n-select"
          [attr.aria-describedby]="hint() ? 'pupitre-hint' : null"
          [ngModel]="pupitre()"
          (ngModelChange)="pupitre.set($event)"
          [ngModelOptions]="{ standalone: true }"
        >
          <option [ngValue]="null">Aucun</option>
          @for (value of pupitres; track value) {
            <option [ngValue]="value">{{ pupitreLabel(value) }}</option>
          }
        </select>
        @if (hint()) {
          <p class="j6n-hint" id="pupitre-hint">{{ hint() }}</p>
        }
      </div>
    </div>
  `,
})
export class InstrumentPicker implements OnInit {
  readonly label = input('Instrument');
  /** Ce que veut dire l'absence de choix. */
  readonly emptyLabel = input.required<string>();
  /** Précision sous le pupitre. */
  readonly hint = input('');
  /** Clé de l'instrument ; vide sans choix. */
  readonly instrument = model.required<string>();
  readonly pupitre = model.required<number | null>();

  private readonly catalogue = inject(CatalogueService);
  protected readonly instruments = signal<Instrument[]>([]);
  protected readonly pupitres = PUPITRES;
  protected readonly pupitreLabel = pupitreLabel;

  ngOnInit(): void {
    this.catalogue
      .allInstruments()
      .then((instruments) => this.instruments.set(instruments))
      .catch(() => undefined); // la page signale elle-même que le serveur ne répond pas
  }
}
