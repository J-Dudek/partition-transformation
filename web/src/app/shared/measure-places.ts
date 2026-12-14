/** Rectangle dans une page, en fractions de sa largeur et de sa hauteur (de 0 à 1). */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Où se trouve une mesure dans les pages gravées par Verovio. */
export interface MeasurePlace {
  /** Numéro imprimé (`data-n`), s'il y en a un. */
  n: string | null;
  /** Page, à partir de 0. */
  page: number;
  box: Box;
}

/** Marge au-dessus et au-dessous des portées d'une mesure, en interlignes (notes hors portée). */
const MARGIN_INTERLINES = 2;

const LINE = /^M\s*(-?[\d.]+)\s+(-?[\d.]+)\s*L\s*(-?[\d.]+)\s+(-?[\d.]+)$/;
const TRANSLATE = /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/;

/**
 * Place de chaque mesure (par identifiant de `g.measure`) dans des pages SVG de Verovio, d'après
 * les lignes de ses portées : de quoi la surligner par-dessus l'image de la page, ou retrouver la
 * mesure touchée.
 */
export function measurePlaces(pages: readonly string[]): Map<string, MeasurePlace> {
  const places = new Map<string, MeasurePlace>();
  pages.forEach((svg, page) => {
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const scale = document.querySelector('svg.definition-scale');
    const view = scale
      ?.getAttribute('viewBox')
      ?.split(/[\s,]+/)
      .map(Number);
    if (!view || view.length !== 4 || !view[2] || !view[3]) {
      return;
    }
    const [, , width, height] = view;
    const offset = TRANSLATE.exec(
      document.querySelector('g.page-margin')?.getAttribute('transform') ?? '',
    );
    const [dx, dy] = offset ? [Number(offset[1]), Number(offset[2])] : [0, 0];
    document.querySelectorAll('g.measure').forEach((measure) => {
      const bounds = staffBounds(measure);
      if (!measure.id || !bounds) {
        return;
      }
      const top = bounds.top - MARGIN_INTERLINES * bounds.interline;
      const bottom = bounds.bottom + MARGIN_INTERLINES * bounds.interline;
      places.set(measure.id, {
        n: measure.getAttribute('data-n'),
        page,
        box: {
          x: (bounds.left + dx) / width,
          y: (top + dy) / height,
          width: (bounds.right - bounds.left) / width,
          height: (bottom - top) / height,
        },
      });
    });
  });
  return places;
}

/** Mesure de cette page qui contient ce point (en fractions de la page). */
export function measureAt(
  places: ReadonlyMap<string, MeasurePlace>,
  page: number,
  x: number,
  y: number,
): string | null {
  for (const [id, place] of places) {
    const { box } = place;
    if (
      place.page === page &&
      x >= box.x &&
      x <= box.x + box.width &&
      y >= box.y &&
      y <= box.y + box.height
    ) {
      return id;
    }
  }
  return null;
}

interface StaffBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  interline: number;
}

/** Étendue des lignes des portées de la mesure (chemins horizontaux enfants de `g.staff`). */
function staffBounds(measure: Element): StaffBounds | null {
  const ys: number[] = [];
  const xs: number[] = [];
  let interline = 0;
  for (const staff of Array.from(measure.children).filter((child) =>
    child.classList.contains('staff'),
  )) {
    const lines = Array.from(staff.children)
      .filter((child) => child.tagName === 'path')
      .map((path) => LINE.exec(path.getAttribute('d')?.trim() ?? ''))
      .filter((match): match is RegExpExecArray => match !== null && match[2] === match[4])
      .map((match) => match.slice(1).map(Number));
    if (lines.length < 2) {
      continue;
    }
    const staffYs = lines.map(([, y]) => y);
    interline ||= (Math.max(...staffYs) - Math.min(...staffYs)) / (lines.length - 1);
    ys.push(...staffYs);
    xs.push(...lines.flatMap(([x1, , x2]) => [x1, x2]));
  }
  if (ys.length === 0) {
    return null;
  }
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
    interline,
  };
}
