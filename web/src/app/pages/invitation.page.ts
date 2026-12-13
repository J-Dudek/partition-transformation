import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ASSOCIATION } from '../core/association';
import { AuthService } from '../core/auth.service';
import { errorMessage } from '../core/problem';

type State =
  | { kind: 'checking' }
  | { kind: 'invalid'; message: string }
  | { kind: 'form'; email: string; error?: string }
  | { kind: 'saving'; email: string };

/** Création du compte depuis le lien d'invitation reçu par e-mail (`/invitation?token=…`). */
@Component({
  selector: 'app-invitation-page',
  imports: [FormsModule, RouterLink],
  template: `
    <section class="j6n-container narrow j6n-stack j6n-gap-5">
      <header class="j6n-stack j6n-gap-2">
        <p class="j6n-eyebrow">Invitation</p>
        <h1>Rejoindre les partitions de {{ association }}</h1>
      </header>

      @switch (state().kind) {
        @case ('checking') {
          <p aria-live="polite">Vérification de l'invitation…</p>
        }
        @case ('invalid') {
          <div class="j6n-alert j6n-alert--danger" role="alert">
            <div class="j6n-alert__body">{{ message() }}</div>
          </div>
          <a class="j6n-btn j6n-btn--secondary" routerLink="/connexion">Aller à la connexion</a>
        }
        @default {
          <p>
            Compte pour <strong>{{ email() }}</strong>. Indiquez le nom qui apparaîtra auprès des
            autres musiciens.
          </p>
          @if (message()) {
            <div class="j6n-alert j6n-alert--danger" role="alert">
              <div class="j6n-alert__body">{{ message() }}</div>
            </div>
          }
          <form class="j6n-stack j6n-gap-4" (ngSubmit)="accept()" #form="ngForm">
            <div class="j6n-field">
              <label class="j6n-label" for="displayName">Nom affiché</label>
              <input
                id="displayName"
                name="displayName"
                class="j6n-input"
                autocomplete="name"
                required
                maxlength="80"
                [(ngModel)]="displayName"
              />
              <p class="j6n-hint">Par exemple « Léa – trompette ».</p>
            </div>
            <button
              type="submit"
              class="j6n-btn j6n-btn--block"
              [class.is-loading]="state().kind === 'saving'"
              [disabled]="form.invalid || state().kind === 'saving'"
            >
              Créer mon compte
            </button>
          </form>
        }
      }
    </section>
  `,
})
export class InvitationPage implements OnInit {
  protected readonly association = ASSOCIATION;
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private token = '';

  protected displayName = '';
  protected readonly state = signal<State>({ kind: 'checking' });

  async ngOnInit(): Promise<void> {
    this.token = this.route.snapshot.queryParamMap.get('token') ?? '';
    if (!this.token) {
      this.state.set({ kind: 'invalid', message: "Ce lien d'invitation est incomplet." });
      return;
    }
    try {
      const preview = await this.auth.previewInvitation(this.token);
      this.state.set({ kind: 'form', email: preview.email });
    } catch (error) {
      this.state.set({ kind: 'invalid', message: errorMessage(error) });
    }
  }

  protected email(): string {
    const state = this.state();
    return 'email' in state ? state.email : '';
  }

  protected message(): string {
    const state = this.state();
    if (state.kind === 'invalid') {
      return state.message;
    }
    return state.kind === 'form' ? (state.error ?? '') : '';
  }

  protected async accept(): Promise<void> {
    const email = this.email();
    this.state.set({ kind: 'saving', email });
    try {
      await this.auth.acceptInvitation(this.token, this.displayName);
      await this.router.navigateByUrl('/catalogue', { replaceUrl: true });
    } catch (error) {
      this.state.set({ kind: 'form', email, error: errorMessage(error) });
    }
  }
}
