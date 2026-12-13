import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';

/** Appels pour lesquels un 401 est une réponse attendue, pas une session perdue. */
const AUTH_CALLS = ['/api/me', '/api/auth/', '/api/invitations/preview', '/api/invitations/accept'];

/** Session expirée en cours d'utilisation : retour à la page de connexion. */
export const sessionInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return next(request).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        !AUTH_CALLS.some((path) => request.url.startsWith(path))
      ) {
        auth.sessionLost();
        void router.navigate(['/connexion'], {
          queryParams: { retour: router.url, expire: 1 },
        });
      }
      return throwError(() => error);
    }),
  );
};
