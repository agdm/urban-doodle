// Each day's questions, built from the NWS forecast once and then frozen in the
// game store (stores.ts) so every player and subreddit sees the same lines until they settle.
//
// Key: questions:{date}  string  Question[] JSON
import { formatWeekday } from '../../shared/format.ts';
import { addDays, standardMidnight } from '../../shared/time.ts';
import type { City, Question, QuestionCategory } from '../../shared/types.ts';
import { gameDayTimes, type GameDayTimes } from './gameDay.ts';
import type { Store } from './store.ts';
import type { Forecast, ForecastPeriod } from './weather.ts';

export type Forecaster = (lat: number, lon: number) => Promise<Forecast>;

// A city the game can ask about, and the station that settles it.
export type CityStation = {
  // Stored on each question; settling looks the station up by it, so never
  // change an id once it has been played.
  city: City;
  // The NWS Daily Climate Report location that settles the question (CLI{site}).
  climateSite: string;
  // The forecast point: that report's weather station, so the line is
  // forecast for the place that settles it.
  lat: number;
  lon: number;
};

// The cities. Every one has a daily climate report; most report from the main
// airport, New York from Central Park.
export const CITIES: CityStation[] = [
  {
    city: { id: 'nyc', name: 'New York', timeZone: 'America/New_York' },
    climateSite: 'NYC', // Central Park
    lat: 40.78333,
    lon: -73.96667,
  },
  {
    city: { id: 'bos', name: 'Boston', timeZone: 'America/New_York' },
    climateSite: 'BOS', // Logan International
    lat: 42.36056,
    lon: -71.01056,
  },
  {
    city: { id: 'phl', name: 'Philadelphia', timeZone: 'America/New_York' },
    climateSite: 'PHL', // Philadelphia International
    lat: 39.87327,
    lon: -75.22678,
  },
  {
    city: { id: 'dc', name: 'Washington, DC', timeZone: 'America/New_York' },
    climateSite: 'DCA', // Reagan National
    lat: 38.84833,
    lon: -77.03417,
  },
  {
    city: { id: 'atl', name: 'Atlanta', timeZone: 'America/New_York' },
    climateSite: 'ATL', // Hartsfield-Jackson
    lat: 33.64028,
    lon: -84.42694,
  },
  {
    city: { id: 'mia', name: 'Miami', timeZone: 'America/New_York' },
    climateSite: 'MIA', // Miami International
    lat: 25.79056,
    lon: -80.31639,
  },
  {
    city: { id: 'det', name: 'Detroit', timeZone: 'America/Detroit' },
    climateSite: 'DTW', // Detroit Metropolitan Wayne County
    lat: 42.23139,
    lon: -83.33083,
  },
  {
    city: { id: 'chi', name: 'Chicago', timeZone: 'America/Chicago' },
    climateSite: 'ORD', // O'Hare
    lat: 41.97972,
    lon: -87.90444,
  },
  {
    city: { id: 'msp', name: 'Minneapolis', timeZone: 'America/Chicago' },
    climateSite: 'MSP', // Minneapolis-St. Paul International
    lat: 44.88306,
    lon: -93.22889,
  },
  {
    city: { id: 'dal', name: 'Dallas', timeZone: 'America/Chicago' },
    climateSite: 'DFW', // Dallas/Fort Worth International
    lat: 32.89743,
    lon: -97.02196,
  },
  {
    city: { id: 'hou', name: 'Houston', timeZone: 'America/Chicago' },
    climateSite: 'IAH', // Bush Intercontinental
    lat: 29.9844,
    lon: -95.36074,
  },
  {
    city: { id: 'nol', name: 'New Orleans', timeZone: 'America/Chicago' },
    climateSite: 'MSY', // Louis Armstrong International
    lat: 29.99278,
    lon: -90.25083,
  },
  {
    city: { id: 'den', name: 'Denver', timeZone: 'America/Denver' },
    climateSite: 'DEN', // Denver International
    lat: 39.84658,
    lon: -104.65622,
  },
  {
    city: { id: 'phx', name: 'Phoenix', timeZone: 'America/Phoenix' },
    climateSite: 'PHX', // Sky Harbor
    lat: 33.4278,
    lon: -112.00347,
  },
  {
    city: { id: 'lv', name: 'Las Vegas', timeZone: 'America/Los_Angeles' },
    climateSite: 'LAS', // Harry Reid International
    lat: 36.07188,
    lon: -115.1634,
  },
  {
    city: { id: 'la', name: 'Los Angeles', timeZone: 'America/Los_Angeles' },
    climateSite: 'LAX', // Los Angeles International
    lat: 33.93806,
    lon: -118.38889,
  },
  {
    city: { id: 'san', name: 'San Diego', timeZone: 'America/Los_Angeles' },
    climateSite: 'SAN', // San Diego International (Lindbergh Field)
    lat: 32.73361,
    lon: -117.18306,
  },
  {
    city: { id: 'sf', name: 'San Francisco', timeZone: 'America/Los_Angeles' },
    climateSite: 'SFO', // San Francisco International
    lat: 37.61961,
    lon: -122.36558,
  },
  {
    city: { id: 'pdx', name: 'Portland', timeZone: 'America/Los_Angeles' },
    climateSite: 'PDX', // Portland International
    lat: 45.59578,
    lon: -122.60917,
  },
  {
    city: { id: 'sea', name: 'Seattle', timeZone: 'America/Los_Angeles' },
    climateSite: 'SEA', // Seattle-Tacoma International
    lat: 47.44472,
    lon: -122.31361,
  },
];

