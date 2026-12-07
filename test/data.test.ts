import { afterEach, describe, expect, it, vi } from 'vitest';
import * as turf from '@turf/turf';
import type { Feature, LineString } from 'geojson';
import { parseCsv, parseWidthText, parseSegmentAltitude, buildMtrFeatures, nasrCycle } from '../scripts/mtr-parse.mjs';
import { flightGeography, grow, type LonLat } from '../src/geo/shapes';
import { evaluate, type AirspaceData } from '../src/checks';
import type { CheckContext } from '../src/checks/types';
import { queryBbox } from '../src/data/arcgis';
import { DATASETS } from '../src/data/sources';

// VR1006 rows as they appear in the FAA NASR 26 Nov 2026 CSV files (trimmed to legs K to N; width rows are out of order on purpose).
const BASE = `"EFF_DATE","ROUTE_TYPE_CODE","ROUTE_ID","ARTCC","FSS","TIME_OF_USE"
"2026/11/26","VR","1006","ZJX ZMA","","CONTINUOUS"`;
const PT = `"EFF_DATE","ROUTE_TYPE_CODE","ROUTE_ID","ARTCC","ROUTE_PT_SEQ","ROUTE_PT_ID","NEXT_ROUTE_PT_ID","SEGMENT_TEXT","LAT_DEG","LAT_MIN","LAT_SEC","LAT_HEMIS","LAT_DECIMAL","LONG_DEG","LONG_MIN","LONG_SEC","LONG_HEMIS","LONG_DECIMAL","NAV_ID","NAVAID_BEARING","NAVAID_DIST"
"2026/11/26","VR","1006","ZJX ZMA",110,"K","L","(1) 10 AGL B 15 AGL TO",28,0,0,"N",28.0,81,30,0,"W",-81.5,"","",""
"2026/11/26","VR","1006","ZJX ZMA",120,"L","M","(1) 10 AGL B 15 AGL TO",28,19,0,"N",28.31666666,81,54,0,"W",-81.9,"","",""
"2026/11/26","VR","1006","ZJX ZMA",130,"M","N","(1) 10 AGL B 15 AGL TO",28,36,0,"N",28.6,82,14,0,"W",-82.23333333,"","",""
"2026/11/26","VR","1006","ZJX ZMA",140,"N","","(1) 10 AGL B 15 AGL TO",29,1,0,"N",29.01666666,82,37,0,"W",-82.61666666,"","",""`;
const WDTH = `"EFF_DATE","ROUTE_TYPE_CODE","ROUTE_ID","ARTCC","WIDTH_SEQ_NO","WIDTH_TEXT"
"2026/11/26","VR","1006","ZJX ZMA",15,"CENTERLINE FROM K TO L; 1 NM EITHER SIDE OF CENTERLINE FROM L TO"
"2026/11/26","VR","1006","ZJX ZMA",10,"2 NM EITHER SIDE OF"
"2026/11/26","VR","1006","ZJX ZMA",20,"N."`;
const AGY = `"EFF_DATE","ROUTE_TYPE_CODE","ROUTE_ID","ARTCC","AGENCY_TYPE","AGENCY_NAME","STATION","ADDRESS","CITY","STATE_CODE","ZIP_CODE","COMMERCIAL_NO","DSN_NO","HOURS"
"2026/11/26","VR","1006","ZJX ZMA","O","FACSFACJAX","NAS JACKSONVILLE","","JACKSONVILLE","FL","","","",""
"2026/11/26","VR","1006","ZJX ZMA","S1","FACSFACJAX","NAS JACKSONVILLE","","JACKSONVILLE","FL","","904-542-2004","942-2004","0700-2300 MON-FRI"`;

const vr1006 = () =>
  buildMtrFeatures({ base: parseCsv(BASE), points: parseCsv(PT), widths: parseCsv(WDTH), agencies: parseCsv(AGY) }).features;

