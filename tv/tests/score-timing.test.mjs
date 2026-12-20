import test from 'node:test';
import assert from 'node:assert/strict';
import { eventAt, interpolate, recordingMap, screenAt, tempoMap } from '../src/utils/scoreTiming.js';
import { recordingCalibration } from '../src/data/scoreRecordings.js';
import { readFileSync } from 'node:fs';

test('triplets, held notes and rests meet at the same cursor boundary', () => {
  const events = [1 / 3, 2 / 3, 1, 3.5, 4].map(end => ({ end }));
  assert.equal(eventAt(events, 1 / 3 - Number.EPSILON), 1);
  assert.equal(eventAt(events, 0.95), 2);
  assert.equal(eventAt(events, 1), 3);
  assert.equal(eventAt(events, 3.499), 3);
  assert.equal(eventAt(events, 4), 4);
});

test('a tempo or beat-unit change takes effect at the corresponding page without accumulating drift', () => {
  const events = [{ page: 0, end: 2 }, { page: 0, end: 4 }, { page: 1, end: 6 }, { page: 0, end: 10 }];
  const pages = [{ bpm: 60, beatDenominator: 4 }, { bpm: 120, beatDenominator: 8 }];
  const tempo = tempoMap(events, pages);
  assert.deepEqual(tempo, [[0, 0], [4, 4], [6, 6], [10, 10]]);
  pages[1].beatDenominator = 4;
  const edited = tempoMap(events, pages);
  assert.deepEqual(edited, [[0, 0], [4, 4], [6, 5], [10, 9]]);
  assert.equal(interpolate(edited, 4.5, true), 5);
  assert.equal(interpolate(edited, 5), 4.5);
  assert.equal(recordingMap(edited, null, 0), null);
  assert.deepEqual(recordingMap(edited, null, 18), [[0, 0], [4, 8], [6, 10], [10, 18]]);
});

test('long pages split into balanced screens and short pages stay intact', () => {
  for (const [lines, expected] of [[4, [4]], [7, [4, 3]], [10, [5, 5]], [11, [4, 4, 3]]]) {
    const screens = [];
    for (let i = 0; i < lines; i++) {
      const screen = screenAt(i, lines);
      screens[screen] = (screens[screen] || 0) + 1;
    }
    assert.deepEqual(screens, expected);
  }
});

test('the two 新春乐 recordings use their own count-in, repetitions and page landmarks', () => {
  const file = new URL('../../manager/scores/work-1/manifest.json', import.meta.url);
  const { xmlHash } = JSON.parse(readFileSync(file, 'utf8'));
  const original = { sourcePath: '/public/uploads/accompaniments/20261213163053_心弦-新春乐原速伴奏.mp3' };
  const slower = { sourcePath: '/public/uploads/accompaniments/20261213163109_心弦-新春乐（0.8）伴奏.mp3' };
  const a = recordingCalibration(xmlHash, original);
  const b = recordingCalibration(xmlHash, slower);
  assert.equal(interpolate(a, 3, true), 0);
  assert.equal(interpolate(a, 14.38, true), 24);
  assert.equal(interpolate(a, 108), 51.99);
  assert.equal(interpolate(a, 236), 114.5);
  assert.ok(Math.abs(interpolate(b, 108) - 65) < 0.05);
  assert.ok(Math.abs(interpolate(b, 236) - 143.14) < 0.05);
  for (let beat = 0; beat <= 356; beat += 0.25) {
    assert.ok(Math.abs(interpolate(b, interpolate(b, beat), true) - beat) < 1e-6);
  }
  assert.equal(recordingCalibration(xmlHash, { src: 'other.mp3' }), null);
  assert.equal(recordingCalibration('new-edition', slower), null);
});
