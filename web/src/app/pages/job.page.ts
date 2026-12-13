import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { EngravingRequest, Job } from '../core/api.models';
import { isActive, isDeletable, JobsService } from '../core/jobs.service';
import { jobTitle } from '../core/labels';
import { createPoller } from '../core/poller';
import { errorMessage } from '../core/problem';
import { ConfirmButton } from '../shared/confirm-button';
import { JobHeading } from '../shared/job-heading';
import { JobView } from '../shared/job-view';

type StepState = 'done' | 'current' | 'failed' | 'todo';

/** Suivi d'un dépôt, relecture du résultat (PDF A5, aperçu, anomalies) et publication. */
@Component({
  selector: 'app-job-page',
  imports: [ConfirmButton, FormsModule, JobHeading, JobView, RouterLink],
  template: `
    <section class="j6n-container j6n-stack j6n-gap-5">
      <nav class="j6n-breadcrumb" aria-label="Fil d'Ariane">
        <ol>
          <li><a routerLink="/depots">Mes dépôts</a></li>
          <li aria-current="page">{{ title() }}</li>
        </ol>
      </nav>

      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      }

      @if (job(); as job) {
        <header class="j6n-stack j6n-gap-3">
          <app-job-heading [job]="job" />
          @if (deletable()) {
            <div>
              <app-confirm-button
                label="Supprimer ce dépôt"
                confirmLabel="Confirmer la suppression"
                (confirmed)="remove()"
              />
            </div>
          }
        </header>

        <ol class="j6n-stepper" aria-label="Avancement">
          @for (step of steps(); track step.label) {
            <li
              class="j6n-stepper__step"
              [class.is-done]="step.state === 'done'"
              [class.is-current]="step.state === 'current' || step.state === 'failed'"
              [class.is-failed]="step.state === 'failed'"
              [attr.aria-current]="step.state === 'current' ? 'step' : null"
            >
              <span class="j6n-stepper__num">{{ $index + 1 }}</span>
              <span class="j6n-stepper__label"
                >{{ step.label
                }}<span class="j6n-sr-only"> ({{ stepState(step.state) }})</span></span
              >
            </li>
          }
        </ol>

        <app-job-view
          [job]="job"
          [files]="files()"
          [editable]="!job.partId"
          retryLink="/depots/nouveau"
          (engrave)="engrave($event)"
        >
          @if (job.result; as result) {
            @if (job.partId) {
              <p>Cette partie est publiée au catalogue.</p>
              <a class="j6n-btn j6n-btn--pine j6n-btn--block" routerLink="/catalogue"
                >Voir le catalogue</a
              >
            } @else {
              @if (result.needsReview) {
                <label class="j6n-check">
                  <input type="checkbox" name="checked" [(ngModel)]="checked" />
                  J'ai relu la partition et elle est jouable.
                </label>
              }
              <button
                type="button"
                class="j6n-btn j6n-btn--block"
                [class.is-loading]="publishing()"
                [disabled]="publishing() || (result.needsReview && !checked)"
                (click)="publish()"
              >
                Publier au catalogue
              </button>
            }
          }
        </app-job-view>
      } @else if (!error()) {
        <div class="j6n-skeleton" style="height: 10rem" aria-label="Chargement"></div>
      }
    </section>
  `,
  styles: `
    .j6n-stepper__step.is-failed .j6n-stepper__num {
      border-color: var(--j6n-danger);
      color: var(--j6n-danger);
    }
  `,
})
export class JobPage implements OnInit {
  readonly id = input.required<string>();

  private readonly service = inject(JobsService);
  private readonly router = inject(Router);

  protected readonly job = signal<Job | null>(null);
  protected readonly error = signal('');
  protected readonly publishing = signal(false);
  protected checked = false;

  protected readonly title = computed(() => {
    const job = this.job();
    return job ? jobTitle(job) : 'Partition';
  });
  protected readonly files = computed(() => this.service.files(this.id()));
  protected readonly deletable = computed(() => {
    const job = this.job();
    return job !== null && isDeletable(job);
  });
  protected readonly steps = computed(() => {
    const job = this.job();
    const reached = !job
      ? 0
      : job.partId
        ? 4
        : job.status === 'SUCCEEDED' || job.reengraving
          ? 2
          : job.status === 'PENDING'
            ? 0
            : 1;
    const failed = job?.status === 'FAILED';
    return ['Dépôt', 'Traitement', 'Relecture', 'Publication'].map(
      (label, index): { label: string; state: StepState } => ({
        label,
        state:
          index < reached ? 'done' : index === reached ? (failed ? 'failed' : 'current') : 'todo',
      }),
    );
  });

  private readonly poller = createPoller(() => this.refresh());

  ngOnInit(): void {
    void this.refresh().then((again) => again && this.poller.schedule());
  }

  protected stepState(state: StepState): string {
    return { done: 'terminée', current: 'en cours', failed: 'en échec', todo: 'à venir' }[state];
  }

  protected async remove(): Promise<void> {
    try {
      await this.service.delete(this.id());
      await this.router.navigateByUrl('/depots');
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  protected async publish(): Promise<void> {
    this.publishing.set(true);
    this.error.set('');
    try {
      const part = await this.service.publish(this.id());
      this.job.update((job) => (job ? { ...job, partId: part.id } : job));
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.publishing.set(false);
    }
  }

  protected async engrave(request: EngravingRequest): Promise<void> {
    this.error.set('');
    try {
      this.job.set(await this.service.engrave(this.id(), request));
      this.poller.schedule();
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  /** @returns vrai tant que le traitement est en cours */
  private async refresh(): Promise<boolean> {
    try {
      const job = await this.service.get(this.id());
      this.job.set(job);
      this.error.set('');
      return isActive(job);
    } catch (error) {
      this.error.set(errorMessage(error));
      return false;
    }
  }
}
