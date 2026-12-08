import { populationLine, type PopulationReport } from '../checks/population';
import * as turf from '@turf/turf';
import type { AirspaceReport } from '../checks';
import type { CheckResult, Status } from '../checks/types';
import type { WeatherReport } from '../checks/weather';
import type { CrewedReport } from '../checks/crewed';
import { ROTOR_NM } from '../checks/crewed';
import type { Light, Los, Mission, NearStructure } from '../checks/authorization';
import type { Area, LonLat } from '../geo/shapes';
import { pointToAreaM } from '../checks/util';
import { nmToM, smToM, mToNm } from '../geo/units';

/**
 * Section D6 of the scope doc: the provisionally accepted risk assessment.
 * 12 hazards, each scored for severity (1-4) and likelihood (1-5) before and
 * after mitigation. Hazards fall into three SORA-style groups (air, ground,
 * operational) with their own rating; the overall rating is the highest
 * residual level, and it sets who must accept the risk.
 *
 * Every score starts blank. The app shows a suggested score for each hazard,
 * worked out from the plan and the check results, as a hint the pilot can
 * apply with one tap; nothing is rated until the pilot picks the scores. Readings behind the suggestions are listed in
 * docs/brief-risk-interpretations.md for UAS program review.
 *
 * Pure: no DOM, no network.
 */

export type Group = 'air' | 'ground' | 'ops';
export type Level = 'low' | 'medium' | 'high' | 'extreme';
export type Severity = 1 | 2 | 3 | 4;
export type Likelihood = 1 | 2 | 3 | 4 | 5;

export const LEVEL_RANK: Record<Level, number> = { low: 0, medium: 1, high: 2, extreme: 3 };
export const LEVEL_LABEL: Record<Level, string> = { low: 'Low', medium: 'Medium', high: 'High', extreme: 'Extremely High' };
export const GROUP_LABEL: Record<Group, string> = { air: 'Air risk', ground: 'Ground risk', ops: 'Operational risk' };
export const SEVERITY_LABEL: Record<Severity, string> = { 1: 'Negligible', 2: 'Minor', 3: 'Major', 4: 'Catastrophic' };
export const LIKELIHOOD_LABEL: Record<Likelihood, string> = { 1: 'Improbable', 2: 'Remote', 3: 'Occasional', 4: 'Probable', 5: 'Frequent' };

/** Scope doc matrix: rows are likelihood 1..5, columns severity 1..4. */
const MATRIX: Record<Likelihood, [Level, Level, Level, Level]> = {
  5: ['medium', 'high', 'extreme', 'extreme'],
  4: ['low', 'medium', 'high', 'extreme'],
  3: ['low', 'medium', 'high', 'high'],
  2: ['low', 'low', 'medium', 'high'],
  1: ['low', 'low', 'low', 'medium'],
};

export function riskLevel(sev: Severity, lik: Likelihood): Level {
  return MATRIX[lik][sev - 1];
}

export function highest(levels: Level[]): Level {
  return levels.reduce<Level>((a, b) => (LEVEL_RANK[b] > LEVEL_RANK[a] ? b : a), 'low');
}

const clampLik = (n: number): Likelihood => Math.min(5, Math.max(1, Math.round(n))) as Likelihood;

export interface HazardDef {
  n: number;
  id: string;
  group: Group;
  title: string;
  /** Where the app's suggestion comes from (scope doc column). */
  prefill: string;
  mitigations: string[];
  rules: string[];
}

