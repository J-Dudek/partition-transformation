import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { InvitationPreview, Member } from './api.models';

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

  readonly member = this.current.asReadonly();
  readonly isLoggedIn = computed(() => this.current() !== null);
  readonly isAdmin = computed(() => this.current()?.role === 'ADMIN');

  /** Lit la session au démarrage ; une session absente n'est pas une erreur. */
  async restore(): Promise<Member | null> {
    try {
      const member = await firstValueFrom(this.http.get<Member>('/api/me'));
      this.current.set(member);
    } catch (error) {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        console.warn('Session illisible', error);
      }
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
    this.current.set(member);
    return member;
  }

  async logOut(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', null));
    } finally {
      this.current.set(null);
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
    this.current.set(member);
    return member;
  }

  /** Session expirée côté serveur (réponse 401). */
  sessionLost(): void {
    this.current.set(null);
  }
}
