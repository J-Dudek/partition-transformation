import { noteName, pitchName } from './note-names';
import { NoteFacts } from './score-draft';

function facts(overrides: Partial<NoteFacts>): NoteFacts {
  return {
    id: 'note-1',
    measure: '1',
    pitch: { step: 'F', octave: 5, alter: 0 },
    accidental: null,
    type: 'quarter',
    dots: 0,
    chord: 1,
    grace: false,
    sourceMeasure: '1',
    ...overrides,
  };
}

describe('noms des notes', () => {
  it('compte les octaves à la française, do 3 au milieu du piano', () => {
    expect(pitchName('C', 4, 0)).toBe('do 3');
    expect(pitchName('F', 5, 1)).toBe('fa dièse 4');
    expect(pitchName('B', 3, -1)).toBe('si bémol 2');
  });

  it('nomme une note avec sa figure, et son accord', () => {
    expect(noteName(facts({ dots: 1 }))).toBe('noire pointée · fa 4');
    expect(noteName(facts({ type: 'eighth', chord: 2 }))).toBe('croche · fa 4 (accord de 2 notes)');
  });

  it('nomme un silence d’après sa durée', () => {
    expect(noteName(facts({ pitch: null, type: 'half' }))).toBe('demi-pause');
    expect(noteName(facts({ pitch: null, type: 'quarter', dots: 1 }))).toBe('soupir pointé');
    expect(noteName(facts({ pitch: null, type: null }))).toBe('pause');
  });
});
