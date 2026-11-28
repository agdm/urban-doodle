// Settles questions from the NWS Daily Climate Report (product CLI): the
// official record of a station's high and precipitation for a date. Each site
// issues a preliminary report in the late afternoon ("VALID TODAY AS OF 0500
// PM") and the final one after midnight; only the final one settles a question.
// The report's day runs midnight to midnight local standard time, so during
// daylight saving it is 1am to 1am.
//
// Same domain as the forecast (api.weather.gov), so no new http permission.
const NWS_BASE = 'https://api.weather.gov';

const NWS_HEADERS = {
  'User-Agent': 'highball-daily (Devvit app)',
  Accept: 'application/geo+json',
};

export type DailyClimate = {
  // YYYY-MM-DD the report covers.
  date: string;
  // True for the final report, false for the same-day preliminary one.
  final: boolean;
  // Degrees F; null when the report has it missing (MM).
  maxTemp: number | null;
  // Inches; a trace (T) is 0, since it isn't measurable. null when missing.
  precipitation: number | null;
};

export type ClimateSource = (
  site: string,
  date: string
) => Promise<DailyClimate | null>;

const MONTHS = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
];

const reportDate = (text: string): string | null => {
  const match = /CLIMATE SUMMARY FOR ([A-Z]+) (\d{1,2}) (\d{4})/.exec(text);
  if (!match) return null;
  const [, monthName = '', day = '', year = ''] = match;
  const month = MONTHS.indexOf(monthName) + 1;
  if (month === 0) return null;
  return `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
};

// The lines of one section: from its heading to the next blank line.
const section = (text: string, heading: string): string[] => {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trimStart().startsWith(heading));
  if (start === -1) return [];
  const end = lines.findIndex((l, i) => i > start && l.trim() === '');
  return lines.slice(start + 1, end === -1 ? undefined : end);
};

// A value cell: a number with an optional R (record) flag, T for trace, or MM.
const cell = (raw: string | undefined): number | null => {
  if (!raw || raw === 'MM') return null;
  if (raw === 'T') return 0;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : null;
};

export const parseClimateReport = (text: string): DailyClimate | null => {
  const date = reportDate(text);
  if (!date) return null;
  const temp = section(text, 'TEMPERATURE (F)');
  const precip = section(text, 'PRECIPITATION (IN)');
  const max = temp
    .map((l) => /^\s+MAXIMUM\s+(-?\d+|MM)R?\b/.exec(l))
    .find((m) => m !== null);
  const day = precip
    .map((l) => /^\s+(YESTERDAY|TODAY)\s+(\d+\.\d+|T|MM)R?\b/.exec(l))
    .find((m) => m !== null);
  return {
    date,
    final: !/VALID (TODAY )?AS OF/.test(text) && day?.[1] !== 'TODAY',
    maxTemp: cell(max?.[1]),
    precipitation: cell(day?.[2]),
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const nwsGet = async (url: string): Promise<unknown> => {
  const res = await fetch(url, { headers: NWS_HEADERS });
  if (!res.ok) throw new Error(`NWS ${res.status} for ${url}`);
  const body: unknown = await res.json();
  return body;
};

const HOUR_MS = 3_600_000;

// The reports in a site's list (newest first) that could be `date`'s final
// one. It's issued after midnight local time on the next day, so only reports
// issued from noon UTC on `date` (which also lets in that day's preliminary
// report) to noon UTC two days later are worth opening: usually 2-4, however
// far back `date` is. NWS lists about a week of reports, so a date much older
// than that can't be found.
export const candidateReportIds = (
  graph: unknown[],
  date: string
): string[] => {
  const from = Date.parse(`${date}T12:00:00Z`);
  const to = from + 48 * HOUR_MS;
  return graph.flatMap((p: unknown) => {
    if (!isRecord(p) || typeof p.id !== 'string') return [];
    if (typeof p.issuanceTime !== 'string') return [];
    const issued = Date.parse(p.issuanceTime);
    return issued >= from && issued < to ? [p.id] : [];
  });
};

// The final report for `date`, or null when it isn't out yet (or has aged off
// the list). Reports are read newest first, so a corrected final report wins
// over the original.
export const getDailyClimate: ClimateSource = async (site, date) => {
  const list = await nwsGet(`${NWS_BASE}/products/types/CLI/locations/${site}`);
  const graph =
    isRecord(list) && Array.isArray(list['@graph']) ? list['@graph'] : [];
  for (const id of candidateReportIds(graph, date)) {
    const product = await nwsGet(`${NWS_BASE}/products/${id}`);
    const text =
      isRecord(product) && typeof product.productText === 'string'
        ? product.productText
        : '';
    const report = parseClimateReport(text);
    if (report?.final && report.date === date) return report;
  }
  return null;
};
