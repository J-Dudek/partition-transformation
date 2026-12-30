import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { EngravingRequest, HeaderRequest, Job } from '../core/api.models';
import { trackJob } from '../core/job-tracker';
import { isDeletable, JobsService } from '../core/jobs.service';
import { jobTitle } from '../core/labels';
import { errorMessage } from '../core/problem';
import { ConfirmButton } from '../shared/confirm-button';
import { FileActions } from '../shared/file-actions';
import { FileParts, FilePartLink } from '../shared/file-parts';
import { JobHeading } from '../shared/job-heading';
import { JobView } from '../shared/job-view';

type StepState = 'done' | 'current' | 'failed' | 'todo';

/** Suivi d'un dépôt, relecture du résultat (PDF A5, aperçu, anomalies) et publication. */
@Component({
  selector: 'app-job-page',
  imports: [ConfirmButton, FileActions, FileParts, FormsModule, JobHeading, JobView, RouterLink],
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
          <app-file-parts [parts]="fileParts()" [current]="job.partNumber" />
          <app-file-actions
            [parts]="job.fileParts"
            [archiveUrl]="files().archiveUrl"
            [publishing]="publishing()"
            (publishAll)="publishFile()"
            (deleteAll)="removeFile()"
          />
          @if (deletable()) {
            <div>
              <app-confirm-button
                [label]="job.fileParts.length > 1 ? 'Supprimer cette partie' : 'Supprimer ce dépôt'"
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
          [editable]="true"
          [correctable]="true"
          [notifyByEmail]="job.notifyByEmail"
          retryLink="/depots/nouveau"
          (engrave)="engrave($event)"
          (correctHeader)="correctHeader($event)"
          (correct)="correct($event)"
        >
          @if (job.result; as result) {
            @if (job.partId) {
              <p>
                Cette partie est publiée au catalogue. Une correction ou une nouvelle mise en page
                l’y remplace dès qu’elle est gravée.
              </p>
              <a class="j6n-btn j6n-btn--pine j6n-btn--block" routerLink="/catalogue"
                >Voir le catalogue</a
              >
            } @else {
              @if (result.needsReview) {
                <label class="j6n-check">
                  <input
                    type="checkbox"
                    name="checked"
                    [ngModel]="checked()"
                    (ngModelChange)="checked.set($event)"
                  />
                  J'ai relu la partition et elle est jouable.
                </label>
              }
              <button
                type="button"
                class="j6n-btn j6n-btn--block"
                [class.is-loading]="publishing()"
                [disabled]="publishing() || (result.needsReview && !checked())"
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
export class JobPage {
  readonly id = input.required<string>();

  private readonly service = inject(JobsService);
  private readonly router = inject(Router);

  private readonly tracked = trackJob(this.id, (id) => this.service.get(id));
  protected readonly job = this.tracked.job;
  protected readonly error = this.tracked.error;
  protected readonly publishing = signal(false);
  /** Relecture confirmée : chaque partie du fichier se relit à part. */
  protected readonly checked = linkedSignal({ source: this.id, computation: () => false });

  protected readonly title = computed(() => {
    const job = this.job();
    return job ? jobTitle(job) : 'Partition';
  });
  protected readonly files = computed(() => this.service.files(this.id()));
  protected readonly fileParts = computed(() =>
    (this.job()?.fileParts ?? []).map((part): FilePartLink => ({
      ...part,
      commands: ['/depots', part.id],
    })),
  );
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

  protected async removeFile(): Promise<void> {
    try {
      await this.service.deleteFile(this.id());
      await this.router.navigateByUrl('/depots');
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  protected async publishFile(): Promise<void> {
    this.publishing.set(true);
    this.error.set('');
    try {
      await this.service.publishFile(this.id());
      this.tracked.follow(await this.service.get(this.id()));
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.publishing.set(false);
    }
  }

  protected async publish(): Promise<void> {
    this.publishing.set(true);
    this.error.set('');
    try {
      const part = await this.service.publish(this.id());
      this.job.update((job) =>
        job
          ? {
              ...job,
              partId: part.id,
              fileParts: job.fileParts.map((sibling) =>
                sibling.id === job.id ? { ...sibling, published: true } : sibling,
              ),
            }
          : job,
      );
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.publishing.set(false);
    }
  }

  protected engrave(request: EngravingRequest): Promise<void> {
    return this.revise(() => this.service.engrave(this.id(), request));
  }

  protected correctHeader(header: HeaderRequest): Promise<void> {
    return this.revise(() => this.service.correctHeader(this.id(), header));
  }

  protected correct(file: File): Promise<void> {
    return this.revise(() => this.service.correct(this.id(), file));
  }

  /** Regravure ou correction : le dépôt repasse en cours, et la page le suit. */
  private async revise(request: () => Promise<Job>): Promise<void> {
    this.error.set('');
    try {
      this.tracked.follow(await request());
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}
