import { test } from 'node:test';
import { threeCities } from '../core/threeCities.test.ts';
import assert from 'node:assert/strict';
import type {
  CallResponse,
  ErrorResponse,
  LeaderboardResponse,
  QuestionResponse,
  ResultsResponse,
  ShareResponse,
  SplashResponse,
  TodayResponse,
} from '../../shared/api.ts';
import { getMarkers, type Viewer } from '../core/calls.ts';
import type { ClimateSource } from '../core/climate.ts';
import type { Forecaster } from '../core/questions.ts';
import type { ForecastPeriod } from '../core/weather.ts';
import { scoreDay } from '../core/season.ts';
import { settleDay } from '../core/settle.ts';
import { memoryStore } from '../core/store.ts';
import { createApi } from './api.ts';

// 6pm in New York, well before the midnight lock.
const NOW = new Date('2026-11-13T23:00:00Z');

// A forecast with only the 12-hour blocks (no hourly forecast).
const blocks = (periods: ForecastPeriod[]) => ({ periods, hourly: [] });

// NWS has nothing for any city, so the day falls back to the sample questions.
const noForecast: Forecaster = () =>
  Promise.resolve({ periods: [], hourly: [] });

const setup = (viewer: Viewer = { userId: 't2_alice', subreddit: 'nyc' }) => {
  const store = memoryStore();
  let who = viewer;
  const api = createApi({
    store,
    installStore: memoryStore(),
    forecast: noForecast,
    viewer: () => who,
    now: () => NOW,
  });
  return { api, as: (next: Viewer) => (who = next) };
};

const postCall = (api: ReturnType<typeof createApi>, body: unknown) =>
  api.request('/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('GET /today returns the day in the TodayResponse shape', async () => {
  const { api } = setup();
  const res = await api.request('/today');
  assert.equal(res.status, 200);
  const body: TodayResponse = await res.json();
  assert.equal(body.type, 'today');
  assert.equal(body.date, '2026-11-13');
  assert.equal(body.questions.length, 3);
  assert.deepEqual(body.calls, []);
});

test('GET /question/:id returns that question with both crowds', async () => {
  const { api } = setup();
  const res = await api.request('/question/q-sea');
  assert.equal(res.status, 200);
  const body: QuestionResponse = await res.json();
  assert.equal(body.type, 'question');
  assert.equal(body.question.id, 'q-sea');
  assert.equal(body.all.scope.kind, 'all');
});

test('GET /question/:id answers 404 for an unknown question', async () => {
  const { api } = setup();
  const res = await api.request('/question/nope');
  assert.equal(res.status, 404);
  const body: ErrorResponse = await res.json();
  assert.equal(body.type, 'error');
});

test('GET /results is empty before any of your calls have settled', async () => {
  const { api } = setup();
  const res = await api.request('/results');
  assert.equal(res.status, 200);
  const body: ResultsResponse = await res.json();
  assert.equal(body.type, 'results');
  assert.equal(body.weatherDate, '2026-11-12');
  assert.deepEqual(body.scored, []);
  const today: TodayResponse = await (await api.request('/today')).json();
  assert.deepEqual(today.yesterday, []);
});

