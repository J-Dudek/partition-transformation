import { effect, signal, untracked, WritableSignal } from '@angular/core';
import { JobState } from './api.models';
import { isActive } from './jobs.service';
import { createPoller } from './poller';
import { errorMessage } from './problem';

/** Traitement affiché par une page, rafraîchi tant qu'il est en cours. */
export interface TrackedJob<T extends JobState> {
  readonly job: WritableSignal<T | null>;
  /** Échec du chargement, ou d'une action de la page sur le traitement. */
  readonly error: WritableSignal<string>;
  /** Affiche l'état rendu par une action (regravure demandée) et reprend le suivi. */
  follow(job: T): void;
}

/**
 * Charge le traitement désigné par `key`, puis le rafraîchit tant qu'il est en cours. Quand `key`
 * change (une autre partie du même fichier s'ouvre dans la même page), tout repart de zéro : une
 * réponse arrivée pour la partie précédente est ignorée. À appeler dans un contexte d'injection.
 */
export function trackJob<K, T extends JobState>(
  key: () => K,
  load: (key: K) => Promise<T>,
): TrackedJob<T> {
  const job = signal<T | null>(null);
  const error = signal('');
  let opened: { key: K } | null = null;

  /** @returns vrai tant que le traitement est en cours */
  const refresh = async (): Promise<boolean> => {
    const followed = opened;
    if (followed === null) {
      return false;
    }
    try {
      const loaded = await load(followed.key);
      if (followed !== opened) {
        return false;
      }
      job.set(loaded);
      error.set('');
      return isActive(loaded);
    } catch (failure) {
      if (followed === opened) {
        error.set(errorMessage(failure));
      }
      return false;
    }
  };
  const poller = createPoller(refresh);

  effect(() => {
    const current = { key: key() };
    untracked(() => {
      opened = current;
      poller.stop();
      job.set(null);
      error.set('');
      void refresh().then((again) => again && poller.schedule());
    });
  });

  return {
    job,
    error,
    follow(state: T): void {
      job.set(state);
      poller.schedule();
    },
  };
}
