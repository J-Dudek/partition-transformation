import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { Orientation } from './api.models';

/** Cache des PDF gardés, que sert public/sw.js sans réseau : garder le même nom. */
const CACHE = 'partitions-gardees';
/** Liste de ce qui est gardé, dans le stockage local du navigateur. */
export const KEPT_KEY = 'partitions-gardees';

export interface KeptFile {
  orientation: Orientation;
  url: string;
  fileName: string;
}

/** Partie ou programme à garder sur l'appareil, dans les deux sens de page. */
export interface Keepable {
  /** Le même pour la même partie, ou pour le même programme et le même instrument. */
  id: string;
  title: string;
  label: string;
  files: KeptFile[];
}

export interface Kept extends Keepable {
  /** Dernière copie faite depuis le serveur. */
  keptAt: string;
}

interface Stored {
  /** Membre qui a gardé ces partitions. */
  owner: string | null;
  items: Kept[];
}

/** Stockage de fichiers du navigateur ; absent là où il ne sait pas travailler hors ligne. */
export const FILE_CACHES = new InjectionToken<CacheStorage | null>('FILE_CACHES', {
  providedIn: 'root',
  factory: () =>
    typeof caches !== 'undefined' && 'serviceWorker' in navigator ? globalThis.caches : null,
});

/**
 * Partitions gardées sur l'appareil, pour les lire sans réseau. Elles appartiennent à un membre :
 * effacées quand il se déconnecte ou qu'un autre se connecte, gardées si sa session expire.
 */
@Injectable({ providedIn: 'root' })
export class OfflineService {
  private readonly caches = inject(FILE_CACHES);
  private readonly view = inject(DOCUMENT).defaultView;
  private readonly stored = signal<Stored>(this.read());

  readonly supported = this.caches !== null;
  readonly items = computed(() => this.stored().items);

  isKept(id: string): boolean {
    return this.items().some((item) => item.id === id);
  }

  /** Copie les PDF sur l'appareil ; tout ou rien. */
  async keep(item: Keepable): Promise<void> {
    await this.copy(item.files);
    const kept = { ...item, keptAt: new Date().toISOString() };
    this.write({
      ...this.stored(),
      items: [...this.items().filter(({ id }) => id !== item.id), kept].sort((a, b) =>
        a.title.localeCompare(b.title, 'fr'),
      ),
    });
    // demande au navigateur de ne pas effacer ces copies s'il manque de place
    await this.view?.navigator.storage?.persist?.().catch(() => false);
  }

  async remove(id: string): Promise<void> {
    const removed = this.items().filter((item) => item.id === id);
    this.write({ ...this.stored(), items: this.items().filter((item) => item.id !== id) });
    const cache = await this.caches?.open(CACHE);
    await Promise.all(
      removed.flatMap(({ files }) => files.map(({ url }) => cache?.delete(url, IGNORE_VARY))),
    );
  }

  /** Reprend du serveur la dernière version de chaque partition ; sans réponse, l'ancienne reste. */
  async refresh(): Promise<void> {
    for (const { id, files } of this.items()) {
      try {
        await this.copy(files);
        this.write({
          ...this.stored(),
          items: this.items().map((item) =>
            item.id === id ? { ...item, keptAt: new Date().toISOString() } : item,
          ),
        });
      } catch {
        // partie retirée ou réseau perdu : la copie de l'appareil reste lisible
      }
    }
  }

  /** Membre connecté : les partitions gardées par un autre sur cet appareil sont effacées. */
  async claim(member: string): Promise<void> {
    const { owner } = this.stored();
    if (owner === member) {
      return;
    }
    if (owner) {
      await this.clear();
    }
    this.write({ owner: member, items: this.items() });
  }

  async clear(): Promise<void> {
    this.write({ owner: null, items: [] });
    await this.caches?.delete(CACHE);
  }

  /** Télécharge tous les fichiers avant d'en garder un seul. */
  private async copy(files: KeptFile[]): Promise<void> {
    if (!this.caches) {
      throw new Error('Ce navigateur ne garde pas de fichiers hors ligne.');
    }
    const responses = await Promise.all(files.map(({ url }) => download(url)));
    const cache = await this.caches.open(CACHE);
    await Promise.all(files.map(({ url }, index) => cache.put(url, responses[index])));
  }

  private read(): Stored {
    try {
      const saved = JSON.parse(this.view?.localStorage.getItem(KEPT_KEY) ?? 'null');
      if (Array.isArray(saved?.items)) {
        return saved;
      }
    } catch {
      // stockage refusé ou illisible : rien de gardé
    }
    return { owner: null, items: [] };
  }

  private write(stored: Stored): void {
    this.stored.set(stored);
    try {
      this.view?.localStorage.setItem(KEPT_KEY, JSON.stringify(stored));
    } catch {
      // stockage refusé (navigation privée) : la liste ne vaut que pour cette visite
    }
  }
}

const IGNORE_VARY = { ignoreVary: true };

/** PDF du serveur, jamais la copie gardée (public/sw.js laisse passer « no-store »). */
async function download(url: string): Promise<Response> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`PDF indisponible (${response.status})`);
  }
  return response;
}
