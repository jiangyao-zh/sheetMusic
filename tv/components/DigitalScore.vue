<template>
  <view
    class="tv-score"
    :notation="score"
    :change:notation="staff.renderScore"
    :follow-state="followState"
    :change:follow-state="staff.updateFollow"
    :position="position"
    :change:position="staff.showPosition"
    :cue="countInBeat"
    :change:cue="staff.showCountIn"
  ></view>
</template>

<script>
export default {
  props: {
    score: { type: Object, required: true },
    position: { type: Number, default: 0 },
    countInBeat: { type: Number, default: 0 },
    followState: { type: Object, default: null },
  },
  methods: {
    emitScoreReady(payload) { this.$emit('ready', payload); },
    onSelect(index) { this.$emit('select', index); },
    onFailure(payload) { this.$emit('failed', payload); },
  },
};
</script>

<script module="staff" lang="renderjs">
import { eventAt, interpolate, missedVisualNotes, restGroupWindow } from '@/src/utils/scoreTiming';
import { getScoreLayout, getScoreScreen, preloadFirstScoreScreen } from '@/src/utils/scoreLayout';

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

const MAX_RASTER_PIXELS = 12000000;

function clearRaster(row) {
  const canvas = row.querySelector('.tv-raster');
  if (!canvas) return;
  row.classList.remove('tv-raster-ready');
  canvas.width = canvas.height = 0;
  canvas.remove();
}

function loadSvgImage(svg) {
  const source = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }));
  const image = new Image();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

function staffRasterBounds(svg, ratio) {
  const rect = svg.getBoundingClientRect();
  const row = svg.parentElement.getBoundingClientRect();
  const left = Math.floor(rect.left * ratio);
  const top = Math.floor(rect.top * ratio);
  const box = svg.viewBox.baseVal;
  return {
    ratio,
    width: Math.ceil(rect.right * ratio) - left,
    height: Math.ceil(rect.bottom * ratio) - top,
    contentWidth: rect.width * ratio,
    contentHeight: rect.height * ratio,
    offsetX: rect.left * ratio - left,
    offsetY: rect.top * ratio - top,
    left: left / ratio - row.left,
    top: top / ratio - row.top,
    cssScale: Math.min(rect.width / box.width, rect.height / box.height),
  };
}

async function rasterizeStaff(svg, bounds, isCurrent) {
  const { width, height, ratio, contentWidth, contentHeight, offsetX, offsetY, cssScale } = bounds;
  const factor = [3, 2, 1].find(value => width * height * value * value <= MAX_RASTER_PIXELS);
  if (!factor) return null;

  const copy = svg.cloneNode(true);
  // OSMD already inlines its own paint. Only the TV overrides live outside the SVG.
  for (const path of copy.querySelectorAll('.tv-staff-rule')) {
    path.setAttribute('stroke-width', 0.85 / cssScale);
    path.removeAttribute('vector-effect');
  }
  for (const path of copy.querySelectorAll('.vf-notehead path[fill="#000000"]')) {
    path.setAttribute('stroke', '#000');
    path.setAttribute('stroke-width', '0.6');
  }
  for (const text of copy.querySelectorAll('.annotation')) {
    text.setAttribute('font-family', 'Times New Roman, Songti SC, serif');
    text.setAttribute('fill', '#111');
  }
  copy.querySelectorAll('.hit, .tv-marker').forEach(node => node.remove());
  // Keep the engraving and the live marker in the same coordinates while
  // placing the canvas itself on whole device pixels.
  copy.setAttribute('x', offsetX * factor);
  copy.setAttribute('y', offsetY * factor);
  copy.setAttribute('width', contentWidth * factor);
  copy.setAttribute('height', contentHeight * factor);
  const imageSvg = svgNode('svg', { width: width * factor, height: height * factor });
  imageSvg.append(copy);
  const image = await loadSvgImage(imageSvg);
  if (!isCurrent()) return null;

  const canvas = document.createElement('canvas');
  canvas.className = 'tv-raster';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = width;
  canvas.height = height;
  canvas.style.left = bounds.left + 'px';
  canvas.style.top = bounds.top + 'px';
  canvas.style.width = width / ratio + 'px';
  canvas.style.height = height / ratio + 'px';
  const output = canvas.getContext('2d');
  if (!output) return null;
  if (factor === 1) {
    output.drawImage(image, 0, 0, width, height);
    return canvas;
  }

  const samples = document.createElement('canvas');
  samples.width = width * factor;
  samples.height = height * factor;
  try {
    const context = samples.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, samples.width, samples.height);
    output.imageSmoothingEnabled = true;
    output.imageSmoothingQuality = 'high';
    output.drawImage(samples, 0, 0, width, height);
    return canvas;
  } finally {
    samples.width = samples.height = 0;
  }
}

