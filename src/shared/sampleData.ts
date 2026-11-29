// Sample data from the design canvas. The server falls back to it for a
// question NWS couldn't build, and for other players' call dots on the chart.
import type { QuestionResponse, ResultsResponse, TodayResponse } from './api.ts';
import type {
  AccuracyEntry,
  Call,
  CallMarker,
  City,
  CrowdPoint,
  PlayerStats,
  Question,
  ScoredCall,
} from './types.ts';

const series = (start: string, stepMinutes: number, values: number[]): CrowdPoint[] =>
  values.map((yesPct, i) => ({
    at: new Date(Date.parse(start) + i * stepMinutes * 60_000).toISOString(),
    yesPct,
  }));

// 6:48pm in New York (UTC-5).
export const NOW = '2026-11-13T23:48:00Z';
export const CHART_RANGE = { start: '2026-11-13T14:00:00Z', end: '2026-11-13T23:48:00Z' };

// The hometown question's city and subreddit: set to where you're testing from.
const hometown: City = { id: 'nyc', name: 'New York', timeZone: 'America/New_York' };
export const HOMETOWN_SUB = 'nyc';
const seattle: City = { id: 'sea', name: 'Seattle', timeZone: 'America/Los_Angeles' };
const sanDiego: City = { id: 'san', name: 'San Diego', timeZone: 'America/Los_Angeles' };

const times = {
  opensAt: '2026-11-13T14:00:00Z',
  closesAt: '2026-11-14T07:00:00Z',
  settlesAt: '2026-11-15T12:00:00Z',
};

export const hometownQuestion: Question = {
  id: 'q-nyc',
  weatherDate: '2026-11-14',
  city: hometown,
  kind: 'overUnder',
  category: 'hometown',
  rule: { metric: 'highTemp', comparison: 'gt', value: 52.5, unit: 'F' },
  forecast: { value: 53, unit: 'F' },
  prompt: 'High over 52.5°F?',
  headline: "Will the high in New York be over 52.5°F?",
  note: 'a cold front arrives late afternoon',
  ...times,
};

export const seattleQuestion: Question = {
  id: 'q-sea',
  weatherDate: '2026-11-14',
  city: seattle,
  kind: 'yesNo',
  category: 'rain',
  rule: { metric: 'precipitation', comparison: 'gte', value: 0.01, unit: 'in' },
  forecast: { value: 70, unit: '%' },
  prompt: 'Measurable rain tomorrow?',
  headline: 'Will Seattle get measurable rain on Saturday?',
  ...times,
};

export const sanDiegoQuestion: Question = {
  id: 'q-san',
  weatherDate: '2026-11-14',
  city: sanDiego,
  kind: 'overUnder',
  category: 'steady',
  rule: { metric: 'highTemp', comparison: 'gt', value: 67.5, unit: 'F' },
  forecast: { value: 68, unit: 'F' },
  prompt: 'High over 67.5°F?',
  headline: "Will the high in San Diego be over 67.5°F?",
  ...times,
};

export const questions = [hometownQuestion, seattleQuestion, sanDiegoQuestion];

const step = 73;

export const crowdByQuestion: Record<string, { yesPct: number; trend: CrowdPoint[] }> = {
  'q-nyc': { yesPct: 62, trend: series(CHART_RANGE.start, step, [50, 52, 55, 51, 58, 60, 57, 61, 62]) },
  'q-sea': { yesPct: 71, trend: series(CHART_RANGE.start, step, [50, 58, 63, 65, 69, 67, 71, 70, 71]) },
  'q-san': { yesPct: 47, trend: series(CHART_RANGE.start, step, [50, 48, 44, 50, 46, 48, 42, 46, 47]) },
};

export const hometownSeries = crowdByQuestion['q-nyc']?.trend ?? [];
export const allRedditSeries = series(CHART_RANGE.start, step, [50, 51, 53, 52, 53, 55, 54, 54, 54]);

export const hometownMarkers: CallMarker[] = [
  { at: '2026-11-13T15:00:00Z', side: 'yes', yesPct: 51 },
  { at: '2026-11-13T16:00:00Z', side: 'no', yesPct: 54 },
  { at: '2026-11-13T17:00:00Z', side: 'yes', yesPct: 54 },
  { at: '2026-11-13T18:10:00Z', side: 'no', yesPct: 55 },
  { at: '2026-11-13T19:10:00Z', side: 'yes', yesPct: 58 },
  { at: '2026-11-13T20:30:00Z', side: 'yes', yesPct: 58 },
  { at: '2026-11-13T21:30:00Z', side: 'no', yesPct: 58 },
  { at: '2026-11-13T22:50:00Z', side: 'yes', yesPct: 61 },
];

