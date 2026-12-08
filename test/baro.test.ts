import { describe, it, expect } from 'vitest';
import { indicatedAltitudeFt, impliedSettingHpa, baroReport } from '../src/weather/baro';
import { stationPressureHpa } from '../src/weather/physics';

describe('phone barometer arithmetic', () => {
  it('indicated altitude inverts station pressure', () => {
    for (const elev of [0, 100, 345, 1500]) {
      const p = stationPressureHpa(1016.6, elev);
      expect(indicatedAltitudeFt(p, 1016.6)).toBeCloseTo(elev, 3);
    }
  });

  it('standard pressure reads zero on 29.92', () => {
    expect(indicatedAltitudeFt(1013.25, 1013.25)).toBeCloseTo(0, 6);
  });

  it('implied setting recovers the altimeter setting at a known elevation', () => {
    const p = stationPressureHpa(1020, 200);
    expect(impliedSettingHpa(p, 200)).toBeCloseTo(1020, 6);
  });

  it('1 hPa near sea level is about 27-28 ft', () => {
    const d = indicatedAltitudeFt(1012, 1013.25) - indicatedAltitudeFt(1013, 1013.25);
    expect(d).toBeGreaterThan(26);
    expect(d).toBeLessThan(29);
  });

  it('report shows the offset from the ground', () => {
    const p = stationPressureHpa(1016, 150) - 1; // sensor reads 1 hPa low
    const r = baroReport(p, 1016, 150);
    expect(r.offsetFt!).toBeGreaterThan(20);
    expect(r.offsetFt!).toBeLessThan(35);
    expect(baroReport(p, null, null).indicatedMslFt).toBeNull();
    expect(baroReport(p, null, null).impliedSettingHpa).toBeNull();
  });
});
