import { test } from 'node:test';
import { threeCities } from './threeCities.test.ts';
import assert from 'node:assert/strict';
import { getCalls, placeCall } from './calls.ts';
import type { ClimateSource, DailyClimate } from './climate.ts';
import { getQuestions, type Forecaster } from './questions.ts';
import {
  getSettlements,
  resultsDate,
  scoreCalls,
  settleDay,
} from './settle.ts';
import { memoryStore } from './store.ts';
import type { ForecastPeriod } from './weather.ts';

// Game day Friday Nov 13: calls on Saturday's weather, settled 7am Eastern Sunday.
const DATE = '2026-11-13';
const BEFORE_SETTLE = new Date('2026-11-15T11:59:00Z');
const AFTER_SETTLE = new Date('2026-11-15T12:00:00Z');

const saturday: ForecastPeriod = {
  name: 'Saturday',
  startTime: '2026-11-14T06:00:00-05:00',
  isDaytime: true,
  temperature: 53,
  temperatureUnit: 'F',
  precipitationChance: 0,
  shortForecast: 'Cloudy',
};
// Rain likely in Seattle (a rain question), dry elsewhere (high questions).
const forecast: Forecaster = threeCities((lat) =>
  Promise.resolve({
    periods: [
      lat > 45
        ? { ...saturday, precipitationChance: 70, shortForecast: 'Rain' }
        : saturday,
    ],
    hourly: [],
  })
);

// Saturday's reports: New York 50 (Under 52.5 wins), Seattle 0.31 in (Yes),
// San Diego 57 (Over 52.5 wins).
const reports: Record<string, DailyClimate> = {
  NYC: { date: '2026-11-14', final: true, maxTemp: 50, precipitation: 0 },
  SEA: { date: '2026-11-14', final: true, maxTemp: 48, precipitation: 0.31 },
  SAN: { date: '2026-11-14', final: true, maxTemp: 57, precipitation: 0 },
};

const setup = async (available = reports) => {
  const store = memoryStore();
  await getQuestions(store, forecast, DATE);
  const asked: string[] = [];
  const climate: ClimateSource = (site, date) => {
    asked.push(`${site} ${date}`);
    return Promise.resolve(available[site] ?? null);
  };
  return { store, climate, asked };
};

test('settleDay waits for the settle time', async () => {
  const { store, climate, asked } = await setup();
  const result = await settleDay(store, climate, DATE, BEFORE_SETTLE);
  assert.deepEqual(result, { date: DATE, settled: [], waiting: [] });
  assert.deepEqual(asked, []);
});

test('settleDay settles each question from its climate report, once', async () => {
  const { store, climate, asked } = await setup();
  const result = await settleDay(store, climate, DATE, AFTER_SETTLE);
  assert.deepEqual(result.settled, ['q-sea', 'q-nyc', 'q-san']);
  assert.deepEqual(asked, [
    'SEA 2026-11-14',
    'NYC 2026-11-14',
    'SAN 2026-11-14',
  ]);

  const byId = Object.fromEntries(
    (await getSettlements(store, DATE)).map((s) => [s.questionId, s])
  );
  assert.deepEqual(byId['q-nyc']?.actual, { value: 50, unit: 'F' });
  assert.equal(byId['q-nyc']?.winningSide, 'no');
  assert.deepEqual(byId['q-sea']?.actual, { value: 0.31, unit: 'in' });
  assert.equal(byId['q-sea']?.winningSide, 'yes');
  assert.equal(byId['q-san']?.winningSide, 'yes');

  const again = await settleDay(store, climate, DATE, AFTER_SETTLE);
  assert.deepEqual(again.settled, []);
  assert.equal(asked.length, 3);
});

test('settleDay leaves a question waiting until its report is out', async () => {
  const { NYC, SAN } = reports;
  assert.ok(NYC && SAN);
  const available: Record<string, DailyClimate> = { NYC, SAN };
  const { store, climate } = await setup(available);
  const first = await settleDay(store, climate, DATE, AFTER_SETTLE);
  assert.deepEqual(first.waiting, ['q-sea']);

  const { SEA } = reports;
  assert.ok(SEA);
  available.SEA = SEA;
  const later = await settleDay(store, climate, DATE, AFTER_SETTLE);
  assert.deepEqual(later.settled, ['q-sea']);
  assert.equal((await getSettlements(store, DATE)).length, 3);
});

test('settleDay leaves a day that was never built alone', async () => {
  const { store, climate } = await setup();
  const result = await settleDay(store, climate, '2026-11-01', AFTER_SETTLE);
  assert.deepEqual(result, { date: '2026-11-01', settled: [], waiting: [] });
});

test('scoreCalls scores the called questions with the +5 bonus', async () => {
  const { store, climate } = await setup();
  const questions = await getQuestions(store, forecast, DATE);
  const call = (questionId: string, side: 'yes' | 'no', yesPct: number) =>
    placeCall(store, {
      date: DATE,
      userId: 't2_alice',
      subreddit: 'nyc',
      questionId,
      side,
      yesPct,
      baseYesPct: yesPct,
      now: new Date('2026-11-13T20:00:00Z'),
    });
  await call('q-nyc', 'no', 62); // price 38, wins: 100 - 38 + 5
  await call('q-san', 'no', 55); // price 45, loses: -(45 - 5)
  await settleDay(store, climate, DATE, AFTER_SETTLE);

  const scored = scoreCalls(
    questions,
    await getCalls(store, DATE, 't2_alice'),
    await getSettlements(store, DATE)
  );
  assert.deepEqual(
    scored.map((s) => [s.question.id, s.points]),
    [
      ['q-nyc', 67],
      ['q-san', -40],
    ]
  );
});

test('resultsDate is the latest game day settled by now', () => {
  // 6:59am Eastern Sunday: Friday's calls haven't settled, Thursday's have.
  assert.equal(resultsDate(new Date('2026-11-15T11:59:00Z')), '2026-11-12');
  // 7am Eastern Sunday onward: Friday's.
  assert.equal(resultsDate(AFTER_SETTLE), '2026-11-13');
  assert.equal(resultsDate(new Date('2026-11-16T04:59:00Z')), '2026-11-13');
});
