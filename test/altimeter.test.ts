import { describe, expect, it } from 'vitest';
import {
  parseAltimeterSetting,
  altimeterReport,
  nearestAltimeter,
  settingErrorFt,
  mslToAgl,
  aglToMsl,
  isaTempF,
  inHgToHpa,
} from '../src/weather/altimeter';
import { PROVISIONS } from '../src/rules/provisions';

const ok = (t: string) => {
  const r = parseAltimeterSetting(t);
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe('parseAltimeterSetting', () => {
  it('reads inches in the usual forms', () => {
    for (const t of ['30.02', ' 30.02 ', 'A3002', '3002', '30.02 inHg', '30.02"']) {
      const r = ok(t);
      expect(r.unit).toBe('inHg');
      expect(r.inHg).toBeCloseTo(30.02, 5);
      expect(r.hpa).toBeCloseTo(1016.6, 1);
    }
  });
  it('reads hectopascals', () => {
    for (const t of ['1016', 'Q1016', '1016 hPa', '1016mb', '1016.2']) {
      const r = ok(t);
      expect(r.unit).toBe('hPa');
      expect(r.hpa).toBeCloseTo(Number(t.replace(/[^\d.]/g, '')), 5);
    }
    expect(ok('Q0995').hpa).toBe(995);
  });
  it('refuses blanks, junk and out-of-range values', () => {
    for (const t of ['', 'abc', '25.00', '32.10', '1200', '800', 'A2500']) expect(parseAltimeterSetting(t).ok).toBe(false);
  });
});

describe('altimeterReport', () => {
  it('matches the standard atmosphere at sea level', () => {
    const r = altimeterReport({ settingHpa: 1013.25, tempF: 59, dewF: null, groundFt: 0, maxAglFt: 400 });
    expect(r.stationInHg).toBeCloseTo(29.92, 2);
    expect(Math.abs(r.pressureAltFt)).toBeLessThan(5);
    expect(Math.abs(r.densityAltGroundFt!)).toBeLessThan(30);
    expect(r.densityAltTopFt! - r.densityAltGroundFt!).toBe(400);
    expect(r.maxMslFt).toBe(400);
    expect(r.tempDevF).toBeCloseTo(0, 5);
  });

  it('gives the rule-of-thumb pressure altitude: (29.92 - setting) x 1000 + elevation', () => {
    const r = altimeterReport({ settingHpa: inHgToHpa(30.12), tempF: null, dewF: null, groundFt: 200, maxAglFt: 400 });
    // Rule of thumb: (29.92 - 30.12) * 1000 + 200 = 0 ft.
    expect(Math.abs(r.pressureAltFt)).toBeLessThan(25);
    expect(r.pressureAltTopFt).toBeCloseTo(r.pressureAltFt + 400, 5);
    expect(r.densityAltGroundFt).toBeNull();
    expect(r.densityAltTopFt).toBeNull();
    expect(r.maxMslFt).toBe(600);
  });

  it('gives a high density altitude on a hot, humid Florida afternoon', () => {
    // 95°F, dew 75°F, 29.92, 100 ft: E6B dry DA is about 2,300 ft; humidity adds a few hundred.
    const dry = altimeterReport({ settingHpa: inHgToHpa(29.92), tempF: 95, dewF: null, groundFt: 100, maxAglFt: 400 });
    const wet = altimeterReport({ settingHpa: inHgToHpa(29.92), tempF: 95, dewF: 75, groundFt: 100, maxAglFt: 400 });
    expect(dry.densityAltGroundFt!).toBeGreaterThan(2100);
    expect(dry.densityAltGroundFt!).toBeLessThan(2600);
    expect(wet.densityAltGroundFt! - dry.densityAltGroundFt!).toBeGreaterThan(200);
    expect(wet.densityAltGroundFt! - dry.densityAltGroundFt!).toBeLessThan(700);
  });

  it('caps the dew point at the temperature', () => {
    const a = altimeterReport({ settingHpa: 1013.25, tempF: 70, dewF: 90, groundFt: 0, maxAglFt: 0 });
    const b = altimeterReport({ settingHpa: 1013.25, tempF: 70, dewF: 70, groundFt: 0, maxAglFt: 0 });
    expect(a.densityAltGroundFt).toBeCloseTo(b.densityAltGroundFt!, 5);
  });
});

describe('helpers', () => {
  it('converts MSL and AGL', () => {
    expect(mslToAgl(2000, 120)).toBe(1880);
    expect(aglToMsl(400, 120)).toBe(520);
  });
  it('gives standard temperature', () => {
    expect(isaTempF(0)).toBeCloseTo(59, 5);
    expect(isaTempF(1000)).toBeCloseTo(55.4, 1);
  });
  it('gives about 1,000 ft of error per inch of setting, high when set too high', () => {
    const e = settingErrorFt(inHgToHpa(30.12), inHgToHpa(30.02), 100);
    expect(e).toBeGreaterThan(80);
    expect(e).toBeLessThan(110);
    expect(settingErrorFt(inHgToHpa(29.92), inHgToHpa(30.02), 100)).toBeLessThan(-80);
  });
  it('finds the nearest METAR with a setting within range', () => {
    const base = { obsTime: 0, tempC: 20, dewC: 10, elevFt: 50 };
    const metars = [
      { ...base, id: 'KFAR', at: [-84.0, 30.44] as [number, number], altimHpa: 1015 },
      { ...base, id: 'KNOA', at: [-84.29, 30.44] as [number, number], altimHpa: null },
      { ...base, id: 'KTLH', at: [-84.35, 30.4] as [number, number], altimHpa: 1016 },
    ];
    const m = nearestAltimeter(metars, [-84.28, 30.44]);
    expect(m?.id).toBe('KTLH');
    expect(nearestAltimeter(metars, [-80, 27])).toBeNull();
  });
  it('has the rule text behind the Why? button', () => {
    expect(PROVISIONS['FAA-altimeter']).toBeTruthy();
  });
});
