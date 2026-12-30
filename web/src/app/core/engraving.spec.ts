import { engravingRules } from '../../testing/fixtures';
import { engravingSource, fitSinglePage, verovioOptions } from './engraving';

/** Partie de `measures` mesures ; `print` : attributs du `<print>` de chaque mesure qui en a un. */
function score(measures: number, print: Record<number, string> = {}, parts = ['P1']): string {
  const body = (id: string) =>
    `<part id="${id}">` +
    Array.from({ length: measures }, (_, index) => {
      const hint = index + 1 in print ? `<print ${print[index + 1]}/>` : '';
      return `<measure number="${index + 1}">${hint}<note><rest/><duration>4</duration></note></measure>`;
    }).join('') +
    '</part>';
  return (
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>' +
    parts
      .map(
        (id) =>
          `<score-part id="${id}"><part-name>Trompette</part-name><part-abbreviation>Tp.</part-abbreviation>` +
          '<part-name-display><display-text>Tp</display-text></part-name-display></score-part>',
      )
      .join('') +
    `</part-list>${parts.map(body).join('')}</score-partwise>`
  );
}

function parse(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml');
}

/** Numéros des mesures qui commencent une ligne imposée, par partie. */
function systemStarts(xml: string): string[][] {
  return [...parse(xml).querySelectorAll('part')].map((part) =>
    [...part.querySelectorAll('measure')]
      .filter((measure) => measure.querySelector('print')?.getAttribute('new-system') === 'yes')
      .map((measure) => measure.getAttribute('number') ?? ''),
  );
}

describe('engravingSource', () => {
  it('masque le nom de la partie : l’instrument figure dans l’en-tête', () => {
    const source = parse(engravingSource(score(2), null));
    expect(source.querySelector('part-name')?.getAttribute('print-object')).toBe('no');
    expect(source.querySelector('part-abbreviation')).toBeNull();
    expect(source.querySelector('part-name-display')).toBeNull();
  });

  it('ignore les sauts de ligne et de page de l’original', () => {
    const source = engravingSource(score(4, { 2: 'new-system="yes"', 3: 'new-page="yes"' }), null);
    expect(systemStarts(source)).toEqual([[]]);
    expect(parse(source).querySelector('print[new-page]')).toBeNull();
  });

  it('commence une ligne toutes les n mesures, dans chaque partie', () => {
    const source = engravingSource(score(10, {}, ['P1', 'P2']), 3);
    expect(systemStarts(source)).toEqual([
      ['4', '7', '10'],
      ['4', '7', '10'],
    ]);
  });

  it('complète un `<print>` existant plutôt que d’en ajouter un second', () => {
    const source = parse(engravingSource(score(4, { 3: 'blank-page="0"' }), 2));
    const third = source.querySelectorAll('measure')[2];
    expect(third.querySelectorAll('print')).toHaveLength(1);
    expect(third.querySelector('print')?.getAttribute('new-system')).toBe('yes');
    expect(third.firstElementChild?.tagName).toBe('print');
  });

  it('refuse une partition illisible', () => {
    expect(() => engravingSource('<score-partwise>', null)).toThrow();
  });
});

describe('verovioOptions', () => {
  const rules = engravingRules();

  it('reprend la page A5 du worker, à la taille demandée', () => {
    const options = verovioOptions(rules, 'landscape', {
      staffHeightMm: 7.2,
      systemSpacing: 10,
      measuresPerSystem: 4,
      singlePage: false,
    });
    expect(options).toMatchObject({ pageWidth: 2100, pageHeight: 1480, pageMarginTop: 180 });
    expect(options['unit']).toBeCloseTo(9);
    expect(options['spacingSystem']).toBe(10);
    expect(options['breaks']).toBe('line');
  });

  it('garde les coupures et l’espacement par défaut quand rien n’est imposé', () => {
    const options = verovioOptions(rules, 'portrait', {
      staffHeightMm: 6,
      systemSpacing: null,
      measuresPerSystem: null,
      singlePage: false,
    });
    expect(options['breaks']).toBe('auto');
    expect(options['spacingSystem']).toBe(4);
  });
});

describe('fitSinglePage', () => {
  const rules = engravingRules();

  /** Moteur simulé : plus grande taille sur une page, selon l'espacement des lignes chargé. */
  function engine(largest: Record<number, number>) {
    return (_source: string, options: Record<string, unknown>) => (unit: number) =>
      unit < (largest[options['spacingSystem'] as number] ?? 0) ? 1 : 2;
  }

  it('serre la musique quand elle y gagne en taille', () => {
    const fit = fitSinglePage(rules, 'portrait', '', engine({ 4: 6, 2: 7, 0: 8 }))!;
    expect(fit.options).toMatchObject({ pageWidth: 1480, spacingSystem: 0, spacingLinear: 0.1 });
    expect(fit.options['unit']).toBeCloseTo(8, 0);
    expect(fit.options['unit']).toBeLessThan(8);
    expect(fit.staffHeightMm).toBeCloseTo((fit.options['unit'] as number) * 0.8);
  });

  it('retient l’espacement le plus aéré à taille presque égale', () => {
    const fit = fitSinglePage(rules, 'landscape', '', engine({ 4: 6, 2: 7.95, 0: 8 }))!;
    expect(fit.options).toMatchObject({ pageWidth: 2100, spacingSystem: 2 });
  });

  it('garde l’espacement ordinaire et la taille maximale d’une partie courte', () => {
    const fit = fitSinglePage(rules, 'portrait', '', engine({ 4: 20, 2: 20, 0: 20 }))!;
    expect(fit.options['spacingSystem']).toBe(4);
    expect(fit.staffHeightMm).toBeCloseTo(9);
  });

  it('renonce quand la partie est trop longue', () => {
    expect(fitSinglePage(rules, 'portrait', '', engine({}))).toBeNull();
  });
});
