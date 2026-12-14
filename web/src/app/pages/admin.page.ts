import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Invitation, Member, Role } from '../core/api.models';
import { AdminService } from '../core/admin.service';
import { ASSOCIATION } from '../core/association';
import { AuthService } from '../core/auth.service';
import { dateLabel, roleLabel } from '../core/labels';
import { errorMessage, fieldErrors } from '../core/problem';
import { ConfirmButton } from '../shared/confirm-button';

/** Administration : invitations par e-mail et gestion des membres. */
@Component({
  selector: 'app-admin-page',
  imports: [ConfirmButton, FormsModule],
  template: `
    <section class="j6n-container j6n-stack j6n-gap-6">
      <header class="j6n-stack j6n-gap-2">
        <p class="j6n-eyebrow">Administration</p>
        <h1>Membres et invitations</h1>
      </header>

      @if (error()) {
        <div class="j6n-alert j6n-alert--danger" role="alert">
          <div class="j6n-alert__body">{{ error() }}</div>
        </div>
      }
      @if (notice()) {
        <div class="j6n-alert j6n-alert--success" role="status">
          <div class="j6n-alert__body">{{ notice() }}</div>
        </div>
      }

      <section class="j6n-card j6n-stack j6n-gap-4" aria-labelledby="invite-title">
        <h2 id="invite-title" class="j6n-card__title">Inviter un musicien</h2>
        <p class="j6n-muted">
          La personne reçoit un lien valable 7 jours pour créer son compte. Sans invitation,
          personne ne peut s'inscrire.
        </p>
        <form class="invite-form" (ngSubmit)="invite()" #form="ngForm">
          <div class="j6n-field">
            <label class="j6n-label" for="invite-email">Adresse e-mail</label>
            <input
              id="invite-email"
              name="email"
              type="email"
              class="j6n-input"
              required
              email
              [(ngModel)]="email"
            />
            @if (errors()['email']; as message) {
              <p class="j6n-hint j6n-hint--danger">{{ message }}</p>
            }
          </div>
          <div class="j6n-field">
            <label class="j6n-label" for="invite-role">Rôle</label>
            <select id="invite-role" name="role" class="j6n-select" [(ngModel)]="role">
              <option value="MUSICIAN">Musicien</option>
              <option value="ADMIN">Administrateur</option>
            </select>
          </div>
          <button
            type="submit"
            class="j6n-btn"
            [class.is-loading]="inviting()"
            [disabled]="form.invalid || inviting()"
          >
            Envoyer l'invitation
          </button>
        </form>

        @if (invitations().length) {
          <div class="j6n-table-wrap stack-table">
            <table class="j6n-table">
              <caption>
                Invitations en attente
              </caption>
              <thead>
                <tr>
                  <th scope="col">Adresse</th>
                  <th scope="col">Rôle</th>
                  <th scope="col">Expire</th>
                  <th scope="col"><span class="j6n-sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (invitation of invitations(); track invitation.id) {
                  <tr>
                    <td class="is-title">{{ invitation.email }}</td>
                    <td data-label="Rôle">{{ role$(invitation.role) }}</td>
                    <td data-label="Expire">{{ date(invitation.expiresAt) }}</td>
                    <td class="is-title">
                      <button
                        type="button"
                        class="j6n-btn j6n-btn--ghost j6n-btn--sm"
                        (click)="revoke(invitation)"
                      >
                        Retirer
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="j6n-stack j6n-gap-4" aria-labelledby="members-title">
        <h2 id="members-title">Membres</h2>
        <p class="j6n-muted">
          Supprimer un compte prévient la personne par e-mail ; ses dépôts, ses parties publiées et
          ses invitations passent à votre nom.
        </p>
        <div class="j6n-table-wrap stack-table">
          <table class="j6n-table">
            <caption class="j6n-sr-only">
              Membres de
              {{
                association
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col">Nom</th>
                <th scope="col">Rôle</th>
                <th scope="col">Dernière connexion</th>
                <th scope="col">Accès</th>
                <th scope="col"><span class="j6n-sr-only">Suppression</span></th>
              </tr>
            </thead>
            <tbody>
              @for (member of members(); track member.id) {
                <tr [class.inactive]="!member.active">
                  <td class="is-title">
                    {{ member.displayName }}
                    <div class="j6n-muted">{{ member.email }}</div>
                  </td>
                  <td class="is-wide" data-label="Rôle">
                    <label class="j6n-sr-only" [for]="'role-' + member.id"
                      >Rôle de {{ member.displayName }}</label
                    >
                    <select
                      class="j6n-select"
                      [id]="'role-' + member.id"
                      [disabled]="member.id === me()?.id"
                      [ngModel]="member.role"
                      (ngModelChange)="update(member, { role: $event })"
                    >
                      <option value="MUSICIAN">Musicien</option>
                      <option value="ADMIN">Administrateur</option>
                    </select>
                  </td>
                  <td data-label="Dernière connexion">
                    {{ date(member.lastLoginAt) || 'jamais' }}
                  </td>
                  <td data-label="Accès">
                    <label class="j6n-toggle">
                      <input
                        type="checkbox"
                        role="switch"
                        [disabled]="member.id === me()?.id"
                        [checked]="member.active"
                        (change)="update(member, { active: !member.active })"
                      />
                      <span class="j6n-toggle__track" aria-hidden="true"></span>
                      <span class="j6n-sr-only">Accès de {{ member.displayName }}</span>
                    </label>
                  </td>
                  <td class="actions">
                    @if (member.id !== me()?.id) {
                      <app-confirm-button
                        label="Supprimer"
                        confirmLabel="Supprimer le compte"
                        (confirmed)="remove(member)"
                      />
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </section>
  `,
  styles: `
    .invite-form {
      display: grid;
      gap: var(--j6n-space-3, 0.75rem);
      grid-template-columns: minmax(14rem, 2fr) minmax(10rem, 1fr) auto;
      align-items: end;
    }
    @media (max-width: 40rem) {
      .invite-form {
        grid-template-columns: 1fr;
      }
    }
    .inactive {
      opacity: 0.6;
    }
    .actions {
      text-align: end;
    }
    .j6n-select {
      min-width: 11rem;
    }
    @media (max-width: 40rem) {
      .j6n-select {
        width: 100%;
      }
    }
  `,
})
export class AdminPage implements OnInit {
  protected readonly association = ASSOCIATION;
  private readonly admin = inject(AdminService);
  protected readonly me = inject(AuthService).member;

