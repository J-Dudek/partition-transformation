import { Keepable } from '../app/core/offline.service';

export function keepable(id: string, title = 'Marche'): Keepable {
  return {
    id,
    title,
    label: 'Trompette Sib 2',
    files: [
      { orientation: 'portrait', url: `/${id}/portrait`, fileName: `${title} (vertical).pdf` },
      { orientation: 'landscape', url: `/${id}/landscape`, fileName: `${title} (horizontal).pdf` },
    ],
  };
}

/** Un seul cache de fichiers, en mémoire : ce qu'utilise le site de l'API Cache du navigateur. */
export class MemoryCaches {
  private readonly files = new Map<string, Response>();

  async open(): Promise<Pick<Cache, 'match' | 'put' | 'delete'>> {
    return {
      match: async (url) => this.files.get(String(url))?.clone(),
      put: async (url, response) => void this.files.set(String(url), response),
      delete: async (url) => this.files.delete(String(url)),
    };
  }

  async delete(): Promise<boolean> {
    this.files.clear();
    return true;
  }

  urls(): string[] {
    return [...this.files.keys()];
  }

  async text(url: string): Promise<string | undefined> {
    return this.files.get(url)?.clone().text();
  }
}
