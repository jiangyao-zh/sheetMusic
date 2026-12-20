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

// Keep the original score coordinates for seeking and animation. Only the
// metronome compresses the span of a printed multi-measure rest to one bar.
export function practiceTempoMap(events, pages) {
  const points = [[0, 0]];
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const group = restGroupWindow(events, i);
    const page = pages[event.page];
    const beatSeconds = 60 / (page.bpm || 80);
    const denominator = page.beatDenominator || page.beat_denominator || 4;
    const [start, time] = points[points.length - 1];
    if (group && group.first === i) {
      const beats = page.beatsPerBar || page.beatNumerator || page.beat_numerator || 4;
      const before = (group.start - start) * denominator / 4;
      const groupTime = time + before * beatSeconds;
      if (group.start > start) points.push([group.start, groupTime]);
      points.push([group.end, groupTime + beats * beatSeconds]);
      i = group.last;
    } else if (events[i + 1]?.page !== event.page) {
      points.push([event.end, time + (event.end - start) * denominator / 4 * beatSeconds]);
    }
  }
  return points;
}

export function practicePulse(points, quarter, bpm) {
  let segment = points.length - 2;
  while (segment > 0 && points[segment][0] > quarter + 1e-7) segment--;
  const elapsed = interpolate(points, quarter) - points[segment][1];
  return { segment, beat: Math.max(0, elapsed * bpm / 60) };
}

export function recordingMap(tempo, calibration, duration) {
  if (calibration) return calibration;
  if (!(duration > 0 && Number.isFinite(duration))) return null;
  const scale = duration / tempo[tempo.length - 1][1];
  return tempo.map(([beat, time]) => [beat, time * scale]);
}

export function missedVisualNotes(events, from, to, map) {
  if (from == null || to - from < 2 || to - from > 12) return [];
  if (interpolate(map, events[to].start) - interpolate(map, events[from].end) > 0.35) return [];
  const indices = [];
  for (let i = from + 1; i < to; i++) {
    const event = events[i];
    if (!event.rest && event.end - event.start <= 0.25 + 1e-7) indices.push(i);
  }
  return indices;
}

export function restProgress(event, quarter, denominator) {
  if (!event.fullRest) return null;
  const scale = denominator / 4;
  const beats = Math.max(1, Math.ceil((event.end - event.start) * scale - 1e-7));
  const beat = Math.min(beats, Math.max(1, Math.floor((quarter - event.start) * scale + 1e-7) + 1));
  return { beat, beats };
}

export function restGroupWindow(events, index) {
  const event = events[index];
  const group = event?.fullRest && event.restGroup;
  if (!group || group[1] < 2) return null;
  const first = index - group[0] + 1;
  const last = first + group[1] - 1;
  const start = events[first];
  const end = events[last];
  if (!start?.fullRest || !end?.fullRest || start.pass !== event.pass || end.pass !== event.pass
      || start.bar !== event.bar - group[0] + 1 || end.bar !== start.bar + group[1] - 1) return null;
  return { first, last, start: start.start, end: end.end };
}
