import { Component, inject, signal } from '@angular/core';
import { AppearanceService, Mode, MODES, Theme, THEMES } from '../core/appearance';

const THEME_LABELS: Record<Theme, string> = { nature: 'Nature', moderne: 'Moderne' };
const MODE_LABELS: Record<Mode, string> = { light: 'Clair', dark: 'Sombre', auto: 'Auto' };

/**
 * Bouton « Apparence » de l'en-tête et son panneau : thème (nature, moderne) et mode (clair,
 * sombre, ou celui de l'appareil). Le panneau est un popover natif : le navigateur le ferme par
 * Échap ou par un clic à côté, et le place au premier plan, au-dessus du menu mobile.
 */
@Component({
  selector: 'app-appearance-menu',
  host: { class: 'appearance' },
  template: `
    <button
      type="button"
      class="appearance__trigger"
      popovertarget="apparence"
      aria-controls="apparence"
      [attr.aria-expanded]="open()"
      title="Apparence"
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2" />
        <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
      </svg>
      <span class="j6n-sr-only">Apparence</span>
    </button>

    <div id="apparence" class="appearance__panel" popover (toggle)="onToggle($event)">
      <fieldset class="form-section">
        <legend class="j6n-label">Thème</legend>
        <div class="j6n-segmented is-fluid">
          @for (theme of themes; track theme) {
            <input
              type="radio"
              [id]="'apparence-' + theme"
              name="apparence-theme"
              [value]="theme"
              [checked]="appearance.theme() === theme"
              (change)="appearance.setTheme(theme)"
            />
            <label [for]="'apparence-' + theme">{{ themeLabels[theme] }}</label>
          }
        </div>
      </fieldset>

      <fieldset class="form-section">
        <legend class="j6n-label">Mode</legend>
        <div class="j6n-segmented is-fluid">
          @for (mode of modes; track mode) {
            <input
              type="radio"
              [id]="'apparence-' + mode"
              name="apparence-mode"
              [value]="mode"
              [checked]="appearance.mode() === mode"
              (change)="appearance.setMode(mode)"
            />
            <label [for]="'apparence-' + mode">{{ modeLabels[mode] }}</label>
          }
        </div>
      </fieldset>
      <p class="j6n-hint">Auto suit le réglage clair ou sombre de l'appareil.</p>
    </div>
  `,
  styles: `
    :host {
      display: flex;
    }

    .appearance__trigger {
      anchor-name: --apparence;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      color: var(--j6n-text);
      background: transparent;
      border: var(--j6n-border-width) solid var(--j6n-border-interactive);
      border-radius: var(--j6n-radius-md);
      cursor: pointer;
    }

    .appearance__trigger:hover {
      background: var(--j6n-surface-2);
    }

    .appearance__trigger:focus-visible {
      outline: 2px solid transparent;
      box-shadow: var(--j6n-ring);
    }

    /* Même taille que le bouton du menu, cible tactile de 44 px. */
    @media (max-width: 960px) {
      .appearance__trigger {
        width: 44px;
        height: 44px;
      }
    }

    /* Sous le bouton, aligné sur son bord droit. */
    .appearance__panel {
      position-anchor: --apparence;
      position-area: bottom span-left;
      position-try-fallbacks: flip-inline;
      inset: auto;
      width: min(20rem, calc(100vw - 2 * var(--j6n-space-4)));
      margin: var(--j6n-space-2) 0 0;
      padding: var(--j6n-space-4);
      color: var(--j6n-text);
      background: var(--j6n-surface);
      border: var(--j6n-border-width) solid var(--j6n-border);
      border-radius: var(--j6n-radius-lg);
      box-shadow: var(--j6n-shadow-md);
      transition:
        opacity var(--j6n-dur-2) var(--j6n-ease),
        transform var(--j6n-dur-2) var(--j6n-ease);
    }

    /* Navigateur sans placement par ancre : sous l'en-tête, aligné sur la colonne de contenu. */
    @supports not (position-area: bottom) {
      .appearance__panel {
        top: 4.25rem;
        right: max(
          var(--j6n-space-5),
          calc((100vw - var(--j6n-container)) / 2 + var(--j6n-space-5))
        );
      }
    }

    .appearance__panel:popover-open {
      display: grid;
      gap: var(--j6n-space-4);
    }

    @starting-style {
      .appearance__panel:popover-open {
        opacity: 0;
        transform: translateY(-6px);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .appearance__panel {
        transition: none;
      }
    }

    .appearance__panel .j6n-hint {
      margin: 0;
    }
  `,
})
export class AppearanceMenu {
  protected readonly appearance = inject(AppearanceService);
  protected readonly themes = THEMES;
  protected readonly modes = MODES;
  protected readonly themeLabels = THEME_LABELS;
  protected readonly modeLabels = MODE_LABELS;
  protected readonly open = signal(false);

  protected onToggle(event: Event): void {
    this.open.set((event as ToggleEvent).newState === 'open');
  }
}
