import { describe, expect, it } from 'vitest';
import { parseCoordinates, formatDDM, formatDD } from '../src/geo/coords';

// Gainesville area: 29° 39.096' N, 082° 19.488' W = 29.6516, -82.3248
const LAT = 29.6516;
const LON = -82.3248;

function ok(input: string) {
  const r = parseCoordinates(input);
  if (!r.ok) throw new Error(`${input}: ${r.error}`);
  return r;
}

describe('parseCoordinates', () => {
  it.each([
    '29.6516, -82.3248',
    '29.6516 -82.3248',
    '29.6516,-82.3248',
    '29.6516 N 82.3248 W',
    'N29.6516 W82.3248',
    '82.3248 W, 29.6516 N',
  ])('reads decimal degrees: %s', (s) => {
    const r = ok(s);
    expect(r.format).toBe('DD');
    expect(r.at[1]).toBeCloseTo(LAT, 5);
    expect(r.at[0]).toBeCloseTo(LON, 5);
  });

  it.each([
    "29 39.096 N 82 19.488 W",
    "N29°39.096' W082°19.488'",
    "29° 39.096' N, 082° 19.488' W",
    '29-39.096N 082-19.488W',
    '29 39.096, -82 19.488',
    '29 39.096 -82 19.488',
    'W 82 19.488 N 29 39.096',
  ])('reads degrees decimal minutes: %s', (s) => {
    const r = ok(s);
    expect(r.format).toBe('DDM');
    expect(r.at[1]).toBeCloseTo(LAT, 5);
    expect(r.at[0]).toBeCloseTo(LON, 5);
  });

  it.each([
    `29°39'05.76"N 82°19'29.28"W`,
    '29 39 05.76 N 82 19 29.28 W',
    '29 39 5.76, -82 19 29.28',
    '29°39′05.76″N 82°19′29.28″W',
  ])('reads DMS: %s', (s) => {
    const r = ok(s);
    expect(r.format).toBe('DMS');
    expect(r.at[1]).toBeCloseTo(LAT, 5);
    expect(r.at[0]).toBeCloseTo(LON, 5);
  });

  it('takes a bare positive longitude as West and says so', () => {
    const r = ok('29 39.096 82 19.488');
    expect(r.at[0]).toBeCloseTo(LON, 5);
    expect(r.assumedWest).toBe(true);
    expect(ok('29.6516, -82.3248').assumedWest).toBe(false);
    expect(ok('29.6516 N 82.3248 E').at[0]).toBeCloseTo(82.3248, 5);
  });

  it.each([
    ['', /Type/],
    ['29.65', /one latitude and one longitude|comma/],
    ['29 65.0 N 82 10 W', /Minutes/],
    ['29 39 75 N 82 10 5 W', /Seconds/],
    ['95.0, -82.0', /Latitude/],
    ['29.5 N 82.1 N', /N\/S/],
    ['29.5 N 82 10.5 W', /same format/],
    ['29.5x, -82', /understand/],
    ['29.5 39 N 82 10 W', /decimal/],
  ])('rejects %s', (s, msg) => {
    const r = parseCoordinates(s);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(msg);
  });
});

describe('formatting', () => {
  it('formats DDM and DD', () => {
    expect(formatDDM([LON, LAT])).toBe("29° 39.096' N, 082° 19.488' W");
    expect(formatDD([LON, LAT])).toBe('29.65160, -82.32480');
    expect(formatDDM([-82.99999999, 29.99999999])).toBe("30° 00.000' N, 083° 00.000' W");
  });
  it('round-trips its own DDM output', () => {
    const r = ok(formatDDM([LON, LAT]));
    expect(r.at[1]).toBeCloseTo(LAT, 5);
    expect(r.at[0]).toBeCloseTo(LON, 5);
  });
});
