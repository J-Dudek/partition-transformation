import { Component, computed, inject, input, numberAttribute, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EngravingRequest } from '../core/api.models';
import { trackJob } from '../core/job-tracker';
import { dateLabel } from '../core/labels';
import { errorMessage } from '../core/problem';
import { FIRST_PART, PublicJobsService, TRIAL_RETENTION } from '../core/public-jobs.service';
import { FileParts, FilePartLink } from '../shared/file-parts';
import { JobHeading } from '../shared/job-heading';
import { JobView } from '../shared/job-view';

/** Suivi d'un essai sans compte par son lien secret, puis téléchargement jusqu'à son effacement. */
@Component({
  selector: 'app-trial-page',
  imports: [FileParts, JobHeading, JobView, RouterLink],
  template: `
    <section class="j6n-container j6n-stack j6n-gap-5">
      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      }

      @if (job(); as job) {
        <header class="j6n-stack j6n-gap-3">
          <app-job-heading [job]="job" />
          <app-file-parts [parts]="fileParts()" [current]="job.partNumber" />
          @if (job.fileParts.length > 1 && job.status === 'SUCCEEDED') {
            <div>
              <a class="j6n-btn j6n-btn--secondary j6n-btn--sm" [href]="files().archiveUrl" download
                >Télécharger les PDF de toutes les parties (ZIP)</a
              >
            </div>
          }
          <p class="j6n-muted">
            @if (job.expiresAt; as expiresAt) {
              Disponible jusqu’au {{ date(expiresAt) }}, puis effacé.
            } @else {
              Le résultat restera disponible {{ retention }} après le traitement, puis sera effacé.
            }
            Ce lien est le seul moyen d’y revenir : gardez-le.
          </p>
          <p class="trial-link">
            <button type="button" class="j6n-btn j6n-btn--secondary" (click)="copy()">
              Copier le lien
            </button>
            <span role="status">{{ copied() }}</span>
          </p>
        </header>

        <app-job-view
          [job]="job"
          [files]="files()"
          [editable]="true"
          retryLink="/essai"
          (engrave)="engrave($event)"
        />
      } @else if (error()) {
        <div><a class="j6n-btn" routerLink="/essai">Faire un nouvel essai</a></div>
      } @else {
        <div class="j6n-skeleton" style="height: 10rem" aria-label="Chargement"></div>
      }
    </section>
  `,
  styles: `
    .trial-link {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--j6n-space-3);
      margin: 0;
    }
  `,
})
export class TrialPage {
  readonly token = input.required<string>();
  /** Rang de la partie ouverte, lu dans l'adresse (`?partie=2`) : la première par défaut. */
  readonly partie = input(FIRST_PART, {
    transform: (value: unknown) => numberAttribute(value, FIRST_PART),
  });

  private readonly service = inject(PublicJobsService);

  private readonly opened = computed(() => ({ token: this.token(), part: this.partie() }));
  private readonly tracked = trackJob(this.opened, ({ token, part }) =>
    this.service.get(token, part),
  );
  protected readonly job = this.tracked.job;
  protected readonly error = this.tracked.error;
  protected readonly copied = signal('');
  protected readonly files = computed(() => this.service.files(this.token(), this.partie()));
  protected readonly fileParts = computed(() =>
    (this.job()?.fileParts ?? []).map((part): FilePartLink => ({
      ...part,
      commands: ['/essai', this.token()],
      queryParams: { partie: part.number === FIRST_PART ? null : part.number },
    })),
  );
  protected readonly retention = TRIAL_RETENTION;
  protected readonly date = dateLabel;

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(location.href);
      this.copied.set('Lien copié.');
    } catch {
      // presse-papiers indisponible (page servie sans HTTPS, permission refusée)
      this.copied.set('Copie impossible : copiez l’adresse de la page.');
    }
  }

  protected async engrave(request: EngravingRequest): Promise<void> {
    this.error.set('');
    try {
      this.tracked.follow(await this.service.engrave(this.token(), this.partie(), request));
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}
