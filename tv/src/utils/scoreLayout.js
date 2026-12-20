import { parseScore, playOrder } from '../../../manager/web/score/music.js';
import { engrave } from '../../../manager/web/score/engrave.js';
import { screenAt } from './scoreTiming.js';

// Bump when the engraver, marker geometry or cached screen format changes.
const LAYOUT_VERSION = 2;
let lastLayout;
let database;

function openCache() {
  if (!database) {
    database = new Promise(resolve => {
      const request = indexedDB.open('tv-score-layout', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('works');
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(null);
    }).catch(() => null);
  }
  return database;
}

async function readLayout(id) {
  const db = await openCache();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const request = db.transaction('works').objectStore('works').get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveLayout(id, layout) {
  lastLayout = layout;
  const db = await openCache();
  if (db) db.transaction('works', 'readwrite').objectStore('works').put(layout, id);
}

function layoutKey(payload) {
  return JSON.stringify([LAYOUT_VERSION, payload.id, payload.version, payload.pages.map(p => p.cuts)]);
}

function bundledPart(id, screen) {
  return new Promise(resolve => {
    const script = document.createElement('script');
    const suffix = screen === 'xml' ? '-xml' : screen == null ? '' : '-screen-' + screen;
    script.src = './static/score/' + id + suffix + '.js';
    const finish = () => {
      clearTimeout(timeout);
      resolve(script.scoreLayout);
      script.remove();
    };
    const timeout = setTimeout(finish, 5000);
    script.onload = script.onerror = finish;
    document.head.append(script);
  });
}

export async function createLayout(payload) {
  const score = parseScore(payload.musicxml, payload.pages);
  const host = document.createElement('div');
  await engrave(score, host);
  const screens = [];
  const rowPositions = new Map();
  for (const page of host.children) {
    let previous = -1;
    for (const [line, row] of [...page.children].entries()) {
      const screen = screenAt(line, page.children.length);
      if (screen !== previous) screens.push([]);
      previous = screen;
      const rows = screens[screens.length - 1];
      rowPositions.set(row, { screen: screens.length - 1, row: rows.length });
      rows.push(row);
    }
  }

  const events = [];
  const positions = [];
  let quarter = 0;
  let restGroup = null;
  for (const { bar, pass } of playOrder(score.bars)) {
    if (bar.multipleRest > 1) restGroup = { first: bar.number, count: bar.multipleRest, pass };
    if (restGroup && (restGroup.pass !== pass || bar.number < restGroup.first
        || bar.number >= restGroup.first + restGroup.count)) restGroup = null;
    for (const entry of bar.entries) {
      const { hit, center, container } = entry.display;
      const indexes = hit.dataset.events;
      hit.dataset.events = indexes ? indexes + ',' + events.length : String(events.length);
      positions.push({ ...rowPositions.get(container), center });
      events.push({
        page: bar.page, line: bar.line, bar: bar.number, pass,
        start: quarter, end: quarter + entry.beats, rest: entry.rest,
        fullRest: entry.notations[0].querySelector('rest[measure="yes"]') !== null,
        restGroup: restGroup && [bar.number - restGroup.first + 1, restGroup.count],
      });
      quarter += entry.beats;
    }
  }
  return {
    key: layoutKey(payload), events, positions, bars: score.bars.length,
    screens: screens.map(rows => rows.map(row => row.outerHTML).join('')),
  };
}

export async function getScoreLayout(payload, loadRenderer, isCurrent, useBundle = true) {
  const key = layoutKey(payload);
  if (lastLayout && lastLayout.key === key && (useBundle || lastLayout.screens)) return lastLayout;
  let cached = useBundle && payload.bundled ? await bundledPart(payload.id) : null;
  if (!cached || cached.key !== key) cached = await readLayout(payload.id).catch(() => null);
  if (!isCurrent()) return null;
  if (cached && cached.key === key && (cached.screens?.length || cached.screenCount) && cached.events?.length
      && cached.positions?.length === cached.events.length) {
    lastLayout = cached;
    return cached;
  }
  let source = payload;
  if (payload.local && !payload.musicxml) {
    const part = await bundledPart(payload.id, 'xml');
    if (!isCurrent()) return null;
    if (part?.version !== payload.version || !part.musicxml) throw new Error('内置乐谱文件加载失败');
    source = { ...payload, musicxml: part.musicxml };
  }
  await loadRenderer();
  if (!isCurrent()) return null;
  const layout = await createLayout(source);
  if (!isCurrent()) return null;
  // Quota limits and WebViews without IndexedDB still have the in-memory layout.
  saveLayout(payload.id, layout).catch(() => {});
  return layout;
}

export async function getScoreScreen(payload, layout, index) {
  if (layout.screens) return layout.screens[index];
  const part = await bundledPart(payload.id, index);
  return part?.key === layout.key ? part.markup : null;
}

export function preloadFirstScoreScreen(payload) {
  if (!payload.bundled) return null;
  const index = payload.pages.slice(0, payload.initialPage || 0)
    .reduce((total, page) => total + Math.ceil((page.cuts.length - 1) / 5), 0);
  return { index, load: bundledPart(payload.id, index) };
}
