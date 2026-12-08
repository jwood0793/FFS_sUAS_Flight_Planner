import { describe, expect, it } from 'vitest';
import * as turf from '@turf/turf';
import type { Feature, Point } from 'geojson';
import { HAZARDS, assess, riskLevel, suggest, approvalFor, type RiskInput, type HazardEntry } from '../src/brief/risk';
import { buildBrief, readiness, briefSignature, briefText, clearSection, clearHazards, clearRisk, reportAltitudeMsl, radioScripts, DEFAULT_BRIEF, type BriefContext, type BriefState } from '../src/brief/brief';
import { FIELD_REFERENCE } from '../src/ui/fieldRef';
import { checkAuthorization, type AuthInput } from '../src/checks/authorization';
import type { AirspaceReport } from '../src/checks';
import type { Airport } from '../src/checks/airports';
import type { CheckResult, Status } from '../src/checks/types';
import type { WeatherReport } from '../src/checks/weather';
import { flightGeography, grow, type LonLat } from '../src/geo/shapes';
import { PROVISIONS } from '../src/rules/provisions';
import { toKml } from '../src/geo/kml';
import { checkCrewed, DEFAULT_CREWED, type CrewedState } from '../src/checks/crewed';
import { frequencyPlan } from '../src/checks/frequencies';

const SITE: LonLat = [-84.5, 30.3];
const NOW = new Date('2026-12-07T15:00:00');
const flight = flightGeography({ kind: 'circle', center: SITE, radiusM: 400 });
const buffered = grow(flight, 150);

const chk = (id: string, status: Status, extra: Partial<CheckResult> = {}): CheckResult => ({ id, title: id, status, summary: `${id} ${status}`, findings: [], rules: [], ...extra });

function airport(ident: string, at: LonLat, type = 'AD'): Airport {
  return { ident, name: ident, type, typeText: type === 'HP' ? 'Heliport' : 'Airport', publicUse: true, instrument: false, towered: false, military: false, closed: false, point: turf.point(at) as Feature<Point> };
}

function report(over: Partial<Record<string, Status>> = {}, airports: Airport[] = []): AirspaceReport {
  const ids = ['tfr', 'sua', 'class', 'uasfm', 'standoff', 'mtr', 'deconfliction', 'obstacles'];
  return {
    overall: 'clear',
    facts: { controlled: { flight: [], buffer: [] }, uasfmMinFt: null, tfr: 'clear', regulatorySua: 'clear', coaStandoff: 'clear' },
    checks: ids.map((id) => chk(id, over[id] ?? 'clear')),
    corridors: [],
    rings: [],
    airports,
  };
}

function weather(over: Partial<Record<string, Status>> = {}): WeatherReport {
  const ids = ['daylight', 'wind-surface', 'wind-aloft', 'density', 'visibility', 'precip', 'smoke'];
  return { overall: 'clear', checks: ids.map((id) => chk(id, over[id] ?? 'clear')), sun: {} as never, light: {} as never };
}

function riskInput(over: Partial<RiskInput> = {}): RiskInput {
  return {
    altitudeFt: 300,
    los: 'VLOS',
    light: 'day',
    mission: 'routine',
    pilot: 'uasp',
    nearStructure: 'none',
    ground: 'remote',
    flight,
    buffered,
    center: SITE,
    lrz: [SITE],
    deconflictNm: 5,
    report: report(),
    weather: weather(),
    ...over,
  };
}

function authIn(over: Partial<AuthInput> = {}): AuthInput {
  return {
    altitudeFt: 300, los: 'VLOS', light: 'day', mission: 'routine', nearStructure: 'none', pilot: 'uasp', supervisor: '', hasVO: false,
    flightStart: new Date(NOW.getTime() + 48 * 36e5), notamNumber: '', choice: 'auto', notam: { center: SITE, radiusM: 400 }, now: NOW, ...over,
  };
}

/** Every hazard scored with the app's suggestion, as a pilot tapping "Use" on each would. */
const allReviewed = (input: RiskInput = riskInput()): Record<string, HazardEntry> =>
  Object.fromEntries(HAZARDS.map((h) => { const s = suggest(h.id, input); return [h.id, { severity: s.severity, likelihood: s.likelihood, mitigations: [], custom: '' }]; }));

