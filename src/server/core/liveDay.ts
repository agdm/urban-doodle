// The sample day with the real parts laid over it: the day's questions from
// the NWS forecast, the viewer's calls, and the crowds.
//
// A real question's crowd is fully real: it starts at a % set from the
// forecast, moves with every call, and its trend line runs from the open
// through each stored snapshot to now. A question NWS couldn't build keeps its
// sample version and sample crowd, nudged by any real calls.
import type { QuestionResponse, TodayQuestion } from '../../shared/api.ts';
import type { CrowdPoint, CrowdSeries, Question } from '../../shared/types.ts';
import {
  getCalls,
  getCounts,
  getMarkers,
  getTrend,
  liveYesPct,
  subScope,
  type CrowdCounts,
  type CrowdScopeKey,
  type Viewer,
} from './calls.ts';
import { getQuestions, startingYesPct, type Forecaster } from './questions.ts';
import { sampleDay, type SampleDay } from './sampleDay.ts';
import type { Store } from './store.ts';

export type LiveDay = SampleDay & {
  // Each question's starting crowd %, which new calls are weighed against.
  baseYesPct: Record<string, number>;
};

const lastPct = (points: CrowdPoint[], fallback: number) =>
  points[points.length - 1]?.yesPct ?? fallback;

// Sets the latest point, which the trend's final dot shows, to the live %.
const withLatest = (points: CrowdPoint[], yesPct: number): CrowdPoint[] => {
  const last = points[points.length - 1];
  return last ? [...points.slice(0, -1), { ...last, yesPct }] : points;
};

const total = (counts: CrowdCounts) => counts.yes + counts.no;

export const liveDay = async (
  store: Store,
  forecast: Forecaster,
  viewer: Viewer,
  now: Date
): Promise<LiveDay> => {
  const day = sampleDay(now);
  const { date } = day.today;
  const sub = subScope(viewer.subreddit);
  const real = new Map(
    (await getQuestions(store, forecast, date)).map((q) => [q.id, q])
  );

  // One crowd scope for one question.
  const crowd = async (
    question: Question,
    scope: CrowdScopeKey,
    sample: CrowdSeries
  ): Promise<CrowdSeries> => {
    const counts = await getCounts(store, date, question.id, scope);
    if (!real.has(question.id)) {
      const base = lastPct(sample.points, 50);
      return {
        ...sample,
        points: withLatest(sample.points, liveYesPct(base, counts)),
        callCount: sample.callCount + total(counts),
      };
    }
    const base = startingYesPct(question);
    const snapshots = await getTrend(store, date, question.id, scope);
    return {
      scope: sample.scope,
      points: [
        { at: question.opensAt, yesPct: base },
        ...snapshots.filter((p) => {
          const at = Date.parse(p.at);
          return at >= Date.parse(question.opensAt) && at <= now.getTime();
        }),
        { at: now.toISOString(), yesPct: liveYesPct(base, counts) },
      ],
      callCount: total(counts),
    };
  };

  const baseYesPct: Record<string, number> = {};
  const details: QuestionResponse[] = await Promise.all(
    day.questions.map(async (detail) => {
      const question = real.get(detail.question.id) ?? detail.question;
      baseYesPct[question.id] = real.has(question.id)
        ? startingYesPct(question)
        : lastPct(detail.subreddit.points, detail.yesPct);
      const [subreddit, all] = await Promise.all([
        crowd(question, sub, detail.subreddit),
        crowd(question, 'all', detail.all),
      ]);
      return {
        ...detail,
        question,
        yesPct: lastPct(subreddit.points, detail.yesPct),
        subreddit,
        all,
        // A dot for each call in this subreddit; sample dots for a sample question.
        markers: real.has(question.id)
          ? await getMarkers(store, date, question.id, sub)
          : detail.markers,
      };
    })
  );

  const questions: TodayQuestion[] = day.today.questions.map((entry) => {
    const detail = details.find((d) => d.question.id === entry.question.id);
    return detail
      ? {
          question: detail.question,
          yesPct: detail.yesPct,
          trend: detail.subreddit.points,
        }
      : entry;
  });

  const calls = viewer.userId ? await getCalls(store, date, viewer.userId) : [];

  return {
    ...day,
    today: { ...day.today, calls, questions },
    questions: details,
    baseYesPct,
  };
};