  protected readonly members = signal<Member[]>([]);
  protected readonly invitations = signal<Invitation[]>([]);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly errors = signal<Record<string, string>>({});
  protected readonly inviting = signal(false);
  protected email = '';
  protected role: Role = 'MUSICIAN';
  protected readonly date = dateLabel;
  protected readonly role$ = roleLabel;

  ngOnInit(): void {
    void this.load();
  }

  protected async invite(): Promise<void> {
    this.inviting.set(true);
    this.error.set('');
    this.notice.set('');
    this.errors.set({});
    try {
      const invitation = await this.admin.invite(this.email, this.role);
      this.notice.set(`Invitation envoyée à ${invitation.email}.`);
      this.email = '';
      this.invitations.update((list) => [invitation, ...list]);
    } catch (error) {
      this.error.set(errorMessage(error));
      this.errors.set(fieldErrors(error));
    } finally {
      this.inviting.set(false);
    }
  }

  protected async revoke(invitation: Invitation): Promise<void> {
    try {
      await this.admin.revoke(invitation.id);
      this.invitations.update((list) => list.filter((item) => item.id !== invitation.id));
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  protected async update(member: Member, changes: { role?: Role; active?: boolean }) {
    this.error.set('');
    try {
      const updated = await this.admin.updateMember(member.id, changes);
      this.members.update((list) => list.map((item) => (item.id === updated.id ? updated : item)));
    } catch (error) {
      this.error.set(errorMessage(error));
      await this.load(); // remet l'affichage en accord avec le serveur
    }
  }

  protected async remove(member: Member): Promise<void> {
    this.error.set('');
    this.notice.set('');
    try {
      await this.admin.deleteMember(member.id);
      this.members.update((list) => list.filter((item) => item.id !== member.id));
      this.notice.set(`Le compte de ${member.displayName} est supprimé ; un e-mail l’en prévient.`);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  private async load(): Promise<void> {
    try {
      const [members, invitations] = await Promise.all([
        this.admin.members(),
        this.admin.invitations(),
      ]);
      this.members.set(members);
      this.invitations.set(invitations);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}
