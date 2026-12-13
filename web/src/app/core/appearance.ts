import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';

export const THEMES = ['nature', 'moderne'] as const;
export const MODES = ['light', 'dark', 'auto'] as const;

/** Thème de design-j6n : couleurs et polices. */
export type Theme = (typeof THEMES)[number];
/** Clair, sombre, ou `auto` : suit le réglage de l'appareil (`prefers-color-scheme`). */
export type Mode = (typeof MODES)[number];

/**
 * Clé du choix mémorisé dans le navigateur, au format `{"theme":…,"mode":…}`. public/apparence.js
 * la relit avant le premier affichage (sans éclair de l'autre thème) : garder le même format.
 */
export const APPEARANCE_KEY = 'apparence';

/**
 * Apparence de l'interface, choisie par chaque visiteur et mémorisée dans son navigateur.
 *
 * design-j6n lit deux attributs de `<html>` : `data-j6n-theme="moderne"` (absent : nature) et
 * `data-theme="light|dark"` (absent : réglage de l'appareil).
 */
@Injectable({ providedIn: 'root' })
export class AppearanceService {
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly storage = inject(DOCUMENT).defaultView?.localStorage;

  private readonly currentTheme = signal<Theme>('nature');
  private readonly currentMode = signal<Mode>('auto');

  readonly theme = this.currentTheme.asReadonly();
  readonly mode = this.currentMode.asReadonly();

  constructor() {
    const saved = this.read();
    if (isOneOf(THEMES, saved['theme'])) this.currentTheme.set(saved['theme']);
    if (isOneOf(MODES, saved['mode'])) this.currentMode.set(saved['mode']);
    this.apply();
  }

  setTheme(theme: Theme): void {
    this.currentTheme.set(theme);
    this.applyAndSave();
  }

  setMode(mode: Mode): void {
    this.currentMode.set(mode);
    this.applyAndSave();
  }

  private applyAndSave(): void {
    this.apply();
    try {
      this.storage?.setItem(
        APPEARANCE_KEY,
        JSON.stringify({ theme: this.theme(), mode: this.mode() }),
      );
    } catch {
      // Stockage refusé (navigation privée stricte) : le choix vaut pour cette visite.
    }
  }

  private apply(): void {
    setOrRemove(this.root, 'data-j6n-theme', this.theme() === 'nature' ? null : this.theme());
    setOrRemove(this.root, 'data-theme', this.mode() === 'auto' ? null : this.mode());
  }

  private read(): Record<string, unknown> {
    try {
      const saved: unknown = JSON.parse(this.storage?.getItem(APPEARANCE_KEY) ?? '{}');
      return typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return values.includes(value as T);
}

function setOrRemove(element: HTMLElement, name: string, value: string | null): void {
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, value);
}
