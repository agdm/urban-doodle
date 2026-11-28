import { addDays, GAME_TIME_ZONE, zonedTime } from '../../shared/time.ts';

export type GameDayTimes = {
  weatherDate: string;
  opensAt: string;
  closesAt: string;
  settlesAt: string;
};

// Calls made on game day `date` are about the next day's weather. They open at
// midnight Eastern, lock at the next midnight, and settle at 7am Eastern the
// day after the weather.
export const gameDayTimes = (date: string): GameDayTimes => {
  const weatherDate = addDays(date, 1);
  return {
    weatherDate,
    opensAt: zonedTime(date, 0, GAME_TIME_ZONE),
    closesAt: zonedTime(weatherDate, 0, GAME_TIME_ZONE),
    settlesAt: zonedTime(addDays(weatherDate, 1), 7, GAME_TIME_ZONE),
  };
};
