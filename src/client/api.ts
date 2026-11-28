import type {
  CallResponse,
  ErrorResponse,
  LeaderboardResponse,
  QuestionResponse,
  ResultsResponse,
  ShareResponse,
  SplashResponse,
  TodayResponse,
} from '../shared/api';
import type { Side } from '../shared/types';

const requestJson = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(path, init);
  if (!res.ok) throw new Error(`${path} responded ${res.status}`);
  const body: T = await res.json();
  return body;
};

export const fetchSplash = (): Promise<SplashResponse> =>
  requestJson<SplashResponse>('/api/splash');

export const fetchToday = (): Promise<TodayResponse> =>
  requestJson<TodayResponse>('/api/today');

export const fetchQuestion = (id: string): Promise<QuestionResponse> =>
  requestJson<QuestionResponse>(`/api/question/${encodeURIComponent(id)}`);

export const fetchResults = (): Promise<ResultsResponse> =>
  requestJson<ResultsResponse>('/api/results');

// An earlier game day's results (an old daily post's own day).
export const fetchResultsFor = (date: string): Promise<ResultsResponse> =>
  requestJson<ResultsResponse>(`/api/results?date=${encodeURIComponent(date)}`);

export const fetchLeaderboard = (): Promise<LeaderboardResponse> =>
  requestJson<LeaderboardResponse>('/api/leaderboard');

export type ShareResult =
  { ok: true } | { ok: false; alreadyShared: boolean; message: string };

// Posts the message as a comment on this post, as the player.
export const postShare = async (
  questionId: string,
  message: string
): Promise<ShareResult> => {
  try {
    const res = await fetch('/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId, message }),
    });
    const body: ShareResponse | ErrorResponse = await res.json();
    if (res.ok && body.type === 'share') return { ok: true };
    return {
      ok: false,
      alreadyShared: res.status === 409,
      message:
        body.type === 'error' ? body.message : "Couldn't post the comment",
    };
  } catch {
    return {
      ok: false,
      alreadyShared: false,
      message: "Couldn't post the comment",
    };
  }
};

export const postCall = (
  questionId: string,
  side: Side
): Promise<CallResponse> =>
  requestJson<CallResponse>('/api/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ questionId, side }),
  });
