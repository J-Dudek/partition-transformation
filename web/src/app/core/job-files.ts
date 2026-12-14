import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Orientation } from './api.models';

/** Fichiers produits par un traitement, sous son adresse dans l'API (dépôt ou essai). */
export interface JobFiles {
  pdfUrl(orientation: Orientation): string;
  readonly musicXmlUrl: string;
  /** MusicXML reconnu, pour l'aperçu des notes. */
  musicXml(): Promise<string>;
  /** Page de l'original (à partir de 1), en image. */
  originalUrl(page: number): string;
}

/** @param params ajoutés à chaque adresse (rang de la partie d'un essai) */
export function jobFiles(
  http: HttpClient,
  base: string,
  params: Record<string, string> = {},
): JobFiles {
  const url = (path: string, query: Record<string, string> = {}) => {
    const search = new URLSearchParams({ ...query, ...params }).toString();
    return search ? `${base}/${path}?${search}` : `${base}/${path}`;
  };
  const musicXmlUrl = url('musicxml');
  return {
    pdfUrl: (orientation) => url('pdf', { orientation }),
    musicXmlUrl,
    musicXml: () => firstValueFrom(http.get(musicXmlUrl, { responseType: 'text' })),
    originalUrl: (page) => url(`original/${page}`),
  };
}