test('calls settle into Results and Today two days later', async () => {
  const store = memoryStore();
  const forecast: Forecaster = threeCities((lat) =>
    Promise.resolve(
      blocks([
        {
          name: 'Saturday',
          startTime: '2026-11-14T06:00:00-05:00',
          isDaytime: true,
          temperature: 53,
          temperatureUnit: 'F',
          // Seattle gets a rain question, the dry cities high ones.
          precipitationChance: lat > 45 ? 70 : 0,
          shortForecast: 'Rain',
        },
      ])
    )
  );
  let at = NOW;
  const api = createApi({
    store,
    installStore: memoryStore(),
    forecast,
    viewer: () => ({ userId: 't2_alice', subreddit: 'nyc' }),
    now: () => at,
  });
  // Friday: Under 52.5 in New York at 45 (the crowd starts at 55% Over), and
  // Yes on Seattle rain at 70.
  await postCall(api, { questionId: 'q-nyc', side: 'no' });
  await postCall(api, { questionId: 'q-sea', side: 'yes' });

  // Sunday 8am Eastern: New York topped out at 50, Seattle got 0.31 in.
  at = new Date('2026-11-15T13:00:00Z');
  const climate: ClimateSource = (site, date) =>
    Promise.resolve({
      date,
      final: true,
      maxTemp: site === 'NYC' ? 50 : 48,
      precipitation: site === 'SEA' ? 0.31 : 0,
    });
  await settleDay(store, climate, '2026-11-13', at);

  const results: ResultsResponse = await (await api.request('/results')).json();
  assert.equal(results.weatherDate, '2026-11-14');
  assert.deepEqual(
    results.scored.map((s) => [s.question.id, s.call.price, s.points]),
    [
      ['q-sea', 70, 35], // 100 - 70 + 5
      ['q-nyc', 45, 60], // 100 - 45 + 5
    ]
  );
  // The first call, Seattle's rain, is featured; its crowd opened at the 70% chance.
  assert.equal(results.featuredCrowd?.points[0]?.yesPct, 70);
  assert.deepEqual(results.accuracy, [
    { label: 'You', correct: 2, total: 2 },
    // At lock New York's crowd sat even at 50% (not right), Seattle's leaned
    // Yes (right) and San Diego's leaned Over at 55% while it hit only 48 (wrong).
    { label: 'r/nyc', correct: 1, total: 3 },
    { label: 'All Reddit', correct: 1, total: 3 },
  ]);

  const today: TodayResponse = await (await api.request('/today')).json();
  assert.equal(today.yesterday.length, 2);

  // The daily job adds the day to the season: 60 + 35.
  await scoreDay(store, '2026-11-13');
  const season: TodayResponse = await (await api.request('/today')).json();
  assert.equal(season.stats.seasonPoints, 95);
  assert.deepEqual(season.stats.rank, {
    position: 1,
    of: 1,
    scope: { kind: 'subreddit', name: 'nyc' },
  });
  const after: ResultsResponse = await (await api.request('/results')).json();
  assert.equal(after.stats.seasonPoints, 95);
  // Every settled question is listed, called or not.
  assert.deepEqual(
    after.outcomes.map((o) => [
      o.question.id,
      o.settlement.actual.value,
      o.settlement.winningSide,
    ]),
    // In the order the day showed them: the rain question first.
    [
      ['q-sea', 0.31, 'yes'],
      ['q-nyc', 50, 'no'],
      ['q-san', 48, 'no'],
    ]
  );

  // The same day by date (an old post's own results), and the days around it.
  const byDate: ResultsResponse = await (
    await api.request('/results?date=2026-11-13')
  ).json();
  assert.deepEqual(byDate.scored, results.scored);
  const earlier: ResultsResponse = await (
    await api.request('/results?date=2026-11-12')
  ).json();
  assert.deepEqual(earlier.scored, []);
  assert.deepEqual(earlier.outcomes, []);
  assert.equal((await api.request('/results?date=2026-11-14')).status, 409);
  assert.equal((await api.request('/results?date=friday')).status, 400);
});

test('Today counts the players who called today and starts a new player at zero', async () => {
  const { api, as } = setup();
  const before: TodayResponse = await (await api.request('/today')).json();
  assert.equal(before.playersToday, 0);
  assert.deepEqual(before.stats, {
    seasonPoints: 0,
    allTimePoints: 0,
    streakDays: 0,
  });
  assert.equal(before.subRank, undefined);

  await postCall(api, { questionId: 'q-nyc', side: 'no' });
  await postCall(api, { questionId: 'q-sea', side: 'no' });
  as({ userId: 't2_bob', subreddit: 'nyc' });
  await postCall(api, { questionId: 'q-nyc', side: 'yes' });
  const after: TodayResponse = await (await api.request('/today')).json();
  assert.equal(after.playersToday, 2);
  assert.equal(after.stats.streakDays, 1);
});