export const HAZARDS: HazardDef[] = [
  {
    n: 1, id: 'crewed', group: 'air',
    title: 'Crewed aircraft conflict: airports, heliports, strips, incident aircraft, ag and tour flights',
    prefill: 'Airports, heliports and strips found by the airspace check; controlled airspace; mission type; crewed aircraft on scene and Helo pins',
    mitigations: ['NOTAM filed', 'Coordinate with Air Ops / IC on the air-to-ground frequency', 'Clearance from aerial supervision before launch (FTA)', 'Separation plan agreed: area, altitude or time', 'UAS lands or holds when crewed aircraft come in', 'ADS-B In receiver monitored', 'Lower the altitude', 'VO dedicated to traffic watch', 'Contact the airport or heliport operator'],
    rules: ['CoW-21', 'CoW-22', 'CoW-28', 'CoW-34', 'POL-V1f', 'PMS515-FTA'],
  },
  {
    n: 2, id: 'mtr-sua-tfr', group: 'air',
    title: 'MTR, special use airspace or TFR in the area',
    prefill: 'MTR, SUA and TFR checks',
    mitigations: ['Contacted the MTR / SUA scheduling agency', 'TFR agency approval obtained', 'Fly outside the route or SUA active times', 'Stay below the route floor', 'Redraw the area to avoid it'],
    rules: ['COA-G1', 'COA-G2', 'CoW-24', 'POL-I3f', 'CFR-91.137'],
  },
  {
    n: 3, id: 'wind', group: 'ops',
    title: 'Wind, gusts or density altitude near aircraft limits',
    prefill: 'Weather check: surface wind, wind at altitude, density altitude',
    mitigations: ['Lower the altitude', 'Shorter legs, stay upwind of the LRZ', 'Keep a reserve battery margin', 'Delay until the wind drops', 'Use an aircraft with a higher wind limit'],
    rules: ['MFR-limits', 'POL-V2a3', 'POL-V2b4'],
  },
  {
    n: 4, id: 'visibility', group: 'ops',
    title: 'Low visibility, cloud base or smoke',
    prefill: 'Weather check: visibility, clouds, smoke and haze',
    mitigations: ['Add a VO', 'Move the launch site upwind of the smoke', 'Reduce range from the pilot', 'Abort if visibility drops under 3 SM'],
    rules: ['COA-B5', 'CoW-17', 'CoW-18'],
  },
  {
    n: 5, id: 'night', group: 'ops',
    title: 'Night or twilight operation',
    prefill: 'Light for the planned window (sun position)',
    mitigations: ['VO on the crew', 'Anti-collision lighting visible 3 SM', 'Night training on record', 'Survey the area in daylight first'],
    rules: ['COA-E', 'CoW-12', 'CFR-107.29'],
  },
  {
    n: 6, id: 'people', group: 'ground',
    title: 'People, vehicles or structures under the flight path',
    prefill: 'What is under the area (pilot input, checked against Census 2020 population); closeness to structures; line of sight',
    mitigations: ['Route around people and roads', 'Standoff from people, vehicles and structures', 'Aircraft approved for flight over people (Part 107 subpart D) or parachute', 'Road or trail closure / spotter', '500 ft from structures for ignition'],
    rules: ['CoW-19', 'CoW-28b2', 'POL-VI1i'],
  },
  {
    n: 7, id: 'obstacles', group: 'ground',
    title: 'Obstacles, terrain or canopy, including towers and power lines',
    prefill: 'Obstacle check (FAA Digital Obstacle File); planned altitude',
    mitigations: ['Set altitude above the highest obstacle', 'RTH altitude clears every obstacle on the RTH path', 'Obstacle avoidance on', 'Walk or scout the area first'],
    rules: ['CoW-27', 'CoW-28b3', 'OG-12'],
  },
  {
    n: 8, id: 'link', group: 'ops',
    title: 'Control link loss',
    prefill: 'Line of sight; farthest point of the area from the launch site',
    mitigations: ['C2 signal checked over the whole route', 'Move the LRZ closer or higher', 'RTH set and tested', 'Lost-link behavior briefed'],
    rules: ['CoW-27', 'CoW-28b4', 'CoW-29'],
  },
  {
    n: 9, id: 'complexity', group: 'ops',
    title: 'Mission complexity: ELOS, BVLOS, night or aerial ignition',
    prefill: 'Line of sight, light, mission type and pilot (authorization inputs)',
    mitigations: ['Two-person crew', 'Qualified UASP supervising the trainee', 'NOTAM filed', 'Extra VO', 'Simplify the mission'],
    rules: ['POL-V1k', 'POL-V1l', 'POL-V1m'],
  },
  {
    n: 10, id: 'crew', group: 'ops',
    title: 'Crew factors: fatigue, workload, rushing, experience, currency, crew size',
    prefill: 'Pilot input (no crew records in the app yet), with the NWCG human-factors questions',
    mitigations: [
      'Rest before flying',
      'Within work/rest limits',
      'Add a VO or second pilot',
      'Radio work handed to the VO',
      'Checklist used, step by step',
      'Slow down: agree a hold point before launch',
      'Currency flight first',
      'Swap pilots between flights',
    ],
    rules: ['POL-III', 'OG-1', 'PMS515-HumanFactors'],
  },
  {
    n: 11, id: 'aircraft', group: 'ops',
    title: 'Aircraft condition: open discrepancies or maintenance due',
    prefill: 'Pilot input (Nova later)',
    mitigations: ['Preflight checklist completed', 'Ground the aircraft', 'Swap airframe', 'Firmware and batteries checked'],
    rules: ['POL-V2a8', 'OG-5'],
  },
  {
    n: 12, id: 'fire', group: 'ground',
    title: 'Fire behavior and ignition: hang fire, spot fires, crew in the burn unit',
    prefill: 'Mission type (aerial ignition or emergency response)',
    mitigations: ['Geofence 50 ft inside the unit boundary', 'Burn Boss / IC approval', 'Comm sequence card used', 'Escape routes and safety zones briefed', 'Hang-fire procedure briefed'],
    rules: ['POL-VI1', 'POL-VI1h', 'OG-6'],
  },
];

