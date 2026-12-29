import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Keepable, OfflineService } from '../core/offline.service';

/** Garde une partition sur l'appareil, pour la lire sans réseau ; absent si le navigateur ne sait pas. */
@Component({
  selector: 'app-keep-offline',
  imports: [RouterLink],
  template: `
    @if (offline.supported) {
      @if (kept()) {
        <a class="j6n-btn j6n-btn--ghost j6n-btn--sm" routerLink="/hors-ligne"
          >✓ Gardée hors ligne</a
        >
      } @else {
        <button
          type="button"
          class="j6n-btn j6n-btn--secondary j6n-btn--sm"
          [class.is-loading]="keeping()"
          [disabled]="keeping()"
          (click)="keep()"
        >
          Garder hors ligne
        </button>
      }
      <span class="problem" role="status">{{
        failed() ? 'Copie impossible : vérifiez la connexion et réessayez.' : ''
      }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--j6n-space-2);
    }
    .problem {
      font-size: var(--j6n-text-sm);
      color: var(--j6n-danger);
    }
    .problem:empty {
      display: none;
    }
  `,
})
export class KeepOffline {
  readonly item = input.required<Keepable>();

  protected readonly offline = inject(OfflineService);
  protected readonly kept = computed(() => this.offline.isKept(this.item().id));
  protected readonly keeping = signal(false);
  protected readonly failed = signal(false);

  protected async keep(): Promise<void> {
    this.keeping.set(true);
    this.failed.set(false);
    try {
      await this.offline.keep(this.item());
    } catch {
      this.failed.set(true);
    } finally {
      this.keeping.set(false);
    }
  }
}
