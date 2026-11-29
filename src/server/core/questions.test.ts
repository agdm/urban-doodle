import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameDayTimes } from './gameDay.ts';
import {
  buildQuestion,
  CITIES,
  climateSiteFor,
  DAY_SLOTS,
  dayHigh,
  dayRainChance,
  getQuestions,
  RAIN_RANGE,
  type Forecaster,
} from './questions.ts';
import { memoryStore } from './store.ts';
import type { ForecastPeriod } from './weather.ts';

const DATE = '2026-11-13';
const times = gameDayTimes(DATE);

const period = (over: Partial<ForecastPeriod>): ForecastPeriod => ({
  name: 'Saturday',
  startTime: '2026-11-14T06:00:00-05:00',
  isDaytime: true,
  temperature: 53,
  temperatureUnit: 'F',
  // Dry by default, so a fixture gets a high-temperature question.
  precipitationChance: 0,
  shortForecast: 'Mostly Sunny',
  ...over,
});

// Tonight, then Saturday: the question is about Saturday.
const week = (high: number): ForecastPeriod[] => [
  period({
    name: 'Tonight',
    startTime: '2026-11-13T18:00:00-05:00',
    isDaytime: false,
    temperature: 40,
  }),
  period({
    name: 'Friday',
    startTime: '2026-11-13T06:00:00-05:00',
    temperature: 61,
  }),
  period({ temperature: high }),
];

const [nyc, seattle] = DAY_SLOTS;

// A forecast with only the 12-hour blocks (no hourly forecast).
const blocks = (periods: ForecastPeriod[]) => ({ periods, hourly: [] });

test('buildQuestion sets the line half a degree under the forecast high', () => {
  assert.ok(nyc);
  const q = buildQuestion(nyc, times, blocks(week(53)));
  assert.equal(q?.kind, 'overUnder');
  assert.deepEqual(q?.rule, {
    metric: 'highTemp',
    comparison: 'gt',
    value: 52.5,
    unit: 'F',
  });
  assert.deepEqual(q?.forecast, { value: 53, unit: 'F' });
  assert.equal(q?.headline, "Will New York's high be over 52.5°F?");
  assert.equal(q?.note, 'mostly sunny');
  assert.equal(q?.weatherDate, '2026-11-14');
  assert.equal(q?.closesAt, times.closesAt);
});

test('buildQuestion turns the rain chance into a measurable-rain question', () => {
  assert.ok(seattle);
  const q = buildQuestion(
    seattle,
    times,
    blocks([period({ precipitationChance: 80 })])
  );
  assert.equal(q?.kind, 'yesNo');
  assert.deepEqual(q?.forecast, { value: 80, unit: '%' });
  assert.equal(q?.rule.comparison, 'gte');
  assert.equal(
    q?.headline,
    'Will Seattle get measurable rain on Saturday (midnight to midnight)?'
  );
});

// Friday night, Saturday and Saturday night, for a Saturday question.
const rainBlocks = (
  fridayNight: number,
  saturday: number,
  saturdayNight: number
): ForecastPeriod[] => [
  period({
    name: 'Tonight',
    startTime: '2026-11-13T18:00:00-08:00',
    isDaytime: false,
    precipitationChance: fridayNight,
  }),
  period({
    startTime: '2026-11-14T06:00:00-08:00',
    precipitationChance: saturday,
  }),
  period({
    name: 'Saturday Night',
    startTime: '2026-11-14T18:00:00-08:00',
    isDaytime: false,
    precipitationChance: saturdayNight,
  }),
];

test('dayRainChance covers the whole date, counting each night block at half', () => {
  // 1 - (1 - 0.08)(1 - 0.20)(1 - 0.30) = 0.4848
  assert.equal(dayRainChance(rainBlocks(40, 8, 60), '2026-11-14'), 48);
  assert.equal(dayRainChance(rainBlocks(0, 8, 0), '2026-11-14'), 8);
  assert.equal(dayRainChance(rainBlocks(100, 100, 100), '2026-11-14'), 100);
});

test('dayRainChance skips a missing night block and needs the daytime one', () => {
  const [, saturday, saturdayNight] = rainBlocks(40, 8, 60);
  assert.ok(saturday && saturdayNight);
  // 1 - (1 - 0.08)(1 - 0.30) = 0.356
  assert.equal(dayRainChance([saturday, saturdayNight], '2026-11-14'), 36);
  assert.equal(dayRainChance([saturday], '2026-11-14'), 8);
  assert.equal(dayRainChance([saturdayNight], '2026-11-14'), null);
});

test('buildQuestion starts a rain question at the whole-day chance', () => {
  assert.ok(seattle);
  const q = buildQuestion(seattle, times, blocks(rainBlocks(40, 8, 60)));
  assert.deepEqual(q?.forecast, { value: 48, unit: '%' });
});

test('buildQuestion returns null when the forecast has no daytime period for the weather date', () => {
  assert.ok(nyc);
  assert.equal(
    buildQuestion(
      nyc,
      times,
      blocks([period({ startTime: '2026-11-15T06:00:00-05:00' })])
    ),
    null
  );
});

// 24 hourly forecasts for Saturday in New York (EST), midnight to midnight,
// plus an hour on each side that must be ignored. `temps` overrides by hour.
const saturdayHours = (temps: Record<number, number> = {}): ForecastPeriod[] =>
  Array.from({ length: 26 }, (_, i) => {
    const hour = i - 1;
    return period({
      name: '',
      startTime: new Date(
        Date.parse('2026-11-14T05:00:00Z') + hour * 3_600_000
      ).toISOString(),
      temperature: temps[hour] ?? (hour < 0 || hour > 23 ? 70 : 45),
    });
  });

