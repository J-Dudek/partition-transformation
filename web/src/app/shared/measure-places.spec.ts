import { measureAt, measurePlaces, noteAt, notePlaces } from './measure-places';

/** Page de Verovio réduite à l'essentiel : deux mesures d'une portée de 5 lignes (interligne 100). */
function page(...measures: string[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400px" height="200px">
    <svg class="definition-scale" viewBox="0 0 4000 2000">
      <g class="page-margin" transform="translate(100, 200)">${measures.join('')}</g>
    </svg>
  </svg>`;
}

function measure(id: string, n: string, left: number, right: number, content = ''): string {
  const lines = [500, 600, 700, 800, 900]
    .map((y) => `<path d="M${left} ${y} L${right} ${y}" stroke-width="13" />`)
    .join('');
  return `<g id="${id}" class="measure" data-n="${n}">
    <g class="staff">${lines}<g class="ledgerLines"><path d="M0 0 L10 0" /></g>
      <g class="layer">${content}</g></g>
  </g>`;
}

/** Tête de note de Verovio : glyphe placé sur la ligne ou l'interligne de la note. */
function note(id: string, x: number, y: number): string {
  return `<g id="${id}" class="note"><g class="notehead">
    <use href="#E0A4" transform="translate(${x}, ${y}) scale(0.72, 0.72)" /></g>
    <g class="stem"><path d="M${x} ${y} L${x} ${y - 350}" /></g></g>`;
}

describe('measurePlaces', () => {
  it('place chaque mesure d’après ses lignes de portée, avec une marge pour les notes hors portée', () => {
    const places = measurePlaces([
      page(measure('a', '1', 0, 1900), measure('b', '2', 1900, 3800)),
      page(measure('c', '3', 0, 3800)),
    ]);

    expect(places.get('b')).toEqual({
      n: '2',
      page: 0,
      box: { x: 0.5, y: 0.25, width: 0.475, height: 0.4 },
    });
    expect(places.get('c')?.page).toBe(1);
  });

  it('ignore ce qui n’a pas de portée, ou une page illisible', () => {
    const empty = '<g id="vide" class="measure" data-n="4"><g class="staff" /></g>';
    expect(measurePlaces([page(empty), '<svg']).size).toBe(0);
  });
});

describe('measureAt', () => {
  const places = measurePlaces([page(measure('a', '1', 0, 1900), measure('b', '2', 1900, 3800))]);

  it('retrouve la mesure touchée sur la page', () => {
    expect(measureAt(places, 0, 0.3, 0.4)).toBe('a');
    expect(measureAt(places, 0, 0.8, 0.3)).toBe('b');
  });

  it('ne trouve rien entre les systèmes ou sur une autre page', () => {
    expect(measureAt(places, 0, 0.3, 0.9)).toBeNull();
    expect(measureAt(places, 1, 0.3, 0.4)).toBeNull();
  });
});

describe('notePlaces', () => {
  const pages = [
    page(
      measure(
        'a',
        '1',
        0,
        3800,
        note('n1', 1000, 600) +
          '<g id="n2" class="rest"><use href="#E4E5" transform="translate(1500, 700) scale(0.72, 0.72)" /></g>' +
          `<g class="chord">${note('n3', 2000, 600)}${note('n4', 2000, 700)}</g>`,
      ),
    ),
  ];

  it('place chaque tête de note et chaque silence, avec de quoi les toucher du doigt', () => {
    const places = notePlaces(pages);

    expect(places.map(({ id }) => id)).toEqual(['n1', 'n2', 'n3', 'n4']);
    expect(places[0]).toEqual({
      id: 'n1',
      page: 0,
      box: { x: 0.2675, y: 0.3625, width: 0.0475, height: 0.075 },
    });
    expect(places[1].box).toEqual({ x: 0.3925, y: 0.375, width: 0.0475, height: 0.15 });
  });

  it('retrouve la note touchée, la plus proche dans un accord', () => {
    const places = notePlaces(pages);

    expect(noteAt(places, 0, 0.29, 0.4)).toBe('n1');
    expect(noteAt(places, 0, 0.54, 0.445)).toBe('n4');
    expect(noteAt(places, 0, 0.54, 0.41)).toBe('n3');
    expect(noteAt(places, 0, 0.9, 0.4)).toBeNull();
    expect(noteAt(places, 1, 0.29, 0.4)).toBeNull();
  });
});
