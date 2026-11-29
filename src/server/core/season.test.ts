import { test } from 'node:test';
import { threeCities } from './threeCities.test.ts';
import assert from 'node:assert/strict';
import { placeCall } from './calls.ts';
import type { ClimateSource } from './climate.ts';
import { getQuestions, type Forecaster } from './questions.ts';
import {
  getLeaderboard,
  getStats,
  recordDay,
  scoreDay,
  currentSeason,
  seasonOf,
  streakDays,
} from './season.ts';
import { settleDay } from './settle.ts';
import { memoryStore } from './store.ts';

// Game day Friday Nov 13, settled 7am Eastern Sunday Nov 15.
const DATE = '2026-11-13';
const SETTLED = new Date('2026-11-15T12:00:00Z');

// Rain likely in Seattle (a rain question), dry elsewhere (high questions).
const forecast: Forecaster = threeCities((lat) =>
  Promise.resolve({
    periods: [
      {
        name: 'Saturday',
        startTime: '2026-11-14T06:00:00-05:00',
        isDaytime: true,
        temperature: 53,
        temperatureUnit: 'F',
        precipitationChance: lat > 45 ? 70 : 0,
        shortForecast: 'Rain',
      },
    ],
    hourly: [],
  })
);

// New York 50 (Under wins), Seattle dry (No wins), San Diego 57 (Over wins).
const climate: ClimateSource = (site, date) =>
  Promise.resolve({
    date,
    final: true,
    maxTemp: site === 'SAN' ? 57 : 50,
    precipitation: 0,
  });

const call = (
  store: ReturnType<typeof memoryStore>,
  userId: string,
  questionId: string,
  side: 'yes' | 'no',
  date = DATE,
  subreddit = 'nyc'
) =>
  placeCall(store, {
    date,
    userId,
    subreddit,
    questionId,
    side,
    yesPct: 50,
    baseYesPct: 50,
    now: new Date(`${date}T20:00:00Z`),
  });

test('seasonOf is the month a game day settles in', () => {
  // Settles 7am Nov 30: November.
  assert.equal(seasonOf('2026-11-28'), '2026-11');
  // The last two game days of a month settle on the 1st and 2nd.
  assert.equal(seasonOf('2026-11-29'), '2026-12');
  assert.equal(seasonOf('2026-11-30'), '2026-12');
  assert.equal(seasonOf('2026-12-31'), '2027-01');
});

test('currentSeason is this month, Eastern', () => {
  // 11pm Eastern on Nov 30 is already Dec 1 in UTC.
  assert.equal(currentSeason(new Date('2026-12-01T04:00:00Z')), '2026-11');
  assert.equal(currentSeason(new Date('2026-12-01T05:00:00Z')), '2026-12');
});

test('recordDay sets the day and totals the month, so running twice is safe', async () => {
  const store = memoryStore();
  assert.equal(await recordDay(store, 't2_a', 'nyc', '2026-11-12', 40), 40);
  assert.equal(await recordDay(store, 't2_a', 'nyc', '2026-11-13', -10), 30);
  assert.equal(await recordDay(store, 't2_a', 'nyc', '2026-11-13', -10), 30);
  // Nov 29 settles Dec 1, so it starts December's season.
  assert.equal(await recordDay(store, 't2_a', 'nyc', '2026-11-29', 25), 25);
});

test('streakDays counts days played in a row, and today only once played', () => {
  const played = new Set(['2026-11-10', '2026-11-11', '2026-11-12']);
  assert.equal(streakDays(played, '2026-11-13'), 3);
  assert.equal(streakDays(new Set([...played, '2026-11-13']), '2026-11-13'), 4);
  // Missing yesterday breaks it.
  assert.equal(streakDays(played, '2026-11-14'), 0);
  assert.equal(streakDays(new Set(), '2026-11-13'), 0);
});

test('scoreDay adds every player to the season once the whole day settles', async () => {
  const store = memoryStore();
  await getQuestions(store, forecast, DATE);
  // Price 50 on every call: a right call earns 55, a wrong one loses 45.
  await call(store, 't2_alice', 'q-nyc', 'no'); // right
  await call(store, 't2_alice', 'q-sea', 'no'); // right
  await call(store, 't2_bob', 'q-san', 'no'); // wrong
  await call(store, 't2_cara', 'q-san', 'yes'); // right

  // Not settled yet: nothing scored.
  assert.equal(await scoreDay(store, DATE), 0);

  await settleDay(store, climate, DATE, SETTLED);
  assert.equal(await scoreDay(store, DATE), 3);
  assert.equal(await scoreDay(store, DATE), 0);

  const viewer = (userId: string) => ({ userId, subreddit: 'nyc' });
  const alice = await getStats(store, viewer('t2_alice'), SETTLED);
  assert.equal(alice.seasonPoints, 110);
  assert.deepEqual(alice.rank, {
    position: 1,
    of: 3,
    scope: { kind: 'subreddit', name: 'nyc' },
  });
  // Played Friday, not Saturday: the streak ended.
  assert.equal(alice.streakDays, 0);

  const cara = await getStats(store, viewer('t2_cara'), SETTLED);
  assert.equal(cara.seasonPoints, 55);
  assert.equal(cara.rank?.position, 2);
  const bob = await getStats(store, viewer('t2_bob'), SETTLED);
  assert.equal(bob.seasonPoints, -45);
  assert.equal(bob.rank?.position, 3);
});

