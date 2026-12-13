import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { EngravingRules } from './api.models';

/** Règles de mise en page du worker, servies par l'API (sans compte, pour les essais aussi). */
@Injectable({ providedIn: 'root' })
export class EngravingRulesService {
  private readonly http = inject(HttpClient);
  private rules: Promise<EngravingRules> | null = null;

  /** Chargées une fois : elles ne changent qu'avec une nouvelle version du worker. */
  get(): Promise<EngravingRules> {
    this.rules ??= firstValueFrom(this.http.get<EngravingRules>('/api/engraving')).catch(
      (error: unknown) => {
        this.rules = null; // nouvel essai au prochain appel
        throw error;
      },
    );
    return this.rules;
  }
}
