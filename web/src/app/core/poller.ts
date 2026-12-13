import { DestroyRef, inject, InjectionToken } from '@angular/core';

/** Intervalle de rafraîchissement tant qu'un traitement est en cours. */
export const POLL_MS = 3000;

/** Intervalle effectif (réduit dans les tests). */
export const POLL_INTERVAL = new InjectionToken<number>('POLL_INTERVAL', {
  providedIn: 'root',
  factory: () => POLL_MS,
});

/**
 * Relance `tick` toutes les `intervalMs` tant qu'il renvoie `true`, jusqu'à la destruction du
 * composant. Un seul appel à la fois : le suivant part après la fin du précédent.
 */
export function createPoller(tick: () => Promise<boolean>, intervalMs = inject(POLL_INTERVAL)) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const stop = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  inject(DestroyRef).onDestroy(() => {
    stopped = true;
    stop();
  });

  return {
    /** (Re)programme le prochain appel. */
    schedule(): void {
      stop();
      if (stopped) {
        return;
      }
      timer = setTimeout(async () => {
        timer = null;
        // une panne passagère ne doit pas arrêter le suivi : on réessaie au prochain intervalle
        const again = await tick().catch(() => true);
        if (again) {
          this.schedule();
        }
      }, intervalMs);
    },
    stop,
  };
}
