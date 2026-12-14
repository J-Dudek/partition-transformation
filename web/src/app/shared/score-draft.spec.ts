import { ScoreDraft, ScoreDraftError } from './score-draft';

const ATTRIBUTES =
  '<divisions>2</divisions><key><fifths>0</fifths></key>' +
  '<time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef>';

/** Partie d'une voix ; `attributes` en tête de la première mesure. */
function score(measures: string[], attributes = ATTRIBUTES): string {
  const body = measures
    .map(
      (content, index) =>
        `<measure number="${index + 1}">` +
        (index === 0 ? `<attributes>${attributes}</attributes>` : '') +
        `${content}</measure>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Clarinette</part-name></score-part></part-list>
  <part id="P1">${body}</part>
</score-partwise>`;
}

function note(pitch: string, duration: number, type: string, extra = ''): string {
  const [, step, alter, octave] = /^([A-G])(#|b)?(\d)$/.exec(pitch)!;
  const altered = alter ? `<alter>${alter === '#' ? 1 : -1}</alter>` : '';
  return (
    `<note><pitch><step>${step}</step>${altered}<octave>${octave}</octave></pitch>` +
    `<duration>${duration}</duration><voice>1</voice><type>${type}</type>${extra}</note>`
  );
}

function rest(duration: number, type: string): string {
  return `<note><rest/><duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`;
}

/**
 * Notes du fichier enregistré, en clair : `+` pour une note d'accord, hauteur (ou R), figure,
 * points, durée, altération écrite, ligatures.
 */
function summary(xml: string): string[] {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(document.getElementsByTagName('note')).map((element) => {
    const get = (name: string) => element.getElementsByTagName(name)[0]?.textContent ?? '';
    const alter = { '1': '#', '-1': 'b' }[get('alter')] ?? '';
    const height = get('step') ? `${get('step')}${alter}${get('octave')}` : 'R';
    const dots = '.'.repeat(element.getElementsByTagName('dot').length);
    const accidental = get('accidental') ? ` !${get('accidental')}` : '';
    const beams = Array.from(element.getElementsByTagName('beam'))
      .map((beam) => beam.textContent)
      .join(',');
    const chord = element.getElementsByTagName('chord').length ? '+' : '';
    return `${chord}${height}:${get('type')}${dots}/${get('duration')}${accidental}${beams ? ` [${beams}]` : ''}`;
  });
}

function element(xml: string, name: string): Element[] {
  return Array.from(
    new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName(name),
  );
}

/**
 * Mesure 22 imprimée de la clarinette 2 de l'essai : la dernière croche lue en noire, avec un la en
 * trop dans un accord.
 */
const MISREAD_MEASURE =
  note('F5', 4, 'half') +
  note('F5', 1, 'eighth') +
  note('F5', 2, 'quarter') +
  note('A4', 2, 'quarter') +
  note('F5', 2, 'quarter').replace('<pitch>', '<chord/><pitch>');
const MISREAD = score([MISREAD_MEASURE]);

describe('ScoreDraft', () => {
  it('refuse ce qui n’est pas un MusicXML score-partwise', () => {
    expect(() => ScoreDraft.parse('<score-timewise/>')).toThrow(ScoreDraftError);
    expect(() => ScoreDraft.parse('pas du xml')).toThrow(ScoreDraftError);
  });

  it('identifie notes et silences pour Verovio, sans les garder dans le fichier enregistré', () => {
    const draft = ScoreDraft.parse(score([note('C5', 4, 'half') + rest(4, 'half')]));

    expect(draft.ids()).toEqual(['note-1', 'note-2']);
    expect(draft.engraving()).toContain('<note id="note-2">');
    expect(draft.file()).toMatch(
      /^<\?xml version="1.0" encoding="UTF-8"\?>\n<!DOCTYPE score-partwise/,
    );
    expect(draft.file()).not.toContain('id="note-');
    expect(draft.firstOf('1')).toBe('note-1');
    expect(draft.firstOf('9')).toBeNull();
  });

  it('décrit une note : mesure, hauteur, altération écrite, figure et accord', () => {
    const draft = ScoreDraft.parse(MISREAD);

    expect(draft.facts('note-5')).toEqual({
      id: 'note-5',
      measure: '1',
      pitch: { step: 'F', octave: 5, alter: 0 },
      accidental: null,
      type: 'quarter',
      dots: 0,
      chord: 2,
      grace: false,
      sourceMeasure: '1',
    });
    expect(draft.facts('inconnue')).toBeNull();
  });

  it('compare la durée de la mesure à son chiffrage', () => {
    const draft = ScoreDraft.parse(
      score([note('C5', 8, 'whole'), MISREAD_MEASURE, rest(4, 'half')]),
    );

    expect(draft.fill('note-2')).toEqual({ measure: '2', actual: 4.5, expected: 4, edge: false });
    expect(draft.fill('note-7')).toMatchObject({ actual: 2, edge: true });
  });

  it('liste les mesures de durée fausse, la première et la dernière pouvant être plus courtes', () => {
    const short = note('C5', 4, 'half');
    const draft = ScoreDraft.parse(score([short, MISREAD_MEASURE, short, short + short + short]));

    expect(draft.unfilled()).toEqual(['2', '3', '4']);
    expect(ScoreDraft.parse(score([short, note('C5', 8, 'whole'), short])).unfilled()).toEqual([]);
  });

  it('corrige la mesure mal lue : le la retiré de l’accord, la noire changée en croche', () => {
    const draft = ScoreDraft.parse(MISREAD);
    const { draft: withoutA, selected } = draft.without('note-4');

    expect(selected).toBe('note-5');
    const fixed = withoutA.withDuration('note-5', 'eighth', 0);

    expect(summary(fixed.file())).toEqual([
      'F5:half/4',
      'F5:eighth/1',
      'F5:quarter/2',
      'F5:eighth/1',
    ]);
    expect(fixed.fill('note-5')).toMatchObject({ actual: 4, expected: 4 });
    // le brouillon d'origine reste intact : l'éditeur s'en sert pour annuler
    expect(summary(draft.file())).toHaveLength(5);
  });

  describe('hauteur', () => {
    it('change le nom de la note à l’octave la plus proche, do vers ré, si vers do', () => {
      const draft = ScoreDraft.parse(score([note('C5', 4, 'half') + note('B4', 4, 'half')]));

      const moved = draft.withStep('note-1', 'D').withStep('note-2', 'C');

      expect(summary(moved.file())).toEqual(['D5:half/4', 'C5:half/4']);
    });

    it('monte ou descend d’un degré ou d’une octave', () => {
      const draft = ScoreDraft.parse(score([note('B4', 8, 'whole')]));

      expect(summary(draft.moved('note-1', 1).file())).toEqual(['C5:whole/8']);
      expect(summary(draft.moved('note-1', -7).file())).toEqual(['B3:whole/8']);
    });

    it('suit l’armure quand aucune altération n’est écrite', () => {
      const draft = ScoreDraft.parse(
        score(
          [note('C5', 8, 'whole')],
          ATTRIBUTES.replace('<fifths>0</fifths>', '<fifths>1</fifths>'),
        ),
      );

      expect(summary(draft.withStep('note-1', 'F').file())).toEqual(['F#5:whole/8']);
    });

    it('écrit une altération, que les notes suivantes de même nom suivent dans la mesure', () => {
      const draft = ScoreDraft.parse(
        score([note('F5', 2, 'quarter') + note('F5', 2, 'quarter') + note('F4', 4, 'half')]),
      );

      const sharp = draft.withAccidental('note-1', 'sharp');
      expect(summary(sharp.file())).toEqual(['F#5:quarter/2 !sharp', 'F#5:quarter/2', 'F4:half/4']);

      const natural = sharp.withAccidental('note-1', null);
      expect(summary(natural.file())).toEqual(['F5:quarter/2', 'F5:quarter/2', 'F4:half/4']);
      expect(summary(sharp.withAccidental('note-1', 'flat').file())[1]).toBe('Fb5:quarter/2');
    });

    it('fait d’un silence une note près du milieu de la portée, figure comprise', () => {
      const measureRest =
        '<note><rest measure="yes"/><duration>8</duration><voice>1</voice></note>';
      const draft = ScoreDraft.parse(
        score(
          [measureRest],
          ATTRIBUTES.replace('<sign>G</sign><line>2</line>', '<sign>F</sign><line>4</line>'),
        ),
      );

      expect(summary(draft.withStep('note-1', 'C').file())).toEqual(['C3:whole/8']);
    });

    it('défait la prolongation d’une note qui change de hauteur', () => {
      const tied = (type: 'start' | 'stop') =>
        `<tie type="${type}"/><notations><tied type="${type}"/></notations>`;
      const draft = ScoreDraft.parse(
        score([
          note('D5', 4, 'half') + note('D5', 4, 'half', tied('start')),
          note('D5', 4, 'half', tied('stop')) + note('D5', 4, 'half'),
        ]),
      );

      const moved = draft.withStep('note-2', 'E').file();

      expect(element(moved, 'tie')).toHaveLength(0);
      expect(element(moved, 'tied')).toHaveLength(0);
      expect(element(moved, 'notations')).toHaveLength(0);
    });
  });

  describe('figure', () => {
    it('change une blanche en ronde, ou la pointe', () => {
      const draft = ScoreDraft.parse(score([note('G4', 4, 'half')]));

      expect(summary(draft.withDuration('note-1', 'whole', 0).file())).toEqual(['G4:whole/8']);
      expect(summary(draft.withDuration('note-1', 'half', 1).file())).toEqual(['G4:half./6']);
    });

    it('multiplie les divisions de la partie quand la durée n’y tombe pas juste', () => {
      const draft = ScoreDraft.parse(
        score(
          [note('G4', 1, 'quarter') + note('A4', 3, 'half', '<dot/>'), note('B4', 4, 'whole')],
          ATTRIBUTES.replace('<divisions>2</divisions>', '<divisions>1</divisions>'),
        ),
      );

      const shorter = draft.withDuration('note-1', 'eighth', 0).file();

      expect(element(shorter, 'divisions')[0].textContent).toBe('2');
      expect(summary(shorter)).toEqual(['G4:eighth/1', 'A4:half./6', 'B4:whole/8']);
    });

    it('garde la voix suivante de la mesure à sa place', () => {
      const backup = '<backup><duration>8</duration></backup>';
      const voice2 = note('C4', 8, 'whole').replace('<voice>1</voice>', '<voice>2</voice>');
      const draft = ScoreDraft.parse(
        score([note('E5', 4, 'half') + note('E5', 4, 'half') + backup + voice2]),
      );

      const longer = draft.withDuration('note-2', 'whole', 0).file();

      expect(element(longer, 'backup')[0].textContent).toBe('12');
    });

    it('refait les ligatures autour de la note', () => {
      const beam = (value: string, level = 1) => `<beam number="${level}">${value}</beam>`;
      const draft = ScoreDraft.parse(
        score([
          note('C5', 1, 'eighth', beam('begin')) +
            note('D5', 1, 'eighth', beam('continue')) +
            note('E5', 1, 'eighth', beam('end')) +
            note('F5', 5, 'half', '<dot/>'),
        ]),
      );

      expect(summary(draft.withDuration('note-3', 'quarter', 0).file()).slice(0, 3)).toEqual([
        'C5:eighth/1 [begin]',
        'D5:eighth/1 [end]',
        'E5:quarter/2',
      ]);
      expect(summary(draft.withDuration('note-2', '16th', 0).file()).slice(0, 3)).toEqual([
        'C5:eighth/2 [begin]',
        'D5:16th/1 [continue,backward hook]',
        'E5:eighth/2 [end]',
      ]);
      expect(
        summary(
          draft.withDuration('note-1', 'quarter', 0).withDuration('note-3', 'quarter', 0).file(),
        ).slice(0, 3),
      ).toEqual(['C5:quarter/2', 'D5:eighth/1', 'E5:quarter/2']);
    });
  });

  describe('suppression', () => {
    it('fait d’une note seule un silence de même durée, sans ce qui ne vaut que pour une note', () => {
      const draft = ScoreDraft.parse(
        score([
          note(
            'C5',
            4,
            'half',
            '<accidental>sharp</accidental><stem>down</stem><notations><accent/></notations>',
          ) + rest(4, 'half'),
        ]),
      );

      const { draft: emptied, selected } = draft.without('note-1');

      expect(selected).toBe('note-1');
      expect(summary(emptied.file())).toEqual(['R:half/4', 'R:half/4']);
      expect(element(emptied.file(), 'stem')).toHaveLength(0);
      expect(emptied.facts('note-1')?.pitch).toBeNull();
    });

    it('retire un silence en trop, et choisit ce qui le suit', () => {
      const draft = ScoreDraft.parse(
        score([note('C5', 8, 'whole') + rest(2, 'quarter'), rest(8, 'whole')]),
      );

      const { draft: shorter, selected } = draft.without('note-2');

      expect(selected).toBe('note-3');
      expect(summary(shorter.file())).toEqual(['C5:whole/8', 'R:whole/8']);
      expect(shorter.fill('note-1')).toMatchObject({ actual: 4 });
    });

    it('garde les ligatures de l’accord quand sa première note est retirée', () => {
      const beam = (value: string) => `<beam number="1">${value}</beam>`;
      const draft = ScoreDraft.parse(
        score([
          note('A4', 1, 'eighth', beam('begin')) +
            note('F5', 1, 'eighth').replace('<pitch>', '<chord/><pitch>') +
            note('G5', 1, 'eighth', beam('end')) +
            note('C5', 6, 'half', '<dot/>'),
        ]),
      );

      const { draft: lighter, selected } = draft.without('note-1');

      expect(selected).toBe('note-2');
      expect(summary(lighter.file()).slice(0, 2)).toEqual([
        'F5:eighth/1 [begin]',
        'G5:eighth/1 [end]',
      ]);
    });
  });

  describe('ajout', () => {
    const beam = (value: string) => `<beam number="1">${value}</beam>`;
    const QUARTERS = note('C5', 2, 'quarter') + note('D5', 2, 'quarter') + note('E5', 4, 'half');

    it('ajoute après la note une note de même hauteur et de même figure, et la choisit', () => {
      const draft = ScoreDraft.parse(score([QUARTERS]));

      const { draft: longer, selected } = draft.inserted('note-2', 'note', 'after');

      expect(summary(longer.file())).toEqual([
        'C5:quarter/2',
        'D5:quarter/2',
        'D5:quarter/2',
        'E5:half/4',
      ]);
      expect(selected).toBe('note-4');
      expect(longer.ids()).toEqual(['note-1', 'note-2', 'note-4', 'note-3']);
      expect(longer.fill('note-4')).toMatchObject({ actual: 5 });
      expect(element(longer.file(), 'voice').map((voice) => voice.textContent)).toEqual([
        '1',
        '1',
        '1',
        '1',
      ]);
    });

    it('ajoute un silence avant la note, et des identifiants toujours neufs', () => {
      const draft = ScoreDraft.parse(score([QUARTERS]));

      const once = draft.inserted('note-2', 'rest', 'before');
      const twice = once.draft.inserted('note-3', 'rest', 'before');

      expect(summary(twice.draft.file())).toEqual([
        'C5:quarter/2',
        'R:quarter/2',
        'D5:quarter/2',
        'R:half/4',
        'E5:half/4',
      ]);
      expect([once.selected, twice.selected]).toEqual(['note-4', 'note-5']);
    });

    it('ajoute après tout l’accord, pas dedans', () => {
      const chord =
        note('C5', 2, 'quarter') + note('E5', 2, 'quarter').replace('<pitch>', '<chord/><pitch>');
      const draft = ScoreDraft.parse(score([chord + note('G5', 4, 'half')]));

      const { draft: longer } = draft.inserted('note-1', 'rest', 'after');

      expect(summary(longer.file())).toEqual([
        'C5:quarter/2',
        '+E5:quarter/2',
        'R:quarter/2',
        'G5:half/4',
      ]);
    });

    it('suit l’armure et les altérations de la mesure, et met une note au milieu de la portée après un silence', () => {
      const key = ATTRIBUTES.replace('<fifths>0</fifths>', '<fifths>1</fifths>');
      const draft = ScoreDraft.parse(score([note('F#5', 2, 'quarter') + rest(2, 'quarter')], key));

      const sharp = draft.inserted('note-1', 'note', 'after').draft;
      const middle = draft.inserted('note-2', 'note', 'after').draft;

      expect(sharp.facts('note-3')?.pitch).toEqual({ step: 'F', octave: 5, alter: 1 });
      expect(element(sharp.file(), 'accidental')).toHaveLength(0);
      expect(middle.facts('note-3')?.pitch).toEqual({ step: 'B', octave: 4, alter: 0 });
    });

    it('lie une note ajoutée au milieu d’un groupe de croches, et coupe le groupe pour un silence', () => {
      const draft = ScoreDraft.parse(
        score([
          note('C5', 1, 'eighth', beam('begin')) +
            note('D5', 1, 'eighth', beam('end')) +
            note('E5', 6, 'half', '<dot/>'),
        ]),
      );

      expect(summary(draft.inserted('note-1', 'note', 'after').draft.file()).slice(0, 3)).toEqual([
        'C5:eighth/1 [begin]',
        'C5:eighth/1 [continue]',
        'D5:eighth/1 [end]',
      ]);
      expect(summary(draft.inserted('note-1', 'rest', 'after').draft.file()).slice(0, 3)).toEqual([
        'C5:eighth/1',
        'R:eighth/1',
        'D5:eighth/1',
      ]);
    });

    it('allonge le retour en arrière de la voix suivante', () => {
      const draft = ScoreDraft.parse(
        score([
          note('C5', 4, 'half') +
            '<backup><duration>4</duration></backup>' +
            rest(4, 'half').replace('<voice>1</voice>', '<voice>2</voice>'),
        ]),
      );

      const { draft: longer } = draft.inserted('note-1', 'note', 'after');

      expect(element(longer.file(), 'backup')[0].textContent).toContain('8');
      expect(element(longer.file(), 'voice').map((voice) => voice.textContent)).toEqual([
        '1',
        '1',
        '2',
      ]);
    });

    it('ajoute à l’accord une note une tierce au-dessus de la plus haute', () => {
      const draft = ScoreDraft.parse(score([QUARTERS]));

      const { draft: chord, selected } = draft.withChordNote('note-2');

      expect(summary(chord.file()).slice(1, 3)).toEqual(['D5:quarter/2', '+F5:quarter/2']);
      expect(chord.facts(selected!)?.chord).toBe(2);
      expect(chord.fill('note-1')).toMatchObject({ actual: 4 });
      expect(draft.withChordNote('inconnue').draft).toBe(draft);
    });

    it('n’ajoute pas de note à un silence', () => {
      const draft = ScoreDraft.parse(score([rest(8, 'whole')]));
      expect(draft.withChordNote('note-1')).toEqual({ draft, selected: 'note-1' });
    });

    it('ajoute une mesure vide après celle de la note, et renumérote les suivantes', () => {
      const draft = ScoreDraft.parse(
        score([note('C5', 8, 'whole'), note('D5', 8, 'whole'), note('E5', 8, 'whole')]),
      );

      const { draft: longer, selected } = draft.withMeasureAfter('note-1');

      const measures = element(longer.file(), 'measure');
      expect(measures.map((measure) => measure.getAttribute('number'))).toEqual([
        '1',
        '2',
        '3',
        '4',
      ]);
      expect(summary(longer.file())).toEqual(['C5:whole/8', 'R:/8', 'D5:whole/8', 'E5:whole/8']);
      expect(measures[1].querySelector('rest')?.getAttribute('measure')).toBe('yes');
      expect(longer.facts(selected!)).toMatchObject({ measure: '2', sourceMeasure: null });
      expect(longer.facts('note-2')).toMatchObject({ measure: '3', sourceMeasure: '2' });
      expect(longer.file()).not.toContain('source');
    });

    it('donne à la mesure ajoutée la durée du chiffrage en vigueur, dans chaque partie', () => {
      const threeFour = ATTRIBUTES.replace('<beats>4</beats>', '<beats>3</beats>');
      const part = (pitch: string) =>
        `<measure number="1"><attributes>${threeFour}</attributes>${note(pitch, 6, 'half', '<dot/>')}</measure>`;
      const twoParts = score([]).replace(
        /<part-list>.*<\/part>/s,
        '<part-list><score-part id="P1"/><score-part id="P2"/></part-list>' +
          `<part id="P1">${part('C5')}</part><part id="P2">${part('E4')}</part>`,
      );

      const longer = ScoreDraft.parse(twoParts).withMeasureAfter('note-1').draft;

      expect(element(longer.file(), 'measure')).toHaveLength(4);
      expect(summary(longer.file())).toEqual(['C5:half./6', 'R:/6', 'E4:half./6', 'R:/6']);
      expect(longer.unfilled()).toEqual([]);
    });
  });
});