export type GroundType = '' | 'remote' | 'sparse' | 'populated';

export const GROUND_LABEL: Record<Exclude<GroundType, ''>, string> = {
  remote: 'No people or roads: woods, wetland, closed unit',
  sparse: 'A few people or roads: rural, scattered homes',
  populated: 'People, busy roads or buildings: town, event, highway',
};

export interface RiskInput {
  altitudeFt: number;
  los: Los;
  light: Light;
  mission: Mission;
  pilot: 'uasp' | 'trainee';
  nearStructure: NearStructure;
  ground: GroundType;
  flight: Area;
  buffered: Area;
  center: LonLat;
  lrz: LonLat[];
  deconflictNm: number;
  report: AirspaceReport | null;
  weather: WeatherReport | null;
  /** Crewed aircraft coordination check; null if not run. */
  crewed?: CrewedReport | null;
  /** Census population under the area and buffer; null if the data isn't loaded. */
  population?: PopulationReport | null;
  /** The flight area is a route corridor (for wording only). */
  corridor?: boolean;
}

/** Likelihood each ground type points to (hazard 6). */
export const GROUND_LIK: Record<Exclude<GroundType, ''>, Likelihood> = { remote: 1, sparse: 2, populated: 4 };

export interface Suggestion {
  severity: Severity;
  likelihood: Likelihood;
  reasons: string[];
  /** Hazard doesn't apply to this flight (e.g. fire on a mapping flight). */
  na?: boolean;
  /** Something the pilot still has to tell the app before the suggestion means much. */
  needsInput?: string;
}

/** Likelihood implied by a check status: clear Improbable, caution Occasional, stop Frequent; missing data Occasional. */
const STATUS_LIK: Record<Status, Likelihood> = { clear: 1, caution: 3, unknown: 3, stop: 5 };

function check(list: CheckResult[] | undefined, id: string): CheckResult | undefined {
  return list?.find((c) => c.id === id);
}

function fromChecks(list: CheckResult[] | undefined, ids: string[], what: string): { lik: Likelihood; reasons: string[] } {
  if (!list) return { lik: 3, reasons: [`${what}: weather not loaded, scored as Occasional until checked`] };
  let lik: Likelihood = 1;
  const reasons: string[] = [];
  for (const id of ids) {
    const c = check(list, id);
    if (!c) continue;
    const l = STATUS_LIK[c.status];
    if (l > lik) lik = l;
    if (c.status !== 'clear') reasons.push(`${c.title}: ${c.summary}`);
  }
  if (!reasons.length) reasons.push(`${what}: weather check found nothing near the limits`);
  return { lik, reasons };
}

