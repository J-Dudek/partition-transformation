import { Component, computed, input } from '@angular/core';
import { JobState } from '../core/api.models';
import { dateLabel, durationLabel, jobTitle, statusLabel } from '../core/labels';

/** Titre d'un traitement et sa ligne d'état : badge, fichier déposé, date, durée. */
@Component({
  selector: 'app-job-heading',
  template: `
    <h1>{{ title() }}</h1>
    <p class="job-meta j6n-muted">
      <span [class]="'j6n-badge j6n-badge--' + status().tone">{{ status().text }}</span>
      <span class="job-file">{{ job().originalFilename }}</span>
      <span>déposée le {{ date(job().createdAt) }}</span>
      @if (job().finishedAt; as finished) {
        <span>traitée en {{ duration(job().createdAt, finished) }}</span>
      }
    </p>
  `,
  styles: `
    :host {
      display: contents;
    }
    .job-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--j6n-space-2) var(--j6n-space-3);
      margin: 0;
    }
    .job-meta > span:not(.j6n-badge):not(:last-child)::after {
      content: '·';
      margin-inline-start: var(--j6n-space-3);
    }
    .job-file {
      overflow-wrap: anywhere;
    }
  `,
})
export class JobHeading {
  readonly job = input.required<JobState>();

  protected readonly title = computed(() => jobTitle(this.job()));
  protected readonly status = computed(() =>
    statusLabel(this.job().status, this.job().result?.needsReview),
  );
  protected readonly date = dateLabel;
  protected readonly duration = durationLabel;
}
