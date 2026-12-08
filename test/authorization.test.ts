import { describe, expect, it } from 'vitest';
import * as turf from '@turf/turf';
import { checkAuthorization, docValidity, type AuthInput } from '../src/checks/authorization';
import { evaluate, type AirspaceFacts } from '../src/checks';
import { flightGeography, grow, type LonLat } from '../src/geo/shapes';
import { PROVISIONS } from '../src/rules/provisions';
import type { CheckContext } from '../src/checks/types';

const SITE: LonLat = [-84.5, 30.3];
const NOW = new Date('2026-12-07T15:00:00');
const hours = (h: number) => new Date(NOW.getTime() + h * 36e5);

function input(over: Partial<AuthInput> = {}): AuthInput {
  return {
    altitudeFt: 400,
    los: 'VLOS',
    light: 'day',
    mission: 'routine',
    nearStructure: 'none',
    pilot: 'uasp',
    supervisor: '',
    hasVO: false,
    flightStart: hours(48),
    notamNumber: '',
    choice: 'auto',
    notam: { center: SITE, radiusM: 500 },
    now: NOW,
    ...over,
  };
}

const classG: AirspaceFacts = {
  controlled: { flight: [], buffer: [] },
  uasfmMinFt: null,
  tfr: 'clear',
  regulatorySua: 'clear',
  coaStandoff: 'clear',
};
const classD = (uasfm: number | null): AirspaceFacts => ({ ...classG, controlled: { flight: ['D'], buffer: [] }, uasfmMinFt: uasfm, coaStandoff: 'stop' });

const card = (r: ReturnType<typeof checkAuthorization>, id: string) => r.checks.find((c) => c.id === id)!;
const path = (r: ReturnType<typeof checkAuthorization>, id: string) => r.paths.find((p) => p.id === id)!;

describe('authorization path', () => {
  it('picks the COA for a VLOS day flight in Class G, and requires a NOTAM', () => {
    const r = checkAuthorization(input(), classG);
    expect(r.recommended).toBe('coa');
    expect(r.path).toBe('coa');
    expect(card(r, 'auth-path').status).toBe('clear');
    expect(r.notam).toBe('required');
    expect(path(r, 'cow').status).toBe('clear');
    expect(path(r, 'part107').status).toBe('clear');
  });

  it('moves BVLOS to the CoW and caps it at 200 ft in Class G', () => {
    const high = checkAuthorization(input({ los: 'BVLOS', altitudeFt: 300, hasVO: true }), classG);
    expect(path(high, 'coa').status).toBe('stop');
    expect(path(high, 'cow').status).toBe('stop');
    expect(path(high, 'part107').status).toBe('stop');
    expect(high.recommended).toBeNull();

    const ok = checkAuthorization(input({ los: 'BVLOS', altitudeFt: 200, hasVO: true }), classG);
    expect(ok.recommended).toBe('cow');
    expect(path(ok, 'cow').maxAltFt).toBe(200);
    expect(ok.notam).toBe('required');
  });

  it('allows BVLOS above 200 ft within 50 ft of an object in Class G only', () => {
    const g = checkAuthorization(input({ los: 'BVLOS', altitudeFt: 300, hasVO: true, nearStructure: 'within50' }), classG);
    expect(g.recommended).toBe('cow');
    const d = checkAuthorization(input({ los: 'BVLOS', altitudeFt: 300, hasVO: true, nearStructure: 'within50' }), classD(400));
    expect(path(d, 'cow').status).toBe('stop');
    expect(path(d, 'cow').maxAltFt).toBe(200);
  });

  it('uses the CoW at or below the UASFM ceiling in Class D, with Part 107 and LAANC as the alternative', () => {
    const r = checkAuthorization(input({ altitudeFt: 200 }), classD(200));
    expect(path(r, 'coa').status).toBe('stop');
    expect(r.recommended).toBe('cow');
    expect(path(r, 'cow').maxAltFt).toBe(200);
    // CoW 21 note for the COA H ring the CoW does not use
    expect(path(r, 'cow').status).toBe('caution');
    expect(path(r, 'part107').status).toBe('caution');
    expect(path(r, 'part107').issues.some((i) => i.text.includes('LAANC'))).toBe(true);

    const over = checkAuthorization(input({ altitudeFt: 300 }), classD(200));
    expect(path(over, 'cow').status).toBe('stop');
    expect(path(over, 'part107').status).toBe('stop');
  });

  it('points to an ATO COA, or an SGI for emergencies, when nothing fits', () => {
    const routine = checkAuthorization(input({ altitudeFt: 200 }), classD(null));
    expect(routine.recommended).toBeNull();
    expect(card(routine, 'auth-path').status).toBe('stop');
    expect(card(routine, 'auth-path').findings[0].text).toContain('ATO COA');

    const emergency = checkAuthorization(input({ altitudeFt: 200, mission: 'emergency' }), classD(null));
    expect(card(emergency, 'auth-path').findings[0].text).toContain('SGI');
  });

  it('uses the CoW inside a COA H standoff ring in Class G', () => {
    const r = checkAuthorization(input(), { ...classG, coaStandoff: 'stop' });
    expect(path(r, 'coa').status).toBe('stop');
    expect(r.recommended).toBe('cow');
  });

  it('marks paths unknown when airspace data is missing', () => {
    const r = checkAuthorization(input(), null);
    expect(path(r, 'coa').status).toBe('unknown');
    expect(r.recommended).toBe('coa');
    expect(card(r, 'auth-path').status).toBe('unknown');
  });

  it('flags a TFR and regulatory SUA under every path', () => {
    const r = checkAuthorization(input(), { ...classG, tfr: 'stop', regulatorySua: 'stop' });
    expect(r.path).toBe('coa');
    const c = card(r, 'auth-path');
    expect(c.status).toBe('stop');
    expect(c.findings.some((f) => f.text.startsWith('Inside a TFR'))).toBe(true);
    expect(c.findings.some((f) => f.text.includes('restricted or prohibited'))).toBe(true);
  });

  it('rules out Part 107 for aerial ignition', () => {
    const r = checkAuthorization(input({ mission: 'ignition', hasVO: true, choice: 'part107' }), classG);
    expect(path(r, 'part107').status).toBe('stop');
    expect(card(r, 'auth-path').status).toBe('stop');
    expect(r.recommended).toBe('coa');
  });

  it('needs a VO for night flights under the COA', () => {
    expect(path(checkAuthorization(input({ light: 'night' }), classG), 'coa').status).toBe('stop');
    expect(path(checkAuthorization(input({ light: 'night', hasVO: true }), classG), 'coa').status).toBe('clear');
  });

  it('does not allow BVLOS under COA + CoW (most restrictive provision, CoW 9)', () => {
    const r = checkAuthorization(input({ los: 'BVLOS', altitudeFt: 200, hasVO: true, choice: 'coa+cow' }), classG);
    expect(path(r, 'coa+cow').status).toBe('stop');
    const vlos = checkAuthorization(input({ altitudeFt: 400, choice: 'coa+cow' }), classG);
    expect(path(vlos, 'coa+cow').status).toBe('clear');
    expect(path(vlos, 'coa+cow').needs.some((n) => n.includes('ADS-B'))).toBe(true);
  });
});

