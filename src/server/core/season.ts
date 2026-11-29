// Season points, streaks and the season leaderboard. A season is a calendar
// month (Eastern), and a game day's points count toward the month they settle
// in (7am two days later), so points always land in the season on screen: the
// last two game days of November count toward December.
//
// Keys:
//   points:{userId}   hash  game date -> that day's settled points (all seasons;
//                           kept 400 days past the player's last scored day)
//   board:{month}           zset  userId -> season points, All Reddit (YYYY-MM)
//   board:{month}:r/{sub}   zset  the same, for players who played from r/{sub}
//   scored:{date}     string  set once a game day's players are all scored
import { addDays, GAME_TIME_ZONE, localDate } from '../../shared/time.ts';
import type {
  LeaderboardEntry,
  LeaderboardResponse,
} from '../../shared/api.ts';
import type { PlayerStats } from '../../shared/types.ts';
import {
  getCalls,
  getDaysPlayed,
  getNames,
  getPlayers,
  type Viewer,
} from './calls.ts';
import { gameDayTimes } from './gameDay.ts';
import { getStoredQuestions } from './questions.ts';
import { getSettlements, scoreCalls } from './settle.ts';
import type { Store } from './store.ts';

const KEEP_SECONDS = 400 * 24 * 60 * 60;

const pointsKey = (userId: string) => `points:${userId}`;
const boardKey = (month: string, sub?: string) =>
  sub ? `board:${month}:r/${sub}` : `board:${month}`;
const scoredKey = (date: string) => `scored:${date}`;

// The season (YYYY-MM) game day `date` counts toward: the month it settles in.
export const seasonOf = (date: string): string =>
  localDate(new Date(gameDayTimes(date).settlesAt), GAME_TIME_ZONE).slice(0, 7);

// The season on screen now: this month, Eastern.
export const currentSeason = (now: Date): string =>
  localDate(now, GAME_TIME_ZONE).slice(0, 7);

// Points per game day, read back as numbers.
const getDayPoints = async (
  store: Store,
  userId: string
): Promise<Record<string, number>> =>
  Object.fromEntries(
    Object.entries(await store.hGetAll(pointsKey(userId)))
      .map(([date, raw]): [string, number] => [date, Number(raw)])
      .filter(([, points]) => Number.isFinite(points))
  );

const seasonTotal = (days: Record<string, number>, month: string): number =>
  Object.entries(days)
    .filter(([date]) => seasonOf(date) === month)
    .reduce((sum, [, points]) => sum + points, 0);

// Records a player's points for a game day and resets their place on that
// month's boards (All Reddit, and the subreddit they played from) to the
// recomputed total. Setting rather than adding keeps it safe to run twice.
export const recordDay = async (
  store: Store,
  userId: string,
  subreddit: string,
  date: string,
  points: number
): Promise<number> => {
  await store.hSet(pointsKey(userId), { [date]: String(points) });
  await store.expire(pointsKey(userId), KEEP_SECONDS);
  const month = seasonOf(date);
  const total = seasonTotal(await getDayPoints(store, userId), month);
  for (const key of [boardKey(month), boardKey(month, subreddit)]) {
    await store.zAdd(key, { member: userId, score: total });
    await store.expire(key, KEEP_SECONDS);
  }
  return total;
};

