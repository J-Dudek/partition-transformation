import { TestBed } from '@angular/core/testing';
import { ScorePreview } from './score-preview';
import { SCORE_ENGINE, ScoreEngine } from './verovio';

const PAGE = '<svg xmlns="http://www.w3.org/2000/svg"><g class="measure" data-n="1"/></svg>';

describe('ScorePreview', () => {
  let engine: ScoreEngine;

  beforeEach(() => {
    engine = { render: vi.fn(() => [PAGE, PAGE]), engrave: vi.fn() };
    URL.createObjectURL = vi.fn(() => 'blob:apercu');
    URL.revokeObjectURL = vi.fn();
  });

  function create(load: () => Promise<ScoreEngine>) {
    TestBed.configureTestingModule({
      imports: [ScorePreview],
      providers: [{ provide: SCORE_ENGINE, useValue: load }],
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

  it('libère les images à la destruction', async () => {
    const fixture = create(async () => engine);
    fixture.componentRef.setInput('musicXml', '<score-partwise/>');
    await fixture.whenStable();
    fixture.destroy();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
});
