import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Orientation, Programme, ProgrammeRequest, ProgrammeSummary } from './api.models';

/** Programmes de concert. */
@Injectable({ providedIn: 'root' })
export class ProgrammesService {
  private readonly http = inject(HttpClient);

  list(): Promise<ProgrammeSummary[]> {
    return firstValueFrom(this.http.get<ProgrammeSummary[]>('/api/programmes'));
  }

  /** Programme, avec la partie de chaque morceau pour cet instrument et cette voix. */
  get(id: string, instrument = '', pupitre: number | null = null): Promise<Programme> {
    const params = new HttpParams({ fromObject: playerParams(instrument, pupitre) });
    return firstValueFrom(this.http.get<Programme>(urlOf(id), { params }));
  }

  create(request: ProgrammeRequest): Promise<Programme> {
    return firstValueFrom(this.http.post<Programme>('/api/programmes', request));
  }

  update(id: string, request: ProgrammeRequest): Promise<Programme> {
    return firstValueFrom(this.http.put<Programme>(urlOf(id), request));
  }

  delete(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(urlOf(id)));
  }

  /** Toutes les parties du musicien en un seul PDF, dans l'ordre du concert. */
  pdfUrl(id: string, instrument: string, pupitre: number | null, orientation: Orientation): string {
    const params = new URLSearchParams({ ...playerParams(instrument, pupitre), orientation });
    return `${urlOf(id)}/pdf?${params}`;
  }
}

function urlOf(id: string): string {
  return `/api/programmes/${encodeURIComponent(id)}`;
}

function playerParams(instrument: string, pupitre: number | null): Record<string, string> {
  return {
    ...(instrument && { instrument }),
    ...(pupitre !== null && { pupitre: String(pupitre) }),
  };
}
