import { InjectionToken } from '@angular/core';

/**
 * Le navigateur sait-il afficher un PDF dans la page ? Les ordinateurs oui ; les téléphones
 * (Chrome Android, Safari iOS) affichent au mieux un cadre vide ou la première page : on leur
 * propose plutôt d'ouvrir le fichier dans leur visionneuse.
 */
export const PDF_INLINE = new InjectionToken<boolean>('PDF_INLINE', {
  providedIn: 'root',
  factory: () => canShowPdfInline(globalThis.navigator, globalThis.matchMedia?.bind(globalThis)),
});

export function canShowPdfInline(
  navigator: Pick<Navigator, 'pdfViewerEnabled'> | undefined,
  matchMedia: ((query: string) => Pick<MediaQueryList, 'matches'>) | undefined,
): boolean {
  if (!navigator?.pdfViewerEnabled) {
    return false;
  }
  return !(matchMedia?.('(pointer: coarse)').matches ?? false);
}
