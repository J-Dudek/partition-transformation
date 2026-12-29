import { ComponentFixture, TestBed } from '@angular/core/testing';
import { engravingRules, result } from '../../testing/fixtures';
import { AUTOMATIC_LAYOUT, EngravingRequest, JobResult } from '../core/api.models';
import { EngravingRulesService } from '../core/engraving-rules.service';
import { LayoutEditor, PREVIEW_DELAY } from './layout-editor';
import { SCORE_ENGINE } from './verovio';

const XML =
  '<score-partwise><part-list><score-part id="P1"><part-name>Trompette</part-name></score-part>' +
  '</part-list><part id="P1">' +
  Array.from({ length: 8 }, (_, index) => `<measure number="${index + 1}"/>`).join('') +
  '</part></score-partwise>';

describe('LayoutEditor', () => {
  let engrave: ReturnType<
    typeof vi.fn<(xml: string, options: Record<string, unknown>) => string[]>
  >;

  /** Plus grande taille (`unit`) qui tient sur une page. */
  let largestUnit: number;
  const pageCounter = () => (unit: number) => (unit < largestUnit ? 1 : 2);

  beforeEach(() => {
    largestUnit = 8;
    URL.createObjectURL = vi.fn(() => 'blob:page');
    URL.revokeObjectURL = vi.fn();
    engrave = vi.fn(() => ['<svg/>', '<svg/>']);
  });

  /** Éditeur créé, aperçu pas encore gravé. */
  function create(current: JobResult = result()) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: EngravingRulesService,
          useValue: { get: () => Promise.resolve(engravingRules()) },
        },
        {
          provide: SCORE_ENGINE,
          useValue: () => Promise.resolve({ render: vi.fn(), engrave, pageCounter }),
        },
        { provide: PREVIEW_DELAY, useValue: 0 },
      ],
    });
    const fixture = TestBed.createComponent(LayoutEditor);
    fixture.componentRef.setInput('musicXml', XML);
    fixture.componentRef.setInput('result', current);
    const requests: EngravingRequest[] = [];
    let cancelled = 0;
    fixture.componentInstance.engrave.subscribe((request) => requests.push(request));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, requests, cancelled: () => cancelled };
  }

  /** Éditeur ouvert, aperçu de la gravure actuelle affiché. */
  async function open(current: JobResult = result()) {
    const opened = create(current);
    await until(opened.fixture, () =>
      expect(opened.element.querySelectorAll('img')).toHaveLength(2),
    );
    return opened;
  }

  async function until(fixture: ComponentFixture<LayoutEditor>, check: () => void) {
    await vi.waitFor(async () => {
      await fixture.whenStable();
      check();
    });
  }

  function lastOptions(): Record<string, unknown> {
    return engrave.mock.lastCall![1];
  }

  function slide(element: HTMLElement, id: string, value: string) {
    const input = element.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function choose(element: HTMLElement, value: string) {
    const select = element.querySelector<HTMLSelectElement>('#layout-measures')!;
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }

  function button(element: HTMLElement, label: string): HTMLButtonElement {
    return [...element.querySelectorAll('button')].find((candidate) =>
      candidate.textContent?.includes(label),
    )!;
  }

  it('prévisualise la gravure actuelle sur la page A5 du worker', async () => {
    const { element } = await open();

    expect(lastOptions()).toMatchObject({
      pageWidth: 1480,
      breaks: 'auto',
      spacingSystem: 4,
    });
    expect(lastOptions()['unit']).toBeCloseTo(7.4 / 0.8);
    expect(element.textContent).toContain('2 pages en A5 vertical');
    expect(element.textContent).toContain('(actuellement 1 page)');
    const page = element.querySelector('img')!;
    expect(page.getAttribute('alt')).toBe('Aperçu A5 vertical, page 1 sur 2');
    expect(page.style.aspectRatio).toBe('1480 / 2100');
  });

  it('règle la taille, l’espace et les mesures par ligne, puis demande la regravure', async () => {
    const { fixture, element, requests } = await open();

    slide(element, 'layout-staff', '6.5');
    slide(element, 'layout-spacing', '8');
    choose(element, '4');
    await until(fixture, () => expect(lastOptions()['breaks']).toBe('line'));

    expect(lastOptions()['unit']).toBeCloseTo(6.5 / 0.8);
    expect(lastOptions()['spacingSystem']).toBe(8);
    expect(engrave.mock.lastCall![0]).toContain('new-system="yes"');
    expect(element.textContent).toContain('6,5 mm');
    button(element, 'Regraver').click();
    expect(requests).toEqual([
      {
        portrait: { staffHeightMm: 6.5, systemSpacing: 8, measuresPerSystem: 4, singlePage: false },
        landscape: AUTOMATIC_LAYOUT,
      },
    ]);
  });

  it('repart des réglages de la gravure actuelle et peut rendre la taille au serveur', async () => {
    const current = result();
    current.engravings.portrait.layout = {
      staffHeightMm: 6,
      systemSpacing: 2,
      measuresPerSystem: 3,
      singlePage: false,
    };
    const { fixture, element, requests } = await open(current);

    const automatic = element.querySelector<HTMLInputElement>('#layout-automatic-size')!;
    expect(automatic.checked).toBe(false);
    expect(element.querySelector<HTMLSelectElement>('#layout-measures')!.value).toBe('3');
    expect(lastOptions()['unit']).toBeCloseTo(6 / 0.8);

    automatic.click();
    await until(fixture, () => expect(lastOptions()['unit']).toBeCloseTo(7.4 / 0.8));
    expect(element.textContent).toContain('Le serveur recalcule la plus grande');
    button(element, 'Regraver').click();
    expect(requests[0].portrait).toEqual({
      staffHeightMm: null,
      systemSpacing: 2,
      measuresPerSystem: 3,
      singlePage: false,
    });
  });

  it('règle chaque sens de page séparément', async () => {
    const { fixture, element, requests } = await open();

    element.querySelector<HTMLInputElement>('#layout-landscape')!.click();
    await until(fixture, () => expect(lastOptions()['pageWidth']).toBe(2100));
    expect(lastOptions()['unit']).toBeCloseTo(6.8 / 0.8);
    choose(element, '6');
    button(element, 'Regraver').click();

    expect(requests[0]).toEqual({
      portrait: AUTOMATIC_LAYOUT,
      landscape: {
        staffHeightMm: null,
        systemSpacing: null,
        measuresPerSystem: 6,
        singlePage: false,
      },
    });
  });

  it('met tout sur une seule page, sans autre réglage à faire', async () => {
    const { fixture, element, requests } = await open();
    engrave.mockReturnValue(['<svg/>']);

    element.querySelector<HTMLInputElement>('#layout-single-page')!.click();
    await until(fixture, () => expect(element.textContent).toContain('1 page en A5 vertical'));

    expect(element.textContent).toContain('portée de 6,4 mm');
    expect(lastOptions()['unit']).toBeLessThan(8);
    expect(element.querySelector('#layout-staff')).toBeNull();
    expect(element.querySelector('.j6n-alert')).toBeNull();
    button(element, 'Regraver').click();
    expect(requests).toEqual([
      { portrait: { ...AUTOMATIC_LAYOUT, singlePage: true }, landscape: AUTOMATIC_LAYOUT },
    ]);
  });

  it('prévient quand une seule page donne une musique très petite', async () => {
    largestUnit = 5;
    const { fixture, element } = await open();

    element.querySelector<HTMLInputElement>('#layout-single-page')!.click();

    await until(fixture, () => expect(element.textContent).toContain('très petite'));
  });

  it('prévient quand la partie ne tient pas sur une seule page', async () => {
    largestUnit = 0;
    const { fixture, element } = await open();

    element.querySelector<HTMLInputElement>('#layout-single-page')!.click();

    await until(fixture, () => expect(element.textContent).toContain('trop longue'));
    expect(lastOptions()['spacingSystem']).toBe(4);
  });

  it('annule sans rien demander', async () => {
    const { element, requests, cancelled } = await open();

    button(element, 'Annuler').click();

    expect(cancelled()).toBe(1);
    expect(requests).toEqual([]);
  });

  it('signale un aperçu impossible sans empêcher la regravure', async () => {
    engrave.mockImplementation(() => {
      throw new Error('Verovio');
    });
    const { fixture, element } = create();

    await until(fixture, () => expect(element.textContent).toContain('n’a pas pu être gravé'));
    expect(button(element, 'Regraver').disabled).toBe(false);
  });
});
