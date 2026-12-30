// Guides PDF (musicien, administrateur) : HTML mis en page pour l'A4, imprimé par Chrome.
// Usage : node build.cjs  → out/guide-musicien.pdf, out/guide-administrateur.pdf (couverture à part,
// fusionnée ensuite par merge.py pour que la numérotation des pages ne la compte pas).
const { launch } = require('./browser.cjs');
const fs = require('fs');
const path = require('path');

const G = __dirname;
const SHOTS = `${G}/shots`;
const DATA = `${G}/data`;
const OUT = `${G}/out`;
const WEB = path.resolve(G, '../../web');
const FONTS = `${WEB}/node_modules/design-j6n/fonts`;
const LOGO = `${WEB}/public/icons/icon-512.png`;
fs.mkdirSync(OUT, { recursive: true });

const url = (path) => `file://${path}`;
const shot = (name) => url(`${SHOTS}/${name}.png`);
const marksOf = (name) => {
  const file = `${SHOTS}/${name}.json`;
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
};
const sizeOf = (name) => {
  const png = fs.readFileSync(`${SHOTS}/${name}.png`);
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
};

let figureCount = 0;
/**
 * Capture d'écran encadrée, avec ses repères numérotés et leur légende. `side` : légende à droite
 * (captures hautes) ; `width` : largeur de l'image ; `crop` : [haut, bas] en pixels CSS.
 */
function fig(name, caption, { legend = [], side = null, width = '100%', crop = null } = {}) {
  figureCount += 1;
  const data = marksOf(name);
  const scale = data ? 1 : 0.5; // pixels CSS des captures (facteur 2) sans fichier de repères
  const size = data ?? (() => { const s = sizeOf(name); return { width: s.width * scale, height: s.height * scale }; })();
  const [top, bottom] = crop ?? [0, size.height];
  const visible = bottom - top;
  const marks = (data?.marks ?? []).filter((m) => m.y + 4 >= top && m.y <= bottom);
  const pins = marks
    .map((m) => {
      // juste à gauche de l'élément, à hauteur de sa première ligne
      const left = (m.x / size.width) * 100;
      const topPct = Math.min(98, Math.max(1, ((m.y - top + Math.min(m.h / 2, 12)) / visible) * 100));
      return `<span class="pin" style="left:${left}%;top:${topPct}%">${m.n}</span>`;
    })
    .join('');
  const legendHtml = legend.length
    ? `<ol class="legend">${legend.map((text, i) => `<li><span class="num">${i + 1}</span><span>${text}</span></li>`).join('')}</ol>`
    : '';
  // une gouttière à gauche quand un repère désigne un élément collé au bord
  const gutter = marks.some((m) => m.x / size.width < 0.06);
  const frame = `
    <div class="frame-wrap" style="${gutter ? `width:calc(${width} - 7mm);margin-left:7mm` : `width:${width}`}">
      <div class="frame" style="aspect-ratio:${size.width} / ${visible}">
        <img src="${shot(name)}" style="top:${(-top / visible) * 100}%;height:${(size.height / visible) * 100}%" alt="">
      </div>
      ${pins}
    </div>`;
  return `
  <figure class="${side ? 'side' : ''}"${side ? ` style="grid-template-columns:${side}mm 1fr"` : ''}>
    <div class="shot">${frame}
      <figcaption><span class="fig">Fig. ${figureCount}</span> ${caption}</figcaption>
    </div>
    ${legendHtml}
  </figure>`;
}

/** Capture de téléphone dans un cadre d'appareil, à côté d'un texte. */
function phone(name, caption, text) {
  figureCount += 1;
  return `
  <div class="with-phone">
    <div class="phone-text">${text}</div>
    <figure class="phone">
      <div class="device"><img src="${shot(name)}" alt=""></div>
      <figcaption><span class="fig">Fig. ${figureCount}</span> ${caption}</figcaption>
    </figure>
  </div>`;
}

/** Deux captures côte à côte. */
function pair(a, b) {
  return `<div class="pair">${a}${b}</div>`;
}

const tip = (title, body) => `<aside class="callout"><p class="callout-title">${title}</p>${body}</aside>`;
const warn = (title, body) => `<aside class="callout warn"><p class="callout-title">${title}</p>${body}</aside>`;
const k = (...keys) => keys.map((key) => `<kbd>${key}</kbd>`).join(' ');

/** Chapitres qui commencent une page : le premier, et l'éditeur de notes (long, et très consulté). */
const NEW_PAGE = new Set(['Rejoindre le site et se connecter', 'Corriger les notes', 'Inviter un musicien']);

function section(number, title, lead, body) {
  const newPage = NEW_PAGE.has(title);
  return `
  <section class="chapter${newPage ? ' new-page' : ''}" id="s${number}">
    <header class="chapter-head">
      <span class="chapter-num">${String(number).padStart(2, '0')}</span>
      <h2>${title}</h2>
    </header>
    <p class="lead">${lead}</p>
    ${body}
  </section>`;
}

