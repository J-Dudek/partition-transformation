import { Component, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { dateLabel, orientationLabel } from '../core/labels';
import { OfflineService } from '../core/offline.service';
import { ConfirmButton } from '../shared/confirm-button';
import { SharePdf } from '../shared/share-pdf';

/**
 * Partitions gardées sur l'appareil. Seule page de membre qui s'ouvre sans session : l'application
 * y mène quand le serveur ne répond pas.
 */
@Component({
  selector: 'app-offline-page',
  imports: [ConfirmButton, SharePdf],
  template: `
    <section class="j6n-container j6n-stack j6n-gap-5">
      <header class="j6n-stack j6n-gap-2">
        <p class="j6n-eyebrow">Hors ligne</p>
        <h1>Gardées sur cet appareil</h1>
        <p class="j6n-muted">Ces partitions s’ouvrent même sans réseau.</p>
      </header>

      @if (auth.unreachable()) {
        <div class="j6n-alert j6n-alert--warning" role="status">
          <div class="j6n-alert__body j6n-row j6n-gap-3 retry">
            <span>Le site ne répond pas : seules ces partitions sont disponibles.</span>
            <button
              type="button"
              class="j6n-btn j6n-btn--secondary j6n-btn--sm"
              [class.is-loading]="retrying()"
              [disabled]="retrying()"
              (click)="retry()"
            >
              Réessayer
            </button>
          </div>
        </div>
      }

      <ul class="plain-list j6n-stack j6n-gap-4" role="list">
        @for (item of offline.items(); track item.id) {
          <li class="j6n-card j6n-stack j6n-gap-3">
            <div class="j6n-stack j6n-gap-1">
              <h2 class="j6n-card__title">{{ item.title }}</h2>
              <p class="j6n-card__meta">{{ item.label }} · copie du {{ date(item.keptAt) }}</p>
            </div>
            <div class="j6n-row j6n-gap-2 actions">
              @for (file of item.files; track file.url) {
                <a class="j6n-btn j6n-btn--sm" [href]="file.url" target="_blank" rel="noopener"
                  >Ouvrir en {{ orientationLabel(file.orientation) }}</a
                >
                <app-share-pdf
                  small
                  [url]="file.url"
                  [fileName]="file.fileName"
                  [label]="'Partager le PDF ' + orientationLabel(file.orientation)"
                />
              }
              <app-confirm-button
                label="Retirer"
                confirmLabel="Retirer de cet appareil"
                (confirmed)="offline.remove(item.id)"
              />
            </div>
          </li>
        } @empty {
          <li class="j6n-empty">
            <p class="j6n-empty__title">Rien n’est encore gardé.</p>
            <p class="j6n-empty__text">
              Sur la page d’un morceau ou d’un programme, « Garder hors ligne » copie vos parties
              ici.
            </p>
          </li>
        }
      </ul>

      <p class="j6n-hint">
        Sur iPhone et iPad, ajoutez d’abord le site à l’écran d’accueil (Partager › Sur l’écran
        d’accueil), puis gardez vos partitions depuis son icône : Safari efface sinon les copies
        après quelques jours. Se déconnecter les efface aussi.
      </p>
    </section>
  `,
  styles: `
    .retry,
    .actions {
      flex-wrap: wrap;
      align-items: center;
    }
  `,
})
export class OfflinePage implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly offline = inject(OfflineService);
  private readonly router = inject(Router);

  protected readonly retrying = signal(false);
  protected readonly date = dateLabel;
  protected readonly orientationLabel = orientationLabel;

  ngOnInit(): void {
    if (this.auth.isLoggedIn()) {
      void this.offline.refresh();
    }
  }

  protected async retry(): Promise<void> {
    this.retrying.set(true);
    await this.auth.restore();
    this.retrying.set(false);
    if (!this.auth.unreachable()) {
      await this.router.navigateByUrl('/catalogue');
    }
  }
}
