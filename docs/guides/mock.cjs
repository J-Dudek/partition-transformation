// Maquette de l'API pour les captures des guides : un morceau du domaine public, des membres et
// des adresses fictifs (exemple.test). Aucune requête ne part vers l'API réelle.
const fs = require('fs');
const path = require('path');
const G = __dirname;
const D = `${G}/data`;
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const TITLE = 'When the Saints Go Marching In';
const CONTRACTS = path.resolve(G, '../../contracts');
const instruments = json(`${CONTRACTS}/instruments.json`);
const rules = json(`${CONTRACTS}/engraving.json`);
const engraving = {
  staffHeightMm: { default: null, ...rules.staff_height_mm },
  systemSpacing: rules.system_spacing,
  measuresPerSystem: { default: null, ...rules.measures_per_system },
  singlePage: {
    staffHeightMm: { default: null, ...rules.single_page.staff_height_mm },
    precisionMm: rules.single_page.precision_mm,
    sizeTolerance: rules.single_page.size_tolerance,
    spacings: rules.single_page.spacings,
  },
  staffMmPerUnit: rules.staff_mm_per_unit,
  verovio: rules.verovio,
};

const member = (id, name, email, role, lastLoginAt, active = true) => ({
  id, displayName: name, email: `${email}@exemple.test`, role, active, lastLoginAt, instrument: null, pupitre: null,
});
const CAMILLE = member('m-camille', 'Camille – direction', 'camille', 'ADMIN', '2026-12-14T08:10:00Z');
const LEA = {
  ...member('m-lea', 'Léa – clarinette', 'lea', 'MUSICIAN', '2026-12-13T19:42:00Z'),
  instrument: 'clarinette-sib', pupitre: 1,
};
const MEMBERS = [
  CAMILLE,
  member('m-chloe', 'Chloé – saxophone alto', 'chloe', 'MUSICIAN', '2026-12-11T21:05:00Z'),
  member('m-ines', 'Inès – clarinette', 'ines', 'MUSICIAN', null),
  member('m-karim', 'Karim – soubassophone', 'karim', 'MUSICIAN', '2026-12-12T18:30:00Z'),
  LEA,
  member('m-malik', 'Malik – percussions', 'malik', 'MUSICIAN', '2026-12-09T20:15:00Z'),
  member('m-sophie', 'Sophie – trompette', 'sophie', 'ADMIN', '2026-12-13T10:02:00Z'),
  member('m-thomas', 'Thomas – trombone', 'thomas', 'MUSICIAN', '2026-09-28T19:00:00Z', false),
];
const INVITATIONS = [
  { id: 'i-paul', email: 'paul@exemple.test', role: 'MUSICIAN', createdAt: '2026-12-12T18:00:00Z', expiresAt: '2026-12-19T18:00:00Z' },
];

const AUTO = { staffHeightMm: null, systemSpacing: null, measuresPerSystem: null, singlePage: false };
const lu = json(`${D}/lu.json`);
const juste = json(`${D}/original.json`);
const measures = json(`${D}/measures.json`);
function result(label, { fixed = false, instrument = 'clarinette-sib', pupitre = 1, needsReview = false, title = TITLE, composer = 'Traditionnel' } = {}) {
  const base = fixed ? juste : lu;
  return {
    metadata: { title, composer, arranger: null, partName: label, instrument, pupitre, partLabel: label },
    issues: base.issues.map((issue) => ({ ...issue, part: label })),
    needsReview,
    engravings: {
      portrait: { ...base.engravings.portrait, layout: AUTO },
      landscape: { ...base.engravings.landscape, layout: AUTO },
    },
    transposition: null,
    skippedPages: [],
    originalPages: 1,
    measures,
    corrected: false,
  };
}
const request = (title, composer, instrument = null, pupitre = null) => ({
  title, composer, arranger: null, instrument, pupitre, targetInstrument: null, octaveShift: 0,
});
function job(id, overrides) {
  const base = {
    id, status: 'SUCCEEDED', reengraving: false, kind: 'PROCESS', originalFilename: null,
    request: request(null, null), result: null, errorMessage: null,
    createdAt: '2026-12-14T09:12:00Z', finishedAt: '2026-12-14T09:13:10Z',
    partId: null, notifyByEmail: false, partNumber: 1, owner: 'm-lea', ...overrides,
  };
  base.fileParts ??= [{
    id, number: 1, label: base.result?.metadata.partLabel ?? null, status: base.status,
    published: !!base.partId, needsReview: !!base.result?.needsReview,
  }];
  base.submitterName = MEMBERS.find((m) => m.id === base.owner)?.displayName ?? null;
  return base;
}