test('POST /call saves the call, priced by the server, and Today returns it', async () => {
  const { api } = setup();
  const res = await postCall(api, {
    questionId: 'q-nyc',
    side: 'no',
    price: 1,
  });
  assert.equal(res.status, 200);
  const body: CallResponse = await res.json();
  // The crowd is at 62% Over, so Under costs 38 whatever the client sends.
  assert.deepEqual(body.call, {
    questionId: 'q-nyc',
    side: 'no',
    price: 38,
    at: NOW.toISOString(),
  });

  const today: TodayResponse = await (await api.request('/today')).json();
  assert.deepEqual(today.calls, [body.call]);
});

test('POST /call keeps the first call when the player calls again', async () => {
  const { api } = setup();
  await postCall(api, { questionId: 'q-nyc', side: 'no' });
  const res = await postCall(api, { questionId: 'q-nyc', side: 'yes' });
  assert.equal(res.status, 200);
  const body: CallResponse = await res.json();
  assert.equal(body.call.side, 'no');
  const today: TodayResponse = await (await api.request('/today')).json();
  assert.equal(today.calls.length, 1);
});

test('calls move the crowd for every player, and stay with the player who made them', async () => {
  const { api, as } = setup();
  await postCall(api, { questionId: 'q-sea', side: 'no' });

  as({ userId: 't2_bob', subreddit: 'nyc' });
  const today: TodayResponse = await (await api.request('/today')).json();
  assert.deepEqual(today.calls, []);
  // 71% with ten prior calls, plus one call on No: (710 + 0) / 11.
  assert.equal(
    today.questions.find((q) => q.question.id === 'q-sea')?.yesPct,
    65
  );

  const detail: QuestionResponse = await (
    await api.request('/question/q-sea')
  ).json();
  assert.equal(detail.yesPct, 65);
  assert.equal(detail.subreddit.points.at(-1)?.yesPct, 65);
  assert.equal(detail.subreddit.callCount, 297);
  assert.equal(detail.all.callCount, 2185);

  // Another subreddit's crowd hasn't moved, but All Reddit has.
  as({ userId: 't2_carol', subreddit: 'Seattle' });
  const elsewhere: QuestionResponse = await (
    await api.request('/question/q-sea')
  ).json();
  assert.equal(elsewhere.yesPct, 71);
  assert.equal(elsewhere.all.callCount, 2185);
});

test('POST /call answers 401 when logged out', async () => {
  const { api } = setup({ userId: null, subreddit: 'nyc' });
  const res = await postCall(api, { questionId: 'q-nyc', side: 'yes' });
  assert.equal(res.status, 401);
});

test('POST /call answers 400 for a bad body and 404 for an unknown question', async () => {
  const { api } = setup();
  assert.equal(
    (await postCall(api, { questionId: 'q-nyc', side: 'over' })).status,
    400
  );
  assert.equal((await postCall(api, 'nope')).status, 400);
  assert.equal(
    (await postCall(api, { questionId: 'nope', side: 'yes' })).status,
    404
  );
});

test('two subreddit installs sharing the global store see one All Reddit crowd and one call per player', async () => {
  // Each install builds its own API; both get the same global store.
  const store = memoryStore();
  const install = (subreddit: string, userId: string) =>
    createApi({
      store,
      installStore: memoryStore(),
      forecast: noForecast,
      viewer: () => ({ userId, subreddit }),
      now: () => NOW,
    });
  const nyc = install('nyc', 't2_alice');
  const seattle = install('Seattle', 't2_alice');

  await postCall(nyc, { questionId: 'q-sea', side: 'no' });

  // The same player in another subreddit gets their first call back, not a second one.
  const again: CallResponse = await (
    await postCall(seattle, { questionId: 'q-sea', side: 'yes' })
  ).json();
  assert.equal(again.call.side, 'no');
  const today: TodayResponse = await (await seattle.request('/today')).json();
  assert.equal(today.calls.length, 1);

  // r/Seattle's crowd hasn't moved, but All Reddit counted the r/nyc call.
  const detail: QuestionResponse = await (
    await install('Seattle', 't2_bob').request('/question/q-sea')
  ).json();
  assert.equal(detail.yesPct, 71);
  assert.equal(detail.all.callCount, 2185);
});

