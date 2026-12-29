import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Pages réservées aux membres connectés : sinon, page de connexion avec retour prévu ou, sans
 * réponse du serveur, partitions gardées sur l'appareil.
 */
export const memberGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isLoggedIn()) {
    return true;
  }
  if (auth.unreachable()) {
    return inject(Router).createUrlTree(['/hors-ligne']);
  }
  return inject(Router).createUrlTree(['/connexion'], { queryParams: { retour: state.url } });
};

/** Pages d'administration. */
export const adminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (auth.isAdmin()) {
    return true;
  }
  return inject(Router).createUrlTree([auth.isLoggedIn() ? '/catalogue' : '/connexion']);
};

/** La page de connexion n'a pas de sens pour un membre déjà connecté (sauf lien à consommer). */
export const guestGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  if (!auth.isLoggedIn() || route.queryParamMap.has('token')) {
    return true;
  }
  return inject(Router).createUrlTree(['/catalogue']);
};

/** Retour après connexion : seulement un chemin interne, jamais une adresse externe. */
export function safeReturnUrl(value: string | null | undefined): string {
  if (
    value &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.startsWith('/connexion')
  ) {
    return value;
  }
  return '/catalogue';
}
