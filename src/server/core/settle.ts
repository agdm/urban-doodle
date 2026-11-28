// Settling a game day's questions from the observed weather, and scoring a
// player's calls against the outcomes.
//
// Key: settlements:{date}  hash  questionId -> Settlement JSON (date is the game day)
import { resolveRule, scoreCall } from '../../shared/scoring.ts';
import { addDays, GAME_TIME_ZONE, localDate } from '../../shared/time.ts';
import type {
  Call,
  Measurement,
  Question,
  ScoredCall,
  Settlement,
} from '../../shared/types.ts';
import { isSide } from './calls.ts';
import { type ClimateSource, type DailyClimate } from './climate.ts';
import { gameDayTimes } from './gameDay.ts';
import { climateSiteFor, getStoredQuestions } from './questions.ts';
import type { Store } from './store.ts';

const KEEP_SECONDS = 60 * 24 * 60 * 60;

const settlementsKey = (date: string) => `settlements:${date}`;

// The observed value a question settles on, or null when the report lacks it.
export const observed = (
  question: Question,
  climate: DailyClimate
): Measurement | null => {
  switch (question.rule.metric) {
    case 'highTemp':
      return climate.maxTemp === null
        ? null
        : { value: climate.maxTemp, unit: 'F' };
    case 'precipitation':
      return climate.precipitation === null
        ? null
        : { value: climate.precipitation, unit: 'in' };
    case 'lowTemp':
      return null;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const parseSettlement = (raw: string): Settlement | null => {
  try {
    const value: unknown = JSON.parse(raw);
    if (
      isRecord(value) &&
      typeof value.questionId === 'string' &&
      isSide(value.winningSide) &&
      typeof value.settledAt === 'string' &&
      isRecord(value.actual) &&
      typeof value.actual.value === 'number'
    ) {
      const { unit } = value.actual;
      if (unit !== 'F' && unit !== 'in' && unit !== '%') return null;
      return {
        questionId: value.questionId,
        actual: { value: value.actual.value, unit },
        winningSide: value.winningSide,
        settledAt: value.settledAt,
      };
    }
  } catch {
    // Fall through.
  }
  return null;
};

export const getSettlements = async (
  store: Store,
  date: string
): Promise<Settlement[]> =>
  Object.values(await store.hGetAll(settlementsKey(date)))
    .map(parseSettlement)
    .filter((s): s is Settlement => s !== null);

export type SettleResult = {
  date: string;
  settled: string[];
  waiting: string[];
};

// Settles each of game day `date`'s stored questions that isn't settled yet,
// once its settle time has passed. A question whose report isn't out yet (or
// fails to load) waits for the next run. Safe to run any number of times.
export const settleDay = async (
  store: Store,
  climate: ClimateSource,
  date: string,
  now: Date
): Promise<SettleResult> => {
  const result: SettleResult = { date, settled: [], waiting: [] };
  if (now.getTime() < Date.parse(gameDayTimes(date).settlesAt)) return result;
  const done = new Set(
    (await getSettlements(store, date)).map((s) => s.questionId)
  );
  const open = (await getStoredQuestions(store, date)).filter(
    (q) => !done.has(q.id)
  );
  for (const question of open) {
    const site = climateSiteFor(question.city.id);
    let actual: Measurement | null = null;
    try {
      const report = site ? await climate(site, question.weatherDate) : null;
      actual = report ? observed(question, report) : null;
    } catch (err) {
      console.error(`Climate report for ${question.city.name} failed`, err);
    }
    if (!actual) {
      result.waiting.push(question.id);
      continue;
    }
    const settlement: Settlement = {
      questionId: question.id,
      actual,
      winningSide: resolveRule(question.rule, actual.value),
      settledAt: now.toISOString(),
    };
    await store.hSet(settlementsKey(date), {
      [question.id]: JSON.stringify(settlement),
    });
    result.settled.push(question.id);
  }
  if (result.settled.length > 0) {
    await store.expire(settlementsKey(date), KEEP_SECONDS);
  }
  return result;
};

// The game day whose results players see now: the latest one whose settle
// time (7am Eastern, two days after the game day) has passed.
export const resultsDate = (now: Date): string => {
  const twoAgo = addDays(localDate(now, GAME_TIME_ZONE), -2);
  return now.getTime() >= Date.parse(gameDayTimes(twoAgo).settlesAt)
    ? twoAgo
    : addDays(twoAgo, -1);
};

// The player's settled calls, in question order (the hometown question first).
export const scoreCalls = (
  questions: Question[],
  calls: Call[],
  settlements: Settlement[]
): ScoredCall[] =>
  questions.flatMap((question) => {
    const call = calls.find((c) => c.questionId === question.id);
    const settlement = settlements.find((s) => s.questionId === question.id);
    return call && settlement
      ? [
          {
            question,
            call,
            settlement,
            points: scoreCall(call, settlement.winningSide),
          },
        ]
      : [];
  });
