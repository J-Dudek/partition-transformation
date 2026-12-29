import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Instrument, Orientation, Piece, PieceSummary } from './api.models';

@Injectable({ providedIn: 'root' })
export class CatalogueService {
  private readonly http = inject(HttpClient);
  private instruments: Promise<Instrument[]> | null = null;

  search(query: string): Promise<PieceSummary[]> {
    const q = query.trim();
    const params = q ? new HttpParams().set('q', q) : undefined;
    return firstValueFrom(this.http.get<PieceSummary[]>('/api/pieces', { params }));
  }

  piece(id: string): Promise<Piece> {
    return firstValueFrom(this.http.get<Piece>(`/api/pieces/${encodeURIComponent(id)}`));
  }

  /** Archive ZIP des PDF d'un morceau dans un sens : toutes ses parties, ou celles d'un instrument. */
  pieceArchiveUrl(id: string, orientation: Orientation, instrument?: string): string {
    const params = new URLSearchParams({ orientation, ...(instrument && { instrument }) });
    return `/api/pieces/${encodeURIComponent(id)}/archive?${params}`;
  }

  partPdfUrl(id: string, orientation: Orientation): string {
    return `/api/parts/${encodeURIComponent(id)}/pdf?orientation=${orientation}`;
  }

  partMusicXmlUrl(id: string): string {
    return `/api/parts/${encodeURIComponent(id)}/musicxml`;
  }

  partMusicXml(id: string): Promise<string> {
    return firstValueFrom(this.http.get(this.partMusicXmlUrl(id), { responseType: 'text' }));
  }

  deletePart(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/parts/${encodeURIComponent(id)}`));
  }

  /** Catalogue des instruments, lu une fois (il ne change qu'avec une nouvelle version). */
  allInstruments(): Promise<Instrument[]> {
    this.instruments ??= firstValueFrom(this.http.get<Instrument[]>('/api/instruments')).catch(
      (error: unknown) => {
        this.instruments = null;
        throw error;
      },
    );
    return this.instruments;
  }
}
