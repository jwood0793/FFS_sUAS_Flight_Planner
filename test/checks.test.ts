import { describe, expect, it } from 'vitest';
import * as turf from '@turf/turf';
import type { Feature } from 'geojson';
import { flightGeography, grow, enclosingCircle, type LonLat } from '../src/geo/shapes';
import { computeBuffer } from '../src/geo/buffer';
import { routeCorridor } from '../src/geo/corridor';
import { toKml } from '../src/geo/kml';
import { evaluate, type AirspaceData } from '../src/checks';
import { verticalLimit } from '../src/checks/util';
import type { CheckContext } from '../src/checks/types';
import { parseEffective, effectiveEnd } from '../src/data/arcgis';
import { PROVISIONS } from '../src/rules/provisions';
import { nmToM } from '../src/geo/units';

// A site in Apalachicola National Forest, west of Tallahassee.
const SITE: LonLat = [-84.5, 30.3];

function ctxFor(shape: Parameters<typeof flightGeography>[0], altitudeFt = 400, bufferM = 150): CheckContext {
  const flight = flightGeography(shape);
  return {
    flight,
    buffered: grow(flight, bufferM),
    center: turf.centroid(flight).geometry.coordinates as LonLat,
    altitudeFt,
    groundFt: 50,
    groundAssumed: false,
    deconflictNm: 5,
    now: new Date('2026-12-01T15:00:00Z'),
  };
}

const offset = (from: LonLat, nm: number, bearing: number): LonLat =>
  turf.destination(from, nm, bearing, { units: 'nauticalmiles' }).geometry.coordinates as LonLat;

function airport(at: LonLat, p: Record<string, unknown>): Feature {
  return turf.point(at, { IDENT: 'TST', NAME: 'TEST FIELD', TYPE_CODE: 'AD', PRIVATEUSE: 0, IAPEXISTS: 0, OPERSTATUS: 'OPERATIONAL', ...p });
}

function emptyData(): AirspaceData {
  return {
    classAirspace: [],
    sua: [],
    mtr: [],
    airports: [],
    uasfm: [],
    obstacles: [],
    tfr: { features: [], fetchedAt: '2026-12-01T14:55:00Z', source: 'live' },
  };
}

const circle = { kind: 'circle' as const, center: SITE, radiusM: 500 };

describe('buffer (SORA-style)', () => {
  it('computes contingency and a 1:1 ground-risk buffer', () => {
    const b = computeBuffer({ altitudeFt: 400, speedMs: 10 });
    // S_CV = 3 + 3 + 1 + 10 + 100/(2*9.81*tan30) = 25.83 m
    expect(b.contingencyM).toBeCloseTo(25.83, 1);
    // H_CV = 121.92 + 1 + 7 + 5.10 = 135.0 m
    expect(b.groundRiskM).toBeCloseTo(135.0, 0);
    expect(b.totalM).toBeCloseTo(b.contingencyM + b.groundRiskM, 6);
  });
  it('honors pilot overrides', () => {
    const b = computeBuffer({ altitudeFt: 200, speedMs: 5, contingencyOverrideM: 20, groundRiskOverrideM: 30 });
    expect(b.totalM).toBe(50);
  });
});

describe('shapes', () => {
  it('builds a route corridor of the given width', () => {
    const a = SITE;
    const b = offset(SITE, 1, 90);
    const area = flightGeography({ kind: 'corridor', waypoints: [a, b], widthM: 200 });
    const mid = offset(SITE, 0.5, 90);
    expect(turf.booleanPointInPolygon(offset(mid, 90 / 1852, 0), area as never)).toBe(true);
    expect(turf.booleanPointInPolygon(offset(mid, 110 / 1852, 0), area as never)).toBe(false);
  });
  it('NOTAM circle encloses the polygon', () => {
    const poly = flightGeography({ kind: 'polygon', vertices: [SITE, offset(SITE, 1, 90), offset(offset(SITE, 1, 90), 0.5, 0), offset(SITE, 0.5, 0)] });
    const c = enclosingCircle(poly);
    for (const v of turf.coordAll(poly)) expect(turf.distance(c.center, v, { units: 'meters' })).toBeLessThanOrEqual(c.radiusM + 0.01);
    // Roughly half the diagonal of a 1 x 0.5 NM box (0.56 NM), not much more.
    expect(c.radiusM / 1852).toBeLessThan(0.62);
  });
  it('exports KML with the flight area, buffer, NOTAM circle and LRZ', () => {
    const fg = flightGeography(circle);
    const kml = toKml({ name: 'Test & burn', flightGeography: fg, buffered: grow(fg, 100), notamCircle: { center: SITE, radiusM: 500 }, lrz: [{ name: 'LRZ 1', at: SITE }], altitudeFt: 400 });
    expect(kml).toContain('<kml xmlns="http://www.opengis.net/kml/2.2">');
    expect(kml).toContain('Test &amp; burn');
    expect(kml.match(/<Placemark>/g)?.length).toBe(4);
  });
});

