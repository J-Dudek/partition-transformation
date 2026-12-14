import { Component, input } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { FilePart } from '../core/api.models';
import { filePartLabel } from '../core/labels';

/** Partie d'un fichier déposé, avec l'adresse où l'ouvrir. */
export interface FilePartLink extends FilePart {
  commands: string[];
  queryParams?: Params;
}

/**
 * Parties découpées dans un même fichier déposé : chacune s'ouvre à part, celle affichée est
 * marquée. Rien pour un fichier d'une seule partie.
 */
@Component({
  selector: 'app-file-parts',
  imports: [RouterLink],
  template: `
    @if (parts().length > 1) {
      <nav class="j6n-stack j6n-gap-2" aria-label="Parties du fichier déposé">
        <p class="j6n-muted">
          Ce fichier contenait {{ parts().length }} parties, séparées automatiquement :
        </p>
        <ul class="j6n-pagination">
          @for (part of parts(); track part.number) {
            <li>
              <a
                [routerLink]="part.commands"
                [queryParams]="part.queryParams"
                [attr.aria-current]="part.number === current() ? 'page' : null"
                >{{ label(part) }}</a
              >
            </li>
          }
        </ul>
      </nav>
    }
  `,
  styles: `
    p {
      margin: 0;
    }
    .j6n-pagination {
      flex-wrap: wrap;
    }
  `,
})
export class FileParts {
  readonly parts = input.required<FilePartLink[]>();
  /** Rang de la partie affichée. */
  readonly current = input.required<number>();

  protected readonly label = filePartLabel;
}
