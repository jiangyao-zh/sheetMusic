const ns = "http://www.w3.org/2000/svg";

function element(tag, attributes) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
}

function label(parent, text, x, y, size = 15) {
    const node = element("text", { x, y, "text-anchor": "middle", "font-size": size, class: "annotation" });
    node.textContent = text;
    parent.append(node);
}

// OSMD 1.9 can omit an explicitly repeated sign when the pitch has already
// changed earlier in the same bar. Reuse its engraved glyph and staff offset.
function preserveAccidentals(entry, glyph, printed) {
    if (entry.tones.length !== 1) return;
    const sign = entry.notations[0].querySelector("accidental")?.textContent;
    if (!sign) return;
    const head = glyph.querySelector(":scope > .vf-note > .vf-notehead").getBBox();
    const modifiers = glyph.querySelector(":scope > .vf-modifiers");
    const mark = [...modifiers.querySelectorAll(":scope > path")].find(path => {
        const box = path.getBBox();
        return box.x < head.x - 3 && box.height > 14;
    });
    if (mark) {
        printed.set(sign, { mark, head });
    } else if (printed.has(sign)) {
        const previous = printed.get(sign);
        const copy = previous.mark.cloneNode(true);
        copy.setAttribute("transform", `translate(${head.x - previous.head.x},${head.y - previous.head.y})`);
        modifiers.append(copy);
    }
}

function placeFingering(line, entry, glyph, x, staffBottom) {
    const notes = entry.notations;
    const below = notes.flatMap(note => [...note.querySelectorAll('fingering[placement="below"]')]).reverse();
    if (below.length) {
        const box = glyph.querySelector(".vf-note").getBBox();
        const y = Math.max(staffBottom, box.y + box.height) + 15;
        below.forEach((finger, i) => label(line, finger.textContent, x, y + 15 * i));
        for (const text of line.querySelectorAll(".vf-text text")) {
            const pos = text.getBBox();
            if (pos.y >= staffBottom && pos.y < y + below.length * 15 && pos.x <= x + 6 && pos.x + pos.width >= x - 6) {
                text.setAttribute("transform", `translate(0,${y + below.length * 15 - pos.y})`);
            }
        }
    }
    const unison = entry.tones.length === 2 && entry.tones[0].midi === entry.tones[1].midi;
    const bow = notes[0].querySelector("down-bow, up-bow");
    if (!bow && !unison) return;
    const digits = [...line.querySelectorAll(".vf-text text")].filter(text => {
        const box = text.getBBox();
        return /^\d$/.test(text.textContent) && Math.abs(box.x + box.width / 2 - x) < 9;
    });
    if (unison && digits.length === 2) {
        const heads = glyph.querySelectorAll(".vf-notehead");
        const y = Math.max(...digits.map(digit => +digit.getAttribute("y")));
        digits.forEach((digit, i) => {
            digit.setAttribute("x", heads[i].getBBox().x + 2);
            digit.setAttribute("y", y);
        });
    }
    if (!bow || !digits.length) return;
    const mark = [...glyph.querySelectorAll(":scope > .vf-modifiers > path")].find(path => {
        const box = path.getBBox();
        return box.height > 9 && box.height < 15 && box.width > 7 && box.width < 14;
    });
    if (!mark) return;
    const box = mark.getBBox();
    const finger = digits[0].getBBox();
    if (finger.y < box.y && box.y - finger.y < 23) {
        mark.setAttribute("transform", `translate(0,${finger.y - box.y - 1})`);
        digits[0].setAttribute("y", box.y + box.height);
    }
}

