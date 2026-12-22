// Central Meteorological Observatory (NMC). NMC /rest/position often falls back
// to Beijing, so the TV resolves its public-IP city first and then maps that
// city onto an NMC station. The manager host is not used for location.
const BASE = 'https://www.nmc.cn/rest/';
const CACHE_KEY = 'tv_weather_v2';
const conditions = {
  0: '晴', 1: '多云', 2: '阴', 3: '阵雨', 4: '雷阵雨', 5: '雷阵雨伴有冰雹',
  6: '雨夹雪', 7: '小雨', 8: '中雨', 9: '大雨', 10: '暴雨', 11: '大暴雨',
  12: '特大暴雨', 13: '阵雪', 14: '小雪', 15: '中雪', 16: '大雪', 17: '暴雪',
  18: '雾', 19: '冻雨', 20: '沙尘暴', 21: '小到中雨', 22: '中到大雨',
  23: '大到暴雨', 24: '暴雨到大暴雨', 25: '大暴雨到特大暴雨', 26: '小到中雪',
  27: '中到大雪', 28: '大到暴雪', 29: '浮尘', 30: '扬沙', 31: '强沙尘暴',
  32: '浓雾', 49: '强浓雾', 53: '霾', 54: '中度霾', 55: '重度霾', 56: '严重霾',
  57: '大雾', 58: '特强浓雾', 301: '雨', 302: '雪',
};

export function weatherArt(text, night = false) {
  if (/冰雹|冰粒/.test(text)) return 'hail';
  if (/雷|闪电/.test(text)) return 'thunder';
  if (/冻雨|雨凇/.test(text)) return 'freezing-rain';
  if (/雨夹雪|雪夹雨|雨雪/.test(text)) return 'sleet';
  if (/暴雪/.test(text)) return 'blizzard';
  if (/大雪/.test(text)) return 'heavy-snow';
  if (/阵雪/.test(text)) return 'snow-shower';
  if (/中雪/.test(text)) return 'snow';
  if (/雪/.test(text)) return 'light-snow';
  if (/特大暴雨/.test(text)) return 'extreme-rain';
  if (/大暴雨/.test(text)) return 'downpour';
  if (/暴雨/.test(text)) return 'rainstorm';
  if (/大雨/.test(text)) return 'heavy-rain';
  if (/阵雨/.test(text)) return night ? 'night-shower' : 'shower';
  if (/中雨/.test(text)) return 'rain';
  if (/雨/.test(text)) return 'light-rain';
  if (/沙尘暴/.test(text)) return 'sandstorm';
  if (/扬沙|浮尘|沙尘/.test(text)) return 'dust';
  if (/霾/.test(text)) return 'haze';
  if (/雾/.test(text)) return 'fog';
  if (/台风|龙卷|飓风/.test(text)) return 'typhoon';
  if (/风/.test(text)) return 'wind';
  if (/阴/.test(text)) return 'overcast';
  if (/云/.test(text)) return night ? 'night-cloudy' : 'cloudy';
  if (/晴/.test(text)) return night ? 'night-clear' : 'clear';
  return 'unknown';
}

function condition(weather) {
  const info = String(weather?.info || '').trim();
  return info && !/^(9999|-+|无|未知)$/.test(info) ? info : conditions[parseInt(weather?.img, 10)] || '';
}

function temperature(weather) {
  const value = weather?.temperature;
  if (value == null || String(value).trim() === '') return null;
  const n = Number(value);
  return n >= -100 && n <= 70 ? Math.round(n) : null;
}

export function weatherDate(input, offset = 0) {
  const d = new Date(input);
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}

function forecast(day) {
  const daytime = day.day?.weather;
  const night = day.night?.weather;
  const temps = [temperature(daytime), temperature(night)].filter(t => t !== null);
  const text = condition(daytime) || condition(night);
  const low = Math.min(...temps);
  const high = Math.max(...temps);
  return {
    date: day.date,
    text,
    degrees: temps.length ? (low === high ? high + '°C' : low + '～' + high + '°C') : '',
  };
}

export function parseWeather(data, input) {
  const date = weatherDate(input);
  const days = data?.predict?.detail;
  if (!Array.isArray(days)) throw new Error('缺少天气预报');
  const forecasts = days.filter(day => day?.date).map(forecast);
  const tomorrow = forecasts.find(item => item.date === weatherDate(input, 1));
  if (!tomorrow?.text || !tomorrow.degrees) throw new Error('明日天气预报尚未更新');
  const real = data.real;
  const current = real?.publish_time?.startsWith(date) ? real.weather : null;
  const hour = new Date(input).getHours();
  const night = hour < 6 || hour >= 18;
  const day = days.find(item => item.date === date);
  const temp = temperature(current);
  const text = condition(current) || condition(day?.[night ? 'night' : 'day']?.weather)
    || condition(day?.day?.weather) || condition(day?.night?.weather);
  const today = {
    date, text,
    degrees: temp === null ? forecasts.find(item => item.date === date)?.degrees || '' : temp + '°C',
  };
  if (!today.text || !today.degrees) throw new Error('今日天气暂缺');
  return { date, city: real?.station?.city || data.predict.station?.city || '', today, forecasts };
}

