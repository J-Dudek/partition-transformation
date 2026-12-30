import {
  EngravingRules,
  Instrument,
  Job,
  JobFilePart,
  JobResult,
  Member,
  Part,
  Piece,
  Programme,
  PublicJob,
} from '../app/core/api.models';

export const MUSICIAN: Member = {
  id: '11111111-1111-1111-1111-111111111111',
  email: 'lea@fanfare.test',
  displayName: 'Léa',
  role: 'MUSICIAN',
  active: true,
  lastLoginAt: '2026-12-10T18:00:00Z',
  instrument: null,
  pupitre: null,
};

export const ADMIN: Member = {
  ...MUSICIAN,
  id: 'admin',
  email: 'chef@fanfare.test',
  displayName: 'Chef',
  role: 'ADMIN',
};

export const INSTRUMENTS: Instrument[] = [
  { key: 'clarinette-sib', name: 'Clarinette Sib', tonality: 'Sib', transposable: true },
  { key: 'trompette-sib', name: 'Trompette Sib', tonality: 'Sib', transposable: true },
  { key: 'cor-fa', name: 'Cor Fa', tonality: 'Fa', transposable: true },
];

export function result(overrides: Partial<JobResult> = {}): JobResult {
  return {
    metadata: {
      title: 'Marche',
      composer: 'Anonyme',
      arranger: null,
      partName: 'Trompette 2',
      instrument: 'trompette-sib',
      pupitre: 2,
      partLabel: 'Trompette Sib 2',
    },
    issues: [],
    needsReview: false,
    engravings: {
      portrait: { pageCount: 1, staffHeightMm: 7.4, layout: null },
      landscape: { pageCount: 2, staffHeightMm: 6.8, layout: null },
    },
    transposition: null,
    skippedPages: [],
    originalPages: 0,
    measures: [],
    corrected: false,
    ...overrides,
  };
}

/** Partie du fichier d'un dépôt, prête et pas encore publiée par défaut. */
export function filePart(overrides: Partial<JobFilePart> = {}): JobFilePart {
  return {
    id: 'job-1',
    number: 1,
    label: null,
    status: 'SUCCEEDED',
    published: false,
    needsReview: false,
    ...overrides,
  };
}

export function job(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job-1',
    status: 'PENDING',
    reengraving: false,
    kind: 'PROCESS',
    originalFilename: 'marche.pdf',
    request: {
      title: null,
      composer: null,
      arranger: null,
      instrument: null,
      pupitre: null,
      targetInstrument: null,
      octaveShift: 0,
    },
    result: null,
    errorMessage: null,
    createdAt: '2026-12-11T20:00:00Z',
    finishedAt: null,
    partId: null,
    notifyByEmail: false,
    submitterName: 'Léa – clarinette',
    partNumber: 1,
    fileParts: [filePart()],
    ...overrides,
  };
}

export function part(overrides: Partial<Part> = {}): Part {
  return {
    id: 'part-1',
    pieceId: 'piece-1',
    label: 'Trompette Sib 2',
    instrument: 'trompette-sib',
    pupitre: 2,
    pageCounts: { portrait: 1, landscape: 2 },
    createdAt: '2026-12-12T21:38:00Z',
    jobId: null,
    ...overrides,
  };
}

export function piece(overrides: Partial<Piece> = {}): Piece {
  return {
    id: 'piece-1',
    title: 'Marche',
    composer: null,
    arranger: null,
    parts: [part()],
    ...overrides,
  };
}

export function programme(overrides: Partial<Programme> = {}): Programme {
  return {
    id: 'programme-1',
    name: 'Fête de la musique',
    date: '2027-06-21',
    editable: true,
    authorName: 'Léa',
    pieces: [
      { id: 'piece-1', title: 'Marche', composer: 'Anonyme', arranger: null, part: part() },
      { id: 'piece-2', title: 'Valse', composer: null, arranger: null, part: null },
    ],
    ...overrides,
  };
}

export function publicJob(overrides: Partial<PublicJob> = {}): PublicJob {
  const {
    status,
    reengraving,
    kind,
    originalFilename,
    request,
    result,
    errorMessage,
    createdAt,
    finishedAt,
    partNumber,
    fileParts,
  } = job();
  return {
    status,
    reengraving,
    kind,
    originalFilename,
    request,
    result,
    errorMessage,
    createdAt,
    finishedAt,
    expiresAt: null,
    partNumber,
    fileParts: fileParts.map(({ number, label }) => ({ number, label })),
    ...overrides,
  };
}

/** Règles de mise en page telles que l'API les sert (contracts/engraving.json). */
export function engravingRules(): EngravingRules {
  const page = {
    pageMarginTop: 180,
    pageMarginBottom: 60,
    pageMarginLeft: 60,
    pageMarginRight: 60,
    scale: 100,
    header: 'none',
    footer: 'none',
    breaks: 'auto',
    spacingSystem: 4,
    adjustPageHeight: false,
    justifyVertically: true,
    xmlIdSeed: 1,
  };
  return {
    staffHeightMm: { min: 5, max: 9.6, default: null },
    systemSpacing: { min: 0, max: 24, default: 4 },
    measuresPerSystem: { min: 1, max: 12, default: null },
    singlePage: {
      staffHeightMm: { min: 3.6, max: 9, default: null },
      precisionMm: 0.05,
      sizeTolerance: 0.03,
      spacings: [
        { spacingSystem: 4, spacingLinear: 0.25, spacingNonLinear: 0.6 },
        { spacingSystem: 2, spacingLinear: 0.2, spacingNonLinear: 0.55 },
        { spacingSystem: 0, spacingLinear: 0.1, spacingNonLinear: 0.5 },
      ],
    },
    staffMmPerUnit: 0.8,
    verovio: {
      portrait: { pageWidth: 1480, pageHeight: 2100, ...page },
      landscape: { pageWidth: 2100, pageHeight: 1480, ...page },
    },
  };
}