test('Today and the question screen show the questions built from the NWS forecast', async () => {
  const forecast: Forecaster = threeCities((lat) =>
    Promise.resolve(
      blocks([
        {
          name: 'Saturday',
          startTime: '2026-11-14T06:00:00-05:00',
          isDaytime: true,
          temperature: 47,
          temperatureUnit: 'F',
          // Seattle gets a rain question, the dry cities high ones.
          precipitationChance: lat > 45 ? 80 : 0,
          shortForecast: 'Rain',
        },
      ])
    )
  );
  const api = createApi({
    store: memoryStore(),
    installStore: memoryStore(),
    forecast,
    viewer: () => ({ userId: 't2_alice', subreddit: 'nyc' }),
    now: () => NOW,
  });

  const today: TodayResponse = await (await api.request('/today')).json();
  const nyc = today.questions.find((q) => q.question.id === 'q-nyc');
  assert.equal(
    nyc?.question.headline,
    'Will the high in New York be over 46.5°F?'
  );
  assert.equal(nyc?.question.note, 'rain');

  const detail: QuestionResponse = await (
    await api.request('/question/q-sea')
  ).json();
  assert.deepEqual(detail.question.forecast, { value: 80, unit: '%' });
});

test('a forecast question starts its crowd from the forecast and draws its trend from real calls', async () => {
  const forecast: Forecaster = threeCities((lat) =>
    Promise.resolve(
      blocks([
        {
          name: 'Saturday',
          startTime: '2026-11-14T06:00:00-05:00',
          isDaytime: true,
          temperature: 47,
          temperatureUnit: 'F',
          // Seattle gets a rain question, the dry cities high ones.
          precipitationChance: lat > 45 ? 80 : 0,
          shortForecast: 'Rain',
        },
      ])
    )
  );
  const api = createApi({
    store: memoryStore(),
    installStore: memoryStore(),
    forecast,
    viewer: () => ({ userId: 't2_alice', subreddit: 'nyc' }),
    now: () => NOW,
  });

  // Before any calls: rain at the 80% NWS chance, the high line slightly Over, a flat line from the open.
  const before: QuestionResponse = await (
    await api.request('/question/q-sea')
  ).json();
  assert.equal(before.yesPct, 80);
  assert.equal(before.subreddit.callCount, 0);
  assert.deepEqual(before.markers, []);
  assert.deepEqual(
    before.subreddit.points.map((p) => p.yesPct),
    [80, 80]
  );
  assert.equal(before.subreddit.points[0]?.at, before.question.opensAt);
  const today: TodayResponse = await (await api.request('/today')).json();
  assert.equal(
    today.questions.find((q) => q.question.id === 'q-nyc')?.yesPct,
    55
  );

  // A No call is priced against the forecast crowd and moves it.
  const placed: CallResponse = await (
    await postCall(api, { questionId: 'q-sea', side: 'no' })
  ).json();
  assert.equal(placed.call.price, 20);

  const after: QuestionResponse = await (
    await api.request('/question/q-sea')
  ).json();
  // (80 * 10 + 0) / 11
  assert.equal(after.yesPct, 73);
  assert.equal(after.subreddit.callCount, 1);
  assert.equal(after.all.callCount, 1);
  assert.deepEqual(
    after.subreddit.points.map((p) => p.yesPct),
    [80, 73, 73]
  );
  // The call shows as a dot on the chart, where the crowd stood after it.
  assert.deepEqual(after.markers, [
    { at: placed.call.at, side: 'no', yesPct: 73 },
  ]);
});

