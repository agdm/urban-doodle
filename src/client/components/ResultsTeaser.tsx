import './ResultsTeaser.css';
import type { DayTally } from '../../shared/scoring';
import { SignedPoints } from './SignedPoints';

export type ResultsTeaserProps = {
  tally: DayTally;
  onOpen: () => void;
  // e.g. "Friday's results are in". Calls settle two days after their game
  // day, so the parent names the day rather than saying "yesterday".
  eyebrow: string;
};

export const ResultsTeaser = ({
  tally,
  onOpen,
  eyebrow,
}: ResultsTeaserProps) => (
  <button type="button" data-component="results-teaser" onClick={onOpen}>
    <span data-part="eyebrow">{eyebrow}</span>
    <span data-part="summary">
      <SignedPoints points={tally.points} /> pts - {tally.correct} of{' '}
      {tally.total} right
    </span>
    <span data-part="cta">See card</span>
  </button>
);
