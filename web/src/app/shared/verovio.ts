import { InjectionToken } from '@angular/core';

/** Moteur de gravure dans le navigateur : MusicXML → une image SVG par page. */
export interface ScoreEngine {
  /**
   * Aperçu des notes à la largeur de l'écran, mesures numérotées pour les surligner, et son
   * interprétation pour l'écouter.
   */
  render(musicXml: string, widthPx: number): Rendition;
  /** Gravure avec exactement ces options : celles du worker pour une page A5. */
  engrave(musicXml: string, options: Record<string, unknown>): string[];
  /**
   * Charge la partie avec ces options et donne son nombre de pages selon la taille (`unit`) ; à
   * interroger avant tout autre appel au moteur.
   */
  pageCounter(musicXml: string, options: Record<string, unknown>): PageCounter;
}

/** Nombre de pages à cette taille (option `unit` de Verovio). */
export type PageCounter = (unit: number) => number;

export interface Rendition {
  /** Une image SVG par page. */
  pages: string[];
  performance: Performance;
}

/** Note à jouer, en millisecondes depuis le début de la partie. */
export interface TimedNote {
  start: number;
  duration: number;
  /** Hauteur MIDI (60 = do central). */
  pitch: number;
}

/** Début d'une mesure : `id` est celui de son élément `g.measure` dans les pages SVG. */
export interface MeasureStart {
  start: number;
  id: string;
}

/** La partie telle que Verovio la joue, au tempo écrit (120 à la noire à défaut). */
export interface Performance {
  notes: TimedNote[];
  measures: MeasureStart[];
  /** Fin de la dernière note. */
  duration: number;
}

/** Chargé à la demande : le module WASM de Verovio pèse plusieurs Mo. */
export const SCORE_ENGINE = new InjectionToken<() => Promise<ScoreEngine>>('SCORE_ENGINE', {
  providedIn: 'root',
  factory: () => loadVerovio,
});

/** Interface minimale de la boîte à outils Verovio utilisée ici. */
export interface VerovioToolkit {
  resetOptions(): void;
  setOptions(options: Record<string, unknown>): boolean;
  loadData(data: string): boolean;
  redoLayout(): void;
  getPageCount(): number;
  renderToSVG(page: number, xmlDeclaration: boolean): string;
  renderToTimemap(options: Record<string, unknown>): TimemapEntry[];
  getMIDIValuesForElement(id: string): { pitch: number; duration: number; time: number };
}

/** Évènement du plan des temps de Verovio : notes qui commencent, mesure qui commence. */
export interface TimemapEntry {
  tstamp: number;
  on?: string[];
  measureOn?: string;
}

interface VerovioGlobal {
  module: { calledRun?: boolean; onRuntimeInitialized?: () => void };
  toolkit: new () => VerovioToolkit;
}

/** Version navigateur de Verovio, copiée dans les ressources par angular.json. */
export const VEROVIO_SCRIPT = 'verovio/verovio-toolkit-wasm.js';

