import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameDayTimes } from './gameDay.ts';
import {
  buildDay,
  buildQuestion,
  CITIES,
  cityStation,
  climateSiteFor,
  DAY_SIZE,
  dayHigh,
  dayRainChance,
  getDayQuestions,
  getQuestions,
  getStoredQuestions,
  RAIN_RANGE,
  rankQuestions,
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

const nyc = cityStation('nyc');
const seattle = cityStation('sea');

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
  assert.equal(q?.headline, 'Will the high in New York be over 52.5°F?');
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
  assert.equal(early?.headline, 'Will the high in New York be over 56.5°F?');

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

// A forecast for every city: dry with a 53F high, except the cities in `wet`,
// which get that rain chance. Counts fetches; `failing` cities reject.
const allCities = (wet: Record<string, number> = {}) => {
  const state = { fetches: 0, high: 53, failing: new Set<string>() };
  const forecast: Forecaster = (lat, lon) => {
    state.fetches += 1;
    const id = CITIES.find((c) => c.lat === lat && c.lon === lon)?.city.id;
    if (!id || state.failing.has(id)) {
      return Promise.reject(new Error('NWS 500'));
    }
    // Saturday through Monday, for game days Friday through Sunday.
    return Promise.resolve(
      blocks(
        ['2026-11-14', '2026-11-15', '2026-11-16'].map((day) =>
          period({
            startTime: `${day}T06:00:00-05:00`,
            temperature: state.high,
            precipitationChance: wet[id] ?? 0,
          })
        )
      )
    );
  };
  return { forecast, state };
};

// Errors from cities set to fail are expected; keep the test output clean.
const quietly = async <T>(run: () => Promise<T>): Promise<T> => {
  const error = console.error;
  console.error = () => {};
  try {
    return await run();
  } finally {
    console.error = error;
  }
};

test('getQuestions builds every city once, shows three, and keeps the lines when the forecast changes', async () => {
  const store = memoryStore();
  const { forecast, state } = allCities({ sea: 40 });

  const first = await getQuestions(store, forecast, DATE);
  assert.equal(first.length, DAY_SIZE);
  assert.equal(state.fetches, CITIES.length);
  assert.equal((await getStoredQuestions(store, DATE)).length, CITIES.length);

  state.high = 60;
  const again = await getQuestions(store, forecast, DATE);
  assert.equal(state.fetches, CITIES.length);
  assert.deepEqual(again, first);
  assert.ok(again.every((q) => q.forecast.value !== 60));

  // A new game day gets a new set.
  await getQuestions(store, forecast, '2026-11-14');
  assert.equal(state.fetches, 2 * CITIES.length);
});

test('getQuestions shows one rain question, the closest call, and spreads the rest across time zones', async () => {
  const { forecast } = allCities({ sea: 30, mia: 55, chi: 75 });
  const shown = await getQuestions(memoryStore(), forecast, DATE);
  const [rain, ...highs] = shown;
  assert.equal(rain?.id, 'q-mia');
  assert.equal(rain?.kind, 'yesNo');
  assert.ok(highs.every((q) => q.kind === 'overUnder'));
  const zones = new Set(shown.map((q) => q.city.timeZone));
  assert.equal(zones.size, DAY_SIZE);
});

test('rankQuestions counts Detroit and New York as one time zone', () => {
  const built = ['nyc', 'det', 'chi', 'la'].flatMap((id) => {
    const station = cityStation(id);
    return (station && buildQuestion(station, times, blocks(week(53)))) || [];
  });
  for (const date of ['2026-11-13', '2026-11-14', '2026-11-15']) {
    const top = rankQuestions(built, date, new Set()).slice(0, DAY_SIZE);
    assert.ok(!(top.includes('q-nyc') && top.includes('q-det')), date);
  }
});

test("getQuestions doesn't show a city from the last two days", async () => {
  const store = memoryStore();
  const { forecast } = allCities();
  const seen = new Set<string>();
  for (const date of ['2026-11-13', '2026-11-14', '2026-11-15']) {
    const ids = (await getQuestions(store, forecast, date)).map((q) => q.id);
    assert.equal(ids.length, DAY_SIZE);
    for (const id of ids) {
      assert.ok(!seen.has(id), `${id} shown again on ${date}`);
      seen.add(id);
    }
  }
});

test('getQuestions freezes the lineup once three cities are built, and buildDay fills in the rest', async () => {
  const store = memoryStore();
  const { forecast, state } = allCities();
  // NWS is down for all but three cities: not enough to freeze until it is.
  for (const c of CITIES.slice(2)) state.failing.add(c.city.id);
  const two = await quietly(() => getQuestions(store, forecast, DATE));
  assert.equal(two.length, 2);

  state.failing.delete(CITIES[2]?.city.id ?? '');
  const three = await quietly(() => getQuestions(store, forecast, DATE));
  assert.equal(three.length, DAY_SIZE);

  // Player requests don't refetch once the lineup is frozen...
  const fetches = state.fetches;
  await getQuestions(store, forecast, DATE);
  assert.equal(state.fetches, fetches);

  // ...but the daily job keeps building the missing cities, and the lineup stays.
  state.failing.clear();
  const day = await buildDay(store, forecast, DATE);
  assert.equal(day.built, CITIES.length);
  assert.deepEqual(day.shown, three);
});

test('a day frozen before there were 20 cities keeps its questions', async () => {
  const store = memoryStore();
  const { forecast, state } = allCities();
  const old = (await getQuestions(memoryStore(), forecast, DATE)).slice(0, 2);
  await store.set(`questions:${DATE}`, JSON.stringify(old));
  const fetches = state.fetches;

  assert.deepEqual(await getQuestions(store, forecast, DATE), old);
  assert.deepEqual(await getStoredQuestions(store, DATE), old);
  assert.deepEqual((await buildDay(store, forecast, DATE)).shown, old);
  assert.equal(state.fetches, fetches);
});

test('getStoredQuestions lists the shown questions first, in order', async () => {
  const store = memoryStore();
  const { forecast } = allCities({ pdx: 50 });
  const shown = await getQuestions(store, forecast, DATE);
  const stored = await getStoredQuestions(store, DATE);
  assert.deepEqual(stored.slice(0, DAY_SIZE), shown);
});

test('rankQuestions is the same for the same day and changes from day to day', () => {
  assert.ok(nyc && seattle);
  const built = CITIES.flatMap(
    (c) => buildQuestion(c, times, blocks(week(53))) ?? []
  );
  const today = rankQuestions(built, DATE, new Set());
  assert.deepEqual(rankQuestions(built, DATE, new Set()), today);
  assert.equal(today.length, CITIES.length);
  assert.notDeepEqual(
    rankQuestions(built, '2026-11-14', new Set()).slice(0, DAY_SIZE),
    today.slice(0, DAY_SIZE)
  );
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

test('buildQuestion labels the question by its type', () => {
  assert.ok(seattle);
  const wet = blocks([period({ precipitationChance: 50 })]);
  const dry = blocks([period({ precipitationChance: 0 })]);
  assert.equal(buildQuestion(seattle, times, wet)?.category, 'rain');
  assert.equal(buildQuestion(seattle, times, dry)?.category, 'steady');
  assert.equal(buildQuestion(seattle, times, dry)?.id, 'q-sea');
});

test('a hometown leads the day, labeled hometown, followed by the top of the lineup', async () => {
  const store = memoryStore();
  const { forecast } = allCities();
  const shared = await getQuestions(store, forecast, DATE);
  const sharedIds = shared.map((q) => q.id);
  assert.ok(!sharedIds.includes('q-msp'));

  const home = await getQuestions(store, forecast, DATE, 'msp');
  assert.deepEqual(
    home.map((q) => q.id),
    ['q-msp', ...sharedIds.slice(0, 2)]
  );
  assert.equal(home[0]?.category, 'hometown');
  // Other subreddits still see Minneapolis's question by its own category.
  const stored = await getStoredQuestions(store, DATE);
  assert.equal(stored.find((q) => q.id === 'q-msp')?.category, 'steady');

  // A hometown that's in the shared three isn't asked twice: the fourth fills in.
  const [first] = sharedIds;
  assert.ok(first);
  const overlap = await getQuestions(
    store,
    forecast,
    DATE,
    first.replace('q-', '')
  );
  assert.equal(overlap.length, DAY_SIZE);
  assert.equal(new Set(overlap.map((q) => q.id)).size, DAY_SIZE);
  assert.equal(overlap[0]?.id, first);

  // A past day reads the same set back without building anything.
  assert.deepEqual(await getDayQuestions(store, DATE, 'msp'), home);
  assert.deepEqual(await getDayQuestions(store, DATE, null), shared);
});

test('high headlines read "the high in" for every city, New Orleans included', () => {
  const orleans = cityStation('nol');
  assert.ok(orleans);
  const q = buildQuestion(orleans, times, blocks(week(57)));
  assert.equal(q?.headline, 'Will the high in New Orleans be over 56.5°F?');
});
