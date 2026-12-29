import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  convertToParamMap,
  provideRouter,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { adminGuard, guestGuard, memberGuard, safeReturnUrl } from './auth.guard';
import { AuthService } from './auth.service';

describe('safeReturnUrl', () => {
  it('garde un chemin interne', () => {
    expect(safeReturnUrl('/depots/abc?x=1')).toBe('/depots/abc?x=1');
  });

  it('refuse les adresses externes et la page de connexion', () => {
    expect(safeReturnUrl('https://ailleurs.example')).toBe('/catalogue');
    expect(safeReturnUrl('//ailleurs.example')).toBe('/catalogue');
    expect(safeReturnUrl('/connexion?token=x')).toBe('/catalogue');
    expect(safeReturnUrl(null)).toBe('/catalogue');
  });
});

describe('gardes', () => {
  const loggedIn = signal(false);
  const admin = signal(false);
  const unreachable = signal(false);

  function run(
    guard: typeof memberGuard,
    url = '/depots',
    query: Record<string, string> = {},
  ): boolean | UrlTree {
    const route = { queryParamMap: convertToParamMap(query) } as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(
      () => guard(route, { url } as RouterStateSnapshot) as boolean | UrlTree,
    );
  }

  function serialize(result: boolean | UrlTree): string | boolean {
    return result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : result;
  }

  beforeEach(() => {
    loggedIn.set(false);
    admin.set(false);
    unreachable.set(false);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isLoggedIn: loggedIn, isAdmin: admin, unreachable } },
      ],
    });
  });

  it('renvoie un visiteur vers la connexion, avec la page demandée en retour', () => {
    expect(serialize(run(memberGuard, '/depots/1'))).toBe('/connexion?retour=%2Fdepots%2F1');
  });

  it('mène aux partitions gardées quand le serveur ne répond pas', () => {
    unreachable.set(true);
    expect(serialize(run(memberGuard, '/catalogue'))).toBe('/hors-ligne');
  });

  it('laisse passer un membre', () => {
    loggedIn.set(true);
    expect(run(memberGuard)).toBe(true);
  });

  it("réserve l'administration aux administrateurs", () => {
    loggedIn.set(true);
    expect(serialize(run(adminGuard))).toBe('/catalogue');
    admin.set(true);
    expect(run(adminGuard)).toBe(true);
    loggedIn.set(false);
    admin.set(false);
    expect(serialize(run(adminGuard))).toBe('/connexion');
  });

  it('évite la page de connexion à un membre déjà connecté, sauf lien à consommer', () => {
    expect(run(guestGuard)).toBe(true);
    loggedIn.set(true);
    expect(serialize(run(guestGuard))).toBe('/catalogue');
    expect(run(guestGuard, '/connexion', { token: 'x' })).toBe(true);
  });
});