// The band is behind the stave, so it leaves ledger lines and accidentals readable.
// The pointer follows the actual noteheads, including double stops.
function addMarker(row) {
  const svg = row.querySelector('.engraving');
  const box = svg.viewBox.baseVal;
  const line = svg.querySelector('.staffline');
  svg.setAttribute('width', box.width);
  svg.setAttribute('height', box.height);
  svg.setAttribute('shape-rendering', 'geometricPrecision');
  // Keep the stave and ledger lines legible when a dense row is scaled down.
  // Read the path directly because other score pages are hidden at this point.
  for (const path of line.querySelectorAll('.vf-measure > path[stroke-width="1"]')) {
    const [start, end] = path.getAttribute('d').split('L');
    if (end && start.slice(1).trim().split(/\s+/)[1] === end.trim().split(/\s+/)[1]) {
      path.classList.add('tv-staff-rule');
    }
  }
  const band = svgNode('rect', {
    class: 'tv-band', width: 32, height: box.height - 16, rx: 7, y: box.y + 8,
  });
  const background = svgNode('svg', {
    class: 'tv-band-layer', viewBox: svg.getAttribute('viewBox'), 'aria-hidden': 'true',
  });
  background.append(band);
  svg.before(background);
  const tip = svgNode('path', { class: 'tv-pointer', d: 'M-13 0 H13 L0 14 Z' });
  const marker = svgNode('g', { class: 'tv-marker' });
  marker.append(tip);
  line.append(marker);
  return { band, tip, background, top: box.y, right: box.x + box.width - 14 };
}

function displayNote(container, center, marker) {
  marker.band.setAttribute('x', center - 16);
  marker.tip.setAttribute('transform', 'translate(' + center + ' ' + marker.top + ')');
  container.classList.add('tv-current-line');
}

