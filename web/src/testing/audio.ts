/** Note programmée sur le faux contexte audio : fréquence, début et fin, en secondes. */
export interface ScheduledNote {
  frequency: number;
  start: number;
  stop: number;
  /** Arrêtée avant sa fin programmée (« Arrêter »). */
  cut: boolean;
}

/**
 * Contexte Web Audio factice : garde les notes programmées par le lecteur au lieu de les jouer
 * (jsdom n'a pas de Web Audio).
 */
export class FakeAudioContext {
  currentTime = 10;
  readonly destination = {} as AudioDestinationNode;
  readonly notes: ScheduledNote[] = [];
  resumed = 0;
  /** Sorties générales encore branchées sur les haut-parleurs. */
  connected = 0;

  resume(): Promise<void> {
    this.resumed++;
    return Promise.resolve();
  }

  createGain(): GainNode {
    const param = {
      value: 1,
      setValueAtTime: () => param,
      linearRampToValueAtTime: () => param,
      setTargetAtTime: () => param,
    };
    const node = {
      gain: param,
      connect: (target: unknown) => {
        if (target === this.destination) {
          this.connected++;
        }
        return target;
      },
      disconnect: () => {
        this.connected--;
      },
    };
    return node as unknown as GainNode;
  }

  createOscillator(): OscillatorNode {
    const note: ScheduledNote = { frequency: 0, start: NaN, stop: NaN, cut: false };
    const oscillator = {
      type: 'sine',
      frequency: {
        get value() {
          return note.frequency;
        },
        set value(frequency: number) {
          note.frequency = frequency;
        },
      },
      connect: (target: unknown) => target,
      start: (time: number) => {
        note.start = time;
        this.notes.push(note);
      },
      stop: (time?: number) => {
        if (time === undefined) {
          note.cut = true;
        } else {
          note.stop = time;
        }
      },
    };
    return oscillator as unknown as OscillatorNode;
  }

  asContext(): AudioContext {
    return this as unknown as AudioContext;
  }
}
