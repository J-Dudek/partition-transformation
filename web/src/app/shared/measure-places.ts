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
  eachMeasure(pages, (measure, bounds, page, frame) => {
    const top = bounds.top - MARGIN_INTERLINES * bounds.interline;
    const bottom = bounds.bottom + MARGIN_INTERLINES * bounds.interline;
    places.set(measure.id, {
      n: measure.getAttribute('data-n'),
      page,
      box: frame({
        x: bounds.left,
        y: top,
        width: bounds.right - bounds.left,
        height: bottom - top,
      }),
    });
  });
  return places;
}

/** Où se trouve une note (ou un silence) dans les pages gravées par Verovio. */
export interface NotePlace {
  /** Identifiant de son élément (`g.note`, `g.rest`, `g.mRest`), repris du MusicXML. */
  id: string;
  /** Page, à partir de 0. */
  page: number;
  /** Autour de sa tête (du signe, pour un silence), avec de quoi la toucher du doigt. */
  box: Box;
}

/** Demi-hauteur de la zone d'une tête de note, et d'un silence, en interlignes. */
const NOTE_REACH = 0.75;
const REST_REACH = 1.5;

/**
 * Place de chaque note et de chaque silence des pages SVG de Verovio, d'après la position de sa
 * tête (le glyphe SMuFL part de sa gauche, sur la ligne ou l'interligne de la note) : de quoi
 * retrouver la note touchée et l'entourer.
 */
export function notePlaces(pages: readonly string[]): NotePlace[] {
  const places: NotePlace[] = [];
  eachMeasure(pages, (measure, { interline }, page, frame) => {
    measure.querySelectorAll('g.note, g.rest, g.mRest').forEach((element) => {
      const glyph = element.classList.contains('note')
        ? element.querySelector('g.notehead > use')
        : Array.from(element.children).find((child) => child.tagName === 'use');
      const origin = TRANSLATE.exec(glyph?.getAttribute('transform') ?? '');
      if (!element.id || !origin) {
        return;
      }
      const [x, y] = [Number(origin[1]), Number(origin[2])];
      const reach = (element.classList.contains('note') ? NOTE_REACH : REST_REACH) * interline;
      places.push({
        id: element.id,
        page,
        box: frame({
          x: x - 0.3 * interline,
          y: y - reach,
          width: 1.9 * interline,
          height: 2 * reach,
        }),
      });
    });
  });
  return places;
}

/** Note de cette page touchée en ce point (en fractions de la page) : la plus proche. */
export function noteAt(
  places: readonly NotePlace[],
  page: number,
  x: number,
  y: number,
): string | null {
  let nearest: { id: string; distance: number } | null = null;
  for (const { id, page: on, box } of places) {
    if (on !== page || !contains(box, x, y)) {
      continue;
    }
    const distance = Math.hypot(x - (box.x + box.width / 2), y - (box.y + box.height / 2));
    if (!nearest || distance < nearest.distance) {
      nearest = { id, distance };
    }
  }
  return nearest?.id ?? null;
}

/** Rectangle en unités SVG → en fractions de la page. */
type Frame = (box: Box) => Box;

/** Chaque mesure à portée de chaque page lisible, avec de quoi placer ses éléments sur la page. */
function eachMeasure(
  pages: readonly string[],
  visit: (measure: Element, bounds: StaffBounds, page: number, frame: Frame) => void,
): void {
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
    const frame: Frame = (box) => ({
      x: (box.x + dx) / width,
      y: (box.y + dy) / height,
      width: box.width / width,
      height: box.height / height,
    });
    document.querySelectorAll('g.measure').forEach((measure) => {
      const bounds = staffBounds(measure);
      if (measure.id && bounds) {
        visit(measure, bounds, page, frame);
      }
    });
  });
}

function contains(box: Box, x: number, y: number): boolean {
  return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
}

/** Mesure de cette page qui contient ce point (en fractions de la page). */
export function measureAt(
  places: ReadonlyMap<string, MeasurePlace>,
  page: number,
  x: number,
  y: number,
): string | null {
  for (const [id, place] of places) {
    if (place.page === page && contains(place.box, x, y)) {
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
