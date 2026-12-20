import { parseScore, timeline, eventIndex } from "./music.js";
import { engrave } from "./engrave.js";
import { ViolinPlayer } from "./audio.js";

const el = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const paper = el("score");
const player = new ViolinPlayer(update, showError);
let music;
let track;
let active;
let currentEvent;
let selectedPage = -1;
let zoom = 100;
let tempo = 0;

function showError(error) {
    el("message").textContent = error.message || "电子谱加载失败";
}

function clock(seconds) {
    const s = Math.floor(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function selectPage(index) {
    selectedPage = index;
    el("page").value = index;
    el("source").href = music.pages[index].source;
    el("clean").href = music.pages[index].url;
    el("clean").download = `${el("title").textContent}-第${index + 1}页.png`;
}

function follow(display) {
    const { container, cursor } = display;
    const bounds = container.getBoundingClientRect();
    const controls = el("controls").getBoundingClientRect();
    const top = controls.height + 12;
    if (bounds.top < top || bounds.bottom > innerHeight - 8) {
        const target = bounds.height > innerHeight - top ? container.querySelector(".engraving") : container;
        window.scrollBy({ top: target.getBoundingClientRect().top - top, behavior: "instant" });
    }
    const viewport = paper.getBoundingClientRect();
    const x = cursor.getBoundingClientRect().left;
    if (x < viewport.left + 15 || x > viewport.right - 20) {
        paper.scrollLeft += x - viewport.left - viewport.width * 0.23;
    }
}

function update(position) {
    const ended = position >= track.duration;
    const index = eventIndex(track.events, position);
    const current = track.events[index] ?? track.events.at(-1);
    const next = ended || (position === 0 && !player.playing) ? null : current;
    if (active !== next) {
        const previous = active?.entry.display;
        previous?.glyph.classList.remove("playing");
        previous?.cursor.setAttribute("visibility", "hidden");
        active = next;
        if (active) {
            const display = active.entry.display;
            display.glyph.classList.add("playing");
            display.cursor.setAttribute("x", display.x - 1);
            display.cursor.setAttribute("visibility", "visible");
            follow(display);
        }
    }
    el("seek").value = position;
    el("current").textContent = clock(position);
    if (player.playing && currentEvent === current && !el("play").disabled && !ended) return;
    currentEvent = current;
    if (current.bar.page !== selectedPage) selectPage(current.bar.page);
    const rest = current.entry.rest && !ended;
    const pass = current.pass > 1 ? ` · 第 ${current.pass} 遍` : "";
    el("measure").textContent = `第 ${current.bar.number} / ${music.bars.length} 小节${pass}${rest ? " · 休止" : ""}`;
    el("skip").hidden = !rest || !track.events.slice(index + 1).some(item => !item.entry.rest);
    el("play").textContent = player.pending ? "载入中…" : player.playing ? "Ⅱ 暂停" : ended ? "▶ 重播" : "▶ 播放";
    el("play").disabled = player.pending;
    el("restart").disabled = player.pending;
    el("seek").max = track.duration;
    el("seek").value = position;
    el("duration").textContent = clock(track.duration);
    el("tempo").value = current.bpm;
    el("bpm").textContent = current.bpm + " BPM";
    el("reset").disabled = !tempo;
}

function seek(time, play = player.playing || player.pending) {
    el("message").textContent = "";
    if (play) player.play(track, time);
    else player.pause(time);
}

function jump(entry) {
    const matches = track.events.filter(event => event.entry === entry);
    const event = matches.find(item => item.pass === active?.pass) ?? matches[0];
    if (event) seek(event.start, true);
}

function changeTempo(value) {
    // Keep the same fraction of the current note, including a repeated passage.
    const position = player.time;
    const index = eventIndex(track.events, position);
    const old = track.events[index];
    tempo = value;
    track = timeline(music, tempo);
    const next = track.events[index];
    const fraction = old ? (position - old.start) / (old.end - old.start) : 0;
    seek(next ? next.start + fraction * (next.end - next.start) : track.duration);
}

function setZoom(value) {
    zoom = Math.min(200, Math.max(65, value));
    paper.style.setProperty("--scale", zoom / 100);
    el("fit").textContent = `${zoom}%`;
    el("out").disabled = zoom === 65;
    el("in").disabled = zoom === 200;
    if (active) follow(active.entry.display);
}

function compare(enabled) {
    const row = active?.entry.display.container ?? [...paper.querySelectorAll(".system")].find(
        node => node.getBoundingClientRect().bottom > el("controls").getBoundingClientRect().bottom);
    const top = row?.getBoundingClientRect().top;
    paper.classList.toggle("comparing", enabled);
    el("digital").setAttribute("aria-pressed", !enabled);
    el("compare").setAttribute("aria-pressed", enabled);
    if (row) window.scrollBy(0, row.getBoundingClientRect().top - top);
    if (active) follow(active.entry.display);
}

function controls() {
    el("play").onclick = () => player.playing ? player.pause() : seek(player.time, true);
    el("restart").onclick = () => seek(0, true);
    el("stop").onclick = () => {
        player.pause(0);
        paper.scrollLeft = 0;
        window.scrollTo(0, 0);
    };
    el("skip").onclick = () => {
        const index = eventIndex(track.events, player.time);
        const target = track.events.slice(index).find(item => !item.entry.rest);
        if (target) seek(target.start, true);
    };
    el("seek").oninput = event => seek(Number(event.target.value));
    el("tempo").oninput = event => changeTempo(Number(event.target.value));
    el("reset").onclick = () => changeTempo(0);
    el("page").onchange = event => {
        const page = Number(event.target.value);
        const first = track.events.find(item => item.bar.page === page);
        seek(first.start);
        if (!player.playing) paper.children[page].scrollIntoView({ block: "start", inline: "start" });
    };
    el("digital").onclick = () => compare(false);
    el("compare").onclick = () => compare(true);
    el("in").onclick = () => setZoom(zoom + 15);
    el("out").onclick = () => setZoom(zoom - 15);
    el("fit").onclick = () => setZoom(100);
    new ResizeObserver(() => {
        document.documentElement.style.setProperty("--top", el("controls").offsetHeight + 8 + "px");
    }).observe(el("controls"));
    window.addEventListener("scroll", () => {
        if (player.playing || player.pending || music.pages.length < 2) return;
        const targetY = (innerHeight + el("controls").getBoundingClientRect().bottom) / 2;
        const page = [...paper.children].findIndex(item => item.getBoundingClientRect().bottom > targetY);
        if (page >= 0 && page !== selectedPage) selectPage(page);
    }, { passive: true });
    window.addEventListener("pagehide", () => player.pause());
}

async function init() {
    if (params.get("from") === "works") {
        el("back").href = "/web/works.html";
        el("back").textContent = "‹ 返回曲目与伴奏";
    }
    const key = params.get("id");
    if (!/^(work|sheet)-[1-9]\d*$/.test(key)) throw new Error("请从乐谱库选择曲目");
    const token = localStorage.getItem("token");
    const response = await fetch(`/api/scores/${key}`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 401) {
        localStorage.removeItem("token");
        location.replace("/web/login.html");
        return;
    }
    const { data, msg } = await response.json();
    if (!response.ok) throw new Error(msg);
    const title = data.title.replace(/\s+/g, " ").trim();
    document.title = title + " · 电子谱试听";
    el("title").textContent = title;
    el("xml").href = URL.createObjectURL(new Blob([data.musicxml], { type: "application/vnd.recordare.musicxml+xml" }));
    el("xml").download = title + ".musicxml";
    await Promise.all(data.pages.map(async page => {
        const scan = new Image();
        const bytes = Uint8Array.from(atob(page.image), c => c.charCodeAt(0));
        page.url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
        scan.src = page.url;
        await scan.decode();
        page.width = scan.naturalWidth;
        page.height = scan.naturalHeight;
    }));
    for (const [index] of data.pages.entries()) {
        el("page").add(new Option(`第 ${index + 1} / ${data.pages.length} 页`, index));
    }
    el("page").disabled = data.pages.length === 1;
    music = parseScore(data.musicxml, data.pages);
    track = timeline(music);
    await engrave(music, paper, jump);
    controls();
    setZoom(100);
    update(0);
    el("message").textContent = "";
    el("controls").hidden = false;
    el("downloads").hidden = false;
}

init().catch(showError);
