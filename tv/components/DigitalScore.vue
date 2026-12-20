<template>
  <view
    class="tv-score"
    :notation="score"
    :change:notation="staff.renderScore"
    :position="position"
    :change:position="staff.showPosition"
  ></view>
</template>

<script>
export default {
  props: {
    score: { type: Object, required: true },
    position: { type: Number, default: 0 },
  },
  methods: {
    emitScoreReady(payload) { this.$emit('ready', payload); },
    onSelect(index) { this.$emit('select', index); },
    onFailure(payload) { this.$emit('failed', payload); },
  },
};
</script>

<script module="staff" lang="renderjs">
import { parseScore, playOrder } from '../../manager/web/score/music.js';
import { engrave } from '../../manager/web/score/engrave.js';
import { screenAt } from '@/src/utils/scoreTiming';

let renderer;
function loadRenderer() {
  if (window.opensheetmusicdisplay) return Promise.resolve();
  if (!renderer) {
    renderer = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './static/score/opensheetmusicdisplay.min.js';
      script.onload = resolve;
      script.onerror = () => {
        renderer = null;
        reject(new Error('电子谱组件加载失败'));
      };
      document.head.appendChild(script);
    });
  }
  return renderer;
}

function svgNode(name, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const key of Object.keys(attrs)) node.setAttribute(key, attrs[key]);
  return node;
}

// The band is behind the stave, so it leaves ledger lines and accidentals readable.
// The pointer and the halo follow the actual noteheads, including double stops.
function addMarker(row) {
  const svg = row.querySelector('.engraving');
  const box = svg.viewBox.baseVal;
  const line = svg.querySelector('.staffline');
  const band = svgNode('rect', {
    class: 'tv-band', width: 32, height: box.height - 16, rx: 7, y: box.y + 8,
  });
  const tip = svgNode('path', { class: 'tv-pointer', d: 'M-13 0 H13 L0 14 Z' });
  const ring = svgNode('rect', { class: 'tv-ring', rx: 12, fill: 'none' });
  const marker = svgNode('g', { class: 'tv-marker' });
  marker.append(tip, ring);
  line.insertBefore(band, line.firstChild);
  line.append(marker);
  return { band, marker, ring, tip, top: box.y };
}

function displayNote(entry, markers) {
  const { glyph, x, container } = entry.display;
  const marker = markers.get(container);
  const head = glyph.querySelector(':scope > .vf-note > .vf-notehead');
  const heads = [...glyph.querySelectorAll(':scope > .vf-note > .vf-notehead')];
  const boxes = heads.map(item => item.getBBox());
  const top = head ? Math.min(...boxes.map(b => b.y)) : Number(entry.display.cursor.getAttribute('y')) + 20;
  const bottom = head ? Math.max(...boxes.map(b => b.y + b.height)) : top + 20;
  const start = head ? Math.min(...boxes.map(b => b.x)) : x - 7;
  const end = head ? Math.max(...boxes.map(b => b.x + b.width)) : x + 7;
  const center = (start + end) / 2;
  marker.band.setAttribute('x', center - 16);
  marker.tip.setAttribute('transform', 'translate(' + center + ' ' + marker.top + ')');
  marker.ring.setAttribute('x', start - 6);
  marker.ring.setAttribute('width', end - start + 12);
  marker.ring.setAttribute('y', top - 6);
  marker.ring.setAttribute('height', bottom - top + 12);
  if (marker.ring.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    marker.ring.animate([{ strokeWidth: 5.5 }, { strokeWidth: 3 }], { duration: 140 });
  }
  glyph.classList.add('tv-note-now');
  container.classList.add('tv-current-line');
}

