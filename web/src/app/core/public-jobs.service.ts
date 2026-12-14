import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { EngravingRequest, PublicJob, PublicJobCreated, SubmitJobFields } from './api.models';
import { JobFiles, jobFiles } from './job-files';
import { submissionBody } from './jobs.service';

const BASE = '/api/public/jobs';

/** Conservation d'un essai après son traitement (app.public-jobs.retention côté API). */
export const TRIAL_RETENTION = '24 h';

/** Rang de la partie désignée par le jeton : la première du fichier déposé. */
export const FIRST_PART = 1;

/**
 * Essai sans compte : même dépôt qu'un membre, retrouvé ensuite par le jeton de son lien. Les
 * parties suivantes d'un fichier qui en enchaîne plusieurs s'ouvrent par le même jeton, avec leur rang.
 */
@Injectable({ providedIn: 'root' })
export class PublicJobsService {
  private readonly http = inject(HttpClient);

  submit(file: File, fields: SubmitJobFields): Promise<PublicJobCreated> {
    return firstValueFrom(this.http.post<PublicJobCreated>(BASE, submissionBody(file, fields)));
  }

  get(token: string, part: number): Promise<PublicJob> {
    return firstValueFrom(this.http.get<PublicJob>(this.base(token), { params: partParams(part) }));
  }

  /** Regrave une partie de l'essai avec ces réglages ; il expire toujours 24 h après son traitement. */
  engrave(token: string, part: number, request: EngravingRequest): Promise<PublicJob> {
    return firstValueFrom(
      this.http.post<PublicJob>(`${this.base(token)}/engraving`, request, {
        params: partParams(part),
      }),
    );
  }

  files(token: string, part: number): JobFiles {
    return jobFiles(this.http, this.base(token), partParams(part));
  }

  private base(token: string): string {
    return `${BASE}/${encodeURIComponent(token)}`;
  }
}

/** Rang de la partie pour l'API, omis pour la première : l'adresse reste celle du jeton seul. */
function partParams(part: number): Record<string, string> {
  return part === FIRST_PART ? {} : { part: String(part) };
}
