const fs = require('fs');
const path = require('path');

const manager = path.resolve(__dirname, '../manager');
const assets = path.join(manager, 'web/score/assets');
const { bundledScores, layoutPath } = require('./scripts/bundled-scores');
const scores = bundledScores();
for (const score of Object.values(scores)) {
  score.bundled = fs.existsSync(layoutPath(score));
}
const catalog = Object.fromEntries(Object.values(scores).map(({ musicxml, ...score }) => [
  score.id, { ...score, local: true },
]));

module.exports = {
  chainWebpack(config) {
    config.plugin('define').tap(([definitions]) => [{
      ...definitions,
      __TV_SCORES__: JSON.stringify(catalog),
    }]);
  },
  configureWebpack: {
    plugins: [{
      apply(compiler) {
        compiler.hooks.emit.tap('SheetMusicRenderer', compilation => {
          for (const name of ['opensheetmusicdisplay.min.js', 'opensheetmusicdisplay.min.js.LICENSE.txt']) {
            const data = fs.readFileSync(path.join(assets, name));
            compilation.assets['static/score/' + name] = { source: () => data, size: () => data.length };
          }
          for (const score of Object.values(scores)) {
            const emitPart = (suffix, value) => {
              const data = Buffer.from('document.currentScript.scoreLayout=' + JSON.stringify(value) + ';');
              compilation.assets['static/score/' + score.id + suffix + '.js'] = { source: () => data, size: () => data.length };
            };
            emitPart('-xml', { version: score.version, musicxml: score.musicxml });
            const file = layoutPath(score);
            if (!fs.existsSync(file)) {
              compilation.warnings.push(new Error(score.id + ' 将使用设备排版，可运行 npm run generate:layouts 预排'));
              continue;
            }
            const { screens, ...index } = JSON.parse(fs.readFileSync(file, 'utf8'));
            emitPart('', { ...index, screenCount: screens.length });
            screens.forEach((markup, screen) => emitPart('-screen-' + screen, { key: index.key, markup }));
          }
        });
      },
    }],
  },
};