export const cityStation = (cityId: string): CityStation | undefined =>
  CITIES.find((station) => station.city.id === cityId);

// The climate report location that settles a city's questions.
export const climateSiteFor = (cityId: string): string | undefined =>
  cityStation(cityId)?.climateSite;

// One of the day's questions: which city, and a category to show instead of
// the one picked from its question type.
export type Slot = {
  // Matches the sample question ids, so the sample crowds and trends still line up.
  id: string;
  station: CityStation;
  category?: QuestionCategory;
};

const slot = (id: string, cityId: string, category?: QuestionCategory) => {
  const station = cityStation(cityId);
  if (!station) throw new Error(`No city ${cityId}`);
  return { id, station, ...(category ? { category } : {}) };
};

// Today's three questions. The hometown is New York for testing (see
// HOMETOWN_SUB in shared/sampleData.ts).
export const DAY_SLOTS: Slot[] = [
  slot('q-nyc', 'nyc', 'hometown'),
  slot('q-sea', 'sea'),
  slot('q-san', 'san'),
];

// A city gets a rain question when the whole-day chance is in this range, so
// the call is a real one, and a high-temperature question otherwise (Phoenix
// at 0% or Seattle at 95% would be free points).
export const RAIN_RANGE = { min: 20, max: 80 };

const KEEP_SECONDS = 30 * 24 * 60 * 60;

const questionsKey = (date: string) => `questions:${date}`;

// NWS gives startTime in the city's own offset, so its first ten characters
// are the local date.
export const daytimePeriod = (
  periods: ForecastPeriod[],
  weatherDate: string
): ForecastPeriod | undefined =>
  periods.find((p) => p.isDaytime && p.startTime.slice(0, 10) === weatherDate);

const nightPeriod = (
  periods: ForecastPeriod[],
  startDate: string
): ForecastPeriod | undefined =>
  periods.find((p) => !p.isDaytime && p.startTime.slice(0, 10) === startDate);

// The chance of measurable rain at any time on the weather date, midnight to
// midnight, which is how rain settles. NWS splits the day across three blocks:
// the night before (6pm-6am, of which midnight-6am counts), the daytime
// (6am-6pm) and that night (6pm-6am, of which 6pm-midnight counts). Each night
// block counts at half its chance since only half of it falls on the date, and
// the day is wet if any block is. Treating the blocks as independent reads a
// little high, since wet blocks tend to come together; the crowd corrects it.
// A missing night block (the forecast has already moved past it) is skipped.
export const dayRainChance = (
  periods: ForecastPeriod[],
  weatherDate: string
): number | null => {
  const day = daytimePeriod(periods, weatherDate);
  if (!day) return null;
  const parts = [
    (day.precipitationChance ?? 0) / 100,
    (nightPeriod(periods, addDays(weatherDate, -1))?.precipitationChance ?? 0) /
      200,
    (nightPeriod(periods, weatherDate)?.precipitationChance ?? 0) / 200,
  ];
  const dry = parts.reduce((acc, p) => acc * (1 - p), 1);
  return Math.round((1 - dry) * 100);
};

const HOUR_MS = 3_600_000;

// The warmest hourly forecast in the climate day, which is the window that
// settles: midnight to midnight local standard time (1am to 1am during
// daylight saving). A cold front can make the warmest hour come before dawn,
// which the 6am-6pm daytime high misses. Null unless the hourly forecast
// covers all 24 hours in degrees F.
export const dayHigh = (
  hourly: ForecastPeriod[],
  weatherDate: string,
  timeZone: string
): number | null => {
  const start = Date.parse(standardMidnight(weatherDate, timeZone));
  const hours = hourly.filter((h) => {
    const at = Date.parse(h.startTime);
    return at >= start && at < start + 24 * HOUR_MS;
  });
  if (hours.length < 24 || hours.some((h) => h.temperatureUnit !== 'F')) {
    return null;
  }
  return Math.max(...hours.map((h) => h.temperature));
};

