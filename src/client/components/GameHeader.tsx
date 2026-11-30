import './GameHeader.css';
import type { PlayerStats } from '../../shared/types';
import { PointsTotal } from './PointsTotal';
import { StreakBadge } from './StreakBadge';

export type GameHeaderProps = {
  title: string;
  subtitle: string;
  stats: PlayerStats;
  // Shows a speaker button that mutes or unmutes the game's sounds.
  sound?: { on: boolean; onToggle: () => void };
};

export const GameHeader = ({
  title,
  subtitle,
  stats,
  sound,
}: GameHeaderProps) => (
  <header data-component="game-header">
    <div data-part="titles">
      <h1>
        {title}
        {sound ? (
          <button
            type="button"
            data-part="sound"
            data-on={sound.on}
            aria-pressed={sound.on}
            aria-label={sound.on ? 'Mute sounds' : 'Turn on sounds'}
            onClick={sound.onToggle}
          />
        ) : null}
      </h1>
      <p>{subtitle}</p>
    </div>
    <div data-part="stats">
      <PointsTotal points={stats.seasonPoints} />
      <StreakBadge days={stats.streakDays} />
    </div>
  </header>
);