// fichier d'où sont tirées trois parties, l'une à relire, l'autre déjà publiée
const FILE = [
  ['file-cl2', 'Clarinette Sib 2', 'clarinette-sib', 2, false, null],
  ['file-sax', 'Saxophone alto Mib 1', 'saxophone-alto', 1, true, null],
  ['file-tp1', 'Trompette Sib 1', 'trompette-sib', 1, false, 'part-tp1'],
];
const fileParts = FILE.map(([id, label, , , needsReview, partId], index) => ({
  id, number: index + 1, label, status: 'SUCCEEDED', published: !!partId, needsReview,
}));
const JOBS = [
  job('saints-cl1', {
    originalFilename: 'saints-clarinette-1.jpg', notifyByEmail: true,
    request: request(TITLE, 'Traditionnel', 'clarinette-sib', 1), result: result('Clarinette Sib 1'),
  }),
  job('susanna', {
    status: 'RUNNING', originalFilename: 'oh-susanna-clarinette.pdf', notifyByEmail: true,
    request: request('Oh! Susanna', 'Stephen Foster', 'clarinette-sib', 1),
    createdAt: '2026-12-14T09:30:00Z', finishedAt: null,
  }),
  job('swing', {
    status: 'PENDING', originalFilename: 'swing-low.jpg',
    request: request('Swing Low, Sweet Chariot', null), createdAt: '2026-12-14T09:31:00Z', finishedAt: null,
  }),
  ...FILE.map(([id, label, instrument, pupitre, needsReview, partId], index) =>
    job(id, {
      originalFilename: 'saints-toutes-les-parties.pdf', partNumber: index + 1, fileParts, partId,
      result: result(label, { instrument, pupitre, needsReview, fixed: true }),
      createdAt: '2026-12-13T20:05:00Z', finishedAt: '2026-12-13T20:08:30Z',
    }),
  ),
  job('floue', {
    status: 'FAILED', originalFilename: 'photo-floue.jpg', request: request(null, null),
    errorMessage: "Aucune portée n'a été détectée : vérifiez que la photo est nette, bien éclairée et prise de face.",
    createdAt: '2026-12-12T21:00:00Z', finishedAt: '2026-12-12T21:00:40Z',
  }),
  job('radetzky', {
    owner: 'm-karim', originalFilename: 'radetzky-soubassophone.pdf', partId: 'part-radetzky',
    request: request('Marche de Radetzky', 'Johann Strauss père', 'soubassophone'),
    result: result('Soubassophone', { fixed: true, instrument: 'soubassophone', pupitre: null, title: 'Marche de Radetzky', composer: 'Johann Strauss père' }),
    createdAt: '2026-12-13T18:40:00Z', finishedAt: '2026-12-13T18:42:00Z',
  }),
  job('marseillaise', {
    owner: 'm-sophie', originalFilename: 'marseillaise-trompette-2.jpg',
    request: request('La Marseillaise', 'Rouget de Lisle', 'trompette-sib', 2),
    result: result('Trompette Sib 2', { instrument: 'trompette-sib', pupitre: 2, needsReview: true, title: 'La Marseillaise', composer: 'Rouget de Lisle' }),
    createdAt: '2026-12-14T07:55:00Z', finishedAt: '2026-12-14T07:57:00Z',
  }),
].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const PIECES = [
  ['p-riverside', 'Down by the Riverside', 'Traditionnel', 6],
  ['p-marseillaise', 'La Marseillaise', 'Rouget de Lisle', 9],
  ['p-radetzky', 'Marche de Radetzky', 'Johann Strauss père', 8],
  ['p-susanna', 'Oh! Susanna', 'Stephen Foster', 5],
  ['p-swing', 'Swing Low, Sweet Chariot', 'Traditionnel', 4],
  ['p-saints', TITLE, 'Traditionnel', 9],
].map(([id, title, composer, partCount]) => ({ id, title, composer, arranger: null, partCount }));
const part = (id, label, instrument, pupitre) => ({
  id, pieceId: 'p-saints', label, instrument, pupitre, pageCounts: { portrait: 1, landscape: 1 },
  createdAt: '2026-12-13T20:10:00Z',
  jobId: id === 'part-tp1' ? 'file-tp1' : null,
});
const SAINTS = {
  id: 'p-saints', title: TITLE, composer: 'Traditionnel', arranger: null,
  parts: [
    part('part-cl1', 'Clarinette Sib 1', 'clarinette-sib', 1),
    part('part-cl2', 'Clarinette Sib 2', 'clarinette-sib', 2),
    part('part-sa1', 'Saxophone alto Mib 1', 'saxophone-alto', 1),
    part('part-sa2', 'Saxophone alto Mib 2', 'saxophone-alto', 2),
    part('part-tp1', 'Trompette Sib 1', 'trompette-sib', 1),
    part('part-tp2', 'Trompette Sib 2', 'trompette-sib', 2),
    part('part-tb', 'Trombone', 'trombone', null),
    part('part-soub', 'Soubassophone', 'soubassophone', null),
    part('part-perc', 'Percussions', 'percussions', null),
  ],
};
const TRIAL = (() => {
  const { id, partId, owner, submitterName, notifyByEmail, fileParts: parts, ...state } = JOBS.find((j) => j.id === 'saints-cl1');
  return { ...state, expiresAt: '2026-12-15T09:13:10Z', fileParts: parts.map(({ number, label }) => ({ number, label })) };
})();

