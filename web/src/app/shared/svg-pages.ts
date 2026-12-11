import { DestroyRef, inject, signal } from '@angular/core';

/**
 * Pages SVG gravées dans le navigateur, affichées par des `<img>` : aucun script du document ne
 * peut s'y exécuter. Leurs adresses sont libérées à chaque remplacement et à la destruction du
 * composant.
 */
export function svgPages() {
  const urls = signal<string[]>([]);
  const release = () => {
    urls().forEach((url) => URL.revokeObjectURL(url));
    urls.set([]);
  };
  inject(DestroyRef).onDestroy(release);
  return {
    urls: urls.asReadonly(),
    show(svgs: readonly string[]): void {
      release();
      urls.set(svgs.map((svg) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))));
    },
  };
}
