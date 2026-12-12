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

function mapRemoteSheet(item, baseUrl) {
  return applyMetronomeFields({
    id: `sheet-${item.id}`,
    title: item.title || `乐谱 ${item.id}`,
    // 后端已不压缩图片，thumbUrl 即为原图，直接使用
    src: `${baseUrl}${item.thumbUrl}`,
    uploadTime: item.uploadTime,
    updatedAt: item.updatedAt,
    type: 'remote',
  }, {
    bpm: item.bpm,
    beatsPerBar: item.beat_numerator ?? item.beatNumerator,
    beatDenominator: item.beat_denominator ?? item.beatDenominator,
  })
}

/**
 * 获取乐谱列表（外部接口，无需鉴权）
 * @returns {Promise<Array>} 乐谱列表
 */
export async function fetchSheetList() {
  const baseUrl = getApiHost();
  const url = `${baseUrl}${API_ENDPOINTS.SHEETS_EXTERNAL}`;

  try {
    const response = await new Promise((resolve, reject) => {
      uni.request({
        url: url,
        method: 'GET',
        timeout: 10000,
        success: (res) => {
          if (res.statusCode === 200) {
            resolve(res.data);
          } else {
            reject(new Error(`HTTP ${res.statusCode}`));
          }
        },
        fail: (err) => {
          reject(err);
        }
      });
    });

    if (response && response.code === 200 && Array.isArray(response.data)) {
      return response.data.map((item) => mapRemoteSheet(item, baseUrl));
    }

    console.warn('[SheetAPI] 接口返回格式异常:', response);
    return [];
  } catch (error) {
    console.error('[SheetAPI] 获取乐谱列表失败:', error);
    return [];
  }
}

/**
 * 合并远程和本地乐谱列表
 * @param {Array} localSheets - 本地乐谱列表
 * @returns {Promise<Array>} 合并后的乐谱列表
 */
export async function getMergedSheetList(localSheets = []) {
  try {
    const remoteSheets = await fetchSheetList();
    return remoteSheets.concat(localSheets);
  } catch (error) {
    console.error('[SheetAPI] 合并乐谱列表失败:', error);
    return localSheets;
  }
}

/**
 * 仅刷新本地列表中的节拍字段，不重新下载图片。
 * @param {Array} localSheets
 * @returns {Promise<Array>}
 */
export async function refreshMetronomeSettings(localSheets = []) {
  if (!Array.isArray(localSheets) || !localSheets.length) return localSheets || [];
  try {
    const remoteSheets = await fetchSheetList();
    if (!remoteSheets.length) return localSheets;
    const byId = {};
    remoteSheets.forEach((item) => {
      byId[item.id] = item;
    });
    return localSheets.map((local) => {
      const remote = byId[local.id];
      if (!remote) return local;
      const localTs = Number(local.localMetronomeUpdatedAt) || 0;
      const remoteTs = Date.parse(remote.updatedAt || '') || 0;
      // 本地刚调整且尚未被后台追上时，保留本地节拍，避免被旧值覆盖
      if (localTs && localTs >= remoteTs) {
        return local;
      }
      const next = applyMetronomeFields({ ...local }, {
        bpm: remote.bpm,
        beatsPerBar: remote.beatsPerBar,
        beatDenominator: remote.beatDenominator,
      });
      delete next.localMetronomeUpdatedAt;
      return next;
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
