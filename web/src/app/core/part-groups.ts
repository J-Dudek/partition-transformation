import { Part } from './api.models';
import { pupitreLabel } from './labels';

/** Parties d'un même instrument, de la 1re voix à la dernière. */
export interface PartGroup {
  /** Clé de l'instrument ; `null` pour les parties sans instrument reconnu. */
  instrument: string | null;
  name: string;
  parts: Part[];
  /** L'instrument du membre connecté. */
  mine: boolean;
}

const OTHERS = 'Autres parties';

/**
 * Parties d'un morceau regroupées par instrument, dans l'ordre où l'API les donne (des aigus aux
 * percussions, puis par pupitre). `names` : nom de chaque instrument du catalogue ; un instrument
 * inconnu prend le nom de sa partie, sans le numéro du pupitre. `mine` : instrument du membre, qui
 * passe en premier.
 */
export function partGroups(
  parts: readonly Part[],
  names: ReadonlyMap<string, string>,
  mine: string | null = null,
): PartGroup[] {
  const groups = new Map<string | null, PartGroup>();
  for (const part of parts) {
    const instrument = part.instrument;
    const group = groups.get(instrument) ?? {
      instrument,
      name: instrument ? (names.get(instrument) ?? part.label.replace(/\s+\d+$/, '')) : OTHERS,
      parts: [],
      mine: instrument !== null && instrument === mine,
    };
    group.parts.push(part);
    groups.set(instrument, group);
  }
  // les parties sans instrument à la fin, quel que soit leur rang
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.mine) - Number(a.mine) ||
      Number(a.instrument === null) - Number(b.instrument === null),
  );
}

/** « 1re voix », « 2e voix »… ; sans pupitre, le nom de la partie. */
export function voiceLabel(part: Part): string {
  return part.pupitre ? `${pupitreLabel(part.pupitre)} voix` : part.label;
}
