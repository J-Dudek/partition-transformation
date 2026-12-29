import { HttpParams, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ADMIN, MUSICIAN } from '../../testing/fixtures';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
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
