import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EngravingRequest, PublicJob } from '../core/api.models';
import { isActive } from '../core/jobs.service';
import { dateLabel } from '../core/labels';
import { createPoller } from '../core/poller';
import { errorMessage } from '../core/problem';
import { PublicJobsService, TRIAL_RETENTION } from '../core/public-jobs.service';
import { JobHeading } from '../shared/job-heading';
import { JobView } from '../shared/job-view';

/** Suivi d'un essai sans compte par son lien secret, puis téléchargement jusqu'à son effacement. */
@Component({
  selector: 'app-trial-page',
  imports: [JobHeading, JobView, RouterLink],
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
export class TrialPage implements OnInit {
  readonly token = input.required<string>();

  private readonly service = inject(PublicJobsService);

  protected readonly job = signal<PublicJob | null>(null);
  protected readonly error = signal('');
  protected readonly copied = signal('');
  protected readonly files = computed(() => this.service.files(this.token()));
  protected readonly retention = TRIAL_RETENTION;
  protected readonly date = dateLabel;

  private readonly poller = createPoller(() => this.refresh());

  ngOnInit(): void {
    void this.refresh().then((again) => again && this.poller.schedule());
  }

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
      this.job.set(await this.service.engrave(this.token(), request));
      this.poller.schedule();
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  /** @returns vrai tant que le traitement est en cours */
  private async refresh(): Promise<boolean> {
    try {
      const job = await this.service.get(this.token());
      this.job.set(job);
      this.error.set('');
      return isActive(job);
    } catch (error) {
      this.error.set(errorMessage(error));
      return false;
    }
  }
}
