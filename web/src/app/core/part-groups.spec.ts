import { part } from '../../testing/fixtures';
import { partGroups, voiceLabel } from './part-groups';

describe('partGroups', () => {
  const names = new Map([
    ['clarinette-sib', 'Clarinette Sib'],
    ['trompette-sib', 'Trompette Sib'],
  ]);

  it('regroupe les parties par instrument, dans l’ordre reçu (des aigus aux percussions)', () => {
    const parts = [
      part({ id: 'cl1', instrument: 'clarinette-sib', pupitre: 1, label: 'Clarinette Sib 1' }),
      part({ id: 'cl2', instrument: 'clarinette-sib', pupitre: 2, label: 'Clarinette Sib 2' }),
      part({ id: 'tp1', instrument: 'trompette-sib', pupitre: 1, label: 'Trompette Sib 1' }),
    ];

    expect(
      partGroups(parts, names).map(({ name, parts }) => [name, parts.map(({ id }) => id)]),
    ).toEqual([
      ['Clarinette Sib', ['cl1', 'cl2']],
      ['Trompette Sib', ['tp1']],
    ]);
  });

  it('met d’abord l’instrument du membre', () => {
    const parts = [
      part({ id: 'cl1', instrument: 'clarinette-sib' }),
      part({ id: 'x', instrument: null }),
      part({ id: 'tp1', instrument: 'trompette-sib' }),
    ];

    expect(partGroups(parts, names, 'trompette-sib').map(({ name, mine }) => [name, mine])).toEqual(
      [
        ['Trompette Sib', true],
        ['Clarinette Sib', false],
        ['Autres parties', false],
      ],
    );
  });

  it('nomme un instrument inconnu d’après sa partie, et range à part celles sans instrument', () => {
    const parts = [
      part({ id: 'cor', instrument: 'cor-de-chasse', pupitre: 3, label: 'Cor de chasse 3' }),
      part({ id: 'x', instrument: null, pupitre: null, label: 'Partie' }),
      part({ id: 'y', instrument: null, pupitre: null, label: 'Chant' }),
    ];

    expect(partGroups(parts, names).map(({ name, parts }) => [name, parts.length])).toEqual([
      ['Cor de chasse', 1],
      ['Autres parties', 2],
    ]);
  });
});

describe('voiceLabel', () => {
  it('nomme la voix d’après le pupitre, sinon d’après la partie', () => {
    expect(voiceLabel(part({ pupitre: 1 }))).toBe('1re voix');
    expect(voiceLabel(part({ pupitre: 3 }))).toBe('3e voix');
    expect(voiceLabel(part({ pupitre: null, label: 'Tuba' }))).toBe('Tuba');
  });
});
