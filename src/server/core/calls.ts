// Players' calls and the crowd counts they add up to, kept in the Store.
//
// These keys belong in Devvit's global Redis (redis.global), shared by every
// subreddit that installs the app, so All Reddit counts every player and a
// player gets one call per question whichever subreddit they call from. Until
// Reddit enables it for the app they live in the install's Redis (see index.ts).
// Keys carry the game date:
//   calls:{date}:{userId}             hash  questionId -> Call JSON
//   crowd:{date}:{questionId}:all     hash  yes / no -> count
//   crowd:{date}:{questionId}:r/{sub} hash  yes / no -> count
//   trend:{date}:{questionId}:{scope} hash  15-minute bucket start -> yes % at its last call
//   marks:{date}:{questionId}:r/{sub} hash  userId -> call marker JSON (chart dots)
//   players:{date}                    hash  userId -> subreddit
//   days:{userId}                     hash  game date -> '1' (days played)
//   names                             hash  userId -> username (for the leaderboard)
import { priceFor } from '../../shared/scoring.ts';
import type { Call, CallMarker, CrowdPoint, Side } from '../../shared/types.ts';
import type { Store } from './store.ts';

// Long enough for settlement and the results screen to read the day back.
const KEEP_SECONDS = 30 * 24 * 60 * 60;

export type Viewer = {
  // null when the viewer is logged out.
  userId: string | null;
  // Reddit username, for the leaderboard.
  username?: string;
  subreddit: string;
};

export type CrowdCounts = { yes: number; no: number };

export type CrowdScopeKey = 'all' | `r/${string}`;

export const subScope = (subreddit: string): CrowdScopeKey => `r/${subreddit}`;

const callsKey = (date: string, userId: string) => `calls:${date}:${userId}`;

const marksKey = (date: string, questionId: string, scope: CrowdScopeKey) =>
  `marks:${date}:${questionId}:${scope}`;

// How many call dots a question chart shows: the latest ones, so a busy
// question stays readable.
export const MAX_MARKERS = 60;

const parseMarker = (raw: string): CallMarker | null => {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const at: unknown = Reflect.get(value, 'at');
    const side: unknown = Reflect.get(value, 'side');
    const yesPct: unknown = Reflect.get(value, 'yesPct');
    const avatarUrl: unknown = Reflect.get(value, 'avatarUrl');
    if (typeof at !== 'string' || !isSide(side) || typeof yesPct !== 'number') {
      return null;
    }
    return typeof avatarUrl === 'string' && avatarUrl.startsWith('https://')
      ? { at, side, yesPct, avatarUrl }
      : { at, side, yesPct };
  } catch {
    return null;
  }
};

// The dots for one question's crowd: each call, where that crowd stood right
// after it, oldest first, at most MAX_MARKERS.
export const getMarkers = async (
  store: Store,
  date: string,
  questionId: string,
  scope: CrowdScopeKey
): Promise<CallMarker[]> =>
  Object.values(await store.hGetAll(marksKey(date, questionId, scope)))
    .map(parseMarker)
    .filter((m): m is CallMarker => m !== null)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-MAX_MARKERS);

// Who played each game day (userId -> subreddit), for scoring the day and the
// players-today count; and each player's days played, for the streak.
const playersKey = (date: string) => `players:${date}`;
const daysKey = (userId: string) => `days:${userId}`;
const DAYS_KEEP_SECONDS = 400 * 24 * 60 * 60;
const NAMES_KEY = 'names';

// Usernames for userIds, as saved with their calls.
export const getNames = async (
  store: Store,
  userIds: string[]
): Promise<Record<string, string>> => {
  const names: Record<string, string> = {};
  for (const id of userIds) {
    const name = await store.hGet(NAMES_KEY, id);
    if (name) names[id] = name;
  }
  return names;
};

// userId -> the subreddit they played from that day.
export const getPlayers = (
  store: Store,
  date: string
): Promise<Record<string, string>> => store.hGetAll(playersKey(date));

export const countPlayers = (store: Store, date: string): Promise<number> =>
  store.hLen(playersKey(date));

export const getDaysPlayed = async (
  store: Store,
  userId: string
): Promise<Set<string>> =>
  new Set(Object.keys(await store.hGetAll(daysKey(userId))));

const crowdKey = (date: string, questionId: string, scope: CrowdScopeKey) =>
  `crowd:${date}:${questionId}:${scope}`;

const trendKey = (date: string, questionId: string, scope: CrowdScopeKey) =>
  `trend:${date}:${questionId}:${scope}`;

// The trend keeps one point per bucket, so a busy day stays under 100 points.
const TREND_STEP_MS = 15 * 60_000;

export const trendBucket = (at: Date): string =>
  new Date(
    Math.floor(at.getTime() / TREND_STEP_MS) * TREND_STEP_MS
  ).toISOString();

