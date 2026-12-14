import { Accidental, NoteType, Step } from './note-edits';
import { NoteFacts } from './score-draft';

/** Noms des notes en français. */
export const STEP_NAMES: Record<Step, string> = {
  C: 'do',
  D: 'ré',
  E: 'mi',
  F: 'fa',
  G: 'sol',
  A: 'la',
  B: 'si',
};

/** Noms des figures de note. */
export const FIGURE_NAMES: Record<NoteType, string> = {
  whole: 'ronde',
  half: 'blanche',
  quarter: 'noire',
  eighth: 'croche',
  '16th': 'double croche',
  '32nd': 'triple croche',
};

/** Noms des silences de même durée, et leur genre (pour l'accord de « pointé »). */
const REST_NAMES: Record<NoteType, [string, 'f' | 'm']> = {
  whole: ['pause', 'f'],
  half: ['demi-pause', 'f'],
  quarter: ['soupir', 'm'],
  eighth: ['demi-soupir', 'm'],
  '16th': ['quart de soupir', 'm'],
  '32nd': ['huitième de soupir', 'm'],
};

export const ACCIDENTAL_NAMES: Record<Accidental, string> = {
  sharp: 'dièse',
  flat: 'bémol',
  natural: 'bécarre',
};

export const ACCIDENTAL_SIGNS: Record<Accidental, string> = {
  sharp: '♯',
  flat: '♭',
  natural: '♮',
};

/**
 * Hauteur à la française : octaves comptées depuis le do du milieu du piano, « do 3 » (« do 4 »
 * en notation anglo-saxonne). Altération dite, écrite ou venue de l'armure.
 */
export function pitchName(step: Step, octave: number, alter: number): string {
  const altered = alter === 1 ? ' dièse' : alter === -1 ? ' bémol' : '';
  return `${STEP_NAMES[step]}${altered} ${octave - 1}`;
}

/** « noire pointée · fa dièse 4 », « demi-pause », « croche · la 3 (accord de 2 notes) ». */
export function noteName(note: NoteFacts): string {
  if (!note.pitch) {
    const [name, gender] = note.type ? REST_NAMES[note.type] : REST_NAMES.whole;
    return `${name}${dotted(note.dots, gender)}`;
  }
  const figure = note.type ? FIGURE_NAMES[note.type] : 'note';
  const chord = note.chord > 1 ? ` (accord de ${note.chord} notes)` : '';
  const { step, octave, alter } = note.pitch;
  return `${figure}${dotted(note.dots, 'f')} · ${pitchName(step, octave, alter)}${chord}`;
}

function dotted(dots: number, gender: 'f' | 'm'): string {
  if (dots === 0) {
    return '';
  }
  const word = gender === 'f' ? 'pointée' : 'pointé';
  return dots > 1 ? ` doublement ${word}` : ` ${word}`;
}
