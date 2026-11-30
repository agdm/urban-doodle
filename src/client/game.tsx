import './index.css';

import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { navigateToPost, showToast } from '@devvit/web/client';
import type { PastPost, TodayResponse } from '../shared/api';
import { formatQuestionShort } from '../shared/format';
import { priceFor, tallyDay } from '../shared/scoring';
import type { Call, Side } from '../shared/types';
import {
  fetchLeaderboard,
  fetchQuestion,
  fetchResults,
  fetchResultsFor,
  fetchToday,
  postCall,
  postShare,
} from './api';
import { useNow } from './hooks/useNow';
import { useRemote, type Remote } from './hooks/useRemote';
import { LeaderboardScreen } from './screens/LeaderboardScreen';
import { LockedScreen } from './screens/LockedScreen';
import {
  PastPostNotice,
  PastPostScreen,
  type LatestResults,
} from './screens/PastPostScreen';
import { QuestionScreen } from './screens/QuestionScreen';
import { ResultsScreen } from './screens/ResultsScreen';
import { TodayScreen } from './screens/TodayScreen';
import {
  buzz,
  installSoundUnlock,
  playSound,
  setSoundEnabled,
  useSoundEnabled,
} from './sound';

installSoundUnlock();

const StatusScreen = ({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) => (
  <main
    data-screen="status"
    className="flex min-h-screen flex-col items-center justify-center gap-3 p-4 text-sm text-muted"
  >
    <p>{message}</p>
    {onRetry ? (
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded-control px-4 font-semibold text-under"
      >
        Try again
      </button>
    ) : null}
  </main>
);

// The loading or error screen for a request that isn't ready yet.
const pending = <T,>(remote: Remote<T>, what: string, retry: () => void) =>
  remote.status === 'loading' ? (
    <StatusScreen message={`Loading ${what}...`} />
  ) : (
    <StatusScreen message={`Couldn't load ${what}.`} onRetry={retry} />
  );

type QuestionViewProps = {
  questionId: string;
  today: TodayResponse;
  onBack: () => void;
  onOpen: (questionId: string) => void;
  onCall: (questionId: string, side: Side, yesPct: number) => void;
  onShared: (questionId: string) => void;
};

const QuestionView = ({
  questionId,
  today,
  onBack,
  onOpen,
  onCall,
  onShared,
}: QuestionViewProps) => {
  const { remote, retry, reload } = useRemote(questionId, fetchQuestion);
  const call = today.calls.find((c) => c.questionId === questionId);

  // Once a call is made here (shown at once, then confirmed by the server),
  // reload the question so its count, crowd % and trend include the call.
  // Opening an already-called question doesn't count as a change.
  const callAt = call?.at;
  const seenCallAt = useRef(callAt);
  useEffect(() => {
    if (callAt === seenCallAt.current) return;
    seenCallAt.current = callAt;
    if (callAt) reload();
  }, [callAt, reload]);

  if (remote.status !== 'ready') return pending(remote, 'this question', retry);

  const detail = remote.data;
  const order = today.questions;
  const index = order.findIndex((q) => q.question.id === questionId);
  const position = { index, total: order.length };

  if (!call) {
    return (
      <QuestionScreen
        key={questionId}
        detail={detail}
        position={position}
        onBack={onBack}
        onCall={(side) => onCall(questionId, side, detail.yesPct)}
      />
    );
  }

  // The next question, in order and wrapping around, that has no call yet.
  const next = order
    .slice(index + 1)
    .concat(order.slice(0, index))
    .find((q) => !today.calls.some((c) => c.questionId === q.question.id));
  return (
    <LockedScreen
      key={questionId}
      detail={detail}
      call={call}
      position={position}
      nextLabel={
        next ? `Next: ${formatQuestionShort(next.question)}` : 'Back to Today'
      }
      onBack={onBack}
      onNext={() => (next ? onOpen(next.question.id) : onBack())}
      shared={today.shared.includes(questionId)}
      {...(today.avatarUrl ? { avatarUrl: today.avatarUrl } : {})}
      onShare={async (message) => {
        const result = await postShare(questionId, message);
        if (result.ok || result.alreadyShared) onShared(questionId);
        if (result.ok) {
          showToast('Comment posted');
          return true;
        }
        showToast(result.message);
        return result.alreadyShared;
      }}
    />
  );
};

const ResultsView = ({
  today,
  onToday,
}: {
  today: TodayResponse;
  onToday: () => void;
}) => {
  const { remote, retry } = useRemote('results', fetchResults);
  if (remote.status !== 'ready') return pending(remote, 'your results', retry);
  const settlesAt = today.questions[0]?.question.settlesAt;
  return (
    <ResultsScreen
      results={remote.data}
      {...(settlesAt ? { todaySettlesAt: settlesAt } : {})}
      onToday={onToday}
    />
  );
};

const isPostId = (id: string): id is `t3_${string}` => id.startsWith('t3_');

type PastPostViewProps = {
  pastPost: PastPost;
  now: string;
  onStay: () => void;
};

const goTodayFor = (pastPost: PastPost) => {
  const id = pastPost.todayPostId;
  return id && isPostId(id) ? () => navigateToPost(id) : undefined;
};

// A settled old post: its results when you played it, otherwise what happened.
const SettledPastPost = ({ pastPost, now, onStay }: PastPostViewProps) => {
  const { remote, retry } = useRemote(pastPost.date, fetchResultsFor);
  if (remote.status !== 'ready') return pending(remote, 'its results', retry);
  const results = remote.data;
  const goToday = goTodayFor(pastPost);
  if (results.scored.length === 0) {
    return (
      <PastPostScreen
        pastPost={pastPost}
        now={now}
        outcomes={results.outcomes}
        {...(goToday ? { onGoToday: goToday } : {})}
        onStay={onStay}
      />
    );
  }
  return (
    <ResultsScreen
      results={results}
      banner={
        <PastPostNotice
          pastPost={pastPost}
          onStay={onStay}
          hasTodayPost={goToday !== undefined}
        />
      }
      actionLabel={goToday ? "Go to today's game" : "Make today's calls"}
      onToday={goToday ?? onStay}
    />
  );
};

// An earlier day's post: the notice, your locked calls and the latest settled
// results until it settles, then its own results.
const PastPostView = ({
  pastPost,
  now,
  onStay,
  latestResults,
}: PastPostViewProps & { latestResults?: LatestResults }) => {
  if (pastPost.settled) {
    return <SettledPastPost pastPost={pastPost} now={now} onStay={onStay} />;
  }
  const goToday = goTodayFor(pastPost);
  return (
    <PastPostScreen
      pastPost={pastPost}
      now={now}
      {...(latestResults ? { latestResults } : {})}
      {...(goToday ? { onGoToday: goToday } : {})}
      onStay={onStay}
    />
  );
};

const LeaderboardView = ({ onBack }: { onBack: () => void }) => {
  const { remote, retry } = useRemote('leaderboard', fetchLeaderboard);
  if (remote.status !== 'ready')
    return pending(remote, 'the leaderboard', retry);
  return <LeaderboardScreen board={remote.data} onBack={onBack} />;
};

type View =
  | { screen: 'today' }
  | { screen: 'question'; questionId: string }
  | { screen: 'results' }
  | { screen: 'leaderboard' };

export const App = () => {
  const { remote, retry, reload } = useRemote('today', fetchToday);
  // Calls made since Today loaded. Each shows at once and is swapped for the
  // server's copy (which sets the price) when POST /api/call answers.
  const [localCalls, setLocalCalls] = useState<Call[]>([]);
  // Calls shared since Today loaded, so reopening them shows the comment posted.
  const [localShared, setLocalShared] = useState<string[]>([]);
  const [view, setView] = useState<View>({ screen: 'today' });
  // An earlier day's post opens on a notice until the player chooses to stay.
  const [stayHere, setStayHere] = useState(false);
  const now = useNow();
  const soundOn = useSoundEnabled();

  if (remote.status !== 'ready') return pending(remote, "today's calls", retry);

  const { pastPost, yesterday, resultsDate } = remote.data;
  if (pastPost && !stayHere) {
    // The latest settled game's results, when the viewer played it.
    const latestResults: LatestResults | undefined =
      yesterday.length > 0
        ? {
            date: resultsDate,
            tally: tallyDay(yesterday),
            onOpen: () => {
              setStayHere(true);
              setView({ screen: 'results' });
            },
          }
        : undefined;
    return (
      <PastPostView
        pastPost={pastPost}
        now={now}
        onStay={() => setStayHere(true)}
        {...(latestResults ? { latestResults } : {})}
      />
    );
  }

  const today = {
    ...remote.data,
    shared: [...remote.data.shared, ...localShared],
    calls: [
      ...remote.data.calls,
      ...localCalls.filter(
        (local) =>
          !remote.data.calls.some((c) => c.questionId === local.questionId)
      ),
    ],
  };

  const makeCall = (questionId: string, side: Side, yesPct: number) => {
    if (today.calls.some((c) => c.questionId === questionId)) return;
    const call: Call = {
      questionId,
      side,
      price: priceFor(yesPct, side),
      at: new Date().toISOString(),
    };
    setLocalCalls((prev) => [...prev, call]);
    playSound('lock');
    buzz();
    void postCall(questionId, side).then(
      (res) => {
        setLocalCalls((prev) =>
          prev.map((c) => (c.questionId === questionId ? res.call : c))
        );
        // Refresh Today in place so the card's crowd %, trend and the
        // players-today count include this call.
        reload();
      },
      () => {
        setLocalCalls((prev) =>
          prev.filter((c) => c.questionId !== questionId)
        );
        playSound('error');
        showToast("Couldn't save your call. Try again.");
      }
    );
  };

  const goToday = () => setView({ screen: 'today' });
  const openQuestion = (questionId: string) =>
    setView({ screen: 'question', questionId });

  if (view.screen === 'leaderboard') {
    return <LeaderboardView onBack={goToday} />;
  }

  if (view.screen === 'results') {
    return <ResultsView today={today} onToday={goToday} />;
  }

  if (view.screen === 'question') {
    return (
      <QuestionView
        key={view.questionId}
        questionId={view.questionId}
        today={today}
        onBack={goToday}
        onOpen={openQuestion}
        onCall={makeCall}
        onShared={(id) => setLocalShared((prev) => [...prev, id])}
      />
    );
  }

  return (
    <TodayScreen
      today={today}
      now={now}
      timeZone={Intl.DateTimeFormat().resolvedOptions().timeZone}
      onOpenQuestion={openQuestion}
      onCall={(questionId, side) => {
        const entry = today.questions.find((q) => q.question.id === questionId);
        if (entry) makeCall(questionId, side, entry.yesPct);
      }}
      onOpenResults={() => setView({ screen: 'results' })}
      onLeaderboard={() => setView({ screen: 'leaderboard' })}
      sound={{
        on: soundOn,
        onToggle: () => {
          setSoundEnabled(!soundOn);
          if (!soundOn) playSound('tap');
        },
      }}
    />
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