describe('crew rules', () => {
  it('requires a two-person crew for ELOS, BVLOS, night and ignition', () => {
    for (const over of [{ los: 'ELOS' as const }, { los: 'BVLOS' as const }, { light: 'night' as const }, { mission: 'ignition' as const }]) {
      expect(card(checkAuthorization(input(over), classG), 'auth-crew').status).toBe('stop');
      expect(card(checkAuthorization(input({ ...over, hasVO: true }), classG), 'auth-crew').status).not.toBe('stop');
    }
    expect(card(checkAuthorization(input(), classG), 'auth-crew').status).toBe('clear');
  });

  it('blocks trainee-led complex or emergency missions without a supervisor', () => {
    expect(card(checkAuthorization(input({ pilot: 'trainee', los: 'BVLOS', hasVO: true }), classG), 'auth-crew').status).toBe('stop');
    expect(card(checkAuthorization(input({ pilot: 'trainee', los: 'BVLOS', hasVO: true, supervisor: 'J. Smith' }), classG), 'auth-crew').status).toBe('clear');
    expect(card(checkAuthorization(input({ pilot: 'trainee', mission: 'emergency' }), classG), 'auth-crew').status).toBe('stop');
    expect(card(checkAuthorization(input({ pilot: 'trainee', mission: 'training' }), classG), 'auth-crew').status).toBe('clear');
    expect(card(checkAuthorization(input({ pilot: 'trainee' }), classG), 'auth-crew').status).toBe('caution');
  });
});