test('dayHigh is the warmest hour from midnight to midnight', () => {
  assert.equal(
    dayHigh(saturdayHours({ 14: 53 }), '2026-11-14', 'America/New_York'),
    53
  );
  // A front makes the warmest hour come before dawn.
  assert.equal(
    dayHigh(saturdayHours({ 4: 57, 14: 53 }), '2026-11-14', 'America/New_York'),
    57
  );
});

test('dayHigh is null unless all 24 hours are there', () => {
  const missing = saturdayHours().filter(
    (h) => !h.startTime.startsWith('2026-11-14T10')
  );
  assert.equal(dayHigh(missing, '2026-11-14', 'America/New_York'), null);
  assert.equal(dayHigh([], '2026-11-14', 'America/New_York'), null);
});

test('buildQuestion raises the high line for a warmer hour outside the daytime block', () => {
  assert.ok(nyc);
  const early = buildQuestion(nyc, times, {
    periods: week(53),
    hourly: saturdayHours({ 4: 57, 14: 53 }),
  });
  assert.equal(early?.rule.value, 56.5);
  assert.deepEqual(early?.forecast, { value: 57, unit: 'F' });
  assert.equal(early?.headline, "Will New York's high be over 56.5°F?");

  // An hourly peak under the daytime high leaves the daytime high.
  const lowHours = buildQuestion(nyc, times, {
    periods: week(53),
    hourly: saturdayHours({ 14: 51 }),
  });
  assert.equal(lowHours?.rule.value, 52.5);

  const fallback = buildQuestion(nyc, times, {
    periods: week(53),
    hourly: saturdayHours().slice(0, 12),
  });
  assert.equal(fallback?.rule.value, 52.5);
});

test('getQuestions builds the day once and keeps the line when the forecast changes', async () => {
  const store = memoryStore();
  let high = 53;
  let fetches = 0;
  const forecast: Forecaster = () => {
    fetches += 1;
    return Promise.resolve(blocks(week(high)));
  };

  const first = await getQuestions(store, forecast, DATE);
  assert.equal(first.length, 3);
  assert.equal(fetches, 3);

  high = 60;
  const again = await getQuestions(store, forecast, DATE);
  assert.equal(fetches, 3);
  assert.equal(again.find((q) => q.id === 'q-nyc')?.rule.value, 52.5);

  // A new game day gets a new set.
  const tomorrow = await getQuestions(store, forecast, '2026-11-14');
  assert.equal(fetches, 6);
  assert.equal(tomorrow.length, 0); // week() has no Sunday period
});

test('getQuestions stores nothing when a city fails, so the next request retries', async () => {
  const store = memoryStore();
  let fail = true;
  const forecast: Forecaster = (lat) =>
    fail && lat > 45
      ? Promise.reject(new Error('NWS 500'))
      : Promise.resolve(blocks(week(53)));

  const partial = await getQuestions(store, forecast, DATE);
  assert.deepEqual(
    partial.map((q) => q.id),
    ['q-nyc', 'q-san']
  );

  fail = false;
  const full = await getQuestions(store, forecast, DATE);
  assert.equal(full.length, 3);
});

test('every city settles from its own climate report station, and is forecast there', () => {
  assert.equal(CITIES.length, 20);
  const ids = new Set(CITIES.map((c) => c.city.id));
  const sites = new Set(CITIES.map((c) => c.climateSite));
  assert.equal(ids.size, CITIES.length);
  assert.equal(sites.size, CITIES.length);
  for (const station of CITIES) {
    assert.match(station.climateSite, /^[A-Z]{3}$/);
    assert.equal(climateSiteFor(station.city.id), station.climateSite);
    // A real IANA zone, or this throws.
    new Intl.DateTimeFormat('en-US', { timeZone: station.city.timeZone });
    assert.ok(station.lat > 24 && station.lat < 50, station.city.name);
    assert.ok(station.lon > -125 && station.lon < -66, station.city.name);
  }
  assert.equal(climateSiteFor('nowhere'), undefined);
});

test('the cities already played keep their ids, so their days still settle', () => {
  assert.equal(climateSiteFor('nyc'), 'NYC');
  assert.equal(climateSiteFor('sea'), 'SEA');
  assert.equal(climateSiteFor('san'), 'SAN');
});

test('buildQuestion asks about rain only when the day is a real call', () => {
  assert.ok(seattle);
  const kindAt = (chance: number) =>
    buildQuestion(
      seattle,
      times,
      blocks([period({ precipitationChance: chance })])
    )?.kind;
  assert.equal(kindAt(RAIN_RANGE.min - 1), 'overUnder');
  assert.equal(kindAt(RAIN_RANGE.min), 'yesNo');
  assert.equal(kindAt(RAIN_RANGE.max), 'yesNo');
  assert.equal(kindAt(RAIN_RANGE.max + 1), 'overUnder');
});

test('buildQuestion labels the question by its type unless the slot says otherwise', () => {
  assert.ok(nyc && seattle);
  const wet = blocks([period({ precipitationChance: 50 })]);
  const dry = blocks([period({ precipitationChance: 0 })]);
  assert.equal(buildQuestion(seattle, times, wet)?.category, 'rain');
  assert.equal(buildQuestion(seattle, times, dry)?.category, 'steady');
  // New York is the test hometown either way.
  assert.equal(buildQuestion(nyc, times, wet)?.category, 'hometown');
  assert.equal(buildQuestion(nyc, times, wet)?.kind, 'yesNo');
});
