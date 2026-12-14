/**
 * Brouillon de correction d'une partie en MusicXML (`score-partwise`) : hauteur, figure, ajout ou
 * suppression d'une note, d'un silence ou d'une mesure, faits dans le document lui-même pour que
 * le fichier enregistré reste la lecture d'Audiveris, corrigée là où le musicien l'a voulu. Chaque
 * correction rend un nouveau brouillon : l'éditeur garde les précédents pour annuler.
 *
 * Chaque note et chaque silence reçoit un identifiant (`id`), que Verovio reprend dans ses pages
 * SVG : c'est ainsi qu'une note touchée sur la gravure se retrouve dans le MusicXML. Chaque mesure
 * garde son numéro de départ (`source-number`), celui des cadres de l'original, même quand une
 * mesure ajoutée décale la numérotation. Le fichier enregistré ne garde ni l'un ni l'autre.
 */

import {
  Accidental,
  accidentalOf,
  blankLike,
  chordOf,
  child,
  childrenNamed,
  degree,
  durationOf,
  figureOf,
  insertMeasureAfter,
  isAccidental,
  isNoteType,
  lengthIn,
  MeasureFill,
  measureFill,
  measureOf,
  mod,
  NoteType,
  Pitch,
  pitchOf,
  promoteToHead,
  rebeam,
  rebeamInserted,
  repitch,
  shiftNextBackup,
  soundAs,
  staffMiddle,
  Step,
  STEPS,
  text,
  toRest,
  untie,
  writeDuration,
  writeFigure,
} from './note-edits';

/** Ce que l'éditeur montre d'une note ou d'un silence. */
export interface NoteFacts {
  id: string;
  /** Numéro de la mesure (`number`). */
  measure: string;
  /** Hauteur ; `null` pour un silence. */
  pitch: Pitch | null;
  /** Altération écrite devant la note. */
  accidental: Accidental | null;
  /** Figure ; `null` pour un silence qui remplit la mesure sans figure écrite. */
  type: NoteType | null;
  dots: number;
  /** Notes jouées ensemble, celle-ci comprise (1 hors accord). */
  chord: number;
  /** Petite note (appoggiature) : sans durée propre. */
  grace: boolean;
  /** Numéro de la mesure dans la partition reçue (celui des cadres de l'original) ; `null` pour
   * une mesure ajoutée. */
  sourceMeasure: string | null;
}

/** Où ajouter une note ou un silence, par rapport à la note choisie et à son accord. */
export type Placement = 'before' | 'after';

/** Correction qui a fait disparaître ou déplacé la note choisie : celle à choisir ensuite. */
export interface Revision {
  draft: ScoreDraft;
  selected: string | null;
}

export class ScoreDraftError extends Error {}

const ID_PREFIX = 'note-';
const SOURCE = 'source-number';

export class ScoreDraft {
  private readonly notes: Element[];

  private constructor(private readonly document: XMLDocument) {
    this.notes = Array.from(document.getElementsByTagName('note'));
  }

  /** Lit le MusicXML et donne un identifiant à chaque note et à chaque silence. */
  static parse(xml: string): ScoreDraft {
    const document = new DOMParser().parseFromString(xml, 'application/xml');
    if (
      document.getElementsByTagName('parsererror').length > 0 ||
      document.documentElement.tagName !== 'score-partwise'
    ) {
      throw new ScoreDraftError('Partition illisible : MusicXML « score-partwise » attendu.');
    }
    Array.from(document.getElementsByTagName('note')).forEach((note, index) =>
      note.setAttribute('id', `${ID_PREFIX}${index + 1}`),
    );
    for (const measure of Array.from(document.getElementsByTagName('measure'))) {
      measure.setAttribute(SOURCE, measure.getAttribute('number') ?? '');
    }
    return new ScoreDraft(document);
  }

  /** Notes et silences dans l'ordre du document : partie par partie, mesure par mesure. */
  ids(): string[] {
    return this.notes.map((note) => note.getAttribute('id') ?? '');
  }

  /** Première note (ou premier silence) de la mesure qui porte ce numéro. */
  firstOf(measure: string): string | null {
    const note = this.notes.find((candidate) => measureOf(candidate) === measure);
    return note?.getAttribute('id') ?? null;
  }

