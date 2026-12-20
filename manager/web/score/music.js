// Units are quarter notes until a page tempo is applied. Keep engraving entries
// distinct from sounding notes: a double stop shares a cursor, a tie shares an attack.
const steps = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const number = (node, selector, fallback = 0) => Number(node.querySelector(selector)?.textContent ?? fallback);

function readTone(note, fifths) {
    const pitch = note.querySelector("pitch");
    const step = pitch.querySelector("step").textContent;
    const octave = number(pitch, "octave");
    const midi = 12 * (octave + 1) + steps[step] + number(pitch, "alter");
    const next = "CDEFGABC"["CDEFGAB".indexOf(step) + 1];
    const key = (fifths < 0 ? "BEADGCF" : "FCGDAEB").slice(0, Math.abs(fifths));
    const upper = 12 * (octave + 1 + Number(next === "C")) + steps[next]
        + (key.includes(next) ? Math.sign(fifths) : 0);
    return {
        midi, upper,
        tieIn: !!note.querySelector('tie[type="stop"]'),
        tieOut: !!note.querySelector('tie[type="start"]'),
    };
}

function readEntries(measure, divisions, fifths) {
    const entries = [];
    let graceCount = 0;
    for (const node of measure.querySelectorAll(":scope > note")) {
        if (node.querySelector("chord")) {
            const principal = entries[entries.length - 1];
            principal.tones.push(readTone(node, fifths));
            principal.notations.push(node);
            continue;
        }
        const grace = !!node.querySelector("grace");
        let beats = number(node, "duration") / divisions;
        if (grace) {
            graceCount++;
        } else if (graceCount) {
            // Grace notes take a short slice from the next attack, never extra bar time.
            const slice = Math.min(0.125, beats / (graceCount * 3));
            for (const entry of entries.slice(-graceCount)) entry.beats = slice;
            beats -= slice * graceCount;
            graceCount = 0;
        }
        const rest = !!node.querySelector("rest");
        entries.push({
            beats, grace, rest, notations: [node],
            tones: rest ? [] : [readTone(node, fifths)],
            detached: !!node.querySelector("staccato, staccatissimo"),
            accent: !!node.querySelector("accent, strong-accent"),
            trill: !!node.querySelector("trill-mark"),
            tremolo: number(node, "tremolo"),
        });
    }
    if (graceCount || entries.some(entry => !(entry.beats > 0))) {
        throw new Error("音符时值或装饰音分组无效");
    }
    return entries;
}

export function parseScore(xml, pages) {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror") || doc.querySelectorAll("part").length !== 1) {
        throw new Error("需要单声部 MusicXML 文件");
    }
    const bars = [];
    const rows = [];
    let divisions = 0;
    let fifths = 0;
    let page = 0;
    let line = 0;
    for (const measure of doc.querySelectorAll("part > measure")) {
        const pageBreak = measure.querySelector('print[new-page="yes"]');
        if (bars.length && pageBreak) {
            page++;
            line = 0;
        } else if (bars.length && measure.querySelector('print[new-system="yes"]')) {
            line++;
        }
        if (!pages[page] || line + 1 >= pages[page].cuts.length) throw new Error("谱面分行和清图不一致");
        const lastRow = rows[rows.length - 1];
        if (!lastRow || lastRow.line !== line || lastRow.page !== page) {
            rows.push({ page, line, bars: [] });
        }
        divisions = number(measure, "divisions", divisions);
        fifths = number(measure, "fifths", fifths);
        const repeat = measure.querySelector('repeat[direction="backward"]');
        const bar = {
            number: bars.length + 1, page, line, fifths, measure,
            entries: readEntries(measure, divisions, fifths),
            multipleRest: number(measure, "multiple-rest"),
            forward: !!measure.querySelector('repeat[direction="forward"]'),
            backward: repeat ? Number(repeat.getAttribute("times") || 2) : 0,
        };
        rows[rows.length - 1].bars.push(bar);
        bars.push(bar);
    }
    if (!bars.length || rows.length !== pages.reduce((sum, p) => sum + p.cuts.length - 1, 0)) {
        throw new Error("电子谱页数或行数与照片不一致");
    }
    return { doc, bars, rows, pages };
}

export function playOrder(bars) {
    const order = [];
    let repeatFrom = 0;
    for (const [i, bar] of bars.entries()) {
        if (bar.forward) repeatFrom = i;
        order.push({ bar, pass: 1 });
        if (bar.backward) {
            if (!Number.isInteger(bar.backward) || bar.backward < 2 || bar.backward > 16) {
                throw new Error("反复次数无效");
            }
            for (let pass = 2; pass <= bar.backward; pass++) {
                for (const repeated of bars.slice(repeatFrom, i + 1)) order.push({ bar: repeated, pass });
            }
            repeatFrom = i + 1;
        }
    }
    return order;
}

export function timeline(score, overrideBpm = 0) {
    const events = [];
    const sounds = [];
    const ties = new Map();
    let seconds = 0;
    for (const { bar, pass } of playOrder(score.bars)) {
        const bpm = overrideBpm || score.pages[bar.page].bpm || 80;
        const beat = 60 / bpm;
        for (const entry of bar.entries) {
            const end = seconds + entry.beats * beat;
            const event = { entry, bar, pass, bpm, start: seconds, end };
            events.push(event);
            for (const tone of entry.tones) {
                let sound = ties.get(tone.midi);
                if (tone.tieIn) {
                    if (!sound) throw new Error(`第 ${bar.number} 小节延音线不匹配`);
                    sound.end = end;
                    ties.delete(tone.midi);
                } else {
                    sound = {
                        start: seconds, end, midi: tone.midi, upper: tone.upper,
                        volume: (entry.accent ? 1 : 0.82) / Math.sqrt(entry.tones.length),
                        detached: entry.detached, trill: entry.trill,
                        strokes: entry.tremolo ? 2 ** entry.tremolo : 1,
                    };
                    sounds.push(sound);
                }
                if (tone.tieOut) ties.set(tone.midi, sound);
            }
            seconds = end;
        }
    }
    if (ties.size) throw new Error("延音线缺少终点");
    return { events, sounds, duration: seconds };
}

export function eventIndex(events, time) {
    let lo = 0;
    let hi = events.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (events[mid].end <= time) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}
