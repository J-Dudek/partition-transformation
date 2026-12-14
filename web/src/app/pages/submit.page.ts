import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Instrument, SubmitJobFields } from '../core/api.models';
import { CatalogueService } from '../core/catalogue.service';
import { ACCEPTED_FILES, JobsService, uploadProblem } from '../core/jobs.service';
import { errorMessage, fieldErrors } from '../core/problem';
import { PublicJobsService, TRIAL_RETENTION } from '../core/public-jobs.service';

const PUPITRES = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const OCTAVES = [
  { value: -1, label: 'Plus grave' },
  { value: 0, label: 'Telle quelle' },
  { value: 1, label: 'Plus aiguë' },
];

/**
 * Dépôt d'une partition (PDF ou photo) et des renseignements connus, par un membre ou, en essai
 * sans compte, par un visiteur : même formulaire, résultat effacé après {@link TRIAL_RETENTION}.
 */
@Component({
  selector: 'app-submit-page',
  imports: [FormsModule, RouterLink],
  template: `
    <section class="j6n-container narrow j6n-stack j6n-gap-5">
      @if (!trial()) {
        <nav class="j6n-breadcrumb" aria-label="Fil d'Ariane">
          <ol>
            <li><a routerLink="/depots">Mes dépôts</a></li>
            <li aria-current="page">Nouveau dépôt</li>
          </ol>
        </nav>
      }
      <header class="j6n-stack j6n-gap-2">
        <h1>{{ trial() ? 'Essayer sans compte' : 'Déposer une partition' }}</h1>
        <p class="j6n-muted">
          Un PDF (plusieurs pages possibles) ou une photo bien éclairée, feuille à plat. Un fichier
          qui enchaîne plusieurs parties, une par instrument ou pupitre, est découpé
          automatiquement. Ce que vous ne renseignez pas est lu sur la partition.
        </p>
        @if (trial()) {
          <p class="j6n-muted">
            La partie regravée en A5 reste téléchargeable {{ retention }} après le traitement, puis
            elle est effacée. Déposez uniquement des partitions que vous avez le droit d'utiliser.
          </p>
        }
      </header>

      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      }

      <form class="j6n-stack j6n-gap-5" (ngSubmit)="submit()">
        <div
          class="j6n-upload"
          [class.is-dragover]="dragging()"
          (dragover)="$event.preventDefault(); dragging.set(true)"
          (dragleave)="dragging.set(false)"
          (drop)="drop($event)"
        >
          <input
            #picker
            id="file"
            class="j6n-upload__input j6n-sr-only"
            type="file"
            tabindex="-1"
            [accept]="accepted"
            (change)="pick(picker.files)"
          />
          <p>Glissez la partition ici</p>
          <button type="button" class="j6n-btn j6n-btn--secondary" (click)="picker.click()">
            Choisir un fichier
          </button>
          <p class="j6n-upload__hint">PDF, JPEG, PNG ou TIFF · 40 Mo au plus</p>
          @if (file(); as file) {
            <ul class="j6n-upload__list">
              <li class="j6n-upload__item">
                <span class="j6n-upload__item-name">{{ file.name }}</span>
                <span class="j6n-upload__item-size">{{ size(file.size) }}</span>
              </li>
            </ul>
          }
        </div>

        <fieldset class="form-section j6n-stack j6n-gap-4">
          <legend>Morceau</legend>
          <div class="j6n-field">
            <label class="j6n-label" for="title">Titre</label>
            <input id="title" name="title" class="j6n-input" maxlength="200" [(ngModel)]="title" />
            @if (errors()['title']; as message) {
              <p class="j6n-hint j6n-hint--danger">{{ message }}</p>
            }
          </div>
          <div class="two-cols">
            <div class="j6n-field">
              <label class="j6n-label" for="composer">Compositeur</label>
              <input
                id="composer"
                name="composer"
                class="j6n-input"
                maxlength="200"
                [(ngModel)]="composer"
              />
            </div>
            <div class="j6n-field">
              <label class="j6n-label" for="arranger">Arrangeur</label>
              <input
                id="arranger"
                name="arranger"
                class="j6n-input"
                maxlength="200"
                [(ngModel)]="arranger"
              />
            </div>
          </div>
        </fieldset>

        <fieldset class="form-section j6n-stack j6n-gap-4">
          <legend>Partie</legend>
          <div class="two-cols">
            <div class="j6n-field">
              <label class="j6n-label" for="instrument">Instrument de la partition</label>
              <select
                id="instrument"
                name="instrument"
                class="j6n-select"
                [ngModel]="instrument()"
                (ngModelChange)="instrument.set($event)"
              >
                <option value="">Lu sur la partition</option>
                @for (item of instruments(); track item.key) {
                  <option [value]="item.key">{{ item.name }}</option>
                }
              </select>
            </div>
            <div class="j6n-field">
              <label class="j6n-label" for="pupitre">Pupitre</label>
              <select
                id="pupitre"
                name="pupitre"
                class="j6n-select"
                aria-describedby="pupitre-hint"
                [(ngModel)]="pupitre"
              >
                <option [ngValue]="null">Aucun</option>
                @for (value of pupitres; track value) {
                  <option [ngValue]="value">{{ value === 1 ? '1re' : value + 'e' }}</option>
                }
              </select>
              <p class="j6n-hint" id="pupitre-hint">
                Pour un fichier découpé en plusieurs parties, il est lu sur chacune.
              </p>
            </div>
          </div>
        </fieldset>

        <div class="j6n-accordion">
          <details class="j6n-accordion__item" [open]="!!target()">
            <summary class="j6n-accordion__trigger">Transposer pour un autre instrument</summary>
            <div class="j6n-accordion__panel j6n-stack j6n-gap-4">
              @if (!instrument()) {
                <p class="j6n-hint">Indiquez d'abord l'instrument de la partition.</p>
              }
              <div class="j6n-field">
                <label class="j6n-label" for="target">Graver pour</label>
                <select
                  id="target"
                  name="target"
                  class="j6n-select"
                  [disabled]="!instrument()"
                  [ngModel]="target()"
                  (ngModelChange)="target.set($event)"
                >
                  <option value="">Pas de transposition</option>
                  @for (item of transposable(); track item.key) {
                    <option [value]="item.key">{{ item.name }}</option>
                  }
                </select>
              </div>
              <fieldset class="form-section">
                <legend class="j6n-label">Octave</legend>
                <div class="j6n-segmented is-fluid">
                  @for (option of octaves; track option.value) {
                    <input
                      type="radio"
                      name="octave"
                      [id]="'octave' + option.value"
                      [value]="option.value"
                      [(ngModel)]="octaveShift"
                    />
                    <label [for]="'octave' + option.value">{{ option.label }}</label>
                  }
                </div>
              </fieldset>
            </div>
          </details>
        </div>

        @if (!trial()) {
          <label class="j6n-check">
            <input type="checkbox" name="notifyByEmail" [(ngModel)]="notifyByEmail" />
            Me prévenir par courriel quand c’est prêt
          </label>
        }

        <button
          type="submit"
          class="j6n-btn j6n-btn--lg j6n-btn--block"
          [class.is-loading]="sending()"
          [attr.aria-busy]="sending()"
          [disabled]="!file() || sending()"
        >
          Lancer le traitement
        </button>
      </form>
    </section>
  `,
  styles: `
    .two-cols {
      display: grid;
      gap: var(--j6n-space-4, 1rem);
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    }
  `,
})
export class SubmitPage implements OnInit {
  /** Essai sans compte (donnée de la route) : suivi par un lien secret, hors catalogue. */
  readonly trial = input(false);

