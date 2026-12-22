/**
 * 公历 → 农历 + 节假日（国内优先，其次国际）
 * 农历数据覆盖 1900–2100。
 */

const LUNAR_INFO = [
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
  0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
  0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
  0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
  0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
  0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
  0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
  0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
  0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
  0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x05ac0, 0x0ab60, 0x096d5, 0x092e0,
  0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
  0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
  0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
  0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
  0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
  0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
  0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
  0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
  0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
  0x0d520
];

const GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const CN_MONTH = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
const CN_DAY = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'
];
const DIGITS = '一二三四五六七八九';
const WEEKDAYS = '日一二三四五六';
const SOLAR_TERMS = [
  '立春', '雨水', '惊蛰', '春分', '清明', '谷雨',
  '立夏', '小满', '芒种', '夏至', '小暑', '大暑',
  '立秋', '处暑', '白露', '秋分', '寒露', '霜降',
  '立冬', '小雪', '大雪', '冬至', '小寒', '大寒'
];

function chineseNumber(value) {
  const tens = Math.floor(value / 10);
  const units = value % 10;
  const prefix = tens > 1 ? DIGITS[tens - 1] + '十' : tens === 1 ? '十' : '';
  return prefix + (units ? DIGITS[units - 1] : '');
}

export function formatChineseDate(input) {
  const date = new Date(input);
  return `${chineseNumber(date.getMonth() + 1)}月${chineseNumber(date.getDate())}日 星期${WEEKDAYS[date.getDay()]}`;
}

const HOLIDAY_ART = {
  元旦: 'new-year', 妇女节: 'women', 植树节: 'arbor', 劳动节: 'labor', 青年节: 'youth',
  儿童节: 'children', 建党节: 'party', 建军节: 'army', 教师节: 'teachers', 国庆节: 'national',
  国家公祭日: 'memorial', 母亲节: 'mother', 父亲节: 'father',
  春节: 'spring-festival', 元宵节: 'lanterns', 龙抬头: 'dragon', 端午节: 'dragon-boat',
  七夕节: 'qixi', 中元节: 'river-lantern', 中秋节: 'mid-autumn', 重阳节: 'double-nine',
  腊八节: 'laba', 北方小年: 'little-year-north', 南方小年: 'little-year-south', 除夕: 'eve',
  情人节: 'valentine', 圣帕特里克节: 'shamrock', 愚人节: 'april-fools', 世界地球日: 'earth',
  万圣节: 'halloween', 光棍节: 'singles', 平安夜: 'christmas-eve', 圣诞节: 'christmas', 感恩节: 'thanksgiving',
};

function calendarArt(holidays, term) {
  if (holidays.length) return '/static/holidays/' + HOLIDAY_ART[holidays[0]] + '.png';
  if (!term) return '';
  const index = SOLAR_TERMS.indexOf(term) + 1;
  return '/static/seasons/' + String(index).padStart(2, '0') + '.png';
}

function lunarYearDays(y) {
  let sum = 348;
  const info = LUNAR_INFO[y - 1900];
  for (let i = 0x8000; i > 0x8; i >>= 1) {
    sum += info & i ? 1 : 0;
  }
  return sum + leapDays(y);
}

function leapMonth(y) {
  return LUNAR_INFO[y - 1900] & 0xf;
}

function leapDays(y) {
  if (!leapMonth(y)) return 0;
  return LUNAR_INFO[y - 1900] & 0x10000 ? 30 : 29;
}

function monthDays(y, m) {
  return LUNAR_INFO[y - 1900] & (0x10000 >> m) ? 30 : 29;
}

function solarToLunar(date) {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  if (y < 1900 || y > 2100) {
    return { lunarYear: y, lunarMonth: m, lunarDay: d, isLeap: false, text: '' };
  }

  // 与 1900-01-31（农历正月初一）相差天数
  const base = Date.UTC(1900, 0, 31);
  const cur = Date.UTC(y, m - 1, d);
  let offset = Math.floor((cur - base) / 86400000);

  let lunarYear = 1900;
  let daysOfYear = 0;
  for (; lunarYear < 2101 && offset > 0; lunarYear += 1) {
    daysOfYear = lunarYearDays(lunarYear);
    offset -= daysOfYear;
  }
  if (offset < 0) {
    offset += daysOfYear;
    lunarYear -= 1;
  }

  const leap = leapMonth(lunarYear);
  let isLeap = false;
  let lunarMonth = 1;
  let daysOfMonth = 0;
  for (; lunarMonth < 13 && offset > 0; lunarMonth += 1) {
    if (leap > 0 && lunarMonth === leap + 1 && !isLeap) {
      lunarMonth -= 1;
      isLeap = true;
      daysOfMonth = leapDays(lunarYear);
    } else {
      daysOfMonth = monthDays(lunarYear, lunarMonth);
    }
    if (isLeap && lunarMonth === leap + 1) isLeap = false;
    offset -= daysOfMonth;
  }
  if (offset === 0 && leap > 0 && lunarMonth === leap + 1) {
    if (isLeap) {
      isLeap = false;
    } else {
      isLeap = true;
      lunarMonth -= 1;
    }
  }
  if (offset < 0) {
    offset += daysOfMonth;
    lunarMonth -= 1;
  }
  const lunarDay = offset + 1;
  const monthName = `${isLeap ? '闰' : ''}${CN_MONTH[lunarMonth - 1]}月`;
  const dayName = CN_DAY[lunarDay] || `${lunarDay}`;
  const gzYear = `${GAN[(lunarYear - 4) % 10]}${ZHI[(lunarYear - 4) % 12]}年`;
  return {
    lunarYear,
    lunarMonth,
    lunarDay,
    isLeap,
    text: `${gzYear} ${monthName}${dayName}`,
    shortText: `${monthName}${dayName}`
  };
}

