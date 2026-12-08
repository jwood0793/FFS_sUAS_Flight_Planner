import { describe, expect, it } from 'vitest';
import * as turf from '@turf/turf';
import { buildNavaids } from '../scripts/freq-parse.mjs';
import {
  latLonCompact,
  latLonDms,
  notamRadiusNm,
  magnetic,
  frdFrom,
  nearestFrd,
  notamTime,
  notamDraft,
  filingWindow,
  authorizationRef,
  DEFAULT_NOTAM,
  type NotamInput,
} from '../src/notam/notam';
import type { FreqNav } from '../src/data/freq';
import type { LonLat } from '../src/geo/shapes';

const VOR: FreqNav = { id: 'AAA', type: 'VORTAC', name: 'Test', city: 'Test', lat: 29.5, lon: -82.3, varn: -6 };
const FAR: FreqNav = { id: 'BBB', type: 'VOR/DME', name: 'Far', city: 'Far', lat: 30.5, lon: -84.3, varn: -4 };

function at(from: FreqNav, nm: number, trueBrg: number): LonLat {
  return turf.destination([from.lon, from.lat], nm, trueBrg, { units: 'nauticalmiles' }).geometry.coordinates as LonLat;
}

function input(over: Partial<NotamInput> = {}): NotamInput {
  const start = new Date('2026-12-10T14:00:00Z');
  return {
    center: at(VOR, 10.5, 117),
    radiusM: 600,
    altitudeFt: 400,
    groundFt: 120,
    start,
    end: new Date(start.getTime() + 2 * 36e5),
    path: 'coa',
    mission: 'routine',
    los: 'VLOS',
    light: 'day',
    state: { ...DEFAULT_NOTAM, contactName: 'J. Pilot', contactPhone: '850-555-0100', aircraftId: 'fa3abc' },
    rpic: '',
    aircraftName: 'Skydio X10',
    navaids: [FAR, VOR],
    now: new Date('2026-12-08T15:00:00Z'),
    ...over,
  };
}

describe('NOTAM formats', () => {
  it('writes lat/long the way NOTAMs do', () => {
    expect(latLonCompact([-82.324806, 29.6516])).toBe('293906N0821929W');
    expect(latLonDms([-82.324806, 29.6516])).toBe('29°39\'06"N 082°19\'29"W');
    // Seconds that round up carry into minutes and degrees.
    expect(latLonCompact([-81.99999, 29.999999])).toBe('300000N0820000W');
  });

  it('rounds the radius up to 0.1 NM, never below 0.1', () => {
    expect(notamRadiusNm(1852 * 0.3)).toBe(0.3);
    expect(notamRadiusNm(1852 * 0.31)).toBe(0.4);
    expect(notamRadiusNm(50)).toBe(0.1);
  });

  it('turns a true bearing into a magnetic radial', () => {
    expect(magnetic(90, -6)).toBe(96); // west variation adds
    expect(magnetic(90, 4)).toBe(86); // east variation subtracts
    expect(magnetic(356, -4)).toBe(360);
    expect(magnetic(358, -6)).toBe(4);
  });

  it('gives a fix/radial/distance from the nearest VOR', () => {
    const f = frdFrom(VOR, at(VOR, 10.5, 117));
    expect(f.radial).toBe(123);
    expect(f.distNm).toBe(10.5);
    expect(f.text).toBe('AAA123010.5');
    const near = nearestFrd([FAR, VOR], at(VOR, 2, 270));
    expect(near[0].nav.id).toBe('AAA');
    expect(near[0].text).toBe('AAA276002.0');
  });

  it('writes NOTAM time groups in UTC', () => {
    expect(notamTime(new Date('2026-12-10T14:05:00Z'))).toBe('2612101405');
  });

  it('names the authorization FSS asks for', () => {
    expect(authorizationRef('coa')).toBe('2026-ESA-19059-COA');
    expect(authorizationRef('coa+cow')).toContain('CoW');
    expect(authorizationRef('part107')).toBe('14 CFR Part 107');
  });
});

describe('NOTAM filing window (COA C.1, C.4)', () => {
  const start = new Date('2026-12-10T14:00:00Z');
  it('opens 72 hours and closes 24 hours before the start', () => {
    expect(filingWindow(start, 'routine', new Date('2026-12-08T15:00:00Z')).status).toBe('clear');
    expect(filingWindow(start, 'routine', new Date('2026-12-06T15:00:00Z')).status).toBe('caution');
    expect(filingWindow(start, 'routine', new Date('2026-12-09T15:00:00Z')).status).toBe('stop');
  });
  it('lets emergency response file as soon as practical', () => {
    expect(filingWindow(start, 'emergency', new Date('2026-12-10T13:00:00Z')).status).toBe('caution');
    expect(filingWindow(start, 'emergency', new Date('2026-12-10T13:00:00Z')).text).toContain('C.4');
  });
});