export function suggest(id: string, i: RiskInput): Suggestion {
  const r = i.report;
  switch (id) {
    case 'crewed': {
      const reasons: string[] = [];
      let lik: Likelihood = 1;
      const decon = check(r?.checks, 'deconfliction');
      if (!r || !decon || decon.status === 'unknown') {
        lik = 3;
        reasons.push('Airport data not loaded; scored as Occasional until checked');
      } else {
        const open = r.airports.filter((a) => !a.closed).map((a) => ({ a, d: pointToAreaM(a.point, i.buffered) }));
        const inside = open.filter((x) => x.d === 0);
        const mile = open.filter((x) => x.d <= smToM(1));
        const near = open.filter((x) => x.d <= nmToM(i.deconflictNm));
        if (inside.length) {
          lik = 4;
          reasons.push(`${inside.map((x) => x.a.ident).join(', ')} inside the buffered area`);
        } else if (mile.length) {
          lik = 3;
          reasons.push(`${mile.length} airport, heliport or strip within 1 SM (${mile.map((x) => x.a.ident).join(', ')})`);
        } else if (near.length) {
          lik = 2;
          reasons.push(`${near.length} airport, heliport or strip within ${i.deconflictNm} NM, none within 1 SM`);
        } else {
          reasons.push(`No airports, heliports or strips within ${i.deconflictNm} NM`);
        }
        const ctl = r.facts.controlled?.flight ?? [];
        if (ctl.length) {
          lik = clampLik(lik + 1);
          reasons.push(`Controlled airspace at the planned altitude (${ctl.join(', ')})`);
        }
      }
      if (i.mission === 'emergency' || i.mission === 'ignition') {
        if (lik < 3) lik = 3;
        reasons.push(i.mission === 'ignition' ? 'Burns may draw other aircraft (recon, media)' : 'Incident aircraft likely on an emergency');
      }
      const cr = i.crewed;
      if (cr?.present) {
        if (lik < 4) lik = 4;
        reasons.push('Crewed aircraft reported working the area');
      }
      const heloClose = cr?.helo.filter((h) => h.toFlightM < nmToM(ROTOR_NM)) ?? [];
      if (heloClose.length) {
        lik = 5;
        reasons.push(`Helicopter work within ${ROTOR_NM} NM (${heloClose.map((h) => h.pin.name).join(', ')})`);
      }
      if (cr && cr.findings.some((f) => /^Crewed aircraft on scene not set/.test(f.text))) {
        reasons.push('Crewed aircraft on scene not set on the Area tab');
      }
      reasons.push('Ag, tour and helicopter traffic is not in FAA data; ask locally');
      return { severity: 4, likelihood: lik, reasons };
    }
    case 'mtr-sua-tfr': {
      if (!r) return { severity: 4, likelihood: 3, reasons: ['Airspace not checked'] };
      const tfr = check(r.checks, 'tfr');
      const sua = check(r.checks, 'sua');
      const mtr = check(r.checks, 'mtr');
      const parts = [tfr, sua, mtr].filter(Boolean) as CheckResult[];
      if (parts.every((c) => c.status === 'clear')) {
        return { severity: 4, likelihood: 1, na: true, reasons: ['No MTR corridor, special use airspace or TFR in the buffered area'] };
      }
      let lik: Likelihood = 1;
      const reasons: string[] = [];
      for (const c of parts) {
        if (c.status === 'clear') continue;
        // A TFR or restricted area the flight is inside is Probable conflict until approval is in hand.
        const l: Likelihood = c.status === 'stop' ? 4 : c.status === 'unknown' ? 3 : c.id === 'mtr' ? 3 : 2;
        if (l > lik) lik = l;
        reasons.push(`${c.title}: ${c.summary}`);
      }
      return { severity: 4, likelihood: lik, reasons };
    }
    case 'wind': {
      const x = fromChecks(i.weather?.checks, ['wind-surface', 'wind-aloft', 'density'], 'Wind and density altitude');
      return { severity: 2, likelihood: x.lik, reasons: x.reasons };
    }
    case 'visibility': {
      const x = fromChecks(i.weather?.checks, ['visibility', 'smoke'], 'Visibility, clouds and smoke');
      let lik = x.lik;
      if (i.mission === 'ignition' && lik < 3) {
        lik = 3;
        x.reasons.push('Smoke from the burn itself is not in the forecast');
      }
      return { severity: 3, likelihood: lik, reasons: x.reasons };
    }
    case 'night': {
      const lik: Likelihood = i.light === 'night' ? 3 : i.light === 'twilight' ? 2 : 1;
      const reasons = [i.light === 'night' ? 'Part of the window is at night' : i.light === 'twilight' ? 'Part of the window is in civil twilight' : 'Daylight for the whole window'];
      return { severity: 3, likelihood: lik, reasons, na: i.light === 'day' };
    }
    case 'people': {
      const reasons: string[] = [];
      let lik: Likelihood;
      let needsInput: string | undefined;
      const pop = i.population;
      const census = pop?.suggested ?? null;
      switch (i.ground) {
        case 'remote': lik = 1; reasons.push('Pilot says no people or roads under the area'); break;
        case 'sparse': lik = 2; reasons.push('Pilot says a few people or roads under the area'); break;
        case 'populated': lik = 4; reasons.push('Pilot says people, busy roads or buildings under the area'); break;
        default:
          if (census) {
            lik = GROUND_LIK[census];
            needsInput = 'Confirm what is under the area (Ground under the area, above). Census data counts residents only.';
            reasons.push(`Ground under the area not set; Census data points to "${GROUND_LABEL[census]}"`);
          } else {
            lik = 3;
            needsInput = 'Say what is under the area (Ground under the area, above).';
            reasons.push('Ground under the area not set; scored as Occasional');
          }
      }
      if (pop && (pop.flight || pop.buffered)) {
        reasons.push(populationLine(pop, i.corridor));
        if (i.ground && census && GROUND_LIK[census] > lik) {
          lik = GROUND_LIK[census];
          reasons.push(`Census data points higher than the pilot's pick ("${GROUND_LABEL[census]}"); check for homes in or near the buffer`);
        }
      } else if (pop) {
        reasons.push('Area is outside the Census population grid (Florida only)');
      } else {
        reasons.push('Census population data not loaded on this device');
      }
      if (i.nearStructure === 'within50' && lik < 3) {
        lik = 3;
        reasons.push('Flying within 50 ft of a structure');
      } else if (i.nearStructure === 'within400' && lik < 2) {
        lik = 2;
        reasons.push('Flying within 400 ft of a structure');
      }
      if (i.los !== 'VLOS') reasons.push(`${i.los}: the pilot can't see the ground under the aircraft`);
      return { severity: 3, likelihood: i.los !== 'VLOS' ? clampLik(lik + (lik >= 2 ? 1 : 0)) : lik, reasons, needsInput };
    }
    case 'obstacles': {
      const obs = check(r?.checks, 'obstacles');
      const reasons: string[] = [];
      let lik: Likelihood = 1;
      if (!obs || obs.status === 'unknown') {
        lik = 3;
        reasons.push('Obstacle data not loaded; scored as Occasional');
      } else if (obs.findings.some((f) => f.status === 'caution')) {
        lik = 4;
        reasons.push('Charted obstacle inside the area within 50 ft of the planned altitude');
      } else if (obs.status === 'caution') {
        lik = 2;
        reasons.push(obs.summary);
      } else {
        reasons.push('No charted obstacles within 1 SM (towers and lines under 200 ft may be uncharted)');
      }
      if (i.altitudeFt <= 150 && lik < 2) {
        lik = 2;
        reasons.push(`Planned ${i.altitudeFt} ft AGL is close to tree canopy height`);
      }
      if (i.nearStructure === 'within50' && lik < 3) {
        lik = 3;
        reasons.push('Flying within 50 ft of a structure');
      }
      return { severity: 2, likelihood: lik, reasons };
    }
    case 'link': {
      const reasons: string[] = [];
      let lik: Likelihood = i.los === 'BVLOS' ? 3 : i.los === 'ELOS' ? 2 : 1;
      reasons.push(i.los === 'VLOS' ? 'VLOS: pilot can see the aircraft' : `${i.los}: aircraft out of the pilot's sight`);
      const launch = i.lrz[0] ?? i.center;
      const far = Math.max(...turf.coordAll(i.flight).map((c) => turf.distance(launch, c, { units: 'meters' })));
      const where = i.lrz.length ? 'the first LRZ' : 'the area center (no LRZ pin dropped)';
      if (far > smToM(1)) {
        lik = clampLik(lik + 1);
        reasons.push(`Farthest point is ${mToNm(far).toFixed(1)} NM from ${where}`);
      } else {
        reasons.push(`Farthest point is ${mToNm(far).toFixed(1)} NM from ${where}`);
      }
      return { severity: i.los === 'BVLOS' ? 3 : 2, likelihood: lik, reasons, needsInput: i.lrz.length ? undefined : 'Drop an LRZ pin on the Area tab.' };
    }
    case 'complexity': {
      const f: string[] = [];
      if (i.los !== 'VLOS') f.push(i.los);
      if (i.light === 'night') f.push('night');
      if (i.mission === 'ignition') f.push('aerial ignition');
      if (i.mission === 'emergency') f.push('emergency response');
      if (i.pilot === 'trainee') f.push('trainee pilot');
      return {
        severity: 3,
        likelihood: clampLik(1 + f.length),
        reasons: [f.length ? `Complexity factors: ${f.join(', ')}` : 'Routine VLOS daytime flight by a qualified UASP'],
      };
    }
    case 'crew':
      return {
        severity: 3,
        likelihood: i.pilot === 'trainee' ? 2 : 1,
        reasons: [
          i.pilot === 'trainee' ? 'Trainee pilot' : 'Qualified UASP',
          'Rate fatigue, recent experience and crew size yourself',
          'Ask the crew: Rushed or under pressure to launch? Too many jobs at once? Tired or past work/rest limits? Skipping the checklist? Treating a risk as normal because nothing went wrong last time? Lost track of where aircraft and crews are? (NWCG PMS 515)',
          ...(i.mission === 'emergency' || i.mission === 'ignition' ? ['High-tempo incident: workload and pressure to launch run higher'] : []),
        ],
        needsInput: 'Rate crew rest, workload, currency and crew size.',
      };
    case 'aircraft':
      return {
        severity: 2,
        likelihood: 1,
        reasons: ['The app has no aircraft records yet: confirm no open discrepancy and maintenance is current'],
        needsInput: 'Confirm the aircraft has no open discrepancy.',
      };
    case 'fire':
      if (i.mission === 'ignition') return { severity: 4, likelihood: 3, reasons: ['Aerial ignition: hang fire, spot fires, crew in or near the unit'] };
      if (i.mission === 'emergency') return { severity: 3, likelihood: 3, reasons: ['Emergency response: active fire, smoke and crews may be under the flight'] };
      return { severity: 1, likelihood: 1, na: true, reasons: ['No fire on this mission'] };
  }
  throw new Error(`Unknown hazard ${id}`);
}