// The SVG backend draws tr but omits its extension and the violin slide.
function extendOrnaments(line, targets) {
    let trill, slide;
    for (const { entry, glyph, x } of targets) {
        const note = entry.notations[0];
        if (note.querySelector('wavy-line[type="start"]')) {
            trill = glyph.querySelector(".vf-modifiers > path")?.getBBox();
        }
        if (trill && note.querySelector('wavy-line[type="stop"]')) {
            const start = trill.x + trill.width + 2;
            const measure = glyph.closest(".vf-measure");
            const end = measure.querySelector("path").getBBox();
            const next = measure.querySelectorAll(".vf-stavenote")[1];
            const edge = next ? next.getBBox().x : end.x + end.width;
            const steps = Math.floor((edge - start - 6) / 8);
            for (const text of line.querySelectorAll(".vf-text text")) {
                const box = text.getBBox();
                if (box.x > start && box.x < edge && box.y <= trill.y + 5 && box.y + box.height >= trill.y - 3) {
                    text.setAttribute("transform", `translate(0,${trill.y - box.y - box.height - 4})`);
                }
            }
            if (steps > 0) line.append(element("path", {
                d: `M${start} ${trill.y + 1} ` + "q2 -4 4 0 t4 0 ".repeat(steps),
                stroke: "black", "stroke-width": 1.8, fill: "none",
            }));
            trill = null;
        }
        if (note.querySelector('glissando[type="start"]')) {
            slide = glyph.querySelector(".vf-notehead").getBBox();
        }
        if (slide && note.querySelector('glissando[type="stop"]')) {
            const head = glyph.querySelector(".vf-notehead").getBBox();
            line.append(element("line", { x1: slide.x + slide.width + 3, y1: slide.y + 6,
                x2: x - 10, y2: head.y + 4, stroke: "black", "stroke-width": 1.2 }));
            slide = null;
        }
    }
}

// OSMD inserts a reminder of the entire following key after the barline. Some
// printed exercises show only the cancelled accidentals, before the barline.
function keyChange(line, current, following) {
    const reminder = line.querySelector('.vf-measure[id="-1"]');
    if (!reminder) return;
    const cancel = following?.measure.querySelector('key > cancel[location="before-barline"]');
    if (!cancel) {
        reminder.remove();
        return;
    }
    const marks = [...reminder.querySelectorAll(".vf-keysignature > path")];
    const count = Math.abs(Number(cancel.textContent)) - Math.abs(following.fifths);
    const last = line.querySelector(`.vf-measure[id="${current.number}"]`);
    if (!last || count < 1 || count > marks.length) return;
    const end = marks[count - 1].getBBox();
    const edge = end.x + end.width + 6;
    const bars = [...last.children].filter(node => node.localName === "rect");
    const offset = edge - Number(bars[0]?.getAttribute("x"));
    if (!Number.isFinite(offset)) return;
    for (const bar of bars) bar.setAttribute("x", Number(bar.getAttribute("x")) + offset);
    const extra = marks.slice(count);
    let lineEnd = edge + 3;
    // The change from D to G major also prints the new sharp after the barline.
    if (current.fifths === 2 && following.fifths === 1 && extra.length) {
        for (const mark of extra) mark.setAttribute("transform", "translate(8 0)");
        lineEnd = extra[extra.length - 1].getBBox().x + 21;
    } else {
        for (const mark of extra) mark.remove();
    }
    for (const path of reminder.querySelectorAll(":scope > path")) {
        const box = path.getBBox();
        path.setAttribute("d", `M${box.x} ${box.y} H${lineEnd}`);
    }
}

function singleTremolo(note) {
    return note.querySelector('tremolo[type="single"]')?.textContent.trim() === "1"
        && note.querySelector("type")?.textContent === "eighth" && note.querySelector("beam");
}

