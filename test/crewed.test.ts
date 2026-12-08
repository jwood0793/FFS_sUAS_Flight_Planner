import { describe, expect, it } from 'vitest';
import * as turf from '@turf/turf';
import { checkCrewed, DEFAULT_CREWED, ROTOR_NM, liveTrafficLink, ftaApplies, type CrewedInput, type CrewedState } from '../src/checks/crewed';
import { suggest, type RiskInput } from '../src/brief/risk';
import { flightGeography, grow, type LonLat } from '../src/geo/shapes';
import { PROVISIONS } from '../src/rules/provisions';
import type { AirspaceReport } from '../src/checks';

const SITE: LonLat = [-84.5, 30.3];
const flight = flightGeography({ kind: 'circle', center: SITE, radiusM: 400 });
const buffered = grow(flight, 150);

/** A point the given distance (NM) east of the area edge. */
function eastOfEdge(nm: number): LonLat {
  return turf.destination(SITE, nm * 1852 + 400, 90, { units: 'meters' }).geometry.coordinates as LonLat;
}

function run(state: Partial<CrewedState>, over: Partial<CrewedInput> = {}) {
  return checkCrewed({
    state: { ...DEFAULT_CREWED, ...state },
    mission: 'routine',
    path: 'coa',
    tfrOverArea: 'clear',
    flight,
    buffered,
    center: SITE,
    ...over,
  });
}

const texts = (r: ReturnType<typeof run>) => r.findings.map((f) => `${f.status}: ${f.text}`);

describe('crewed aircraft coordination', () => {
  it('asks the pilot to find out what is flying when nothing is set', () => {
    const r = run({});
    expect(r.status).toBe('caution');
    expect(r.summary).toMatch(/Find out/);
  });

  it('is clear when no crewed aircraft are reported under the COA', () => {
    const r = run({ onScene: 'none' });
    expect(r.status).toBe('clear');
    expect(r.present).toBe(false);
  });

  it('stops a non-emergency flight alongside crewed aircraft (POL V.1.g)', () => {
    for (const mission of ['routine', 'training', 'ignition'] as const) {
      const r = run({ onScene: 'rotor' }, { mission });
      expect(r.status).toBe('stop');
      expect(r.summary).toMatch(/V\.1\.g/);
    }
  });

  it('treats a wildfire burnout as an emergency, but not a prescribed burn', () => {
    const rx = run({ onScene: 'fixed', deconflicted: true, separation: 'altitude' }, { mission: 'ignition' });
    expect(rx.status).toBe('stop');
    expect(rx.emergency).toBe(false);
    const burnout = run({ onScene: 'fixed', deconflicted: true, separation: 'altitude', burnout: true }, { mission: 'ignition' });
    expect(burnout.emergency).toBe(true);
    expect(burnout.status).toBe('caution');
    expect(texts(burnout).some((t) => /^clear: Fixed-wing/.test(t))).toBe(true);
  });

  it('on an emergency, fixed-wing needs an enforced TFR or IC deconfliction (POL V.1.h)', () => {
    expect(run({ onScene: 'fixed', separation: 'altitude' }, { mission: 'emergency' }).status).toBe('stop');
    const decon = run({ onScene: 'fixed', deconflicted: true, separation: 'altitude' }, { mission: 'emergency' });
    expect(decon.status).toBe('caution'); // FTA clearance reminder stays
    expect(texts(decon).some((t) => /^clear: Fixed-wing.*deconflicted/.test(t))).toBe(true);
    const tfr = run({ onScene: 'fixed', separation: 'altitude' }, { mission: 'emergency', tfrOverArea: 'stop' });
    expect(texts(tfr).some((t) => /^clear: Fixed-wing.*TFR covers/.test(t))).toBe(true);
    expect(tfr.findings.some((f) => /controlling aircraft/.test(f.detail ?? ''))).toBe(true);
  });

  it('on an emergency, helicopters also need 2 NM, measured from Helo pins (POL V.1.i)', () => {
    const near = run({ onScene: 'rotor', deconflicted: true, separation: 'geographic', helo: [{ name: 'Dip site', at: eastOfEdge(1.2) }] }, { mission: 'emergency' });
    expect(near.status).toBe('stop');
    expect(near.helo[0].toFlightM).toBeLessThan(ROTOR_NM * 1852);
    const far = run({ onScene: 'rotor', deconflicted: true, separation: 'geographic', helo: [{ name: 'Dip site', at: eastOfEdge(3) }] }, { mission: 'emergency' });
    expect(far.status).toBe('caution');
    expect(texts(far).some((t) => /^clear: Dip site .* outside 2 NM/.test(t))).toBe(true);
    const noPins = run({ onScene: 'rotor', deconflicted: true, separation: 'geographic' }, { mission: 'emergency' });
    expect(texts(noPins).some((t) => /Confirm with Air Ops/.test(t))).toBe(true);
  });

  it('flags a Helo pin within 2 NM as caution when no helicopters are on scene, and buffer-only as caution', () => {
    const r = run({ onScene: 'none', helo: [{ name: 'Helo 1', at: eastOfEdge(1) }] });
    expect(r.status).toBe('caution');
    const buf = run({ onScene: 'none', helo: [{ name: 'Helo 1', at: eastOfEdge(ROTOR_NM + 0.04) }] });
    expect(texts(buf).some((t) => /only the buffer/.test(t))).toBe(true);
  });

  it('wants a separation plan when crewed aircraft are present', () => {
    const r = run({ onScene: 'fixed', deconflicted: true }, { mission: 'emergency' });
    expect(texts(r).some((t) => /^caution: Agree a separation plan/.test(t))).toBe(true);
  });

  it('requires ADS-B In under the CoW (CoW 34) and adds the CoW 37 reporting note', () => {
    const r = run({ onScene: 'none' }, { path: 'coa+cow' });
    expect(r.status).toBe('stop');
    expect(r.usesCow).toBe(true);
    const ok = run({ onScene: 'none', adsbIn: 'receiver' }, { path: 'cow' });
    expect(ok.status).toBe('clear');
    expect(texts(ok).some((t) => /500 ft/.test(t))).toBe(true);
    expect(texts(run({ onScene: 'none' })).some((t) => /500 ft/.test(t))).toBe(false);
  });

  it('asks for IC approval when another UAS is nearby on an emergency (POL V.1.j)', () => {
    const r = run({ onScene: 'none', otherUas: 'yes' }, { mission: 'emergency' });
    expect(texts(r).some((t) => /IC approval/.test(t))).toBe(true);
  });

  it('links a live traffic map centered on the area', () => {
    expect(liveTrafficLink(SITE).href).toBe('https://globe.adsb.lol/?lat=30.3000&lon=-84.5000&zoom=11');
  });

  it('cites only rules that exist', () => {
    for (const id of run({}).rules) expect(PROVISIONS[id], id).toBeDefined();
  });
});

