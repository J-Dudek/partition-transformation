import { EngravingRules, Orientation } from './api.models';

/*
 * Aperçu fidèle de la gravure du worker : même préparation de la partie (`engraving_source` dans
 * worker/pipeline/layout.py) et mêmes options de Verovio (contracts/engraving.json, servi par
 * l'API). Toute modification de l'un est à reporter dans l'autre.
 */

/** Réglages d'un sens de page, la hauteur de portée résolue (imposée ou gravure actuelle). */
export interface ResolvedLayout {
  staffHeightMm: number;
  systemSpacing: number | null;
  measuresPerSystem: number | null;
}

/**
 * Partie telle que Verovio la grave : noms de partie masqués (l'instrument figure dans l'en-tête),
 * sauts de ligne et de page d'origine retirés, puis, si demandé, une nouvelle ligne toutes les
 * `measuresPerSystem` mesures.
 */
export function engravingSource(musicXml: string, measuresPerSystem: number | null): string {
  const document = new DOMParser().parseFromString(musicXml, 'application/xml');
  if (document.querySelector('parsererror')) {
    throw new Error('La partition à graver est illisible.');
  }
  const root = document.documentElement;
  for (const scorePart of children(root, 'part-list').flatMap((list) =>
    children(list, 'score-part'),
  )) {
    children(scorePart, 'part-name').forEach((name) => name.setAttribute('print-object', 'no'));
    for (const tag of ['part-abbreviation', 'part-name-display', 'part-abbreviation-display']) {
      children(scorePart, tag).forEach((element) => element.remove());
    }
  }
  for (const part of children(root, 'part')) {
    children(part, 'measure').forEach((measure, index) => {
      const hints = children(measure, 'print');
      for (const hint of hints) {
        hint.removeAttribute('new-system');
        hint.removeAttribute('new-page');
      }
      if (measuresPerSystem && index > 0 && index % measuresPerSystem === 0) {
        let hint = hints.at(0);
        if (!hint) {
          hint = document.createElementNS(null, 'print');
          measure.prepend(hint);
        }
        hint.setAttribute('new-system', 'yes');
      }
    });
  }
  return new XMLSerializer().serializeToString(document);
}

/** Options de Verovio du worker pour ce sens de page et ces réglages (`verovio_options` + `unit`). */
export function verovioOptions(
  rules: EngravingRules,
  orientation: Orientation,
  layout: ResolvedLayout,
): Record<string, unknown> {
  return {
    ...rules.verovio[orientation],
    breaks: layout.measuresPerSystem === null ? 'auto' : 'line',
    spacingSystem: layout.systemSpacing ?? rules.systemSpacing.default,
    unit: layout.staffHeightMm / rules.staffMmPerUnit,
  };
}

/** Enfants directs portant ce nom, comme `iterfind` d'ElementTree. */
function children(parent: Element, tag: string): Element[] {
  return Array.from(parent.children).filter((child) => child.tagName === tag);
}
