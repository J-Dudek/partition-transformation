import { job, result } from '../../testing/fixtures';
import { Issue } from './api.models';
import {
  dateLabel,
  durationLabel,
  filePartLabel,
  flaggedMeasures,
  jobTitle,
  musicXmlFileName,
  orientationLabel,
  pagesLabel,
  pdfFileName,
  pupitreLabel,
  quartersLabel,
  roleLabel,
  sortIssues,
  statusLabel,
  transpositionLabel,
} from './labels';

function issue(severity: Issue['severity'], measure: number | null): Issue {
  return { severity, code: 'duree-mesure', message: `m${measure}`, measure, part: null };
}

describe('statusLabel', () => {
  it('nomme chaque état', () => {
    expect(statusLabel('PENDING').text).toBe('En attente');
    expect(statusLabel('RUNNING').text).toBe('En traitement');
    expect(statusLabel('SUCCEEDED')).toEqual({ text: 'Prête', tone: 'success' });
    expect(statusLabel('FAILED').tone).toBe('danger');
  });

  it('distingue un résultat à vérifier', () => {
    expect(statusLabel('SUCCEEDED', true)).toEqual({ text: 'À vérifier', tone: 'warning' });
    expect(statusLabel('FAILED', true).text).toBe('Échec');
  });
});

describe('libellés courts', () => {
  it('pupitres en français', () => {
    expect(pupitreLabel(1)).toBe('1re');
    expect(pupitreLabel(2)).toBe('2e');
    expect(pupitreLabel(null)).toBe('');
  });

  it('parties d’un fichier : leur libellé, ou leur rang tant qu’elles ne sont pas reconnues', () => {
    expect(filePartLabel({ number: 2, label: 'Clarinette Sib 2' })).toBe('Clarinette Sib 2');
    expect(filePartLabel({ number: 2, label: null })).toBe('Partie 2');
  });

  it('rôles', () => {
    expect(roleLabel('ADMIN')).toBe('Administrateur');
    expect(roleLabel('MUSICIAN')).toBe('Musicien');
  });

  it('dates à l’heure de Paris, vides si absentes ou invalides', () => {
    expect(dateLabel('2026-12-11T20:05:00Z')).toBe('11 déc., 21:05');
    expect(dateLabel(null)).toBe('');
    expect(dateLabel('pas une date')).toBe('');
  });

  it('durées', () => {
    expect(durationLabel('2026-12-11T20:00:00Z', '2026-12-11T20:00:08Z')).toBe('8 s');
    expect(durationLabel('2026-12-11T20:00:00Z', '2026-12-11T20:02:05Z')).toBe('2 min 5 s');
    expect(durationLabel('2026-12-11T20:00:00Z', null)).toBe('');
  });
});

describe('anomalies', () => {
  const issues = [
    issue('avertissement', 3),
    issue('erreur', 9),
    issue('avertissement', null),
    issue('erreur', 2),
  ];

  it('trie les erreurs avant les avertissements, puis par mesure', () => {
    expect(sortIssues(issues).map((item) => item.message)).toEqual(['m2', 'm9', 'm3', 'mnull']);
  });

  it('ne modifie pas la liste reçue', () => {
    sortIssues(issues);
    expect(issues[0].message).toBe('m3');
  });

  it('liste les mesures signalées sans doublon', () => {
    expect(flaggedMeasures([...issues, issue('erreur', 3)])).toEqual([2, 3, 9]);
  });
});

describe('transpositionLabel', () => {
  it('décrit les intervalles de music21', () => {
    expect(transpositionLabel('P5')).toBe('quinte juste vers le haut');
    expect(transpositionLabel('M-2')).toBe('seconde majeure vers le bas');
    expect(transpositionLabel('m3')).toBe('tierce mineure vers le haut');
  });

  it('ne dit rien sans transposition', () => {
    expect(transpositionLabel(null)).toBe('');
    expect(transpositionLabel('P1')).toBe('');
  });

  it('laisse tel quel un intervalle inconnu', () => {
    expect(transpositionLabel('AA4')).toBe('AA4');
  });
});

describe('orientationLabel', () => {
  it('nomme le sens de la page comme les musiciens', () => {
    expect(orientationLabel('portrait')).toBe('vertical');
    expect(orientationLabel('landscape')).toBe('horizontal');
  });
});

describe('pdfFileName', () => {
  it('nomme le PDF comme l’API, sans caractère refusé par les systèmes de fichiers', () => {
    expect(pdfFileName('Marche', 'Cor Fa 1', 'portrait')).toBe('Marche - Cor Fa 1 (vertical).pdf');
    expect(pdfFileName('AC/DC : Thunder?', 'Tuba', 'landscape')).toBe(
      'AC_DC _ Thunder_ - Tuba (horizontal).pdf',
    );
  });
});

describe('musicXmlFileName', () => {
  it('nomme le MusicXML comme l’API, avec les mêmes remplacements que le PDF', () => {
    expect(musicXmlFileName('Marche', 'Cor Fa 1')).toBe('Marche - Cor Fa 1.musicxml');
    expect(musicXmlFileName('AC/DC : Thunder?', 'Tuba')).toBe('AC_DC _ Thunder_ - Tuba.musicxml');
  });
});

describe('pagesLabel', () => {
  it('accorde le nombre de pages', () => {
    expect(pagesLabel(1)).toBe('1 page');
    expect(pagesLabel(3)).toBe('3 pages');
  });
});

describe('quartersLabel', () => {
  it('écrit une durée en noires comme le contrôle du worker', () => {
    expect(quartersLabel(4.5)).toBe('4,5 noires');
    expect(quartersLabel(4)).toBe('4 noires');
    expect(quartersLabel(1)).toBe('1 noire');
    expect(quartersLabel(0.5)).toBe('0,5 noire');
    expect(quartersLabel(1 / 3)).toBe('0,333 noire');
  });
});

describe('jobTitle', () => {
  it('préfère le titre lu sur la partition, puis la saisie, puis le nom du fichier', () => {
    expect(jobTitle(job({ result: result() }))).toBe('Marche');
    expect(jobTitle(job({ request: { ...job().request, title: 'Saisi' } }))).toBe('Saisi');
    expect(jobTitle(job())).toBe('marche.pdf');
    expect(jobTitle(job({ originalFilename: null }))).toBe('Partition');
  });
});