// The crowd's yes % after the last call in each bucket, oldest first.
export const getTrend = async (
  store: Store,
  date: string,
  questionId: string,
  scope: CrowdScopeKey
): Promise<CrowdPoint[]> => {
  const stored = await store.hGetAll(trendKey(date, questionId, scope));
  return Object.entries(stored)
    .map(([at, pct]) => ({ at, yesPct: Number(pct) }))
    .filter((p) => !Number.isNaN(Date.parse(p.at)) && Number.isFinite(p.yesPct))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
};

export const isSide = (value: unknown): value is Side =>
  value === 'yes' || value === 'no';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export const parseCall = (raw: string): Call | null => {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { questionId, side, price, at } = value;
  if (
    typeof questionId !== 'string' ||
    !isSide(side) ||
    typeof price !== 'number' ||
    typeof at !== 'string'
  ) {
    return null;
  }
  return { questionId, side, price, at };
};

// The viewer's calls for the day, oldest first.
export const getCalls = async (
  store: Store,
  date: string,
  userId: string
): Promise<Call[]> => {
  const stored = await store.hGetAll(callsKey(date, userId));
  return Object.values(stored)
    .map(parseCall)
    .filter((call): call is Call => call !== null)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
};

const toCount = (raw: string | undefined): number => {
  const n = Number(raw ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export const getCounts = async (
  store: Store,
  date: string,
  questionId: string,
  scope: CrowdScopeKey
): Promise<CrowdCounts> => {
  const stored = await store.hGetAll(crowdKey(date, questionId, scope));
  return { yes: toCount(stored.yes), no: toCount(stored.no) };
};

// The starting crowd counts as this many calls, so the first real calls nudge
// the % instead of swinging it to 0 or 100.
export const PRIOR_CALLS = 10;

export const liveYesPct = (baseYesPct: number, counts: CrowdCounts): number =>
  Math.round(
    (baseYesPct * PRIOR_CALLS + counts.yes * 100) /
      (PRIOR_CALLS + counts.yes + counts.no)
  );

export type PlaceCall = {
  date: string;
  userId: string;
  username?: string;
  // The caller's snoovatar, saved on their chart dot.
  avatarUrl?: string;
  subreddit: string;
  questionId: string;
  side: Side;
  // The subreddit crowd's yes % right now, which sets the price.
  yesPct: number;
  // Where both crowds started before any calls (see liveYesPct).
  baseYesPct: number;
  now: Date;
};

// Saves the call unless the player already made one on this question, then
// counts it in the crowds and their trends. Resolves to the stored call either way.
export const placeCall = async (
  store: Store,
  p: PlaceCall
): Promise<{ call: Call; created: boolean }> => {
  const key = callsKey(p.date, p.userId);
  const call: Call = {
    questionId: p.questionId,
    side: p.side,
    price: priceFor(p.yesPct, p.side),
    at: p.now.toISOString(),
  };
  const added = await store.hSetNX(key, p.questionId, JSON.stringify(call));
  if (!added) {
    const existing = parseCall((await store.hGet(key, p.questionId)) ?? '');
    if (!existing)
      throw new Error(`Stored call ${key} ${p.questionId} is unreadable`);
    return { call: existing, created: false };
  }
  await store.expire(key, KEEP_SECONDS);
  await store.hSet(playersKey(p.date), { [p.userId]: p.subreddit });
  await store.expire(playersKey(p.date), KEEP_SECONDS);
  await store.hSet(daysKey(p.userId), { [p.date]: '1' });
  if (p.username) await store.hSet(NAMES_KEY, { [p.userId]: p.username });
  await store.expire(daysKey(p.userId), DAYS_KEEP_SECONDS);
  for (const scope of [
    'all',
    subScope(p.subreddit),
  ] satisfies CrowdScopeKey[]) {
    const crowd = crowdKey(p.date, p.questionId, scope);
    await store.hIncrBy(crowd, p.side, 1);
    await store.expire(crowd, KEEP_SECONDS);
    const counts = await getCounts(store, p.date, p.questionId, scope);
    const trend = trendKey(p.date, p.questionId, scope);
    const yesPct = liveYesPct(p.baseYesPct, counts);
    await store.hSet(trend, { [trendBucket(p.now)]: String(yesPct) });
    await store.expire(trend, KEEP_SECONDS);
    // A dot on the subreddit chart (the All Reddit chart shows none).
    if (scope !== 'all') {
      const marks = marksKey(p.date, p.questionId, scope);
      const marker: CallMarker = {
        at: call.at,
        side: p.side,
        yesPct,
        ...(p.avatarUrl ? { avatarUrl: p.avatarUrl } : {}),
      };
      await store.hSet(marks, { [p.userId]: JSON.stringify(marker) });
      await store.expire(marks, KEEP_SECONDS);
    }
  }
  return { call, created: true };
};
