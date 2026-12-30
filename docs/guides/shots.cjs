// Captures des guides musicien et administrateur, sur la maquette de l'API (mock.cjs).
// Usage : node shots.cjs [filtre]  — ne refait que les captures dont le nom contient le filtre.
const { launch } = require('./browser.cjs');
const { install, CAMILLE, LEA } = require('./mock.cjs');
const OUT = `${__dirname}/shots`;
const APP = process.env.APP ?? 'http://127.0.0.1:4300';
const only = process.argv[2] ?? '';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DESKTOP = { width: 1280, height: 800, deviceScaleFactor: 2 };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

async function open(browser, who, viewport = DESKTOP) {
  const page = await browser.newPage();
  await page.emulateTimezone('Europe/Paris');
  await page.setViewport(viewport);
  // bouton de partage visible, comme sur un téléphone
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(Navigator.prototype, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(Navigator.prototype, 'share', { value: async () => undefined, configurable: true });
    localStorage.setItem('j6n-theme', 'light');
  });
  await page.setRequestInterception(true);
  page.on('console', (m) => m.type() === 'error' && console.log('  console:', m.text().slice(0, 160)));
  install(page, { who });
  return page;
}
const fs = require('fs');
/**
 * Repères numérotés : position de chaque élément (sélecteur, et début de son texte au besoin) dans
 * l'image, en pixels CSS depuis son coin haut gauche (`origin` : ce coin dans le document).
 */
async function writeMarks(page, name, specs, origin, size) {
  if (!specs?.length) return;
  const marks = await page.evaluate((specs) => specs.map(([selector, text]) => {
    const element = [...document.querySelectorAll(selector)].find((el) => !text || el.textContent.replace(/\s+/g, ' ').trim().startsWith(text));
    if (!element) return null;
    const r = element.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  }), specs);
  marks.forEach((mark, index) => { if (!mark) throw new Error(`repère introuvable : ${specs[index]}`); });
  fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify({
    ...size,
    marks: marks.map((m, index) => ({ n: index + 1, x: m.x - origin.x, y: m.y - origin.y, w: m.w, h: m.h })),
  }));
}
const go = (page, path) => page.goto(`${APP}${path}`, { waitUntil: 'networkidle0' });
const save = async (page, name, options = {}, specs = []) => {
  await pause(400);
  await page.screenshot({ path: `${OUT}/${name}.png`, ...options });
  const size = await page.evaluate((full) => ({
    width: innerWidth,
    height: full ? document.documentElement.scrollHeight : innerHeight,
  }), !!options.fullPage);
  await writeMarks(page, name, specs, { x: 0, y: 0 }, size);
  console.log('✓', name);
};
const saveElement = async (page, selector, name, padding = 16, specs = []) => {
  await pause(400);
  const element = typeof selector === 'string' ? await page.$(selector) : selector;
  const box = await element.boundingBox();
  const clip = { x: Math.max(0, box.x - padding), y: Math.max(0, box.y - padding), width: box.width + 2 * padding, height: box.height + 2 * padding };
  await page.screenshot({ path: `${OUT}/${name}.png`, clip });
  await writeMarks(page, name, specs, clip, { width: clip.width, height: clip.height });
  console.log('✓', name);
};
const byText = (page, selector, text) =>
  page.evaluateHandle(
    (selector, text) => [...document.querySelectorAll(selector)].find((el) => el.textContent.replace(/\s+/g, ' ').trim().startsWith(text)),
    selector,
    text,
  );
const click = async (page, selector, text) => (await byText(page, selector, text)).evaluate((el) => el.click());
const scoreReady = (page, root = 'body') =>
  page.waitForFunction(
    (root) => [...(document.querySelector(root)?.querySelectorAll('img.score-page, img.page, svg') ?? [])].some((el) => el.tagName !== 'IMG' || el.complete),
    { timeout: 30000 },
    root,
  );

