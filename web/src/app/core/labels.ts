import { FilePart, Issue, JobState, JobStatus, Orientation, Role } from './api.models';

export interface StatusLabel {
  text: string;
  /** Variante de `.j6n-badge`. */
  tone: 'info' | 'accent' | 'success' | 'danger' | 'warning';
}

const STATUS: Record<JobStatus, StatusLabel> = {
  PENDING: { text: 'En attente', tone: 'info' },
  RUNNING: { text: 'En traitement', tone: 'accent' },
  SUCCEEDED: { text: 'Prête', tone: 'success' },
  FAILED: { text: 'Échec', tone: 'danger' },
};

export function statusLabel(status: JobStatus, needsReview = false): StatusLabel {
  if (status === 'SUCCEEDED' && needsReview) {
    return { text: 'À vérifier', tone: 'warning' };
  }
  return STATUS[status];
}

const ORIENTATION: Record<Orientation, string> = { portrait: 'vertical', landscape: 'horizontal' };

/** « vertical » ou « horizontal » : les mots des musiciens pour portrait et paysage. */
export function orientationLabel(orientation: Orientation): string {
  return ORIENTATION[orientation];
}

/** Caractères refusés dans un nom de fichier, remplacés comme le fait l'API. */
const FORBIDDEN_IN_FILENAMES = /[\\/:*?"<>|\p{Cc}]/gu;

/** Début du nom des fichiers d'une partie, le même que celui donné par l'API : « Marche - Cor Fa 1 ». */
function partFileStem(title: string, partLabel: string): string {
  return `${title} - ${partLabel}`.replace(FORBIDDEN_IN_FILENAMES, '_').trim();
}

/** Nom du PDF d'une partie : « Marche - Cor Fa 1 (vertical).pdf ». */
export function pdfFileName(title: string, partLabel: string, orientation: Orientation): string {
  return `${partFileStem(title, partLabel)} (${orientationLabel(orientation)}).pdf`;
}

/** Nom du MusicXML d'une partie : « Marche - Cor Fa 1.musicxml ». */
export function musicXmlFileName(title: string, partLabel: string): string {
  return `${partFileStem(title, partLabel)}.musicxml`;
}

/** Durée en noires, comme le contrôle du worker l'écrit : « 4,5 noires », « 1 noire ». */
export function quartersLabel(quarters: number): string {
  const value = String(Math.round(quarters * 1000) / 1000).replace('.', ',');
  return `${value} noire${quarters > 1 ? 's' : ''}`;
}

export function piecesLabel(count: number): string {
  return count > 1 ? `${count} morceaux` : `${count} morceau`;
}

export function pagesLabel(count: number): string {
  return `${count} page${count > 1 ? 's' : ''}`;
}

/** Titre lu sur la partition, sinon saisi au dépôt, sinon nom du fichier. */
export function jobTitle(job: Pick<JobState, 'result' | 'request' | 'originalFilename'>): string {
  return job.result?.metadata.title || job.request.title || job.originalFilename || 'Partition';
}

/** Partie d'un fichier déposé : son libellé, ou son rang tant qu'elle n'est pas reconnue. */
export function filePartLabel(part: FilePart): string {
  return part.label || `Partie ${part.number}`;
}

export function roleLabel(role: Role): string {
  return role === 'ADMIN' ? 'Administrateur' : 'Musicien';
}

/** « 1re », « 2e »… pour les pupitres. */
export function pupitreLabel(pupitre: number | null | undefined): string {
  if (!pupitre) {
    return '';
  }
  return pupitre === 1 ? '1re' : `${pupitre}e`;
}

const DATE = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Paris',
});

export function dateLabel(iso: string | null | undefined): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : DATE.format(date);
}

const DAY = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: 'UTC' });

/** Jour sans heure (`2027-06-21`) : « lundi 21 juin 2027 ». */
export function dayLabel(day: string | null): string {
  return day ? DAY.format(new Date(`${day}T00:00:00Z`)) : '';
}

/** Durée d'un traitement, arrondie à la seconde. */
export function durationLabel(start: string, end: string | null): string {
  if (!end) {
    return '';
  }
  const seconds = Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 1000));
  if (Number.isNaN(seconds)) {
    return '';
  }
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** Erreurs d'abord, puis avertissements, chacun dans l'ordre des mesures. */
export function sortIssues(issues: readonly Issue[]): Issue[] {
  const weight = (issue: Issue) => (issue.severity === 'erreur' ? 0 : 1);
  return [...issues].sort(
    (a, b) =>
      weight(a) - weight(b) ||
      (a.measure ?? Number.MAX_SAFE_INTEGER) - (b.measure ?? Number.MAX_SAFE_INTEGER),
  );
}

/** Mesures signalées, pour les surligner dans l'aperçu. */
export function flaggedMeasures(issues: readonly Issue[]): number[] {
  const measures = issues
    .map((issue) => issue.measure)
    .filter((measure): measure is number => measure !== null);
  return [...new Set(measures)].sort((a, b) => a - b);
}

/** Libellé d'une transposition (`directedName` de music21, ex. « P5 », « M-2 »). */
export function transpositionLabel(interval: string | null): string {
  if (!interval || interval === 'P1') {
    return '';
  }
  const match = /^([PMmAd])(-?)(\d+)$/.exec(interval);
  if (!match) {
    return interval;
  }
  const [, quality, sign, size] = match;
  const qualities: Record<string, string> = {
    P: 'juste',
    M: 'majeure',
    m: 'mineure',
    A: 'augmentée',
    d: 'diminuée',
  };
  const names: Record<string, string> = {
    '1': 'unisson',
    '2': 'seconde',
    '3': 'tierce',
    '4': 'quarte',
    '5': 'quinte',
    '6': 'sixte',
    '7': 'septième',
    '8': 'octave',
  };
  const name = names[size] ?? `${size}ᵉ`;
  const direction = sign ? 'vers le bas' : 'vers le haut';
  return `${name} ${qualities[quality]} ${direction}`;
}
