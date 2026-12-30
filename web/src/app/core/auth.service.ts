import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { InvitationPreview, Member } from './api.models';
import { OfflineService } from './offline.service';

/** Pas de réseau, ou proxy sans l'API derrière lui. */
const NO_ANSWER = [0, 502, 503, 504];

/**
 * Membre connecté et connexion par lien magique.
 *
 * Les points d'entrée du lien magique sont ceux de Spring Security (One-Time Token Login) : ils
 * attendent des paramètres de formulaire, pas du JSON.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly current = signal<Member | null>(null);

  private readonly offline = inject(OfflineService);
  private readonly silent = signal(false);

  readonly member = this.current.asReadonly();
  readonly isLoggedIn = computed(() => this.current() !== null);
  readonly isAdmin = computed(() => this.current()?.role === 'ADMIN');

  /** Le serveur n'a pas répondu : on ne sait pas qui est là. */
  readonly unreachable = this.silent.asReadonly();

  /** Lit la session au démarrage ; une session absente n'est pas une erreur. */
  async restore(): Promise<Member | null> {
    try {
      const member = await firstValueFrom(this.http.get<Member>('/api/me'));
      this.opened(member);
      this.silent.set(false);
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : null;
      if (status !== 401) {
        console.warn('Session illisible', error);
      }
      this.silent.set(status !== null && NO_ANSWER.includes(status));
      this.current.set(null);
    }
    return this.current();
  }

  /** Demande un lien par e-mail ; l'API répond de la même façon pour une adresse inconnue. */
  requestMagicLink(email: string): Promise<unknown> {
    const body = new HttpParams().set('email', email.trim());
    return firstValueFrom(this.http.post('/api/auth/magic-link', body));
  }

  /** Échange le jeton du lien reçu contre une session. */
  async logIn(token: string): Promise<Member> {
    const body = new HttpParams().set('token', token);
    const member = await firstValueFrom(this.http.post<Member>('/api/auth/login', body));
    this.opened(member);
    return member;
  }

  async logOut(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', null));
    } finally {
      this.current.set(null);
      await this.offline.clear();
    }
  }

  /** Instrument et voix que joue le membre connecté. */
  async chooseInstrument(instrument: string | null, pupitre: number | null): Promise<void> {
    this.current.set(
      await firstValueFrom(this.http.put<Member>('/api/me/instrument', { instrument, pupitre })),
    );
  }

  previewInvitation(token: string): Promise<InvitationPreview> {
    return firstValueFrom(
      this.http.get<InvitationPreview>('/api/invitations/preview', { params: { token } }),
    );
  }

  /** Crée le compte de la personne invitée ; elle est connectée aussitôt. */
  async acceptInvitation(token: string, displayName: string): Promise<Member> {
    const member = await firstValueFrom(
      this.http.post<Member>('/api/invitations/accept', { token, displayName: displayName.trim() }),
    );
    this.opened(member);
    return member;
  }

  private opened(member: Member): void {
    this.current.set(member);
    void this.offline.claim(member.id);
  }

  /** Session expirée côté serveur (réponse 401). */
  sessionLost(): void {
    this.current.set(null);
  }
}