describe('MTR corridors', () => {
  it('uses published left/right widths, not the centerline', () => {
    // Route flying east, 3 NM north of the site. Right side (south) width 4 NM reaches the site.
    const start = offset(offset(SITE, 3, 0), 10, 270);
    const end = offset(offset(SITE, 3, 0), 10, 90);
    const seg = turf.lineString([start, end], { IDENT: 'VR1098', ROUTETYPE: 'VR', WIDTHLEFT: 2, WIDTHRIGHT: 4, LOWER_VAL: 100, LOWER_CODE: 'AGL', UPPER_VAL: 1500, UPPER_CODE: 'AGL' });
    const data = { ...emptyData(), mtr: [seg] };
    const r = evaluate(ctxFor(circle), data);
    const mtr = r.checks.find((c) => c.id === 'mtr')!;
    expect(mtr.status).toBe('caution');
    expect(mtr.findings[0].text).toContain('VR1098');

    // Reverse the published widths: now only 2 NM reaches south; the site is clear.
    const seg2 = turf.lineString([start, end], { ...seg.properties, WIDTHLEFT: 4, WIDTHRIGHT: 2 });
    const r2 = evaluate(ctxFor(circle), { ...emptyData(), mtr: [seg2] });
    expect(r2.checks.find((c) => c.id === 'mtr')!.status).toBe('clear');
  });
  it('builds a join circle at turn points', () => {
    const pieces = routeCorridor(turf.lineString([SITE, offset(SITE, 5, 90), offset(offset(SITE, 5, 90), 5, 0)]).geometry, 1, 1);
    expect(pieces.length).toBe(3);
  });
});

describe('COA H airport standoff', () => {
  it('flags a public airport inside 2 NM (no tower, no IAP)', () => {
    const data = { ...emptyData(), airports: [airport(offset(SITE, 1.5, 45), {})] };
    const r = evaluate(ctxFor(circle), data);
    const s = r.checks.find((c) => c.id === 'standoff')!;
    expect(s.status).toBe('stop');
    expect(s.findings[0].text).toContain('2 NM ring');
  });
  it('uses 3 NM for an airport with an instrument procedure', () => {
    const data = { ...emptyData(), airports: [airport(offset(SITE, 2.6, 45), { IAPEXISTS: 1 })] };
    expect(evaluate(ctxFor(circle), data).checks.find((c) => c.id === 'standoff')!.status).toBe('stop');
  });
  it('uses 5 NM for a towered airport (inferred from Class D)', () => {
    const apt = offset(SITE, 4.5, 45);
    const classD = turf.circle(apt, 4, { units: 'nauticalmiles', properties: { IDENT: 'TST', CLASS: 'D', LOWER_VAL: 0, LOWER_CODE: 'SFC', UPPER_VAL: 2500, UPPER_CODE: 'MSL', NAME: 'TEST CLASS D' } });
    const data = { ...emptyData(), airports: [airport(apt, { IAPEXISTS: 1 })], classAirspace: [classD] };
    const r = evaluate(ctxFor(circle), data);
    const s = r.checks.find((c) => c.id === 'standoff')!;
    expect(s.status).toBe('stop');
    expect(s.findings[0].text).toContain('5 NM ring');
  });
  it('ignores private strips for COA H but lists them for deconfliction', () => {
    const data = { ...emptyData(), airports: [airport(offset(SITE, 0.8, 180), { PRIVATEUSE: 1, IDENT: 'FL99', NAME: 'PRIVATE STRIP' })] };
    const r = evaluate(ctxFor(circle), data);
    expect(r.checks.find((c) => c.id === 'standoff')!.status).toBe('clear');
    const d = r.checks.find((c) => c.id === 'deconfliction')!;
    expect(d.status).toBe('caution');
    expect(d.findings.some((f) => f.text.includes('FL99') && f.status === 'caution')).toBe(true); // within 1 SM
  });
  it('uses 2 NM for a public heliport', () => {
    const data = { ...emptyData(), airports: [airport(offset(SITE, 2.5, 0), { TYPE_CODE: 'HP', IDENT: '12FL' })] };
    expect(evaluate(ctxFor(circle), data).checks.find((c) => c.id === 'standoff')!.status).toBe('clear');
    const data2 = { ...emptyData(), airports: [airport(offset(SITE, 2.1, 0), { TYPE_CODE: 'HP', IDENT: '12FL' })] };
    expect(evaluate(ctxFor(circle), data2).checks.find((c) => c.id === 'standoff')!.status).toBe('stop');
  });
});