  private readonly jobs = inject(JobsService);
  private readonly publicJobs = inject(PublicJobsService);
  private readonly catalogue = inject(CatalogueService);
  private readonly router = inject(Router);

  protected readonly retention = TRIAL_RETENTION;
  protected readonly accepted = ACCEPTED_FILES;
  protected readonly pupitres = PUPITRES;
  protected readonly octaves = OCTAVES;

  protected readonly file = signal<File | null>(null);
  protected readonly dragging = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal('');
  protected readonly errors = signal<Record<string, string>>({});
  protected readonly instruments = signal<Instrument[]>([]);
  protected readonly instrument = signal('');
  protected readonly target = signal('');
  protected readonly transposable = computed(() =>
    this.instruments().filter((item) => item.transposable && item.key !== this.instrument()),
  );

  protected title = '';
  protected composer = '';
  protected arranger = '';
  protected pupitre: number | null = null;
  protected octaveShift = 0;
  protected notifyByEmail = true;

  async ngOnInit(): Promise<void> {
    try {
      this.instruments.set(await this.catalogue.allInstruments());
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  protected pick(files: FileList | null): void {
    const file = files?.item(0) ?? null;
    if (!file) {
      return;
    }
    const problem = uploadProblem(file);
    this.error.set(problem ?? '');
    this.file.set(problem ? null : file);
  }

  protected drop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.pick(event.dataTransfer?.files ?? null);
  }

  protected size(bytes: number): string {
    return bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} Ko`
      : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
  }

  protected async submit(): Promise<void> {
    const file = this.file();
    if (!file || this.sending()) {
      return;
    }
    this.sending.set(true);
    this.error.set('');
    this.errors.set({});
    const target = this.instrument() ? this.target() : '';
    const fields: SubmitJobFields = {
      title: this.title,
      composer: this.composer,
      arranger: this.arranger,
      instrument: this.instrument(),
      pupitre: this.pupitre,
      targetInstrument: target,
      octaveShift: this.octaveShift || null,
      notifyByEmail: this.trial() ? null : this.notifyByEmail,
    };
    try {
      await this.router.navigate(
        this.trial()
          ? ['/essai', (await this.publicJobs.submit(file, fields)).token]
          : ['/depots', (await this.jobs.submit(file, fields)).id],
      );
    } catch (error) {
      this.error.set(errorMessage(error));
      this.errors.set(fieldErrors(error));
    } finally {
      this.sending.set(false);
    }
  }
}
