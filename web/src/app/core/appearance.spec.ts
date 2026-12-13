import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { APPEARANCE_KEY, AppearanceService } from './appearance';

describe('AppearanceService', () => {
  let root: HTMLElement;

  function create(saved?: string): AppearanceService {
    if (saved !== undefined) localStorage.setItem(APPEARANCE_KEY, saved);
    return TestBed.inject(AppearanceService);
  }

  beforeEach(() => {
    localStorage.clear();
    root = TestBed.inject(DOCUMENT).documentElement;
    root.removeAttribute('data-theme');
    root.removeAttribute('data-j6n-theme');
  });

  it("suit par défaut le thème nature et le réglage de l'appareil", () => {
    const appearance = create();
    expect(appearance.theme()).toBe('nature');
    expect(appearance.mode()).toBe('auto');
    expect(root.hasAttribute('data-j6n-theme')).toBe(false);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('reprend et applique le choix mémorisé', () => {
    const appearance = create('{"theme":"moderne","mode":"dark"}');
    expect(appearance.theme()).toBe('moderne');
    expect(appearance.mode()).toBe('dark');
    expect(root.getAttribute('data-j6n-theme')).toBe('moderne');
    expect(root.getAttribute('data-theme')).toBe('dark');
  });

  it('ignore un choix mémorisé illisible ou inconnu', () => {
    expect(create('{"theme":"rose","mode":"nuit"}').theme()).toBe('nature');
    TestBed.resetTestingModule();
    const appearance = create('pas du JSON');
    expect(appearance.theme()).toBe('nature');
    expect(appearance.mode()).toBe('auto');
  });

  it('change de thème, puis revient au thème par défaut', () => {
    const appearance = create();
    appearance.setTheme('moderne');
    expect(appearance.theme()).toBe('moderne');
    expect(root.getAttribute('data-j6n-theme')).toBe('moderne');
    appearance.setTheme('nature');
    expect(root.hasAttribute('data-j6n-theme')).toBe(false);
  });

  it("force le mode clair ou sombre, ou rend la main à l'appareil", () => {
    const appearance = create();
    appearance.setMode('light');
    expect(root.getAttribute('data-theme')).toBe('light');
    appearance.setMode('dark');
    expect(root.getAttribute('data-theme')).toBe('dark');
    appearance.setMode('auto');
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('mémorise le choix pour les prochaines visites', () => {
    const appearance = create();
    appearance.setTheme('moderne');
    appearance.setMode('light');
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!)).toEqual({
      theme: 'moderne',
      mode: 'light',
    });
  });
});
