import { HttpErrorResponse } from '@angular/common/http';
import { errorMessage, fieldErrors, NETWORK_ERROR, UNKNOWN_ERROR } from './problem';

describe('errorMessage', () => {
  it('reprend le détail en français du problème RFC 9457', () => {
    const error = new HttpErrorResponse({
      status: 409,
      error: { status: 409, detail: 'Cette partie est déjà publiée.' },
    });
    expect(errorMessage(error)).toBe('Cette partie est déjà publiée.');
  });

  it('lit un problème reçu sous forme de texte', () => {
    const error = new HttpErrorResponse({
      status: 404,
      error: JSON.stringify({ detail: 'Partie introuvable.' }),
    });
    expect(errorMessage(error)).toBe('Partie introuvable.');
  });

  it('signale un serveur injoignable', () => {
    expect(errorMessage(new HttpErrorResponse({ status: 0 }))).toBe(NETWORK_ERROR);
  });

  it('a un message par défaut pour le reste', () => {
    expect(errorMessage(new HttpErrorResponse({ status: 500, error: '<html>' }))).toBe(
      UNKNOWN_ERROR,
    );
    expect(errorMessage(new Error('boum'))).toBe(UNKNOWN_ERROR);
  });
});

describe('fieldErrors', () => {
  it('renvoie les erreurs champ par champ', () => {
    const error = new HttpErrorResponse({
      status: 400,
      error: { detail: 'Saisie invalide.', errors: { pupitre: 'doit être entre 1 et 9' } },
    });
    expect(fieldErrors(error)).toEqual({ pupitre: 'doit être entre 1 et 9' });
  });

  it('renvoie un objet vide sans erreurs de champ', () => {
    expect(fieldErrors(new HttpErrorResponse({ status: 400 }))).toEqual({});
    expect(fieldErrors('texte')).toEqual({});
  });
});
