import { test } from 'node:test';
import { threeCities } from './threeCities.test.ts';
import assert from 'node:assert/strict';
import type { ClimateSource } from './climate.ts';
import {
  dailyPostTitle,
  runDaily,
  type PostCreator,
  type PostPinner,
} from './daily.ts';
import type { Forecaster } from './questions.ts';
import { memoryStore } from './store.ts';
import type { ForecastPeriod } from './weather.ts';

// 9pm Eastern on Friday, Nov 13: game day 2026-11-13, calls on Saturday.
const FRIDAY_NIGHT = new Date('2026-11-14T02:00:00Z');
// 12:05am Eastern on Saturday: the next game day.
const SATURDAY = new Date('2026-11-14T05:05:00Z');

const saturday: ForecastPeriod = {
  name: 'Saturday',
  startTime: '2026-11-14T06:00:00-05:00',
  isDaytime: true,
  temperature: 53,
  temperatureUnit: 'F',
  precipitationChance: 20,
  shortForecast: 'Sunny',
};
const sunday: ForecastPeriod = {
  ...saturday,
  name: 'Sunday',
  startTime: '2026-11-15T06:00:00-05:00',
};

const setup = () => {
  const titles: string[] = [];
  const gameDates: string[] = [];
  const createPost: PostCreator = (title, gameDate) => {
    titles.push(title);
    gameDates.push(gameDate);
    return Promise.resolve({ id: `t3_${titles.length}` });
  };
  let fetches = 0;
  let fail = false;
  const forecast: Forecaster = threeCities(() => {
    fetches += 1;
    return fail
      ? Promise.reject(new Error('NWS down'))
      : Promise.resolve({ periods: [saturday, sunday], hourly: [] });
  });
  const sites: string[] = [];
  const climate: ClimateSource = (site, date) => {
    sites.push(`${site} ${date}`);
    return Promise.resolve({
      date,
      final: true,
      maxTemp: 50,
      precipitation: 0,
    });
  };
  // Each pin and unpin, in order: "pin t3_1", "unpin t3_1".
  const pins: string[] = [];
  const failPins = new Set<string>();
  const pinner: PostPinner = {
    pin: (id) => {
      pins.push(`pin ${id}`);
      return failPins.has(`pin ${id}`)
        ? Promise.reject(new Error('Reddit down'))
        : Promise.resolve();
    },
    unpin: (id) => {
      pins.push(`unpin ${id}`);
      return failPins.has(`unpin ${id}`)
        ? Promise.reject(new Error('Post deleted'))
        : Promise.resolve();
    },
  };
  return {
    store: memoryStore(),
    pinner,
    pins,
    failPins,
    installStore: memoryStore(),
    createPost,
    forecast,
    climate,
    sites,
    titles,
    gameDates,
    fetches: () => fetches,
    setFail: (value: boolean) => {
      fail = value;
    },
  };
};

test('dailyPostTitle names the game day and the weather day', () => {
  assert.equal(
    dailyPostTitle('2026-11-13'),
    "Highball for Fri, Nov 13: make your calls on Saturday's weather"
  );
});

test('runDaily builds the questions and creates the post once per game day', async () => {
  const s = setup();
  const first = await runDaily({ ...s, now: FRIDAY_NIGHT });
  assert.deepEqual(first, {
    date: '2026-11-13',
    questions: 3,
    postId: 't3_1',
    postCreated: true,
    pinned: true,
    hometown: null,
    // Nothing from the last week was built, so there was nothing to settle.
    settled: [],
  });
  assert.equal(s.fetches(), 3);
  // The post id is per subreddit: the install store, not the shared one.
  assert.equal(await s.installStore.get('post:2026-11-13'), 't3_1');
  assert.equal(await s.store.get('post:2026-11-13'), undefined);

  // The next hourly run finds both done.
  const again = await runDaily({ ...s, now: FRIDAY_NIGHT });
  assert.deepEqual(again, { ...first, postCreated: false, pinned: false });
  assert.equal(s.fetches(), 3);
  assert.equal(s.titles.length, 1);

  // After midnight Eastern, a new day and a new post.
  const next = await runDaily({ ...s, now: SATURDAY });
  assert.equal(next.date, '2026-11-14');
  assert.equal(next.postId, 't3_2');
  assert.equal(s.titles.length, 2);
  // Each post is stamped with its own game day.
  assert.deepEqual(s.gameDates, ['2026-11-13', '2026-11-14']);
});

test('runDaily still posts when NWS fails, and the next run builds the questions', async () => {
  const s = setup();
  s.setFail(true);
  const first = await runDaily({ ...s, now: FRIDAY_NIGHT });
  assert.equal(first.questions, 0);
  assert.equal(first.postCreated, true);

  s.setFail(false);
  const again = await runDaily({ ...s, now: FRIDAY_NIGHT });
  assert.equal(again.questions, 3);
  assert.equal(again.postCreated, false);
  assert.equal(s.titles.length, 1);
});

