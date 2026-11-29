// A subreddit's hometown: the city a mod picks in the app's settings (the
// `hometown` select in devvit.json). That city's question leads the
// subreddit's day, followed by the top two of the shared lineup.
//
// The setting is read once per game day and fixed for the day, so a mod
// changing it mid-day can't swap out a question someone has already called;
// the change shows from the next game day.
//
// Key (install store): hometown:{date}  string  the city id the day uses, or
//                                               "none" for three shared questions
import {
  buildMissing,
  cityStation,
  questionIdFor,
  type Forecaster,
} from './questions.ts';
import type { Store } from './store.ts';

// Reads the hometown setting: a city id, or nothing when it's unset.
export type HometownSetting = () => Promise<string | undefined>;

// The setting's value for "no hometown" (the default).
export const NO_HOMETOWN = 'none';

const KEEP_SECONDS = 30 * 24 * 60 * 60;

const hometownKey = (date: string) => `hometown:${date}`;

const parse = (raw: string | undefined): string | null =>
  raw && raw !== NO_HOMETOWN && cityStation(raw) ? raw : null;

// The hometown a past day used, without fixing one: for its Results.
export const getDayHometown = async (
  installStore: Store,
  date: string
): Promise<string | null> => parse(await installStore.get(hometownKey(date)));

export type FixHometownDeps = {
  store: Store;
  installStore: Store;
  forecast: Forecaster;
  setting: HometownSetting;
  date: string;
};

// The day's hometown, fixing it from the setting on the first read of the
// day. The city's question has to be built for it to count (built now if it
// isn't yet); if NWS can't build it, the day goes without a hometown rather
// than changing later.
export const fixDayHometown = async ({
  store,
  installStore,
  forecast,
  setting,
  date,
}: FixHometownDeps): Promise<string | null> => {
  const key = hometownKey(date);
  const fixed = await installStore.get(key);
  if (fixed) return parse(fixed);

  let value = NO_HOMETOWN;
  const station = cityStation((await setting()) ?? '');
  if (station) {
    const built = await buildMissing(store, forecast, date, [station]);
    if (built.has(questionIdFor(station.city.id))) value = station.city.id;
  }
  await installStore.set(key, value, {
    nx: true,
    expiration: new Date(Date.now() + KEEP_SECONDS * 1000),
  });
  return parse(await installStore.get(key));
};
