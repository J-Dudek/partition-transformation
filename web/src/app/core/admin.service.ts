import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Invitation, Member, Role } from './api.models';

@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);

  members(): Promise<Member[]> {
    return firstValueFrom(this.http.get<Member[]>('/api/members'));
  }

  updateMember(id: string, changes: { role?: Role; active?: boolean }): Promise<Member> {
    return firstValueFrom(
      this.http.patch<Member>(`/api/members/${encodeURIComponent(id)}`, changes),
    );
  }

  invitations(): Promise<Invitation[]> {
    return firstValueFrom(this.http.get<Invitation[]>('/api/invitations'));
  }

  invite(email: string, role: Role): Promise<Invitation> {
    return firstValueFrom(
      this.http.post<Invitation>('/api/invitations', { email: email.trim(), role }),
    );
  }

  revoke(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/invitations/${encodeURIComponent(id)}`));
  }
}
