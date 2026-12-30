import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Mock } from 'vitest';
import { FakeAudioContext } from '../../testing/audio';
import { emulateDialogs } from '../../testing/dialog';
import { result } from '../../testing/fixtures';
import { JobFiles } from '../core/job-files';
import { NoteEditor } from './note-editor';
import { AUDIO_CONTEXT } from './score-player';
import { FLAG_COLOR, Performance, SCORE_ENGINE, ScoreEngine } from './verovio';

const ATTRIBUTES =
  '<attributes><divisions>2</divisions><key><fifths>0</fifths></key>' +
  '<time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';

function note(pitch: string, duration: number, type: string, chord = false): string {
  const [, step, octave] = /^([A-G])(\d)$/.exec(pitch)!;
  return (
    `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch>` +
    `<duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`
  );
}

/**
 * Deux mesures : une ronde, puis la mesure mal lue de la clarinette 2 de l'essai (la dernière
 * croche lue en noire, avec un la en trop dans un accord : 4,5 noires).
 */
const MUSIC_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Clarinette</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">${ATTRIBUTES}${note('C5', 8, 'whole')}</measure>
    <measure number="2">${note('F5', 4, 'half')}${note('F5', 1, 'eighth')}${note('F5', 2, 'quarter')}${note('A4', 2, 'quarter')}${note('F5', 2, 'quarter', true)}</measure>
  </part>
</score-partwise>`;

/**
 * Gravure factice, à la manière de Verovio : une page, une mesure de 1000 unités par mesure du
 * MusicXML (portée de 5 lignes, interligne 100), chaque note à sa place, avec l'identifiant reçu.
 */
function engrave(xml: string): string {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  const measures = Array.from(document.getElementsByTagName('measure'));
  const body = measures
    .map((measure, index) => {
      const left = index * 1000;
      const lines = [500, 600, 700, 800, 900]
        .map((y) => `<path d="M${left} ${y} L${left + 1000} ${y}" />`)
        .join('');
      const notes = Array.from(measure.getElementsByTagName('note'))
        .map((element, rank) => {
          const at = `translate(${left + 100 + rank * 180}, 700)`;
          return element.getElementsByTagName('rest').length
            ? `<g id="${element.id}" class="rest"><use transform="${at}" /></g>`
            : `<g id="${element.id}" class="note"><g class="notehead"><use transform="${at}" /></g></g>`;
        })
        .join('');
      const n = measure.getAttribute('number');
      return `<g id="m${n}" class="measure" data-n="${n}"><g class="staff">${lines}<g class="layer">${notes}</g></g></g>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg"><svg class="definition-scale" viewBox="0 0 ${measures.length * 1000} 2000"><g class="page-margin" transform="translate(0, 0)">${body}</g></svg></svg>`;
}

/** Une ronde, puis les notes de la mesure 2, une seconde chacune. */
const PERFORMANCE: Performance = {
  notes: [
    { start: 0, duration: 1000, pitch: 72 },
    { start: 1000, duration: 500, pitch: 77 },
  ],
  measures: [
    { start: 0, id: 'm1' },
    { start: 1000, id: 'm2' },
  ],
  duration: 2000,
};

const FILES: JobFiles = {
  pdfUrl: () => '/pdf',
  musicXmlUrl: '/musicxml',
  musicXml: () => Promise.resolve(MUSIC_XML),
  originalUrl: (page) => `/original/${page}`,
  archiveUrl: '/archive',
};

