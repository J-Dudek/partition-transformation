import { measureAt, measurePlaces } from './measure-places';

/** Page de Verovio réduite à l'essentiel : deux mesures d'une portée de 5 lignes (interligne 100). */
function page(...measures: string[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400px" height="200px">
    <svg class="definition-scale" viewBox="0 0 4000 2000">
      <g class="page-margin" transform="translate(100, 200)">${measures.join('')}</g>
    </svg>
  </svg>`;
}

function measure(id: string, n: string, left: number, right: number): string {
  const lines = [500, 600, 700, 800, 900]
    .map((y) => `<path d="M${left} ${y} L${right} ${y}" stroke-width="13" />`)
    .join('');
  return `<g id="${id}" class="measure" data-n="${n}">
    <g class="staff">${lines}<g class="ledgerLines"><path d="M0 0 L10 0" /></g></g>
  </g>`;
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