  facts(id: string): NoteFacts | null {
    const note = this.find(id);
    if (!note) {
      return null;
    }
    const type = text(note, 'type');
    const accidental = text(note, 'accidental');
    return {
      id,
      measure: measureOf(note),
      pitch: pitchOf(note),
      accidental: isAccidental(accidental) ? accidental : null,
      type: isNoteType(type) ? type : null,
      dots: childrenNamed(note, 'dot').length,
      chord: chordOf(note).length,
      grace: child(note, 'grace') !== null,
      sourceMeasure: note.parentElement?.getAttribute(SOURCE) ?? null,
    };
  }

  /** Durée de la mesure de cette note (sa voix la plus longue), comparée à son chiffrage. */
  fill(id: string): MeasureFill | null {
    const measure = this.find(id)?.parentElement;
    return measure ? measureFill(measure) : null;
  }

  /**
   * Mesures dont la durée ne correspond pas au chiffrage (la première et la dernière peuvent être
   * plus courtes), comme le contrôle du serveur.
   */
  unfilled(): string[] {
    return Array.from(this.document.getElementsByTagName('measure'))
      .map(measureFill)
      .filter(({ actual, expected, edge }) => actual > expected || (actual < expected && !edge))
      .map(({ measure }) => measure);
  }

  /**
   * Note d'un autre nom, à l'octave la plus proche (près du milieu de la portée pour un silence,
   * qui devient une note). L'altération écrite reste.
   */
  withStep(id: string, step: Step): ScoreDraft {
    return this.edit(id, (note) => {
      const pitch = pitchOf(note);
      const reference = pitch ? degree(pitch.step, pitch.octave) : staffMiddle(note);
      const octave = Math.round((reference - STEPS.indexOf(step)) / 7);
      repitch(note, step, octave, accidentalOf(note));
    });
  }

  /** Note montée ou descendue d'autant de degrés (7 : une octave). Sans effet sur un silence. */
  moved(id: string, degrees: number): ScoreDraft {
    return this.edit(id, (note) => {
      const pitch = pitchOf(note);
      if (pitch) {
        const target = degree(pitch.step, pitch.octave) + degrees;
        repitch(note, STEPS[mod(target, 7)], Math.floor(target / 7), accidentalOf(note));
      }
    });
  }

  /**
   * Altération écrite devant la note ; sans, la note suit l'armure et les altérations qui la
   * précèdent dans la mesure.
   */
  withAccidental(id: string, accidental: Accidental | null): ScoreDraft {
    return this.edit(id, (note) => {
      const pitch = pitchOf(note);
      if (pitch) {
        repitch(note, pitch.step, pitch.octave, accidental);
      }
    });
  }

  /**
   * Autre figure, pointée ou non, pour toutes les notes de l'accord. La voix suivante de la mesure
   * reste à sa place, et les ligatures se refont autour de la note.
   */
  withDuration(id: string, type: NoteType, dots: number): ScoreDraft {
    return this.edit(id, (note) => {
      const chord = chordOf(note);
      const [head] = chord;
      if (child(head, 'grace')) {
        chord.forEach((member) => writeFigure(member, type, dots));
        return;
      }
      const length = lengthIn(head, type, dots);
      const before = durationOf(head);
      for (const member of chord) {
        writeDuration(member, length);
        writeFigure(member, type, dots);
        child(member, 'rest')?.removeAttribute('measure');
      }
      shiftNextBackup(chord.at(-1)!, length - before);
      rebeam(head);
    });
  }

  /**
   * Retire une note d'un accord ; seule, elle devient un silence de même durée ; un silence est
   * retiré, et la mesure raccourcie d'autant.
   */
  without(id: string): Revision {
    const index = this.ids().indexOf(id);
    let selected: string | null = id;
    const draft = this.edit(id, (note) => {
      const chord = chordOf(note);
      if (chord.length > 1) {
        const remaining = chord.find((member) => member !== note)!;
        if (note === chord[0]) {
          promoteToHead(remaining, note);
        }
        untie(note);
        note.remove();
        selected = remaining.getAttribute('id');
      } else if (child(note, 'rest')) {
        shiftNextBackup(note, -durationOf(note));
        note.remove();
        const ids = this.ids();
        selected = ids[index + 1] ?? ids[index - 1] ?? null;
      } else {
        toRest(note);
      }
    });
    return { draft, selected };
  }

