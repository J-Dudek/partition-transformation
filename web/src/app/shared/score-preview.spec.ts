import { TestBed } from '@angular/core/testing';
import { FakeAudioContext } from '../../testing/audio';
import { ScorePreview } from './score-preview';
import { AUDIO_CONTEXT } from './score-player';
import { Performance, SCORE_ENGINE, ScoreEngine } from './verovio';

/** Une portée de 5 lignes (interligne 100) entre `left` et `right`, à la manière de Verovio. */
function measure(id: string, n: string, left: number, right: number): string {
  const lines = [500, 600, 700, 800, 900]
    .map((y) => `<path d="M${left} ${y} L${right} ${y}" />`)
    .join('');
  return `<g id="${id}" class="measure" data-n="${n}"><g class="staff">${lines}</g></g>`;
}

/** Page de 4000 × 2000 unités : la mesure 1 à gauche, la mesure 2 à droite. */
const PAGE = `<svg xmlns="http://www.w3.org/2000/svg">
  <svg class="definition-scale" viewBox="0 0 4000 2000"><g class="page-margin" transform="translate(0, 0)">
    ${measure('m1', '1', 0, 2000)}${measure('m2', '2', 2000, 4000)}
  </g></svg></svg>`;

/** Seconde page, sans mesure à surligner. */
const BLANK = '<svg xmlns="http://www.w3.org/2000/svg"/>';

/** Deux mesures courtes, pour suivre l'écoute sans attendre. */
const PERFORMANCE: Performance = {
  notes: [
    { start: 0, duration: 200, pitch: 60 },
    { start: 200, duration: 200, pitch: 67 },
  ],
  measures: [
    { start: 0, id: 'm1' },
    { start: 200, id: 'm2' },
  ],
  duration: 400,
};

describe('ScorePreview', () => {
  let engine: ScoreEngine;
  let audio: FakeAudioContext;

  beforeEach(() => {
    engine = {
      render: vi.fn(() => ({ pages: [PAGE, BLANK], performance: PERFORMANCE })),
      engrave: vi.fn(),
      pageCounter: vi.fn(),
    };
    audio = new FakeAudioContext();
    URL.createObjectURL = vi.fn(() => 'blob:apercu');
    URL.revokeObjectURL = vi.fn();
  });

  function create(load: () => Promise<ScoreEngine>) {
    TestBed.configureTestingModule({
      imports: [ScorePreview],
      providers: [
        { provide: SCORE_ENGINE, useValue: load },
        { provide: AUDIO_CONTEXT, useValue: () => audio.asContext() },
      ],
    });
    return TestBed.createComponent(ScorePreview);
  }

  it('grave une image par page', async () => {
    const fixture = create(async () => engine);
    fixture.componentRef.setInput('musicXml', '<score-partwise/>');
    fixture.componentRef.setInput('flagged', [1]);
    await fixture.whenStable();

    const images = fixture.nativeElement.querySelectorAll('img');
    expect(images).toHaveLength(2);
    expect(images[1].getAttribute('alt')).toBe('Aperçu, page 2 sur 2');
    expect(engine.render).toHaveBeenCalledWith('<score-partwise/>', expect.any(Number));
  });

  it("n'appelle pas le moteur sans MusicXML", async () => {
    const load = vi.fn(async () => engine);
    const fixture = create(load);
    await fixture.whenStable();
    expect(load).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('img')).toBeNull();
  });

  it('prévient quand le moteur ne se charge pas', async () => {
    const fixture = create(() => Promise.reject(new Error('wasm')));
    fixture.componentRef.setInput('musicXml', '<score-partwise/>');
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Le PDF reste disponible');
  });

  async function ready() {
    const fixture = create(async () => engine);
    fixture.componentRef.setInput('musicXml', '<score-partwise/>');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const listen = () => element.querySelector<HTMLButtonElement>('[aria-label="Écoute"] button')!;
    const status = () => element.querySelector('[aria-label="Écoute"] [aria-live]')!.textContent;
    const mark = () => element.querySelector<HTMLElement>('.playing');
    return { fixture, element, listen, status, mark };
  }

  it('fait écouter la partie en surlignant la mesure jouée, jusqu’à la fin', async () => {
    const { fixture, element, listen, status, mark } = await ready();
    expect(listen().textContent?.trim()).toBe('Écouter');
    expect(status()).toContain('Touchez une mesure pour l’écouter');

    listen().click();
    await fixture.whenStable();
    expect(audio.notes).toHaveLength(2);
    expect(listen().textContent?.trim()).toBe('Arrêter');
    expect(listen().getAttribute('aria-pressed')).toBe('true');
    expect(status()).toContain('Mesure 1');
    const frames = element.querySelectorAll('.score-frame');
    expect(frames[0].querySelector('.playing')).not.toBeNull();
    expect(mark()!.style.left).toBe('0%');
    expect(mark()!.style.width).toBe('50%');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(status()).toContain('Mesure 2');
    });
    expect(mark()!.style.left).toBe('50%');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(listen().textContent?.trim()).toBe('Écouter');
    });
    expect(mark()).toBeNull();
    expect(audio.connected).toBe(0);
  });

  it('s’arrête à la demande', async () => {
    const { fixture, listen, mark } = await ready();
    listen().click();
    await fixture.whenStable();
    listen().click();
    await fixture.whenStable();

    expect(audio.notes.every((note) => note.cut)).toBe(true);
    expect(mark()).toBeNull();
  });

  it('fait écouter à partir de la mesure touchée', async () => {
    const { fixture, element, status } = await ready();
    const image = element.querySelector('img')!;
    image.getBoundingClientRect = () => ({ width: 400, height: 200 }) as DOMRect;
    const touch = new MouseEvent('click', { bubbles: true });
    Object.defineProperties(touch, { offsetX: { value: 300 }, offsetY: { value: 80 } });

    image.dispatchEvent(touch);
    await fixture.whenStable();

    expect(status()).toContain('Mesure 2');
    expect(audio.notes.map((note) => Math.round(note.frequency))).toEqual([392]);
    expect(element.querySelector<HTMLInputElement>('.from input')!.value).toBe('2');
  });

  it('fait écouter à partir de la mesure saisie, au clavier', async () => {
    const { fixture, element, listen, status } = await ready();
    const from = element.querySelector<HTMLInputElement>('.from input')!;
    expect(from.closest('label')!.textContent).toContain('depuis la mesure');
    from.value = '2';
    from.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    listen().click();
    await fixture.whenStable();

    expect(status()).toContain('Mesure 2');
    expect(audio.notes.map((note) => Math.round(note.frequency))).toEqual([392]);
  });

  it('joue plus lentement au choix', async () => {
    const { fixture, element, listen } = await ready();
    element.querySelector<HTMLInputElement>('[aria-label="Vitesse"] input')!.click();
    await fixture.whenStable();
    listen().click();

    const [first, second] = audio.notes;
    expect(second.start - first.start).toBeCloseTo(0.2 / 0.6);
  });

  it('ne propose pas d’écoute sans note', async () => {
    engine.render = vi.fn(() => ({
      pages: [PAGE],
      performance: { notes: [], measures: [], duration: 0 },
    }));
    const { element } = await ready();
    expect(element.querySelector('[aria-label="Écoute"]')).toBeNull();
  });

  it('libère les images à la destruction', async () => {
    const fixture = create(async () => engine);
    fixture.componentRef.setInput('musicXml', '<score-partwise/>');
    await fixture.whenStable();
    fixture.destroy();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
});