// Adds game day `date` to each player's season once the questions they
// called have settled; a city nobody called (or someone else's late report)
// doesn't hold them up. On the day's last chance (`final`, when it leaves the
// settle window) everyone is scored on what did settle, as Results shows it.
// The day is marked done once every player is in; re-scoring a player sets the
// same total, so hourly runs are safe. Resolves to how many players this run
// scored (0 when nothing is ready or the day is already done).
export const scoreDay = async (
  store: Store,
  date: string,
  { final = false }: { final?: boolean } = {}
): Promise<number> => {
  if (await store.get(scoredKey(date))) return 0;
  const [questions, settlements] = await Promise.all([
    getStoredQuestions(store, date),
    getSettlements(store, date),
  ]);
  if (questions.length === 0) return 0;
  if (settlements.length === 0 && !final) return 0;
  const settled = new Set(settlements.map((x) => x.questionId));
  const players = Object.entries(await getPlayers(store, date));
  let scoredNow = 0;
  let waiting = 0;
  for (const [userId, subreddit] of players) {
    const calls = await getCalls(store, date, userId);
    if (!final && calls.some((c) => !settled.has(c.questionId))) {
      waiting += 1;
      continue;
    }
    const points = scoreCalls(questions, calls, settlements).reduce(
      (sum, s) => sum + s.points,
      0
    );
    await recordDay(store, userId, subreddit, date, points);
    scoredNow += 1;
  }
  if (waiting === 0) {
    await store.set(scoredKey(date), String(players.length), {
      expiration: new Date(Date.now() + KEEP_SECONDS * 1000),
    });
  }
  return scoredNow;
};

// Game days played in a row, counting back from today. A day not played yet
// today doesn't break the streak until it's over.
export const streakDays = (played: Set<string>, today: string): number => {
  let day = played.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (played.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
};

// The viewer's season so far, streak, and place on their subreddit's board.
export const getStats = async (
  store: Store,
  viewer: Viewer,
  now: Date
): Promise<PlayerStats> => {
  if (!viewer.userId) {
    return { seasonPoints: 0, allTimePoints: 0, streakDays: 0 };
  }
  const today = localDate(now, GAME_TIME_ZONE);
  const month = currentSeason(now);
  const [days, played, rank, size] = await Promise.all([
    getDayPoints(store, viewer.userId),
    getDaysPlayed(store, viewer.userId),
    store.zRank(boardKey(month, viewer.subreddit), viewer.userId),
    store.zCard(boardKey(month, viewer.subreddit)),
  ]);
  return {
    seasonPoints: seasonTotal(days, month),
    allTimePoints: Object.values(days).reduce((sum, points) => sum + points, 0),
    streakDays: streakDays(played, today),
    ...(rank === undefined
      ? {}
      : {
          rank: {
            position: size - rank,
            of: size,
            scope: { kind: 'subreddit', name: viewer.subreddit },
          },
        }),
  };
};

const TOP = 25;

// This month's board for the viewer's subreddit: the top 25, plus the viewer's
// own row when they're further down. Positions match the rank in getStats.
export const getLeaderboard = async (
  store: Store,
  viewer: Viewer,
  now: Date
): Promise<LeaderboardResponse> => {
  const season = currentSeason(now);
  const key = boardKey(season, viewer.subreddit);
  const [top, players, ascRank] = await Promise.all([
    store.zRange(key, 0, TOP - 1, { by: 'rank', reverse: true }),
    store.zCard(key),
    viewer.userId
      ? store.zRank(key, viewer.userId)
      : Promise.resolve(undefined),
  ]);
  const position = ascRank === undefined ? undefined : players - ascRank;
  const youOutside =
    viewer.userId && position !== undefined && position > TOP
      ? viewer.userId
      : undefined;
  const ids = [
    ...top.map((t) => t.member),
    ...(youOutside ? [youOutside] : []),
  ];
  const names = await getNames(store, ids);
  const entry = (
    userId: string,
    points: number,
    at: number
  ): LeaderboardEntry => ({
    position: at,
    name:
      names[userId] ??
      (userId === viewer.userId && viewer.username
        ? viewer.username
        : 'a player'),
    points,
    you: userId === viewer.userId,
  });
  let youEntry: LeaderboardEntry | undefined;
  if (youOutside && position !== undefined) {
    const days = await getDayPoints(store, youOutside);
    youEntry = entry(youOutside, seasonTotal(days, season), position);
  }
  return {
    type: 'leaderboard',
    season,
    scope: { kind: 'subreddit', name: viewer.subreddit },
    players,
    top: top.map((t, i) => entry(t.member, t.score, i + 1)),
    ...(youEntry ? { you: youEntry } : {}),
  };
};