test('getStats counts the streak through today and gives a new player zeros', async () => {
  const store = memoryStore();
  await call(store, 't2_alice', 'q-nyc', 'no', '2026-11-12');
  await call(store, 't2_alice', 'q-nyc', 'no', '2026-11-13');
  // 6pm Eastern Friday Nov 13.
  const friday = new Date('2026-11-13T23:00:00Z');
  const stats = await getStats(
    store,
    { userId: 't2_alice', subreddit: 'nyc' },
    friday
  );
  assert.deepEqual(stats, { seasonPoints: 0, allTimePoints: 0, streakDays: 2 });
  assert.deepEqual(
    await getStats(store, { userId: null, subreddit: 'nyc' }, friday),
    { seasonPoints: 0, allTimePoints: 0, streakDays: 0 }
  );
});

test('the rank is within the subreddit you play from; All Reddit gets its own board', async () => {
  const store = memoryStore();
  await getQuestions(store, forecast, DATE);
  await call(store, 't2_alice', 'q-nyc', 'no'); // right, r/nyc
  await call(store, 't2_dan', 'q-nyc', 'no', DATE, 'Seattle'); // right, r/Seattle
  await call(store, 't2_dan', 'q-sea', 'no', DATE, 'Seattle'); // right
  await settleDay(store, climate, DATE, SETTLED);
  await scoreDay(store, DATE);

  const alice = await getStats(
    store,
    { userId: 't2_alice', subreddit: 'nyc' },
    SETTLED
  );
  // Dan scored more, but on r/Seattle's board.
  assert.equal(alice.rank?.position, 1);
  assert.equal(alice.rank?.of, 1);
  assert.equal(await store.zCard('board:2026-11'), 2);
  assert.equal(await store.zRank('board:2026-11', 't2_dan'), 1);
});

test('getLeaderboard lists the top of the subreddit board with names, highest first', async () => {
  const store = memoryStore();
  await getQuestions(store, forecast, DATE);
  await placeCall(store, {
    date: DATE,
    userId: 't2_alice',
    username: 'alice',
    subreddit: 'nyc',
    questionId: 'q-nyc',
    side: 'no',
    yesPct: 50,
    baseYesPct: 50,
    now: new Date(`${DATE}T20:00:00Z`),
  });
  await call(store, 't2_bob', 'q-san', 'no'); // no username saved
  await settleDay(store, climate, DATE, SETTLED);
  await scoreDay(store, DATE);

  const board = await getLeaderboard(
    store,
    { userId: 't2_bob', username: 'bob', subreddit: 'nyc' },
    SETTLED
  );
  assert.equal(board.season, '2026-11');
  assert.deepEqual(board.scope, { kind: 'subreddit', name: 'nyc' });
  assert.equal(board.players, 2);
  assert.deepEqual(board.top, [
    { position: 1, name: 'alice', points: 55, you: false },
    // Bob's username wasn't saved with his call, but he's the viewer.
    { position: 2, name: 'bob', points: -45, you: true },
  ]);
  assert.equal(board.you, undefined);
});

test('getLeaderboard adds your own row when you are below the top 25', async () => {
  const store = memoryStore();
  for (let i = 0; i < 30; i += 1) {
    await recordDay(store, `t2_p${i}`, 'nyc', DATE, 100 - i);
  }
  const board = await getLeaderboard(
    store,
    { userId: 't2_p29', username: 'last', subreddit: 'nyc' },
    SETTLED
  );
  assert.equal(board.top.length, 25);
  assert.equal(board.top[0]?.points, 100);
  assert.equal(board.top[0]?.name, 'a player');
  assert.deepEqual(board.you, {
    position: 30,
    name: 'last',
    points: 71,
    you: true,
  });

  // A new month starts an empty board.
  const december = await getLeaderboard(
    store,
    { userId: 't2_p0', subreddit: 'nyc' },
    new Date('2026-12-01T12:00:00Z')
  );
  assert.equal(december.players, 0);
  assert.deepEqual(december.top, []);
});