test("an earlier day's post says so and points at today's post", async () => {
  const store = memoryStore();
  const installStore = memoryStore();
  let postDate: string | null = '2026-11-11';
  const api = createApi({
    store,
    installStore,
    forecast: noForecast,
    viewer: () => ({ userId: 't2_alice', subreddit: 'nyc' }),
    now: () => NOW,
    postGameDate: () => postDate,
  });

  // Today's post isn't up yet.
  const early: TodayResponse = await (await api.request('/today')).json();
  // Wednesday's calls settled at 7am Eastern this morning (Friday).
  assert.deepEqual(early.pastPost, {
    date: '2026-11-11',
    weatherDate: '2026-11-12',
    settlesAt: '2026-11-13T12:00:00.000Z',
    settled: true,
  });

  await installStore.set('post:2026-11-13', 't3_today');
  const later: TodayResponse = await (await api.request('/today')).json();
  assert.equal(later.pastPost?.todayPostId, 't3_today');
  // The rest is still today's game.
  assert.equal(later.date, '2026-11-13');

  // Thursday's post: its calls are about Friday's weather, not settled yet.
  postDate = '2026-11-12';
  const yesterday: TodayResponse = await (await api.request('/today')).json();
  assert.equal(yesterday.pastPost?.settled, false);
  assert.equal(yesterday.pastPost?.settlesAt, '2026-11-14T12:00:00.000Z');

  // No calls in it, so none to list.
  assert.deepEqual(yesterday.pastPost?.calls, []);
  // Today's results banner names the latest settled game day: two days back.
  assert.equal(yesterday.resultsDate, '2026-11-11');

  // Today's own post, and a post with no stamp, show no notice.
  postDate = '2026-11-13';
  const own: TodayResponse = await (await api.request('/today')).json();
  assert.equal(own.pastPost, undefined);
  postDate = null;
  const unstamped: TodayResponse = await (await api.request('/today')).json();
  assert.equal(unstamped.pastPost, undefined);
});

test('GET /leaderboard answers with the subreddit board, empty before anything settles', async () => {
  const { api } = setup();
  const res = await api.request('/leaderboard');
  assert.equal(res.status, 200);
  const board: LeaderboardResponse = await res.json();
  assert.equal(board.type, 'leaderboard');
  assert.equal(board.season, '2026-11');
  assert.deepEqual(board.scope, { kind: 'subreddit', name: 'nyc' });
  assert.deepEqual(board.top, []);
});

test('POST /share posts your message and your real call as a comment, once', async () => {
  const comments: { postId: string; text: string }[] = [];
  let failNext = false;
  let who: Viewer = { userId: 't2_alice', subreddit: 'nyc' };
  const api = createApi({
    store: memoryStore(),
    installStore: memoryStore(),
    forecast: noForecast,
    viewer: () => who,
    now: () => NOW,
    postId: () => 't3_post',
    submitComment: (postId, text) => {
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error('Reddit 500'));
      }
      comments.push({ postId, text });
      return Promise.resolve({ id: `t1_${comments.length}` });
    },
  });
  const share = (body: unknown) =>
    api.request('/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  // No call on the question yet.
  assert.equal(
    (await share({ questionId: 'q-nyc', message: 'Under all day' })).status,
    404
  );
  await postCall(api, { questionId: 'q-nyc', side: 'no' });

  assert.equal(
    (await share({ questionId: 'q-nyc', message: '   ' })).status,
    400
  );
  assert.equal(
    (await share({ questionId: 'q-nyc', message: 'x'.repeat(501) })).status,
    400
  );

  const before: TodayResponse = await (await api.request('/today')).json();
  assert.deepEqual(before.shared, []);

  // A failed post can be tried again, and isn't listed as shared.
  failNext = true;
  assert.equal(
    (await share({ questionId: 'q-nyc', message: 'Under all day' })).status,
    502
  );
  const afterFail: TodayResponse = await (await api.request('/today')).json();
  assert.deepEqual(afterFail.shared, []);
  const res = await share({ questionId: 'q-nyc', message: '  Under all day ' });
  assert.equal(res.status, 200);
  const body: ShareResponse = await res.json();
  assert.equal(body.commentId, 't1_1');
  assert.deepEqual(comments, [
    {
      postId: 't3_post',
      // The sample question's line, and the price the server set (62% Over).
      text: 'Under all day\n\n^(My Highball call: Will the high in New York be over 52.5°F? Under at 38)',
    },
  ]);

  // Today remembers it, so the share box opens as posted after a reload.
  const today: TodayResponse = await (await api.request('/today')).json();
  assert.deepEqual(today.shared, ['q-nyc']);

  // One share per call.
  assert.equal(
    (await share({ questionId: 'q-nyc', message: 'Again' })).status,
    409
  );

  who = { userId: null, subreddit: 'nyc' };
  assert.equal(
    (await share({ questionId: 'q-nyc', message: 'Hi' })).status,
    401
  );
});

