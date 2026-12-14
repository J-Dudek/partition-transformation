import { Component } from '@angular/core';

const INTERLINE = 8;
/** Lignes de la portée, de haut en bas (fa5, ré5, si4, sol4, mi4). */
const STAFF_LINES = [20, 28, 36, 44, 52];
const STEM = 3 * INTERLINE;
const STEM_OFFSET = 4.6;
/** Course de la ligne de lecture, d'un bout à l'autre de la mesure. */
const SWEEP_FROM = 30;
const SWEEP_TO = 196;
const PERIOD_S = 3.2;

interface Note {
  x: number;
  y: number;
  /** Hampe vers le haut (à droite de la tête) ou vers le bas (à gauche). */
  up: boolean;
  /** Blanche : tête évidée. */
  hollow?: boolean;
  /** Croche liée par une barre à la note précédente. */
  beamed?: boolean;
}

/** Petite phrase : mi, sol, si-do en croches, ré, si blanche, sol. */
const PHRASE: readonly Note[] = [
  { x: 46, y: 52, up: true },
  { x: 68, y: 44, up: true },
  { x: 90, y: 36, up: true },
  { x: 108, y: 32, up: true, beamed: true },
  { x: 130, y: 28, up: false },
  { x: 154, y: 36, up: false, hollow: true },
  { x: 178, y: 44, up: true },
];

interface Drawn extends Note {
  stemX: number;
  stemEnd: number;
  /** Barre de croches vers la note précédente (points du polygone). */
  beam: string | null;
  /** Instant où la ligne de lecture passe sur la note. */
  delayS: number;
}

function drawn(phrase: readonly Note[]): Drawn[] {
  const stems = phrase.map((note) => ({
    x: note.x + (note.up ? STEM_OFFSET : -STEM_OFFSET),
    end: note.y + (note.up ? -STEM : STEM),
  }));
  return phrase.map((note, index) => {
    const stem = stems[index];
    const previous = stems[index - 1];
    const beam =
      note.beamed && previous
        ? `${previous.x - 0.7},${previous.end} ${stem.x + 0.7},${stem.end} ` +
          `${stem.x + 0.7},${stem.end + 4} ${previous.x - 0.7},${previous.end + 4}`
        : null;
    return {
      ...note,
      stemX: stem.x,
      stemEnd: stem.end,
      beam,
      delayS: (PERIOD_S * (note.x - SWEEP_FROM)) / (SWEEP_TO - SWEEP_FROM),
    };
  });
}

/**
 * Attente d'un traitement : une ligne de lecture parcourt la portée ; à son premier passage elle
 * grave les notes, puis les éclaire à chaque lecture, comme l'application lit la partition et la
 * regrave. Décoratif : l'état est annoncé par le texte qui l'accompagne. Immobile si
 * l'utilisateur limite les animations.
 */
@Component({
  selector: 'app-notes-loader',
  template: `
    <svg viewBox="0 0 220 72" aria-hidden="true" focusable="false">
      <g class="staff">
        @for (y of staffLines; track y) {
          <line x1="6" [attr.y1]="y" x2="204" [attr.y2]="y" />
        }
        <line x1="6" y1="20" x2="6" y2="52" />
        <line x1="198" y1="20" x2="198" y2="52" />
        <rect x="201" y="20" width="3" height="32" />
      </g>
      <g class="meter">
        <text x="18" y="35">4</text>
        <text x="18" y="51">4</text>
      </g>

      @for (note of notes; track note.x) {
        <g class="note" [style.animation-delay.s]="note.delayS">
          <ellipse
            [attr.cx]="note.x"
            [attr.cy]="note.y"
            rx="5"
            ry="3.6"
            [attr.transform]="'rotate(-20 ' + note.x + ' ' + note.y + ')'"
            [class.hollow]="note.hollow"
          />
          <line
            class="stem"
            [attr.x1]="note.stemX"
            [attr.y1]="note.y"
            [attr.x2]="note.stemX"
            [attr.y2]="note.stemEnd"
          />
          @if (note.beam; as beam) {
            <polygon [attr.points]="beam" />
          }
        </g>
      }

      <g class="reader">
        <rect [attr.x]="sweepFrom - 22" y="12" width="22" height="48" fill="url(#reader-trail)" />
        <rect [attr.x]="sweepFrom - 1" y="12" width="2" height="48" rx="1" />
      </g>
      <defs>
        <linearGradient id="reader-trail">
          <stop offset="0" stop-opacity="0" />
          <stop offset="1" stop-opacity="0.22" />
        </linearGradient>
      </defs>
    </svg>
  `,
  styles: `
    :host {
      display: block;
      width: min(100%, 20rem);
      margin-inline: auto;
      --_period: ${PERIOD_S}s;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
    }
    .staff line {
      stroke: var(--j6n-border-strong);
      stroke-width: 1;
    }
    .staff rect {
      fill: var(--j6n-border-strong);
    }
    .meter text {
      font-family: var(--j6n-font-sans), sans-serif;
      font-size: 17px;
      font-weight: 800;
      text-anchor: middle;
      fill: var(--j6n-text);
    }
    .note {
      color: var(--j6n-text);
      fill: currentColor;
      stroke: currentColor;
      transform-box: fill-box;
      transform-origin: center bottom;
      /* gravée au premier passage de la ligne, puis lue (éclairée) à chacun des suivants */
      animation:
        sing var(--_period) ease-out infinite,
        engrave 0.5s var(--j6n-ease-spring, ease-out) backwards;
    }
    .note ellipse {
      stroke: none;
    }
    .note ellipse.hollow {
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
    }
    .stem {
      stroke-width: 1.4;
      stroke-linecap: round;
    }
    .note polygon {
      stroke: none;
    }
    .reader {
      fill: var(--j6n-accent);
      animation: read var(--_period) linear infinite;
    }
    stop {
      stop-color: var(--j6n-accent);
    }
    @keyframes engrave {
      from {
        opacity: 0;
        transform: translateY(-8px) scale(0.8);
      }
    }
    @keyframes sing {
      0% {
        color: var(--j6n-accent);
        transform: scale(1.14);
      }
      22%,
      100% {
        color: var(--j6n-text);
        transform: none;
      }
    }
    @keyframes read {
      0% {
        opacity: 0;
        transform: translateX(0);
      }
      6%,
      92% {
        opacity: 1;
      }
      100% {
        opacity: 0;
        transform: translateX(${SWEEP_TO - SWEEP_FROM}px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .note {
        animation: none;
      }
      .reader {
        display: none;
      }
    }
  `,
})
export class NotesLoader {
  protected readonly staffLines = STAFF_LINES;
  protected readonly notes = drawn(PHRASE);
  protected readonly sweepFrom = SWEEP_FROM;
}
