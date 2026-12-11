import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Orientation } from './api.models';

/** Fichiers produits par un traitement, sous son adresse dans l'API (dépôt ou essai). */
export interface JobFiles {
  pdfUrl(orientation: Orientation): string;
  readonly musicXmlUrl: string;
  /** MusicXML reconnu, pour l'aperçu des notes. */
  musicXml(): Promise<string>;
}

export function jobFiles(http: HttpClient, base: string): JobFiles {
  const musicXmlUrl = `${base}/musicxml`;
  return {
    pdfUrl: (orientation) => `${base}/pdf?orientation=${orientation}`,
    musicXmlUrl,
    musicXml: () => firstValueFrom(http.get(musicXmlUrl, { responseType: 'text' })),
  };
}
