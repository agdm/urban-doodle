// A player's results for the latest settled game day (see resultsDate): their
// scored calls, the featured question's crowd while it was open, and how the
// player and the crowds did against the outcomes. The caller passes the season
// stats (core/season.ts).
import type { Outcome, ResultsResponse } from '../../shared/api.ts';
import { leaningSide, tallyDay } from '../../shared/scoring.ts';
import type {
  AccuracyEntry,
  CrowdSeries,
  PlayerStats,
  Question,
  Settlement,
} from '../../shared/types.ts';
import {
  getCalls,
  getCounts,
  getTrend,
  liveYesPct,
  subScope,
  type CrowdScopeKey,
  type Viewer,
} from './calls.ts';
import { gameDayTimes } from './gameDay.ts';
import {
  getDayQuestions,
  getStoredQuestions,
  startingYesPct,
} from './questions.ts';
import { getSettlements, resultsDate, scoreCalls } from './settle.ts';
import type { Store } from './store.ts';

// The crowd's % at lock: the start, moved by every call made.
const finalYesPct = async (
  store: Store,
  date: string,
  question: Question,
  scope: CrowdScopeKey
): Promise<number> =>
  liveYesPct(
    startingYesPct(question),
    await getCounts(store, date, question.id, scope)
  );

// A crowd is right when it leaned to the winning side at lock; an even crowd isn't.
const crowdAccuracy = async (
  store: Store,
  date: string,
  questions: Question[],
  settlements: Settlement[],
  scope: CrowdScopeKey,
  label: string
): Promise<AccuracyEntry> => {
  let correct = 0;
  let total = 0;
  for (const settlement of settlements) {
    const question = questions.find((q) => q.id === settlement.questionId);
    if (!question) continue;
    total += 1;
    const pct = await finalYesPct(store, date, question, scope);
    if (leaningSide(pct) === settlement.winningSide) correct += 1;
  }
  return { label, correct, total };
};

const crowdWhileOpen = async (
  store: Store,
  date: string,
  question: Question,
  scope: CrowdScopeKey
): Promise<CrowdSeries> => {
  const opens = Date.parse(question.opensAt);
  const closes = Date.parse(question.closesAt);
  const [snapshots, counts] = await Promise.all([
    getTrend(store, date, question.id, scope),
    getCounts(store, date, question.id, scope),
  ]);
  const base = startingYesPct(question);
  return {
    scope:
      scope === 'all'
        ? { kind: 'all' }
        : { kind: 'subreddit', name: scope.slice(2) },
    points: [
      { at: question.opensAt, yesPct: base },
      ...snapshots.filter((p) => {
        const at = Date.parse(p.at);
        return at >= opens && at < closes;
      }),
      { at: question.closesAt, yesPct: liveYesPct(base, counts) },
    ],
    callCount: counts.yes + counts.no,
  };
};

// A day's questions as one subreddit saw them: its shown ones first, in
// order (the hometown labeled as such), then every other city's question,
// which matters only for a call the player made in another subreddit.
const dayQuestions = async (
  store: Store,
  date: string,
  hometown: string | null
) => {
  const [shown, all] = await Promise.all([
    getDayQuestions(store, date, hometown),
    getStoredQuestions(store, date),
  ]);
  const ids = new Set(shown.map((q) => q.id));
  return { shown, ordered: [...shown, ...all.filter((q) => !ids.has(q.id))] };
};

// Just the player's scored calls for the latest settled day: Today's results
// banner. `hometown` is the subreddit's hometown that day (core/hometown.ts).
export const getScoredCalls = async (
  store: Store,
  viewer: Viewer,
  now: Date,
  hometown: string | null = null
) => {
  if (!viewer.userId) return [];
  const date = resultsDate(now);
  const [{ ordered }, settlements, calls] = await Promise.all([
    dayQuestions(store, date, hometown),
    getSettlements(store, date),
    getCalls(store, date, viewer.userId),
  ]);
  return scoreCalls(ordered, calls, settlements);
};

// Results for game day `date` (by default the latest settled one), as the
// subreddit saw it: crowd accuracy and outcomes cover its shown questions.
export const getResults = async (
  store: Store,
  viewer: Viewer,
  now: Date,
  stats: PlayerStats,
  date = resultsDate(now),
  hometown: string | null = null
): Promise<ResultsResponse> => {
  const sub = subScope(viewer.subreddit);
  const [{ shown: questions, ordered }, settlements, calls] = await Promise.all(
    [
      dayQuestions(store, date, hometown),
      getSettlements(store, date),
      viewer.userId
        ? getCalls(store, date, viewer.userId)
        : Promise.resolve([]),
    ]
  );
  const scored = scoreCalls(ordered, calls, settlements);
  const tally = tallyDay(scored);
  const featured = scored[0]?.question;
  const accuracy: AccuracyEntry[] = [
    { label: 'You', correct: tally.correct, total: tally.total },
    await crowdAccuracy(store, date, questions, settlements, sub, sub),
    await crowdAccuracy(
      store,
      date,
      questions,
      settlements,
      'all',
      'All Reddit'
    ),
  ];
  return {
    type: 'results',
    weatherDate: gameDayTimes(date).weatherDate,
    scored,
    ...(featured
      ? { featuredCrowd: await crowdWhileOpen(store, date, featured, sub) }
      : {}),
    stats,
    accuracy,
    outcomes: questions.flatMap((question): Outcome[] => {
      const settlement = settlements.find((x) => x.questionId === question.id);
      return settlement ? [{ question, settlement }] : [];
    }),
  };
};