/** What the pilot has entered for one hazard. Scores start blank; the hazard counts once both are picked. */
export interface HazardEntry {
  severity?: Severity;
  likelihood?: Likelihood;
  mitigations: string[];
  custom: string;
  resSeverity?: Severity;
  resLikelihood?: Likelihood;
}

export const emptyEntry = (): HazardEntry => ({ mitigations: [], custom: '' });

export interface ScoredHazard {
  def: HazardDef;
  suggestion: Suggestion;
  /** Starting score; null until the pilot scores the hazard (fields start empty). */
  severity: Severity | null;
  likelihood: Likelihood | null;
  level: Level | null;
  resSeverity: Severity | null;
  resLikelihood: Likelihood | null;
  resLevel: Level | null;
  /** The pilot has picked both a severity and a likelihood. */
  scored: boolean;
  mitigations: string[];
  issues: string[];
}

export interface Approval {
  level: Level;
  who: string;
  text: string;
  needsName: boolean;
}

export interface RiskAssessment {
  hazards: ScoredHazard[];
  /** Each group's highest residual level; null until every hazard in the group is scored. */
  groups: Record<Group, Level | null>;
  /** Highest residual level; null until all 12 hazards are scored. */
  overall: Level | null;
  approval: Approval | null;
  blocked: boolean;
  complete: boolean;
  missing: string[];
}

