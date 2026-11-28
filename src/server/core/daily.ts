// The daily job: the scheduler runs it every hour (see devvit.json). It settles
// the last week of game days from the NWS climate reports and adds their points to each
// player's season, then makes sure the current
// game day is ready: it builds and freezes the day's questions from the NWS
// forecast and creates the day's post once. Each step is skipped when already
// done, so hourly runs are safe and a failed run (NWS
// down, Reddit error) is retried an hour later.
//
// Key (install store): post:{date}  string  the id of the game day's post
import { formatShortDate, formatWeekday } from '../../shared/format.ts';
import { addDays, GAME_TIME_ZONE, localDate } from '../../shared/time.ts';
import type { ClimateSource } from './climate.ts';
import { gameDayTimes } from './gameDay.ts';
import { getQuestions, SLOTS, type Forecaster } from './questions.ts';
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

export type DailyDeps = {
  // Shared game data, and per-subreddit data (the day's post id); see stores.ts.
  store: Store;
  installStore: Store;
  forecast: Forecaster;
  climate: ClimateSource;
  createPost: PostCreator;
  now: Date;
};

export type DailyResult = {
  date: string;
  questions: number;
  postId: string;
  postCreated: boolean;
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
      // Adds each player's points to their season once the whole day settled.
      await scoreDay(store, day);
    } catch (err) {
      console.error(`Settling ${day} failed`, err);
    }
  }

  // Fewer than SLOTS.length means NWS failed for a city; nothing was frozen,
  // so the next run (or the first player request) tries again. The post goes
  // up anyway, and that city shows its sample question until then.
  const questions = await getQuestions(store, forecast, date);
  if (questions.length < SLOTS.length) {
    console.warn(
      `Daily ${date}: built ${questions.length} of ${SLOTS.length} questions`
    );
  }

  const existing = await getDailyPostId(installStore, date);
  if (existing) {
    return {
      date,
      questions: questions.length,
      postId: existing,
      postCreated: false,
      settled,
    };
  }
  const post = await createPost(dailyPostTitle(date), date);
  await installStore.set(postKey(date), post.id, {
    expiration: new Date(now.getTime() + KEEP_SECONDS * 1000),
  });
  return {
    date,
    questions: questions.length,
    postId: post.id,
    postCreated: true,
    settled,
  };
};