export const buildQuestion = (
  { id, station, category }: Slot,
  times: GameDayTimes,
  { periods, hourly }: Forecast
): Question | null => {
  const { city } = station;
  const period = daytimePeriod(periods, times.weatherDate);
  if (!period || period.temperatureUnit !== 'F') return null;
  const note = period.shortForecast.toLowerCase();
  const rainChance = dayRainChance(periods, times.weatherDate);
  const rain =
    rainChance !== null &&
    rainChance >= RAIN_RANGE.min &&
    rainChance <= RAIN_RANGE.max;
  const base = {
    id,
    city,
    category: category ?? (rain ? 'rain' : 'steady'),
    ...(note ? { note } : {}),
    ...times,
  };

  if (rain) {
    return {
      ...base,
      kind: 'yesNo',
      rule: {
        metric: 'precipitation',
        comparison: 'gte',
        value: 0.01,
        unit: 'in',
      },
      forecast: { value: rainChance, unit: '%' },
      prompt: 'Measurable rain tomorrow?',
      headline: `Will ${city.name} get measurable rain on ${formatWeekday(times.weatherDate)} (midnight to midnight)?`,
    };
  }

  // Half a degree under the whole-day forecast high, so there's never a push.
  // That's NWS's daytime high, raised when any hour of the climate day is
  // forecast warmer (a mild night before a front). Hourly values alone can
  // miss the afternoon peak, so they only ever raise the daytime high.
  const high = Math.max(
    period.temperature,
    dayHigh(hourly, times.weatherDate, city.timeZone) ?? period.temperature
  );
  const line = high - 0.5;
  return {
    ...base,
    kind: 'overUnder',
    rule: { metric: 'highTemp', comparison: 'gt', value: line, unit: 'F' },
    forecast: { value: high, unit: 'F' },
    prompt: `High over ${line}°F?`,
    headline: `Will ${city.name}'s high be over ${line}°F?`,
  };
};

// Where a question's crowd starts before anyone calls. Rain starts at the
// whole-day chance from dayRainChance. A high-temperature line sits half a degree under the forecast high,
// so Over starts a little ahead. Kept within 5-95 so neither side starts free.
export const startingYesPct = (question: Question): number => {
  const pct =
    question.forecast.unit === '%' ? Math.round(question.forecast.value) : 55;
  return Math.min(95, Math.max(5, pct));
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

// A light check on what we stored ourselves: an array of question-shaped objects.
const isQuestionList = (value: unknown): value is Question[] =>
  Array.isArray(value) &&
  value.every(
    (q) =>
      isRecord(q) &&
      typeof q.id === 'string' &&
      typeof q.headline === 'string' &&
      isRecord(q.city) &&
      isRecord(q.rule) &&
      isRecord(q.forecast)
  );

const parseQuestions = (raw: string | undefined): Question[] | null => {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isQuestionList(value) ? value : null;
  } catch {
    return null;
  }
};

// The day's stored questions, without building them: for settling and scoring
// a past day. Empty when that day was never built.
export const getStoredQuestions = async (
  store: Store,
  date: string
): Promise<Question[]> =>
  parseQuestions(await store.get(questionsKey(date))) ?? [];

// The day's questions: the stored set, or a fresh one built from NWS and stored
// for the day. Resolves to the questions it could build; when NWS fails for any
// city nothing is stored, so the next request tries again.
export const getQuestions = async (
  store: Store,
  forecast: Forecaster,
  date: string
): Promise<Question[]> => {
  const key = questionsKey(date);
  const stored = parseQuestions(await store.get(key));
  if (stored) return stored;

  const times = gameDayTimes(date);
  const built = await Promise.all(
    DAY_SLOTS.map(async (slot) => {
      const { city, lat, lon } = slot.station;
      try {
        return buildQuestion(slot, times, await forecast(lat, lon));
      } catch (err) {
        console.error(`Forecast for ${city.name} failed`, err);
        return null;
      }
    })
  );
  const questions = built.filter((q): q is Question => q !== null);
  if (questions.length < DAY_SLOTS.length) return questions;

  // Only the first request to finish stores its set; the rest read it back, so
  // a forecast update between two requests can't change the line.
  const expiration = new Date(Date.now() + KEEP_SECONDS * 1000);
  await store.set(key, JSON.stringify(questions), { nx: true, expiration });
  return parseQuestions(await store.get(key)) ?? questions;
};
