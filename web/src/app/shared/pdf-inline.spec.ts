import { canShowPdfInline } from './pdf-inline';

const pointer = (coarse: boolean) => () => ({ matches: coarse });

describe('canShowPdfInline', () => {
  it('affiche le PDF dans la page sur ordinateur', () => {
    expect(canShowPdfInline({ pdfViewerEnabled: true }, pointer(false))).toBe(true);
  });

  it('propose de l’ouvrir sur un écran tactile', () => {
    expect(canShowPdfInline({ pdfViewerEnabled: true }, pointer(true))).toBe(false);
  });

  it('propose de l’ouvrir quand le navigateur n’a pas de visionneuse', () => {
    expect(canShowPdfInline({ pdfViewerEnabled: false }, pointer(false))).toBe(false);
    expect(canShowPdfInline(undefined, undefined)).toBe(false);
  });
});