function request(url) {
  return new Promise((resolve, reject) => {
    uni.request({
      url, method: 'GET', timeout: 6000, header: { Accept: 'application/json' },
      success: res => res.statusCode === 200 ? resolve(res.data) : reject(new Error('天气服务暂不可用')),
      fail: reject,
    });
  });
}

function get(path) {
  return request(BASE + path);
}

export function placeKey(name) {
  return String(name || '').trim()
    .replace(/(维吾尔|壮族|回族)?自治区$/, '')
    .replace(/特别行政区$/, '')
    .replace(/[省市]$/, '');
}

function samePlace(left, right) {
  const a = placeKey(left);
  const b = placeKey(right);
  return Boolean(a && b && (a === b || a.startsWith(b) || b.startsWith(a)));
}

export function matchWeatherStation(provinces, cities, place) {
  const province = (provinces || []).find(item => samePlace(item?.name, place?.province));
  if (!province) return null;
  const cityName = place?.city || place?.province;
  const city = (cities || []).find(item => samePlace(item?.city, cityName))
    || (cities || []).find(item => samePlace(item?.city, place?.province));
  return city?.code ? { ...city, province: province.name } : null;
}

async function lookupPlace() {
  const sources = [
    async () => {
      const payload = await request('https://api.live.bilibili.com/client/v1/Ip/getInfoNew');
      const data = payload?.data;
      if (data?.province) return { province: data.province, city: data.city || data.province };
    },
    async () => {
      const payload = await request('https://myip.ipip.net/json');
      const location = payload?.data?.location;
      if (location?.[1]) return { province: location[1], city: location[2] || location[1] };
    },
  ];
  for (const source of sources) {
    try {
      const place = await source();
      if (place?.province) return place;
    } catch (error) { /* Try the next public-IP directory. */ }
  }
  throw new Error('未能识别城市');
}

async function resolveStation(place) {
  const provinces = await get('province/all');
  const province = (Array.isArray(provinces) ? provinces : []).find(item => samePlace(item?.name, place.province));
  if (!province?.code) throw new Error('未能识别城市');
  const cities = await get('province/' + encodeURIComponent(province.code));
  const station = matchWeatherStation(provinces, cities, place);
  if (!station) throw new Error('未能识别城市');
  return station;
}

export function weatherDisplay(weather, input, offset) {
  const date = weatherDate(input, offset);
  const item = offset ? weather?.forecasts?.find(day => day.date === date) : weather?.today;
  if (!item || item.date !== date || !item.text) {
    return { image: '/static/weather/unknown.png', text: weather ? '暂无数据' : '读取中', degrees: '—' };
  }
  const hour = new Date(input).getHours();
  const night = !offset && (hour < 6 || hour >= 18);
  return { ...item, image: '/static/weather/' + weatherArt(item.text, night) + '.png' };
}

async function requestWeather(input) {
  const station = await resolveStation(await lookupPlace());
  const response = await get('weather?stationid=' + encodeURIComponent(station.code));
  const result = parseWeather(response.data, input);
  if (!result.city) result.city = station.city || '';
  return result;
}

// A single attempt is shared by concurrent pages and persisted across restarts.
// If offline, use only forecasts whose dates still match the displayed days.
export function createWeatherLoader(storage, request = requestWeather) {
  let pending;
  let cached;
  return function load(input) {
    const date = weatherDate(input);
    if (pending?.date === date) return pending.promise;
    if (!cached) {
      try { cached = storage.getStorageSync(CACHE_KEY); } catch (e) { /* Memory cache only. */ }
    }
    if (cached?.date === date) return Promise.resolve(cached);
    const promise = request(input).catch(() => {
      const forecasts = Array.isArray(cached?.forecasts) ? cached.forecasts : [];
      const today = forecasts.find(item => item.date === date);
      return { date, city: today ? cached.city : '', today, forecasts, offline: true };
    }).then(result => {
      if (pending?.promise === promise) {
        cached = result;
        try { storage.setStorageSync(CACHE_KEY, result); } catch (e) { /* Memory cache only. */ }
        pending = null;
      }
      return result;
    });
    pending = { date, promise };
    return promise;
  };
}

let loader;
export function loadWeather(input) {
  if (!loader) loader = createWeatherLoader(uni);
  return loader(input);
}
