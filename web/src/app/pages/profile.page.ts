import { Component, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';
import { errorMessage } from '../core/problem';
import { InstrumentPicker } from '../shared/instrument-picker';

/** Profil du membre : l'instrument et la voix qu'il joue, pour lui montrer ses parties d'abord. */
@Component({
  selector: 'app-profile-page',
  imports: [FormsModule, InstrumentPicker],
  template: `
    <section class="j6n-container narrow j6n-stack j6n-gap-5">
      <header class="j6n-stack j6n-gap-2">
        <p class="j6n-eyebrow">Mon profil</p>
        <h1>{{ auth.member()?.displayName }}</h1>
        <p class="j6n-muted">{{ auth.member()?.email }}</p>
      </header>

      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      }
      @if (saved()) {
        <div class="j6n-alert j6n-alert--success" role="status">
          <div class="j6n-alert__body">C’est enregistré.</div>
        </div>
      }

      <form class="j6n-card j6n-stack j6n-gap-4" (ngSubmit)="save()">
        <h2 class="j6n-card__title">Mon instrument</h2>
        <p class="j6n-muted">
          Vos parties s’affichent en premier sur la page de chaque morceau, et composent votre
          programme de concert.
        </p>
        <app-instrument-picker
          emptyLabel="Non précisé"
          [(instrument)]="instrument"
          [(pupitre)]="pupitre"
        />
        <div>
          <button type="submit" class="j6n-btn" [class.is-loading]="saving()" [disabled]="saving()">
            Enregistrer
          </button>
        </div>
      </form>
    </section>
  `,
})
export class ProfilePage {
  protected readonly auth = inject(AuthService);
  protected readonly instrument = linkedSignal(() => this.auth.member()?.instrument ?? '');
  protected readonly pupitre = linkedSignal(() => this.auth.member()?.pupitre ?? null);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal('');

  protected async save(): Promise<void> {
    this.saving.set(true);
    this.saved.set(false);
    this.error.set('');
    try {
      await this.auth.chooseInstrument(this.instrument() || null, this.pupitre());
      this.saved.set(true);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }
}