describe('risk matrix', () => {
  it('matches the scope doc table', () => {
    const table: Record<number, string[]> = {
      5: ['medium', 'high', 'extreme', 'extreme'],
      4: ['low', 'medium', 'high', 'extreme'],
      3: ['low', 'medium', 'high', 'high'],
      2: ['low', 'low', 'medium', 'high'],
      1: ['low', 'low', 'low', 'medium'],
    };
    for (const l of [1, 2, 3, 4, 5] as const) for (const s of [1, 2, 3, 4] as const) expect(riskLevel(s, l)).toBe(table[l][s - 1]);
  });

  it('sets who accepts each level', () => {
    expect(approvalFor('low', 'routine').who).toBe('RPIC');
    expect(approvalFor('medium', 'routine').text).toMatch(/briefed/);
    expect(approvalFor('high', 'routine').who).toBe('UAS Operations Manager');
    expect(approvalFor('high', 'ignition').who).toMatch(/Burn Boss/);
    expect(approvalFor('high', 'emergency').who).toMatch(/Incident Commander/);
    expect(approvalFor('extreme', 'routine').text).toMatch(/No-go/);
  });

  it('has 12 hazards in the SORA groups from the scope doc', () => {
    expect(HAZARDS.map((h) => h.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const g = (grp: string) => HAZARDS.filter((h) => h.group === grp).map((h) => h.n);
    expect(g('air')).toEqual([1, 2]);
    expect(g('ground')).toEqual([6, 7, 12]);
    expect(g('ops')).toEqual([3, 4, 5, 8, 9, 10, 11]);
  });

  it('points every hazard at rules that exist', () => {
    for (const h of HAZARDS) for (const r of h.rules) expect(PROVISIONS[r], `${h.id} -> ${r}`).toBeDefined();
  });
});

describe('risk suggestions', () => {
  it('rates a quiet routine VLOS day flight Medium overall (crewed aircraft is catastrophic even when improbable)', () => {
    const a = assess(riskInput(), allReviewed());
    expect(a.hazards.find((h) => h.def.id === 'crewed')!.level).toBe('medium');
    expect(a.hazards.find((h) => h.def.id === 'mtr-sua-tfr')!.suggestion.na).toBe(true);
    expect(a.groups).toEqual({ air: 'medium', ground: 'low', ops: 'low' });
    expect(a.overall).toBe('medium');
    expect(a.complete).toBe(true);
  });

  it('raises crewed-aircraft likelihood for an airport within 1 SM and controlled airspace', () => {
    const near = airport('X01', turf.destination(SITE, 1.0, 90, { units: 'kilometers' }).geometry.coordinates as LonLat);
    const r = report({}, [near]);
    expect(suggest('crewed', riskInput({ report: r })).likelihood).toBe(3);
    r.facts.controlled = { flight: ['D'], buffer: [] };
    const s = suggest('crewed', riskInput({ report: r }));
    expect(s.likelihood).toBe(4);
    expect(riskLevel(s.severity, s.likelihood)).toBe('extreme');
  });

  it('treats a TFR stop as Probable and missing data as Occasional', () => {
    expect(suggest('mtr-sua-tfr', riskInput({ report: report({ tfr: 'stop' }) })).likelihood).toBe(4);
    expect(suggest('mtr-sua-tfr', riskInput({ report: report({ mtr: 'unknown' }) })).likelihood).toBe(3);
    expect(suggest('obstacles', riskInput({ report: report({ obstacles: 'unknown' }) })).likelihood).toBe(3);
  });

  it('maps weather results onto wind and visibility hazards', () => {
    expect(suggest('wind', riskInput({ weather: weather({ 'wind-aloft': 'stop' }) })).likelihood).toBe(5);
    expect(suggest('wind', riskInput({ weather: weather({ 'wind-surface': 'caution' }) })).likelihood).toBe(3);
    expect(suggest('wind', riskInput({ weather: null })).likelihood).toBe(3);
    expect(suggest('visibility', riskInput({ mission: 'ignition' })).likelihood).toBe(3);
  });

  it('scores complexity, link loss and fire from the mission', () => {
    expect(suggest('complexity', riskInput({ los: 'BVLOS', light: 'night', pilot: 'trainee' })).likelihood).toBe(4);
    const far = flightGeography({ kind: 'corridor', waypoints: [SITE, turf.destination(SITE, 3, 0, { units: 'kilometers' }).geometry.coordinates as LonLat], widthM: 100 });
    const link = suggest('link', riskInput({ los: 'BVLOS', flight: far, buffered: grow(far, 100) }));
    expect(link.likelihood).toBe(4);
    expect(link.severity).toBe(3);
    expect(suggest('fire', riskInput({ mission: 'ignition' }))).toMatchObject({ severity: 4, likelihood: 3 });
    expect(suggest('fire', riskInput()).na).toBe(true);
  });

  it('asks for the ground type before calling the assessment complete', () => {
    const a = assess(riskInput({ ground: '' }), allReviewed());
    expect(a.complete).toBe(false);
    expect(a.missing.join(' ')).toMatch(/under the area/);
    expect(suggest('people', riskInput({ ground: 'populated' })).likelihood).toBe(4);
  });
});

describe('blank start', () => {
  it('starts with every score empty and no overall rating', () => {
    const a = assess(riskInput(), {});
    expect(a.hazards.every((h) => !h.scored && h.level === null)).toBe(true);
    expect(a.overall).toBeNull();
    expect(a.groups).toEqual({ air: null, ground: null, ops: null });
    expect(a.approval).toBeNull();
    expect(a.complete).toBe(false);
    expect(a.missing[0]).toMatch(/Score 12 hazards/);
  });

  it('rates a group once all of its hazards are scored', () => {
    const a = assess(riskInput(), { crewed: { severity: 4, likelihood: 1, mitigations: [], custom: '' }, 'mtr-sua-tfr': { severity: 1, likelihood: 1, mitigations: [], custom: '' } });
    expect(a.groups.air).toBe('medium');
    expect(a.groups.ops).toBeNull();
    expect(a.overall).toBeNull();
  });

  it('blocks on an Extremely High hazard before the rest are scored', () => {
    expect(assess(riskInput(), { people: { severity: 4, likelihood: 5, mitigations: [], custom: '' } }).blocked).toBe(true);
  });
});

describe('residual risk and approval', () => {
  it('needs a mitigation to lower the risk, and never lets residual exceed the start', () => {
    const e = allReviewed();
    e.wind = { severity: 2, likelihood: 5, resSeverity: 2, resLikelihood: 2, mitigations: [], custom: '' };
    let a = assess(riskInput(), e);
    const w = a.hazards.find((h) => h.def.id === 'wind')!;
    expect(w.level).toBe('high');
    expect(w.resLevel).toBe('low');
    expect(a.complete).toBe(false);
    e.wind.mitigations = ['Lower the altitude'];
    a = assess(riskInput(), e);
    expect(a.complete).toBe(true);

    e.night = { severity: 1, likelihood: 1, resSeverity: 4, resLikelihood: 5, mitigations: [], custom: '' };
    expect(assess(riskInput(), e).hazards.find((h) => h.def.id === 'night')!.resLevel).toBe('low');
  });

  it('requires an approver name for High and blocks Extremely High', () => {
    const e = allReviewed();
    e.people = { severity: 3, likelihood: 3, mitigations: [], custom: '' };
    let a = assess(riskInput(), e);
    expect(a.overall).toBe('high');
    expect(a.approval!.needsName).toBe(true);
    expect(a.complete).toBe(false);
    a = assess(riskInput(), e, 'J. Smith');
    expect(a.complete).toBe(true);
    e.people = { severity: 4, likelihood: 5, mitigations: [], custom: '' };
    a = assess(riskInput(), e, 'J. Smith');
    expect(a.blocked).toBe(true);
    expect(a.complete).toBe(false);
  });
});

function ctxFor(b: BriefState, over: { auth?: Partial<AuthInput>; risk?: Partial<RiskInput>; crewed?: Partial<CrewedState> } = {}): BriefContext {
  const ri = riskInput(over.risk);
  const auth = checkAuthorization(authIn({ los: ri.los, light: ri.light, mission: ri.mission, hasVO: ri.los !== 'VLOS', ...over.auth }), ri.report!.facts);
  const state: CrewedState = { ...DEFAULT_CREWED, onScene: 'none', adsbIn: 'aircraft', ...over.crewed };
  const crewed = checkCrewed({ state, mission: ri.mission, path: auth.path, tfrOverArea: ri.report!.facts.tfr, flight, buffered, center: SITE });
  return {
    crewed,
    onScene: state.onScene,
    mission: ri.mission, los: ri.los, light: ri.light, pilot: ri.pilot, supervisor: '', hasVO: ri.los !== 'VLOS', altitudeFt: ri.altitudeFt, lrzCount: 1,
    aircraftName: 'Skydio X10', auth, report: ri.report!, weather: ri.weather, risk: assess(ri, b.risk, b.approver), ranAt: NOW.toISOString(), shapeKey: 'a',
  };
}

function filled(): BriefState {
  const b: BriefState = structuredClone(DEFAULT_BRIEF);
  for (const k of Object.keys(b) as (keyof BriefState)[]) {
    if (typeof b[k] === 'boolean') (b as unknown as Record<string, boolean>)[k] = true;
  }
  Object.assign(b, { rpic: 'A. Pilot', uasNumber: '12', objective: 'Map unit', roles: 'RPIC flies', frequencies: 'Tac 2', lowLevel: 'none', traffic: 'none', landowner: 'ffs', ground: 'remote', risk: allReviewed() });
  return b;
}

describe('pre-flight brief', () => {
  it('follows the OG section 1 order and ends with the landowner reminder', () => {
    const b = filled();
    const s = buildBrief(b, ctxFor(b));
    expect(s.map((x) => x.id)).toEqual(['big3', 'mission', 'comms', 'radio', 'safety', 'crewed', 'cow28', 'land', 'after']);
    expect(s[0].items[0].label).toMatch(/COA/);
  });

  it('is ready once everything is done and the crew acknowledges, and goes stale when the risk changes', () => {
    const b = filled();
    let c = ctxFor(b);
    let r = readiness(b, buildBrief(b, c), c);
    expect(r.status).toBe('todo');
    expect(r.missing).toEqual(['Crew acknowledgment: at least the RPIC']);
    b.acks = [{ name: 'A. Pilot', role: 'RPIC', at: NOW.toISOString() }];
    b.ackSig = briefSignature(c);
    r = readiness(b, buildBrief(b, c), c);
    expect(r.status).toBe('ready');
    b.risk.wind = { severity: 2, likelihood: 3, mitigations: [], custom: '' };
    c = ctxFor(b);
    r = readiness(b, buildBrief(b, c), c);
    expect(r.acksFresh).toBe(false);
    expect(r.status).toBe('todo');
  });

  it('makes the CoW 28 checklist required only under the CoW, and optional on emergencies', () => {
    const b = filled();
    b.lowLevel = '';
    const coa = buildBrief(b, ctxFor(b)).find((x) => x.id === 'cow28')!;
    expect(coa.items[0].optional).toBe(true);
    const cowCtx = ctxFor(b, { risk: { los: 'BVLOS', altitudeFt: 200 }, auth: { altitudeFt: 200 } });
    expect(cowCtx.auth.path).toBe('cow');
    const cow = buildBrief(b, cowCtx).find((x) => x.id === 'cow28')!;
    expect(cow.items[0].optional).toBe(false);
    expect(cow.items[0].status).toBe('todo');
    const em = buildBrief(b, ctxFor(b, { risk: { los: 'BVLOS', altitudeFt: 200, mission: 'emergency' }, auth: { altitudeFt: 200 } })).find((x) => x.id === 'cow28')!;
    expect(em.items[0].optional).toBe(true);
  });

  it('adds ignition items and stops when the Burn Boss is the RPIC', () => {
    const b = filled();
    b.burnBoss = 'a. pilot';
    const c = ctxFor(b, { risk: { mission: 'ignition', los: 'VLOS' }, auth: { hasVO: true } });
    const s = buildBrief(b, c);
    const ign = s.find((x) => x.id === 'ignition')!;
    expect(ign.items[0].status).toBe('stop');
    expect(readiness(b, s, c).status).toBe('stop');
  });

  it('skips the landowner form on emergencies', () => {
    const b = filled();
    b.landowner = '';
    const s = buildBrief(b, ctxFor(b, { risk: { mission: 'emergency' } }));
    expect(s.find((x) => x.id === 'land')!.items[0].status).toBe('na');
  });

  it('writes a text record with every hazard, the acceptance and the crew', () => {
    const b = filled();
    const c = ctxFor(b);
    b.acks = [{ name: 'A. Pilot', role: 'RPIC', at: NOW.toISOString() }];
    b.ackSig = briefSignature(c);
    const sections = buildBrief(b, c);
    const text = briefText({ planName: 'Unit 4', b, c, sections, ready: readiness(b, sections, c), now: NOW });
    expect(text).toMatch(/PRE-FLIGHT BRIEF: Unit 4/);
    for (const h of HAZARDS) expect(text).toContain(`${h.n}. ${h.title}`);
    expect(text).toMatch(/Acceptance: The RPIC accepts the risk, with the mitigations briefed/);
    expect(text).toMatch(/A\. Pilot \(RPIC\)/);
  });

  it('points every section at rules that exist', () => {
    const b = filled();
    const s = buildBrief(b, ctxFor(b, { risk: { mission: 'ignition' }, auth: { hasVO: true } }));
    for (const x of s) for (const r of x.rules) expect(PROVISIONS[r], `${x.id} -> ${r}`).toBeDefined();
  });
});

describe('KML route', () => {
  it('adds the route centerline and waypoints for a route corridor', () => {
    const wps: LonLat[] = [SITE, [-84.49, 30.31]];
    const kml = toKml({ name: 'r', flightGeography: flight, buffered, lrz: [], altitudeFt: 200, route: wps });
    expect(kml).toContain('<name>Route centerline</name>');
    expect(kml).toContain('<name>WP 2</name>');
  });
});

describe('brief blockers from the checks', () => {
  it('stops on a crew or airspace stop even when the path itself is fine', () => {
    const b = filled();
    const c = ctxFor(b, { risk: { light: 'night', report: report({ tfr: 'stop' }) }, auth: { hasVO: false } });
    const s = buildBrief(b, c);
    expect(s[0].items[0].status).toBe('stop');
    expect(s.find((x) => x.id === 'safety')!.items.find((i) => i.id === 'deconflicted')!.status).toBe('stop');
  });
});

describe('clear buttons', () => {
  it('clears one brief section and leaves the others', () => {
    const b = filled();
    const s = buildBrief(b, ctxFor(b));
    clearSection(b, s.find((x) => x.id === 'comms')!);
    expect(b.dispatch).toBe(false);
    expect(b.frequencies).toBe('');
    expect(b.rpic).toBe('A. Pilot');
    expect(b.objective).toBe('Map unit');
  });

  it('clears a group of hazards, or the whole risk assessment', () => {
    const b = filled();
    b.approver = 'J. Smith';
    clearHazards(b, HAZARDS.filter((h) => h.group === 'air').map((h) => h.id));
    let a = assess(riskInput(), b.risk);
    expect(a.groups.air).toBeNull();
    expect(a.groups.ops).not.toBeNull();
    clearRisk(b);
    a = assess(riskInput({ ground: b.ground }), b.risk, b.approver);
    expect(a.hazards.every((h) => !h.scored)).toBe(true);
    expect(b.ground).toBe('');
    expect(b.approver).toBe('');
  });
});

describe('crewed aircraft brief section', () => {
  it('requires aircraft on scene and a separation plan when crewed aircraft are present, and FTA clearance on an emergency', () => {
    const b = filled();
    const quiet = buildBrief(b, ctxFor(b)).find((s) => s.id === 'crewed')!;
    expect(quiet.items.find((i) => i.id === 'incidentAc')!.optional).toBe(true);
    expect(quiet.items.some((i) => i.id === 'ftaClearance')).toBe(false);
    const busy = buildBrief(b, ctxFor(b, { risk: { mission: 'emergency' }, crewed: { onScene: 'rotor', deconflicted: true, separation: 'time' } })).find((s) => s.id === 'crewed')!;
    expect(busy.items.find((i) => i.id === 'incidentAc')!.optional).toBe(false);
    expect(busy.items.find((i) => i.id === 'sepPlan')!.status).toBe('todo');
    expect(busy.items.some((i) => i.id === 'ftaClearance')).toBe(true);
  });

  it('blocks the brief when the crewed check is a stop', () => {
    const b = filled();
    const s = buildBrief(b, ctxFor(b, { crewed: { onScene: 'fixed' } })).find((x) => x.id === 'crewed')!;
    expect(s.items[0].status).toBe('stop');
  });
});

describe('communications: frequencies to monitor', () => {
  it('lists the key frequencies near the area and asks for radios to be set', () => {
    const b = filled();
    b.radiosSet = false;
    const fp = frequencyPlan({ flight, buffered, center: SITE, deconflictNm: 5, mission: 'routine', corridors: [] }, null);
    const comms = buildBrief(b, { ...ctxFor(b), freq: fp }).find((s) => s.id === 'comms')!;
    const radios = comms.items.find((i) => i.id === 'radiosSet')!;
    expect(radios.status).toBe('todo');
    expect(radios.detail).toMatch(/not on this device/);
    expect(comms.rules).toContain('NWCG-AirGuard');
  });

  it('needs the incident air-to-ground channel on emergencies only', () => {
    const b = filled();
    const routine = buildBrief(b, ctxFor(b)).find((s) => s.id === 'comms')!.items.find((i) => i.id === 'agPrimary')!;
    expect(routine.optional).toBe(true);
    const em = buildBrief(b, ctxFor(b, { risk: { mission: 'emergency' } })).find((s) => s.id === 'comms')!.items.find((i) => i.id === 'agPrimary')!;
    expect(em.optional).toBe(false);
    expect(em.status).toBe('todo');
    b.agPrimary = 'A/G 15 167.525';
    expect(buildBrief(b, ctxFor(b, { risk: { mission: 'emergency' } })).find((s) => s.id === 'comms')!.items.find((i) => i.id === 'agPrimary')!.status).toBe('done');
  });
});

describe('NWCG additions (PMS 515 / 520)', () => {
  const sec = (b: BriefState, c: BriefContext, id: string) => buildBrief(b, c).find((s) => s.id === id)!;
  const item = (b: BriefState, c: BriefContext, sid: string, iid: string) => sec(b, c, sid).items.find((i) => i.id === iid);
  const radio = { groundFt: 55, groundAssumed: false, groundWhere: 'at the area center', altimeterInHg: 30.02, altimeterFrom: 'KTLH METAR 1353Z' };

  it('rounds the altitude to report up to the next 100 ft MSL', () => {
    expect(reportAltitudeMsl(55, 400)).toBe(500);
    expect(reportAltitudeMsl(100, 400)).toBe(500);
    expect(reportAltitudeMsl(101, 400)).toBe(600);
  });

  it('shows altitude in MSL, the altimeter and a filled-in first call', () => {
    const b = filled();
    b.callSign = 'Unmanned Romeo 41';
    const c = { ...ctxFor(b, { risk: { altitudeFt: 400 } }), radio };
    const r = sec(b, c, 'radio');
    expect(r.items.find((i) => i.id === 'altMsl')!.label).toBe('Altitude to report: at or below 500 ft MSL');
    expect(r.items.find((i) => i.id === 'altimeter')!.label).toMatch(/30\.02 inHg \(KTLH METAR 1353Z\)/);
    expect(r.items.find((i) => i.id === 'script-first')!.detail).toMatch(/Unmanned Romeo 41, altimeter 30\.02, requesting 500 and below/);
    expect(r.items.every((i) => i.status !== 'todo' || i.optional)).toBe(true);
  });

  it('needs a call sign, benefit and radio check on emergencies only', () => {
    const b = filled();
    b.commsTested = false;
    const routine = ctxFor(b);
    expect(item(b, routine, 'radio', 'callSign')!.optional).toBe(true);
    expect(item(b, routine, 'mission', 'benefit')!.optional).toBe(true);
    expect(item(b, routine, 'comms', 'commsTested')!.optional).toBe(true);
    const em = ctxFor(b, { risk: { mission: 'emergency' } });
    expect(item(b, em, 'radio', 'callSign')!.status).toBe('todo');
    expect(item(b, em, 'mission', 'benefit')!.status).toBe('todo');
    expect(item(b, em, 'comms', 'commsTested')!.status).toBe('todo');
  });

  it('on a wildfire with no aircraft, asks for the Dispatch/IC check and a blind call instead of FTA clearance', () => {
    const b = filled();
    b.noAcConfirmed = false;
    b.blindCall = false;
    const c = { ...ctxFor(b, { risk: { mission: 'emergency' }, crewed: { onScene: 'none' } }), radio };
    const crewed = sec(b, c, 'crewed');
    expect(crewed.items.find((i) => i.id === 'noAcConfirmed')!.status).toBe('todo');
    expect(crewed.items.find((i) => i.id === 'blindCall')!.detail).toMatch(/in the blind, altimeter 30\.02, at or below/);
    expect(crewed.items.some((i) => i.id === 'ftaClearance')).toBe(false);
    expect(crewed.note).toMatch(/Fire Traffic Area/);
    expect(sec(b, c, 'radio').items.some((i) => i.id === 'script-blind')).toBe(true);
    // Not a fire: no blind-call items.
    const other = ctxFor(b, { risk: { mission: 'emergency' }, crewed: { onScene: 'none', otherEmergency: true } });
    expect(sec(b, other, 'crewed').items.some((i) => i.id === 'blindCall')).toBe(false);
    // Routine flights never get them.
    expect(sec(b, ctxFor(b), 'crewed').items.some((i) => i.id === 'blindCall')).toBe(false);
  });

  it('keeps after-landing steps optional so they never hold up the launch', () => {
    const b = filled();
    for (const k of ['afterNotify', 'afterFollowing', 'afterLog', 'afterInspect', 'afterDebrief', 'afterReport'] as const) b[k] = false;
    const c = ctxFor(b);
    b.acks = [{ name: 'A. Pilot', role: 'RPIC', at: NOW.toISOString() }];
    b.ackSig = briefSignature(c);
    const after = sec(b, c, 'after');
    expect(after.items).toHaveLength(6);
    expect(after.items.every((i) => i.optional)).toBe(true);
    expect(readiness(b, buildBrief(b, c), c).status).toBe('ready');
  });

  it('offers the prescribed fire TFR note on a prescribed burn, not a burnout', () => {
    const b = filled();
    expect(item(b, ctxFor(b, { risk: { mission: 'ignition' } }), 'ignition', 'rxTfr')?.status).toBe('note');
    expect(item(b, ctxFor(b, { risk: { mission: 'ignition' }, crewed: { burnout: true } }), 'ignition', 'rxTfr')).toBeUndefined();
  });

  it('adds human-factors questions to the crew hazard', () => {
    const s = suggest('crew', riskInput({ mission: 'emergency' }));
    expect(s.reasons.join(' ')).toMatch(/Rushed/);
    expect(s.reasons.join(' ')).toMatch(/High-tempo/);
    expect(HAZARDS.find((h) => h.id === 'crew')!.rules).toContain('PMS515-HumanFactors');
  });

  it('writes note items into the text record', () => {
    const b = filled();
    const c = { ...ctxFor(b), radio };
    const sections = buildBrief(b, c);
    const t = briefText({ planName: 'X', b, c, sections, ready: readiness(b, sections, c), now: NOW });
    expect(t).toMatch(/RADIO CALLS AND ALTITUDE/);
    expect(t).toMatch(/- Altitude to report: at or below 400 ft MSL/);
  });

  it('builds scripts with a placeholder call sign when none is set', () => {
    expect(radioScripts({ callSign: '', altimeter: '', altitude: '500', present: false, fta: true }).blind).toMatch(/Unmanned Romeo 4_, in the blind, altimeter \(altimeter\), at or below 500/);
  });

  it('points every field reference card at rules that exist', () => {
    for (const card of FIELD_REFERENCE) for (const r of card.rules) expect(PROVISIONS[r], `${card.id}: ${r}`).toBeDefined();
  });
});
