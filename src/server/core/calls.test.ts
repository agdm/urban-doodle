import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getCalls,
  getCounts,
  getMarkers,
  getTrend,
  liveYesPct,
  MAX_MARKERS,
  parseCall,
  placeCall,
  trendBucket,
  type PlaceCall,
} from './calls.ts';
import { memoryStore } from './store.ts';

const base: PlaceCall = {
  date: '2026-11-13',
  userId: 't2_alice',
  subreddit: 'nyc',
  questionId: 'q-nyc',
  side: 'yes',
  yesPct: 62,
  baseYesPct: 62,
  now: new Date('2026-11-13T23:00:00Z'),
};

test('liveYesPct starts at the base and moves slowly with the first calls', () => {
  assert.equal(liveYesPct(62, { yes: 0, no: 0 }), 62);
  assert.equal(liveYesPct(50, { yes: 1, no: 0 }), 55);
  assert.equal(liveYesPct(50, { yes: 990, no: 0 }), 100);
});

test('placeCall stores one call per question and counts it once', async () => {
  const store = memoryStore();
  const first = await placeCall(store, base);
  assert.equal(first.created, true);
  assert.equal(first.call.price, 62);
  const again = await placeCall(store, { ...base, side: 'no' });
  assert.equal(again.created, false);
  assert.deepEqual(again.call, first.call);

  assert.deepEqual(await getCalls(store, base.date, base.userId), [first.call]);
  assert.deepEqual(await getCounts(store, base.date, 'q-nyc', 'r/nyc'), {
    yes: 1,
    no: 0,
  });
  assert.deepEqual(await getCounts(store, base.date, 'q-nyc', 'all'), {
    yes: 1,
    no: 0,
  });
});

test('calls are kept per game date', async () => {
  const store = memoryStore();
  await placeCall(store, base);
  assert.deepEqual(await getCalls(store, '2026-11-14', base.userId), []);
});

test('parseCall rejects anything that is not a call', () => {
  assert.equal(parseCall('not json'), null);
  assert.equal(
    parseCall('{"questionId":"q","side":"over","price":1,"at":"x"}'),
    null
  );
  assert.deepEqual(
    parseCall('{"questionId":"q","side":"no","price":38,"at":"x"}'),
    {
      questionId: 'q',
      side: 'no',
      price: 38,
      at: 'x',
    }
  );
});

test('trendBucket floors to the 15-minute bucket', () => {
  assert.equal(
    trendBucket(new Date('2026-11-13T23:14:59Z')),
    '2026-11-13T23:00:00.000Z'
  );
  assert.equal(
    trendBucket(new Date('2026-11-13T23:15:00Z')),
    '2026-11-13T23:15:00.000Z'
  );
});

test('placeCall records the crowd after each call, one point per bucket per scope', async () => {
  const store = memoryStore();
  const at = (iso: string) => new Date(iso);
  await placeCall(store, {
    ...base,
    baseYesPct: 50,
    now: at('2026-11-13T22:01:00Z'),
  });
  await placeCall(store, {
    ...base,
    userId: 't2_bob',
    baseYesPct: 50,
    now: at('2026-11-13T22:10:00Z'),
  });
  await placeCall(store, {
    ...base,
    userId: 't2_carol',
    side: 'no',
    baseYesPct: 50,
    now: at('2026-11-13T22:20:00Z'),
  });

  // Ten prior calls at 50%: one Yes gives 55, two give 58; the bucket keeps its last.
  assert.deepEqual(await getTrend(store, base.date, 'q-nyc', 'r/nyc'), [
    { at: '2026-11-13T22:00:00.000Z', yesPct: 58 },
    { at: '2026-11-13T22:15:00.000Z', yesPct: 54 },
  ]);
  assert.equal((await getTrend(store, base.date, 'q-nyc', 'all')).length, 2);
});

test('placeCall leaves a dot on the subreddit chart where the crowd stood after it', async () => {
  const store = memoryStore();
  await placeCall(store, { ...base, baseYesPct: 50, side: 'yes' });
  await placeCall(store, {
    ...base,
    userId: 't2_bob',
    baseYesPct: 50,
    side: 'no',
    now: new Date('2026-11-13T23:30:00Z'),
  });
  // Another subreddit's call is on its own chart only.
  await placeCall(store, {
    ...base,
    userId: 't2_cara',
    subreddit: 'Seattle',
    baseYesPct: 50,
  });

  assert.deepEqual(await getMarkers(store, base.date, 'q-nyc', 'r/nyc'), [
    // (50 * 10 + 100) / 11, then (50 * 10 + 100) / 12
    { at: '2026-11-13T23:00:00.000Z', side: 'yes', yesPct: 55 },
    { at: '2026-11-13T23:30:00.000Z', side: 'no', yesPct: 50 },
  ]);
  assert.equal(
    (await getMarkers(store, base.date, 'q-nyc', 'r/Seattle')).length,
    1
  );
  assert.deepEqual(await getMarkers(store, base.date, 'q-nyc', 'all'), []);
});

test('getMarkers keeps only the latest dots on a busy question', async () => {
  const store = memoryStore();
  const start = Date.parse('2026-11-13T15:00:00Z');
  for (let i = 0; i < MAX_MARKERS + 5; i += 1) {
    await placeCall(store, {
      ...base,
      userId: `t2_p${i}`,
      now: new Date(start + i * 60_000),
    });
  }
  const markers = await getMarkers(store, base.date, 'q-nyc', 'r/nyc');
  assert.equal(markers.length, MAX_MARKERS);
  assert.equal(markers[0]?.at, new Date(start + 5 * 60_000).toISOString());
});

test("a call's dot keeps the caller's snoovatar", async () => {
  const store = memoryStore();
  const url = 'https://i.redd.it/snoovatar/avatars/alice.png';
  await placeCall(store, { ...base, avatarUrl: url });
  await placeCall(store, { ...base, userId: 't2_bob', side: 'no' });
  const markers = await getMarkers(store, base.date, base.questionId, 'r/nyc');
  assert.deepEqual(
    markers.map((m) => m.avatarUrl),
    [url, undefined]
  );
});

test("a dot ignores a stored snoovatar that isn't https", async () => {
  const store = memoryStore();
  await placeCall(store, { ...base, avatarUrl: 'http://example.com/a.png' });
  const [marker] = await getMarkers(store, base.date, base.questionId, 'r/nyc');
  assert.equal(marker?.avatarUrl, undefined);
});