const PROGRAMME = {
  id: 'prog-fete', name: 'Fête de la musique', date: '2027-06-21', editable: true, authorName: 'Léa – clarinette',
  pieces: ['p-saints', 'p-riverside', 'p-radetzky', 'p-swing'].map((id) => {
    const { partCount, ...piece } = PIECES.find((p) => p.id === id);
    return { ...piece, part: id === 'p-radetzky' ? null : { ...SAINTS.parts[0], id: `cl1-${id}`, pieceId: id } };
  }),
};
const PROGRAMMES = [
  { id: 'prog-fete', name: PROGRAMME.name, date: PROGRAMME.date, pieceCount: PROGRAMME.pieces.length },
  { id: 'prog-carnaval', name: 'Carnaval', date: '2027-02-07', pieceCount: 6 },
];

/** Répond aux appels de l'interface ; `session.who` : membre connecté, ou null. */
function install(page, session) {
  return page.on('request', (req) => {
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    if (!path.startsWith('/api/')) return req.continue();
    const send = (body, status = 200) =>
      req.respond({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const file = (name, contentType) => req.respond({ status: 200, contentType, body: fs.readFileSync(`${D}/${name}`) });
    const who = session.who;
    if (path === '/api/me') return who ? send(who) : send({ detail: 'Connectez-vous.' }, 401);
    if (path === '/api/instruments') return send(instruments);
    if (path === '/api/engraving') return send(engraving);
    if (path === '/api/auth/magic-link') return req.respond({ status: 204 });
    if (path === '/api/invitations/preview') return send({ email: 'lea@exemple.test' });
    let match;
    if ((match = path.match(/^\/api\/public\/jobs\/[^/]+(\/.*)?$/))) {
      const rest = match[1] ?? '';
      if (rest === '/musicxml') return file('partie-lu.musicxml', 'application/xml');
      if (rest === '/original/1') return file('original-1.jpg', 'image/jpeg');
      if (rest === '/pdf') return file(`lu-${url.searchParams.get('orientation')}.pdf`, 'application/pdf');
      return send(TRIAL);
    }
    if (!who) return send({ detail: 'Connectez-vous.' }, 401);
    if (path === '/api/me/instrument') return send({ ...who, ...JSON.parse(req.postData()) });
    if (path === '/api/members') return send(MEMBERS);
    if (path.startsWith('/api/members/') && method === 'DELETE') return req.respond({ status: 204 });
    if ((match = path.match(/^\/api\/members\/(.+)$/))) return send({ ...MEMBERS.find((m) => m.id === match[1]), ...JSON.parse(req.postData() || '{}') });
    if (path === '/api/invitations' && method === 'POST') {
      const body = JSON.parse(req.postData());
      const invitation = { id: 'i-new', email: body.email, role: body.role, createdAt: '2026-12-14T10:00:00Z', expiresAt: '2026-12-21T10:00:00Z' };
      INVITATIONS.unshift(invitation);
      return send(invitation, 201);
    }
    if (path === '/api/invitations') return send(INVITATIONS);
    if (path === '/api/pieces') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      return send(PIECES.filter((p) => `${p.title} ${p.composer}`.toLowerCase().includes(q)));
    }
    if (path.startsWith('/api/pieces/')) return send(SAINTS);
    if (path === '/api/programmes') return send(method === 'POST' ? PROGRAMME : PROGRAMMES);
    if (/^\/api\/programmes\/[^/]+\/pdf$/.test(path)) return file(`original-${url.searchParams.get('orientation')}.pdf`, 'application/pdf');
    if (path.startsWith('/api/programmes/')) return send(PROGRAMME);
    if ((match = path.match(/^\/api\/parts\/[^/]+\/(musicxml|pdf)$/))) {
      return match[1] === 'musicxml'
        ? file('partie-original.musicxml', 'application/xml')
        : file(`original-${url.searchParams.get('orientation')}.pdf`, 'application/pdf');
    }
    if (path.startsWith('/api/parts/') && method === 'DELETE') return req.respond({ status: 204 });
    if (path === '/api/jobs') return send(JOBS.filter((j) => who.role === 'ADMIN' || j.owner === who.id));
    if ((match = path.match(/^\/api\/jobs\/([^/]+)(\/.*)?$/))) {
      const found = JOBS.find((j) => j.id === match[1]);
      const rest = match[2] ?? '';
      if (!found) return send({ detail: "Ce dépôt n'existe pas." }, 404);
      const fixed = found.result && !found.result.issues.length;
      if (rest === '/musicxml') return file(fixed ? 'partie-original.musicxml' : 'partie-lu.musicxml', 'application/xml');
      if (rest === '/original/1') return file('original-1.jpg', 'image/jpeg');
      if (rest === '/pdf') return file(`${fixed ? 'original' : 'lu'}-${url.searchParams.get('orientation')}.pdf`, 'application/pdf');
      if (rest === '/publication') return send({ ...found, partId: 'part-new' });
      return send(found);
    }
    return send({ detail: 'Introuvable' }, 404);
  });
}

module.exports = { install, CAMILLE, LEA };
