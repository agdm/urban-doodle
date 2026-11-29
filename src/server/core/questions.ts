// Each day's questions, built from the NWS forecast once and then frozen in the
// game store (stores.ts) so every player and subreddit sees the same lines
// until they settle. Every city gets a question; a ranked lineup picks which
// ones the day shows.
//
// Keys:
//   questions:{date}:cities  hash    question id -> Question JSON, one per city
//   lineup:{date}            string  question ids JSON, ranked; the first
//                                    DAY_SIZE are the day's shared questions
//   questions:{date}         string  Question[] JSON: the day's set before
//                                    there were 20 cities; still read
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

// How many questions a day shows.
export const DAY_SIZE = 3;

// A city's question id. Stable across days, so New York is still q-nyc, as
// in the sample data.
export const questionIdFor = (cityId: string) => `q-${cityId}`;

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
  { city }: CityStation,
  times: GameDayTimes,
  { periods, hourly }: Forecast
): Question | null => {
  const period = daytimePeriod(periods, times.weatherDate);
  if (!period || period.temperatureUnit !== 'F') return null;
  const note = period.shortForecast.toLowerCase();
  const rainChance = dayRainChance(periods, times.weatherDate);
  const rain =
    rainChance !== null &&
    rainChance >= RAIN_RANGE.min &&
    rainChance <= RAIN_RANGE.max;
  const category: QuestionCategory = rain ? 'rain' : 'steady';
  const base = {
    id: questionIdFor(city.id),
    city,
    category,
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
    headline: `Will the high in ${city.name} be over ${line}°F?`,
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

const parseQuestion = (raw: string): Question | null =>
  parseQuestions(`[${raw}]`)?.[0] ?? null;

const parseIds = (raw: string | undefined): string[] | null => {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) &&
      value.every((id): id is string => typeof id === 'string')
      ? value
      : null;
  } catch {
    return null;
  }
};

const citiesKey = (date: string) => `questions:${date}:cities`;
const lineupKey = (date: string) => `lineup:${date}`;

// Every city question built for the day, by id.
const getBuilt = async (
  store: Store,
  date: string
): Promise<Map<string, Question>> => {
  const raw = await store.hGetAll(citiesKey(date));
  const built = new Map<string, Question>();
  for (const value of Object.values(raw)) {
    const question = parseQuestion(value);
    if (question) built.set(question.id, question);
  }
  return built;
};

// The day's questions from before there were 20 cities, if it has them.
const getLegacyDay = async (store: Store, date: string) =>
  parseQuestions(await store.get(questionsKey(date)));

// Every question of the day, shown or not, in the order the day ranked them
// (shown ones first): for settling and scoring a past day. Empty when that
// day was never built.
export const getStoredQuestions = async (
  store: Store,
  date: string
): Promise<Question[]> => {
  const legacy = await getLegacyDay(store, date);
  if (legacy) return legacy;
  const built = await getBuilt(store, date);
  const lineup = parseIds(await store.get(lineupKey(date))) ?? [];
  const rank = (q: Question) => {
    const i = lineup.indexOf(q.id);
    return i < 0 ? lineup.length : i;
  };
  return [...built.values()].sort((a, b) => rank(a) - rank(b));
};

// Builds and freezes the question of each city not built yet. A city whose
// forecast fails (or has no daytime block for the date) is left for the next
// try. Resolves to every question built so far.
export const buildMissing = async (
  store: Store,
  forecast: Forecaster,
  date: string,
  cities: CityStation[] = CITIES
): Promise<Map<string, Question>> => {
  const built = await getBuilt(store, date);
  const missing = cities.filter((c) => !built.has(questionIdFor(c.city.id)));
  if (missing.length === 0) return built;
  const times = gameDayTimes(date);
  const fresh = await Promise.all(
    missing.map(async (station) => {
      try {
        const forecastFor = await forecast(station.lat, station.lon);
        return buildQuestion(station, times, forecastFor);
      } catch (err) {
        console.error(`Forecast for ${station.city.name} failed`, err);
        return null;
      }
    })
  );
  // hSetNX: the first request to build a city keeps its line, so a forecast
  // update between two requests can't change it.
  let added = false;
  for (const question of fresh) {
    if (!question) continue;
    const set = await store.hSetNX(
      citiesKey(date),
      question.id,
      JSON.stringify(question)
    );
    added = added || set > 0;
  }
  if (added) await store.expire(citiesKey(date), KEEP_SECONDS);
  return getBuilt(store, date);
};

// A number in [0, 1) from a string, the same every time: a fair, repeatable
// tiebreak that changes from day to day.
const unitHash = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 2 ** 32;
};

// A question's UTC offset at its lock, e.g. "GMT-5": Detroit and New York
// have different zone names but the same clock.
const clockOf = (q: Question): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: q.city.timeZone,
    timeZoneName: 'shortOffset',
  })
    .formatToParts(new Date(q.closesAt))
    .find((part) => part.type === 'timeZoneName')?.value ?? q.city.timeZone;

