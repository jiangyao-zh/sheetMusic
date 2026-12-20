import test from 'node:test';
import assert from 'node:assert/strict';
import {
  eventAt, interpolate, missedVisualNotes, practicePulse, practiceTempoMap,
  recordingMap, restGroupWindow, restProgress, screenAt, tempoMap,
} from '../src/utils/scoreTiming.js';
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

test('separate full rests retain their note durations and count the beats of each measure', () => {
  for (const beats of [3, 4]) {
    const events = Array.from({ length: 4 }, (_, i) => ({
      start: i * beats, end: (i + 1) * beats, page: 0, fullRest: true,
    }));
    const tempo = tempoMap(events, [{ bpm: 60, beatDenominator: 4 }]);
    assert.deepEqual(practiceTempoMap(events, [{ bpm: 60, beatDenominator: 4 }]), tempo);
    assert.equal(interpolate(tempo, beats * 4), beats * 4);
    for (const event of events) {
      for (let beat = 1; beat <= beats; beat++) {
        assert.deepEqual(restProgress(event, event.start + beat - 1, 4), { beat, beats });
      }
    }
  }
});

test('one printed rest takes one practice bar regardless of count, with full recording time', () => {
  for (const count of [2, 4, 8]) {
    const events = [{ start: 0, end: 3, page: 0 }, ...Array.from({ length: count }, (_, i) => ({
      start: 3 + i * 3, end: 6 + i * 3, page: 0, bar: i + 2, pass: 1,
      rest: true, fullRest: true, restGroup: [i + 1, count],
    }))];
    const end = 3 + count * 3;
    events.push({ start: end, end: end + 0.5, page: 0 });
    for (const bpm of [60, 90, 120]) {
      for (const beatsPerBar of [3, 4]) {
        const pages = [{ bpm, beatsPerBar, beatDenominator: 4 }];
        const practice = practiceTempoMap(events, pages);
        const recording = tempoMap(events, pages);
        const seconds = 60 / bpm;
        assert.ok(Math.abs(interpolate(recording, end) - end * seconds) < 1e-7);
        const exit = interpolate(practice, end);
        assert.ok(Math.abs(exit - (3 + beatsPerBar) * seconds) < 1e-7);
        assert.ok(Math.abs(interpolate(practice, end + 0.5) - exit - seconds / 2) < 1e-7);
        for (let beat = 0; beat < beatsPerBar; beat++) {
          const pos = interpolate(practice, (3 + beat) * seconds, true);
          assert.ok(Math.abs(practicePulse(practice, pos, bpm).beat - beat) < 1e-7);
        }
        assert.equal(eventAt(events, interpolate(practice, exit, true)), count + 1);
        assert.equal(practicePulse(practice, end, bpm).beat, 0);
      }
    }
  }
});

test('visual catch-up only marks brief missed notes and does not move the playback index', () => {
  const events = [
    { start: 0, end: 0.25 }, { start: 0.25, end: 0.5 },
    { start: 0.5, end: 0.75, rest: true }, { start: 0.75, end: 1 },
  ];
  const map = [[0, 0], [1, 0.5]];
  assert.deepEqual(missedVisualNotes(events, 0, 3, map), [1]);
  assert.equal(eventAt(events, 0.75), 3);
  assert.deepEqual(missedVisualNotes(events, 0, 3, [[0, 0], [1, 1]]), []);
});

test('a four-measure rest follows its full recorded interval from any of the four bars', () => {
  const events = Array.from({ length: 4 }, (_, i) => ({
    bar: i + 1, pass: 1, start: i * 3, end: (i + 1) * 3, fullRest: true,
    restGroup: [i + 1, 4],
  }));
  const map = recordingMap([[0, 0], [12, 12], [24, 24]], null, 16);
  for (const [i, event] of events.entries()) {
    const window = restGroupWindow(events, i);
    assert.deepEqual(window, { first: 0, last: 3, start: 0, end: 12 });
    assert.equal(interpolate(map, window.end) - interpolate(map, event.start), 8 - i * 2);
  }
  events[3].pass = 2;
  assert.equal(restGroupWindow(events, 0), null);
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