describe('NASR MTR parser', () => {
  it('reads quoted CSV with commas inside fields', () => {
    const rows = parseCsv('"A","B"\n"x, y","say ""hi"""\n');
    expect(rows).toEqual([{ A: 'x, y', B: 'say "hi"' }]);
  });

  it('reads width text, including either-side, left/right and ranges', () => {
    expect(parseWidthText('5 NM EITHER SIDE OF CENTERLINE FOR THE ENTIRE ROUTE.')).toEqual([{ left: 5, right: 5, from: null, to: null }]);
    expect(parseWidthText('3 NM LEFT AND 1 NM RIGHT OF CENTERLINE FROM B TO E;')).toEqual([{ left: 3, right: 1, from: 'B', to: 'E' }]);
    expect(parseWidthText('4NM LEFT/2NM RIGHT OF CENTERLINE PT B TO PT E')).toEqual([{ left: 4, right: 2, from: 'B', to: 'E' }]);
    // A distance along the route is not a width.
    expect(parseWidthText('3 NM EITHER SIDE OF CENTERLINE FROM 12 NM BEYOND C TO F')).toEqual([{ left: 3, right: 3, from: 'C', to: 'F' }]);
    // Widening: take the widest.
    expect(parseWidthText('2 NM WIDENING TO 6 NM LEFT AND 3 NM RIGHT OF CENTERLINE FROM B TO C')[0]).toMatchObject({ left: 6, right: 3 });
  });

  it('reads segment altitudes in hundreds of feet', () => {
    expect(parseSegmentAltitude('(1) 10 AGL B 15 AGL TO')).toMatchObject({ LOWER_VAL: '1000', LOWER_CODE: 'AGL', UPPER_VAL: '1500', UPPER_CODE: 'AGL' });
    expect(parseSegmentAltitude('(1) SFC B 50 MSL TO')).toMatchObject({ LOWER_VAL: 'SFC', UPPER_VAL: '5000', UPPER_CODE: 'MSL' });
    // Unreadable floor stays blank, which the app treats as the surface.
    expect(parseSegmentAltitude('(1) AS ASSIGNED TO').LOWER_VAL).toBe('');
    expect(parseSegmentAltitude('(1) 60 MSL TO')).toMatchObject({ LOWER_VAL: '', UPPER_VAL: '6000' });
  });

  it('builds VR1006 with 1 NM legs from L to N and the scheduling agency', () => {
    const feats = vr1006();
    const ln = feats.find((f) => f.properties.FROM_PT === 'L')!;
    expect(ln.properties).toMatchObject({ IDENT: 'VR1006', TO_PT: 'N', WIDTHLEFT: 1, WIDTHRIGHT: 1, WIDTHASSUMED: false, TIME_OF_USE: 'CONTINUOUS' });
    expect(ln.geometry.coordinates).toHaveLength(3);
    expect(ln.geometry.coordinates[0]).toEqual([-81.9, 28.31667]);
    const kl = feats.find((f) => f.properties.FROM_PT === 'K')!;
    expect(kl.properties.WIDTHLEFT).toBe(2);
    expect(ln.properties.AGENCIES).toContainEqual(expect.objectContaining({ role: 'Scheduling', phone: '904-542-2004' }));
  });

  it('computes the NASR cycle and file name', () => {
    expect(nasrCycle(new Date('2026-12-07T12:00:00Z'))).toMatchObject({ id: '2026-11-26', fileName: '26_Nov_2026_CSV.zip' });
    expect(nasrCycle(new Date('2026-12-24T08:00:00Z')).id).toBe('2026-11-26'); // before 0901Z
    expect(nasrCycle(new Date('2026-12-24T10:00:00Z')).id).toBe('2026-12-24');
  });
});

// Ridge Manor, at the south end of the Withlacoochee State Forest, where VR1006 crosses.
const RIDGE_MANOR: LonLat = [-82.17, 28.5];