describe('class airspace', () => {
  it('is clear in Class G with a 700 ft Class E floor overhead', () => {
    const e5 = turf.circle(SITE, 10, { units: 'nauticalmiles', properties: { CLASS: 'E', LOCAL_TYPE: 'CLASS_E5', LOWER_VAL: 700, LOWER_CODE: 'AGL', NAME: 'E5' } });
    const r = evaluate(ctxFor(circle), { ...emptyData(), classAirspace: [e5] });
    expect(r.checks.find((c) => c.id === 'class')!.status).toBe('clear');
  });
  it('stops in a Class E surface area', () => {
    const e2 = turf.circle(SITE, 4, { units: 'nauticalmiles', properties: { CLASS: 'E', LOCAL_TYPE: 'CLASS_E2', LOWER_VAL: 0, LOWER_CODE: 'SFC', NAME: 'E2' } });
    const r = evaluate(ctxFor(circle), { ...emptyData(), classAirspace: [e2] });
    const c = r.checks.find((x) => x.id === 'class')!;
    expect(c.status).toBe('stop');
    expect(c.findings[0].text).toContain('Class E surface area');
  });
  it('converts MSL floors with ground elevation', () => {
    expect(verticalLimit(1200, 'FT', 'MSL', 50, 'floor').agl).toBe(1150);
    expect(verticalLimit('SFC', '', '', 50, 'floor').agl).toBe(0);
    expect(verticalLimit(180, 'FL', 'STD', 50, 'ceiling').agl).toBe(17950);
    expect(verticalLimit(null, '', '', 50, 'floor').uncertain).toBe(true);
  });
});

describe('SUA and TFR', () => {
  it('requires approval for a restricted area and coordination for a MOA', () => {
    const r = turf.circle(SITE, 3, { units: 'nauticalmiles', properties: { NAME: 'R-2914A', TYPE_CODE: 'R', LOWER_VAL: 'SFC', UPPER_VAL: '18000', UPPER_CODE: 'MSL', CONT_AGENT: 'JACKSONVILLE ARTCC' } });
    const moa = turf.circle(SITE, 8, { units: 'nauticalmiles', properties: { NAME: 'TEST MOA', TYPE_CODE: 'MOA', LOWER_VAL: '500', LOWER_CODE: 'AGL', UPPER_VAL: '18000' } });
    const res = evaluate(ctxFor(circle), { ...emptyData(), sua: [r, moa] }).checks.find((c) => c.id === 'sua')!;
    expect(res.status).toBe('stop');
    expect(res.findings.find((f) => f.text.includes('R-2914A'))!.status).toBe('stop');
    expect(res.findings.find((f) => f.text.includes('TEST MOA'))!.status).toBe('caution');
  });
  it('stops in a wildfire (91.137) TFR and names its NOTAM', () => {
    const tfr = turf.circle(SITE, 5, { units: 'nauticalmiles', properties: { NOTAM_KEY: '6/0101-1-FDC-F', LEGAL: 'HAZARDS', TITLE: 'BRISTOL, FL, wildfire' } });
    const res = evaluate(ctxFor(circle), { ...emptyData(), tfr: { features: [tfr], fetchedAt: '2026-12-01T14:55:00Z', source: 'live' } });
    const t = res.checks.find((c) => c.id === 'tfr')!;
    expect(t.status).toBe('stop');
    expect(t.findings[0].text).toContain('91.137');
    expect(t.findings[0].text).toContain('6/0101');
    expect(res.overall).toBe('stop');
  });
  it('reports a nearby TFR as caution', () => {
    const tfr = turf.circle(offset(SITE, 8, 90), 3, { units: 'nauticalmiles', properties: { NOTAM_KEY: '6/0102', LEGAL: 'VIP', TITLE: 'VIP' } });
    const res = evaluate(ctxFor(circle), { ...emptyData(), tfr: { features: [tfr], fetchedAt: '2026-12-01T14:55:00Z', source: 'live' } });
    expect(res.checks.find((c) => c.id === 'tfr')!.status).toBe('caution');
  });
  it('marks TFRs unknown when the service is unreachable', () => {
    const res = evaluate(ctxFor(circle), { ...emptyData(), tfr: { features: [], fetchedAt: '', source: 'unavailable', error: 'offline' } });
    expect(res.checks.find((c) => c.id === 'tfr')!.status).toBe('unknown');
  });
});

describe('buffer-only hits', () => {
  it('a hazard that only touches the buffer is a caution, not a stop', () => {
    const big = ctxFor(circle, 400, nmToM(1));
    const r = turf.circle(offset(SITE, 1.2, 90), 0.5, { units: 'nauticalmiles', properties: { NAME: 'R-TEST', TYPE_CODE: 'R', LOWER_VAL: 'SFC' } });
    const res = evaluate(big, { ...emptyData(), sua: [r] }).checks.find((c) => c.id === 'sua')!;
    expect(res.status).toBe('caution');
  });
});

describe('data and rules', () => {
  it('parses FAA effective dates', () => {
    const s = parseEffective('Current Effective Date: 0901Z 29 Oct 2026 to 0901Z 24 Dec 2026');
    expect(s).toBe('0901Z 29 Oct 2026 to 0901Z 24 Dec 2026');
    expect(effectiveEnd(s)!.toISOString()).toBe('2026-12-24T09:01:00.000Z');
  });
  it('every check cites known provisions', () => {
    const res = evaluate(ctxFor(circle), emptyData());
    for (const c of res.checks) {
      expect(c.rules.length).toBeGreaterThan(0);
      for (const id of c.rules) expect(PROVISIONS[id], id).toBeDefined();
    }
  });
});
