import { booleanAttribute, Component, input, signal } from '@angular/core';

type Problem = 'again' | 'failed';

const PROBLEMS: Record<Problem, string> = {
  again: 'PDF prêt : touchez de nouveau le bouton pour l’envoyer.',
  failed: 'Partage impossible : téléchargez le PDF, puis envoyez-le.',
};

/** Le navigateur sait-il confier un PDF au menu de partage du système ? */
export function canSharePdf(): boolean {
  const probe = new File([], 'partie.pdf', { type: 'application/pdf' });
  return typeof navigator.canShare === 'function' && navigator.canShare({ files: [probe] });
}

/**
 * Envoie le PDF lui-même (pas un lien, que seul un membre connecté ouvrirait) par le menu de
 * partage du système : WhatsApp, courriel, messagerie… Absent là où le navigateur ne sait pas
 * partager de fichier ; le lien de téléchargement reste alors le moyen de l'envoyer.
 *
 * Le PDF est chargé dès que le pointeur ou le focus arrive sur le bouton : le menu de partage
 * s'ouvre ainsi dans le geste du musicien. Si le navigateur l'a jugé trop tardif, un second
 * appui envoie le PDF déjà chargé.
 */
@Component({
  selector: 'app-share-pdf',
  template: `
    @if (supported) {
      <button
        type="button"
        class="j6n-btn j6n-btn--secondary j6n-btn--icon"
        [class.j6n-btn--sm]="small()"
        [class.is-ready]="problem() === 'again'"
        [attr.aria-busy]="sharing()"
        [title]="label()"
        (pointerenter)="load()"
        (pointerdown)="load()"
        (focus)="load()"
        (click)="share()"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <circle cx="18" cy="5" r="3" fill="currentColor" />
          <circle cx="6" cy="12" r="3" fill="currentColor" />
          <circle cx="18" cy="19" r="3" fill="currentColor" />
          <path d="M8.6 10.5 15.4 6.5M8.6 13.5l6.8 4" stroke="currentColor" stroke-width="2" />
        </svg>
        <span class="j6n-sr-only">{{ label() }}</span>
      </button>
      <span class="hint" [class.is-shown]="problem()" role="status">
        {{ problem() ? problems[problem()!] : '' }}
      </span>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      flex: none;
    }
    .is-ready {
      box-shadow: 0 0 0 3px var(--j6n-accent-soft);
    }
    .hint {
      position: absolute;
      top: calc(100% + var(--j6n-space-1, 0.25rem));
      right: 0;
      z-index: 2;
      width: max-content;
      max-width: min(16rem, 80vw);
      padding: var(--j6n-space-2, 0.5rem) var(--j6n-space-3, 0.75rem);
      border: 1px solid var(--j6n-border);
      border-radius: var(--j6n-radius-md);
      background: var(--j6n-surface);
      box-shadow: var(--j6n-shadow-md);
      font-size: var(--j6n-text-sm, 0.875rem);
      text-align: left;
    }
    .hint:not(.is-shown) {
      display: none;
    }
  `,
})
export class SharePdf {
  readonly url = input.required<string>();
  /** Nom du fichier envoyé, par exemple « Marche - Cor Fa 1 (vertical).pdf ». */
  readonly fileName = input.required<string>();
  /** Libellé lu par les lecteurs d'écran et affiché au survol. */
  readonly label = input('Partager le PDF');
  readonly small = input(false, { transform: booleanAttribute });

  protected readonly supported = canSharePdf();
  protected readonly problems = PROBLEMS;
  protected readonly sharing = signal(false);
  protected readonly problem = signal<Problem | null>(null);

  private file: Promise<File> | null = null;

  protected load(): Promise<File> {
    this.file ??= this.download();
    return this.file;
  }

  protected async share(): Promise<void> {
    if (this.sharing()) {
      return;
    }
    this.sharing.set(true);
    this.problem.set(null);
    try {
      const file = await this.load();
      await navigator.share({ files: [file], title: file.name.replace(/\.pdf$/, '') });
    } catch (error) {
      this.problem.set(problemOf(error));
    } finally {
      this.sharing.set(false);
    }
  }

  private async download(): Promise<File> {
    try {
      const response = await fetch(this.url(), { credentials: 'same-origin' });
      if (!response.ok) {
        throw new Error(`PDF indisponible (${response.status})`);
      }
      const blob = await response.blob();
      return new File([blob], this.fileName(), { type: 'application/pdf' });
    } catch (error) {
      this.file = null; // un nouvel essai retélécharge
      throw error;
    }
  }
}

/** Le musicien a refermé le menu : rien à dire. Le navigateur a refusé un partage trop tardif :
 * le PDF est chargé, un second appui l'envoie. */
function problemOf(error: unknown): Problem | null {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return null;
  }
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'again';
  }
  return 'failed';
}
