/**
 * Opérations sur les notes d'une partie MusicXML (`score-partwise`), dans le document lui-même :
 * lire une hauteur, un accord, les réglages en vigueur (divisions, armure, chiffrage, clé) ; écrire
 * une hauteur, une figure, des ligatures ; défaire une prolongation. Le brouillon de correction
 * (`ScoreDraft`) s'en sert sur sa copie du document.
 */

/** Noms des notes dans l'ordre de la gamme (`step` du MusicXML). */
export const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
export type Step = (typeof STEPS)[number];

/** Figures, de la plus longue à la plus courte (`type` du MusicXML). */
export const NOTE_TYPES = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd'] as const;
export type NoteType = (typeof NOTE_TYPES)[number];

/** Altérations écrites devant une note (`accidental` du MusicXML). */
export const ACCIDENTALS = ['sharp', 'flat', 'natural'] as const;
export type Accidental = (typeof ACCIDENTALS)[number];

export interface Pitch {
  step: Step;
  octave: number;
  /** Demi-tons : 1 pour un dièse, -1 pour un bémol, que l'altération soit écrite ou non. */
  alter: number;
}

/** Durée d'une mesure comparée à son chiffrage, en noires. */
export interface MeasureFill {
  measure: string;
  actual: number;
  expected: number;
  /** Première ou dernière mesure de la partie : elle peut être plus courte (levée, fin). */
  edge: boolean;
}