export default {
  methods: {
    scheduleIdle(callback) {
      this.cancelIdle();
      const run = () => {
        this.idleTask = null;
        callback();
      };
      this.idleTask = window.requestIdleCallback
        ? window.requestIdleCallback(run, { timeout: 350 })
        : setTimeout(run, 32);
    },
    cancelIdle() {
      if (this.idleTask == null) return;
      if (window.cancelIdleCallback) window.cancelIdleCallback(this.idleTask);
      else clearTimeout(this.idleTask);
      this.idleTask = null;
    },
    createScreen(markup) {
      const screen = document.createElement('article');
      screen.className = 'sheet';
      // Only markup serialized by our local engraver is cached.
      screen.innerHTML = markup;
      for (const row of screen.children) this.markers.set(row, addMarker(row));
      this.$el.append(screen);
      return screen;
    },
    loadScreen(index) {
      const { layout, payload, screenLoads } = this;
      if (!screenLoads.has(index)) {
        const load = (async () => {
          if (this.firstScreen?.index === index) {
            const preloaded = this.firstScreen.load;
            this.firstScreen = null;
            const part = await preloaded;
            if (part?.key === layout.key) return part.markup;
          }
          const markup = await getScoreScreen(payload, layout, index);
          if (markup || this.layout !== layout) return markup;
          const recovered = await getScoreLayout(payload, loadRenderer, () => this.layout === layout, false);
          return recovered?.screens[index];
        })().finally(() => screenLoads.delete(index));
        screenLoads.set(index, load);
      }
      return screenLoads.get(index);
    },
    removeScreen(screen) {
      if (!screen) return;
      screen.remove();
      screen.querySelectorAll('.tv-raster-ready').forEach(clearRaster);
    },
    queueStaffRaster() {
      if (!this.currentPage) return;
      this.rasterRevision = (this.rasterRevision || 0) + 1;
      if (this.rasterFrame != null || this.rasterizing) return;
      this.rasterFrame = requestAnimationFrame(() => {
        this.rasterFrame = null;
        this.paintVisibleStaff();
      });
    },
    async paintVisibleStaff() {
      this.rasterizing = true;
      const revision = this.rasterRevision;
      const isCurrent = () => this.rasterRevision === revision && this.$el.isConnected;
      try {
        const ratio = window.devicePixelRatio || 1;
        const rows = this.$el.querySelectorAll('.tv-page-visible .system, .tv-next .system');
        for (const row of rows) {
          if (!isCurrent()) break;
          const svg = row.querySelector('.engraving');
          const bounds = staffRasterBounds(svg, ratio);
          const key = Object.values(bounds).join(':');
          const existing = row.querySelector('.tv-raster');
          if (existing && existing.dataset.rasterBounds === key) continue;
          clearRaster(row);
          if (!bounds.contentWidth || !bounds.contentHeight) continue;
          // Let the compositor present the SVG and process remote key events between rows.
          await new Promise(resolve => requestAnimationFrame(resolve));
          if (!isCurrent()) break;
          try {
            const canvas = await rasterizeStaff(svg, bounds, isCurrent);
            if (!canvas || !isCurrent()) continue;
            canvas.dataset.rasterBounds = key;
            svg.before(canvas);
            row.classList.add('tv-raster-ready');
          } catch (error) {
            // The live SVG stays visible if image decoding or canvas drawing fails.
          }
        }
      } finally {
        this.rasterizing = false;
        if (isCurrent() && !this.nextPage && this.currentScreen + 1 < this.screenCount) {
          this.scheduleIdle(async () => {
            const screen = this.currentScreen + 1;
            try {
              const markup = await this.loadScreen(screen);
              if (!markup || !isCurrent() || screen !== this.currentScreen + 1) return;
              this.nextPage = this.createScreen(markup);
              this.nextPage.classList.add('tv-next');
              this.nextPage.setAttribute('aria-hidden', 'true');
              this.queueStaffRaster();
            } catch (error) {
              // A later turn retries the requested screen.
            }
          });
        } else if (this.rasterRevision !== revision && this.currentPage && this.$el.isConnected) {
          this.queueStaffRaster();
        }
      }
    },
    async renderScore(payload, old, owner) {
      if (!payload || (!payload.local && !payload.musicxml)) return;
      const request = this.renderRequest = (this.renderRequest || 0) + 1;
      const isCurrent = () => request === this.renderRequest;
      try {
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (!isCurrent()) return;
        if (!payload.bundled && this.$el.classList.contains('preparing-score')) {
          await new Promise(resolve => this.scheduleIdle(resolve));
          if (!isCurrent()) return;
        }
        const firstScreen = preloadFirstScoreScreen(payload);
        const layout = await getScoreLayout(payload, loadRenderer, isCurrent);
        if (!layout || !isCurrent()) return;
        this.cancelIdle();
        this.removeScreen(this.currentPage);
        this.removeScreen(this.nextPage);
        this.currentPage = this.nextPage = this.currentRow = null;
        this.currentScreen = -1;
        this.layout = layout;
        this.payload = payload;
        this.firstScreen = firstScreen;
        this.owner = owner;
        this.screenCount = layout.screenCount || layout.screens.length;
        this.screenLoads = new Map();
        this.loadingScreen = null;
        this.wantedIndex = null;
        this.markers = new WeakMap();
        const root = this.$el;
        root.onclick = event => {
          const hit = event.target.closest('.hit[data-events]');
          if (!hit) return;
          const matches = hit.dataset.events.split(',').map(Number);
          const pass = layout.events[this.lastIndex]?.pass;
          const current = matches.find(i => layout.events[i].pass === pass);
          owner.callMethod('onSelect', current === undefined ? matches[0] : current);
        };
        if (!this.onRasterResize) {
          this.onRasterResize = () => {
            this.queueStaffRaster();
            this.placeCountIn();
          };
          window.addEventListener('resize', this.onRasterResize);
          if (typeof ResizeObserver !== 'undefined') {
            this.rasterObserver = new ResizeObserver(this.onRasterResize);
            this.rasterObserver.observe(root);
          }
        }
        this.lastIndex = -1;
        const first = layout.events.findIndex(event => event.page === payload.initialPage);
        await this.drawPosition(Math.max(0, first));
        if (!isCurrent()) return;
        owner.callMethod('emitScoreReady', { id: payload.id, version: payload.version, events: layout.events, bars: layout.bars });

      } catch (error) {
        if (request === this.renderRequest) {
          owner.callMethod('onFailure', { id: payload.id, version: payload.version, message: error.message || '五线谱排版失败' });
        }
      }
    },
    showPosition(index) {
      if (!this.followSample?.active) this.drawPosition(index).catch(this.reportScoreError);
    },
    showCountIn(beat) {
      if (!beat) {
        this.cueBadge?.remove();
        this.cueBadge = null;
        return;
      }
      if (!this.cueBadge) {
        this.cueBadge = document.createElement('div');
        this.cueBadge.className = 'tv-count-in';
        this.cueBadge.setAttribute('aria-live', 'polite');
        this.$el.append(this.cueBadge);
      }
      this.cueBadge.textContent = String(beat);
      this.cueBadge.dataset.beat = String(beat);
      this.placeCountIn();
    },
    placeCountIn() {
      if (!this.cueBadge || !this.currentRow) return;
      const tip = this.markers.get(this.currentRow).tip.getBoundingClientRect();
      const paper = this.$el.getBoundingClientRect();
      const x = tip.left + tip.width / 2 - paper.left;
      const y = tip.top - paper.top;
      const size = Math.max(0, Math.min(paper.height * 0.068, y - 2, 2 * x, 2 * (paper.width - x)));
      Object.assign(this.cueBadge.style, {
        left: x + 'px', top: y + 'px',
        width: size + 'px', height: size + 'px', fontSize: size * 0.7 + 'px',
      });
    },
    reportScoreError(error) {
      if (!this.layout || !this.owner) return;
      const { id, version } = this.payload;
      this.owner.callMethod('onFailure', { id, version, message: error.message || '电子谱加载失败' });
    },
    async drawPosition(index, motion = null) {
      const position = this.layout?.positions[index];
      if (!position) return;
      this.wantedIndex = index;
      // A stalled frame can cross several notes while the same screen is loading.
      while (this.currentScreen !== this.layout.positions[this.wantedIndex].screen) {
        const layout = this.layout;
        const expected = layout.positions[this.wantedIndex].screen;
        let page = this.currentScreen + 1 === expected && this.nextPage;
        if (!page) {
          if (this.loadingScreen === expected) return;
          this.loadingScreen = expected;
          const markup = await this.loadScreen(expected);
          if (this.layout !== layout || this.loadingScreen !== expected) return;
          this.loadingScreen = null;
          if (layout.positions[this.wantedIndex].screen !== expected) return;
          if (!markup) throw new Error('电子谱分屏加载失败');
          page = this.createScreen(markup);
        }
        this.cancelIdle();
        this.removeScreen(this.currentPage);
        if (this.nextPage !== page) this.removeScreen(this.nextPage);
        this.currentPage = page;
        this.nextPage = null;
        this.currentScreen = expected;
        page.classList.remove('tv-next');
        page.removeAttribute('aria-hidden');
        page.classList.add('tv-page-visible');
        for (const row of page.children) row.classList.add('tv-line-visible');
        this.queueStaffRaster();
      }
      index = this.wantedIndex;
      const { row, center } = this.layout.positions[index];
      const currentRow = this.currentPage.children[row];
      const marker = this.markers.get(currentRow);
      if (this.currentRow !== currentRow) this.currentRow?.classList.remove('tv-current-line');
      const target = this.layout.positions[index + 1];
      const ratio = motion?.index === index ? motion.ratio : 0;
      const dest = target?.screen === this.currentScreen && target.row === row ? target.center : marker.right;
      const restCenter = motion?.index === index ? motion.restCenter : null;
      if (this.lastIndex !== index || ratio || restCenter != null || this.moving) {
        displayNote(currentRow, restCenter ?? center + (dest - center) * ratio, marker);
      }
      this.moving = ratio > 0 || restCenter != null;
      this.currentRow = currentRow;
      this.lastIndex = index;
      this.placeCountIn();
    },
    clearAfterimages() {
      this.afterimages?.forEach(mark => mark.remove());
      this.afterimages = [];
    },
    flashMissed(from, to, map) {
      this.clearAfterimages();
      const { events, positions } = this.layout;
      for (const index of missedVisualNotes(events, from, to, map)) {
        const pos = positions[index];
        if (pos.screen !== this.currentScreen) continue;
        const row = this.currentPage.children[pos.row];
        const marker = this.markers.get(row);
        const flash = svgNode('rect', {
          class: 'tv-afterimage', x: pos.center - 10,
          y: marker.top + 8, rx: 6, width: 20, height: marker.band.getAttribute('height'),
        });
        marker.background.prepend(flash);
        this.afterimages.push(flash);
      }
      this.flashDeadline = performance.now() + 60;
    },
    updateFollow(sample) {
      if (!sample?.map) {
        this.followSample = null;
        this.stopVisualFrame();
        this.clearAfterimages();
        if (sample) this.drawPosition(sample.index).catch(this.reportScoreError);
        return;
      }
      const previous = this.followSample;
      this.followSample = sample;
      if (!previous || previous.epoch !== sample.epoch || !sample.active) {
        this.clearAfterimages();
        this.lastVisualIndex = sample.index;
      }
      if (previous?.time !== sample.time || previous?.epoch !== sample.epoch || !previous?.active) {
        this.visualAnchor = performance.now();
      }
      if (!sample.active) {
        this.stopVisualFrame();
        this.drawFollowFrame();
      } else if (this.visualFrame == null) {
        this.visualFrame = requestAnimationFrame(this.drawFollowFrame);
      }
    },
    stopVisualFrame() {
      if (this.visualFrame != null) cancelAnimationFrame(this.visualFrame);
      this.visualFrame = null;
    },
    drawFollowFrame() {
      this.visualFrame = null;
      const { followSample: sample, layout } = this;
      if (!sample || !layout || !layout.events[sample.index]) return;
      const now = performance.now();
      if (this.afterimages?.length && now >= this.flashDeadline) this.clearAfterimages();
      const time = sample.time + (sample.active && !sample.waiting ? Math.min(70, now - this.visualAnchor) / 1000 : 0);
      const quarter = interpolate(sample.map, time, true);
      const index = sample.active ? eventAt(layout.events, quarter) : sample.index;
      const entry = layout.events[index];
      const start = interpolate(sample.map, entry.start);
      const end = interpolate(sample.map, entry.end);
      const ratio = !entry.rest && end - start >= 0.5 - 1e-7
        ? Math.min(1, Math.max(0, (time - start) / (end - start))) : 0;
      const group = !sample.waiting && restGroupWindow(layout.events, index);
      let restCenter = null;
      if (group) {
        const left = layout.positions[group.first];
        const right = layout.positions[group.last];
        if (left.screen === right.screen && left.row === right.row && right.center > left.center) {
          const padding = (right.center - left.center) / (2 * (group.last - group.first));
          const groupStart = interpolate(sample.map, group.start);
          const groupEnd = interpolate(sample.map, group.end);
          const fraction = Math.min(1, Math.max(0, (time - groupStart) / (groupEnd - groupStart)));
          restCenter = left.center - padding + (right.center - left.center + padding * 2) * fraction;
        }
      }
      if (sample.active && index > this.lastVisualIndex + 1) this.flashMissed(this.lastVisualIndex, index, sample.map);
      this.lastVisualIndex = index;
      this.drawPosition(index, { index, ratio, restCenter }).catch(this.reportScoreError);
      if (sample.active) this.visualFrame = requestAnimationFrame(this.drawFollowFrame);
    },
  },
  beforeDestroy() {
    this.renderRequest = -1;
    this.showCountIn(0);
    this.cancelIdle();
    this.stopVisualFrame();
    this.clearAfterimages();
    this.$el.onclick = null;
    this.rasterRevision++;
    if (this.rasterFrame != null) cancelAnimationFrame(this.rasterFrame);
    if (this.onRasterResize) window.removeEventListener('resize', this.onRasterResize);
    if (this.rasterObserver) this.rasterObserver.disconnect();
    this.$el.querySelectorAll('.tv-raster-ready').forEach(clearRaster);
    this.markers = null;
    this.layout = null;
    this.firstScreen = this.screenLoads = null;
    this.nextPage = this.currentRow = null;
    this.currentPage = null;
  },
};
</script>

