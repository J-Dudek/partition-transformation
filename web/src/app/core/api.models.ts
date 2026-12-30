/**
 * Contrat de l'API Spring Boot (voir api/README.md). Les dates sont des chaînes ISO 8601.
 */

export type Role = 'ADMIN' | 'MUSICIAN';

export interface Member {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  active: boolean;
  lastLoginAt: string | null;
  /** Clé de l'instrument que joue le membre, s'il l'a indiqué. */
  instrument: string | null;
  /** Sa voix dans cet instrument. */
  pupitre: number | null;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  createdAt: string;
  expiresAt: string;
}

export interface InvitationPreview {
  email: string;
}

/** Instrument du catalogue partagé avec le worker (`contracts/instruments.json`). */
export interface Instrument {
  key: string;
  name: string;
  tonality: string;
  transposable: boolean;
}

export type JobStatus = 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';

export interface JobRequest {
  title: string | null;
  composer: string | null;
  arranger: string | null;
  instrument: string | null;
  pupitre: number | null;
  targetInstrument: string | null;
  octaveShift: number;
}

export type IssueSeverity = 'avertissement' | 'erreur';

export interface Issue {
  severity: IssueSeverity;
  code: string;
  message: string;
  measure: number | null;
  part: string | null;
}

/** Sens de la page A5. Chaque partie est gravée dans les deux : le musicien choisit le sien. */
export type Orientation = 'portrait' | 'landscape';

export const ORIENTATIONS: readonly Orientation[] = ['portrait', 'landscape'];

/**
 * Réglages de mise en page d'un sens de page, laissés au musicien ; `null` = automatique.
 * Mêmes champs que `LayoutSettings` dans worker/pipeline/layout.py.
 */
export interface LayoutSettings {
  /** Hauteur de portée imposée ; sinon la plus grande qui ne coûte pas de page. */
  staffHeightMm: number | null;
  /** Espace entre deux lignes de musique, en demi-interlignes. */
  systemSpacing: number | null;
  /** Mesures par ligne ; sinon coupures automatiques. */
  measuresPerSystem: number | null;
  /** Tout sur une seule page : taille, espacements et coupures calculés, autres réglages ignorés. */
  singlePage: boolean;
}

export const AUTOMATIC_LAYOUT: LayoutSettings = {
  staffHeightMm: null,
  systemSpacing: null,
  measuresPerSystem: null,
  singlePage: false,
};

/** Partie gravée dans un sens de page. */
export interface Engraving {
  pageCount: number;
  staffHeightMm: number;
  /** Réglages demandés ; absents pour un traitement antérieur aux réglages manuels. */
  layout: LayoutSettings | null;
}

/** Demande de regravure : réglages des deux sens de page. */
export type EngravingRequest = Record<Orientation, LayoutSettings>;

/** En-tête corrigé par le musicien ; un auteur absent disparaît de l'en-tête. */
export interface HeaderRequest {
  title: string;
  composer: string | null;
  arranger: string | null;
  instrument: string | null;
  pupitre: number | null;
}

/** Bornes d'un réglage ; `default` quand le worker ne le calcule pas. */
export interface Bounds {
  min: number;
  max: number;
  default: number | null;
}

/** Recherche de la gravure la plus lisible sur une seule page. */
export interface SinglePageRules {
  staffHeightMm: Bounds;
  precisionMm: number;
  /** Part de la taille cédée pour un espacement plus aéré. */
  sizeTolerance: number;
  /** Options de Verovio de chaque espacement essayé, du plus aéré au plus serré. */
  spacings: Record<string, number>[];
}

/** Règles de mise en page du worker (`contracts/engraving.json`, servi par `/api/engraving`). */
export interface EngravingRules {
  staffHeightMm: Bounds;
  systemSpacing: Bounds;
  measuresPerSystem: Bounds;
  singlePage: SinglePageRules;
  /** Hauteur de portée en mm pour une unité de taille de Verovio (option `unit`). */
  staffMmPerUnit: number;
  /** Options de Verovio du worker pour chaque sens de page A5. */
  verovio: Record<Orientation, Record<string, unknown>>;
}

export interface JobResult {
  metadata: {
    title: string;
    composer: string | null;
    arranger: string | null;
    partName: string | null;
    instrument: string | null;
    pupitre: number | null;
    /** Libellé imprimé dans l'en-tête, par exemple « Trompette Sib 2 ». */
    partLabel: string;
  };
  issues: Issue[];
  needsReview: boolean;
  engravings: Record<Orientation, Engraving>;
  transposition: string | null;
  skippedPages: number[];
  /** Pages de l'original d'où vient la partie, à comparer avec la gravure ; 0 si aucune. */
  originalPages: number;
  /** Cadre de chaque mesure sur l'original, quand Audiveris les a placées sans ambiguïté. */
  measures: MeasureBox[];
  /** Les notes viennent du MusicXML corrigé par le musicien, plus de la reconnaissance. */
  corrected: boolean;
}