function ctxAt(center: LonLat, radiusM: number, now = new Date('2026-12-07T15:00:00Z')): CheckContext {
  const flight = flightGeography({ kind: 'circle', center, radiusM });
  return { flight, buffered: grow(flight, 150), center, altitudeFt: 400, groundFt: 100, groundAssumed: false, deconflictNm: 5, now };
}

const data = (over: Partial<AirspaceData> = {}): AirspaceData => ({
  classAirspace: [],
  sua: [],
  mtr: [],
  airports: [],
  uasfm: [],
  obstacles: [],
  tfr: { features: [], fetchedAt: '2026-12-07T14:50:00Z', source: 'live' },
  ...over,
});

describe('MTR check with NASR data', () => {
  it('finds VR1006 near Ridge Manor and lists who to call', () => {
    const line = vr1006().find((f) => f.properties.FROM_PT === 'L') as unknown as Feature<LineString>;
    // A point on the L-M centerline.
    const on = turf.along(turf.lineString(line.geometry.coordinates.slice(0, 2)), 20, { units: 'nauticalmiles' }).geometry.coordinates as LonLat;
    const r = evaluate(ctxAt(on, 300), data({ mtr: [line] }));
    const mtr = r.checks.find((c) => c.id === 'mtr')!;
    expect(mtr.status).toBe('caution');
    expect(mtr.findings[0].text).toContain('VR1006');
    expect(mtr.findings[0].text).toContain('1,000 AGL');
    expect(mtr.findings[0].detail).toContain('904-542-2004');
    expect(mtr.findings[0].detail).toContain('1 NM left / 1 NM right');
  });

  it('is clear 3 NM off a 1 NM-wide leg', () => {
    const line = vr1006().find((f) => f.properties.FROM_PT === 'L') as unknown as Feature<LineString>;
    const on = turf.along(turf.lineString(line.geometry.coordinates.slice(0, 2)), 20, { units: 'nauticalmiles' }).geometry.coordinates as LonLat;
    const off = turf.destination(on, 3, 45, { units: 'nauticalmiles' }).geometry.coordinates as LonLat;
    const r = evaluate(ctxAt(off, 300), data({ mtr: [line] }));
    expect(r.checks.find((c) => c.id === 'mtr')!.status).toBe('clear');
  });
});

describe('TFR list age', () => {
  const tfrStatus = (fetchedAt: string, source: 'live' | 'saved copy' = 'live') =>
    evaluate(ctxAt(RIDGE_MANOR, 500), data({ tfr: { features: [], fetchedAt, source } })).checks.find((c) => c.id === 'tfr')!;

  it('is clear when the list is fresh, and says how old it is', () => {
    const t = tfrStatus('2026-12-07T14:50:00Z');
    expect(t.status).toBe('clear');
    expect(t.findings.at(-1)!.text).toContain('10 min ago');
  });
  it('is a caution after an hour', () => {
    expect(tfrStatus('2026-12-07T13:30:00Z').status).toBe('caution');
  });
  it('is unknown after three hours, even from a saved copy', () => {
    const t = tfrStatus('2026-12-07T10:00:00Z', 'saved copy');
    expect(t.status).toBe('unknown');
    expect(t.summary).toContain('tfr.faa.gov');
  });
});

describe('FAA ArcGIS rate limit', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('retries when the service answers 200 with a 429 error body', async () => {
    const page = { type: 'FeatureCollection', features: [turf.point([-82, 28])] };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 429, message: 'Too many requests' } })))
      .mockResolvedValueOnce(new Response(JSON.stringify(page)));
    vi.stubGlobal('fetch', fetchMock);
    const feats = await queryBbox(DATASETS.sua, [-83, 27, -81, 29], { retryDelaysMs: [1, 1] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(feats).toHaveLength(1);
  });

  it('gives a clear message when the limit persists', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ error: { code: 429 } }))));
    await expect(queryBbox(DATASETS.sua, [-83, 27, -81, 29], { retryDelaysMs: [1] })).rejects.toThrow(/rate limit/);
  });
});