test('POST /share answers 503 outside a post', async () => {
  const { api } = setup();
  await postCall(api, { questionId: 'q-nyc', side: 'no' });
  const res = await api.request('/share', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ questionId: 'q-nyc', message: 'Hi' }),
  });
  assert.equal(res.status, 503);
});

test('GET /splash gives the feed card its questions, lean, players and lock', async () => {
  const { api, as } = setup();
  await postCall(api, { questionId: 'q-nyc', side: 'no' });
  as({ userId: 't2_bob', subreddit: 'nyc' });
  const res = await api.request('/splash');
  assert.equal(res.status, 200);
  const splash: SplashResponse = await res.json();
  assert.equal(splash.type, 'splash');
  assert.equal(splash.date, '2026-11-13');
  assert.equal(splash.weatherDate, '2026-11-14');
  assert.equal(splash.closesAt, '2026-11-14T05:00:00.000Z');
  assert.deepEqual(
    splash.questions.map((q) => [q.label, q.kind]),
    [
      ['New York high over 52.5°F?', 'overUnder'],
      ['Rain in Seattle?', 'yesNo'],
      ['San Diego high over 67.5°F?', 'overUnder'],
    ]
  );
  // Matches Today's crowd for the same question.
  const today: TodayResponse = await (await api.request('/today')).json();
  assert.deepEqual(
    splash.questions.map((q) => q.yesPct),
    today.questions.map((q) => q.yesPct)
  );
  assert.equal(splash.playersToday, 1);
  assert.equal(splash.rank, undefined);
  assert.equal(splash.pastPost, undefined);
});

test('GET /splash says which side the viewer took on each question', async () => {
  const { api } = setup();
  const sides = async () => {
    const splash: SplashResponse = await (await api.request('/splash')).json();
    return splash.questions.map((q) => [q.id, q.yourSide]);
  };
  assert.deepEqual(await sides(), [
    ['q-nyc', undefined],
    ['q-sea', undefined],
    ['q-san', undefined],
  ]);
  await postCall(api, { questionId: 'q-nyc', side: 'no' });
  assert.deepEqual(await sides(), [
    ['q-nyc', 'no'],
    ['q-sea', undefined],
    ['q-san', undefined],
  ]);
  // All three called: the card's button reads "View your calls".
  await postCall(api, { questionId: 'q-sea', side: 'yes' });
  await postCall(api, { questionId: 'q-san', side: 'yes' });
  assert.deepEqual(await sides(), [
    ['q-nyc', 'no'],
    ['q-sea', 'yes'],
    ['q-san', 'yes'],
  ]);
});

test("GET /splash marks an earlier day's post", async () => {
  const api = createApi({
    store: memoryStore(),
    installStore: memoryStore(),
    forecast: noForecast,
    viewer: () => ({ userId: 't2_alice', subreddit: 'nyc' }),
    now: () => NOW,
    postGameDate: () => '2026-11-11',
  });
  const splash: SplashResponse = await (await api.request('/splash')).json();
  assert.equal(splash.pastPost?.date, '2026-11-11');
  assert.equal(splash.pastPost?.settled, true);
});

test("an old post that hasn't settled lists the viewer's locked calls in it", async () => {
  // Thursday's questions are about Friday's weather.
  const forecast: Forecaster = threeCities(() =>
    Promise.resolve(
      blocks([
        {
          name: 'Friday',
          startTime: '2026-11-13T06:00:00-05:00',
          isDaytime: true,
          temperature: 50,
          temperatureUnit: 'F',
          precipitationChance: 20,
          shortForecast: 'Cloudy',
        },
      ])
    )
  );
  let at = new Date('2026-11-12T23:00:00Z');
  const api = createApi({
    store: memoryStore(),
    installStore: memoryStore(),
    forecast,
    viewer: () => ({ userId: 't2_alice', subreddit: 'nyc' }),
    now: () => at,
    postGameDate: () => '2026-11-12',
  });

  // Thursday evening: make a call in Thursday's game.
  await api.request('/today');
  const placed: CallResponse = await (
    await postCall(api, { questionId: 'q-nyc', side: 'no' })
  ).json();

  // Friday: the post is a day old and waits for Saturday's settlement.
  at = NOW;
  const today: TodayResponse = await (await api.request('/today')).json();
  assert.equal(today.pastPost?.settled, false);
  assert.deepEqual(
    today.pastPost?.calls?.map(({ question, call }) => [question.id, call]),
    [['q-nyc', placed.call]]
  );

  // The splash stays light and leaves the calls out.
  const splash: SplashResponse = await (await api.request('/splash')).json();
  assert.equal(splash.pastPost?.calls, undefined);
});

