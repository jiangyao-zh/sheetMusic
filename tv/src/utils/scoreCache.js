import { fetchTVScore } from '@/src/api/sheetApi';
import { getApiHost } from '@/src/config/api';

// Older managers omit scoreVersion. A current manager uses an empty string to
// explicitly withdraw an obsolete transcription after a page replacement.
/* global __TV_SCORES__ */
const bundled = __TV_SCORES__;
const pending = new Map();

function matches(score, key, pages, local = false) {
  if (!score || score.id !== key || (!local && !score.musicxml) || !Array.isArray(score.pages)) return false;
  if (pages.length !== score.pages.length || !pages.length) return false;
  return pages.every((page, index) => {
    const expected = score.pages[index];
    const path = page.sourcePath;
    if (page.scoreVersion !== undefined && score.version !== page.scoreVersion) return false;
    if (!expected || page.id !== 'sheet-' + expected.id) return false;
    if (path) return path === expected.source;
    // Compatibility with photo caches written before sourcePath was recorded.
    return String(page.src || '').endsWith('/' + expected.source.split('/').pop())
      || String(page.src || '').endsWith('/' + page.id + '-' + expected.source.split('/').pop());
  });
}

export async function loadScore(key, pages) {
  if (!pages.length || !/^(work|sheet)-[1-9]\d*$/.test(key)) return null;
  const version = pages[0].scoreVersion;
  if (version === '') return null;
  const storageKey = `tv_score:${getApiHost()}:${key}`;
  if (matches(bundled[key], key, pages, true)) return bundled[key];
  try {
    const stored = uni.getStorageSync(storageKey);
    if (stored) {
      const cached = JSON.parse(stored);
      if (matches(cached, key, pages)) return cached;
    }
  } catch (error) {
    console.warn('[Score] 电子谱缓存不可用', key);
  }
  if (!version) return null;
  const signature = storageKey + ':' + version;
  if (!pending.has(signature)) {
    pending.set(signature, fetchTVScore(key).finally(() => pending.delete(signature)));
  }
  const score = await pending.get(signature);
  if (!matches(score, key, pages)) throw new Error('曲目页序已变化，请刷新曲库');
  try {
    uni.setStorageSync(storageKey, JSON.stringify(score));
  } catch (error) {
    console.warn('[Score] 电子谱仅供本次使用', key);
  }
  return score;
}