let engine: Promise<ScoreEngine> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Chargement impossible : ${src}`));
    document.head.appendChild(script);
  });
}

async function verovioToolkit(): Promise<VerovioToolkit> {
  const host = globalThis as unknown as { verovio?: VerovioGlobal };
  if (!host.verovio) {
    await loadScript(VEROVIO_SCRIPT);
  }
  const verovio = host.verovio;
  if (!verovio) {
    throw new Error('Verovio absent après chargement.');
  }
  if (!verovio.module.calledRun) {
    await new Promise<void>((resolve) => (verovio.module.onRuntimeInitialized = resolve));
  }
  return new verovio.toolkit();
}

/** Moteur au-dessus d'une boîte à outils Verovio prête. */
export function scoreEngine(toolkit: VerovioToolkit): ScoreEngine {
  const load = (musicXml: string, options: Record<string, unknown>): void => {
    // boîte à outils partagée : rien ne doit rester des options d'une gravure précédente
    toolkit.resetOptions();
    toolkit.setOptions(options);
    if (!toolkit.loadData(musicXml)) {
      throw new Error('Partition illisible par Verovio.');
    }
  };
  const engrave = (musicXml: string, options: Record<string, unknown>): string[] => {
    load(musicXml, options);
    const pages: string[] = [];
    for (let page = 1; page <= toolkit.getPageCount(); page++) {
      pages.push(toolkit.renderToSVG(page, false));
    }
    return pages;
  };
  return {
    // le plan des temps se lit sur la partition chargée : ses mesures ont les identifiants du SVG
    render: (musicXml, widthPx) => ({
      pages: engrave(musicXml, previewOptions(widthPx)),
      performance: perform(toolkit),
    }),
    engrave,
    pageCounter: (musicXml, options) => {
      load(musicXml, options);
      return (unit) => {
        toolkit.setOptions({ unit });
        toolkit.redoLayout();
        return toolkit.getPageCount();
      };
    },
  };
}

/** Notes et débuts de mesure de la partition chargée dans la boîte à outils. */
export function perform(toolkit: VerovioToolkit): Performance {
  const notes: TimedNote[] = [];
  const measures: MeasureStart[] = [];
  for (const entry of toolkit.renderToTimemap({ includeMeasures: true })) {
    if (entry.measureOn) {
      measures.push({ start: entry.tstamp, id: entry.measureOn });
    }
    for (const id of entry.on ?? []) {
      const { pitch, duration } = toolkit.getMIDIValuesForElement(id);
      if (pitch > 0 && duration > 0) {
        notes.push({ start: entry.tstamp, duration, pitch });
      }
    }
  }
  const duration = Math.max(0, ...notes.map((note) => note.start + note.duration));
  return { notes, measures, duration };
}

/** Options de l'aperçu des notes. */
export function previewOptions(widthPx: number): Record<string, unknown> {
  return {
    // Unités Verovio : dixièmes de mm à l'échelle 100 ; ici on suit la largeur de l'écran.
    pageWidth: Math.max(600, Math.round(widthPx * 2.5)),
    pageMarginLeft: 30,
    pageMarginRight: 30,
    pageMarginTop: 30,
    pageMarginBottom: 30,
    // écran étroit : notes plus grandes, donc moins de mesures par ligne
    scale: previewScale(widthPx),
    adjustPageHeight: true,
    header: 'none',
    footer: 'none',
    // numéro de mesure dans le SVG (`data-n`), pour surligner les mesures signalées
    svgAdditionalAttribute: ['measure@n'],
  };
}

function loadVerovio(): Promise<ScoreEngine> {
  engine ??= verovioToolkit()
    .then(scoreEngine)
    .catch((error: unknown) => {
      engine = null;
      throw error;
    });
  return engine;
}

/** Échelle Verovio de l'aperçu : 40 sur grand écran, jusqu'à 60 sur téléphone. */
export function previewScale(widthPx: number): number {
  return Math.round(Math.min(60, Math.max(40, 80 - widthPx / 12)));
}

/** Couleur des mesures signalées (rouge lisible en clair comme en sombre). */
export const FLAG_COLOR = '#d13a2b';

/**
 * Colore les mesures signalées dans un SVG de Verovio. L'aperçu est affiché par une balise
 * `<img>` : aucun script du document ne peut s'exécuter, et le style doit donc y être intégré.
 */
export function highlightMeasures(svg: string, measures: readonly number[]): string {
  if (measures.length === 0) {
    return svg;
  }
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  if (document.querySelector('parsererror')) {
    return svg;
  }
  const wanted = new Set(measures.map(String));
  let found = false;
  document.querySelectorAll('g.measure').forEach((measure) => {
    if (wanted.has(measure.getAttribute('data-n') ?? '')) {
      measure.setAttribute('fill', FLAG_COLOR);
      measure.setAttribute('stroke', FLAG_COLOR);
      measure.setAttribute('class', `${measure.getAttribute('class')} flagged`);
      found = true;
    }
  });
  return found ? new XMLSerializer().serializeToString(document) : svg;
}