  /**
   * Ajoute une note de même hauteur (au milieu de la portée près d'un silence) ou un silence, de
   * la même figure, avant ou après la note choisie et son accord, dans sa voix ; c'est lui qui est
   * choisi ensuite. La mesure s'allonge d'autant, la voix suivante reste à sa place.
   */
  inserted(id: string, kind: 'note' | 'rest', placement: Placement): Revision {
    let fresh: Element | null = null;
    const draft = this.edit(id, (note) => {
      const chord = chordOf(note);
      const [head] = chord;
      if (child(head, 'grace')) {
        return;
      }
      const type = text(head, 'type');
      const figure = isNoteType(type)
        ? { type, dots: childrenNamed(head, 'dot').length }
        : (figureOf(head) ?? { type: 'quarter' as const, dots: 0 });
      fresh = blankLike(head);
      if (placement === 'after') {
        chord.at(-1)!.after(fresh);
      } else {
        head.before(fresh);
      }
      writeFigure(fresh, figure.type, figure.dots);
      writeDuration(fresh, lengthIn(fresh, figure.type, figure.dots));
      if (kind === 'note') {
        const pitch = pitchOf(note);
        const middle = staffMiddle(fresh);
        soundAs(
          fresh,
          pitch ?? { step: STEPS[mod(middle, 7)], octave: Math.floor(middle / 7), alter: 0 },
        );
      }
      shiftNextBackup(fresh, durationOf(fresh));
      rebeamInserted(fresh);
    });
    return this.revised(draft, fresh, id);
  }

  /** Ajoute à l'accord de la note (ou à la note seule) une note une tierce au-dessus de la plus
   * haute, de même figure. Sans effet sur un silence. */
  withChordNote(id: string): Revision {
    let fresh: Element | null = null;
    const draft = this.edit(id, (note) => {
      const chord = chordOf(note);
      const [head] = chord;
      const heights = chord.map(pitchOf).map((pitch) => pitch && degree(pitch.step, pitch.octave));
      if (heights.includes(null) || child(head, 'grace')) {
        return;
      }
      const target = Math.max(...(heights as number[])) + 2;
      fresh = blankLike(head, true);
      chord.at(-1)!.after(fresh);
      const type = text(head, 'type');
      if (isNoteType(type)) {
        writeFigure(fresh, type, childrenNamed(head, 'dot').length);
      }
      writeDuration(fresh, durationOf(head));
      const tuplet = child(head, 'time-modification');
      if (tuplet) {
        fresh.append(tuplet.cloneNode(true));
      }
      repitch(fresh, STEPS[mod(target, 7)], Math.floor(target / 7), null);
    });
    return this.revised(draft, fresh, id);
  }

  /** Ajoute après la mesure de la note une mesure vide, dans chaque partie ; sa pause est choisie. */
  withMeasureAfter(id: string): Revision {
    let fresh: Element | null = null;
    const draft = this.edit(id, (note) => {
      fresh = childrenNamed(insertMeasureAfter(note.parentElement!), 'note')[0] ?? null;
    });
    return this.revised(draft, fresh, id);
  }

  /** MusicXML à graver dans le navigateur, avec les identifiants des notes. */
  engraving(): string {
    return new XMLSerializer().serializeToString(this.document);
  }

  /** MusicXML corrigé à enregistrer, sans les identifiants ajoutés pour l'éditeur. */
  file(): string {
    const copy = this.document.cloneNode(true) as XMLDocument;
    Array.from(copy.getElementsByTagName('note')).forEach((note) => note.removeAttribute('id'));
    Array.from(copy.getElementsByTagName('measure')).forEach((measure) =>
      measure.removeAttribute(SOURCE),
    );
    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(copy)}`;
  }

  private find(id: string): Element | null {
    return this.notes.find((note) => note.getAttribute('id') === id) ?? null;
  }

  /** Copie du brouillon où `change` a corrigé la note ; le même brouillon si elle n'existe pas.
   * Les notes ajoutées reçoivent un identifiant neuf. */
  private edit(id: string, change: (note: Element) => void): ScoreDraft {
    const copy = new ScoreDraft(this.document.cloneNode(true) as XMLDocument);
    const note = copy.find(id);
    if (!note) {
      return this;
    }
    change(note);
    const notes = Array.from(copy.document.getElementsByTagName('note'));
    let last = Math.max(
      0,
      ...notes.map((element) => Number(element.getAttribute('id')?.slice(ID_PREFIX.length)) || 0),
    );
    notes
      .filter((element) => !element.hasAttribute('id'))
      .forEach((element) => element.setAttribute('id', `${ID_PREFIX}${++last}`));
    return new ScoreDraft(copy.document);
  }

  /** Brouillon où une note a été ajoutée, choisie ensuite ; inchangé si rien ne l'a été. */
  private revised(draft: ScoreDraft, added: Element | null, id: string): Revision {
    return added ? { draft, selected: added.getAttribute('id') } : { draft: this, selected: id };
  }
}
