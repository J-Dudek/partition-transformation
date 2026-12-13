import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ASSOCIATION } from '../core/association';
import { AuthService } from '../core/auth.service';
import { safeReturnUrl } from '../core/auth.guard';
import { errorMessage } from '../core/problem';
import { TRIAL_RETENTION } from '../core/public-jobs.service';

type Step = 'form' | 'sending' | 'sent' | 'checking' | 'failed';

/**
 * Connexion par lien magique : saisie de l'adresse, puis, au retour du lien reçu par e-mail
 * (`/connexion?token=…`), ouverture de la session.
 */
@Component({
  selector: 'app-login-page',
  imports: [FormsModule, RouterLink],
  template: `
    <section class="j6n-container narrow j6n-stack j6n-gap-5">
      <header class="j6n-stack j6n-gap-2">
        <p class="j6n-eyebrow">Espace des musiciens</p>
        <h1>Connexion</h1>
      </header>

      @if (expired()) {
        <div class="j6n-alert j6n-alert--warning" role="status">
          <div class="j6n-alert__body">Votre session a expiré : reconnectez-vous.</div>
        </div>
      }

      @switch (step()) {
        @case ('checking') {
          <div class="j6n-stack j6n-gap-2" aria-live="polite">
            <div class="j6n-progress j6n-progress--indeterminate" aria-hidden="true">
              <span class="j6n-progress__bar"></span>
            </div>
            <p>Ouverture de la session…</p>
          </div>
        }
        @case ('sent') {
          <div class="j6n-callout j6n-callout--pine" role="status">
            <p>
              Si <strong>{{ email }}</strong> appartient à un membre de {{ association }}, un lien
              de connexion vient de lui être envoyé. Il est valable 15 minutes et ne sert qu'une
              fois.
            </p>
            <p class="j6n-muted">Pensez à regarder dans les indésirables.</p>
          </div>
          <button type="button" class="j6n-btn j6n-btn--ghost" (click)="restart()">
            Utiliser une autre adresse
          </button>
        }
        @default {
          @if (step() === 'failed') {
            <div class="j6n-alert j6n-alert--danger" role="alert">
              <div class="j6n-alert__body">{{ error() }}</div>
            </div>
          }
          <form class="j6n-stack j6n-gap-4" (ngSubmit)="send()" #form="ngForm">
            <div class="j6n-field">
              <label class="j6n-label" for="email">Adresse e-mail</label>
              <input
                id="email"
                name="email"
                class="j6n-input"
                type="email"
                autocomplete="email"
                required
                email
                [(ngModel)]="email"
              />
              <p class="j6n-hint">Vous recevrez un lien de connexion, sans mot de passe.</p>
            </div>
            <button
              type="submit"
              class="j6n-btn j6n-btn--block"
              [class.is-loading]="step() === 'sending'"
              [attr.aria-busy]="step() === 'sending'"
              [disabled]="form.invalid || step() === 'sending'"
            >
              Recevoir mon lien
            </button>
          </form>
          <p class="j6n-muted">
            Pas encore de compte ? Demandez une invitation à un responsable de {{ association }}, ou
            <a routerLink="/essai">essayez sans compte</a> : une partition, téléchargeable
            {{ retention }}.
          </p>
        }
      }
    </section>
  `,
})
export class LoginPage implements OnInit {
  protected readonly association = ASSOCIATION;
  protected readonly retention = TRIAL_RETENTION;
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected email = '';
  protected readonly step = signal<Step>('form');
  protected readonly error = signal('');
  protected readonly expired = signal(false);

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    this.expired.set(params.has('expire'));
    const token = params.get('token');
    if (token) {
      void this.consume(token);
    }
  }

  protected async send(): Promise<void> {
    if (!this.email.trim()) {
      return;
    }
    this.step.set('sending');
    try {
      await this.auth.requestMagicLink(this.email);
      this.step.set('sent');
    } catch (error) {
      this.error.set(errorMessage(error));
      this.step.set('failed');
    }
  }

  protected restart(): void {
    this.step.set('form');
  }

  private async consume(token: string): Promise<void> {
    this.step.set('checking');
    try {
      await this.auth.logIn(token);
      const target = safeReturnUrl(this.route.snapshot.queryParamMap.get('retour'));
      await this.router.navigateByUrl(target, { replaceUrl: true });
    } catch (error) {
      this.error.set(errorMessage(error));
      this.step.set('failed');
      // le jeton est consommé ou invalide : on le retire de l'adresse
      void this.router.navigate([], { queryParams: {}, replaceUrl: true });
    }
  }
}
