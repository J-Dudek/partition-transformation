// Cadres des mesures sur l'original (fractions de la page découpée), comme le worker les lit
// dans le projet Audiveris : rendu du SVG à la largeur de l'image, puis découpe.
const { launch } = require('./browser.cjs');
const fs = require('fs');
const D = process.argv[2];
const { width, crop } = JSON.parse(fs.readFileSync(`${D}/original-crop.json`, 'utf8'));
(async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 1800 });
    const svg = fs.readFileSync(`${D}/original.svg`, 'utf8');
    await page.setContent(`<style>body{margin:0}svg{display:block;width:${width}px;height:auto}</style>${svg}`);
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll('g.measure')].map((measure, index) => {
        const r = measure.querySelector('g.staff').getBoundingClientRect();
        return { measure: index + 1, left: r.left, top: r.top, width: r.width, height: r.height };
      }),
    );
    const [x0, y0, x1, y1] = crop;
    const round = (v) => Math.round(v * 10000) / 10000;
    const measures = boxes.map((b) => ({
      measure: b.measure,
      page: 1,
      x: round((b.left - x0) / (x1 - x0)),
      y: round((b.top - y0) / (y1 - y0)),
      width: round(b.width / (x1 - x0)),
      height: round(b.height / (y1 - y0)),
    }));
    fs.writeFileSync(`${D}/measures.json`, JSON.stringify(measures));
    console.log(measures.length, measures[9]);
  } finally {
    await browser.close();
  }
})();
