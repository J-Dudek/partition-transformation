import { HttpParams, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ADMIN, MUSICIAN } from '../../testing/fixtures';
import { AuthService } from './auth.service';
import { KEPT_KEY, OfflineService } from './offline.service';

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem(KEPT_KEY);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('retrouve la session au démarrage', async () => {
    const restored = auth.restore();
    http.expectOne('/api/me').flush(ADMIN);
    expect(await restored).toEqual(ADMIN);
    expect(auth.isLoggedIn()).toBe(true);
    expect(auth.isAdmin()).toBe(true);
  });

  it('sans session, personne n’est connecté (pas d’erreur)', async () => {
    const restored = auth.restore();
    http.expectOne('/api/me').flush({ detail: 'Connectez-vous' }, { status: 401, statusText: '' });
    expect(await restored).toBeNull();
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('distingue un serveur muet d’une session absente', async () => {
    const answers = [
      { status: 0, unreachable: true },
      { status: 504, unreachable: true },
      { status: 500, unreachable: false },
      { status: 401, unreachable: false },
    ];
    for (const { status, unreachable } of answers) {
      const restored = auth.restore();
      const request = http.expectOne('/api/me');
      if (status) {
        request.flush(null, { status, statusText: '' });
      } else {
        request.error(new ProgressEvent('error'));
      }
      await restored;
      expect(auth.unreachable()).toBe(unreachable);
    }
  });

  it('efface les partitions gardées à la déconnexion, pas quand la session expire', async () => {
    const offline = TestBed.inject(OfflineService);
    const clear = vi.spyOn(offline, 'clear');
    const claim = vi.spyOn(offline, 'claim');
    const login = auth.logIn('t');
    http.expectOne('/api/auth/login').flush(MUSICIAN);
    await login;
    expect(claim).toHaveBeenCalledWith(MUSICIAN.id);

    auth.sessionLost();
    expect(clear).not.toHaveBeenCalled();
    const logout = auth.logOut();
    http.expectOne('/api/auth/logout').flush(null);
    await logout;
    expect(clear).toHaveBeenCalled();
  });

  it('demande le lien magique en paramètre de formulaire', async () => {
    const sent = auth.requestMagicLink('  lea@fanfare.test ');
    const request = http.expectOne('/api/auth/magic-link');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBeInstanceOf(HttpParams);
    expect((request.request.body as HttpParams).get('email')).toBe('lea@fanfare.test');
    request.flush(null, { status: 202, statusText: 'Accepted' });
    await sent;
  });

  it('ouvre la session avec le jeton du lien', async () => {
    const login = auth.logIn('jeton-secret');
    const request = http.expectOne('/api/auth/login');
    expect((request.request.body as HttpParams).get('token')).toBe('jeton-secret');
    request.flush(MUSICIAN);
    expect(await login).toEqual(MUSICIAN);
    expect(auth.member()).toEqual(MUSICIAN);
    expect(auth.isAdmin()).toBe(false);
  });

  it('un lien expiré ne connecte personne', async () => {
    const login = auth.logIn('perime');
    http
      .expectOne('/api/auth/login')
      .flush({ detail: 'Lien expiré' }, { status: 401, statusText: '' });
    await expect(login).rejects.toBeTruthy();
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('se déconnecte même si le serveur ne répond pas', async () => {
    const login = auth.logIn('t');
    http.expectOne('/api/auth/login').flush(MUSICIAN);
    await login;

    const logout = auth.logOut();
    http.expectOne('/api/auth/logout').error(new ProgressEvent('error'));
    await expect(logout).rejects.toBeTruthy();
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('crée le compte depuis une invitation', async () => {
    const preview = auth.previewInvitation('inv');
    http.expectOne('/api/invitations/preview?token=inv').flush({ email: 'paul@fanfare.test' });
    expect((await preview).email).toBe('paul@fanfare.test');

    const accepted = auth.acceptInvitation('inv', '  Paul ');
    const request = http.expectOne('/api/invitations/accept');
    expect(request.request.body).toEqual({ token: 'inv', displayName: 'Paul' });
    request.flush({ ...MUSICIAN, displayName: 'Paul' });
    await accepted;
    expect(auth.member()?.displayName).toBe('Paul');
  });

  it('oublie le membre quand la session est perdue', async () => {
    const login = auth.logIn('t');
    http.expectOne('/api/auth/login').flush(MUSICIAN);
    await login;
    auth.sessionLost();
    expect(auth.member()).toBeNull();
  });

  it('enregistre l’instrument du membre', async () => {
    const chosen = auth.chooseInstrument('cor-fa', 2);
    const request = http.expectOne('/api/me/instrument');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ instrument: 'cor-fa', pupitre: 2 });
    request.flush({ ...MUSICIAN, instrument: 'cor-fa', pupitre: 2 });
    await chosen;
    expect(auth.member()?.instrument).toBe('cor-fa');
  });
});
