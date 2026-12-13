/**
 * 乐谱 API 工具类
 * 调用 manager 后端接口获取乐谱数据，并写回节拍设置
 */

import { getApiHost, getTvDeviceSecret, API_ENDPOINTS } from '@/src/config/api';
import {
  applyMetronomeFields,
  clampBeatPart,
  clampBpm,
  parseRemoteSheetId,
} from '@/src/utils/metronome';

function mapRemotePage(item, baseUrl) {
  return applyMetronomeFields({
    id: `sheet-${item.id}`,
    title: item.title || `乐谱 ${item.id}`,
    src: `${baseUrl}${item.thumbUrl}`,
    uploadTime: item.uploadTime,
    updatedAt: item.updatedAt,
    type: 'remote',
  }, {
    bpm: item.bpm,
    beatsPerBar: item.beat_numerator ?? item.beatNumerator,
    beatDenominator: item.beat_denominator ?? item.beatDenominator,
  });
}

function mapRemoteWork(item, baseUrl) {
  const pages = (Array.isArray(item.pages) ? item.pages : []).map((page) => mapRemotePage(page, baseUrl));
  const accompaniments = (Array.isArray(item.accompaniments) ? item.accompaniments : []).map((acc) => ({
    id: acc.id,
    title: acc.title || '伴奏',
    src: acc.fileUrl ? `${baseUrl}${acc.fileUrl}` : '',
    isDefault: !!(acc.isDefault || acc.is_default),
  }));
  const cover = pages[0] || {};
  return applyMetronomeFields({
    id: item.id,
    title: item.title || cover.title || '曲目',
    src: cover.src || '',
    uploadTime: cover.uploadTime,
    updatedAt: cover.updatedAt,
    type: 'remote',
    pages,
    accompaniments,
  }, {
    bpm: cover.bpm,
    beatsPerBar: cover.beatsPerBar,
    beatDenominator: cover.beatDenominator,
  });
}

function requestJson(url) {
  return new Promise((resolve, reject) => {
    uni.request({
      url,
      method: 'GET',
      timeout: 10000,
      success: (res) => {
        if (res.statusCode === 200) resolve(res.data);
        else reject(new Error(`HTTP ${res.statusCode}`));
      },
      fail: (err) => reject(err),
    });
  });
}

/**
 * 获取乐谱列表（外部接口，无需鉴权）
 * @returns {Promise<Array>} 乐谱列表
 */
export async function fetchWorkList() {
  const baseUrl = getApiHost();
  const url = `${baseUrl}${API_ENDPOINTS.WORKS_EXTERNAL}`;
  try {
    const response = await requestJson(url);
    if (response && response.code === 200 && Array.isArray(response.data)) {
      return response.data.map((item) => mapRemoteWork(item, baseUrl));
    }
    console.warn('[SheetAPI] 曲目接口返回格式异常:', response);
    return [];
  } catch (error) {
    console.error('[SheetAPI] 获取曲目列表失败:', error);
    return [];
  }
}

export async function fetchSheetList() {
  const works = await fetchWorkList();
  const pages = [];
  works.forEach((work) => {
    (work.pages || []).forEach((page) => pages.push(page));
  });
  return pages;
}

/**
 * 合并远程和本地乐谱列表
 * @param {Array} localSheets - 本地乐谱列表
 * @returns {Promise<Array>} 合并后的乐谱列表
 */
export async function getMergedSheetList(localSheets = []) {
  try {
    const works = await fetchWorkList();
    return works.concat(localSheets || []);
  } catch (error) {
    console.error('[SheetAPI] 合并乐谱列表失败:', error);
    return localSheets;
  }
}

function mergePageMetronome(local, remote) {
  if (!remote) return local;
  const localTs = Number(local.localMetronomeUpdatedAt) || 0;
  const remoteTs = Date.parse(remote.updatedAt || '') || 0;
  if (localTs && localTs >= remoteTs) return local;
  const next = applyMetronomeFields({ ...local }, {
    bpm: remote.bpm,
    beatsPerBar: remote.beatsPerBar,
    beatDenominator: remote.beatDenominator,
  });
  delete next.localMetronomeUpdatedAt;
  return next;
}

function mergeAccompaniments(localAccs, remoteAccs) {
  if (!Array.isArray(remoteAccs)) return localAccs || [];
  const localById = {};
  (localAccs || []).forEach((acc) => {
    localById[acc.id] = acc;
  });
  return remoteAccs.map((remote) => {
    const local = localById[remote.id];
    const keepLocal = local && local.src && !/^https?:/i.test(String(local.src));
    return keepLocal ? { ...remote, src: local.src } : remote;
  });
}