export const timeTicks = [
  { at: '2026-11-13T14:00:00Z', label: '7a' },
  { at: '2026-11-13T17:00:00Z', label: '10a' },
  { at: '2026-11-13T20:00:00Z', label: '1p' },
  { at: '2026-11-13T23:00:00Z', label: '4p' },
];

export const playerStats: PlayerStats = {
  seasonPoints: 1240,
  allTimePoints: 3815,
  streakDays: 5,
  rank: { position: 14, scope: { kind: 'subreddit', name: HOMETOWN_SUB } },
};

export const hometownCall: Call = { questionId: 'q-nyc', side: 'no', price: 38, at: NOW };

export const yesterdayResults: ScoredCall[] = [
  {
    question: hometownQuestion,
    call: { questionId: 'q-nyc', side: 'no', price: 38, at: '2026-11-12T20:00:00Z' },
    settlement: { questionId: 'q-nyc', actual: { value: 50, unit: 'F' }, winningSide: 'no', settledAt: '2026-11-13T12:00:00Z' },
    points: 67,
  },
  {
    question: seattleQuestion,
    call: { questionId: 'q-sea', side: 'yes', price: 71, at: '2026-11-12T20:00:00Z' },
    settlement: { questionId: 'q-sea', actual: { value: 0.31, unit: 'in' }, winningSide: 'yes', settledAt: '2026-11-13T12:00:00Z' },
    points: 34,
  },
  {
    question: sanDiegoQuestion,
    call: { questionId: 'q-san', side: 'yes', price: 47, at: '2026-11-12T20:00:00Z' },
    settlement: { questionId: 'q-san', actual: { value: 66, unit: 'F' }, winningSide: 'no', settledAt: '2026-11-13T12:00:00Z' },
    points: -42,
  },
];

export const accuracy: AccuracyEntry[] = [
  { label: 'You', correct: 2, total: 3 },
  { label: `r/${HOMETOWN_SUB}`, correct: 1, total: 3 },
  { label: 'All Reddit', correct: 2, total: 3 },
];

export const todaySample: TodayResponse = {
  type: 'today',
  date: '2026-11-13',
  weatherDate: '2026-11-14',
  closesAt: hometownQuestion.closesAt,
  questions: questions.map((question) => ({
    question,
    yesPct: crowdByQuestion[question.id]?.yesPct ?? 50,
    trend: crowdByQuestion[question.id]?.trend ?? [],
  })),
  calls: [],
  shared: [],
  stats: playerStats,
  yesterday: yesterdayResults,
  resultsDate: '2026-11-11',
  playersToday: 2184,
  subRank: { position: 3, of: 41, scope: { kind: 'subreddit', name: HOMETOWN_SUB } },
};

const callCounts: Record<string, number> = { 'q-nyc': 418, 'q-sea': 296, 'q-san': 133 };

export const questionSamples: QuestionResponse[] = questions.map((question) => {
  const crowd = crowdByQuestion[question.id];
  return {
    type: 'question',
    question,
    yesPct: crowd?.yesPct ?? 50,
    subreddit: {
      scope: {
        kind: 'subreddit',
        name: question.id === hometownQuestion.id ? HOMETOWN_SUB : question.city.name.replace(/\s/g, ''),
      },
      points: crowd?.trend ?? [],
      callCount: callCounts[question.id] ?? 0,
    },
    all: { scope: { kind: 'all' }, points: allRedditSeries, callCount: 2184 },
    markers: question.id === hometownQuestion.id ? hometownMarkers : [],
  };
});

export const resultsSample: ResultsResponse = {
  type: 'results',
  weatherDate: '2026-11-12',
  scored: yesterdayResults,
  featuredCrowd: {
    scope: { kind: 'subreddit', name: HOMETOWN_SUB },
    points: series('2026-11-12T14:00:00Z', step, [50, 54, 56, 54, 59, 60, 58, 62, 64]),
    callCount: 402,
  },
  stats: { ...playerStats, streakDays: 6 },
  accuracy,
  sharpest: { scope: { kind: 'subreddit', name: 'Seattle' }, correct: 3, total: 3 },
  outcomes: yesterdayResults.map(({ question, settlement }) => ({ question, settlement })),
};
