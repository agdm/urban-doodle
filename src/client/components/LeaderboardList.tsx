import './LeaderboardList.css';
import type { LeaderboardEntry } from '../../shared/api';
import { formatCount } from '../../shared/format';

export type LeaderboardListProps = {
  entries: LeaderboardEntry[];
  // The viewer's row when they're below the listed entries; shown after a gap.
  you?: LeaderboardEntry;
};

const Row = ({ entry }: { entry: LeaderboardEntry }) => (
  <li data-part="row" data-you={entry.you ? 'true' : undefined}>
    <span data-part="position">#{entry.position}</span>
    <span data-part="name">
      u/{entry.name}
      {entry.you ? <span data-part="you-tag"> (you)</span> : null}
    </span>
    <span data-part="points">{formatCount(entry.points)} pts</span>
  </li>
);

export const LeaderboardList = ({ entries, you }: LeaderboardListProps) => (
  <ol data-component="leaderboard-list">
    {entries.map((entry) => (
      <Row key={`${entry.position}-${entry.name}`} entry={entry} />
    ))}
    {you ? (
      <>
        <li data-part="gap" aria-hidden="true">
          ...
        </li>
        <Row entry={you} />
      </>
    ) : null}
  </ol>
);
