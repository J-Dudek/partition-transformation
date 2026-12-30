import {
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  OnInit,
  signal,
  afterNextRender,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { PieceSummary } from '../core/api.models';
import { CatalogueService } from '../core/catalogue.service';
import { errorMessage } from '../core/problem';
import { ProgrammesService } from '../core/programmes.service';

type Chosen = Pick<PieceSummary, 'id' | 'title' | 'composer'>;

/** Création ou modification d'un programme : nom, date, morceaux du catalogue et leur ordre. */
@Component({
  selector: 'app-programme-editor-page',
  imports: [FormsModule, RouterLink],
  template: `
    <section class="j6n-container narrow j6n-stack j6n-gap-5">
      <nav class="j6n-breadcrumb" aria-label="Fil d'Ariane">
        <ol>
          <li><a routerLink="/programmes">Programmes</a></li>
          <li aria-current="page">{{ id() ? 'Modifier' : 'Nouveau' }}</li>
        </ol>
      </nav>
      <h1>{{ id() ? 'Modifier le programme' : 'Nouveau programme' }}</h1>

      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      }

      @if (ready()) {
        <form class="j6n-stack j6n-gap-5" (ngSubmit)="save()">
          <div class="two-cols">
            <div class="j6n-field">
              <label class="j6n-label" for="name">Nom</label>
              <input
                id="name"
                name="name"
                class="j6n-input"
                maxlength="120"
                required
                placeholder="Fête de la musique 2027"
                autocomplete="off"
                [(ngModel)]="name"
              />
            </div>
            <div class="j6n-field">
              <label class="j6n-label" for="date">Date du concert (facultative)</label>
              <input id="date" name="date" class="j6n-input" type="date" [(ngModel)]="date" />
            </div>
          </div>

          <section class="j6n-card j6n-stack j6n-gap-3" aria-labelledby="ordre">
            <h2 class="j6n-card__title" id="ordre">Morceaux, dans l’ordre du concert</h2>
            @if (chosen().length) {
              <ol class="plain-list rows">
                @for (piece of chosen(); track piece.id) {
                  <li class="j6n-row j6n-gap-2" [attr.data-piece]="piece.id">
                    <span class="rank" aria-hidden="true">{{ $index + 1 }}</span>
                    <span class="title">{{ piece.title }}</span>
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--ghost j6n-btn--sm up"
                      [disabled]="$first"
                      [attr.aria-label]="'Monter ' + piece.title"
                      (click)="move($index, -1)"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--ghost j6n-btn--sm down"
                      [disabled]="$last"
                      [attr.aria-label]="'Descendre ' + piece.title"
                      (click)="move($index, 1)"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      class="j6n-btn j6n-btn--ghost j6n-btn--sm"
                      [attr.aria-label]="'Retirer ' + piece.title"
                      (click)="remove(piece)"
                    >
                      ✕
                    </button>
                  </li>
                }
              </ol>
            } @else {
              <p class="j6n-muted">Ajoutez des morceaux depuis le catalogue ci-dessous.</p>
            }
            <p class="j6n-sr-only" role="status">{{ moved() }}</p>
          </section>

          <section class="j6n-card j6n-stack j6n-gap-3" aria-labelledby="ajout">
            <h2 class="j6n-card__title" id="ajout">Ajouter depuis le catalogue</h2>
            <div class="j6n-field">
              <label class="j6n-label" for="filter">Filtrer par titre ou compositeur</label>
              <input
                id="filter"
                name="filter"
                class="j6n-input"
                type="search"
                autocomplete="off"
                [ngModel]="filter()"
                (ngModelChange)="filter.set($event)"
                (keydown.enter)="$event.preventDefault()"
              />
            </div>
            <ul class="plain-list rows catalogue" role="list">
              @for (piece of available(); track piece.id) {
                <li class="j6n-row j6n-gap-2">
                  <span class="title"
                    >{{ piece.title }}
                    @if (piece.composer) {
                      <span class="j6n-muted">· {{ piece.composer }}</span>
                    }
                  </span>
                  <button
                    type="button"
                    class="j6n-btn j6n-btn--secondary j6n-btn--sm"
                    [attr.aria-label]="'Ajouter ' + piece.title"
                    (click)="add(piece)"
                  >
                    Ajouter
                  </button>
                </li>
              } @empty {
                <li class="j6n-muted">Aucun autre morceau.</li>
              }
            </ul>
          </section>

          <div class="j6n-row j6n-gap-3">
            <button
              type="submit"
              class="j6n-btn"
              [class.is-loading]="saving()"
              [disabled]="saving() || !name().trim()"
            >
              Enregistrer
            </button>
            <a
              class="j6n-btn j6n-btn--ghost"
              [routerLink]="id() ? ['/programmes', id()] : '/programmes'"
              >Annuler</a
            >
          </div>
        </form>
      } @else if (!error()) {
        <div class="j6n-skeleton" style="height: 12rem" aria-label="Chargement"></div>
      }
    </section>
  `,
  styles: `
    .rows > li {
      align-items: center;
      padding-block: var(--j6n-space-2);
    }
    .rows > li + li {
      border-block-start: 1px solid var(--j6n-border);
    }
    .rank {
      flex: none;
      min-width: 2ch;
      font-family: var(--j6n-font-mono), monospace;
      color: var(--j6n-text-muted);
      text-align: end;
    }
    .title {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .rows .j6n-btn--ghost {
      min-width: 44px;
      padding-inline: var(--j6n-space-2);
      font-size: var(--j6n-text-lg);
      line-height: 1;
    }
    .catalogue {
      max-height: 22rem;
      overflow-y: auto;
    }
  `,
})
export class ProgrammeEditorPage implements OnInit {
  /** Programme à modifier ; absent pour un nouveau. */
  readonly id = input<string>();

  private readonly programmes = inject(ProgrammesService);
  private readonly catalogue = inject(CatalogueService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly name = signal('');
  protected readonly date = signal('');
  protected readonly chosen = signal<Chosen[]>([]);
  protected readonly filter = signal('');
  protected readonly ready = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  /** Dernier déplacement, dit aux lecteurs d'écran. */
  protected readonly moved = signal('');
  private readonly pieces = signal<PieceSummary[]>([]);

  protected readonly available = computed(() => {
    const chosen = new Set(this.chosen().map(({ id }) => id));
    const words = searchable(this.filter()).split(/\s+/);
    return this.pieces().filter((piece) => {
      const text = searchable(`${piece.title} ${piece.composer ?? ''}`);
      return !chosen.has(piece.id) && words.every((word) => text.includes(word));
    });
  });

  ngOnInit(): void {
    void this.load();
  }

  protected add(piece: PieceSummary): void {
    this.chosen.update((chosen) => [...chosen, piece]);
  }

  protected remove(piece: Chosen): void {
    this.chosen.update((chosen) => chosen.filter(({ id }) => id !== piece.id));
  }

  protected move(index: number, step: -1 | 1): void {
    const chosen = [...this.chosen()];
    const [piece] = chosen.splice(index, 1);
    chosen.splice(index + step, 0, piece);
    this.chosen.set(chosen);
    this.moved.set(`${piece.title} : ${index + step + 1} sur ${chosen.length}`);
    // le bouton suit son morceau ; en bout de liste, l'autre sens prend le relais
    afterNextRender(
      () => {
        const row = this.host.nativeElement.querySelector(`[data-piece="${piece.id}"]`);
        const [same, other] = step < 0 ? ['.up', '.down'] : ['.down', '.up'];
        (
          row?.querySelector<HTMLElement>(`${same}:enabled`) ??
          row?.querySelector<HTMLElement>(other)
        )?.focus();
      },
      { injector: this.injector },
    );
  }

  protected async save(): Promise<void> {
    const id = this.id();
    const request = {
      name: this.name().trim(),
      date: this.date() || null,
      pieceIds: this.chosen().map((piece) => piece.id),
    };
    if (!request.name) {
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      const saved = await (id
        ? this.programmes.update(id, request)
        : this.programmes.create(request));
      await this.router.navigate(['/programmes', saved.id]);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  private async load(): Promise<void> {
    const id = this.id();
    try {
      const [pieces, programme] = await Promise.all([
        this.catalogue.search(''),
        id ? this.programmes.get(id) : null,
      ]);
      this.pieces.set(pieces);
      if (programme) {
        this.name.set(programme.name);
        this.date.set(programme.date ?? '');
        this.chosen.set(programme.pieces);
      }
      this.ready.set(true);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}

/** Sans accents ni majuscules, comme la recherche du catalogue. */
function searchable(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}