describe('NOTAM', () => {
  it('passes when the NOTAM filed box is ticked, with or without a number', () => {
    const late = card(checkAuthorization(input({ flightStart: hours(12), notamFiled: true }), classG), 'auth-notam');
    expect(late.status).toBe('clear');
    expect(late.summary).toMatch(/^NOTAM filed\./);
    const routine = card(checkAuthorization(input({ flightStart: hours(48), notamFiled: true }), classG), 'auth-notam');
    expect(routine.status).toBe('clear');
    expect(card(checkAuthorization(input({ flightStart: hours(48), notamFiled: true, notamNumber: '12/345' }), classG), 'auth-notam').summary).toContain('filed as 12/345');
    expect(card(checkAuthorization(input({ flightStart: hours(48), notamFiled: false }), classG), 'auth-notam').status).toBe('caution');
  });

  it('is optional under Part 107', () => {
    const r = checkAuthorization(input({ choice: 'part107' }), classG);
    expect(r.notam).toBe('optional');
    expect(card(r, 'auth-notam').status).toBe('clear');
  });

  it('shows the 24 to 72 hour window for routine COA flights', () => {
    expect(card(checkAuthorization(input({ flightStart: hours(48) }), classG), 'auth-notam').summary).toMatch(/^File now/);
    expect(card(checkAuthorization(input({ flightStart: hours(100) }), classG), 'auth-notam').summary).toMatch(/^Filing opens/);
    expect(card(checkAuthorization(input({ flightStart: hours(12) }), classG), 'auth-notam').status).toBe('stop');
    expect(card(checkAuthorization(input({ flightStart: null }), classG), 'auth-notam').status).toBe('caution');
  });

  it('uses the first-responder exception for emergencies, and clears once filed', () => {
    const e = card(checkAuthorization(input({ mission: 'emergency', flightStart: hours(1) }), classG), 'auth-notam');
    expect(e.status).toBe('caution');
    expect(e.summary).toContain('C.4');
    expect(card(checkAuthorization(input({ notamNumber: '12/345' }), classG), 'auth-notam').status).toBe('clear');
  });

  it('gives the point and radius to file', () => {
    const c = card(checkAuthorization(input(), classG), 'auth-notam');
    expect(c.findings.some((f) => f.text.startsWith('File as a point and radius: 30.3000, -84.5000, 0.3 NM'))).toBe(true);
  });
});

describe('authorization documents', () => {
  it('warns within 90 days of expiry and blocks after', () => {
    expect(docValidity('COA', new Date('2027-06-01T12:00:00')).status).toBe('clear');
    expect(docValidity('COA', new Date('2028-08-01T12:00:00')).status).toBe('caution');
    expect(docValidity('COA', new Date('2028-10-20T12:00:00')).status).toBe('stop');
    expect(docValidity('COA', new Date('2026-10-01T12:00:00')).status).toBe('stop');
    const r = checkAuthorization(input({ flightStart: new Date('2028-11-01T12:00:00') }), classG);
    expect(path(r, 'coa').status).toBe('stop');
    expect(r.recommended).toBe('cow');
  });
});

describe('airspace facts', () => {
  it('reports controlled airspace and the lowest UASFM ceiling from the airspace checks', () => {
    const flight = flightGeography({ kind: 'circle', center: SITE, radiusM: 500 });
    const ctx: CheckContext = {
      flight,
      buffered: grow(flight, 150),
      center: SITE,
      altitudeFt: 200,
      groundFt: 50,
      groundAssumed: false,
      deconflictNm: 5,
      now: NOW,
    };
    const d = turf.circle(SITE, 4, { units: 'nauticalmiles', properties: { CLASS: 'D', LOWER_VAL: 0, LOWER_CODE: 'SFC', UPPER_VAL: 2500, UPPER_CODE: 'MSL', NAME: 'TEST D' } });
    const cell = turf.bboxPolygon(turf.bbox(turf.circle(SITE, 1, { units: 'nauticalmiles' })), { properties: { CEILING: 100 } });
    const r = evaluate(ctx, {
      classAirspace: [d],
      sua: [],
      mtr: [],
      airports: [],
      uasfm: [cell],
      obstacles: [],
      tfr: { features: [], fetchedAt: NOW.toISOString(), source: 'live' },
    });
    expect(r.facts.controlled?.flight).toEqual(['D']);
    expect(r.facts.uasfmMinFt).toBe(100);
    const a = checkAuthorization(input({ altitudeFt: 200 }), r.facts);
    expect(path(a, 'cow').maxAltFt).toBe(100);
    expect(path(a, 'cow').status).toBe('stop');
  });
});

describe('rule text', () => {
  it('every authorization card and path cites known provisions', () => {
    const variants: Partial<AuthInput>[] = [{}, { los: 'BVLOS', light: 'night', mission: 'ignition', pilot: 'trainee' }, { mission: 'emergency', choice: 'coa+cow' }, { choice: 'part107', light: 'twilight' }];
    for (const v of variants) {
      const r = checkAuthorization(input(v), classG);
      const ids = [...r.checks.flatMap((c) => c.rules), ...r.paths.flatMap((p) => p.rules)];
      for (const id of ids) expect(PROVISIONS[id], id).toBeDefined();
    }
  });
});