<style scoped>
.tv-score {
  --follow-line: #f4ebc8;
  --follow-band: #d4e2cc;
  --follow-accent: #466d4a;
  flex: 1;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 9px;
  background: var(--score-paper, #f7f0d2);
  color: #141a20;
  position: relative;
}
.tv-score ::v-deep .sheet { height: 100%; width: 100%; }
.tv-score ::v-deep .sheet {
  display: none;
  box-sizing: border-box;
  padding: 1% 1.2%;
  flex-direction: column;
  justify-content: space-evenly;
}
.tv-score ::v-deep .sheet.tv-page-visible { display: flex; }
.tv-score ::v-deep .sheet.tv-next {
  display: flex;
  position: absolute;
  top: 0;
  left: 0;
  opacity: 0;
  pointer-events: none;
}
.tv-score ::v-deep .tv-next .system { display: flex; }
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
.tv-score ::v-deep .engraving { display: block; width: 100%; height: auto; max-height: 100%; position: relative; }
.tv-score ::v-deep .tv-band-layer,
.tv-score ::v-deep .tv-raster {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.tv-score ::v-deep .tv-raster-ready .staffline > :not(.tv-marker):not(.hit) { display: none; }
.tv-score ::v-deep .tv-staff-rule { vector-effect: non-scaling-stroke; stroke-width: 0.85px; }
.tv-score ::v-deep .vf-notehead path[fill="#000000"] { stroke: #000; stroke-width: 0.6; }
.tv-score ::v-deep .annotation { font-family: "Times New Roman", "Songti SC", serif; fill: #111; }
.tv-score ::v-deep .hit { cursor: pointer; fill: transparent; }
@media (hover: hover) {
  .tv-score ::v-deep .hit:hover { fill: rgba(52, 118, 134, 0.09); }
}
.tv-score ::v-deep .tv-marker, .tv-score ::v-deep .tv-band { visibility: hidden; pointer-events: none; }
.tv-score ::v-deep .tv-current-line .tv-marker, .tv-score ::v-deep .tv-current-line .tv-band { visibility: visible; }
.tv-score ::v-deep .tv-band { fill: var(--follow-band); }
.tv-score ::v-deep .tv-afterimage { fill: var(--follow-accent); opacity: .24; }
.tv-score ::v-deep .tv-pointer { fill: var(--follow-accent); stroke: var(--score-paper, #f7f0d2); stroke-width: 1.5; }
.tv-score ::v-deep .tv-count-in {
  position: absolute;
  z-index: 1;
  transform: translate(-50%, -100%);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: #fffdf5;
  pointer-events: none;
  font-size: 0;
  font-weight: 700;
  line-height: 1;
}
.tv-score ::v-deep .tv-count-in[data-beat="3"] { background: #be4036; }
.tv-score ::v-deep .tv-count-in[data-beat="2"] { background: #f5c43e; color: #352b0b; }
.tv-score ::v-deep .tv-count-in[data-beat="1"] { background: #28784b; }
</style>
