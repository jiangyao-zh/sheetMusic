/**
 * 图片同步工具
 * 从服务器下载乐谱原图到本地目录，供列表和详情页读取
 * 
 * 同步流程：
 * 1. 从 API 获取乐谱列表，去除 thumb_ 前缀获取原图地址
 * 2. 删除本地已有的同步数据
 * 3. 逐张下载图片到 _doc/sheet_images/ 目录
 * 4. 保存同步元数据到 storage
 * 
 * 注意：_doc/ 是 APP 私有目录，无需额外存储权限
 */

import { fetchWorkList } from '@/src/api/sheetApi';
import { loadScore } from '@/src/utils/scoreCache';
import { applyMetronomeFields, clampBeatPart, clampBpm } from '@/src/utils/metronome';

const SYNC_DIR = '_doc/sheet_images/';
const SYNC_META_KEY = 'sheet_sync_meta';
const FLAT_LIST_KEY = 'sheet_flat_list';

/**
 * 去除URL中的 thumb_ 前缀，获取原图地址
 */
function removeThumbPrefix(url) {
  return url.replace(/\/thumb_/g, '/');
}

function localName(id, url) {
  const clean = String(url || '').split('?')[0];
  const base = clean.split('/').pop() || 'file';
  return `${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}-${base}`;
}

/**
 * 确保同步目录存在
 */
function ensureSyncDir() {
  // #ifdef APP-PLUS
  return new Promise((resolve, reject) => {
    plus.io.resolveLocalFileSystemURL('_doc/', (docEntry) => {
      docEntry.getDirectory('sheet_images', { create: true }, (dirEntry) => {
        console.log('[Sync] 同步目录已就绪:', dirEntry.fullPath);
        resolve(dirEntry);
      }, reject);
    }, reject);
  });
  // #endif
  // #ifndef APP-PLUS
  return Promise.resolve(null);
  // #endif
}

/**
 * 清空同步目录中的所有文件
 */
function clearSyncDir() {
  // #ifdef APP-PLUS
  return new Promise((resolve) => {
    plus.io.resolveLocalFileSystemURL(SYNC_DIR, (dirEntry) => {
      const reader = dirEntry.createReader();
      reader.readEntries((entries) => {
        if (!entries.length) { resolve(); return; }
        let pending = entries.length;
        const done = () => { pending--; if (pending <= 0) resolve(); };
        entries.forEach((entry) => {
          if (entry.isFile) {
            entry.remove(done, done);
          } else {
            done();
          }
        });
      }, () => resolve());
    }, () => resolve());
  });
  // #endif
  // #ifndef APP-PLUS
  return Promise.resolve();
  // #endif
}

/**
 * 下载单张图片到本地目录
 */
function downloadOneImage(remoteUrl, filename) {
  // #ifdef APP-PLUS
  return new Promise((resolve, reject) => {
    uni.downloadFile({
      url: remoteUrl,
      success: (res) => {
        if (res.statusCode === 200 && res.tempFilePath) {
          plus.io.resolveLocalFileSystemURL(res.tempFilePath, (tempEntry) => {
            plus.io.resolveLocalFileSystemURL(SYNC_DIR, (dirEntry) => {
              tempEntry.moveTo(dirEntry, filename, (newEntry) => {
                resolve(newEntry.toLocalURL());
              }, (err) => reject(err));
            }, (err) => reject(err));
          }, (err) => reject(err));
        } else {
          reject(new Error(`HTTP ${res.statusCode}`));
        }
      },
      fail: (err) => reject(err)
    });
  });
  // #endif
  // #ifndef APP-PLUS
  // H5 环境无法下载到本地文件系统，直接使用远程URL
  return Promise.resolve(remoteUrl);
  // #endif
}

/**
 * 执行完整同步流程
 * @param {Function} onProgress - 进度回调 ({ current, total, title })
 * @returns {Promise<Array>} 同步后的图片列表
 */
