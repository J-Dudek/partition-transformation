import { InjectionToken } from '@angular/core';
import { MeasureStart, Performance } from './verovio';

/** Contexte audio, créé au premier appui sur « Écouter » (les navigateurs l'exigent). */
export const AUDIO_CONTEXT = new InjectionToken<() => AudioContext>('AUDIO_CONTEXT', {
  providedIn: 'root',
  factory: () => () => new AudioContext(),
});

export interface PlayOptions {
  /** Point de départ, en millisecondes dans la partie. */
  from?: number;
  /** 1 = tempo écrit ; 0,6 = plus lent, pour suivre note à note. */
  speed?: number;
  /** Mesure qui commence (identifiant de son `g.measure`), dès le départ puis à chaque mesure. */
  onMeasure?: (id: string) => void;
  /** Fin de la partie. */
  onEnd?: () => void;
}

/** Délai avant la première note : le temps de tout programmer. */
const LEAD_S = 0.1;
const VOLUME = 0.5;

/**
 * Joue une partie avec Web Audio : une voix douce par note (onde triangulaire, attaque brève,
 * extinction en fin de note), sans banque de sons à télécharger. Le son sert à entendre une fausse
 * note ou un rythme faux, pas à imiter l'instrument.
 */
export class ScorePlayer {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices: OscillatorNode[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(private readonly audio: () => AudioContext) {}

  get playing(): boolean {
    return this.master !== null;
  }

  /** Mesure en cours à cet instant de la partie : la dernière commencée. */
  static measureAt(measures: readonly MeasureStart[], time: number): MeasureStart | null {
    return measures.filter((measure) => measure.start <= time).at(-1) ?? null;
  }

  play(performance: Performance, options: PlayOptions = {}): void {
    this.stop();
    const { from = 0, speed = 1, onMeasure, onEnd } = options;
    const context = (this.context ??= this.audio());
    void context.resume();
    const master = context.createGain();
    master.gain.value = VOLUME;
    master.connect(context.destination);
    this.master = master;

    const begin = context.currentTime + LEAD_S;
    const at = (time: number) => (time - from) / speed / 1000;
    for (const note of performance.notes) {
      if (note.start >= from) {
        this.voices.push(
          voice(context, master, note.pitch, begin + at(note.start), note.duration / speed / 1000),
        );
      }
    }

    const current = ScorePlayer.measureAt(performance.measures, from);
    if (current) {
      onMeasure?.(current.id);
    }
    for (const measure of performance.measures) {
      if (measure.start > from) {
        this.later(at(measure.start) + LEAD_S, () => onMeasure?.(measure.id));
      }
    }
    this.later(Math.max(0, at(performance.duration)) + LEAD_S, () => {
      this.stop();
      onEnd?.();
    });
  }

  stop(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.voices.forEach((oscillator) => oscillator.stop());
    this.voices = [];
    this.master?.disconnect();
    this.master = null;
  }

  private later(seconds: number, action: () => void): void {
    this.timers.push(setTimeout(action, seconds * 1000));
  }
}

/** Une note : attaque en 15 ms, tenue qui s'adoucit, extinction de 40 ms en fin de note. */
function voice(
  context: AudioContext,
  output: AudioNode,
  pitch: number,
  start: number,
  duration: number,
): OscillatorNode {
  const oscillator = context.createOscillator();
  oscillator.type = 'triangle';
  oscillator.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
  const envelope = context.createGain();
  const end = start + duration;
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(0.35, start + 0.015);
  envelope.gain.setTargetAtTime(0.2, start + 0.015, 0.15);
  envelope.gain.setTargetAtTime(0, end, 0.04);
  oscillator.connect(envelope).connect(output);
  oscillator.start(start);
  oscillator.stop(end + 0.3);
  return oscillator;
}