describe('risk hazard 1 uses the crewed aircraft check', () => {
  const report: AirspaceReport = {
    overall: 'clear',
    facts: { controlled: { flight: [], buffer: [] }, uasfmMinFt: null, tfr: 'clear', regulatorySua: 'clear', coaStandoff: 'clear' },
    checks: [{ id: 'deconfliction', title: 'x', status: 'clear', summary: '', findings: [], rules: [] }],
    corridors: [],
    rings: [],
    airports: [],
  };
  const base: RiskInput = {
    altitudeFt: 300, los: 'VLOS', light: 'day', mission: 'emergency', pilot: 'uasp', nearStructure: 'none', ground: 'remote',
    flight, buffered, center: SITE, lrz: [SITE], deconflictNm: 5, report, weather: null,
  };
  it('raises likelihood to Probable with aircraft on scene and Frequent with helicopter work inside 2 NM', () => {
    expect(suggest('crewed', base).likelihood).toBe(3);
    const present = run({ onScene: 'fixed', deconflicted: true }, { mission: 'emergency' });
    expect(suggest('crewed', { ...base, crewed: present }).likelihood).toBe(4);
    const close = run({ onScene: 'rotor', deconflicted: true, helo: [{ name: 'Dip', at: eastOfEdge(0.5) }] }, { mission: 'emergency' });
    const s = suggest('crewed', { ...base, crewed: close });
    expect(s.likelihood).toBe(5);
    expect(s.reasons.join(' ')).toMatch(/Dip/);
  });
});

describe('Fire Traffic Area (NWCG PMS 515)', () => {
  it('applies to wildfires and burnouts, not prescribed burns or other emergencies', () => {
    expect(ftaApplies('emergency', { burnout: false, otherEmergency: false })).toBe(true);
    expect(ftaApplies('emergency', { burnout: false, otherEmergency: true })).toBe(false);
    expect(ftaApplies('ignition', { burnout: true, otherEmergency: false })).toBe(true);
    expect(ftaApplies('ignition', { burnout: false, otherEmergency: false })).toBe(false);
    expect(ftaApplies('routine', { burnout: false, otherEmergency: false })).toBe(false);
  });

  it('on a wildfire with no aircraft, asks for the Dispatch/IC check and a blind call, and notes the rings', () => {
    const r = run({ onScene: 'none' }, { mission: 'emergency' });
    expect(r.fta).toBe(true);
    expect(r.status).toBe('caution');
    expect(texts(r).join('\n')).toMatch(/caution: No aircraft on the fire yet.*blind call/);
    expect(texts(r).join('\n')).toMatch(/12 NM initial contact ring and 7 NM/);
  });

  it('stays clear with no aircraft on a non-fire emergency or a routine flight', () => {
    expect(run({ onScene: 'none', otherEmergency: true }, { mission: 'emergency' }).status).toBe('clear');
    expect(run({ onScene: 'none' }).status).toBe('clear');
  });

  it('words the clearance step without the FTA on a non-fire emergency', () => {
    const fire = run({ onScene: 'rotor', deconflicted: true, separation: 'time' }, { mission: 'emergency' });
    expect(texts(fire).join('\n')).toMatch(/Fire Traffic Area: contact aerial supervision/);
    const other = run({ onScene: 'rotor', deconflicted: true, separation: 'time', otherEmergency: true }, { mission: 'emergency' });
    expect(texts(other).join('\n')).not.toMatch(/Fire Traffic Area/);
    expect(texts(other).join('\n')).toMatch(/get clearance before launch/);
  });
});
