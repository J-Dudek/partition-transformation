// Chrome sans fenêtre, pour les captures et l'impression des guides. CHROME : chemin du navigateur,
// sinon le premier de Google Chrome ou Chromium installé.
const fs = require('fs');
const puppeteer = require('puppeteer-core');

const CANDIDATES = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

function executablePath() {
  const found = process.env.CHROME ?? CANDIDATES.find((file) => fs.existsSync(file));
  if (!found) throw new Error(`Chrome introuvable : indiquez son chemin dans CHROME (essayés : ${CANDIDATES.join(', ')})`);
  return found;
}

/** @param {string[]} args options de Chrome en plus des habituelles */
function launch(args = []) {
  return puppeteer.launch({ executablePath: executablePath(), headless: true, args: ['--no-first-run', ...args] });
}

module.exports = { launch };
