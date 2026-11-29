import { Hono } from 'hono';
import type {
  CallRequest,
  CallResponse,
  ErrorResponse,
  LeaderboardResponse,
  QuestionResponse,
  ResultsResponse,
  ShareRequest,
  ShareResponse,
  SplashResponse,
  TodayResponse,
} from '../../shared/api.ts';
import { SHARE_MAX_LENGTH } from '../../shared/api.ts';
import { formatQuestionLabel } from '../../shared/format.ts';
import {
  countPlayers,
  getCalls,
  isSide,
  placeCall,
  type Viewer,
} from '../core/calls.ts';
import { getAvatar, type AvatarSource } from '../core/avatar.ts';
import { getDailyPostId } from '../core/daily.ts';
import { gameDayTimes } from '../core/gameDay.ts';
import {
  fixDayHometown,
  getDayHometown,
  type HometownSetting,
} from '../core/hometown.ts';
import { liveDay } from '../core/liveDay.ts';
import { getStoredQuestions, type Forecaster } from '../core/questions.ts';
import { getResults, getScoredCalls } from '../core/results.ts';
import { resultsDate } from '../core/settle.ts';
import { getLeaderboard, getStats } from '../core/season.ts';
import {
  claimShare,
  getSharedQuestionIds,
  recordShare,
  releaseShare,
  shareText,
  type CommentPoster,
} from '../core/share.ts';
import type { Store } from '../core/store.ts';

// What the routes need from the platform. index.ts passes the stores from
// stores.ts and Devvit's context; tests pass memoryStore()s and a fixed viewer.
export type ApiDeps = {
  // Shared game data, and per-subreddit data (the day's post id); see
  // server/stores.ts.
  store: Store;
  installStore: Store;
  forecast: Forecaster;
  viewer: () => Viewer;
  now: () => Date;
  // The game day stamped on the post being viewed (its postData), or null for
  // a post with none (made from the mod menu, or before posts were stamped).
  postGameDate?: () => string | null;
  // The post being viewed, and a way to comment on it as the viewer; sharing
  // answers 503 without them.
  postId?: () => string | null;
  submitComment?: CommentPoster;
  // The subreddit's hometown setting; without it, every day is three shared
  // questions.
  hometownSetting?: HometownSetting;
  // Finds a user's snoovatar; without it, the chart shows a plain dot.
  avatar?: AvatarSource;
};

const error = (message: string): ErrorResponse => ({ type: 'error', message });

const parseShareRequest = (body: unknown): ShareRequest | null => {
  if (typeof body !== 'object' || body === null) return null;
  const questionId: unknown = Reflect.get(body, 'questionId');
  const message: unknown = Reflect.get(body, 'message');
  if (typeof questionId !== 'string' || typeof message !== 'string') {
    return null;
  }
  const trimmed = message.trim();
  return trimmed.length > 0 && trimmed.length <= SHARE_MAX_LENGTH
    ? { questionId, message: trimmed }
    : null;
};

const parseCallRequest = (body: unknown): CallRequest | null => {
  if (typeof body !== 'object' || body === null) return null;
  const questionId: unknown = Reflect.get(body, 'questionId');
  const side: unknown = Reflect.get(body, 'side');
  return typeof questionId === 'string' && isSide(side)
    ? { questionId, side }
    : null;
};

