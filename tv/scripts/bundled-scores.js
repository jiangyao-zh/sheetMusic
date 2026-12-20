const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const manager = path.resolve(__dirname, '../../manager');
const library = path.join(manager, 'scores');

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

const layoutDir = path.resolve(__dirname, '../node_modules/.cache/score-layout');

function layoutPath(score) {
  const hash = crypto.createHash('sha256').update(JSON.stringify([score.id, score.version, score.pages]));
  for (const file of [
    'manager/web/score/engrave.js', 'manager/web/score/music.js',
    'manager/web/score/assets/opensheetmusicdisplay.min.js',
    'tv/src/utils/scoreLayout.js', 'tv/src/utils/scoreTiming.js',
  ]) hash.update(fs.readFileSync(path.resolve(__dirname, '../..', file)));
  return path.join(layoutDir, score.id + '-' + hash.digest('hex') + '.js');
}

module.exports = { bundledScores, layoutPath };