export function approvalFor(level: Level, mission: Mission): Approval {
  switch (level) {
    case 'low':
      return { level, who: 'RPIC', text: 'The RPIC accepts the risk.', needsName: false };
    case 'medium':
      return { level, who: 'RPIC', text: 'The RPIC accepts the risk, with the mitigations briefed to the crew.', needsName: false };
    case 'high': {
      const who =
        mission === 'ignition' ? 'Burn Boss (or UAS Operations Manager)' : mission === 'emergency' ? 'Incident Commander (or UAS Operations Manager)' : 'UAS Operations Manager';
      return { level, who, text: `The ${who} must accept the risk before launch. Record who approved it.`, needsName: true };
    }
    case 'extreme':
      return { level, who: 'No one', text: 'No-go. Change the plan to bring every hazard below Extremely High, or seek an SGI or ATO COA.', needsName: false };
  }
}

export function assess(input: RiskInput, entries: Record<string, HazardEntry>, approver = ''): RiskAssessment {
  const hazards: ScoredHazard[] = HAZARDS.map((def) => {
    const s = suggest(def.id, input);
    const e = entries[def.id] ?? emptyEntry();
    const mitigations = [...e.mitigations, ...(e.custom.trim() ? [e.custom.trim()] : [])];
    const issues: string[] = [];
    if (e.severity == null || e.likelihood == null) {
      return { def, suggestion: s, severity: null, likelihood: null, level: null, resSeverity: null, resLikelihood: null, resLevel: null, scored: false, mitigations, issues };
    }
    const severity = e.severity;
    const likelihood = e.likelihood;
    const level = riskLevel(severity, likelihood);
    // Residual starts equal to the starting score. Mitigation can lower it, never raise it.
    const resSeverity = Math.min(e.resSeverity ?? severity, severity) as Severity;
    const resLikelihood = Math.min(e.resLikelihood ?? likelihood, likelihood) as Likelihood;
    const resLevel = riskLevel(resSeverity, resLikelihood);
    if (LEVEL_RANK[resLevel] < LEVEL_RANK[level] && !mitigations.length) {
      issues.push('Residual risk is lower than the starting risk but no mitigation is listed.');
    }
    return { def, suggestion: s, severity, likelihood, level, resSeverity, resLikelihood, resLevel, scored: true, mitigations, issues };
  });
  const groupLevel = (g: Group): Level | null => {
    const hs = hazards.filter((h) => h.def.group === g);
    return hs.every((h) => h.scored) ? highest(hs.map((h) => h.resLevel as Level)) : null;
  };
  const groups = { air: groupLevel('air'), ground: groupLevel('ground'), ops: groupLevel('ops') };
  const allScored = hazards.every((h) => h.scored);
  const overall = allScored ? highest(hazards.map((h) => h.resLevel as Level)) : null;
  const approval = overall ? approvalFor(overall, input.mission) : null;
  const missing: string[] = [];
  const unscored = hazards.filter((h) => !h.scored);
  if (unscored.length) missing.push(`Score ${unscored.length} hazard${unscored.length === 1 ? '' : 's'} (${unscored.map((h) => h.def.n).join(', ')})`);
  for (const h of hazards) {
    if (h.issues.some((x) => x.startsWith('Residual'))) missing.push(`Hazard ${h.def.n}: list the mitigation that lowers the risk`);
  }
  if (!input.ground) missing.push('Set what is under the area (ground risk)');
  if (approval?.needsName && !approver.trim()) missing.push(`Name the ${approval.who} who accepted the High risk`);
  const blocked = hazards.some((h) => h.resLevel === 'extreme');
  return { hazards, groups, overall, approval, blocked, complete: allScored && !missing.length && !blocked, missing };
}