const STYLE = `
@font-face { font-family: 'Sora'; font-weight: 100 800; src: url('${url(`${FONTS}/sora-latin-var.woff2`)}') format('woff2'); }
@font-face { font-family: 'Plex Mono'; font-weight: 400; src: url('${url(`${FONTS}/ibm-plex-mono-latin-400.woff2`)}') format('woff2'); }
@font-face { font-family: 'Plex Mono'; font-weight: 500; src: url('${url(`${FONTS}/ibm-plex-mono-latin-500.woff2`)}') format('woff2'); }
@font-face { font-family: 'Plex Mono'; font-weight: 600; src: url('${url(`${FONTS}/ibm-plex-mono-latin-600.woff2`)}') format('woff2'); }
:root {
  --accent: oklch(.52 .15 148); --accent-strong: oklch(.45 .14 148); --accent-soft: oklch(.94 .05 148);
  --pine: oklch(.34 .055 155); --pine-deep: oklch(.27 .045 155); --pine-soft: oklch(.93 .025 155);
  --bg: oklch(.985 .006 155); --surface-2: oklch(.965 .008 155); --border: oklch(.89 .012 155);
  --text: oklch(.24 .015 155); --muted: oklch(.5 .012 155); --warning: oklch(.63 .14 90); --warning-soft: oklch(.96 .04 90);
}
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: 'Sora', sans-serif; font-size: 9.6pt; line-height: 1.55; color: var(--text); }
p { margin: 0 0 2.4mm; }
strong { font-weight: 650; }
em { font-style: normal; color: var(--accent-strong); font-weight: 600; }
kbd { font-family: 'Plex Mono', monospace; font-size: 8pt; font-weight: 500; padding: .2mm 1.4mm; border: .25mm solid var(--border); border-bottom-width: .6mm; border-radius: 1.2mm; background: #fff; white-space: nowrap; }
.ui { font-weight: 600; color: var(--pine); white-space: nowrap; }
.ui::before { content: '« '; font-weight: 400; color: var(--muted); }
.ui::after { content: ' »'; font-weight: 400; color: var(--muted); }

/* couverture */
.cover { width: 210mm; height: 297mm; position: relative; overflow: hidden; background: var(--bg); padding: 18mm 18mm 16mm; display: flex; flex-direction: column; }
.cover.dark { background: var(--pine-deep); color: oklch(.97 .01 155); }
.cover .brand { display: flex; align-items: center; gap: 3mm; font-weight: 600; font-size: 10.5pt; position: relative; z-index: 2; }
.cover .brand img { width: 9mm; height: 9mm; border-radius: 2mm; }
.cover .staff { position: absolute; left: -10mm; right: -10mm; top: 60mm; height: 34mm; display: flex; flex-direction: column; justify-content: space-between; transform: rotate(-4deg); z-index: 0; }
.cover .staff span { height: .5mm; background: var(--accent-soft); }
.cover.dark .staff span { background: oklch(.36 .05 155); }
.cover .titles { position: relative; z-index: 1; margin-top: 30mm; }
.cover .eyebrow { font-family: 'Plex Mono', monospace; font-size: 8.5pt; letter-spacing: .14em; text-transform: uppercase; color: var(--accent-strong); display: flex; align-items: center; gap: 3mm; }
.cover.dark .eyebrow { color: oklch(.8 .12 148); }
.cover .eyebrow::before { content: ''; width: 9mm; height: .6mm; background: currentColor; }
.cover h1 { font-size: 46pt; line-height: 1.02; letter-spacing: -.03em; font-weight: 750; margin: 5mm 0 6mm; }
.cover .subtitle { font-size: 13pt; line-height: 1.45; max-width: 140mm; color: var(--muted); }
.cover.dark .subtitle { color: oklch(.82 .02 155); }
.cover .hero { position: relative; flex: 1; margin-top: 12mm; z-index: 1; }
.cover .hero .desk { position: absolute; left: 0; top: 4mm; width: 150mm; height: 112mm; object-fit: cover; object-position: top; border-radius: 3mm; box-shadow: 0 4mm 12mm oklch(.2 .03 155 / .22); border: .3mm solid var(--border); }
.cover .hero .mobile { position: absolute; right: 2mm; top: 22mm; width: 52mm; border-radius: 7mm; border: 2.2mm solid #15201a; box-shadow: 0 5mm 14mm oklch(.2 .03 155 / .3); background: #15201a; }
.cover .foot { position: relative; z-index: 2; display: flex; justify-content: space-between; font-family: 'Plex Mono', monospace; font-size: 8pt; color: var(--muted); border-top: .3mm solid var(--border); padding-top: 3mm; }
.cover.dark .foot { color: oklch(.78 .02 155); border-color: oklch(.4 .04 155); }

/* pages */
@page { size: A4; margin: 16mm 16mm 18mm; }
.body { padding: 0; }
.intro h2, .chapter h2 { font-size: 19pt; line-height: 1.15; letter-spacing: -.02em; margin: 0; font-weight: 700; }
.chapter { padding-top: 6mm; }
.chapter.new-page { break-before: page; padding-top: 0; }
.chapter-head { display: flex; align-items: baseline; gap: 4mm; border-top: .6mm solid var(--text); padding-top: 3mm; margin-bottom: 3mm; break-after: avoid; }
.chapter-num { font-family: 'Plex Mono', monospace; font-weight: 600; font-size: 11pt; color: var(--accent); }
h3 { font-size: 11.5pt; margin: 5mm 0 2mm; font-weight: 650; break-after: avoid; }
.lead { font-size: 11pt; line-height: 1.5; color: var(--muted); max-width: 165mm; margin-bottom: 4mm; }
ul.steps, ol.steps { margin: 0 0 3mm; padding-left: 5mm; break-inside: avoid; }
ul.steps li, ol.steps li { margin-bottom: 1.2mm; }

figure { margin: 3mm 0 5mm; break-inside: avoid; }
figure.side { display: grid; gap: 7mm; align-items: start; }
.frame { position: relative; overflow: hidden; border-radius: 2.4mm; border: .3mm solid var(--border); box-shadow: 0 1.5mm 5mm oklch(.25 .03 155 / .12); background: #fff; }
.frame img { position: absolute; left: 0; width: 100%; display: block; }
.frame-wrap { position: relative; }
.pin { position: absolute; transform: translate(-112%, -50%); width: 6.2mm; height: 6.2mm; border-radius: 50%; background: var(--accent); color: #fff; font-family: 'Plex Mono', monospace; font-weight: 600; font-size: 8.5pt; display: grid; place-items: center; box-shadow: 0 0 0 .8mm #fff, 0 1mm 2.5mm oklch(.2 .03 155 / .35); }
figcaption { font-family: 'Plex Mono', monospace; font-size: 7.6pt; color: var(--muted); margin-top: 2mm; }
figcaption .fig { color: var(--accent-strong); font-weight: 600; margin-right: 1.5mm; }
.legend { list-style: none; margin: 3mm 0 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 1.6mm 6mm; font-size: 8.8pt; line-height: 1.45; }
figure.side .legend { grid-template-columns: 1fr; margin-top: 0; gap: 2.6mm; }
.legend li { display: grid; grid-template-columns: 6mm 1fr; gap: 2mm; align-items: start; }
.legend .num { width: 5.2mm; height: 5.2mm; border-radius: 50%; background: var(--accent); color: #fff; font-family: 'Plex Mono', monospace; font-weight: 600; font-size: 7.5pt; display: grid; place-items: center; margin-top: .3mm; }

.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }
.pair figure { margin-top: 1mm; }
.with-phone { display: grid; grid-template-columns: 1fr 58mm; gap: 8mm; align-items: start; break-inside: avoid; margin: 2mm 0 4mm; }
figure.phone { margin: 0; }
.device { border-radius: 6.5mm; border: 2.2mm solid #15201a; background: #15201a; overflow: hidden; box-shadow: 0 2mm 6mm oklch(.2 .03 155 / .25); }
.device img { display: block; width: 100%; border-radius: 4.3mm; }

.callout { break-inside: avoid; background: var(--pine-soft); border-left: 1.2mm solid var(--accent); border-radius: 0 2mm 2mm 0; padding: 3mm 4.5mm 1mm; margin: 3mm 0 4mm; font-size: 9pt; }
.callout.warn { background: var(--warning-soft); border-left-color: var(--warning); }
.callout-title { font-weight: 650; margin-bottom: 1.2mm; }

table.grid { width: 100%; border-collapse: collapse; font-size: 8.8pt; margin: 2mm 0 5mm; break-inside: avoid; }
table.grid th { text-align: left; font-family: 'Plex Mono', monospace; font-weight: 500; font-size: 7.4pt; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); border-bottom: .4mm solid var(--text); padding: 1.6mm 2mm; }
table.grid td { border-bottom: .25mm solid var(--border); padding: 1.8mm 2mm; vertical-align: top; }
table.grid td.yes, table.grid td.no { text-align: center; font-weight: 700; width: 26mm; }
table.grid td.yes { color: var(--accent-strong); }
table.grid td.no { color: var(--muted); font-weight: 400; }
.badge { font-family: 'Plex Mono', monospace; font-size: 7.4pt; padding: .4mm 2mm; border-radius: 10mm; white-space: nowrap; }
.b-info { background: oklch(.94 .04 230); color: oklch(.42 .1 230); }
.b-accent { background: var(--accent-soft); color: var(--accent-strong); }
.b-ok { background: oklch(.94 .05 155); color: oklch(.4 .1 155); }
.b-warn { background: var(--warning-soft); color: oklch(.48 .12 80); }
.b-danger { background: oklch(.95 .03 25); color: oklch(.5 .16 25); }
.b-pine { background: var(--pine-soft); color: var(--pine); }

/* introduction */
.intro .flow { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin: 5mm 0 6mm; }
.flow .step { background: var(--surface-2); border-radius: 2.4mm; padding: 3.5mm 3.5mm 3mm; border-top: 1mm solid var(--accent); }
.flow .step b { display: block; font-family: 'Plex Mono', monospace; color: var(--accent-strong); font-size: 8pt; margin-bottom: 1mm; }
.flow .step strong { display: block; font-size: 10pt; margin-bottom: 1mm; }
.flow .step span { font-size: 8.4pt; color: var(--muted); line-height: 1.4; display: block; }
.toc { columns: 2; column-gap: 10mm; list-style: none; padding: 0; margin: 2mm 0 0; }
.toc li { display: flex; gap: 3mm; padding: 1.6mm 0; border-bottom: .25mm solid var(--border); break-inside: avoid; font-size: 9.4pt; }
.toc li span { font-family: 'Plex Mono', monospace; color: var(--accent); font-weight: 600; }
.results { display: grid; grid-template-columns: 52mm 104mm; justify-content: center; gap: 8mm; align-items: end; margin-top: 2mm; }
.results img { width: 100%; border: .3mm solid var(--border); box-shadow: 0 1.5mm 5mm oklch(.25 .03 155 / .12); display: block; }
.keep { break-inside: avoid; }
code { font-family: 'Plex Mono', monospace; font-size: 8.4pt; }
.end { margin-top: 8mm; padding-top: 4mm; border-top: .3mm solid var(--border); font-size: 9pt; color: var(--muted); }
`;

