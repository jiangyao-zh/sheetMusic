const path = require('path');
const fs = require('fs');
const { bundledScores, layoutPath } = require('./bundled-scores');

// Give the same ES modules used in renderjs a real SVG layout engine at build time.
async function engraveScores(scores) {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch(process.env.TV_CHROME_PATH
    ? { executablePath: process.env.TV_CHROME_PATH }
    : { channel: 'chrome' });
  const timeout = setTimeout(() => browser.close(), 45000);
  try {
    const page = await browser.newPage();
    const modules = [
      'manager/web/score/assets/opensheetmusicdisplay.min.js',
      'manager/web/score/engrave.js',
      'manager/web/score/music.js',
      'tv/src/utils/scoreLayout.js',
      'tv/src/utils/scoreTiming.js',
    ];
    await page.route('**/*', route => {
      const name = new URL(route.request().url()).pathname.slice(1);
      if (!name) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
      if (!modules.includes(name)) return route.abort();
      return route.fulfill({ contentType: 'text/javascript', path: path.resolve(__dirname, '../..', name) });
    });
    await page.goto('http://layout.local/');
    await page.addScriptTag({ url: '/' + modules[0] });
    const results = {};
    for (const score of Object.values(scores)) {
      results[score.id] = await page.evaluate(async payload => {
        const { createLayout } = await import('/tv/src/utils/scoreLayout.js');
        return createLayout(payload);
      }, score);
    }
    return results;
  } finally {
    clearTimeout(timeout);
    await browser.close();
  }
}

async function main() {
  const scores = bundledScores();
  const layouts = await engraveScores(scores);
  for (const score of Object.values(scores)) {
    const file = layoutPath(score);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(layouts[score.id]));
    fs.renameSync(file + '.tmp', file);
    console.log(score.id, layouts[score.id].screens.length, '屏');
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
