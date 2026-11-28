import './LeaderboardScreen.css';
import type { LeaderboardResponse } from '../../shared/api';
import { formatCount, formatScope, formatSeason } from '../../shared/format';
import { BackNav, LeaderboardList, SectionHeader } from '../components';

export type LeaderboardScreenProps = {
  board: LeaderboardResponse;
  onBack: () => void;
};

export const LeaderboardScreen = ({
  board,
  onBack,
}: LeaderboardScreenProps) => {
  const month = formatSeason(board.season);
  const players = `${formatCount(board.players)} ${board.players === 1 ? 'player' : 'players'}`;
  return (
    <main data-screen="leaderboard">
      <BackNav label="Today" onBack={onBack} />
      <SectionHeader
        title={`${formatScope(board.scope)} - ${month}`}
        aside={players}
      />
      {board.top.length > 0 ? (
        <div data-part="card">
          <LeaderboardList
            entries={board.top}
            {...(board.you ? { you: board.you } : {})}
          />
        </div>
      ) : (
        <p data-part="empty">
          No settled calls yet this month. Points land here two days after a
          game day, when its calls settle.
        </p>
      )}
      <p data-part="footnote">
        Season points reset on the 1st. Each day counts once its calls settle,
        at 7am Eastern two days later.
      </p>
    </main>
  );
};
