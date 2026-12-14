import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Job } from '../core/api.models';
import { AuthService } from '../core/auth.service';
import { isActive, isDeletable, JobsService } from '../core/jobs.service';
import { dateLabel, statusLabel } from '../core/labels';
import { createPoller } from '../core/poller';
import { errorMessage } from '../core/problem';
import { ConfirmButton } from '../shared/confirm-button';

/** Mes dépôts (tous pour un administrateur), rafraîchis tant qu'un traitement tourne. */
@Component({
  selector: 'app-jobs-page',
  imports: [ConfirmButton, RouterLink],
  template: `
    <section class="j6n-container j6n-stack j6n-gap-5">
      <header class="page-head">
        <div class="j6n-stack j6n-gap-2">
          <p class="j6n-eyebrow">Dépôts</p>
          <h1>{{ isAdmin() ? 'Tous les dépôts' : 'Mes dépôts' }}</h1>
        </div>
        <a class="j6n-btn" routerLink="/depots/nouveau">Déposer une partition</a>
      </header>

      @if (error() || removeError(); as message) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ message }}</div>
        </div>
      }

      @if (jobs(); as jobs) {
        @if (jobs.length === 0) {
          <div class="j6n-empty">
            <p class="j6n-empty__title">Aucun dépôt pour l'instant.</p>
            <p class="j6n-empty__text">
              Déposez un PDF ou une photo de partition : elle sera regravée en A5.
            </p>
          </div>
        } @else {
          <div class="j6n-table-wrap stack-table">
            <table class="j6n-table">
              <caption class="j6n-sr-only">
                Dépôts de partitions
              </caption>
              <thead>
                <tr>
                  <th scope="col">Partition</th>
                  <th scope="col">État</th>
                  <th scope="col">Déposée</th>
                  @if (isAdmin()) {
                    <th scope="col">Par</th>
                  }
                  <th scope="col"><span class="j6n-sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (job of jobs; track job.id) {
                  <tr>
                    <td class="is-title">
                      <a class="j6n-link job-name" [routerLink]="['/depots', job.id]">{{
                        name(job)
                      }}</a>
                      @if (job.result) {
                        <div class="j6n-muted">{{ job.result.metadata.partLabel }}</div>
                      }
                    </td>
                    <td data-label="État">
                      <span [class]="'j6n-badge j6n-badge--' + status(job).tone">
                        {{ status(job).text }}
                      </span>
                      @if (job.partId) {
                        <span class="j6n-badge j6n-badge--pine">Publiée</span>
                      }
                    </td>
                    <td data-label="Déposée">{{ date(job.createdAt) }}</td>
                    @if (isAdmin()) {
                      <td data-label="Par">{{ job.submitterName }}</td>
                    }
                    <td class="actions">
                      @if (deletable(job)) {
                        <app-confirm-button
                          label="Supprimer"
                          confirmLabel="Confirmer la suppression"
                          (confirmed)="remove(job)"
                        />
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      } @else if (!error()) {
        <div class="j6n-skeleton" style="height: 8rem" aria-label="Chargement"></div>
      }
    </section>
  `,
  styles: `
    .job-name {
      font-weight: 600;
    }
    td .j6n-badge + .j6n-badge {
      margin-inline-start: var(--j6n-space-1);
    }
    .actions {
      text-align: end;
    }
  `,
})
export class JobsPage implements OnInit {
  private readonly service = inject(JobsService);
  protected readonly isAdmin = inject(AuthService).isAdmin;
  protected readonly jobs = signal<Job[] | null>(null);
  /** Lecture de la liste ; effacée au rafraîchissement suivant qui réussit. */
  protected readonly error = signal('');
  /** Suppression refusée : reste affichée malgré les rafraîchissements. */
  protected readonly removeError = signal('');
  protected readonly date = dateLabel;
  protected readonly deletable = isDeletable;

  private readonly poller = createPoller(() => this.refresh());

  ngOnInit(): void {
    void this.refresh().then((again) => again && this.poller.schedule());
  }

  protected name(job: Job): string {
    return job.result?.metadata.title || job.request.title || job.originalFilename || 'Partition';
  }

  protected status(job: Job) {
    return statusLabel(job.status, job.result?.needsReview);
  }

  protected async remove(job: Job): Promise<void> {
    try {
      await this.service.delete(job.id);
      this.removeError.set('');
      await this.refresh();
    } catch (error) {
      this.removeError.set(errorMessage(error));
    }
  }

  /** @returns vrai s'il reste un traitement en cours */
  private async refresh(): Promise<boolean> {
    try {
      const jobs = await this.service.list();
      this.jobs.set(jobs);
      this.error.set('');
      return jobs.some(isActive);
    } catch (error) {
      this.error.set(errorMessage(error));
      return false;
    }
  }
}
