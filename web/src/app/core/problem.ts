import { HttpErrorResponse } from '@angular/common/http';
import { Problem } from './api.models';

export const NETWORK_ERROR = 'Le serveur ne répond pas. Vérifiez la connexion et réessayez.';
export const UNKNOWN_ERROR = 'Une erreur inattendue est survenue. Réessayez dans un instant.';

function asProblem(body: unknown): Problem | null {
  if (body && typeof body === 'object') {
    return body as Problem;
  }
  if (typeof body === 'string') {
    try {
      return asProblem(JSON.parse(body));
    } catch {
      return null;
    }
  }
  return null;
}

/** Message à afficher pour une erreur d'appel à l'API (le `detail` est déjà en français). */
export function errorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return NETWORK_ERROR;
    }
    const detail = asProblem(error.error)?.detail;
    if (detail) {
      return detail;
    }
  }
  return UNKNOWN_ERROR;
}

/** Erreurs de saisie champ par champ (`errors` du problème), ou objet vide. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (error instanceof HttpErrorResponse) {
    return asProblem(error.error)?.errors ?? {};
  }
  return {};
}