export const createApi = ({
  store,
  installStore,
  forecast,
  viewer,
  now,
  postGameDate = () => null,
  postId = () => null,
  submitComment,
  hometownSetting = () => Promise.resolve(undefined),
  avatar,
}: ApiDeps) => {
  const api = new Hono();

  // The viewer's snoovatar URL as an optional field.
  const withAvatar = async (who: Viewer) => {
    const url = await getAvatar(store, avatar, who);
    return url ? { avatarUrl: url } : {};
  };

  // The day's hometown, fixed from the setting on the day's first request.
  const hometownFor = (date: string) =>
    fixDayHometown({
      store,
      installStore,
      forecast,
      setting: hometownSetting,
      date,
    });

  // When the post belongs to an earlier game day, says so and points at
  // today's post, so an old daily post doesn't pass off today's game as its own.
  const pastPost = async (
    today: string,
    { withCalls = false } = {}
  ): Promise<Pick<TodayResponse, 'pastPost'>> => {
    const postDate = postGameDate();
    if (!postDate || postDate >= today) return {};
    const todayPostId = await getDailyPostId(installStore, today);
    const { weatherDate, settlesAt } = gameDayTimes(postDate);
    const settled = postDate <= resultsDate(now());
    const userId = viewer().userId;
    // While it waits to settle, the viewer's own locked calls in it.
    const calls =
      withCalls && !settled && userId
        ? await pastPostCalls(postDate, userId)
        : undefined;
    return {
      pastPost: {
        date: postDate,
        weatherDate,
        settlesAt,
        settled,
        ...(todayPostId ? { todayPostId } : {}),
        ...(calls ? { calls } : {}),
      },
    };
  };

  const pastPostCalls = async (date: string, userId: string) => {
    const [questions, calls] = await Promise.all([
      getStoredQuestions(store, date),
      getCalls(store, date, userId),
    ]);
    return questions.flatMap((question) => {
      const call = calls.find((c) => c.questionId === question.id);
      return call ? [{ question, call }] : [];
    });
  };

  // The inline view in the feed: today's questions with their crowd lean,
  // players today, the viewer's rank, and whether this is an old post.
  api.get('/splash', async (c) => {
    const who = viewer();
    const at = now();
    const [day, stats] = await Promise.all([
      liveDay(store, forecast, who, at, hometownFor),
      getStats(store, who, at),
    ]);
    const { date, weatherDate, closesAt } = day.today;
    return c.json<SplashResponse>({
      type: 'splash',
      date,
      weatherDate,
      closesAt,
      questions: day.today.questions.map(({ question, yesPct }) => {
        const call = day.today.calls.find((c) => c.questionId === question.id);
        return {
          id: question.id,
          label: formatQuestionLabel(question),
          kind: question.kind,
          yesPct,
          ...(call ? { yourSide: call.side } : {}),
        };
      }),
      playersToday: await countPlayers(store, date),
      ...(stats.rank ? { rank: stats.rank } : {}),
      ...(await pastPost(date)),
    });
  });

  // Everything comes from the NWS forecast and the Store. The subreddit-vs-
  // subreddit rank needs global Redis, so Today leaves it out for now.
  api.get('/today', async (c) => {
    const who = viewer();
    const at = now();
    const [day, yesterday, stats] = await Promise.all([
      liveDay(store, forecast, who, at, hometownFor),
      getDayHometown(installStore, resultsDate(at)).then((home) =>
        getScoredCalls(store, who, at, home)
      ),
      getStats(store, who, at),
    ]);
    const { type, date, weatherDate, closesAt, questions, calls } = day.today;
    const shared = who.userId
      ? await getSharedQuestionIds(store, date, who.userId)
      : [];
    return c.json<TodayResponse>({
      type,
      date,
      weatherDate,
      closesAt,
      questions,
      calls,
      shared,
      stats,
      yesterday,
      resultsDate: resultsDate(at),
      playersToday: await countPlayers(store, date),
      ...(await withAvatar(who)),
      ...(await pastPost(date, { withCalls: true })),
    });
  });

  api.get('/question/:id', async (c) => {
    const id = c.req.param('id');
    const day = await liveDay(store, forecast, viewer(), now(), hometownFor);
    const detail = day.questions.find((d) => d.question.id === id);
    if (!detail) return c.json<ErrorResponse>(error(`No question ${id}`), 404);
    return c.json<QuestionResponse>(detail);
  });

  // The latest settled game day, or ?date=YYYY-MM-DD for an earlier one (an
  // old daily post's own results).
  api.get('/results', async (c) => {
    const who = viewer();
    const at = now();
    const date = c.req.query('date') ?? resultsDate(at);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return c.json<ErrorResponse>(error('date must be YYYY-MM-DD'), 400);
    }
    if (date > resultsDate(at)) {
      return c.json<ErrorResponse>(error(`${date} hasn't settled yet`), 409);
    }
    return c.json<ResultsResponse>({
      ...(await getResults(
        store,
        who,
        at,
        await getStats(store, who, at),
        date,
        await getDayHometown(installStore, date)
      )),
      ...(await withAvatar(who)),
    });
  });

  api.get('/leaderboard', async (c) =>
    c.json<LeaderboardResponse>(await getLeaderboard(store, viewer(), now()))
  );

  // Posts the viewer's message about one of today's calls as a comment on this
  // post, as them. One share per call.
  api.post('/share', async (c) => {
    const who = viewer();
    if (!who.userId) {
      return c.json<ErrorResponse>(error('Log in to share your call'), 401);
    }
    const post = postId();
    if (!post || !submitComment) {
      return c.json<ErrorResponse>(error("Sharing isn't available here"), 503);
    }
    const body: unknown = await c.req.json().catch(() => null);
    const request = parseShareRequest(body);
    if (!request) {
      return c.json<ErrorResponse>(
        error(
          `Send a questionId and a message of 1-${SHARE_MAX_LENGTH} characters`
        ),
        400
      );
    }
    const day = await liveDay(store, forecast, who, now(), hometownFor);
    const { date } = day.today;
    const entry = day.today.questions.find(
      (q) => q.question.id === request.questionId
    );
    const call = (await getCalls(store, date, who.userId)).find(
      (x) => x.questionId === request.questionId
    );
    if (!entry || !call) {
      return c.json<ErrorResponse>(
        error('Make a call on this question before sharing it'),
        404
      );
    }
    if (!(await claimShare(store, date, who.userId, request.questionId))) {
      return c.json<ErrorResponse>(error('You already shared this call'), 409);
    }
    try {
      const comment = await submitComment(
        post,
        shareText(request.message, entry.question, call)
      );
      await recordShare(
        store,
        date,
        who.userId,
        request.questionId,
        comment.id
      );
      return c.json<ShareResponse>({ type: 'share', commentId: comment.id });
    } catch (err) {
      console.error('Sharing a call failed', err);
      await releaseShare(store, date, who.userId, request.questionId);
      return c.json<ErrorResponse>(error("Couldn't post the comment"), 502);
    }
  });

  api.post('/call', async (c) => {
    const who = viewer();
    if (!who.userId) {
      return c.json<ErrorResponse>(error('Log in to make a call'), 401);
    }
    const body: unknown = await c.req.json().catch(() => null);
    const request = parseCallRequest(body);
    if (!request) {
      return c.json<ErrorResponse>(
        error('Send a questionId and a side of yes or no'),
        400
      );
    }
    const at = now();
    const day = await liveDay(store, forecast, who, at, hometownFor);
    const entry = day.today.questions.find(
      (q) => q.question.id === request.questionId
    );
    if (!entry) {
      return c.json<ErrorResponse>(
        error(`No question ${request.questionId}`),
        404
      );
    }
    if (at.getTime() >= Date.parse(entry.question.closesAt)) {
      return c.json<ErrorResponse>(
        error('Calls on this question are locked'),
        409
      );
    }
    const { call } = await placeCall(store, {
      date: day.today.date,
      userId: who.userId,
      ...(who.username ? { username: who.username } : {}),
      ...(await withAvatar(who)),
      subreddit: who.subreddit,
      questionId: request.questionId,
      side: request.side,
      yesPct: entry.yesPct,
      baseYesPct: day.baseYesPct[request.questionId] ?? entry.yesPct,
      now: at,
    });
    return c.json<CallResponse>({ type: 'call', call });
  });

  return api;
};