describe('NOTAM draft', () => {
  it('fills in every field FSS asks for', () => {
    const d = notamDraft(input());
    const v = Object.fromEntries(d.fields.map((f) => [f.id, f.value]));
    expect(d.required).toBe('required');
    expect(v.frd).toBe('AAA123010.5');
    expect(v.radius).toBe('0.4');
    expect(v.alt).toBe('SFC-400FT AGL');
    expect(v.start).toBe('2026-12-10 1400Z');
    expect(v.end).toBe('2026-12-10 1600Z');
    expect(v.auth).toBe('2026-ESA-19059-COA');
    expect(v.aircraft).toBe('fa3abc');
    expect(v.contact).toBe('J. Pilot, 850-555-0100');
    expect(d.fields.find((f) => f.id === 'alt')!.note).toContain('600 ft MSL');
    expect(d.preview).toMatch(/^AIRSPACE UAS WI AN AREA DEFINED AS 0\.4NM RADIUS OF \d{6}N\d{7}W \(AAA123010\.5\) SFC-400FT AGL 2612101400-2612101600$/);
    expect(d.otherFrd[0].nav.id).toBe('BBB');
    expect(d.script).toContain('Authorization: 2026-ESA-19059-COA.');
    expect(d.notes.filter((n) => n.status !== 'clear')).toEqual([]);
  });

  it('uses the RPIC from the Brief when no filer is typed', () => {
    const d = notamDraft(input({ state: { ...DEFAULT_NOTAM, contactPhone: '1' }, rpic: 'R. Pilot' }));
    expect(d.fields.find((f) => f.id === 'contact')!.value).toBe('R. Pilot, 1');
  });

  it('flags what is missing or off', () => {
    const d = notamDraft(input({ navaids: null, start: null, end: null, altitudeFt: 450, state: { ...DEFAULT_NOTAM }, path: 'cow' }));
    const text = d.notes.map((n) => n.text).join(' ');
    expect(d.frd).toBeNull();
    expect(text).toContain('VOR list not loaded');
    expect(text).toContain('planned start');
    expect(text).toContain('phone');
    expect(text).toContain('400 ft');
    expect(d.preview).toContain('YYMMDDHHMM');
  });

  it('asks for one NOTAM per day when the window runs past midnight', () => {
    const start = new Date(2026, 11, 10, 22, 0);
    const d = notamDraft(input({ start, end: new Date(start.getTime() + 4 * 36e5) }));
    expect(d.notes.some((n) => n.text.includes('one NOTAM per day'))).toBe(true);
  });

  it('marks Part 107 as optional', () => {
    expect(notamDraft(input({ path: 'part107', altitudeFt: 450 })).required).toBe('optional');
  });

  it('mentions BVLOS and night in the activity', () => {
    const d = notamDraft(input({ los: 'BVLOS', light: 'night', mission: 'emergency' }));
    expect(d.fields.find((f) => f.id === 'activity')!.value).toBe('Florida Forest Service public aircraft UAS emergency response operations (BVLOS, night)');
  });
});

describe('NASR VOR builder', () => {
  const row = (o: Record<string, string>) => ({
    NAV_ID: 'GNV', NAV_TYPE: 'VORTAC', NAME: 'GATOR', CITY: 'GAINESVILLE', LAT_DECIMAL: '29.57', LONG_DECIMAL: '-82.36',
    MAG_VARN: '5', MAG_VARN_HEMIS: 'W', MAG_VARN_YEAR: '2025', NAV_STATUS: 'OPERATIONAL IFR', ...o,
  });
  it('keeps operating VORs with signed variation', () => {
    const nav = buildNavaids([
      row({}),
      row({ NAV_ID: 'XYZ', NAV_TYPE: 'NDB' }),
      row({ NAV_ID: 'OLD', NAV_STATUS: 'DECOMMISSIONED' }),
      row({ NAV_ID: 'FAR', LAT_DECIMAL: '45', LONG_DECIMAL: '-100' }),
      row({ NAV_ID: 'EST', NAV_TYPE: 'VOR/DME', MAG_VARN: '3', MAG_VARN_HEMIS: 'E' }),
    ]);
    expect(nav.map((n: FreqNav) => n.id)).toEqual(['GNV', 'EST']);
    expect(nav[0]).toMatchObject({ name: 'Gator', city: 'Gainesville', varn: -5 });
    expect(nav[1].varn).toBe(3);
  });
});

describe('NOTAM circle covers the buffer', () => {
  it('adds the buffer to a circle and encloses a buffered polygon', async () => {
    const { planGeometry, DEFAULT_PLAN } = await import('../src/plan');
    const c: LonLat = [-82.2, 29.5];
    const g = planGeometry({ ...structuredClone(DEFAULT_PLAN), shape: { kind: 'circle', center: c, radiusM: 500 } })!;
    expect(g.notam.center).toEqual(c);
    expect(g.notam.radiusM).toBeCloseTo(500 + g.buffer.totalM, 6);
    const poly: LonLat[] = [[-82.2, 29.5], [-82.19, 29.5], [-82.19, 29.51], [-82.2, 29.51]];
    const p = planGeometry({ ...structuredClone(DEFAULT_PLAN), shape: { kind: 'polygon', vertices: poly } })!;
    for (const v of turf.coordAll(p.buffered)) {
      expect(turf.distance(p.notam.center, v, { units: 'meters' })).toBeLessThanOrEqual(p.notam.radiusM + 0.01);
    }
  });
});
