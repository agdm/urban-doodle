import type {
  AccuracyEntry,
  Call,
  CallMarker,
  CrowdPoint,
  CrowdScope,
  CrowdSeries,
  PlayerStats,
  Question,
  Rank,
  ScoredCall,
  Settlement,
  Side,
} from './types.ts';

export type ErrorResponse = {
  type: 'error';
  message: string;
};

export type TodayQuestion = {
  question: Question;
  yesPct: number;
  trend: CrowdPoint[];
};

export type TodayResponse = {
  type: 'today';
  // Game day and the day the calls are about, both YYYY-MM-DD.
  date: string;
  weatherDate: string;
  closesAt: string;
  questions: TodayQuestion[];
  calls: Call[];
  // Question ids of today's calls the viewer has shared as comments.
  shared: string[];
  stats: PlayerStats;
  yesterday: ScoredCall[];
  // The game day `yesterday` belongs to (the latest settled one), YYYY-MM-DD.
  // Calls settle two days after their game day, so this is usually two days ago.
  resultsDate: string;
  playersToday: number;
  // The viewer's snoovatar image, for their marker on the crowd chart.
  avatarUrl?: string;
  subRank?: Rank;
  // Set when this post was made for an earlier game day (a dated daily post
  // opened after midnight Eastern). The rest of the response is still today's.
  pastPost?: PastPost;
};

export type PastPost = {
  // The post's own game day and the day its calls were about, YYYY-MM-DD.
  date: string;
  weatherDate: string;
  // When its calls settle, and whether that's passed; once it has, its results
  // come from GET /api/results?date={date}.
  settlesAt: string;
  settled: boolean;
  // Today's daily post in this subreddit, once the daily job has made it.
  todayPostId?: string;
  // The viewer's locked calls in that game, while it waits to settle
  // (GET /api/today only; the splash leaves it out).
  calls?: PastPostCall[];
};

export type PastPostCall = {
  question: Question;
  call: Call;
};

// POST /api/call. The server sets the price from the live crowd.
export type CallRequest = {
  questionId: string;
  side: Side;
};

// POST /api/share: posts the player's message about their call as a comment
// on the post, as them. One share per call.
export type ShareRequest = {
  questionId: string;
  message: string;
};

export type ShareResponse = {
  type: 'share';
  commentId: string;
};

export const SHARE_MAX_LENGTH = 500;

// The stored call: the new one, or the one already made on that question.
export type CallResponse = {
  type: 'call';
  call: Call;
};

export type QuestionResponse = {
  type: 'question';
  question: Question;
  // The subreddit crowd's current yes %, which sets the call prices.
  yesPct: number;
  subreddit: CrowdSeries;
  all: CrowdSeries;
  markers: CallMarker[];
};

export type ResultsResponse = {
  type: 'results';
  // The viewer's snoovatar image, for their marker on the crowd chart.
  avatarUrl?: string;
  // The day the settled calls were about, YYYY-MM-DD.
  weatherDate: string;
  // The first entry is the featured call (your hometown question when you made one).
  scored: ScoredCall[];
  // The subreddit crowd for the featured call's question, while it was open.
  featuredCrowd?: CrowdSeries;
  stats: PlayerStats;
  // You, your subreddit's crowd and all of Reddit, scored against the outcomes.
  accuracy: AccuracyEntry[];
  // The subreddit crowd that got the most questions right.
  sharpest?: { scope: CrowdScope; correct: number; total: number };
  // Every settled question of the day, called or not.
  outcomes: Outcome[];
};

export type Outcome = {
  question: Question;
  settlement: Settlement;
};

// GET /api/leaderboard: this month's season board for the viewer's subreddit.
export type LeaderboardEntry = {
  position: number;
  // Reddit username, without the u/.
  name: string;
  points: number;
  you: boolean;
};

export type LeaderboardResponse = {
  type: 'leaderboard';
  // The season, YYYY-MM.
  season: string;
  scope: CrowdScope;
  // Everyone on the board.
  players: number;
  top: LeaderboardEntry[];
  // The viewer's row when they're on the board but outside `top`.
  you?: LeaderboardEntry;
};

// GET /api/splash: the little that the inline view in the feed shows, so it
// loads fast for everyone scrolling past.
export type SplashQuestion = {
  id: string;
  // "New York high over 54.5°F?", "Rain in Seattle?"
  label: string;
  kind: Question['kind'];
  yesPct: number;
  // The viewer's side, once they've called it.
  yourSide?: Side;
};

export type SplashResponse = {
  type: 'splash';
  // Game day and the day its calls are about, YYYY-MM-DD.
  date: string;
  weatherDate: string;
  closesAt: string;
  questions: SplashQuestion[];
  playersToday: number;
  // The viewer's place on their subreddit's board this month, when they have one.
  rank?: Rank;
  // Set when this post was made for an earlier game day.
  pastPost?: PastPost;
};