/** Cadre d'une mesure sur l'original, en fractions de la largeur et de la hauteur de sa page. */
export interface MeasureBox {
  /** Numéro de la mesure, celui des anomalies. */
  measure: number;
  /** Page de l'original, à partir de 1. */
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Dernier travail demandé : traitement du dépôt, regravure, ou correction par un MusicXML. */
export type JobKind = 'PROCESS' | 'ENGRAVE' | 'CORRECT';

/** Partie tirée d'un fichier déposé : un fichier qui en enchaîne plusieurs est découpé. */
export interface FilePart {
  /** Rang dans le fichier, à partir de 1. */
  number: number;
  /** Libellé de la partie, une fois reconnue. */
  label: string | null;
}

/** Ce que montre un traitement, déposé par un membre ou lors d'un essai sans compte. */
export interface JobState {
  status: JobStatus;
  /**
   * Regravure (nouveaux réglages ou MusicXML corrigé) demandée et pas encore terminée : `result`
   * décrit la précédente.
   */
  reengraving: boolean;
  /** Ce dont parlent `reengraving` et `errorMessage`. */
  kind: JobKind;
  originalFilename: string | null;
  request: JobRequest;
  result: JobResult | null;
  /** Échec du traitement, ou de la dernière regravure (le résultat précédent reste alors valable). */
  errorMessage: string | null;
  createdAt: string;
  finishedAt: string | null;
  /** Rang de la partie dans le fichier déposé, à partir de 1. */
  partNumber: number;
  /** Parties tirées du même fichier, celle-ci comprise, dans leur ordre. */
  fileParts: FilePart[];
}

export interface Job extends JobState {
  id: string;
  /** Nom du membre qui a déposé la partition. */
  submitterName: string | null;
  /** Le membre recevra un courriel à la fin du traitement. */
  notifyByEmail: boolean;
  /** Partie du catalogue issue de ce traitement, une fois publiée. */
  partId: string | null;
  fileParts: JobFilePart[];
}

/** Partie du fichier, chacune étant un dépôt à part, avec son état pour agir sur toutes à la fois. */
export interface JobFilePart extends FilePart {
  id: string;
  status: JobStatus;
  /** Publiée au catalogue. */
  published: boolean;
  /** Reconnaissance à relire avant publication. */
  needsReview: boolean;
}

/** Essai sans compte, retrouvé par le jeton secret de son lien. */
export interface PublicJob extends JobState {
  /** Fin de disponibilité du résultat, puis effacement ; rien tant que le traitement tourne. */
  expiresAt: string | null;
}

export interface PublicJobCreated {
  /** Jeton secret du lien d'essai : seul moyen d'y revenir. */
  token: string;
}

/** Champs facultatifs du dépôt, envoyés à côté du fichier. */
export interface SubmitJobFields {
  title?: string | null;
  composer?: string | null;
  arranger?: string | null;
  instrument?: string | null;
  pupitre?: number | null;
  targetInstrument?: string | null;
  octaveShift?: number | null;
  /** Courriel au membre à la fin du traitement (sans effet pour un essai sans compte). */
  notifyByEmail?: boolean | null;
}

export interface PieceSummary {
  id: string;
  title: string;
  composer: string | null;
  arranger: string | null;
  partCount: number;
}

export interface Part {
  id: string;
  pieceId: string;
  label: string;
  instrument: string | null;
  pupitre: number | null;
  /** Nombre de pages du PDF dans chaque sens. */
  pageCounts: Record<Orientation, number>;
  createdAt: string;
  /** Dépôt dont vient la partie, pour ceux qui peuvent la corriger. */
  jobId: string | null;
}

export interface Piece {
  id: string;
  title: string;
  composer: string | null;
  arranger: string | null;
  parts: Part[];
}

export interface ProgrammeSummary {
  id: string;
  name: string;
  /** Jour du concert (`2027-06-21`), s'il est connu. */
  date: string | null;
  pieceCount: number;
}

/** Morceau d'un programme, avec la partie de l'instrument demandé. */
export interface ProgrammeEntry extends Omit<PieceSummary, 'partCount'> {
  /** Absente si le morceau n'a pas de partie pour cet instrument. */
  part: Part | null;
}

/** Morceaux joués à un concert, dans l'ordre. */
export interface Programme extends Omit<ProgrammeSummary, 'pieceCount'> {
  /** Le membre connecté peut le modifier et le supprimer. */
  editable: boolean;
  authorName: string | null;
  pieces: ProgrammeEntry[];
}

export interface ProgrammeRequest {
  name: string;
  date: string | null;
  /** Dans l'ordre du concert. */
  pieceIds: string[];
}

/** Erreur RFC 9457 renvoyée par l'API. */
export interface Problem {
  status?: number;
  title?: string;
  detail?: string;
  errors?: Record<string, string>;
}