/**
 * 仅刷新本地列表中的节拍字段，不重新下载图片。
 * @param {Array} localSheets
 * @returns {Promise<Array>}
 */
function preferLocalSrc(cached, remoteSrc) {
  const src = cached && cached.src && !/^https?:/i.test(String(cached.src)) ? cached.src : '';
  return src || remoteSrc;
}

export async function refreshMetronomeSettings(localSheets = []) {
  if (!Array.isArray(localSheets)) return [];
  try {
    const remoteWorks = await fetchWorkList();
    if (!remoteWorks.length) return localSheets;
    const isWorkList = localSheets.some((item) => item && Array.isArray(item.pages));
    if (!isWorkList) {
      const remotePageById = {};
      remoteWorks.forEach((work) => {
        (work.pages || []).forEach((page) => {
          remotePageById[page.id] = page;
        });
      });
      return localSheets.map((local) => {
        if (!local) return local;
        const remote = remotePageById[local.id];
        const merged = mergePageMetronome({ ...local }, remote);
        const localSrc = local.src && !/^https?:/i.test(String(local.src)) ? local.src : '';
        if (!localSrc) return merged;
        return { ...merged, src: localSrc, type: 'local' };
      });
    }
    const pageById = {};
    const workById = {};
    localSheets.forEach((local) => {
      if (!local) return;
      if (Array.isArray(local.pages)) {
        workById[local.id] = local;
        local.pages.forEach((page) => {
          if (page) pageById[page.id] = page;
        });
      } else {
        pageById[local.id] = local;
      }
    });
    return remoteWorks.map((remote) => {
      const local = workById[remote.id];
      const pages = (remote.pages || []).map((page) => {
        const cached = pageById[page.id];
        const next = {
          ...page,
          src: preferLocalSrc(cached, page.src),
          type: cached && preferLocalSrc(cached, '') ? 'local' : page.type,
          localMetronomeUpdatedAt: cached && cached.localMetronomeUpdatedAt,
        };
        return mergePageMetronome(next, page);
      });
      const cover = pages[0] || {};
      return applyMetronomeFields({
        ...remote,
        pages,
        src: cover.src || remote.src,
        type: cover.type || remote.type,
        accompaniments: mergeAccompaniments(local && local.accompaniments, remote.accompaniments),
      }, {
        bpm: cover.bpm,
        beatsPerBar: cover.beatsPerBar,
        beatDenominator: cover.beatDenominator,
      });
    });
  } catch (error) {
    console.error('[SheetAPI] 刷新节拍设置失败:', error);
    return localSheets;
  }
}

/**
 * 将节拍设置写回后台（仅远程乐谱）。
 * @param {string} sheetId
 * @param {{ bpm: number, beatsPerBar: number, beatDenominator: number }} settings
 * @returns {Promise<boolean>}
 */
export async function updateSheetMetronome(sheetId, settings) {
  const remoteId = parseRemoteSheetId(sheetId);
  if (!remoteId) return false;

  const secret = getTvDeviceSecret();
  if (!secret) {
    console.warn('[SheetAPI] 未配置 TV_DEVICE_SECRET，节拍仅保存在本地');
    return false;
  }

  const bpm = clampBpm(settings && settings.bpm, 80);
  const beatsPerBar = clampBeatPart(settings && settings.beatsPerBar, 4);
  const beatDenominator = clampBeatPart(settings && settings.beatDenominator, 4);
  const baseUrl = getApiHost();
  const url = `${baseUrl}${API_ENDPOINTS.SHEETS_EXTERNAL}/${remoteId}/metronome`;

  try {
    const response = await new Promise((resolve, reject) => {
      uni.request({
        url,
        method: 'PUT',
        timeout: 10000,
        header: {
          'Content-Type': 'application/json',
          'X-TV-Device-Token': secret,
        },
        data: {
          bpm,
          beat_numerator: beatsPerBar,
          beat_denominator: beatDenominator,
        },
        success: (res) => resolve(res),
        fail: (err) => reject(err),
      });
    });

    if (response.statusCode === 200 && response.data && response.data.code === 200) {
      return true;
    }
    console.warn('[SheetAPI] 写回节拍失败:', response.statusCode, response.data);
    return false;
  } catch (error) {
    console.error('[SheetAPI] 写回节拍异常:', error);
    return false;
  }
}
