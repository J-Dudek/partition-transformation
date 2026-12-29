import { EngravingRules, Orientation } from './api.models';

/*
 * Aperçu fidèle de la gravure du worker : même préparation de la partie (`engraving_source` dans
 * worker/pipeline/layout.py), même recherche d'une seule page (`_fit_single_page`) et mêmes options de Verovio (contracts/engraving.json, servi par
 * l'API). Toute modification de l'un est à reporter dans l'autre.
 */

/** Réglages d'un sens de page, la hauteur de portée résolue (imposée ou gravure actuelle). */
export interface ResolvedLayout {
  staffHeightMm: number;
  systemSpacing: number | null;
  measuresPerSystem: number | null;
  singlePage: boolean;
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

/**
 * Options de la gravure la plus lisible sur une seule page, ou `null` si la partie n'y tient pas :
 * la plus grande taille possible avec l'espacement le plus serré, puis l'espacement le plus aéré
 * qui la garde à `sizeTolerance` près (`_fit_single_page` du worker).
 *
 * @param source partie préparée par `engravingSource`
 * @param open charge la partie avec ces options et donne son nombre de pages selon la taille
 */
export function fitSinglePage(
  rules: EngravingRules,
  orientation: Orientation,
  source: string,
  open: (source: string, options: Record<string, unknown>) => (unit: number) => number,
): SinglePageFit | null {
  const { staffHeightMm, precisionMm, sizeTolerance, spacings } = rules.singlePage;
  const low = staffHeightMm.min / rules.staffMmPerUnit;
  const high = staffHeightMm.max / rules.staffMmPerUnit;
  const precision = precisionMm / rules.staffMmPerUnit;
  const attempt = (spacing: Record<string, number>) => {
    const options = { ...rules.verovio[orientation], ...spacing };
    const pages = open(source, options);
    return { options, fits: (unit: number) => pages(unit) <= 1 };
  };
  const fitted = (options: Record<string, unknown>, unit: number): SinglePageFit => ({
    options: { ...options, unit },
    staffHeightMm: unit * rules.staffMmPerUnit,
  });

  const tightest = attempt(spacings[spacings.length - 1]);
  if (!tightest.fits(low)) {
    return null;
  }
  const best = largestUnit(tightest.fits, low, high, precision);
  const wanted = Math.max(low, best * (1 - sizeTolerance));
  for (const spacing of spacings.slice(0, -1)) {
    const looser = attempt(spacing);
    if (looser.fits(wanted)) {
      return fitted(looser.options, largestUnit(looser.fits, wanted, high, precision));
    }
  }
  return fitted(tightest.options, best);
}

export interface SinglePageFit {
  /** Options de Verovio, taille comprise. */
  options: Record<string, unknown>;
  staffHeightMm: number;
}

/** Plus grande taille qui convient, sachant que `low` convient. */
function largestUnit(
  fits: (unit: number) => boolean,
  low: number,
  high: number,
  precision: number,
): number {
  if (fits(high)) {
    return high;
  }
  while (high - low > precision) {
    const middle = (low + high) / 2;
    if (fits(middle)) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return low;
}

/** Enfants directs portant ce nom, comme `iterfind` d'ElementTree. */
function children(parent: Element, tag: string): Element[] {
  return Array.from(parent.children).filter((child) => child.tagName === tag);
}