test("the last game days of a month land in the next month's season, which is on screen when they settle", async () => {
  const store = memoryStore();
  await recordDay(store, 't2_alice', 'nyc', '2026-11-28', 10);
  await recordDay(store, 't2_alice', 'nyc', '2026-11-29', 29);
  const me = { userId: 't2_alice', subreddit: 'nyc' };

  // Nov 30, 9am: Nov 28 just settled into November.
  const nov = await getStats(store, me, new Date('2026-11-30T14:00:00Z'));
  assert.equal(nov.seasonPoints, 10);

  // Dec 1, 9am: Nov 29 just settled, and counts toward December.
  const at = new Date('2026-12-01T14:00:00Z');
  const dec = await getStats(store, me, at);
  assert.equal(dec.seasonPoints, 29);
  assert.equal(dec.rank?.position, 1);
  const board = await getLeaderboard(store, me, at);
  assert.equal(board.season, '2026-12');
  assert.deepEqual(
    board.top.map((e) => e.points),
    [29]
  );
});

// The climate reports, except `late` sites, which aren't out yet.
const climateWithout =
  (...late: string[]): ClimateSource =>
  (site, date) =>
    late.includes(site) ? Promise.resolve(null) : climate(site, date);

test("scoreDay doesn't wait on a city nobody called", async () => {
  const store = memoryStore();
  await getQuestions(store, forecast, DATE);
  await call(store, 't2_alice', 'q-nyc', 'no');
  // San Diego's report is late, but nobody called San Diego.
  await settleDay(store, climateWithout('SAN'), DATE, SETTLED);
  assert.equal(await scoreDay(store, DATE), 1);
  assert.equal(await store.get(`scored:${DATE}`), '1');
});

test('scoreDay scores each player once their own calls settle', async () => {
  const store = memoryStore();
  await getQuestions(store, forecast, DATE);
  await call(store, 't2_alice', 'q-nyc', 'no'); // right: +55
  await call(store, 't2_bob', 'q-san', 'no'); // wrong: -45
  const me = (userId: string) => ({ userId, subreddit: 'nyc' });

  // San Diego is late: Alice is scored, Bob waits, the day isn't done.
  await settleDay(store, climateWithout('SAN'), DATE, SETTLED);
  assert.equal(await scoreDay(store, DATE), 1);
  assert.equal(await store.get(`scored:${DATE}`), undefined);
  assert.equal(
    (await getStats(store, me('t2_alice'), SETTLED)).seasonPoints,
    55
  );
  assert.equal((await getStats(store, me('t2_bob'), SETTLED)).seasonPoints, 0);

  // San Diego comes in: Bob is scored, Alice keeps the same total.
  await settleDay(store, climate, DATE, SETTLED);
  assert.equal(await scoreDay(store, DATE), 2);
  assert.equal(
    (await getStats(store, me('t2_alice'), SETTLED)).seasonPoints,
    55
  );
  assert.equal(
    (await getStats(store, me('t2_bob'), SETTLED)).seasonPoints,
    -45
  );
  assert.equal(await scoreDay(store, DATE), 0);
});

test("scoreDay's final pass counts what settled when a report never comes", async () => {
  const store = memoryStore();
  await getQuestions(store, forecast, DATE);
  await call(store, 't2_alice', 'q-nyc', 'no'); // right: +55
  await call(store, 't2_alice', 'q-san', 'yes'); // never settles
  await settleDay(store, climateWithout('SAN'), DATE, SETTLED);
  assert.equal(await scoreDay(store, DATE), 0);

  assert.equal(await scoreDay(store, DATE, { final: true }), 1);
  const alice = await getStats(
    store,
    { userId: 't2_alice', subreddit: 'nyc' },
    SETTLED
  );
  assert.equal(alice.seasonPoints, 55);
  assert.equal(await store.get(`scored:${DATE}`), '1');
});

test('getStats totals every settled day across seasons as all-time points', async () => {
  const store = memoryStore();
  await recordDay(store, 't2_alice', 'nyc', '2026-10-20', 40);
  await recordDay(store, 't2_alice', 'nyc', '2026-11-12', -15);
  await recordDay(store, 't2_alice', 'nyc', '2026-11-13', 30);
  const stats = await getStats(
    store,
    { userId: 't2_alice', subreddit: 'nyc' },
    new Date('2026-11-16T14:00:00Z')
  );
  // November is the two November days; all time adds October's too.
  assert.equal(stats.seasonPoints, 15);
  assert.equal(stats.allTimePoints, 55);
});
