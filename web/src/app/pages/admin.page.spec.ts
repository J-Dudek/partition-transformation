import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ADMIN, MUSICIAN } from '../../testing/fixtures';
import { AdminService } from '../core/admin.service';
import { AuthService } from '../core/auth.service';
import { AdminPage } from './admin.page';

describe('AdminPage', () => {
  const admin = {
    members: vi.fn(),
    invitations: vi.fn(),
    invite: vi.fn(),
    revoke: vi.fn(),
    updateMember: vi.fn(),
  };

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: AuthService, useValue: { member: signal(ADMIN) } },
      ],
    });
    const fixture = TestBed.createComponent(AdminPage);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    admin.members.mockReset().mockResolvedValue([ADMIN, MUSICIAN]);
    admin.invitations.mockReset().mockResolvedValue([]);
    admin.invite.mockReset();
    admin.updateMember.mockReset();
    admin.revoke.mockReset().mockResolvedValue(null);
  });

  it('liste les membres et protège son propre compte', async () => {
    const { element } = await open();
    expect(element.textContent).toContain('Léa');
    const ownRole = element.querySelector<HTMLSelectElement>(`#role-${ADMIN.id}`)!;
    expect(ownRole.disabled).toBe(true);
    expect(element.querySelector<HTMLSelectElement>(`#role-${MUSICIAN.id}`)!.disabled).toBe(false);
  });

  it('invite une adresse et l’ajoute aux invitations en attente', async () => {
    admin.invite.mockResolvedValue({
      id: 'inv-1',
      email: 'paul@fanfare.test',
      role: 'MUSICIAN',
      createdAt: '2026-12-11T20:00:00Z',
      expiresAt: '2026-12-18T20:00:00Z',
    });
    const { fixture, element } = await open();
    const email = element.querySelector<HTMLInputElement>('#invite-email')!;
    email.value = 'paul@fanfare.test';
    email.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(admin.invite).toHaveBeenCalledWith('paul@fanfare.test', 'MUSICIAN');
    expect(element.textContent).toContain('Invitation envoyée à paul@fanfare.test.');
    expect(element.querySelector('table caption')?.textContent).toContain('Invitations en attente');
  });

  it("affiche le refus de l'API (SMTP en panne…)", async () => {
    admin.invite.mockRejectedValue(
      new HttpErrorResponse({ status: 502, error: { detail: "L'e-mail n'a pas pu être envoyé." } }),
    );
    const { fixture, element } = await open();
    const email = element.querySelector<HTMLInputElement>('#invite-email')!;
    email.value = 'paul@fanfare.test';
    email.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(element.textContent).toContain("L'e-mail n'a pas pu être envoyé.");
  });

  it('désactive un membre', async () => {
    admin.updateMember.mockResolvedValue({ ...MUSICIAN, active: false });
    const { fixture, element } = await open();
    const toggles = element.querySelectorAll<HTMLInputElement>('input[role=switch]');
    toggles[1].click();
    await fixture.whenStable();
    expect(admin.updateMember).toHaveBeenCalledWith(MUSICIAN.id, { active: false });
    expect(element.querySelector('tr.inactive')).not.toBeNull();
  });
});
