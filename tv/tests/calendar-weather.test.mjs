import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { getCalendarExtra } from '../src/utils/calendarCn.js';
import { createWeatherLoader, matchWeatherStation, parseWeather, placeKey, weatherArt, weatherDate, weatherDisplay } from '../src/utils/weather.js';

const today = new Date(2026, 11, 31, 18, 30);
const tomorrow = new Date(2027, 0, 1, 0, 1);
const forecast = offset => ({
  date: weatherDate(today, offset),
  day: { weather: { info: '多云', temperature: '4' } },
  night: { weather: { info: '晴', temperature: '-5' } },
});
const sample = {
  real: { station: { city: '北京' }, publish_time: '2026-12-31 18:00', weather: { info: '-', img: '9999', temperature: -2.1 } },
  predict: { detail: [forecast(0), forecast(1), forecast(2)] },
};

test('calendar art only appears on the actual holiday or solar term', () => {
  const names = new Set();
  for (const year of [2025, 2026, 2027]) {
    for (let day = 1; day <= 365; day++) {
      const { illustration, holidayText } = getCalendarExtra(new Date(year, 0, day, 12));
      assert.equal(Boolean(illustration), Boolean(holidayText));
      if (illustration) names.add(illustration);
    }
  }
  for (const name of names) assert.ok(existsSync(new URL('..' + name, import.meta.url)), name);
  assert.equal(names.size, 58);
  const both = getCalendarExtra(new Date(2026, 5, 21, 8));
  assert.equal(both.holidayText, '父亲节 · 夏至');
  assert.equal(both.illustration, '/static/holidays/father.png');
  assert.equal(getCalendarExtra(new Date(2026, 11, 22, 0)).illustration, '/static/seasons/22.png');
});

test('map a public-IP city onto the matching NMC station', () => {
  assert.equal(placeKey('陕西省'), '陕西');
  assert.equal(placeKey('西安市'), '西安');
  const station = matchWeatherStation(
    [{ code: 'ABJ', name: '北京市' }, { code: 'ASN', name: '陕西省' }],
    [{ code: 'RfjCI', city: '西安' }, { code: 'FXoMd', city: '咸阳' }],
    { province: '陕西', city: '西安' },
  );
  assert.equal(station.code, 'RfjCI');
  assert.equal(matchWeatherStation(
    [{ code: 'ABJ', name: '北京市' }],
    [{ code: 'Wqsps', city: '北京' }],
    { province: '北京市', city: '北京' },
  ).code, 'Wqsps');
});

test('combine current temperature with the matching forecast when observations are missing', () => {
  const data = parseWeather(sample, today);
  assert.equal(data.today.degrees, '-2°C');
  assert.equal(weatherDisplay(data, today, 0).image, '/static/weather/night-clear.png');
  assert.equal(weatherDisplay(data, new Date(2026, 11, 31, 9), 0).image, '/static/weather/clear.png');
  assert.equal(weatherDisplay(data, today, 1).degrees, '-5～4°C');
  assert.equal(weatherDisplay(data, tomorrow, 0).degrees, '—');
  assert.equal(weatherArt('雷阵雨伴有冰雹'), 'hail');
  assert.equal(weatherArt('暴雨到大暴雨'), 'downpour');
  assert.equal(weatherArt('雨夹雪'), 'sleet');
  assert.equal(weatherArt('特强浓雾'), 'fog');
  assert.throws(() => parseWeather({ predict: { detail: [forecast(0)] } }, today));
});

test('every supported NMC code resolves to a local illustration even without a description', () => {
  const codes = [...Array.from({ length: 33 }, (_, i) => i), 49, 53, 54, 55, 56, 57, 58, 301, 302];
  for (const img of codes) {
    const real = { ...sample.real, weather: { img, temperature: 0 } };
    const data = parseWeather({ ...sample, real }, today);
    const { degrees, image } = weatherDisplay(data, today, 0);
    assert.equal(degrees, '0°C');
    assert.notEqual(image, '/static/weather/unknown.png');
    assert.ok(existsSync(new URL('..' + image, import.meta.url)), image);
  }
});

test('reuse concurrent and persisted requests, then roll over offline by forecast date', async () => {
  let stored;
  let calls = 0;
  const storage = {
    getStorageSync: () => stored,
    setStorageSync: (_, value) => { stored = value; },
  };
  const query = async input => {
    calls++;
    if (input === tomorrow) throw new Error('offline');
    return parseWeather(sample, input);
  };
  const load = createWeatherLoader(storage, query);
  await Promise.all([load(today), load(today)]);
  const reopened = createWeatherLoader(storage, query);
  assert.equal((await reopened(today)).city, '北京');
  assert.equal(calls, 1);
  const fallback = await reopened(tomorrow);
  assert.equal(fallback.today.date, '2027-01-01');
  assert.equal(weatherDisplay(fallback, tomorrow, 1).date, '2027-01-02');
  await reopened(tomorrow);
  assert.equal(calls, 2);
});
