import type { Outcome, PastPost } from '../../shared/api';
import {
  formatLine,
  formatMeasurement,
  formatSettles,
  formatShortDate,
  formatWeekday,
} from '../../shared/format';
import { sideLabel } from '../../shared/scoring';
import { PrimaryAction } from '../components';

// The heading every past post shows: whose game this was, and that it's over.
export const PastPostNotice = ({
  pastPost,
  onStay,
  hasTodayPost,
}: {
  pastPost: PastPost;
  onStay: () => void;
  hasTodayPost: boolean;
}) => (
  <div data-part="past-post-notice" className="flex flex-col gap-2 p-4">
    <p className="text-sm text-muted">
      {formatShortDate(pastPost.date)} - calls on{' '}
      {formatWeekday(pastPost.weatherDate)}'s weather
    </p>
    <h1 className="text-2xl font-semibold">
      This was {formatWeekday(pastPost.date)}'s game
    </h1>
    <p className="text-sm text-muted">
      {pastPost.settled
        ? 'Its calls have settled.'
        : `Its calls are locked and settle ${formatSettles(pastPost.settlesAt)}.`}{' '}
      {hasTodayPost
        ? "Today's questions are in today's post."
        : "Today's post isn't up yet, but you can make today's calls here."}
    </p>
    {hasTodayPost ? (
      <button
        type="button"
        onClick={onStay}
        className="min-h-11 self-start rounded-control text-sm font-semibold text-under"
      >
        Make today's calls here
      </button>
    ) : null}
  </div>
);

// "New York: hit 52°F - Under 54.5°F won", "Seattle: 0.42 in of rain - Yes won".
const outcomeLine = ({ question, settlement }: Outcome): string => {
  const winner = sideLabel(question.kind, settlement.winningSide);
  const { city } = question;
  if (question.kind === 'overUnder') {
    return `${city.name}: hit ${formatMeasurement(settlement.actual)} - ${winner} ${formatLine(question.rule)} won`;
  }
  const rain =
    settlement.actual.value > 0
      ? `${formatMeasurement(settlement.actual)} of rain`
      : 'no measurable rain';
  return `${city.name}: ${rain} - ${winner} won`;
};

export type PastPostScreenProps = {
  pastPost: PastPost;
  // Once the day has settled: what happened, for a player with no calls in it.
  outcomes?: Outcome[];
  // Opens today's post; only offered once the daily job has made it.
  onGoToday?: () => void;
  // Plays today's calls in this post instead.
  onStay: () => void;
};

// Shown when an earlier day's post is opened and there are no results of
// yours to show: before it settles, or when you made no calls in it.
export const PastPostScreen = ({
  pastPost,
  outcomes,
  onGoToday,
  onStay,
}: PastPostScreenProps) => (
  <main
    data-screen="past-post"
    className="flex min-h-screen flex-col justify-center gap-4"
  >
    <PastPostNotice
      pastPost={pastPost}
      onStay={onStay}
      hasTodayPost={onGoToday !== undefined}
    />
    {outcomes && outcomes.length > 0 ? (
      <section className="flex flex-col gap-1 px-4 text-sm">
        <h2 className="font-semibold">What happened</h2>
        <ul className="flex flex-col gap-1 text-muted">
          {outcomes.map((o) => (
            <li key={o.question.id}>{outcomeLine(o)}</li>
          ))}
        </ul>
        <p className="text-muted">You didn't make any calls in this game.</p>
      </section>
    ) : null}
    {onGoToday ? (
      <PrimaryAction label="Go to today's game" onClick={onGoToday} />
    ) : (
      <PrimaryAction label="Make today's calls" onClick={onStay} />
    )}
  </main>
);