test('runDaily creates no post when Reddit fails, so the next run tries again', async () => {
  const s = setup();
  let calls = 0;
  const flaky: PostCreator = (title, gameDate) => {
    calls += 1;
    return calls === 1
      ? Promise.reject(new Error('Reddit down'))
      : s.createPost(title, gameDate);
  };
  await assert.rejects(
    runDaily({ ...s, createPost: flaky, now: FRIDAY_NIGHT })
  );
  const again = await runDaily({ ...s, createPost: flaky, now: FRIDAY_NIGHT });
  assert.equal(again.postCreated, true);
  assert.equal(s.titles.length, 1);
});

test("runDaily settles the game day from two days ago once it's due", async () => {
  const s = setup();
  // Build Friday's questions, then run again Sunday after 7am Eastern.
  await runDaily({ ...s, now: FRIDAY_NIGHT });
  const sunday = await runDaily({
    ...s,
    now: new Date('2026-11-15T12:05:00Z'),
  });
  assert.deepEqual(sunday.settled, [
    {
      date: '2026-11-13',
      settled: ['q-nyc', 'q-san', 'q-sea'],
      waiting: [],
    },
  ]);
  // And its players were added to the season.
  assert.equal(await s.store.get('scored:2026-11-13'), '0');
  assert.deepEqual(s.sites, [
    'NYC 2026-11-14',
    'SAN 2026-11-14',
    'SEA 2026-11-14',
  ]);
});

test('runDaily catches up on game days it missed, within the week', async () => {
  const s = setup();
  await runDaily({ ...s, now: FRIDAY_NIGHT });
  // The job doesn't run again until five days after Friday's calls settled.
  const later = await runDaily({
    ...s,
    now: new Date('2026-11-20T12:05:00Z'),
  });
  assert.deepEqual(
    later.settled.map((r) => [r.date, r.settled.length]),
    [['2026-11-13', 3]]
  );
  assert.equal(await s.store.get('scored:2026-11-13'), '0');
});

test('runDaily warns when a game day leaves the window unsettled', async () => {
  const s = setup();
  await runDaily({ ...s, now: FRIDAY_NIGHT });
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.join(' '));
  };
  try {
    // The reports never came: on its last day in the window, Friday warns.
    await runDaily({
      ...s,
      climate: () => Promise.resolve(null),
      now: new Date('2026-11-21T12:05:00Z'),
    });
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(
    warnings.filter((w) => w.includes('settle window')),
    [
      "Game day 2026-11-13 leaves the settle window with q-nyc, q-san, q-sea unsettled; those calls won't be scored",
    ]
  );
  // Its last run scores what settled (nothing here) and closes the day.
  assert.equal(await s.store.get('scored:2026-11-13'), '0');
});

test("runDaily pins each day's post in place of the one before", async () => {
  const s = setup();
  await runDaily({ ...s, now: FRIDAY_NIGHT });
  await runDaily({ ...s, now: FRIDAY_NIGHT });
  await runDaily({ ...s, now: SATURDAY });
  assert.deepEqual(s.pins, ['pin t3_1', 'unpin t3_1', 'pin t3_2']);
  assert.equal(await s.installStore.get('pinned'), 't3_2');
});

test('runDaily retries a failed pin on the next run', async () => {
  const s = setup();
  s.failPins.add('pin t3_1');
  const first = await runDaily({ ...s, now: FRIDAY_NIGHT });
  assert.equal(first.pinned, false);
  assert.equal(first.postCreated, true);

  s.failPins.clear();
  const again = await runDaily({ ...s, now: FRIDAY_NIGHT });
  assert.equal(again.pinned, true);
  assert.deepEqual(s.pins, ['pin t3_1', 'pin t3_1']);
});

test("runDaily still pins today's post when yesterday's can't be unpinned", async () => {
  const s = setup();
  await runDaily({ ...s, now: FRIDAY_NIGHT });
  s.failPins.add('unpin t3_1');
  const warn = console.warn;
  console.warn = () => {};
  try {
    const next = await runDaily({ ...s, now: SATURDAY });
    assert.equal(next.pinned, true);
  } finally {
    console.warn = warn;
  }
  assert.equal(await s.installStore.get('pinned'), 't3_2');
});

test("runDaily pins the day's post when it was made before pinning existed", async () => {
  const s = setup();
  await s.installStore.set('post:2026-11-13', 't3_old');
  const result = await runDaily({ ...s, now: FRIDAY_NIGHT });
  assert.equal(result.postCreated, false);
  assert.equal(result.pinned, true);
  assert.deepEqual(s.pins, ['pin t3_old']);
});

test("runDaily fixes the day's hometown from the setting", async () => {
  const s = setup();
  const result = await runDaily({
    ...s,
    hometownSetting: () => Promise.resolve('san'),
    now: FRIDAY_NIGHT,
  });
  assert.equal(result.hometown, 'san');
  assert.equal(await s.installStore.get('hometown:2026-11-13'), 'san');
});
