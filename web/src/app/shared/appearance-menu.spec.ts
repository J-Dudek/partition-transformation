import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { APPEARANCE_KEY } from '../core/appearance';
import { AppearanceMenu } from './appearance-menu';

describe('AppearanceMenu', () => {
  let root: HTMLElement;

  async function render() {
    const fixture = TestBed.createComponent(AppearanceMenu);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const radio = (label: string) => {
      const forId = [...element.querySelectorAll('label')]
        .find((l) => l.textContent?.trim() === label)!
        .getAttribute('for')!;
      return element.querySelector<HTMLInputElement>(`#${forId}`)!;
    };
    const choose = async (label: string) => {
      radio(label).click();
      await fixture.whenStable();
    };
    return { fixture, element, radio, choose };
  }

  beforeEach(() => {
    localStorage.clear();
    root = TestBed.inject(DOCUMENT).documentElement;
    root.removeAttribute('data-theme');
    root.removeAttribute('data-j6n-theme');
  });

  it('ouvre un panneau « Apparence » depuis un bouton', async () => {
    const { element } = await render();
    const button = element.querySelector('button')!;
    const panel = element.querySelector<HTMLElement>('[popover]')!;
    expect(button.textContent?.trim()).toBe('Apparence');
    expect(button.getAttribute('popovertarget')).toBe(panel.id);
    expect(button.getAttribute('aria-controls')).toBe(panel.id);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it("signale l'ouverture du panneau", async () => {
    const { fixture, element } = await render();
    const panel = element.querySelector<HTMLElement>('[popover]')!;
    panel.dispatchEvent(Object.assign(new Event('toggle'), { newState: 'open' }));
    await fixture.whenStable();
    expect(element.querySelector('button')!.getAttribute('aria-expanded')).toBe('true');
  });

  it('coche le choix en cours', async () => {
    localStorage.setItem(APPEARANCE_KEY, '{"theme":"moderne","mode":"dark"}');
    const { radio } = await render();
    expect(radio('Moderne').checked).toBe(true);
    expect(radio('Nature').checked).toBe(false);
    expect(radio('Sombre').checked).toBe(true);
    expect(radio('Auto').checked).toBe(false);
  });

  it('change le thème et le mode clair ou sombre', async () => {
    const { radio, choose } = await render();
    expect(radio('Nature').checked).toBe(true);
    expect(radio('Auto').checked).toBe(true);

    await choose('Moderne');
    expect(root.getAttribute('data-j6n-theme')).toBe('moderne');
    await choose('Sombre');
    expect(root.getAttribute('data-theme')).toBe('dark');
    await choose('Clair');
    expect(root.getAttribute('data-theme')).toBe('light');
  });

  it('nomme chaque groupe de choix', async () => {
    const { element } = await render();
    const legends = [...element.querySelectorAll('fieldset > legend')].map((l) =>
      l.textContent?.trim(),
    );
    expect(legends).toEqual(['Thème', 'Mode']);
  });
});
