import { FakeAudioContext } from '../../testing/audio';
import { ScorePlayer } from './score-player';
import { Performance } from './verovio';

/** Deux mesures de 4/4 à 120 : do, mi, sol, do aigu (une noire = 500 ms). */
const MARCH: Performance = {
  notes: [
    { start: 0, duration: 500, pitch: 60 },
    { start: 500, duration: 500, pitch: 64 },
    { start: 1000, duration: 1000, pitch: 67 },
    { start: 2000, duration: 2000, pitch: 72 },
  ],
  measures: [
    { start: 0, id: 'm1' },
    { start: 2000, id: 'm2' },
  ],
  duration: 4000,
};

describe('ScorePlayer', () => {
  let audio: FakeAudioContext;
  let player: ScorePlayer;

  beforeEach(() => {
    vi.useFakeTimers();
    audio = new FakeAudioContext();
    player = new ScorePlayer(() => audio.asContext());
  });

  afterEach(() => vi.useRealTimers());

  it('programme chaque note à sa hauteur et à son temps', () => {
    player.play(MARCH);

    expect(audio.resumed).toBe(1);
    expect(audio.notes.map((note) => Math.round(note.frequency))).toEqual([262, 330, 392, 523]);
    const begin = audio.notes[0].start;
    expect(begin).toBeCloseTo(10.1); // juste après l'instant présent
    expect(audio.notes.map((note) => note.start - begin)).toEqual([0, 0.5, 1, 2]);
    expect(audio.notes[3].stop - audio.notes[3].start).toBeCloseTo(2.3); // durée + extinction
  });

  it('annonce chaque mesure quand elle commence, puis la fin', () => {
    const measures: string[] = [];
    const onEnd = vi.fn();
    player.play(MARCH, { onMeasure: (id) => measures.push(id), onEnd });
    expect(measures).toEqual(['m1']);

    vi.advanceTimersByTime(2050);
    expect(measures).toEqual(['m1']);
    vi.advanceTimersByTime(100);
    expect(measures).toEqual(['m1', 'm2']);
    expect(player.playing).toBe(true);

    vi.advanceTimersByTime(2000);
    expect(onEnd).toHaveBeenCalledOnce();
    expect(player.playing).toBe(false);
    expect(audio.connected).toBe(0);
  });

  it('commence à la mesure demandée, plus lentement si on le veut', () => {
    const measures: string[] = [];
    player.play(MARCH, { from: 2000, speed: 0.5, onMeasure: (id) => measures.push(id) });

    expect(measures).toEqual(['m2']);
    expect(audio.notes.map((note) => Math.round(note.frequency))).toEqual([523]);
    expect(audio.notes[0].stop - audio.notes[0].start).toBeCloseTo(4.3);
  });

  it('se tait aussitôt quand on l’arrête, ou quand on relance l’écoute', () => {
    const onEnd = vi.fn();
    player.play(MARCH, { onEnd });
    player.play(MARCH, { from: 2000 });
    expect(audio.notes.slice(0, 4).every((note) => note.cut)).toBe(true);
    expect(audio.connected).toBe(1);

    player.stop();
    expect(audio.notes.every((note) => note.cut)).toBe(true);
    expect(audio.connected).toBe(0);
    vi.runAllTimers();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('trouve la mesure en cours à un instant de la partie', () => {
    expect(ScorePlayer.measureAt(MARCH.measures, 0)?.id).toBe('m1');
    expect(ScorePlayer.measureAt(MARCH.measures, 2500)?.id).toBe('m2');
    expect(ScorePlayer.measureAt([], 100)).toBeNull();
  });
});