function page(title, body) {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title><style>${STYLE}</style></head><body>${body}</body></html>`;
}

function cover({ dark, eyebrow, title, subtitle, desk, mobile }) {
  return page(title, `
  <div class="cover${dark ? ' dark' : ''}">
    <div class="brand"><img src="${url(LOGO)}" alt="">Partitions · la BAZ</div>
    <div class="staff"><span></span><span></span><span></span><span></span><span></span></div>
    <div class="titles">
      <p class="eyebrow">${eyebrow}</p>
      <h1>${title}</h1>
      <p class="subtitle">${subtitle}</p>
    </div>
    <div class="hero">
      <img class="desk" src="${shot(desk)}" alt="">
      <img class="mobile" src="${shot(mobile)}" alt="">
    </div>
    <div class="foot"><span>Partitions A5 pour les lyres de la BAZ</span><span>Édition de décembre 2026 · usage interne</span></div>
  </div>`);
}

// ————————————————————————————————————————— guide du musicien
function musicianBody() {
  figureCount = 0;
  const intro = `
  <section class="intro">
    <h2>En bref</h2>
    <p class="lead" style="margin-top:3mm">Le site <strong>Partitions</strong> transforme une partition déposée, un PDF ou une simple photo prise au téléphone, en parties <strong>A5</strong> bien lisibles sur la lyre, en vertical comme en horizontal. Il range ensuite ces parties dans un <strong>catalogue réservé aux membres</strong> de l'orchestre.</p>
    <div class="flow">
      <div class="step"><b>1</b><strong>Déposer</strong><span>Un PDF ou une photo, avec ce que vous savez du morceau.</span></div>
      <div class="step"><b>2</b><strong>Traitement</strong><span>Le site lit les notes et les regrave en A5, tout seul.</span></div>
      <div class="step"><b>3</b><strong>Relire</strong><span>Comparer avec l'original, écouter, corriger si besoin.</span></div>
      <div class="step"><b>4</b><strong>Publier</strong><span>La partie rejoint le catalogue, prête à télécharger.</span></div>
    </div>
    <div class="results">
      <img src="${url(`${DATA}/a5-portrait-hd-1.png`)}" alt="">
      <img src="${url(`${DATA}/a5-landscape-hd-1.png`)}" alt="">
    </div>
    <p style="margin-top:2.5mm"><span style="font-family:'Plex Mono';font-size:7.6pt;color:var(--muted)">Le résultat : une même partie en A5 vertical et en A5 horizontal, la musique aussi grande que la page le permet, avec sur une ligne le titre, le compositeur, l'instrument et la voix.</span></p>
    <h3 style="margin-top:7mm">Au sommaire</h3>
    <ul class="toc">
      <li><span>01</span>Rejoindre le site et se connecter</li>
      <li><span>02</span>Trouver une partition au catalogue</li>
      <li><span>03</span>Déposer une partition</li>
      <li><span>04</span>Relire le résultat</li>
      <li><span>05</span>Corriger les notes</li>
      <li><span>06</span>Ajuster la mise en page</li>
      <li><span>07</span>Publier au catalogue</li>
      <li><span>08</span>Un fichier avec plusieurs parties</li>
      <li><span>09</span>Suivre ses dépôts</li>
      <li><span>10</span>Faire essayer sans compte</li>
    </ul>
    <p class="end" style="margin-top:6mm">Les captures de ce guide montrent un morceau traditionnel du domaine public, <em>When the Saints Go Marching In</em>, et des musiciens fictifs.</p>
  </section>`;

  const s1 = section(1, 'Rejoindre le site et se connecter',
    "L'accès est réservé aux membres de l'orchestre : on y entre sur invitation, puis sans mot de passe, par un lien reçu par courriel.",
    `
    <h3>Créer son compte</h3>
    <p>Un administrateur vous invite par courriel. Le lien de l'invitation est valable <strong>7 jours</strong>. Il ouvre la page <span class="ui">Rejoindre les partitions de la BAZ</span> : indiquez le nom que verront les autres musiciens, par exemple « Léa – clarinette », puis touchez <span class="ui">Créer mon compte</span>.</p>
    ${fig('m01-invitation', "Création du compte depuis le lien d'invitation.", { crop: [0, 620] })}
    <h3>Se connecter</h3>
    <p>Saisissez votre adresse puis touchez <span class="ui">Recevoir mon lien</span>. Le lien de connexion arrive par courriel : il est valable <strong>15 minutes</strong> et ne sert qu'une fois. Ouvrez-le sur l'appareil où vous voulez utiliser le site. Quand la session expire, le site vous le dit : reconnectez-vous de la même façon.</p>
    ${pair(fig('m02-connexion', 'Saisie de l’adresse.', { crop: [0, 520] }), fig('m03-connexion-envoye', 'Le lien est parti.', { crop: [0, 520] }))}
    ${tip('Pas reçu le courriel ?', "<p>Regardez dans les indésirables, et vérifiez l'adresse : pour ne rien révéler, le site répond de la même façon que l'adresse soit celle d'un membre ou non. En haut à droite, le bouton rond règle l'apparence du site (clair, sombre ou comme l'appareil).</p>")}
    `);

  const s2 = section(2, 'Trouver une partition au catalogue',
    "Le catalogue rassemble les morceaux publiés. Chaque morceau regroupe ses parties par instrument, puis par voix.",
    `
    <p>La page <span class="ui">Catalogue</span> liste les morceaux par ordre alphabétique, avec leur compositeur et leur nombre de parties. La recherche porte sur le <strong>titre</strong> et le <strong>compositeur</strong>.</p>
    ${fig('m04-catalogue', 'Le catalogue de l’orchestre.', { crop: [0, 560] })}
    <h3>La page d'un morceau</h3>
    ${fig('m05-morceau', 'Un morceau et ses parties, par instrument puis par voix.', {
      crop: [0, 760],
      legend: [
        'Une carte par instrument, des aigus aux percussions.',
        'Une ligne par voix : 1re, 2e… (ou le nom de la partie).',
        "Télécharger le PDF A5 <strong>vertical</strong> ou <strong>horizontal</strong> : prenez le sens qui convient à votre lyre.",
        'Partager le PDF : WhatsApp, courriel… (voir l’encadré).',
        '<span class="ui">MusicXML</span> : télécharger les notes, pour les ouvrir dans MuseScore.',
        '<span class="ui">Aperçu</span> : voir les notes et les écouter.',
      ],
    })}
    <p><strong>Vos parties d'abord.</strong> Touchez votre nom, en haut de la page, pour indiquer votre instrument et votre voix : ils passent en tête de chaque morceau. En haut du morceau, <span class="ui">Toutes les parties (ZIP)</span> télécharge tous ses PDF d'un coup ; à côté d'un instrument, <span class="ui">Toutes les voix (ZIP)</span> ne prend que les siens.</p>
    <p><span class="ui">Aperçu</span> affiche la partie dans la page. <span class="ui">Écouter</span> la joue au tempo écrit, ou plus lentement avec <span class="ui">Lent</span> : la mesure jouée est surlignée. Touchez une mesure pour l'écouter à partir d'elle, ou indiquez son numéro dans <span class="ui">depuis la mesure</span>.</p>
    ${fig('m06-morceau-apercu', 'Aperçu d’une voix, avec l’écoute.')}
    <h3>Un concert : toutes vos parties en un seul PDF</h3>
    ${fig('m21-programme', 'Un programme de concert, pour une clarinette.', {
      crop: [0, 820],
      legend: [
        'Votre instrument et votre voix, repris de votre profil. Sans partie pour votre voix, la plus proche est choisie.',
        'Télécharger ou partager <strong>un seul PDF</strong> avec toutes vos parties, dans l’ordre du concert ; ses signets mènent à chaque morceau.',
        'Les morceaux dans l’ordre, avec la partie que vous jouez.',
        '<span class="ui">Modifier</span> le programme, si vous l’avez créé.',
      ],
    })}
    <p>La page <span class="ui">Programmes</span> liste les concerts. <span class="ui">Nouveau programme</span> en prépare un : un nom, une date, des morceaux du catalogue, puis les flèches pour les mettre dans l'ordre.</p>
    <h3>Jouer sans réseau</h3>
    <p><span class="ui">Garder hors ligne</span>, à côté d'une partie ou sous le PDF d'un programme, en garde une copie sur votre téléphone. Sans réseau, le site s'ouvre directement sur ces partitions ; avec du réseau, elles sont dans le menu <span class="ui">Hors ligne</span>, qui les met à jour. Se déconnecter les efface de l'appareil.</p>
    ${tip('Sur iPhone et iPad', "<p>Ajoutez d'abord le site à l'écran d'accueil (<em>Partager › Sur l'écran d'accueil</em>), puis gardez vos partitions depuis son icône : Safari efface sinon les copies après quelques jours.</p>")}
    ${phone('m07-telephone-morceau', 'Le même morceau sur un téléphone.', `
      <h3 style="margin-top:0">Sur le téléphone</h3>
      <p>Le site s'utilise aussi bien sur un téléphone. Les boutons PDF ouvrent le fichier dans la visionneuse du téléphone, d'où on peut l'imprimer ou l'enregistrer.</p>
      <p>Le bouton de partage, à côté de chaque PDF, ouvre le menu de partage du téléphone ou de l'ordinateur : WhatsApp, courriel, AirDrop…</p>
      ${warn('Partager envoie le fichier lui-même', "<p>Le destinataire reçoit le PDF, pas un lien protégé par le site. Ne partagez les parties qu'entre musiciens de l'orchestre : le catalogue est privé, et les droits sur les partitions le demandent.</p>")}
    `)}
    `);

  const s3 = section(3, 'Déposer une partition',
    'Un PDF ou une photo suffit : le site lit lui-même le titre, l’instrument et la voix quand vous ne les indiquez pas.',
    `
    ${fig('m08-depot', 'Le formulaire de dépôt (<span class="ui">Déposer une partition</span>, en haut du catalogue ou de vos dépôts).', {
      side: 96,
      legend: [
        "<strong>Le fichier</strong> : glissez-le ou touchez <span class=\"ui\">Choisir un fichier</span>. PDF (plusieurs pages possibles), JPEG, PNG ou TIFF, 40 Mo au plus. Sur un téléphone, on peut prendre la photo directement.",
        '<strong>Le morceau</strong> : titre, compositeur, arrangeur. Facultatifs : ce qui manque est lu sur la partition.',
        '<strong>La partie</strong> : instrument et pupitre (1re, 2e… voix). Par défaut, lus sur la partition.',
        '<strong>Transposer</strong> pour un autre instrument : indiquez d’abord l’instrument de la partition, puis celui pour lequel graver, et l’octave (plus grave, telle quelle, plus aiguë).',
        '<strong>Me prévenir par courriel</strong> : vous pouvez fermer la page, un courriel arrive quand la partie est prête (ou si le traitement échoue).',
      ],
    })}
    ${tip('Pour une photo réussie', "<p>Feuille bien à plat, prise de face, bien éclairée et sans ombre, toute la page dans le cadre. Une photo floue ou prise de biais donne des notes mal lues. Pour plusieurs pages, déposez un PDF : aujourd'hui, un dépôt prend un PDF ou une seule photo.</p>")}
    ${tip('Où la partie sera-t-elle rangée ?', "<p>Au catalogue, les parties d'un même morceau se regroupent quand leur <strong>titre</strong> et leur <strong>compositeur</strong> sont identiques (majuscules comprises ou non). Reprenez l'orthographe déjà utilisée au catalogue.</p>")}
    <h3>Pendant le traitement</h3>
    <p>La page du dépôt suit l'avancement : <strong>Dépôt</strong>, <strong>Traitement</strong>, <strong>Relecture</strong>, <strong>Publication</strong>. Selon la partition, comptez de quelques dizaines de secondes à quelques minutes. La page se met à jour toute seule. Avec l'option courriel, vous pouvez la fermer et revenir par le lien reçu.</p>
    ${fig('m09-traitement', 'Reconnaissance des notes en cours.', { crop: [0, 560] })}
    `);

  const s4 = section(4, 'Relire le résultat',
    'La reconnaissance automatique se trompe parfois : avant de publier, on compare avec l’original et on écoute.',
    `
    ${fig('m11-relecture-notes', 'La page de relecture d’une partie.', {
      crop: [430, 1000],
      legend: [
        '<strong>Affichage</strong> : PDF vertical, PDF horizontal, ou <span class="ui">Notes reconnues</span>, où les mesures suspectes sont en rouge.',
        '<span class="ui">Comparer avec l’original</span> : gravure et original côte à côte, en plein écran.',
        '<strong>Écouter</strong> la partie reconnue, au tempo écrit ou lentement.',
        '<strong>Points à contrôler</strong>, chacun avec <span class="ui">Corriger</span> et <span class="ui">Voir sur l’original</span>.',
        '<strong>La partie</strong> : nom, nombre de pages et hauteur de portée dans chaque sens.',
      ],
    })}
    <h3>Les points à contrôler</h3>
    <p>Le contrôle signale ce qui ne tombe pas juste, par exemple <em>« Mesure 10 : 3 noires au lieu de 4 noires pour une mesure à 4/4 »</em>. C'est souvent une note oubliée ou une figure mal lue. Quand beaucoup de mesures semblent fausses, un encadré <span class="ui">Reconnaissance à vérifier</span> le dit, et il faudra cocher <span class="ui">J'ai relu la partition et elle est jouable</span> avant de publier.</p>
    ${tip("L'oreille est plus rapide que l'œil", '<p>Écoutez la partie en suivant l’original : une fausse note ou un rythme faux s’entend tout de suite.</p>')}
    <h3>Comparer avec l'original</h3>
    <p><span class="ui">Comparer avec l’original</span> ouvre en plein écran la gravure à gauche et l'original à droite, redressé et découpé à la partie. <span class="ui">Voir sur l’original</span>, à côté d'un point à contrôler, ouvre directement la page de l'original avec la mesure encadrée en rouge. <span class="ui">Quitter</span> ou ${k('Échap')} ramène à la page.</p>
    ${fig('m14-voir-original', 'La mesure 10 encadrée sur l’original.')}
    `);

  const s5 = section(5, 'Corriger les notes',
    'Quand une note est fausse, on la corrige sur le site, sans logiciel : on touche la note, puis on la change.',
    `
    <p><span class="ui">Corriger les notes</span>, ou <span class="ui">Corriger</span> à côté d'un point à contrôler, ouvre l'éditeur en plein écran sur la bonne mesure. Chaque changement regrave aussitôt la partie dans la page. Les mesures dont la durée ne tombe pas juste restent en rouge, et la mesure de la note choisie est encadrée sur l'original.</p>
    ${fig('m15-editeur', 'L’éditeur de notes, ouvert sur la mesure 10.', {
      legend: [
        'La note choisie, et la durée de sa mesure : à compléter ou complète.',
        '<strong>Note</strong> : do, ré, mi… (do → ré par exemple).',
        '<strong>Octave</strong> : plus bas, plus haut.',
        '<strong>Altération</strong> : sans, dièse, bémol, bécarre.',
        '<strong>Figure</strong> : ronde… triple croche, et <span class="ui">Pointée</span>.',
        '<strong>Ajouter</strong> : une note ou un silence avant ou après (de la même figure), une note à l’accord, une mesure vide.',
        'Retirer la note (d’un accord) ou la remplacer par un silence ; écouter la mesure ; note précédente ou suivante ; aller à une mesure.',
        'La gravure : touchez une note pour la choisir.',
        'L’original, la mesure encadrée.',
      ],
    })}
    <div class="keep">
    <h3>Exemple : la noire oubliée de la mesure 10</h3>
    <ol class="steps">
      <li>La blanche pointée de la mesure 10 est choisie, et la mesure ne compte que 3 noires.</li>
      <li><span class="ui">Note après</span> (ou ${k('+')}) ajoute une note de la même figure, à la même hauteur.</li>
      <li><span class="ui">noire</span> (ou ${k('5')}), puis décocher <span class="ui">Pointée</span> (ou ${k('.')}) : la mesure est complète.</li>
      <li><span class="ui">Enregistrer</span>.</li>
    </ol>
    </div>
    ${fig('m16-editeur-corrige', 'La mesure 10 complétée : le repère passe au vert.', { crop: [0, 520] })}
    <h3>Raccourcis clavier (sur ordinateur)</h3>
    <table class="grid">
      <tr><th>Touches</th><th>Action</th></tr>
      <tr><td>${k('←', '→')}</td><td>Note précédente, suivante</td></tr>
      <tr><td>${k('↑', '↓')}</td><td>Un degré plus haut, plus bas (do vers ré)</td></tr>
      <tr><td>${k('Ctrl')} + ${k('↑', '↓')}</td><td>Une octave plus haut, plus bas</td></tr>
      <tr><td>${k('7')} ${k('6')} ${k('5')} ${k('4')} ${k('3')} ${k('2')}</td><td>Ronde, blanche, noire, croche, double croche, triple croche</td></tr>
      <tr><td>${k('.')}</td><td>Pointée ou non</td></tr>
      <tr><td>${k('+')} ou ${k('Inser')}</td><td>Ajouter une note après, de la même figure</td></tr>
      <tr><td>${k('0')}</td><td>Ajouter un silence après, de la même figure</td></tr>
      <tr><td>${k('Suppr')}</td><td>Supprimer (retirer d’un accord, ou remplacer par un silence)</td></tr>
      <tr><td>${k('Ctrl')} + ${k('Z')}</td><td>Annuler la dernière correction</td></tr>
      <tr><td>${k('Échap')}</td><td>Quitter l’éditeur (il demande confirmation s’il reste des corrections)</td></tr>
    </table>
    <p>Ce sont les touches de MuseScore. <span class="ui">Enregistrer</span> envoie la partie corrigée : elle est contrôlée et regravée avec le même en-tête et les mêmes réglages, sans nouvelle reconnaissance.</p>
    <div class="keep">
    <h3>Pour le reste : MuseScore</h3>
    <p>Pour ce que l'éditeur ne fait pas (voix, liaisons, nuances…), utilisez MuseScore :</p>
    <ol class="steps">
      <li><span class="ui">Télécharger le MusicXML</span> et l'ouvrir dans MuseScore ;</li>
      <li>corriger, puis exporter : <em>Fichier › Exporter › MusicXML</em> ;</li>
      <li>sur la page du dépôt, <span class="ui">Remplacer par un MusicXML corrigé</span> et choisir le fichier (<code>.musicxml</code> ou <code>.mxl</code>).</li>
    </ol>
    </div>
    `);

  const s6 = section(6, 'Ajuster la mise en page',
    'La mise en page automatique occupe au mieux la page A5. Pour un cas particulier, on peut la régler soi-même, avant comme après la publication.',
    `
    ${fig('m17-mise-en-page', 'Ajuster la mise en page, avec l’aperçu de la page A5.', {
      crop: [500, 1490],
      legend: [
        '<strong>Le sens de la page</strong> : A5 vertical et A5 horizontal se règlent chacun à part.',
        '<strong>Tout sur une seule page</strong> : la taille et les espacements sont calculés pour la page la plus lisible possible ; les autres réglages disparaissent.',
        '<strong>Taille de la musique</strong>. En automatique, la plus grande qui tient sans page de plus.',
        '<strong>Espace entre les lignes</strong> de musique.',
        '<strong>Mesures par ligne</strong> : automatique, ou un nombre fixe.',
        "<strong>L'aperçu</strong> fidèle de la page, avec le nombre de pages.",
        '<span class="ui">Regraver les PDF</span> : le serveur refait les deux PDF ; <span class="ui">Annuler</span> garde les précédents.',
      ],
    })}
    ${tip('Bon à savoir', "<p>Une partie déjà publiée se règle de la même façon : le catalogue garde les PDF précédents jusqu'à ce que les nouveaux soient gravés.</p>")}
    `);

  const s7 = section(7, 'Publier au catalogue',
    'Une fois la partie relue, un bouton suffit pour la mettre à la disposition de tout l’orchestre.',
    `
    ${fig('m12-relecture-actions', 'Les actions de la page de relecture.', {
      side: 66,
      crop: [630, 1199],
      legend: [
        '<span class="ui">Publier au catalogue</span> : la partie rejoint son morceau dans le catalogue.',
        '<span class="ui">Ajuster la mise en page</span> (voir 06).',
        '<span class="ui">Corriger l’en-tête</span> : titre, auteurs, instrument et pupitre.',
        '<span class="ui">Corriger les notes</span> (voir 05).',
        'Télécharger ou partager le PDF vertical ou horizontal, sans attendre la publication.',
        'Télécharger le MusicXML, pour MuseScore.',
        '<span class="ui">Remplacer par un MusicXML corrigé</span> dans MuseScore.',
      ],
    })}
    <p>Une partie publiée peut encore être corrigée, en-tête, notes ou mise en page : au catalogue, <span class="ui">Modifier</span> ouvre la page de vos parties. La nouvelle version remplace l'ancienne dès qu'elle est gravée ; avec un autre titre, la partie rejoint le morceau de ce titre. Pour <strong>retirer</strong> une partie du catalogue, demandez à un administrateur.</p>
    `);

  const s8 = section(8, 'Un fichier avec plusieurs parties',
    'Un PDF qui enchaîne les parties de plusieurs instruments ou pupitres est découpé automatiquement : chaque partie devient un dépôt à part.',
    `
    ${fig('m18-fichier', 'Le haut de la page d’une partie tirée d’un fichier de trois parties.', {
      legend: [
        'Les parties trouvées dans le fichier : chacune s’ouvre et se relit à part.',
        'À cocher pour les parties à vérifier, une fois relues.',
        '<span class="ui">Publier</span> toutes les parties prêtes d’un coup.',
        'Télécharger les PDF de toutes les parties en une archive ZIP.',
        'Supprimer cette partie seulement.',
      ],
    })}
    <p>Les exemplaires d'une même partie imprimés deux fois sur la feuille se complètent mesure par mesure. Un conducteur, avec plusieurs instruments par ligne, donne de même une partie par instrument. <span class="ui">Supprimer le fichier entier</span> apparaît tant qu'aucune de ses parties n'est publiée.</p>
    `);

  const s9 = section(9, 'Suivre ses dépôts',
    'La page Dépôts liste vos dépôts, du plus récent au plus ancien, avec leur état.',
    `
    ${fig('m19-depots', 'La liste de vos dépôts.', { crop: [0, 540] })}
    <table class="grid">
      <tr><th>État</th><th>Signification</th></tr>
      <tr><td><span class="badge b-info">En attente</span></td><td>Dans la file : le traitement démarre dès que le serveur est libre.</td></tr>
      <tr><td><span class="badge b-accent">En traitement</span></td><td>Lecture des notes et gravure en cours.</td></tr>
      <tr><td><span class="badge b-ok">Prête</span></td><td>À relire, puis à publier.</td></tr>
      <tr><td><span class="badge b-warn">À vérifier</span></td><td>Beaucoup de mesures semblent mal lues : relire avec soin avant de publier.</td></tr>
      <tr><td><span class="badge b-pine">Publiée</span></td><td>La partie est au catalogue.</td></tr>
      <tr><td><span class="badge b-danger">Échec</span></td><td>Le traitement n’a pas abouti ; la page du dépôt dit pourquoi et propose <span class="ui">Déposer à nouveau</span>.</td></tr>
    </table>
    <p><span class="ui">Supprimer</span> efface un dépôt, une fois son traitement terminé. Un dépôt publié ne se supprime pas : il faut d'abord qu'un administrateur retire la partie du catalogue.</p>
    `);

  const s10 = section(10, 'Faire essayer sans compte',
    'Quelqu’un sans compte peut essayer le site sur une partition, sans rien ajouter au catalogue.',
    `
    <p>Depuis la page de connexion, le lien <span class="ui">essayez sans compte</span> ouvre le même formulaire de dépôt. Le résultat reste téléchargeable <strong>24 heures</strong>, puis il est effacé. Sa page n'est accessible que par un lien secret : <span class="ui">Copier le lien</span> pour y revenir. On peut y ajuster la mise en page, mais pas corriger les notes.</p>
    ${fig('m20-essai', 'Le résultat d’un essai sans compte.', { crop: [0, 470] })}
    ${warn('Seulement des partitions que vous avez le droit d’utiliser', '<p>Comme au catalogue, ne déposez que des partitions que l’orchestre a le droit d’utiliser.</p>')}
    <p class="end">Une question, un souci avec une partie publiée, un musicien à inviter ? Adressez-vous à un administrateur du site.</p>
    `);

  return [intro, s1, s2, s3, s4, s5, s6, s7, s8, s9, s10].join('\n');
}

// ————————————————————————————————————————— guide de l'administrateur
function adminBody() {
  figureCount = 0;
  const yes = '<td class="yes">oui</td>';
  const no = '<td class="no">—</td>';
  const intro = `
  <section class="intro">
    <h2>Le rôle d'administrateur</h2>
    <p class="lead" style="margin-top:3mm">Un administrateur fait tout ce que fait un musicien, et en plus il <strong>ouvre l'accès</strong> au site, <strong>gère les membres</strong> et <strong>veille sur le catalogue</strong>. Pour déposer, relire, corriger et publier, reportez-vous au <em>Guide du musicien</em>.</p>
    <table class="grid">
      <tr><th>Action</th><th style="text-align:center">Musicien</th><th style="text-align:center">Administrateur</th></tr>
      <tr><td>Consulter le catalogue, télécharger et partager les PDF</td>${yes}${yes}</tr>
      <tr><td>Déposer, relire, corriger et publier ses dépôts</td>${yes}${yes}</tr>
      <tr><td>Ouvrir le dépôt d'un autre membre pour l'aider : corriger, publier, supprimer</td>${no}${yes}</tr>
      <tr><td>Créer un programme de concert, modifier les siens</td>${yes}${yes}</tr>
      <tr><td>Modifier ou supprimer le programme d'un autre membre</td>${no}${yes}</tr>
      <tr><td>Retirer une partie du catalogue</td>${no}${yes}</tr>
      <tr><td>Inviter un musicien ou un administrateur, retirer une invitation</td>${no}${yes}</tr>
      <tr><td>Changer le rôle d'un membre, couper son accès ou supprimer son compte</td>${no}${yes}</tr>
    </table>
    <p>Ces actions se trouvent dans le menu <span class="ui">Administration</span>, visible des seuls administrateurs, et sur les pages du catalogue et des dépôts.</p>
    <h3 style="margin-top:6mm">Au sommaire</h3>
    <ul class="toc">
      <li><span>01</span>Inviter un musicien</li>
      <li><span>02</span>Gérer les membres</li>
      <li><span>03</span>Retirer une partie du catalogue</li>
      <li><span>04</span>Aider un musicien sur son dépôt</li>
      <li><span>05</span>Bon à savoir</li>
    </ul>
    <p class="end">Les captures de ce guide montrent des membres et des adresses fictifs, et un morceau du domaine public.</p>
  </section>`;

  const s1 = section(1, 'Inviter un musicien',
    'Sans invitation, personne ne peut créer de compte. L’administrateur invite chaque nouveau membre par son adresse électronique.',
    `
    ${fig('a01-admin', 'La page Administration : invitations et membres.', {
      side: 104,
      legend: [
        "<strong>Inviter</strong> : l'adresse électronique, le rôle (Musicien ou Administrateur), puis <span class=\"ui\">Envoyer l’invitation</span>.",
        '<strong>Invitations en attente</strong>, avec leur date d’expiration. <span class="ui">Retirer</span> annule une invitation : son lien ne marche plus.',
        '<strong>Le rôle</strong> de chaque membre.',
        "<strong>L'accès</strong> au site : activé ou coupé.",
        "Un membre dont l'accès est coupé apparaît en grisé.",
        '<strong>Supprimer</strong> le compte d’un membre (voir la partie 2).',
      ],
    })}
    <p>La personne reçoit un courriel avec un lien valable <strong>7 jours</strong>. Elle y choisit son nom affiché, puis se connecte par lien magique, sans mot de passe. Une fois son compte créé, elle apparaît dans la liste des membres. Une invitation expirée se refait de la même façon.</p>
    ${fig('a02-invitation-envoyee', 'L’invitation est envoyée et s’ajoute aux invitations en attente.', { width: '86%' })}
    ${tip('Conseil', "<p>Suggérez un nom affiché du type « Prénom – instrument » : les autres musiciens s'y retrouvent plus facilement. Et prévenez la personne que le courriel peut arriver dans les indésirables.</p>")}
    `);

  const s2 = section(2, 'Gérer les membres',
    'La liste des membres montre le rôle, la dernière connexion et l’accès de chacun ; un compte peut aussi y être supprimé.',
    `
    <h3>Changer le rôle</h3>
    <p>Le menu <strong>Rôle</strong> passe un membre de Musicien à Administrateur, ou l'inverse. Le changement est immédiat. Vous ne pouvez modifier ni votre propre rôle ni votre propre accès : il reste ainsi toujours au moins un administrateur.</p>
    <h3>Couper ou rendre l'accès</h3>
    <p>L'interrupteur <strong>Accès</strong> coupe l'accès d'un membre : il ne peut plus se connecter. Son compte et ses dépôts sont conservés, et ses parties restent au catalogue. Rallumer l'interrupteur lui rend l'accès.</p>
    <h3>Supprimer un compte</h3>
    <p>Le bouton <span class="ui">Supprimer</span>, au bout de la ligne d'un membre, demande une confirmation : <span class="ui">Supprimer le compte</span> ou <span class="ui">Annuler</span>. Le compte disparaît aussitôt et la personne reçoit un courriel qui l'en prévient, en vous nommant.</p>
    ${fig('a06-supprimer', 'Suppression du compte d’Inès, en attente de confirmation.', { legend: ['Confirmer la suppression, ou annuler.'] })}
    <ul class="steps">
      <li>Rien ne quitte le catalogue : ses dépôts, ses parties publiées, ses programmes et ses invitations en attente passent à votre nom.</li>
      <li>Vous ne pouvez pas supprimer votre propre compte.</li>
      <li>Une personne supprimée peut être invitée de nouveau : elle repart d'un compte neuf.</li>
    </ul>
    ${tip('Une absence ne demande pas de suppression', "<p>Pour une pause, coupez plutôt l'accès : le compte se rallume d'un geste. Réservez la suppression aux départs, ou à la demande de la personne.</p>")}
    <p>La colonne <strong>Dernière connexion</strong> (« jamais » pour un compte créé mais pas encore utilisé) aide à repérer les comptes inutilisés.</p>
    ${phone('a05-telephone-membres', 'Les membres, sur un téléphone.', `
      <h3 style="margin-top:0">Depuis un téléphone</h3>
      <p>Sur un petit écran, chaque membre devient une carte : nom et adresse, rôle, dernière connexion, interrupteur d'accès et bouton de suppression.</p>
      ${tip('Deux administrateurs au moins', "<p>Nommez au moins un second administrateur : si l'un est absent, l'autre peut inviter les nouveaux musiciens et retirer une partie.</p>")}
    `)}
    `);

  const s3 = section(3, 'Retirer une partie du catalogue',
    'Seul un administrateur peut retirer une partie publiée : une erreur, un doublon, ou une partition que l’orchestre n’a pas le droit de diffuser.',
    `
    <p>Sur la page du morceau, un bouton <span class="ui">Retirer</span> suit chaque voix. Il demande une confirmation : <span class="ui">Confirmer le retrait</span> ou <span class="ui">Annuler</span>.</p>
    ${fig('a04-retirer', 'Retrait de la 1re voix de clarinette, en attente de confirmation.', { legend: ['Confirmer le retrait, ou annuler.'] })}
    <ul class="steps">
      <li>Le morceau disparaît du catalogue avec sa dernière partie.</li>
      <li>Les fichiers restent sur le serveur, et le dépôt d'origine aussi : son auteur peut le corriger, le publier à nouveau ou le supprimer.</li>
      <li>Un musicien ne peut pas supprimer un dépôt publié : il vous demandera d'abord de retirer la partie.</li>
    </ul>
    ${tip('Une erreur ne demande pas de retrait', '<p>Une partie publiée se corrige directement (en-tête, notes, mise en page ou MusicXML) : la nouvelle version remplace l’ancienne au catalogue dès qu’elle est gravée.</p>')}
    `);

  const s4 = section(4, 'Aider un musicien sur son dépôt',
    'Un administrateur peut ouvrir le dépôt de n’importe quel membre, et y faire tout ce que son auteur peut faire.',
    `
    <p>Pour une partie publiée, <span class="ui">Modifier</span>, sur la page du morceau, ouvre son dépôt. Sinon, demandez au musicien le lien de la page de son dépôt (l'adresse affichée par le navigateur). Vous y avez les mêmes actions que lui : comparer avec l'original, corriger l'en-tête et les notes, ajuster la mise en page, publier au catalogue, supprimer. Le <em>Guide du musicien</em> les décrit en détail (chapitres 04 à 08).</p>
    `);

  const s5 = section(5, 'Bon à savoir',
    'Quelques règles à garder en tête pour que le site reste un outil privé et fiable.',
    `
    <h3>Droits d'auteur</h3>
    <p>Le catalogue n'est jamais public : il faut un compte pour le consulter. Ne laissez publier que des partitions que l'orchestre a le droit d'utiliser, et vérifiez ce que couvre la convention de l'orchestre (SEAM, « sociétés musicales ») pour la diffusion numérique entre membres. Rappelez aux musiciens que le bouton de partage envoie le PDF lui-même : à réserver aux membres de l'orchestre.</p>
    <h3>Essais sans compte</h3>
    <p>N'importe qui peut essayer le site depuis la page de connexion. Le résultat n'entre pas au catalogue et il est effacé au bout de 24 heures. Si trop d'essais tournent en même temps, le site demande de réessayer quelques minutes plus tard.</p>
    <h3>Connexion et courriels</h3>
    <p>Les invitations, les liens de connexion et les avis de fin de traitement partent de l'adresse d'envoi du site. Un lien de connexion vaut 15 minutes et ne sert qu'une fois ; une invitation vaut 7 jours. Le premier administrateur est créé au démarrage du serveur, avec l'adresse prévue dans sa configuration ; c'est lui qui invite les suivants.</p>
    <p class="end">Pour tout ce qui concerne le dépôt, la relecture, la correction et la publication des partitions, voir le <em>Guide du musicien</em>.</p>
    `);

  return [intro, s1, s2, s3, s4, s5].join('\n');
}

const FOOTER = (label) => `
  <div style="width:100%;font-family:'DejaVu Sans Mono',monospace;font-size:7px;color:#6d7d73;padding:0 16mm;display:flex;justify-content:space-between">
    <span>${label}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
  </div>`;

async function print(browser, html, file, footer) {
  const htmlFile = `${OUT}/${file}.html`;
  fs.writeFileSync(htmlFile, html);
  const tab = await browser.newPage();
  await tab.goto(url(htmlFile), { waitUntil: 'networkidle0' });
  await tab.evaluate(() => document.fonts.ready);
  await tab.pdf({
    path: `${OUT}/${file}.pdf`,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: !!footer,
    headerTemplate: '<span></span>',
    footerTemplate: footer ? FOOTER(footer) : '<span></span>',
    ...(footer ? {} : { margin: { top: 0, bottom: 0, left: 0, right: 0 } }),
  });
  await tab.close();
  console.log('✓', file);
}

(async () => {
  const browser = await launch();
  try {
    await print(browser, cover({
      eyebrow: 'Guide du musicien',
      title: 'Les partitions<br>de la BAZ',
      subtitle: 'Trouver une partition au catalogue, déposer un PDF ou une photo, relire, corriger les notes et publier sa partie en A5.',
      desk: 'm11-relecture-notes',
      mobile: 'm07-telephone-morceau',
    }).replace('</style>', '@page { size: A4; margin: 0; }</style>'), 'musicien-couverture', null);
    await print(browser, page('Guide du musicien', `<div class="body">${musicianBody()}</div>`), 'musicien-corps', 'Guide du musicien · Partitions de la BAZ');
    await print(browser, cover({
      dark: true,
      eyebrow: "Guide de l'administrateur",
      title: 'Administrer<br>les partitions',
      subtitle: 'Inviter les musiciens, gérer les rôles, les accès et les comptes, veiller sur le catalogue et aider chacun sur ses dépôts.',
      desk: 'a01-admin',
      mobile: 'a05-telephone-membres',
    }).replace('</style>', '@page { size: A4; margin: 0; }</style>'), 'admin-couverture', null);
    await print(browser, page("Guide de l'administrateur", `<div class="body">${adminBody()}</div>`), 'admin-corps', "Guide de l'administrateur · Partitions de la BAZ");
  } finally {
    await browser.close();
  }
})();
