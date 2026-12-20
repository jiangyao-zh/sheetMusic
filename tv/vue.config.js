const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const manager = path.resolve(__dirname, '../manager');
const library = path.join(manager, 'scores');
const assets = path.join(manager, 'web/score/assets');

// Use the reviewed MusicXML as the offline seed. Never bundle scans, credentials
// or the manager's instrument samples with the TV renderer.
function bundledScores() {
  const scores = {};
  if (!fs.existsSync(library)) return scores;
  for (const key of fs.readdirSync(library)) {
    if (!/^(sheet|work)-[1-9]\d*$/.test(key)) continue;
    const dir = path.join(library, key);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const musicxml = fs.readFileSync(path.join(dir, 'score.musicxml'), 'utf8');
    const version = crypto.createHash('sha256').update(musicxml).digest('hex');
    if (manifest.id !== key || manifest.xmlHash !== version) {
      throw new Error(`请先校验电子谱 ${key}`);
    }
    scores[key] = {
      id: key,
      version,
      pages: manifest.pages.map(({ id, source, cuts }) => ({ id, source, cuts })),
      musicxml: musicxml.replace(/>\s+</g, '><'),
    };
  }
  return scores;
}

module.exports = {
  chainWebpack(config) {
    config.plugin('define').tap(([definitions]) => [{
      ...definitions,
      __TV_SCORES__: JSON.stringify(bundledScores()),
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
        });
      },
    }],
  },
};