export async function syncAllImages(onProgress) {
  console.log('[Sync] 开始同步...');

  const works = await fetchWorkList();
  if (!works.length) {
    console.warn('[Sync] 远程列表为空');
    return [];
  }

  const tasks = [];
  works.forEach((work) => {
    (work.pages || []).forEach((page) => {
      tasks.push({
        id: page.id,
        title: page.title,
        url: removeThumbPrefix(page.src),
        apply(localSrc) {
          page.src = localSrc;
          page.type = 'local';
        },
      });
    });
    (work.accompaniments || []).forEach((acc) => {
      tasks.push({
        id: `acc-${acc.id}`,
        title: `${work.title} ${acc.title}`,
        url: acc.src,
        apply(localSrc) {
          acc.src = localSrc;
        },
      });
    });
  });
  const scores = works.filter(work => work.pages && work.pages[0] && work.pages[0].scoreVersion);
  const total = tasks.length + scores.length;
  console.log(`[Sync] 获取到 ${works.length} 首，${total} 个文件`);

  await ensureSyncDir();
  await clearSyncDir();
  console.log('[Sync] 已清空旧数据');

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    if (onProgress) {
      onProgress({ current: i + 1, total, title: task.title });
    }
    try {
      const localSrc = await downloadOneImage(task.url, localName(task.id, task.url));
      task.apply(localSrc);
      console.log(`[Sync] (${i + 1}/${tasks.length}) ${task.title} ✓`);
    } catch (e) {
      console.error(`[Sync] (${i + 1}/${tasks.length}) ${task.title} ✗`, e);
    }
  }

  for (const [index, work] of scores.entries()) {
    if (onProgress) {
      onProgress({ current: tasks.length + index + 1, total, title: `${work.title} · 电子谱` });
    }
    try {
      await loadScore(work.id, work.pages);
    } catch (error) {
      console.warn('[Sync] 电子谱将在打开详情时重试', work.id, error.message);
    }
  }

  const result = works.map((work) => {
    const cover = (work.pages && work.pages[0]) || {};
    return applyMetronomeFields({
      ...work,
      src: cover.src || work.src,
      type: 'local',
    }, {
      bpm: cover.bpm || work.bpm,
      beatsPerBar: cover.beatsPerBar || work.beatsPerBar,
      beatDenominator: cover.beatDenominator || work.beatDenominator,
    });
  });

  // 4. 保存同步元数据
  try {
    uni.setStorageSync(SYNC_META_KEY, JSON.stringify({
      timestamp: Date.now(),
      count: result.length,
      images: result
    }));
    console.log(`[Sync] 同步完成，共 ${result.length} 张`);
  } catch (e) {
    console.error('[Sync] 保存元数据失败:', e);
  }

  return result;
}

/**
 * 获取本地已同步的图片列表
 * @returns {Array|null} 图片列表，未同步时返回 null
 */
export function getLocalSyncedImages() {
  try {
    const raw = uni.getStorageSync(SYNC_META_KEY);
    if (!raw) return null;
    const meta = JSON.parse(raw);
    return meta && Array.isArray(meta.images) ? meta.images : null;
  } catch (e) {
    return null;
  }
}

function writeSyncedImages(images) {
  try {
    uni.setStorageSync(SYNC_META_KEY, JSON.stringify({
      timestamp: Date.now(),
      count: images.length,
      images
    }));
  } catch (e) {
    console.error('[Sync] 更新本地节拍元数据失败:', e);
  }
}

/**
 * 更新本地同步缓存与当前会话列表中的节拍设置。
 * @param {string} sheetId
 * @param {{ bpm: number, beatsPerBar: number, beatDenominator: number }} settings
 */
export function updateLocalSyncedMetronome(sheetId, settings) {
  const bpm = clampBpm(settings && settings.bpm, 80);
  const beatsPerBar = clampBeatPart(settings && settings.beatsPerBar, 4);
  const beatDenominator = clampBeatPart(settings && settings.beatDenominator, 4);
  const localMetronomeUpdatedAt = Number(settings && settings.localMetronomeUpdatedAt) || Date.now();

  const patchList = (list) => list.map((item) => {
    if (item && Array.isArray(item.pages)) {
      let changed = false;
      const pages = item.pages.map((page) => {
        if (page.id !== sheetId) return page;
        changed = true;
        const updated = applyMetronomeFields({ ...page }, { bpm, beatsPerBar, beatDenominator });
        updated.localMetronomeUpdatedAt = localMetronomeUpdatedAt;
        return updated;
      });
      if (!changed) return item;
      const cover = pages[0] || {};
      return applyMetronomeFields({ ...item, pages, src: cover.src || item.src }, {
        bpm: cover.bpm,
        beatsPerBar: cover.beatsPerBar,
        beatDenominator: cover.beatDenominator,
      });
    }
    if (item.id !== sheetId) return item;
    const updated = applyMetronomeFields({ ...item }, { bpm, beatsPerBar, beatDenominator });
    updated.localMetronomeUpdatedAt = localMetronomeUpdatedAt;
    return updated;
  });

  const synced = getLocalSyncedImages();
  if (synced && synced.length) {
    writeSyncedImages(patchList(synced));
  }

  try {
    const raw = uni.getStorageSync(FLAT_LIST_KEY);
    if (!raw) return;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    let changed = false;
    const next = list.map((item) => {
      if (item.id !== sheetId) return item;
      changed = true;
      const updated = applyMetronomeFields({ ...item }, { bpm, beatsPerBar, beatDenominator });
      updated.localMetronomeUpdatedAt = localMetronomeUpdatedAt;
      return updated;
    });
    if (changed) {
      uni.setStorageSync(FLAT_LIST_KEY, JSON.stringify(next));
    }
  } catch (e) {
    console.error('[Sync] 更新会话列表节拍失败:', e);
  }
}

/**
 * 用新的节拍字段整体覆盖本地同步缓存（不改图片路径）。
 * @param {Array} images
 */
export function replaceLocalSyncedImages(images) {
  if (!Array.isArray(images)) return;
  writeSyncedImages(images);
}