/** Durée de chaque figure en noires : numérateur, dénominateur. */
const QUARTERS: Record<NoteType, readonly [number, number]> = {
  whole: [4, 1],
  half: [2, 1],
  quarter: [1, 1],
  eighth: [1, 2],
  '16th': [1, 4],
  '32nd': [1, 8],
};
/** Nombre de barres de ligature de chaque figure (0 : elle ne se lie pas). */
const BEAMS: Partial<Record<NoteType, number>> = { eighth: 1, '16th': 2, '32nd': 3 };
const ALTERS: Record<Accidental, number> = { sharp: 1, flat: -1, natural: 0 };
/** Ordre des dièses, puis des bémols, à l'armure. */
const SHARPS: readonly Step[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLATS: readonly Step[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
/** Note posée sur la ligne de chaque clé, en degrés depuis le do 0 (octave × 7 + note). */
const CLEF_DEGREES: Record<string, number> = { G: 4 * 7 + 4, F: 3 * 7 + 3, C: 4 * 7 };
/** Ordre des éléments d'une note dans le schéma MusicXML. */
const NOTE_ORDER = [
  'grace',
  'cue',
  'chord',
  'pitch',
  'unpitched',
  'rest',
  'duration',
  'tie',
  'instrument',
  'footnote',
  'level',
  'voice',
  'type',
  'dot',
  'accidental',
  'time-modification',
  'stem',
  'notehead',
  'notehead-text',
  'staff',
  'beam',
  'notations',
  'lyric',
  'play',
  'listen',
];
/** Degré depuis le do 0 : octave × 7 + rang de la note. */
export function degree(step: Step, octave: number): number {
  return octave * 7 + STEPS.indexOf(step);
}

export function mod(value: number, by: number): number {
  return ((value % by) + by) % by;
}

function gcd(a: number, b: number): number {
  return b === 0 ? Math.abs(a) : gcd(b, a % b);
}

export function child(parent: Element, name: string): Element | null {
  return Array.from(parent.children).find((element) => element.tagName === name) ?? null;
}

export function childrenNamed(parent: Element, name: string): Element[] {
  return Array.from(parent.children).filter((element) => element.tagName === name);
}

export function text(parent: Element, name: string): string | null {
  return child(parent, name)?.textContent?.trim() ?? null;
}

function created(document: Document, name: string, content: string | null = null): Element {
  const element = document.createElement(name);
  if (content !== null) {
    element.textContent = content;
  }
  return element;
}

/** Range un élément à sa place parmi ceux de la note, après ceux de même nom. */
function place(note: Element, element: Element): void {
  const rank = NOTE_ORDER.indexOf(element.tagName);
  const next = Array.from(note.children).find((other) => NOTE_ORDER.indexOf(other.tagName) > rank);
  note.insertBefore(element, next ?? null);
}

export function isNoteType(value: string | null): value is NoteType {
  return (NOTE_TYPES as readonly (string | null)[]).includes(value);
}

export function isAccidental(value: string | null): value is Accidental {
  return (ACCIDENTALS as readonly (string | null)[]).includes(value);
}

export function measureOf(note: Element): string {
  return note.parentElement?.getAttribute('number') ?? '';
}

function voiceOf(note: Element): string {
  return text(note, 'voice') ?? '1';
}

function staffOf(note: Element): string {
  return text(note, 'staff') ?? '1';
}

export function durationOf(element: Element): number {
  return Number(text(element, 'duration') ?? 0) || 0;
}

export function accidentalOf(note: Element): Accidental | null {
  const accidental = text(note, 'accidental');
  return isAccidental(accidental) ? accidental : null;
}

export function pitchOf(note: Element): Pitch | null {
  const pitch = child(note, 'pitch');
  const step = pitch && text(pitch, 'step');
  if (!pitch || !(STEPS as readonly (string | null)[]).includes(step)) {
    return null;
  }
  return {
    step: step as Step,
    octave: Number(text(pitch, 'octave') ?? 4),
    alter: Number(text(pitch, 'alter') ?? 0) || 0,
  };
}

/** Note précédente ou suivante de la mesure, sans traverser un retour en arrière (autre voix). */
function neighbour(note: Element, direction: 'previous' | 'next'): Element | null {
  const sibling = (element: Element) =>
    direction === 'previous' ? element.previousElementSibling : element.nextElementSibling;
  for (let element = sibling(note); element; element = sibling(element)) {
    if (element.tagName === 'note') {
      return element;
    }
    if (element.tagName === 'backup' || element.tagName === 'forward') {
      return null;
    }
  }
  return null;
}

/** Notes jouées ensemble : la première, puis celles marquées `chord` qui la suivent. */
export function chordOf(note: Element): Element[] {
  let head = note;
  for (let previous = neighbour(head, 'previous'); child(head, 'chord') && previous;) {
    head = previous;
    previous = neighbour(head, 'previous');
  }
  const chord = [head];
  for (let next = neighbour(head, 'next'); next && child(next, 'chord');) {
    chord.push(next);
    next = neighbour(next, 'next');
  }
  return chord;
}

interface Context {
  divisions: number;
  fifths: number;
  beats: number;
  beatType: number;
  /** Portées de la partie (2 pour un piano). */
  staves: number;
  /** Degré de la ligne du milieu de chaque portée (numéro de portée → degré). */
  middles: Map<string, number>;
}

/**
 * Réglages en vigueur juste avant `target` dans sa mesure (`null` : à la fin de ses réglages),
 * lus dans les `attributes` de la partie depuis son début.
 */
function contextBefore(measure: Element, target: Element | null): Context {
  const context: Context = {
    divisions: 1,
    fifths: 0,
    beats: 4,
    beatType: 4,
    staves: 1,
    middles: new Map(),
  };
  for (const current of childrenNamed(measure.parentElement!, 'measure')) {
    for (const element of Array.from(current.children)) {
      if (element === target) {
        return context;
      }
      if (element.tagName === 'attributes') {
        read(element, context);
      }
    }
    if (current === measure) {
      break;
    }
  }
  return context;
}

function read(attributes: Element, context: Context): void {
  const divisions = Number(text(attributes, 'divisions'));
  if (divisions > 0) {
    context.divisions = divisions;
  }
  if (Number(text(attributes, 'staves')) > 0) {
    context.staves = Number(text(attributes, 'staves'));
  }
  const key = child(attributes, 'key');
  if (key && text(key, 'fifths') !== null) {
    context.fifths = Number(text(key, 'fifths')) || 0;
  }
  const time = child(attributes, 'time');
  if (time && Number(text(time, 'beats')) > 0 && Number(text(time, 'beat-type')) > 0) {
    context.beats = Number(text(time, 'beats'));
    context.beatType = Number(text(time, 'beat-type'));
  }
  for (const clef of childrenNamed(attributes, 'clef')) {
    const sign = text(clef, 'sign') ?? '';
    const line = Number(text(clef, 'line') ?? (sign === 'F' ? 4 : sign === 'C' ? 3 : 2));
    const shift = Number(text(clef, 'clef-octave-change') ?? 0) || 0;
    if (sign in CLEF_DEGREES) {
      context.middles.set(
        clef.getAttribute('number') ?? '1',
        CLEF_DEGREES[sign] + 2 * (3 - line) + 7 * shift,
      );
    }
  }
}

/** Degré de la ligne du milieu de la portée de la note (si, en clé de sol). */
export function staffMiddle(note: Element): number {
  const context = contextBefore(note.parentElement!, note);
  return context.middles.get(staffOf(note)) ?? CLEF_DEGREES['G'] + 2;
}

/** Altération que donne l'armure à cette note. */
function keyAlter(fifths: number, step: Step): number {
  if (fifths > 0) {
    return SHARPS.slice(0, fifths).includes(step) ? 1 : 0;
  }
  return FLATS.slice(0, -fifths).includes(step) ? -1 : 0;
}

/**
 * Altération d'une note sans altération écrite : celle de l'armure, sauf si une note de même nom
 * et de même octave en porte une plus tôt dans la mesure, sur la même portée.
 */
function impliedAlter(note: Element, step: Step, octave: number): number {
  const measure = note.parentElement!;
  let alter = keyAlter(contextBefore(measure, note).fifths, step);
  for (const other of childrenNamed(measure, 'note')) {
    if (other === note) {
      break;
    }
    const pitch = pitchOf(other);
    if (
      pitch?.step === step &&
      pitch.octave === octave &&
      staffOf(other) === staffOf(note) &&
      child(other, 'accidental')
    ) {
      alter = pitch.alter;
    }
  }
  return alter;
}

/**
 * Nouvelle hauteur, avec ou sans altération écrite. Une liaison de prolongation ne lie que deux
 * notes de même hauteur : elle est retirée. Les notes suivantes de la mesure qui suivaient
 * l'altération de l'ancienne ou de la nouvelle hauteur sont mises à jour.
 */
export function repitch(
  note: Element,
  step: Step,
  octave: number,
  accidental: Accidental | null,
): void {
  const before = pitchOf(note);
  untie(note);
  const alter = accidental === null ? impliedAlter(note, step, octave) : ALTERS[accidental];
  writePitch(note, { step, octave, alter });
  child(note, 'accidental')?.remove();
  if (accidental !== null) {
    place(note, created(note.ownerDocument, 'accidental', accidental));
  }
  const touched = [before, { step, octave }];
  let after = false;
  for (const other of childrenNamed(note.parentElement!, 'note')) {
    const pitch = pitchOf(other);
    if (
      after &&
      pitch &&
      !child(other, 'accidental') &&
      staffOf(other) === staffOf(note) &&
      touched.some((old) => old?.step === pitch.step && old.octave === pitch.octave)
    ) {
      writePitch(other, { ...pitch, alter: impliedAlter(other, pitch.step, pitch.octave) });
    }
    after ||= other === note;
  }
}

const ACCIDENTAL_OF_ALTER: Readonly<Record<number, Accidental>> = {
  1: 'sharp',
  [-1]: 'flat',
  0: 'natural',
};

/**
 * Même hauteur que `pitch`, altération écrite seulement si l'armure et les altérations qui
 * précèdent dans la mesure ne la donnent pas déjà.
 */
export function soundAs(note: Element, { step, octave, alter }: Pitch): void {
  const implied = impliedAlter(note, step, octave);
  repitch(note, step, octave, implied === alter ? null : (ACCIDENTAL_OF_ALTER[alter] ?? null));
}

/** Écrit la hauteur ; un silence devient une note de sa durée. */
function writePitch(note: Element, { step, octave, alter }: Pitch): void {
  const document = note.ownerDocument;
  const pitch = created(document, 'pitch');
  pitch.append(created(document, 'step', step));
  if (alter !== 0) {
    pitch.append(created(document, 'alter', String(alter)));
  }
  pitch.append(created(document, 'octave', String(octave)));
  const old = child(note, 'pitch') ?? child(note, 'rest');
  if (old) {
    note.replaceChild(pitch, old);
  } else {
    place(note, pitch);
  }
  if (!child(note, 'type')) {
    const figure = figureOf(note);
    if (figure) {
      writeFigure(note, figure.type, figure.dots);
    }
  }
}

/** Figure d'une durée sans figure écrite (silence d'une mesure entière), si elle en a une. */
export function figureOf(note: Element): { type: NoteType; dots: number } | null {
  const { divisions } = contextBefore(note.parentElement!, note);
  for (const type of NOTE_TYPES) {
    for (const dots of [0, 1, 2]) {
      const [numerator, denominator] = length(type, dots, [1, 1], divisions);
      if (numerator === durationOf(note) * denominator) {
        return { type, dots };
      }
    }
  }
  return null;
}

/** Prolongations de la note retirées, et celles des notes auxquelles elle était liée. */
export function untie(note: Element): void {
  const pitch = pitchOf(note);
  if (!pitch) {
    return;
  }
  const notes = Array.from(note.closest('part')?.getElementsByTagName('note') ?? []);
  const index = notes.indexOf(note);
  const partner = (other: Element) => {
    const height = pitchOf(other);
    return (
      voiceOf(other) === voiceOf(note) &&
      height?.step === pitch.step &&
      height.octave === pitch.octave &&
      height.alter === pitch.alter
    );
  };
  if (hasTie(note, 'start')) {
    const next = notes.slice(index + 1).find(partner);
    if (next) {
      dropTie(next, 'stop');
    }
  }
  if (hasTie(note, 'stop')) {
    const previous = notes.slice(0, index).reverse().find(partner);
    if (previous) {
      dropTie(previous, 'start');
    }
  }
  dropTie(note, 'start');
  dropTie(note, 'stop');
}

function hasTie(note: Element, type: 'start' | 'stop'): boolean {
  return childrenNamed(note, 'tie').some((tie) => tie.getAttribute('type') === type);
}

function dropTie(note: Element, type: 'start' | 'stop'): void {
  childrenNamed(note, 'tie')
    .filter((tie) => tie.getAttribute('type') === type)
    .forEach((tie) => tie.remove());
  const notations = child(note, 'notations');
  if (notations) {
    childrenNamed(notations, 'tied')
      .filter((tied) => tied.getAttribute('type') === type)
      .forEach((tied) => tied.remove());
    if (notations.children.length === 0) {
      notations.remove();
    }
  }
}

/** Durée en divisions d'une figure : numérateur, dénominateur (réduits). */
function length(
  type: NoteType,
  dots: number,
  [actual, normal]: readonly [number, number],
  divisions: number,
): [number, number] {
  const [quarters, per] = QUARTERS[type];
  const numerator = quarters * (2 ** (dots + 1) - 1) * normal * divisions;
  const denominator = per * 2 ** dots * actual;
  const common = gcd(numerator, denominator);
  return [numerator / common, denominator / common];
}

/**
 * Durée en divisions de la figure pour cette note (triolet compris). Quand elle n'est pas entière,
 * les divisions de la partie sont multipliées d'autant, et toutes ses durées avec elles.
 */
export function lengthIn(note: Element, type: NoteType, dots: number): number {
  const modification = child(note, 'time-modification');
  const ratio: [number, number] = modification
    ? [
        Number(text(modification, 'actual-notes')) || 1,
        Number(text(modification, 'normal-notes')) || 1,
      ]
    : [1, 1];
  const { divisions } = contextBefore(note.parentElement!, note);
  const [numerator, denominator] = length(type, dots, ratio, divisions);
  if (denominator > 1) {
    scaleDivisions(note.closest('part')!, denominator);
  }
  return numerator;
}

function scaleDivisions(part: Element, factor: number): void {
  for (const name of ['divisions', 'duration', 'offset']) {
    for (const element of Array.from(part.getElementsByTagName(name))) {
      element.textContent = String(Number(element.textContent) * factor);
    }
  }
}

export function writeDuration(note: Element, value: number): void {
  const duration = child(note, 'duration');
  if (duration) {
    duration.textContent = String(value);
  } else {
    place(note, created(note.ownerDocument, 'duration', String(value)));
  }
}

export function writeFigure(note: Element, type: NoteType, dots: number): void {
  child(note, 'type')?.remove();
  childrenNamed(note, 'dot').forEach((dot) => dot.remove());
  place(note, created(note.ownerDocument, 'type', type));
  for (let count = 0; count < dots; count++) {
    place(note, created(note.ownerDocument, 'dot'));
  }
}

/**
 * La voix suivante de la mesure commence par un retour en arrière (`backup`) jusqu'au début de la
 * mesure : il s'allonge ou se raccourcit comme la voix modifiée, pour qu'elle reste à sa place.
 */
export function shiftNextBackup(after: Element, delta: number): void {
  for (let element = after.nextElementSibling; element; element = element.nextElementSibling) {
    if (element.tagName === 'backup') {
      const value = durationOf(element) + delta;
      if (value > 0) {
        child(element, 'duration')!.textContent = String(value);
      } else {
        element.remove();
      }
      return;
    }
  }
}

/** Une note seule devient un silence de même durée, sans ce qui ne vaut que pour une note. */
export function toRest(note: Element): void {
  untie(note);
  note.replaceChild(created(note.ownerDocument, 'rest'), child(note, 'pitch')!);
  for (const name of ['accidental', 'stem', 'notehead', 'notations', 'lyric']) {
    childrenNamed(note, name).forEach((element) => element.remove());
  }
  rebeam(note);
}

/**
 * La première note d'un accord est retirée : la suivante prend sa place, avec les ligatures et les
 * paroles qui portaient sur l'accord.
 */
export function promoteToHead(next: Element, head: Element): void {
  child(next, 'chord')?.remove();
  for (const name of ['beam', 'lyric']) {
    if (childrenNamed(next, name).length === 0) {
      childrenNamed(head, name).forEach((element) => place(next, element));
    }
  }
}

function beamLevels(note: Element): number {
  const type = text(note, 'type');
  return child(note, 'rest') || !isNoteType(type) ? 0 : (BEAMS[type] ?? 0);
}

function firstBeam(note: Element): string | null {
  const beam = childrenNamed(note, 'beam').find(
    (element) => (element.getAttribute('number') ?? '1') === '1',
  );
  return beam?.textContent?.trim() ?? null;
}

/**
 * Refait les ligatures du groupe où se trouvait la note : les notes qui ne se lient plus (noire,
 * silence…) le coupent, une note restée seule garde son crochet, et les barres secondaires suivent
 * les figures.
 */
export function rebeam(note: Element): void {
  const head = chordOf(note)[0];
  if (firstBeam(head) === null) {
    return;
  }
  const heads = childrenNamed(head.parentElement!, 'note').filter(
    (other) => !child(other, 'chord') && !child(other, 'grace') && voiceOf(other) === voiceOf(head),
  );
  let start = heads.indexOf(head);
  while (start > 0 && firstBeam(heads[start]) !== 'begin' && inBeam(heads[start - 1], 'end')) {
    start--;
  }
  let end = heads.indexOf(head);
  while (
    end < heads.length - 1 &&
    firstBeam(heads[end]) !== 'end' &&
    inBeam(heads[end + 1], 'begin')
  ) {
    end++;
  }
  const run = heads.slice(start, end + 1);
  for (const member of run) {
    chordOf(member).forEach((note) => childrenNamed(note, 'beam').forEach((beam) => beam.remove()));
  }
  let group: Element[] = [];
  for (const member of [...run, null]) {
    if (member && beamLevels(member) > 0) {
      group.push(member);
    } else {
      writeBeams(group);
      group = [];
    }
  }
}

/** La note fait partie d'un groupe lié, sans en être `boundary` (sa fin, ou son début). */
function inBeam(note: Element, boundary: 'begin' | 'end'): boolean {
  const beam = firstBeam(note);
  return beam !== null && beam !== boundary;
}

/**
 * Ligatures d'un groupe de notes qui se lient toutes, niveau par niveau ; une note seule à un
 * niveau y prend un crochet tourné vers la précédente (vers la suivante en tête de groupe).
 */
function writeBeams(group: Element[]): void {
  if (group.length < 2) {
    return;
  }
  const deepest = Math.max(...group.map(beamLevels));
  for (let level = 1; level <= deepest; level++) {
    group.forEach((note, index) => {
      if (beamLevels(note) < level) {
        return;
      }
      const before = index > 0 && beamLevels(group[index - 1]) >= level;
      const after = index < group.length - 1 && beamLevels(group[index + 1]) >= level;
      const value =
        before && after
          ? 'continue'
          : before
            ? 'end'
            : after
              ? 'begin'
              : index === 0
                ? 'forward hook'
                : 'backward hook';
      const beam = created(note.ownerDocument, 'beam', value);
      beam.setAttribute('number', String(level));
      place(note, beam);
    });
  }
}

/**
 * Silence neuf, sans durée ni figure encore, de la voix et de la portée de `like` ; marqué comme
 * note d'accord si `chord`.
 */
export function blankLike(like: Element, chord = false): Element {
  const document = like.ownerDocument;
  const note = created(document, 'note');
  if (chord) {
    note.append(created(document, 'chord'));
  }
  note.append(created(document, 'rest'));
  for (const name of ['voice', 'staff']) {
    const value = text(like, name);
    if (value !== null) {
      place(note, created(document, name, value));
    }
  }
  return note;
}

/** Une note ajoutée entre deux notes liées entre dans leur groupe ; un silence le coupe. */
export function rebeamInserted(note: Element): void {
  const previous = neighbour(note, 'previous');
  const next = neighbour(note, 'next');
  if (previous && next && inBeam(chordOf(previous)[0], 'end') && inBeam(next, 'begin')) {
    const beam = created(note.ownerDocument, 'beam', 'continue');
    beam.setAttribute('number', '1');
    place(note, beam);
    rebeam(note);
  }
}

/**
 * Ajoute une mesure vide (une pause par portée, de la durée du chiffrage en vigueur) après
 * celle-ci, dans chaque partie au même rang ; les mesures suivantes sont renumérotées. Rend la
 * mesure ajoutée à la partie de `measure`.
 */
export function insertMeasureAfter(measure: Element): Element {
  const part = measure.parentElement!;
  const rank = childrenNamed(part, 'measure').indexOf(measure);
  let added = measure;
  for (const other of childrenNamed(part.parentElement!, 'part')) {
    const before = childrenNamed(other, 'measure')[rank];
    if (before) {
      const fresh = emptyMeasureAfter(before);
      added = other === part ? fresh : added;
    }
  }
  return added;
}

function emptyMeasureAfter(before: Element): Element {
  const document = before.ownerDocument;
  const fresh = created(document, 'measure');
  before.after(fresh);
  renumberFrom(fresh, before.getAttribute('number') ?? '');
  const { divisions, beats, beatType, staves } = contextBefore(before, null);
  const whole = divisions * 4 * beats;
  const common = gcd(whole, beatType);
  if (beatType / common > 1) {
    scaleDivisions(before.parentElement!, beatType / common);
  }
  const duration = String(whole / common);
  for (let staff = 1; staff <= staves; staff++) {
    if (staff > 1) {
      const backup = created(document, 'backup');
      backup.append(created(document, 'duration', duration));
      fresh.append(backup);
    }
    const rest = created(document, 'rest');
    rest.setAttribute('measure', 'yes');
    const note = created(document, 'note');
    note.append(rest, created(document, 'duration', duration));
    note.append(created(document, 'voice', String(staff === 1 ? 1 : (staff - 1) * 4 + 1)));
    if (staves > 1) {
      note.append(created(document, 'staff', String(staff)));
    }
    fresh.append(note);
  }
  return fresh;
}

const WHOLE_NUMBER = /^\d+$/;

/** Numéro de la mesure ajoutée après la mesure `previous`, et décalage des suivantes. */
function renumberFrom(fresh: Element, previous: string): void {
  if (!WHOLE_NUMBER.test(previous)) {
    fresh.setAttribute('number', `${previous}a`);
    return;
  }
  fresh.setAttribute('number', String(Number(previous) + 1));
  for (let next = fresh.nextElementSibling; next; next = next.nextElementSibling) {
    const number = next.getAttribute('number') ?? '';
    if (next.tagName === 'measure' && WHOLE_NUMBER.test(number)) {
      next.setAttribute('number', String(Number(number) + 1));
    }
  }
}

/** Durée d'une mesure (sa voix la plus longue), comparée à son chiffrage. */
export function measureFill(measure: Element): MeasureFill {
  const context = contextBefore(measure, null);
  let cursor = 0;
  let longest = 0;
  for (const element of Array.from(measure.children)) {
    if (element.tagName === 'note' && !child(element, 'chord') && !child(element, 'grace')) {
      cursor += durationOf(element);
    } else if (element.tagName === 'backup') {
      cursor -= durationOf(element);
    } else if (element.tagName === 'forward') {
      cursor += durationOf(element);
    }
    longest = Math.max(longest, cursor);
  }
  const measures = childrenNamed(measure.parentElement!, 'measure');
  return {
    measure: measure.getAttribute('number') ?? '',
    actual: longest / context.divisions,
    expected: (context.beats * 4) / context.beatType,
    edge: measure === measures[0] || measure === measures.at(-1),
  };
}