// Orders two keys element by element.
const compareKeys = (a: number[], b: number[]): number => {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

// Ranks the day's questions; the first DAY_SIZE are shown. Greedy, so each
// pick sees the ones before it. In order of preference:
//   1. at most one rain question until the high ones run out, for a mix
//   2. a city that wasn't shown in the last two days
//   3. a time zone (UTC offset) not picked yet, to spread the map
//   4. rain first, the one closest to 50% (the closest call); high lines are
//      all near a coin flip by design, so among them it's a daily shuffle
export const rankQuestions = (
  questions: Question[],
  date: string,
  recent: Set<string>
): string[] => {
  const left = [...questions];
  const picked: Question[] = [];
  const isRain = (q: Question) => q.kind === 'yesNo';
  while (left.length > 0) {
    const rainPicked = picked.some(isRain);
    const zones = new Set(picked.map(clockOf));
    const key = (q: Question): number[] => [
      rainPicked && isRain(q) ? 1 : 0,
      recent.has(q.id) ? 1 : 0,
      zones.has(clockOf(q)) ? 1 : 0,
      isRain(q) ? 0 : 1,
      isRain(q) ? Math.abs(q.forecast.value - 50) : unitHash(`${date}:${q.id}`),
    ];
    let best = 0;
    let bestKey: number[] | null = null;
    left.forEach((q, i) => {
      const k = key(q);
      if (!bestKey || compareKeys(k, bestKey) < 0) {
        best = i;
        bestKey = k;
      }
    });
    const [next] = left.splice(best, 1);
    if (next) picked.push(next);
  }
  return picked.map((q) => q.id);
};

// The ids a day showed, for not repeating a city the next two days.
const shownIds = async (store: Store, date: string): Promise<string[]> => {
  const legacy = await getLegacyDay(store, date);
  if (legacy) return legacy.map((q) => q.id);
  return (parseIds(await store.get(lineupKey(date))) ?? []).slice(0, DAY_SIZE);
};

// The questions a subreddit's day shows: its hometown's question first,
// labeled hometown, then the top of the lineup without it. With no hometown
// (or one NWS couldn't build), the top DAY_SIZE of the lineup.
const daySet = (
  lineup: string[],
  built: Map<string, Question>,
  hometown: string | null
): Question[] => {
  const home = hometown ? built.get(questionIdFor(hometown)) : undefined;
  const rest = lineup
    .filter((id) => id !== home?.id)
    .flatMap((id) => built.get(id) ?? []);
  return home
    ? [{ ...home, category: 'hometown' }, ...rest.slice(0, DAY_SIZE - 1)]
    : rest.slice(0, DAY_SIZE);
};

// A past day's shown questions for a subreddit, from what's stored (nothing
// is built): what its Results and crowd accuracy cover.
export const getDayQuestions = async (
  store: Store,
  date: string,
  hometown: string | null
): Promise<Question[]> => {
  const legacy = await getLegacyDay(store, date);
  if (legacy) return legacy;
  const lineup = parseIds(await store.get(lineupKey(date))) ?? [];
  return daySet(lineup, await getBuilt(store, date), hometown);
};

// The day's shown questions, in order, for a subreddit with `hometown` (a
// city id) or none. Uses the frozen lineup when there is
// one. Otherwise builds what's missing and, once at least DAY_SIZE cities are
// built, ranks them and freezes the lineup; with fewer it returns what it has
// without freezing, so the next request tries again.
export const getQuestions = async (
  store: Store,
  forecast: Forecaster,
  date: string,
  hometown: string | null = null
): Promise<Question[]> => {
  const legacy = await getLegacyDay(store, date);
  if (legacy) return legacy;

  let lineup = parseIds(await store.get(lineupKey(date)));
  const built = lineup
    ? await getBuilt(store, date)
    : await buildMissing(store, forecast, date);
  if (!lineup) {
    const recent = new Set([
      ...(await shownIds(store, addDays(date, -1))),
      ...(await shownIds(store, addDays(date, -2))),
    ]);
    const ranked = rankQuestions([...built.values()], date, recent);
    if (ranked.length < DAY_SIZE) return daySet(ranked, built, hometown);
    // Only the first request to finish stores its lineup; the rest read it.
    await store.set(lineupKey(date), JSON.stringify(ranked), {
      nx: true,
      expiration: new Date(Date.now() + KEEP_SECONDS * 1000),
    });
    lineup = parseIds(await store.get(lineupKey(date))) ?? ranked;
  }
  return daySet(lineup, built, hometown);
};

// For the daily job: builds any city still missing (also after the lineup is
// frozen, so every city's question fills in for later use), then makes sure
// the lineup is frozen. A day from before the 20 cities is left as it was.
export const buildDay = async (
  store: Store,
  forecast: Forecaster,
  date: string
): Promise<{ shown: Question[]; built: number }> => {
  const legacy = await getLegacyDay(store, date);
  if (legacy) return { shown: legacy, built: legacy.length };
  const built = await buildMissing(store, forecast, date);
  return {
    shown: await getQuestions(store, forecast, date),
    built: built.size,
  };
};
