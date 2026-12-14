import { TestBed } from '@angular/core/testing';
import { NotesLoader } from './notes-loader';

describe('NotesLoader', () => {
  async function render() {
    const fixture = TestBed.createComponent(NotesLoader);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('dessine une portée de cinq lignes et sa mesure de notes, sans rien annoncer', async () => {
    const element = await render();
    const svg = element.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    const horizontal = [...element.querySelectorAll('.staff line')].filter(
      (line) => line.getAttribute('y1') === line.getAttribute('y2'),
    );
    expect(horizontal).toHaveLength(5);
    expect(element.querySelectorAll('.note')).toHaveLength(7);
    expect(element.querySelectorAll('.note polygon')).toHaveLength(1); // croches liées
    expect(element.querySelectorAll('.note ellipse.hollow')).toHaveLength(1); // blanche
  });

  it('grave chaque note quand la ligne de lecture passe dessus, de gauche à droite', async () => {
    const element = await render();
    const delays = [...element.querySelectorAll<SVGGElement>('.note')].map((note) =>
      parseFloat(note.style.animationDelay),
    );
    expect(delays[0]).toBeGreaterThan(0);
    expect(delays).toEqual([...delays].sort((a, b) => a - b));
    expect(new Set(delays).size).toBe(delays.length);
  });
});