export default {
  methods: {
    async renderScore(payload, old, owner) {
      if (!payload || !payload.musicxml) return;
      const request = this.renderRequest = (this.renderRequest || 0) + 1;
      try {
        await loadRenderer();
        if (request !== this.renderRequest) return;
        const score = parseScore(payload.musicxml, payload.pages);
        const root = this.$el;
        const indexes = new Map();
        const entries = [];
        const events = [];
        let quarter = 0;
        for (const { bar, pass } of playOrder(score.bars)) {
          for (const entry of bar.entries) {
            if (!indexes.has(entry)) indexes.set(entry, []);
            indexes.get(entry).push(entries.length);
            entries.push(entry);
            events.push({
              page: bar.page, line: bar.line, bar: bar.number, pass,
              start: quarter, end: quarter + entry.beats, rest: entry.rest,
            });
            quarter += entry.beats;
          }
        }
        const host = document.createElement('div');
        await engrave(score, host, entry => {
          const matches = indexes.get(entry);
          const pass = events[this.lastIndex] && events[this.lastIndex].pass;
          const current = matches.find(i => events[i].pass === pass);
          owner.callMethod('onSelect', current === undefined ? matches[0] : current);
        });
        if (request !== this.renderRequest) return;
        this.markers = new Map();
        for (const page of host.children) {
          for (const row of page.children) this.markers.set(row, addMarker(row));
        }
        root.textContent = '';
        root.appendChild(host);
        this.entries = entries;
        this.lastIndex = -1;
        owner.callMethod('emitScoreReady', { id: payload.id, events, bars: score.bars.length });
        this.showPosition(this.requestedPosition || 0);
      } catch (error) {
        if (request === this.renderRequest) {
          owner.callMethod('onFailure', { id: payload.id, message: error.message || '五线谱排版失败' });
        }
      }
    },
    showPosition(index) {
      this.requestedPosition = index;
      if (!this.entries || !this.entries[index] || this.lastIndex === index) return;
      const previous = this.entries[this.lastIndex];
      if (previous) {
        previous.display.glyph.classList.remove('tv-note-now');
        previous.display.container.classList.remove('tv-current-line');
      }
      this.lastIndex = index;
      const entry = this.entries[index];
      const row = entry.display.container;
      const page = row.parentNode;
      const total = page.children.length;
      const number = [...page.children].indexOf(row);
      const screen = screenAt(number, total);
      if (this.currentPage !== page || this.currentScreen !== screen) {
        if (this.currentPage) this.currentPage.classList.remove('tv-page-visible');
        this.currentPage = page;
        this.currentScreen = screen;
        page.classList.add('tv-page-visible');
        [...page.children].forEach((item, i) => {
          item.classList.toggle('tv-line-visible', screenAt(i, total) === screen);
        });
      }
      displayNote(entry, this.markers);
    },
  },
  beforeDestroy() {
    this.renderRequest = -1;
    this.markers = null;
    this.entries = null;
    this.currentPage = null;
  },
};
</script>

<style scoped>
.tv-score {
  --follow-line: #eef2e7;
  --follow-band: #d4e2cc;
  --follow-accent: #466d4a;
  --follow-note: #305938;
  flex: 1;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 9px;
  background: #fffdf8;
  color: #141a20;
  position: relative;
}
.tv-score ::v-deep > div,
.tv-score ::v-deep .sheet { height: 100%; width: 100%; }
.tv-score ::v-deep .sheet {
  display: none;
  box-sizing: border-box;
  padding: 1% 1.2%;
  flex-direction: column;
  justify-content: space-evenly;
}
.tv-score ::v-deep .sheet.tv-page-visible { display: flex; }
.tv-score ::v-deep .system {
  width: 100%;
  position: relative;
  border-radius: 8px;
  display: none;
  flex: 0 1 auto;
  min-height: 0;
  max-height: 34%;
}
.tv-score ::v-deep .system.tv-line-visible { display: flex; }
.tv-score ::v-deep .system.tv-current-line { background: var(--follow-line); }
.tv-score ::v-deep .engraving { display: block; width: 100%; height: auto; max-height: 100%; }
.tv-score ::v-deep .annotation { font-family: "Times New Roman", "Songti SC", serif; fill: #111; }
.tv-score ::v-deep .hit { cursor: pointer; fill: transparent; }
@media (hover: hover) {
  .tv-score ::v-deep .hit:hover { fill: rgba(52, 118, 134, 0.09); }
}
.tv-score ::v-deep .tv-marker, .tv-score ::v-deep .tv-band { visibility: hidden; pointer-events: none; }
.tv-score ::v-deep .tv-current-line .tv-marker, .tv-score ::v-deep .tv-current-line .tv-band { visibility: visible; }
.tv-score ::v-deep .tv-band { fill: var(--follow-band); }
.tv-score ::v-deep .tv-pointer { fill: var(--follow-accent); stroke: #fffdf8; stroke-width: 1.5; }
.tv-score ::v-deep .tv-ring { stroke: var(--follow-accent); stroke-width: 3; }
.tv-score ::v-deep .tv-note-now > .vf-note > .vf-notehead path, .tv-score ::v-deep path.tv-note-now {
  fill: var(--follow-note);
  stroke: var(--follow-note);
  stroke-width: 1.7;
}
</style>
