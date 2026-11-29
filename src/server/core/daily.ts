// The daily job: the scheduler runs it every hour (see devvit.json). It settles
// the last week of game days from the NWS climate reports and adds their points to each
// player's season, then makes sure the current
// game day is ready: it builds and freezes the day's questions from the NWS
// forecast, creates the day's post once and pins it in place of yesterday's. Each step is skipped when already
// done, so hourly runs are safe and a failed run (NWS
// down, Reddit error) is retried an hour later.
//
// Keys (install store):
//   post:{date}  string  the id of the game day's post
//   pinned       string  the daily post the job last pinned
import { formatShortDate, formatWeekday } from '../../shared/format.ts';
import { addDays, GAME_TIME_ZONE, localDate } from '../../shared/time.ts';
import type { ClimateSource } from './climate.ts';
import { gameDayTimes } from './gameDay.ts';
import { fixDayHometown, type HometownSetting } from './hometown.ts';
import { buildDay, CITIES, DAY_SIZE, type Forecaster } from './questions.ts';
import { scoreDay } from './season.ts';
import { settleDay, type SettleResult } from './settle.ts';
import type { Store } from './store.ts';

const KEEP_SECONDS = 30 * 24 * 60 * 60;

// How many game days back the job keeps trying to settle (from two days ago).
// NWS lists about a week of climate reports, so going further wouldn't help.
export const SETTLE_WINDOW_DAYS = 7;

const postKey = (date: string) => `post:${date}`;

// Creates the day's post, stamped with its game day.
export type PostCreator = (
  title: string,
  gameDate: string
) => Promise<{ id: string }>;

// Pins and unpins posts in the subreddit's sticky slots.
export type PostPinner = {
  pin: (postId: string) => Promise<void>;
  unpin: (postId: string) => Promise<void>;
};

const PINNED_KEY = 'pinned';

// Pins the day's post and unpins the one the job pinned before it. Runs once
// per post: if a mod unpins today's post, the job leaves it unpinned. A failed
// pin is logged and retried next run; a failed unpin (the old post was
// deleted, or a mod already unpinned it) doesn't stop today's pin.
const pinDailyPost = async (
  installStore: Store,
  pinner: PostPinner,
  postId: string
): Promise<boolean> => {
  const pinned = await installStore.get(PINNED_KEY);
  if (pinned === postId) return false;
  if (pinned) {
    try {
      await pinner.unpin(pinned);
    } catch (err) {
      console.warn(`Unpinning ${pinned} failed`, err);
    }
  }
  try {
    await pinner.pin(postId);
  } catch (err) {
    console.error(`Pinning ${postId} failed`, err);
    return false;
  }
  await installStore.set(PINNED_KEY, postId);
  return true;
};

export type DailyDeps = {
  // Shared game data, and per-subreddit data (the day's post id); see stores.ts.
  store: Store;
  installStore: Store;
  forecast: Forecaster;
  climate: ClimateSource;
  createPost: PostCreator;
  pinner: PostPinner;
  // The subreddit's hometown setting (core/hometown.ts); none when left out.
  hometownSetting?: HometownSetting;
  now: Date;
};

export type DailyResult = {
  date: string;
  questions: number;
  postId: string;
  postCreated: boolean;
  // Whether this run pinned the post (and unpinned the previous one).
  pinned: boolean;
  // The city whose question leads this subreddit's day, or null.
  hometown: string | null;
  settled: SettleResult[];
};

// The id of game day `date`'s post in this subreddit, once the daily job has
// made it. Lives in the install store: every subreddit has its own post.
export const getDailyPostId = (installStore: Store, date: string) =>
  installStore.get(postKey(date));

export const dailyPostTitle = (date: string): string =>
  `Highball for ${formatShortDate(date)}: make your calls on ${formatWeekday(gameDayTimes(date).weatherDate)}'s weather`;

export const runDaily = async ({
  store,
  installStore,
  forecast,
  climate,
  createPost,
  pinner,
  hometownSetting = () => Promise.resolve(undefined),
  now,
}: DailyDeps): Promise<DailyResult> => {
  const date = localDate(now, GAME_TIME_ZONE);

  // Settles every game day in the window that isn't done: date-2 settles at
  // 7am today, and older days are retried in case the job didn't run or a
  // report was late. Finished days cost two reads; settleDay skips a day
  // before its settle time.
  const settled: SettleResult[] = [];
  for (let back = SETTLE_WINDOW_DAYS + 1; back >= 2; back -= 1) {
    const day = addDays(date, -back);
    try {
      const result = await settleDay(store, climate, day, now);
      if (result.settled.length > 0 || result.waiting.length > 0) {
        settled.push(result);
      }
      if (back === SETTLE_WINDOW_DAYS + 1 && result.waiting.length > 0) {
        console.warn(
          `Game day ${day} leaves the settle window with ${result.waiting.join(', ')} unsettled; those calls won't be scored`
        );
      }
      // Adds each player's points to their season once their calls settled;
      // on the day's last run in the window, whatever settled counts.
      await scoreDay(store, day, { final: back === SETTLE_WINDOW_DAYS + 1 });
    } catch (err) {
      console.error(`Settling ${day} failed`, err);
    }
  }

  // A city NWS failed for is retried next run. With fewer than DAY_SIZE
  // built, no lineup is frozen and the next run (or the first player request)
  // tries again; the post goes up anyway and shows the sample day until then.
  const { shown, built } = await buildDay(store, forecast, date);
  if (shown.length < DAY_SIZE || built < CITIES.length) {
    console.warn(
      `Daily ${date}: built ${built} of ${CITIES.length} cities, showing ${shown.length} of ${DAY_SIZE}`
    );
  }
  const questions = shown;
  // Fixes the day's hometown now, while the lineup is fresh, so it doesn't
  // wait for the first player.
  const hometown = await fixDayHometown({
    store,
    installStore,
    forecast,
    setting: hometownSetting,
    date,
  });

  const existing = await getDailyPostId(installStore, date);
  const postId = existing ?? (await createPost(dailyPostTitle(date), date)).id;
  if (!existing) {
    await installStore.set(postKey(date), postId, {
      expiration: new Date(now.getTime() + KEEP_SECONDS * 1000),
    });
  }
  return {
    date,
    questions: questions.length,
    postId,
    postCreated: !existing,
    pinned: await pinDailyPost(installStore, pinner, postId),
    hometown,
    settled,
  };
};
