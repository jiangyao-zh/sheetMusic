/**
 * 节拍设置工具：统一范围、乐谱 ID 解析，以及本地/远程写回。
 */

export const BPM_MIN = 20
export const BPM_MAX = 300
export const BEAT_MIN = 1
export const BEAT_MAX = 16

export function clampBpm(value, fallback = 80) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(n)))
}

export function clampBeatPart(value, fallback = 4) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(BEAT_MIN, Math.min(BEAT_MAX, Math.round(n)))
}

/**
 * 远程乐谱 ID：`sheet-123` -> 123；本地静态资源返回 null。
 * @param {string} sheetId
 * @returns {number|null}
 */
export function parseRemoteSheetId(sheetId) {
  const raw = String(sheetId || '')
  const match = raw.match(/^sheet-(\d+)$/)
  if (!match) return null
  const id = Number(match[1])
  return Number.isInteger(id) && id > 0 ? id : null
}

export function applyMetronomeFields(item, settings = {}) {
  if (!item || typeof item !== 'object') return item
  const bpm = clampBpm(settings.bpm ?? item.bpm, 80)
  const beatsPerBar = clampBeatPart(
    settings.beatsPerBar ?? settings.beatNumerator ?? settings.beat_numerator ?? item.beatsPerBar,
    4
  )
  const beatDenominator = clampBeatPart(
    settings.beatDenominator ?? settings.beat_denominator ?? item.beatDenominator,
    4
  )
  item.bpm = bpm
  item.beatsPerBar = beatsPerBar
  item.beat_numerator = beatsPerBar
  item.beatNumerator = beatsPerBar
  item.beatDenominator = beatDenominator
  item.beat_denominator = beatDenominator
  return item
}