// VexFlow places beamed stems directly under the measure, outside the note group.
function drawTremolos(measure, entries, glyphs) {
    if (!entries.some(entry => entry.tremolo === 1)) return;
    const stems = [...measure.querySelectorAll(".vf-stem path")].map(path => ({
        base: path.getPointAtLength(0),
        tip: path.getPointAtLength(path.getTotalLength()),
    }));
    for (const [i, entry] of entries.entries()) {
        const beam = singleTremolo(entry.notations[0]);
        if (!beam) continue;
        const head = glyphs[i].glyph.querySelector(".vf-notehead").getBBox();
        const stem = stems.find(({ base }) => base.x >= head.x - 1 && base.x <= head.x + head.width + 1);
        if (!stem) continue;
        const { base, tip } = stem;
        const neighbor = stems[stems.indexOf(stem) + (beam.textContent === "end" ? -1 : 1)];
        const slope = neighbor && neighbor.tip.x !== tip.x
            ? (neighbor.tip.y - tip.y) / (neighbor.tip.x - tip.x) : 0;
        const rise = slope > 0.03 ? 3 : -3;
        const y = tip.y + Math.sign(base.y - tip.y) * 16;
        measure.append(element("path", {
            class: "single-tremolo", fill: "#000", stroke: "none",
            d: `M${tip.x - 9} ${y - rise / 2 - 2.25} l18 ${rise} v4.5 l-18 ${-rise} Z`,
        }));
    }
}

function markEntries(line, row, score) {
    const firstLine = line.querySelector(".vf-measure > path").getBBox();
    const staffTop = firstLine.y;
    const staffBottom = staffTop + 40;
    const targets = [];
    let hidden = 0;
    for (const bar of row.bars) {
        if (hidden > 0) {
            hidden--;
            continue;
        }
        const measure = line.querySelector(`.vf-measure[id="${bar.number}"]`);
        if (!measure) throw new Error(`找不到第 ${bar.number} 小节`);
        if (bar.multipleRest > 1) {
            // A printed multi-measure rest has one glyph and several full bars of silence.
            const glyph = [...measure.querySelectorAll(":scope > path")].pop();
            const box = glyph.getBBox();
            hidden = bar.multipleRest - 1;
            for (let i = 0; i < bar.multipleRest; i++) {
                const entry = score.bars[bar.number - 1 + i].entries[0];
                const x = box.x + box.width * (i + 0.5) / bar.multipleRest;
                targets.push({ entry, glyph, x });
            }
            continue;
        }
        // VexFlow nests grace notes inside the following principal note. Read
        // by notehead x, not DOM creation order, to keep them independently playable.
        const glyphs = [...measure.querySelectorAll(".vf-stavenote")].map(glyph => {
            const heads = glyph.querySelectorAll(":scope > .vf-note > .vf-notehead");
            const box = (heads[0] || glyph).getBBox();
            const x = box.x + box.width / 2;
            if (heads.length < 2) return { glyph, x, center: x };
            const boxes = [...heads].map(head => head.getBBox());
            const center = (Math.min(...boxes.map(b => b.x)) + Math.max(...boxes.map(b => b.x + b.width))) / 2;
            return { glyph, x, center };
        }).sort((a, b) => a.x - b.x);
        if (glyphs.length !== bar.entries.length) throw new Error(`第 ${bar.number} 小节音符和谱面无法对应`);
        drawTremolos(measure, bar.entries, glyphs);
        const printed = new Map();
        for (const [i, entry] of bar.entries.entries()) {
            const { glyph, x } = glyphs[i];
            preserveAccidentals(entry, glyph, printed);
            placeFingering(line, entry, glyph, x, staffBottom);
            targets.push({ entry, ...glyphs[i] });
        }
    }
    const lastBar = row.bars[row.bars.length - 1];
    keyChange(line, lastBar, score.bars[lastBar.number]);
    extendOrnaments(line, targets);
    const words = [...row.bars[0].measure.querySelectorAll("direction-type > words")].map(n => n.textContent);
    if (words.includes("Ⅱ")) label(line, "Ⅱ", targets[0].x, staffBottom + 38, 20);
    if (words.includes("G弦")) label(line, "G弦", firstLine.x + 19, staffTop - 29, 20);
    const bounds = line.getBBox();
    const cursor = element("rect", {
        class: "playhead", y: staffTop - 10, height: 60, width: 2.5, visibility: "hidden",
    });
    line.append(cursor);
    return { bounds, cursor, targets };
}

