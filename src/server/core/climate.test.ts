import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidateReportIds, parseClimateReport } from './climate.ts';

// Cut down from real NWS CLI products.
const report = (lines: string[]) => lines.join('\n');

const centralParkFinal = report([
  '000',
  'CDUS41 KOKX 280631',
  'CLINYC',
  '',
  'CLIMATE REPORT ',
  'NATIONAL WEATHER SERVICE NEW YORK, NY',
  '131 AM EST SAT NOV 28 2026',
  '',
  '...THE CENTRAL PARK NY CLIMATE SUMMARY FOR NOVEMBER 27 2026...',
  '',
  'WEATHER ITEM   OBSERVED TIME   RECORD YEAR NORMAL DEPARTURE LAST      ',
  '...................................................................',
  'TEMPERATURE (F)                                                          ',
  ' YESTERDAY                                                           ',
  '  MAXIMUM         57    532 AM  72    1896  50      7       49       ',
  '  MINIMUM         45   1135 PM  12    1932  39      6       36       ',
  '  AVERAGE         51                        44      7       43     ',
  '',
  'PRECIPITATION (IN)                                                    ',
  '  YESTERDAY        0.26          2.15 1889   0.13   0.13     0.00     ',
  '  MONTH TO DATE    5.28                      3.18   2.10     1.98     ',
  '',
]);

const seattlePreliminary = report([
  'CLISEA',
  '617 PM PST FRI NOV 27 2026',
  '...THE SEATTLE-TACOMA WA AIRPORT CLIMATE SUMMARY FOR NOVEMBER 27 2026...',
  'VALID TODAY AS OF 0500 PM LOCAL TIME.',
  '',
  'TEMPERATURE (F)                                                          ',
  ' TODAY                                                               ',
  '  MAXIMUM         49    305 PM  58    2014  50     -1       52       ',
  '',
  'PRECIPITATION (IN)                                                    ',
  '  TODAY            0.12          1.84 2018   0.21  -0.09     0.37     ',
  '',
]);

test('parseClimateReport reads the date, high and rain from a final report', () => {
  assert.deepEqual(parseClimateReport(centralParkFinal), {
    date: '2026-11-27',
    final: true,
    maxTemp: 57,
    precipitation: 0.26,
  });
});

test('parseClimateReport marks the same-day report as preliminary', () => {
  assert.deepEqual(parseClimateReport(seattlePreliminary), {
    date: '2026-11-27',
    final: false,
    maxTemp: 49,
    precipitation: 0.12,
  });
});

test('parseClimateReport reads record flags, a trace as 0 and missing values as null', () => {
  const record = centralParkFinal
    .replace('MAXIMUM         57 ', 'MAXIMUM         73R')
    .replace('YESTERDAY        0.26 ', 'YESTERDAY        1.78R');
  assert.equal(parseClimateReport(record)?.maxTemp, 73);
  assert.equal(parseClimateReport(record)?.precipitation, 1.78);

  const trace = centralParkFinal.replace(
    'YESTERDAY        0.26 ',
    'YESTERDAY           T '
  );
  assert.equal(parseClimateReport(trace)?.precipitation, 0);

  const missing = centralParkFinal
    .replace('MAXIMUM         57 ', 'MAXIMUM         MM ')
    .replace('YESTERDAY        0.26 ', 'YESTERDAY          MM ');
  assert.equal(parseClimateReport(missing)?.maxTemp, null);
  assert.equal(parseClimateReport(missing)?.precipitation, null);
});

test('parseClimateReport returns null for text that is not a climate report', () => {
  assert.equal(parseClimateReport('no report here'), null);
});

test('candidateReportIds opens only the reports that could be the final one for a date', () => {
  // A real list's shape: newest first, two reports a day.
  const graph = [
    { id: 'nov28-final', issuanceTime: '2026-11-28T06:31:00+00:00' },
    { id: 'nov27-prelim', issuanceTime: '2026-11-27T21:36:00+00:00' },
    { id: 'nov26-final', issuanceTime: '2026-11-27T06:30:00+00:00' },
    { id: 'nov26-prelim', issuanceTime: '2026-11-26T21:48:00+00:00' },
    { id: 'nov25-final', issuanceTime: '2026-11-26T06:30:00+00:00' },
    { id: 'no-time' },
    'junk',
  ];
  assert.deepEqual(candidateReportIds(graph, '2026-11-26'), [
    'nov28-final',
    'nov27-prelim',
    'nov26-final',
    'nov26-prelim',
  ]);
  assert.deepEqual(candidateReportIds(graph, '2026-11-20'), []);
});