const SCENES = {
  async 'm01-invitation'(browser) {
    const page = await open(browser, null);
    await go(page, '/invitation?token=demo');
    await page.type('#displayName', 'Léa – clarinette');
    await save(page, 'm01-invitation');
  },
  async 'm02-connexion'(browser) {
    const page = await open(browser, null);
    await go(page, '/connexion');
    await page.type('#email', 'lea@exemple.test');
    await save(page, 'm02-connexion');
    await page.click('button[type=submit]');
    await page.waitForSelector('.j6n-callout');
    await save(page, 'm03-connexion-envoye');
  },
  async 'm04-catalogue'(browser) {
    const page = await open(browser, LEA);
    await go(page, '/catalogue');
    await save(page, 'm04-catalogue');
  },
  async 'm05-morceau'(browser) {
    const page = await open(browser, LEA, { ...DESKTOP, height: 1180 });
    await go(page, '/catalogue/p-saints');
    await save(page, 'm05-morceau', {}, [
      ['section.instrument h2'],
      ['section.instrument h3'],
      ['section.instrument a.j6n-btn', 'PDF vertical'],
      ['section.instrument app-share-pdf'],
      ['section.instrument a.j6n-btn', 'MusicXML'],
      ['section.instrument button', 'Aperçu'],
    ]);
    await click(page, 'button', 'Aperçu');
    await scoreReady(page, '.preview');
    await pause(800);
    await saveElement(page, (await page.$$('section.instrument'))[0], 'm06-morceau-apercu');
  },
  async 'm07-telephone'(browser) {
    const page = await open(browser, LEA, PHONE);
    await go(page, '/catalogue/p-saints');
    await save(page, 'm07-telephone-morceau');
  },
  async 'm21-programme'(browser) {
    const page = await open(browser, LEA, { ...DESKTOP, height: 900 });
    await go(page, '/programmes/prog-fete');
    await save(page, 'm21-programme', {}, [
      ['app-instrument-picker'],
      ['.downloads a.j6n-btn', 'PDF vertical'],
      ['.pieces'],
      ['a.j6n-btn', 'Modifier'],
    ]);
  },
  async 'm08-depot'(browser) {
    const page = await open(browser, LEA, { ...DESKTOP, height: 1400 });
    await go(page, '/depots/nouveau');
    await (await page.$('input[type=file]')).uploadFile(`${__dirname}/data/saints-clarinette-1.jpg`);
    await page.type('#title', 'When the Saints Go Marching In');
    await page.type('#composer', 'Traditionnel');
    await page.select('#instrument', 'clarinette-sib');
    await page.select('#pupitre', '1: 1');
    await page.click('.j6n-accordion__trigger');
    await save(page, 'm08-depot', { fullPage: true }, [
      ['.j6n-upload'],
      ['fieldset legend', 'Morceau'],
      ['fieldset legend', 'Partie'],
      ['.j6n-accordion__trigger'],
      ['label.j6n-check'],
    ]);
  },
  async 'm09-traitement'(browser) {
    const page = await open(browser, LEA);
    await go(page, '/depots/susanna');
    await pause(1500);
    await save(page, 'm09-traitement');
  },
  async 'm10-relecture'(browser) {
    const page = await open(browser, LEA, { ...DESKTOP, height: 1000 });
    await go(page, '/depots/saints-cl1');
    await pause(1500);
    await save(page, 'm10-relecture-pdf');
    await page.click('.j6n-accordion__trigger');
    await page.click('label[for="view-apercu"]');
    await scoreReady(page, '.job-preview');
    await pause(1000);
    await save(page, 'm11-relecture-notes', {}, [
      ['.preview-bar .j6n-segmented'],
      ['.preview-bar button', 'Comparer'],
      ['.player'],
      ['.j6n-accordion'],
      ['.facts'],
    ]);
    await saveElement(page, '.job-details', 'm12-relecture-actions', 16, [
      ['.actions button', 'Publier'],
      ['.actions button', 'Ajuster'],
      ['.actions button', 'Corriger l’en-tête'],
      ['.actions button', 'Corriger les notes'],
      ['.actions .download'],
      ['.actions a', 'Télécharger le MusicXML'],
      ['.actions label.correct'],
    ]);
    // comparer en plein écran
    await click(page, 'button', 'Comparer avec');
    await page.waitForSelector('dialog[open] app-original-pages img');
    await pause(1500);
    await save(page, 'm13-comparer');
    await page.keyboard.press('Escape');
    await pause(500);
    await click(page, '.issues button', 'Voir sur');
    await page.waitForSelector('dialog[open] app-original-pages img');
    await pause(1500);
    await save(page, 'm14-voir-original');
  },
  async 'm15-editeur'(browser) {
    const page = await open(browser, LEA, { ...DESKTOP, height: 860 });
    await go(page, '/depots/saints-cl1');
    await page.click('.j6n-accordion__trigger');
    await click(page, '.issues button', 'Corriger');
    await page.waitForSelector('app-note-editor dialog[open] .selected', { timeout: 60000 });
    await pause(1500);
    await save(page, 'm15-editeur', {}, [
      ['.selection'],
      ['.control', 'Note'],
      ['.control', 'Octave'],
      ['.control', 'Altération'],
      ['.control', 'Figure'],
      ['.control', 'Ajouter'],
      ['.footer'],
      ['.score-scroll'],
      ['app-original-pages'],
    ]);
    // la blanche pointée reste choisie : on ajoute une note après, puis on en fait une noire sans point
    await page.keyboard.press('+');
    await pause(600);
    await page.keyboard.press('5');
    await pause(600);
    await page.keyboard.press('.');
    await pause(1200);
    await save(page, 'm16-editeur-corrige');
  },
  async 'm17-mise-en-page'(browser) {
    const page = await open(browser, LEA, { ...DESKTOP, height: 1640 });
    await go(page, '/depots/saints-cl1');
    await click(page, 'button', 'Ajuster la mise en page');
    await scoreReady(page, 'app-layout-editor');
    await pause(1500);
    await save(page, 'm17-mise-en-page', {}, [
      ['app-layout-editor .j6n-segmented'],
      ['app-layout-editor .single-page'],
      ['label[for="layout-staff"]'],
      ['label[for="layout-spacing"]'],
      ['label[for="layout-measures"]'],
      ['app-layout-editor .pages'],
      ['app-layout-editor button', 'Regraver'],
    ]);
  },
  async 'm18-fichier'(browser) {
    const page = await open(browser, LEA, { ...DESKTOP, height: 1000 });
    await go(page, '/depots/file-cl2');
    await pause(1200);
    await saveElement(page, 'section.j6n-container > header', 'm18-fichier', 24, [
      ['app-file-parts .j6n-pagination'],
      ['app-file-actions label.j6n-check'],
      ['app-file-actions button', 'Publier'],
      ['app-file-actions a', 'Télécharger'],
      ['section.j6n-container > header > div app-confirm-button'],
    ]);
  },
  async 'm19-depots'(browser) {
    const page = await open(browser, LEA);
    await go(page, '/depots');
    await save(page, 'm19-depots');
  },
  async 'm20-essai'(browser) {
    const page = await open(browser, null, { ...DESKTOP, height: 900 });
    await go(page, '/essai/demo');
    await pause(1500);
    await save(page, 'm20-essai');
  },
  async 'a01-admin'(browser) {
    const page = await open(browser, CAMILLE, { ...DESKTOP, height: 1150 });
    await go(page, '/admin');
    await save(page, 'a01-admin', { fullPage: true }, [
      ['.invite-form'],
      ['table caption', 'Invitations en attente'],
      ['td[data-label="Rôle"] select'],
      ['td[data-label="Accès"] .j6n-toggle'],
      ['tr.inactive'],
      ['td.actions app-confirm-button button', 'Supprimer'],
    ]);
    await page.type('#invite-email', 'nora@exemple.test');
    await page.click('.invite-form button[type=submit]');
    await page.waitForSelector('.j6n-alert--success');
    const union = await page.evaluate(() => {
      const top = document.querySelector('.j6n-alert--success').getBoundingClientRect();
      const card = document.querySelector('section.j6n-container > section.j6n-card').getBoundingClientRect();
      return { x: card.left - 24, y: top.top - 24 + window.scrollY, width: card.width + 48, height: card.bottom - top.top + 48 };
    });
    await pause(400);
    await page.screenshot({ path: `${OUT}/a02-invitation-envoyee.png`, clip: union });
    console.log('✓ a02-invitation-envoyee');
  },
  async 'a03-depots'(browser) {
    const page = await open(browser, CAMILLE, { ...DESKTOP, height: 900 });
    await go(page, '/depots');
    await save(page, 'a03-depots');
  },
  async 'a04-retirer'(browser) {
    const page = await open(browser, CAMILLE, { ...DESKTOP, height: 1000 });
    await go(page, '/catalogue/p-saints');
    await click(page, 'app-confirm-button button', 'Retirer');
    await pause(400);
    await saveElement(page, (await page.$$('section.instrument'))[0], 'a04-retirer', 16, [
      ['section.instrument app-confirm-button button', 'Confirmer'],
    ]);
  },
  async 'a06-supprimer'(browser) {
    const page = await open(browser, CAMILLE, { ...DESKTOP, height: 1150 });
    await go(page, '/admin');
    const row = await page.evaluateHandle(() =>
      [...document.querySelectorAll('tbody tr')].find((tr) => tr.textContent.includes('Inès')),
    );
    await (await row.$('td.actions button')).click();
    await saveElement(page, row, 'a06-supprimer', 2, [
      ['td.actions app-confirm-button button', 'Supprimer le compte'],
    ]);
  },
  async 'a05-telephone'(browser) {
    const page = await open(browser, CAMILLE, PHONE);
    await go(page, '/admin');
    await page.evaluate(() => document.querySelector('#members-title').scrollIntoView());
    await save(page, 'a05-telephone-membres');
  },
};

(async () => {
  const browser = await launch(['--hide-scrollbars', '--autoplay-policy=no-user-gesture-required']);
  try {
    for (const [name, scene] of Object.entries(SCENES)) {
      if (!name.includes(only)) continue;
      try {
        await scene(browser);
      } catch (error) {
        console.log('✗', name, error.message.split('\n')[0]);
      }
    }
  } finally {
    await browser.close();
  }
})();