function createRow(line, row, score, select) {
    const { bounds, cursor, targets } = markEntries(line, row, score);
    const y = Math.floor(bounds.y) - 12;
    const height = Math.ceil(bounds.height) + 25;
    const width = Math.ceil(bounds.width) + 22;
    const container = document.createElement("section");
    container.className = "system";
    const description = `第 ${row.page + 1} 页第 ${row.line + 1} 行`;
    container.setAttribute("aria-label", description);
    const page = score.pages[row.page];
    if (page.url) {
        const top = page.cuts[row.line];
        const bottom = page.cuts[row.line + 1];
        const scan = element("svg", {
            class: "scan", viewBox: `0 ${top} ${page.width} ${bottom - top}`,
            role: "img", "aria-label": `${description}清图`,
        });
        scan.append(element("image", { href: page.url, width: page.width, height: page.height }));
        container.append(scan);
    }
    const svg = element("svg", {
        class: "engraving", viewBox: `${bounds.x - 11} ${y} ${width} ${height}`,
        role: "img", "aria-label": `${description}电子谱`,
    });
    svg.append(line);
    container.append(svg);
    for (const [i, target] of targets.entries()) {
        const { entry, x, glyph } = target;
        const left = i ? (targets[i - 1].x + x) / 2 : x - 13;
        const right = i < targets.length - 1 ? (x + targets[i + 1].x) / 2 : x + 13;
        const hit = element("rect", { class: "hit", x: left, width: right - left, y, height });
        if (select) hit.addEventListener("click", () => select(entry));
        line.append(hit);
        entry.display = { glyph, cursor, x, container, hit, center: target.center ?? x };
    }
    return container;
}

export async function engrave(score, container, select) {
    const stage = document.createElement("div");
    stage.className = "stage";
    stage.style.cssText = "position:absolute;visibility:hidden;left:-10000px;top:0";
    document.body.append(stage);
    try {
        // Keep the complete document intact while engraving so ties, tuplets and
        // key changes are laid out correctly across line and page breaks.
        const xml = score.doc.cloneNode(true);
        for (const mark of xml.querySelectorAll('tremolo[type="single"]')) {
            if (singleTremolo(mark.closest("note"))) mark.remove();
        }
        xml.querySelectorAll('fingering[placement="below"]').forEach(el => el.remove());
        for (const item of xml.querySelectorAll("direction")) {
            if (["Ⅱ", "G弦"].includes(item.querySelector("words")?.textContent)) item.remove();
        }
        for (const bar of xml.querySelectorAll("barline")) {
            if (bar.querySelector("bar-style")?.textContent === "none") bar.remove();
        }
        const renderer = new window.opensheetmusicdisplay.OpenSheetMusicDisplay(stage, {
            backend: "svg", autoResize: false, disableCursor: true, autoBeam: false,
            drawTitle: false, drawComposer: false, drawPartNames: false, drawMeasureNumbers: false,
            newSystemFromXML: true, newPageFromXML: true, fingeringPosition: "auto",
            drawingParameters: "compacttight",
        });
        renderer.EngravingRules.StretchLastSystemLine = true;
        await renderer.load(xml);
        let lines;
        for (const width of [1340, 1540, 1860, 2200, 2800]) {
            stage.style.width = `${width}px`;
            renderer.render();
            lines = [...stage.querySelectorAll("svg > .staffline")];
            if (lines.length === score.rows.length) break;
        }
        if (lines.length !== score.rows.length) throw new Error("排版与清图行数不符");
        const pages = score.pages.map((_, i) => {
            const page = document.createElement("article");
            page.className = "sheet";
            page.dataset.page = i;
            return page;
        });
        for (const [i, row] of score.rows.entries()) {
            pages[row.page].append(createRow(lines[i], row, score, select));
        }
        container.textContent = "";
        container.append(...pages);
    } finally {
        stage.remove();
    }
}
