import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  EngravingRequest,
  HeaderRequest,
  Job,
  JobFilePart,
  JobStatus,
  Part,
  SubmitJobFields,
} from './api.models';
import { JobFiles, jobFiles } from './job-files';

/** Taille maximale acceptée par l'API (multipart 40 Mo). */
export const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;

/** Types acceptés par le worker (détection par signature côté serveur ; ceci n'est qu'un filtre). */
export const ACCEPTED_FILES =
  '.pdf,.png,.jpg,.jpeg,.tif,.tiff,application/pdf,image/png,image/jpeg,image/tiff';

const ACTIVE: readonly JobStatus[] = ['PENDING', 'RUNNING'];

/** Un traitement encore en cours, à surveiller. */
export function isActive(job: Pick<Job, 'status'>): boolean {
  return ACTIVE.includes(job.status);
}

/** Un dépôt se supprime, sauf pendant son traitement et tant que sa partie est au catalogue. */
export function isDeletable(job: Pick<Job, 'status' | 'partId'>): boolean {
  return isPartDeletable({ status: job.status, published: Boolean(job.partId) });
}

/** Même règle pour une partie du fichier, vue depuis une autre. */
export function isPartDeletable(part: Pick<JobFilePart, 'status' | 'published'>): boolean {
  return part.status !== 'RUNNING' && !part.published;
}

/** Construit le corps multipart : seuls les champs renseignés sont envoyés. */
export function submissionBody(file: File, fields: SubmitJobFields): FormData {
  const body = new FormData();
  body.append('file', file, file.name);
  for (const [name, value] of Object.entries(fields)) {
    if (value === null || value === undefined) {
      continue;
    }
    const text = String(value).trim();
    if (text !== '') {
      body.append(name, text);
    }
  }
  return body;
}

/** Refuse tôt ce que l'API refuserait de toute façon. */
export function uploadProblem(file: File): string | null {
  if (file.size === 0) {
    return 'Le fichier est vide.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'Le fichier dépasse 40 Mo : exportez la partition en PDF plus léger ou en photos.';
  }
  if (/\.hei[cf]$/i.test(file.name)) {
    return 'Les photos HEIC ne sont pas lues : exportez-les en JPEG depuis le téléphone.';
  }
  return null;
}

@Injectable({ providedIn: 'root' })
export class JobsService {
  private readonly http = inject(HttpClient);

  submit(file: File, fields: SubmitJobFields): Promise<Job> {
    return firstValueFrom(this.http.post<Job>('/api/jobs', submissionBody(file, fields)));
  }

  list(): Promise<Job[]> {
    return firstValueFrom(this.http.get<Job[]>('/api/jobs'));
  }

  get(id: string): Promise<Job> {
    return firstValueFrom(this.http.get<Job>(`/api/jobs/${encodeURIComponent(id)}`));
  }

  files(id: string): JobFiles {
    return jobFiles(this.http, `/api/jobs/${encodeURIComponent(id)}`);
  }

  delete(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/jobs/${encodeURIComponent(id)}`));
  }

  publish(id: string): Promise<Part> {
    return firstValueFrom(
      this.http.post<Part>(`/api/jobs/${encodeURIComponent(id)}/publication`, null),
    );
  }

  /** Publie d'un coup les parties prêtes du fichier dont vient ce dépôt. */
  publishFile(id: string): Promise<Part[]> {
    return firstValueFrom(
      this.http.post<Part[]>(`/api/jobs/${encodeURIComponent(id)}/file/publication`, null),
    );
  }

  /** Supprime toutes les parties du fichier dont vient ce dépôt, et le fichier. */
  deleteFile(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/jobs/${encodeURIComponent(id)}/file`));
  }

  /**
   * Remplace la lecture d'Audiveris par le MusicXML corrigé dans MuseScore :
   * le dépôt repasse en cours, le temps du contrôle et de la gravure.
   */
  correct(id: string, file: File): Promise<Job> {
    const body = new FormData();
    body.append('file', file);
    return firstValueFrom(
      this.http.post<Job>(`/api/jobs/${encodeURIComponent(id)}/musicxml`, body),
    );
  }

  /** Corrige l'en-tête de la partie, qui est regravée : le dépôt repasse en cours. */
  correctHeader(id: string, header: HeaderRequest): Promise<Job> {
    return firstValueFrom(this.http.put<Job>(`/api/jobs/${encodeURIComponent(id)}/header`, header));
  }

  /** Regrave la partie avec ces réglages : le dépôt repasse en cours. */
  engrave(id: string, request: EngravingRequest): Promise<Job> {
    return firstValueFrom(
      this.http.post<Job>(`/api/jobs/${encodeURIComponent(id)}/engraving`, request),
    );
  }
}
