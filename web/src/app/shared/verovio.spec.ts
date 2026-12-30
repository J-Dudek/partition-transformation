import {
  FLAG_COLOR,
  highlightMeasures,
  previewOptions,
  previewScale,
  scoreEngine,
  VerovioToolkit,
} from './verovio';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg"><g class="system">
<g id="m1" class="measure" data-n="1"><path d="M0 0"/></g>
<g id="m2" class="measure" data-n="2"><path d="M0 0"/></g>
<g id="m3" class="measure" data-n="3"><path d="M0 0"/></g>
</g></svg>`;

function measure(svg: string, id: string): Element {
  const element = new DOMParser().parseFromString(svg, 'image/svg+xml').getElementById(id);
  if (!element) {
    throw new Error(id);
  }
  return element;
}

describe('highlightMeasures', () => {
  it('colore les mesures signalées seulement', () => {
    const svg = highlightMeasures(SVG, [2, 3]);
    expect(measure(svg, 'm1').getAttribute('fill')).toBeNull();
    expect(measure(svg, 'm2').getAttribute('fill')).toBe(FLAG_COLOR);
    expect(measure(svg, 'm3').getAttribute('class')).toBe('measure flagged');
  });

  it('rend le SVG intact sans mesure à signaler', () => {
    expect(highlightMeasures(SVG, [])).toBe(SVG);
    expect(highlightMeasures(SVG, [42])).toBe(SVG);
  });

  it('ignore un SVG illisible', () => {
    expect(highlightMeasures('<svg', [1])).toBe('<svg');
  });
});

describe('scoreEngine', () => {
  function toolkit(readable = true) {
    const calls: string[] = [];
    const fake: VerovioToolkit = {
      resetOptions: vi.fn(() => calls.push('reset')),
      setOptions: vi.fn(() => {
        calls.push('options');
        return true;
      }),
      loadData: vi.fn(() => readable),
      redoLayout: vi.fn(() => calls.push('layout')),
      getPageCount: () => 2,
      renderToSVG: (page: number) => `<svg>${page}</svg>`,
      // une noire do (n1) et un silence lu comme une note sans hauteur (r1), puis une blanche mi
      renderToTimemap: () => [
        { tstamp: 0, measureOn: 'm1', on: ['n1', 'r1'] },
        { tstamp: 500, on: ['n2'] },
        { tstamp: 1500 },
      ],
      getMIDIValuesForElement: (id: string) =>
        ({
          n1: { pitch: 60, duration: 500, time: 0 },
          r1: { pitch: 0, duration: 500, time: 0 },
          n2: { pitch: 64, duration: 1000, time: 500 },
        })[id]!,
    };
    return { fake, calls };
  }

  it('grave avec exactement les options données, sans reste d’une gravure précédente', () => {
    const { fake, calls } = toolkit();
    const pages = scoreEngine(fake).engrave('<score-partwise/>', { unit: 9, breaks: 'line' });
    expect(calls).toEqual(['reset', 'options']);
    expect(fake.setOptions).toHaveBeenCalledWith({ unit: 9, breaks: 'line' });
    expect(fake.loadData).toHaveBeenCalledWith('<score-partwise/>');
    expect(pages).toEqual(['<svg>1</svg>', '<svg>2</svg>']);
  });

  it('compte les pages à chaque taille sans recharger la partition', () => {
    const { fake } = toolkit();
    const pages = scoreEngine(fake).pageCounter('<score-partwise/>', { breaks: 'auto' });
    expect([pages(9), pages(6)]).toEqual([2, 2]);
    expect(fake.setOptions).toHaveBeenLastCalledWith({ unit: 6 });
    expect(fake.redoLayout).toHaveBeenCalledTimes(2);
    expect(fake.loadData).toHaveBeenCalledTimes(1);
  });

  it('prévisualise les notes à la largeur de l’écran', () => {
    const { fake } = toolkit();
    const { pages } = scoreEngine(fake).render('<score-partwise/>', 720);
    expect(pages).toEqual(['<svg>1</svg>', '<svg>2</svg>']);
    expect(fake.setOptions).toHaveBeenCalledWith(previewOptions(720));
    expect(previewOptions(720)).toMatchObject({
      pageWidth: 1800,
      svgAdditionalAttribute: ['measure@n'],
    });
  });

  it('joint à l’aperçu les notes à jouer et le début de chaque mesure', () => {
    const { fake } = toolkit();
    expect(scoreEngine(fake).render('<score-partwise/>', 720).performance).toEqual({
      notes: [
        { start: 0, duration: 500, pitch: 60 },
        { start: 500, duration: 1000, pitch: 64 },
      ],
      measures: [{ start: 0, id: 'm1' }],
      duration: 1500,
    });
  });

  it('refuse une partition illisible', () => {
    const { fake } = toolkit(false);
    expect(() => scoreEngine(fake).engrave('<x/>', {})).toThrow('Partition illisible');
  });
});

describe('previewScale', () => {
  it('grossit les notes sur un écran étroit', () => {
    expect(previewScale(320)).toBe(53);
    expect(previewScale(200)).toBe(60);
  });

  it('garde l’échelle normale sur grand écran', () => {
    expect(previewScale(720)).toBe(40);
    expect(previewScale(1200)).toBe(40);
  });
});
