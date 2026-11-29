import './index.css';
import './splash.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, type MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { SplashQuestion, SplashResponse } from '../shared/api';
import {
  formatClockTime,
  formatCount,
  formatScope,
  formatShortDate,
  formatWeekday,
} from '../shared/format';
import { leaningSide, sideLabel, sidePct } from '../shared/scoring';
import { fetchSplash } from './api';
import { useRemote } from './hooks/useRemote';

// "62% Over", "53% Under", or "50/50" for an even crowd.
const Lean = ({ question }: { question: SplashQuestion }) => {
  const side = leaningSide(question.yesPct);
  if (!side) return <span data-part="lean">50/50</span>;
  return (
    <span data-part="lean" data-side={side}>
      {sidePct(question.yesPct, side)}% {sideLabel(question.kind, side)}
    </span>
  );
};

// Two crowd lines, like the ones on the question chart, stretched to fill the
// gap above the calls (the design's lines, cropped to their band).
const Lines = () => (
  <svg
    data-part="lines"
    viewBox="0 200 390 76"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <line
      x1="0"
      y1="250"
      x2="390"
      y2="250"
      stroke="var(--color-ink-line)"
      strokeDasharray="6 6"
      vectorEffect="non-scaling-stroke"
    />
    <polyline
      points="0,262 40,258 80,264 120,246 160,250 200,236 240,240 280,224 320,228 360,214 390,210"
      fill="none"
      stroke="var(--color-over)"
      strokeWidth="3"
      vectorEffect="non-scaling-stroke"
      strokeLinejoin="round"
      strokeLinecap="round"
      opacity="0.9"
    />
    <polyline
      points="0,242 40,246 80,240 120,252 160,248 200,258 240,254 280,262 320,258 360,266 390,268"
      fill="none"
      stroke="var(--color-under-bright)"
      strokeWidth="3"
      vectorEffect="non-scaling-stroke"
      strokeLinejoin="round"
      strokeLinecap="round"
      opacity="0.6"
    />
  </svg>
);

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const Meta = ({ splash }: { splash: SplashResponse }) => (
  <div data-part="meta">
    <span>
      {splash.playersToday > 0
        ? `${formatCount(splash.playersToday)} playing`
        : 'Be the first to call'}{' '}
      · locks at {formatClockTime(splash.closesAt, timeZone)}
    </span>
    {splash.rank ? (
      <span>
        You're #{splash.rank.position} in {formatScope(splash.rank.scope)}
      </span>
    ) : null}
  </div>
);

export const Splash = () => {
  const { remote, reload } = useRemote('splash', fetchSplash);
  const splash = remote.status === 'ready' ? remote.data : null;

  // Coming back from the game, refresh in place so the card shows the calls
  // just made.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [reload]);
  const total = splash?.questions.length ?? 0;
  const called =
    splash?.questions.filter((q) => q.yourSide !== undefined).length ?? 0;
  const past = splash?.pastPost;
  const open = (e: MouseEvent) => requestExpandedMode(e.nativeEvent, 'game');

  const eyebrow = past
    ? `Daily · ${formatShortDate(past.date)}`
    : splash
      ? `Daily · ${formatShortDate(splash.date)}`
      : 'Daily';
  const tagline = past
    ? `This was ${formatWeekday(past.date)}'s game. Today's is in today's post.`
    : "Call tomorrow's weather. Beat the crowd. Beat the forecast.";
  const action = past
    ? past.settled
      ? `See ${formatWeekday(past.date)}'s results`
      : `See ${formatWeekday(past.date)}'s game`
    : total > 0 && called === total
      ? 'View your calls'
      : called > 0
        ? `Finish your calls (${called} of ${total})`
        : 'Make your calls';

  return (
    <main data-screen="splash">
      <header data-part="header">
        <span data-part="eyebrow">{eyebrow}</span>
        <h1>Highball</h1>
        <p data-part="tagline">{tagline}</p>
      </header>
      <Lines />
      {past ? null : (
        <section data-part="calls" aria-label="Today's calls">
          <span data-part="calls-title">Today's calls</span>
          <ul>
            {splash
              ? splash.questions.map((q) => (
                  <li key={q.id} data-part="call-row">
                    <span>{q.label}</span>
                    <Lean question={q} />
                  </li>
                ))
              : remote.status === 'loading'
                ? [0, 1, 2].map((i) => (
                    <li key={i} data-part="call-row" data-loading="true" />
                  ))
                : null}
          </ul>
        </section>
      )}
      <footer data-part="footer">
        <button type="button" data-part="play" onClick={open}>
          {action}
        </button>
        {splash && !past ? <Meta splash={splash} /> : null}
      </footer>
    </main>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
