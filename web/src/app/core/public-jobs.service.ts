import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { EngravingRequest, PublicJob, PublicJobCreated, SubmitJobFields } from './api.models';
import { JobFiles, jobFiles } from './job-files';
import { submissionBody } from './jobs.service';

const BASE = '/api/public/jobs';

/** Conservation d'un essai après son traitement (app.public-jobs.retention côté API). */
export const TRIAL_RETENTION = '24 h';

/** Essai sans compte : même dépôt qu'un membre, retrouvé ensuite par le jeton de son lien. */
@Injectable({ providedIn: 'root' })
export class PublicJobsService {
  private readonly http = inject(HttpClient);

  submit(file: File, fields: SubmitJobFields): Promise<PublicJobCreated> {
    return firstValueFrom(this.http.post<PublicJobCreated>(BASE, submissionBody(file, fields)));
  }

  get(token: string): Promise<PublicJob> {
    return firstValueFrom(this.http.get<PublicJob>(this.base(token)));
  }

  /** Regrave l'essai avec ces réglages ; il expire toujours 24 h après son traitement. */
  engrave(token: string, request: EngravingRequest): Promise<PublicJob> {
    return firstValueFrom(this.http.post<PublicJob>(`${this.base(token)}/engraving`, request));
  }

  files(token: string): JobFiles {
    return jobFiles(this.http, this.base(token));
  }

  private base(token: string): string {
    return `${BASE}/${encodeURIComponent(token)}`;
  }
}
