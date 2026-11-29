import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixDayHometown, getDayHometown, NO_HOMETOWN } from './hometown.ts';
import { CITIES, type Forecaster } from './questions.ts';
import { memoryStore } from './store.ts';

const DATE = '2026-11-13';

// A dry Saturday and Sunday, 53F, for every city; `down` cities fail.
const forecastFor = (down = new Set<string>()): Forecaster => {
  return (lat, lon) => {
    const id = CITIES.find((c) => c.lat === lat && c.lon === lon)?.city.id;
    return !id || down.has(id)
      ? Promise.reject(new Error('NWS 500'))
      : Promise.resolve({
          periods: ['2026-11-14', '2026-11-15'].map((day) => ({
            name: day,
            startTime: `${day}T06:00:00-05:00`,
            isDaytime: true,
            temperature: 53,
            temperatureUnit: 'F',
            precipitationChance: 0,
            shortForecast: 'Sunny',
          })),
          hourly: [],
        });
  };
};

const setup = (
  setting: () => Promise<string | undefined>,
  down?: Set<string>
) => ({
  store: memoryStore(),
  installStore: memoryStore(),
  forecast: forecastFor(down),
  setting,
  date: DATE,
});

test('fixDayHometown takes the setting once and keeps it for the day', async () => {
  let chosen = 'chi';
  const deps = setup(() => Promise.resolve(chosen));
  assert.equal(await fixDayHometown(deps), 'chi');
  // A mod changes it mid-day: today stays Chicago, tomorrow is Denver.
  chosen = 'den';
  assert.equal(await fixDayHometown(deps), 'chi');
  assert.equal(await getDayHometown(deps.installStore, DATE), 'chi');
  assert.equal(await fixDayHometown({ ...deps, date: '2026-11-14' }), 'den');
});

test('fixDayHometown is none when unset, set to none, or not a city', async () => {
  for (const value of [undefined, NO_HOMETOWN, 'atlantis']) {
    const deps = setup(() => Promise.resolve(value));
    assert.equal(await fixDayHometown(deps), null);
    assert.equal(await deps.installStore.get(`hometown:${DATE}`), NO_HOMETOWN);
  }
});

test("fixDayHometown goes without a hometown for the day when NWS can't build it", async () => {
  const deps = setup(() => Promise.resolve('mia'), new Set(['mia']));
  const error = console.error;
  console.error = () => {};
  try {
    assert.equal(await fixDayHometown(deps), null);
  } finally {
    console.error = error;
  }
  // NWS comes back, but the day was already fixed without one.
  assert.equal(
    await fixDayHometown({ ...deps, forecast: forecastFor() }),
    null
  );
});

test('getDayHometown is null for a day that never fixed one', async () => {
  assert.equal(await getDayHometown(memoryStore(), DATE), null);
});

test('the hometown setting in devvit.json offers none and every city', () => {
  const config: unknown = JSON.parse(
    readFileSync(new URL('../../../devvit.json', import.meta.url), 'utf8')
  );
  const setting: unknown = Reflect.get(
    Reflect.get(Reflect.get(Object(config), 'settings') ?? {}, 'subreddit') ??
      {},
    'hometown'
  );
  const options: unknown = Reflect.get(Object(setting), 'options');
  assert.ok(Array.isArray(options));
  const values = options.map((o: unknown) => Reflect.get(Object(o), 'value'));
  assert.deepEqual(
    [...values].sort(),
    [NO_HOMETOWN, ...CITIES.map((c) => c.city.id)].sort()
  );
  assert.equal(Reflect.get(Object(setting), 'defaultValue'), NO_HOMETOWN);
  for (const station of CITIES) {
    const option: unknown = options.find(
      (o: unknown) => Reflect.get(Object(o), 'value') === station.city.id
    );
    assert.equal(Reflect.get(Object(option), 'label'), station.city.name);
  }
});
