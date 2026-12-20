// Positions are quarter notes in performance order, including repeat passes.
// Keeping tempo out of the MusicXML event list lets speed change between ticks.
export function eventAt(events, quarter) {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if (events[middle].end <= quarter + 1e-7) lo = middle + 1;
    else hi = middle;
  }
  return Math.min(lo, events.length - 1);
}

export function screenAt(line, total) {
  return Math.floor(line * Math.ceil(total / 5) / total);
}

// Each point pairs a score position with the elapsed seconds of a particular
// recording. Interpolate in either direction for audio following and seeking.
export function interpolate(points, value, reverse = false) {
  const x = reverse ? 1 : 0;
  const y = 1 - x;
  if (value <= points[0][x]) return points[0][y];
  for (let i = 1; i < points.length; i++) {
    const b = points[i];
    if (value > b[x]) continue;
    const a = points[i - 1];
    return a[y] + (b[y] - a[y]) * (value - a[x]) / (b[x] - a[x]);
  }
  return points[points.length - 1][y];
}

export function tempoMap(events, pages) {
  const points = [[0, 0]];
  let start = 0;
  let time = 0;
  for (let i = 0; i < events.length; i++) {
    const entry = events[i];
    if (events[i + 1] && entry.page === events[i + 1].page) continue;
    const page = pages[entry.page];
    const denominator = page.beatDenominator || page.beat_denominator || 4;
    time += (entry.end - start) * 60 / (page.bpm || 80) * denominator / 4;
    start = entry.end;
    points.push([start, time]);
  }
  return points;
}

export function recordingMap(tempo, calibration, duration) {
  if (calibration) return calibration;
  if (!(duration > 0 && Number.isFinite(duration))) return null;
  const scale = duration / tempo[tempo.length - 1][1];
  return tempo.map(([beat, time]) => [beat, time * scale]);
}