describe('NoteEditor', () => {
  let engine: ScoreEngine & { render: Mock };
  let audio: FakeAudioContext;

  beforeEach(() => {
    emulateDialogs();
    engine = {
      render: vi.fn((xml: string) => ({ pages: [engrave(xml)], performance: PERFORMANCE })),
      engrave: vi.fn(),
      pageCounter: vi.fn(),
    };
    audio = new FakeAudioContext();
    URL.createObjectURL = vi.fn(() => 'blob:gravure');
    URL.revokeObjectURL = vi.fn();
  });

  async function open(options: { musicXml?: string; measure?: number | null } = {}) {
    TestBed.configureTestingModule({
      imports: [NoteEditor],
      providers: [
        { provide: SCORE_ENGINE, useValue: () => Promise.resolve(engine) },
        { provide: AUDIO_CONTEXT, useValue: () => audio.asContext() },
      ],
    });
    const fixture = TestBed.createComponent(NoteEditor);
    fixture.componentRef.setInput('musicXml', options.musicXml ?? MUSIC_XML);
    fixture.componentRef.setInput(
      'result',
      result({
        originalPages: 1,
        measures: [{ measure: 2, page: 1, x: 0.5, y: 0.25, width: 0.2, height: 0.05 }],
      }),
    );
    fixture.componentRef.setInput('files', FILES);
    fixture.componentRef.setInput('measure', options.measure === undefined ? 2 : options.measure);
    const corrected = vi.fn();
    const closed = vi.fn();
    fixture.componentInstance.corrected.subscribe(corrected);
    fixture.componentInstance.closed.subscribe(closed);
    await settle(fixture);
    return { fixture, element: fixture.nativeElement as HTMLElement, corrected, closed };
  }

  /** Attend la gravure (moteur chargé de façon asynchrone) et le rendu qui suit. */
  async function settle(fixture: ComponentFixture<NoteEditor>) {
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.nativeElement.querySelector('img')).not.toBeNull());
    await fixture.whenStable();
  }

  function button(root: HTMLElement, name: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
      candidate.textContent?.replace(/\s+/g, ' ').trim().startsWith(name),
    );
    if (!found) {
      throw new Error(`Pas de bouton « ${name} »`);
    }
    return found;
  }

  function radio(root: HTMLElement, label: string): HTMLInputElement {
    const found = Array.from(root.querySelectorAll('label')).find(
      (candidate) => candidate.textContent?.trim() === label,
    );
    return root.querySelector<HTMLInputElement>(`#${found!.getAttribute('for')}`)!;
  }

  function choose(input: HTMLInputElement): void {
    input.checked = true;
    input.dispatchEvent(new Event('change'));
  }

  function press(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  const selection = (element: HTMLElement) =>
    element.querySelector('#note-editor-selection')!.textContent!.replace(/\s+/g, ' ').trim();
  const fill = (element: HTMLElement) =>
    element.querySelector('.selection .j6n-badge')?.textContent?.trim();

  /** Dernière page gravée, telle que l'image l'affiche. */
  async function lastPage(): Promise<string> {
    const blob = (URL.createObjectURL as Mock).mock.calls.at(-1)![0] as Blob;
    return blob.text();
  }

  it('s’ouvre en plein écran sur la première note de la mesure signalée, à côté de l’original', async () => {
    const { element } = await open();
    const dialog = element.querySelector('dialog')!;

    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('h2')!.textContent).toContain(
      'Corriger les notes : Trompette Sib 2',
    );
    expect(selection(element)).toBe('Mesure 2 · blanche · fa 4');
    expect(fill(element)).toBe('4,5 noires au lieu de 4 noires');
    expect(element.querySelector('app-original-pages [aria-live]')!.textContent).toContain(
      'Mesure 2 encadrée, page 1',
    );
    // la mesure 2 en rouge ; la note choisie entourée, à sa place sur la page
    expect(await lastPage()).toContain(FLAG_COLOR);
    const mark = element.querySelector<HTMLElement>('.selected')!;
    expect(mark.style.left).toBe('53.5%');
    expect(mark.style.width).toBe('9.5%');
    // rien à enregistrer ni à annuler
    expect(button(element, 'Enregistrer').disabled).toBe(true);
    expect(button(element, 'Annuler').disabled).toBe(true);
  });

  it('corrige la mesure mal lue : le la retiré de l’accord, la noire changée en croche', async () => {
    const { fixture, element, corrected, closed } = await open();

    button(element, 'Note suivante').click();
    button(element, 'Note suivante').click();
    button(element, 'Note suivante').click();
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 2 · noire · la 3 (accord de 2 notes)');

    button(element, 'Retirer de l’accord').click();
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 2 · noire · fa 4');
    choose(radio(element, 'croche'));
    await settle(fixture);

    expect(selection(element)).toBe('Mesure 2 · croche · fa 4');
    expect(fill(element)).toBe('Mesure complète : 4 noires');
    expect(await lastPage()).not.toContain(FLAG_COLOR);
    expect(engine.render).toHaveBeenCalledTimes(3);

    button(element, 'Enregistrer').click();
    await fixture.whenStable();

    expect(corrected).toHaveBeenCalledTimes(1);
    const file = corrected.mock.calls[0][0] as File;
    expect(file.name).toBe('correction.musicxml');
    const saved = new DOMParser().parseFromString(await file.text(), 'application/xml');
    const notes = Array.from(saved.querySelectorAll('measure[number="2"] note')).map(
      (element) =>
        `${element.querySelector('step')!.textContent}${element.querySelector('octave')!.textContent}:` +
        element.querySelector('type')!.textContent,
    );
    expect(notes).toEqual(['F5:half', 'F5:eighth', 'F5:quarter', 'F5:eighth']);
    expect(saved.querySelector('note[id]')).toBeNull();
    expect(element.querySelector('dialog')!.open).toBe(false);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('change le nom de la note (do vers ré), son octave et son altération', async () => {
    const { fixture, element } = await open({ measure: 1 });
    expect(selection(element)).toBe('Mesure 1 · ronde · do 4');

    choose(radio(element, 'ré'));
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · ronde · ré 4');

    button(element, 'Plus bas').click();
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · ronde · ré 3');

    choose(element.querySelector<HTMLInputElement>('#note-editor-accidental-sharp')!);
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · ronde · ré dièse 3');
  });

  it('se corrige au clavier, et annule pas à pas', async () => {
    const { fixture, element } = await open({ measure: 1 });
    const score = element.querySelector('.score')!;

    press(score, 'ArrowUp');
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · ronde · ré 4');
    press(score, 'ArrowUp', { ctrlKey: true });
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · ronde · ré 5');
    press(score, '6');
    press(score, '.');
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · blanche pointée · ré 5');

    press(score, 'z', { ctrlKey: true });
    press(score, 'z', { ctrlKey: true });
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · ronde · ré 5');

    press(score, 'Delete');
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · pause');
    expect(button(element, 'Supprimer le silence')).toBeTruthy();

    press(score, 'ArrowRight');
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 2 · blanche · fa 4');
  });

  it('laisse leurs touches aux champs, et ne garde pas une touche sans note choisie', async () => {
    const { fixture, element } = await open({ measure: null });
    expect(selection(element)).toBe('Touchez une note de la gravure pour la corriger.');
    const score = element.querySelector('.score')!;
    expect(press(score, 'ArrowUp').defaultPrevented).toBe(false);

    const go = element.querySelector<HTMLInputElement>('.goto input')!;
    expect(press(go, 'ArrowRight').defaultPrevented).toBe(false);
    go.value = '2';
    go.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 2 · blanche · fa 4');

    expect(press(score, 'ArrowRight').defaultPrevented).toBe(true);
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 2 · croche · fa 4');
  });

  it('choisit la note touchée sur la gravure', async () => {
    const { fixture, element } = await open({ measure: null });
    const page = element.querySelector<HTMLImageElement>('img[data-page="0"]')!;
    page.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 400 }) as DOMRect;

    // ronde de la mesure 1 : tête à (100, 700) sur une page de 2000 × 2000
    page.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 32, clientY: 140 }));
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · ronde · do 4');

    // entre deux portées : rien ne change
    page.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 32, clientY: 20 }));
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · ronde · do 4');
  });

  it('ajoute au clavier une note ou un silence après la note, de la même figure', async () => {
    const { fixture, element } = await open({ measure: 1 });
    const score = element.querySelector('.score')!;

    press(score, '4');
    press(score, '0');
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · demi-soupir');
    expect(fill(element)).toBe('1 noire au lieu de 4 noires');

    press(score, '+');
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · croche · si 3');

    press(score, 'z', { ctrlKey: true });
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · demi-soupir');
  });

  it('ajoute une note à l’accord, une mesure, et une note avant un silence', async () => {
    const { fixture, element } = await open({ measure: 1 });
    const original = () =>
      element.querySelector('app-original-pages [aria-live]')!.textContent!.trim();

    button(element, 'Note à l’accord').click();
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 1 · ronde · mi 4 (accord de 2 notes)');

    button(element, 'Mesure après').click();
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 2 · pause');
    expect(original()).toBe('');

    button(element, 'Note avant').click();
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 2 · ronde · si 3');

    // l'ancienne mesure 2, devenue 3, reste encadrée sur l'original
    const go = element.querySelector<HTMLInputElement>('.goto input')!;
    go.value = '3';
    go.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(selection(element)).toBe('Mesure 3 · blanche · fa 4');
    expect(original()).toContain('Mesure 2 encadrée, page 1');
  });

  it('fait écouter la mesure de la note choisie', async () => {
    const { fixture, element } = await open();

    button(element, 'Écouter la mesure').click();
    await fixture.whenStable();

    expect(audio.notes.map((played) => Math.round(played.frequency))).toEqual([698]);
    expect(button(element, 'Arrêter').getAttribute('aria-pressed')).toBe('true');
    button(element, 'Arrêter').click();
    await fixture.whenStable();
    expect(button(element, 'Écouter la mesure')).toBeTruthy();
  });

  it('demande avant de quitter sans enregistrer les corrections', async () => {
    const { fixture, element, corrected, closed } = await open({ measure: 1 });
    const dialog = element.querySelector('dialog')!;
    press(element.querySelector('.score')!, 'ArrowDown');
    await fixture.whenStable();

    const escape = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(escape);
    await fixture.whenStable();
    expect(escape.defaultPrevented).toBe(true);
    expect(dialog.querySelector('[role="alert"]')!.textContent).toContain(
      'Vos corrections ne sont pas enregistrées.',
    );
    button(element, 'Continuer à corriger').click();
    await fixture.whenStable();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('[role="alert"]')).toBeNull();

    button(element, 'Quitter').click();
    await fixture.whenStable();
    button(element, 'Abandonner les corrections').click();
    await fixture.whenStable();
    expect(dialog.open).toBe(false);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(corrected).not.toHaveBeenCalled();
  });

  it('se quitte aussitôt sans correction', async () => {
    const { fixture, element, closed } = await open();
    button(element, 'Quitter').click();
    await fixture.whenStable();
    expect(element.querySelector('dialog')!.open).toBe(false);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('renvoie vers MuseScore quand la partition ne se lit pas ici', async () => {
    TestBed.configureTestingModule({
      imports: [NoteEditor],
      providers: [
        { provide: SCORE_ENGINE, useValue: () => Promise.resolve(engine) },
        { provide: AUDIO_CONTEXT, useValue: () => audio.asContext() },
      ],
    });
    const fixture = TestBed.createComponent(NoteEditor);
    fixture.componentRef.setInput('musicXml', '<score-timewise/>');
    fixture.componentRef.setInput('result', result());
    fixture.componentRef.setInput('files', FILES);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('la corriger dans MuseScore');
    expect(engine.render).not.toHaveBeenCalled();
  });
});