function nthWeekdayOfMonth(year, monthIndex, weekday, nth) {
  const first = new Date(year, monthIndex, 1);
  const firstWeekday = first.getDay();
  let day = 1 + ((weekday - firstWeekday + 7) % 7) + (nth - 1) * 7;
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  if (day > lastDay) return null;
  return day;
}

/** 国内节日优先，保留同日的多个节日。 */
function getDomesticHoliday(date, lunar) {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const y = date.getFullYear();
  const found = [];

  const solarFixed = {
    '1-1': '元旦',
    '3-8': '妇女节',
    '3-12': '植树节',
    '5-1': '劳动节',
    '5-4': '青年节',
    '6-1': '儿童节',
    '7-1': '建党节',
    '8-1': '建军节',
    '9-10': '教师节',
    '10-1': '国庆节',
    '12-13': '国家公祭日'
  };
  const solarKey = `${m}-${d}`;
  if (solarFixed[solarKey]) found.push(solarFixed[solarKey]);

  // 母亲节：5 月第二个周日；父亲节：6 月第三个周日
  if (m === 5 && d === nthWeekdayOfMonth(y, 4, 0, 2)) found.push('母亲节');
  if (m === 6 && d === nthWeekdayOfMonth(y, 5, 0, 3)) found.push('父亲节');

  if (!lunar.isLeap) {
    const lunarFixed = {
      '1-1': '春节',
      '1-15': '元宵节',
      '2-2': '龙抬头',
      '5-5': '端午节',
      '7-7': '七夕节',
      '7-15': '中元节',
      '8-15': '中秋节',
      '9-9': '重阳节',
      '12-8': '腊八节',
      '12-23': '北方小年',
      '12-24': '南方小年'
    };
    const lk = `${lunar.lunarMonth}-${lunar.lunarDay}`;
    if (lunarFixed[lk]) found.push(lunarFixed[lk]);
    // 除夕：腊月最后一天
    if (lunar.lunarMonth === 12) {
      const days = monthDays(lunar.lunarYear, 12);
      if (lunar.lunarDay === days) found.push('除夕');
    }
  }

  return found;
}

function getInternationalHoliday(date) {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const y = date.getFullYear();
  const found = [];

  const fixed = {
    '2-14': '情人节',
    '3-17': '圣帕特里克节',
    '4-1': '愚人节',
    '4-22': '世界地球日',
    '10-31': '万圣节',
    '11-11': '光棍节',
    '12-24': '平安夜',
    '12-25': '圣诞节'
  };
  const key = `${m}-${d}`;
  if (fixed[key]) found.push(fixed[key]);

  // 感恩节：11 月第四个周四
  if (m === 11 && d === nthWeekdayOfMonth(y, 10, 4, 4)) found.push('感恩节');
  // 复活节相关略过（需春分推算，复杂度高）

  // 避免与国内妇女节/母亲节重复展示时，国际侧不再重复同类
  return found;
}

/**
 * @param {Date|number} input
 * @returns {{ lunarText: string, lunarFull: string, shichenText: string, holidayText: string, illustration: string, holidaySource: 'domestic'|'international'|'solar-term'|'' }}
 */
export function getCalendarExtra(input) {
  const date = input instanceof Date ? input : new Date(input);
  const lunar = solarToLunar(date);
  const domestic = getDomesticHoliday(date, lunar);
  const holidays = domestic.length ? domestic : getInternationalHoliday(date);
  const term = getSolarTermOnDate(date);
  return {
    lunarText: lunar.shortText || lunar.text,
    lunarFull: lunar.text,
    // 子时 starts at 23:00, and the remaining branches start on odd hours.
    shichenText: ZHI[Math.floor((date.getHours() + 1) / 2) % ZHI.length] + '时',
    illustration: calendarArt(holidays, term),
    holidayText: term ? [...holidays, term].join(' · ') : holidays.join(' · '),
    holidaySource: domestic.length ? 'domestic' : holidays.length ? 'international' : term ? 'solar-term' : ''
  };
}

function solarLongitude(date) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525;
  let meanLon = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  let anomaly = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
  meanLon = ((meanLon % 360) + 360) % 360;
  anomaly = ((anomaly % 360) + 360) % 360;
  const rad = anomaly * Math.PI / 180;
  const center = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(rad)
    + (0.019993 - 0.000101 * T) * Math.sin(2 * rad)
    + 0.000289 * Math.sin(3 * rad);
  const omega = (125.04 - 1934.136 * T) * Math.PI / 180;
  const lon = meanLon + center - 0.00569 - 0.00478 * Math.sin(omega);
  return ((lon % 360) + 360) % 360;
}

/** 1 立春 … 24 大寒，按当前时刻所处节气。 */
export function solarTermImageIndex(input) {
  const date = input instanceof Date ? input : new Date(input);
  const lon = solarLongitude(date);
  return Math.floor((((lon - 315) % 360) + 360) % 360 / 15) + 1;
}

function getSolarTermOnDate(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  // Show the term for the whole civil day on which the boundary is crossed.
  const before = solarTermImageIndex(start.getTime() - 1);
  const end = solarTermImageIndex(next.getTime() - 1);
  return before === end ? '' : SOLAR_TERMS[end - 1] || '';
}
