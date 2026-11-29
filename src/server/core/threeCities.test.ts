// A test helper, not tests: most fixtures describe New York, Seattle and San
// Diego only. threeCities() limits a fixture forecast to those three cities.
// The other 17 get a forecast with no daytime block, so they quietly build no
// question and the day's lineup is those three.
import { CITIES, type Forecaster } from './questions.ts';

const THREE = new Set(['nyc', 'sea', 'san']);

export const threeCities =
  (forecast: Forecaster): Forecaster =>
  (lat, lon) => {
    const station = CITIES.find((c) => c.lat === lat && c.lon === lon);
    return station && THREE.has(station.city.id)
      ? forecast(lat, lon)
      : Promise.resolve({ periods: [], hourly: [] });
  };