test("a subreddit's hometown leads its day, and its Results cover only its own questions", async () => {
  const store = memoryStore();
  // Every city forecast dry at 53F, so all 20 build.
  const forecast: Forecaster = () =>
    Promise.resolve(
      blocks([
        {
          name: 'Saturday',
          startTime: '2026-11-14T06:00:00-05:00',
          isDaytime: true,
          temperature: 53,
          temperatureUnit: 'F',
          precipitationChance: 0,
          shortForecast: 'Sunny',
        },
      ])
    );
  let at = NOW;
  const api = createApi({
    store,
    installStore: memoryStore(),
    forecast,
    viewer: () => ({ userId: 't2_alice', subreddit: 'chicago' }),
    now: () => at,
    hometownSetting: () => Promise.resolve('chi'),
  });

  const today: TodayResponse = await (await api.request('/today')).json();
  assert.equal(today.questions.length, 3);
  assert.equal(today.questions[0]?.question.id, 'q-chi');
  assert.equal(today.questions[0]?.question.category, 'hometown');
  await postCall(api, { questionId: 'q-chi', side: 'no' });

  // Sunday 8am Eastern: every city topped out at 50, so every Under wins.
  at = new Date('2026-11-15T13:00:00Z');
  const climate: ClimateSource = (_site, date) =>
    Promise.resolve({ date, final: true, maxTemp: 50, precipitation: 0 });
  const settled = await settleDay(store, climate, '2026-11-13', at);
  assert.equal(settled.settled.length, 20);

  const results: ResultsResponse = await (await api.request('/results')).json();
  assert.deepEqual(
    results.scored.map((s) => [s.question.id, s.question.category]),
    [['q-chi', 'hometown']]
  );
  assert.deepEqual(
    results.outcomes.map((o) => o.question.id),
    today.questions.map((q) => q.question.id)
  );
  assert.deepEqual(
    results.accuracy.map((a) => a.total),
    [1, 3, 3]
  );
});

test("Today and Results carry the viewer's snoovatar when there is one", async () => {
  const URL = 'https://i.redd.it/snoovatar/avatars/alice.png';
  const make = (avatar?: (username: string) => Promise<string | undefined>) =>
    createApi({
      store: memoryStore(),
      installStore: memoryStore(),
      forecast: noForecast,
      viewer: () => ({
        userId: 't2_alice',
        username: 'alice',
        subreddit: 'nyc',
      }),
      now: () => NOW,
      ...(avatar ? { avatar } : {}),
    });

  const api = make(() => Promise.resolve(URL));
  const today: TodayResponse = await (await api.request('/today')).json();
  assert.equal(today.avatarUrl, URL);
  const results: ResultsResponse = await (await api.request('/results')).json();
  assert.equal(results.avatarUrl, URL);

  // No snoovatar, or no lookup: the field is left out and the chart shows a dot.
  const none: TodayResponse = await (
    await make(() => Promise.resolve(undefined)).request('/today')
  ).json();
  assert.equal(none.avatarUrl, undefined);
  const off: ResultsResponse = await (await make().request('/results')).json();
  assert.equal(off.avatarUrl, undefined);
});

test("POST /call saves the caller's snoovatar on their chart dot", async () => {
  const URL = 'https://i.redd.it/snoovatar/avatars/alice.png';
  const store = memoryStore();
  const api = createApi({
    store,
    installStore: memoryStore(),
    forecast: noForecast,
    viewer: () => ({ userId: 't2_alice', username: 'alice', subreddit: 'nyc' }),
    now: () => NOW,
    avatar: () => Promise.resolve(URL),
  });
  await postCall(api, { questionId: 'q-nyc', side: 'no' });
  const [dot] = await getMarkers(store, '2026-11-13', 'q-nyc', 'r/nyc');
  assert.equal(dot?.avatarUrl, URL);
});
