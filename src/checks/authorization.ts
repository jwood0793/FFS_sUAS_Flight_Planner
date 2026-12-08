import type { AirspaceFacts } from './index';
import type { CheckResult, Finding, Status } from './types';
import { worst } from './types';
import { AUTHORIZATIONS } from '../rules/provisions';
import type { LonLat } from '../geo/shapes';

/**
 * Section B of the scope doc: which authorization covers the planned flight,
 * crew and trainee rules, the NOTAM requirement and authorization expiry.
 * Pure: everything it needs comes in through AuthInput and AirspaceFacts.
 */

export type Los = 'VLOS' | 'ELOS' | 'BVLOS';
export type Light = 'day' | 'twilight' | 'night';
export type Mission = 'routine' | 'emergency' | 'training' | 'ignition';
export type NearStructure = 'none' | 'within400' | 'within50';
export type PathId = 'coa' | 'cow' | 'coa+cow' | 'part107';
export type PathChoice = 'auto' | PathId;

export interface AuthInput {
  altitudeFt: number;
  los: Los;
  light: Light;
  mission: Mission;
  /** Flying close to a structure or object (COA B.4 and Part 107 above 400 ft; CoW 11.b BVLOS in Class G). */
  nearStructure: NearStructure;
  pilot: 'uasp' | 'trainee';
  /** Name of the qualified UASP supervising a trainee; blank if none. */
  supervisor: string;
  /** At least one visual observer on the crew. */
  hasVO: boolean;
  /** Planned start of the flight, or null if not set. */
  flightStart: Date | null;
  /** NOTAM number once filed; blank if not filed. */
  notamNumber: string;
  /** "NOTAM filed" box ticked on the Area tab (a number is not needed for the check to pass). */
  notamFiled?: boolean;
  choice: PathChoice;
  notam: { center: LonLat; radiusM: number } | null;
  now: Date;
}

export const PATH_LABEL: Record<PathId, string> = {
  coa: 'COA',
  cow: 'CoW',
  'coa+cow': 'COA + CoW',
  part107: 'Part 107',
};

export const PATH_TITLE: Record<PathId, string> = {
  coa: `Blanket COA ${AUTHORIZATIONS.COA.number}`,
  cow: `91.113 CoW ${AUTHORIZATIONS.CoW.number}`,
  'coa+cow': `COA ${AUTHORIZATIONS.COA.number} with CoW ${AUTHORIZATIONS.CoW.number}`,
  part107: '14 CFR Part 107',
};

interface Issue {
  status: Status;
  text: string;
  detail?: string;
}

export interface PathEval {
  id: PathId;
  /** stop = this path does not cover the flight as planned. */
  status: Status;
  /** Highest altitude this path allows here, in ft AGL, or null if unknown. */
  maxAltFt: number | null;
  issues: Issue[];
  /** What the crew must have or do to fly under this path. */
  needs: string[];
  rules: string[];
}

export interface AuthReport {
  overall: Status;
  /** Path the check is reporting on: the pilot's choice, or the recommended one. */
  path: PathId | null;
  recommended: PathId | null;
  paths: PathEval[];
  notam: 'required' | 'optional' | 'unknown';
  checks: CheckResult[];
}

const CONTROLLED_COW = ['B', 'C', 'D', 'E-surface'];
const DAY_MS = 864e5;

function classText(classes: string[]): string {
  return classes.map((c) => (c === 'E-surface' ? 'Class E surface area' : `Class ${c}`)).join(', ');
}

const isComplex = (i: AuthInput) => i.los !== 'VLOS' || i.light === 'night' || i.mission === 'ignition';

const fmtWhen = (d: Date) =>
  d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Is an authorization document in force on the flight date, and for how long? */
export function docValidity(doc: 'COA' | 'CoW', on: Date): Issue {
  const a = AUTHORIZATIONS[doc];
  const start = new Date(`${a.effective}T00:00:00`);
  const end = new Date(`${a.expires}T23:59:59`);
  const name = `${doc} ${a.number}`;
  if (on < start) return { status: 'stop', text: `${name} is not in effect until ${a.effective}.` };
  if (on > end) return { status: 'stop', text: `${name} expired ${a.expires}.`, detail: 'Load the reissued document before flying under it.' };
  const days = Math.floor((end.getTime() - on.getTime()) / DAY_MS);
  if (days <= 90) {
    return { status: 'caution', text: `${name} expires ${a.expires}, ${days} day${days === 1 ? '' : 's'} after this flight.`, detail: 'Ask the UAS Operations Manager about renewal.' };
  }
  return { status: 'clear', text: `${name} is in effect (${a.effective} to ${a.expires}).` };
}

// ---------- Each path ----------

export function evalCoa(i: AuthInput, f: AirspaceFacts | null): PathEval {
  const issues: Issue[] = [];
  const needs: string[] = ['(D) NOTAM filed 24 to 72 hours before the flight (COA C.1)'];
  const rules = ['COA-cover', 'COA-B1', 'COA-B4', 'COA-H', 'COA-C1'];
  let maxAltFt: number | null = i.nearStructure === 'none' ? 400 : null;

  if (i.los !== 'VLOS') {
    issues.push({
      status: 'stop',
      text: `${i.los} is not allowed under the COA.`,
      detail: 'The PIC and the person on the controls must be able to see the aircraft at all times (COA B.1). Fly BVLOS or ELOS under the CoW.',
    });
  }
  if (i.altitudeFt > 400) {
    issues.push(
      i.nearStructure === 'none'
        ? { status: 'stop', text: `${i.altitudeFt} ft AGL is above the COA's 400 ft limit (B.4).`, detail: 'Above 400 ft the aircraft must stay within a 400 ft radius of a structure, and always in Class G.' }
        : { status: 'caution', text: `Above 400 ft AGL: stay within 400 ft of the structure's uppermost point (B.4).` },
    );
  }
  const c = f?.controlled;
  if (!f || c == null) {
    issues.push({ status: 'unknown', text: 'Airspace class was not checked. The COA covers Class G only (B.4).' });
  } else if (c.flight.length) {
    issues.push({ status: 'stop', text: `${classText(c.flight)} at the planned altitude. The COA covers Class G only (B.4).` });
  } else if (c.buffer.length) {
    issues.push({ status: 'caution', text: `The buffer reaches ${classText(c.buffer)}. Geofence the aircraft inside the drawn area.` });
  }
  const standoff = f?.coaStandoff ?? 'unknown';
  if (standoff === 'stop') issues.push({ status: 'stop', text: 'The drawn area is inside a COA H airport or heliport standoff ring.' });
  else if (standoff === 'unknown') issues.push({ status: 'unknown', text: 'Airport standoff (COA H) was not checked.' });
  else if (standoff === 'caution') issues.push({ status: 'caution', text: 'The buffer reaches a COA H standoff ring. Geofence inside the drawn area.' });

  if (i.light === 'night') {
    needs.push('At least one VO (COA E.1)', 'Night training on record for the PIC and VO (COA E.2)', 'Anti-collision lights visible 3 SM, plus position lights (COA E.3)');
    rules.push('COA-E');
    if (!i.hasVO) issues.push({ status: 'stop', text: 'Night flights under the COA need at least one VO (E.1).' });
  }
  if (i.mission === 'emergency') rules.push('COA-C4');
  if (i.mission === 'ignition') needs.push('Aerial ignition LOA 363L-2025-00005 (OG section 4)');

  issues.push(docValidity('COA', i.flightStart ?? i.now));
  return { id: 'coa', status: worst(issues.map((x) => x.status)), maxAltFt, issues, needs, rules };
}

export function evalCow(i: AuthInput, f: AirspaceFacts | null): PathEval {
  const issues: Issue[] = [];
  const bvlos = i.los !== 'VLOS';
  const needs: string[] = [
    '(D) NOTAM filed before the flight (FFS rule for every CoW flight)',
    'ADS-B In receiver for 978 and 1090 MHz traffic (CoW 34, 35)',
    'Review the current UAS Facility Map before each flight (CoW 23)',
    i.mission === 'emergency'
      ? '1-mile hazard checklist: should be considered, not required during urgent emergency operations (CoW 28 note)'
      : '1-mile hazard checklist completed and briefed to the crew (CoW 28)',
    `Anti-collision lights visible ${i.light === 'day' ? '1 SM (day)' : '3 SM (twilight or night)'}, plus position lights (CoW 12)`,
  ];
  const rules = ['CoW-ops', 'CoW-10b', 'CoW-11', 'CoW-12', 'CoW-23', 'CoW-28', 'CoW-30', 'CoW-34', 'FFS-NOTAM'];
  if (i.light !== 'day') needs.push('Night training on record for the PIC and any VO (CoW 12.b)');

  // Altitude limit from line of sight (CoW 10.b, 11) before airspace.
  let limit = bvlos ? (i.nearStructure === 'within50' ? 400 : 200) : 400;
  const c = f?.controlled;
  let known = true;
  if (!f || c == null) {
    known = false;
    issues.push({ status: 'unknown', text: 'Airspace class was not checked. The CoW covers Class G, and B, C, D or E surface areas at or below the UASFM.' });
  } else {
    const other = c.flight.filter((k) => !CONTROLLED_COW.includes(k));
    if (other.length) {
      issues.push({ status: 'stop', text: `${classText(other)} at the planned altitude is outside the CoW's airspace authorization.` });
    }
    const gridded = c.flight.filter((k) => CONTROLLED_COW.includes(k));
    if (gridded.length) {
      if (bvlos && i.nearStructure === 'within50') limit = 200; // the 50 ft object allowance is Class G only (11.b)
      const u = f.uasfmMinFt;
      if (u === undefined) {
        known = false;
        issues.push({ status: 'unknown', text: `${classText(gridded)}: UASFM ceilings were not checked.` });
      } else if (u === null) {
        issues.push({
          status: 'stop',
          text: `${classText(gridded)} with no UASFM grid here, so the CoW gives no altitude.`,
          detail: 'Apply for an ATO COA in CAPS (CoW 30).',
        });
      } else if (u === 0) {
        issues.push({ status: 'stop', text: 'Part of the area has a 0 ft UASFM ceiling. The CoW gives no altitude there (CoW 30).' });
      } else {
        limit = Math.min(limit, u);
      }
    }
    if (c.buffer.length) {
      issues.push({ status: 'caution', text: `The buffer reaches ${classText(c.buffer)}. Geofence the aircraft inside the drawn area.` });
    }
  }
  if (i.altitudeFt > limit) {
    const why = bvlos
      ? i.nearStructure === 'within50' && limit === 400
        ? 'BVLOS within 50 ft of an object in Class G (CoW 11.b), and never above 400 ft (CoW 30)'
        : limit < 200
          ? 'the UASFM ceiling (CoW 11.c)'
          : 'BVLOS at or below 200 ft AGL (CoW 11.a)'
      : limit < 400
        ? 'VLOS up to the UASFM ceiling (CoW 10.b)'
        : 'VLOS up to 400 ft AGL (CoW 10.b)';
    issues.push({
      status: 'stop',
      text: `${i.altitudeFt} ft AGL is above the CoW limit of ${limit} ft here: ${why}.`,
      detail: `Lower the plan to ${limit} ft, or apply for an ATO COA in CAPS (CoW 30).`,
    });
  }
  if (f?.coaStandoff === 'stop') {
    issues.push({
      status: 'caution',
      text: 'Inside a COA H standoff ring. The CoW has no standoff distances, but do not interfere with airport or heliport traffic (CoW 21).',
    });
    rules.push('CoW-21');
  }
  if (i.los === 'BVLOS' && !i.hasVO) needs.push('BVLOS without a VO is allowed by the CoW (11), but FFS policy still requires a VO (POL V.1.k)');
  if (i.mission === 'ignition') needs.push('Aerial ignition LOA 363L-2025-00005 (OG section 4)');
  if (i.mission === 'emergency') rules.push('CoW-31');

  issues.push(docValidity('CoW', i.flightStart ?? i.now));
  return { id: 'cow', status: worst(issues.map((x) => x.status)), maxAltFt: known ? limit : null, issues, needs, rules };
}

/** COA and CoW together: both must cover the flight, and the stricter provision wins (CoW 9). */
export function evalCombined(coa: PathEval, cow: PathEval, i: AuthInput): PathEval {
  const issues: Issue[] = [];
  const seen = new Set<string>();
  for (const x of [...coa.issues, ...cow.issues]) {
    // The CoW's note about standoff rings does not apply when the COA's rings do.
    if (x.text.startsWith('Inside a COA H standoff ring. The CoW')) continue;
    if (!seen.has(x.text)) {
      seen.add(x.text);
      issues.push(x);
    }
  }
  if (i.los !== 'VLOS') {
    issues.push({
      status: 'stop',
      text: 'With both documents the most restrictive provision applies (CoW 9), and the COA requires VLOS (B.1).',
      detail: 'Fly BVLOS or ELOS under the CoW by itself.',
    });
  }
  const alts = [coa.maxAltFt, cow.maxAltFt];
  const maxAltFt = alts.includes(null) ? null : Math.min(...(alts as number[]));
  const needs = [...new Set([...coa.needs, ...cow.needs])].filter((n) => !n.startsWith('(D) NOTAM filed before'));
  if (i.light === 'night') needs.push('VO required at night: the COA rule (E.1) is stricter than the CoW (11)');
  return {
    id: 'coa+cow',
    status: worst(issues.map((x) => x.status)),
    maxAltFt,
    issues,
    needs,
    rules: [...new Set(['CoW-9', 'CoW-2', ...coa.rules, ...cow.rules])],
  };
}

export function evalPart107(i: AuthInput, f: AirspaceFacts | null): PathEval {
  const issues: Issue[] = [];
  const needs: string[] = ['Current Part 107 certificate and recurrent training (POL III.2.j)', 'NOTAM optional (FFS rule)'];
  const rules = ['POL-I3a', 'CFR-107.31', 'CFR-107.41', 'CFR-107.51', 'FFS-NOTAM'];
  let maxAltFt: number | null = i.nearStructure === 'none' ? 400 : null;

  if (i.mission === 'ignition') {
    issues.push({
      status: 'stop',
      text: 'Aerial ignition cannot be flown under Part 107.',
      detail: 'A small UA may not carry hazardous material (14 CFR 107.36). Fly ignition missions under the COA or CoW with LOA 363L-2025-00005.',
    });
    rules.push('CFR-107.36');
  }
  if (i.los === 'BVLOS') {
    issues.push({ status: 'stop', text: 'BVLOS is not allowed under Part 107 without a waiver (107.31).', detail: 'Use the CoW.' });
  } else if (i.los === 'ELOS') {
    issues.push(
      i.hasVO
        ? { status: 'caution', text: 'ELOS: the VO must keep the aircraft in sight for the whole flight (107.31(b)).' }
        : { status: 'stop', text: 'ELOS under Part 107 needs a VO who can see the aircraft for the whole flight (107.31).' },
    );
  }
  if (i.altitudeFt > 400) {
    issues.push(
      i.nearStructure === 'none'
        ? { status: 'stop', text: `${i.altitudeFt} ft AGL is above Part 107's 400 ft limit (107.51(b)).` }
        : { status: 'caution', text: 'Above 400 ft AGL: stay within 400 ft of the structure and no more than 400 ft above its top (107.51(b)).' },
    );
  }
  const c = f?.controlled;
  if (!f || c == null) {
    issues.push({ status: 'unknown', text: 'Airspace class was not checked. Controlled airspace needs LAANC or FAADroneZone authorization (107.41).' });
  } else if (c.flight.length) {
    const u = f.uasfmMinFt;
    if (u === undefined) {
      issues.push({ status: 'unknown', text: `${classText(c.flight)}: UASFM ceilings were not checked, so the LAANC ceiling is unknown.` });
    } else if (u === null || u === 0) {
      issues.push({
        status: 'stop',
        text: `${classText(c.flight)} with ${u === 0 ? 'a 0 ft UASFM ceiling' : 'no UASFM grid'}: LAANC is not available.`,
        detail: 'Request airspace authorization through FAADroneZone well ahead of time (107.41), or use another path.',
      });
    } else if (i.altitudeFt > u) {
      maxAltFt = u;
      issues.push({
        status: 'stop',
        text: `${i.altitudeFt} ft AGL is above the ${u} ft LAANC ceiling.`,
        detail: `Lower the plan to ${u} ft and request LAANC, or request further coordination through FAADroneZone.`,
      });
    } else {
      maxAltFt = Math.min(maxAltFt ?? 400, u);
      issues.push({ status: 'caution', text: `${classText(c.flight)}: get LAANC authorization up to ${u} ft AGL before flight (107.41).` });
    }
  } else if (c.buffer.length) {
    issues.push({ status: 'caution', text: `The buffer reaches ${classText(c.buffer)}. Geofence inside the drawn area, or get LAANC.` });
  }
  if (i.light !== 'day') {
    needs.push('Anti-collision lights visible 3 SM (107.29)');
    rules.push('CFR-107.29');
  }
  return { id: 'part107', status: worst(issues.map((x) => x.status)), maxAltFt, issues, needs, rules };
}

// ---------- Report ----------

const AUTO_ORDER: PathId[] = ['coa', 'cow', 'part107'];

export function checkAuthorization(i: AuthInput, facts: AirspaceFacts | null): AuthReport {
  const coa = evalCoa(i, facts);
  const cow = evalCow(i, facts);
  const both = evalCombined(coa, cow, i);
  const p107 = evalPart107(i, facts);
  const paths = [coa, cow, both, p107];
  const byId = (id: PathId) => paths.find((p) => p.id === id)!;

  const fits = (s: Status) => s === 'clear' || s === 'caution';
  const recommended =
    AUTO_ORDER.find((id) => fits(byId(id).status)) ?? AUTO_ORDER.find((id) => byId(id).status === 'unknown') ?? null;
  const path = i.choice === 'auto' ? recommended : i.choice;

  const notam: AuthReport['notam'] = path == null ? 'unknown' : path === 'part107' ? 'optional' : 'required';
  const checks = [pathCard(i, facts, paths, path, recommended), crewCard(i), notamCard(i, path), docsCard(i, path)];
  return { overall: worst(checks.map((c) => c.status)), path, recommended, paths, notam, checks };
}

/** Restrictions that apply whichever path is used. */
function commonIssues(f: AirspaceFacts | null): Finding[] {
  const out: Finding[] = [];
  const tfr = f?.tfr ?? 'unknown';
  if (tfr === 'stop') {
    out.push({
      status: 'stop',
      text: 'Inside a TFR: no path covers it without approval.',
      detail:
        'Get approval from the TFR\'s managing agency before flight (COA authorization paragraph; POL V.1.m.i). For a wildfire TFR, coordinate with the incident. If the TFR requires it, request an SGI waiver from the SOSC at 202-267-8276.',
    });
  } else if (tfr === 'unknown') {
    out.push({ status: 'unknown', text: 'TFRs were not checked. Check tfr.faa.gov before choosing a path.' });
  }
  const sua = f?.regulatorySua ?? 'unknown';
  if (sua === 'stop') {
    out.push({
      status: 'stop',
      text: 'A restricted or prohibited area reaches the drawn area: permission from the controlling agency is required under every path.',
      detail: 'COA G.1, CoW 24, POL I.3.f. Scheduling agencies are listed in AP/1B and JO 7400.10.',
    });
  } else if (sua === 'unknown') {
    out.push({ status: 'unknown', text: 'Special use airspace was not checked.' });
  }
  return out;
}

function noPathAdvice(i: AuthInput): Finding {
  return i.mission === 'emergency'
    ? {
        status: 'stop',
        text: 'No standing authorization covers this flight. For an emergency, request an SGI through the SOSC at 202-267-8276.',
        detail: 'COA B.10 and CoW 31. Or change the plan (altitude, area, line of sight) to fit a path.',
        link: { href: 'https://www.faa.gov/uas/advanced_operations/emergency_situations', label: 'FAA emergency SGI process' },
      }
    : {
        status: 'stop',
        text: 'No standing authorization covers this flight. Change the plan, or apply for an ATO COA in CAPS.',
        detail: 'CoW 30. Requests go through the UAS Operations Manager (POL III.2.n).',
        link: { href: 'https://caps.faa.gov/coaportal', label: 'FAA CAPS portal' },
      };
}

function pathCard(i: AuthInput, f: AirspaceFacts | null, paths: PathEval[], path: PathId | null, recommended: PathId | null): CheckResult {
  const base = { id: 'auth-path', title: 'Authorization path' };
  const findings: Finding[] = [];
  const chosen = path ? paths.find((p) => p.id === path)! : null;
  const common = commonIssues(f);

  if (chosen) {
    for (const x of chosen.issues) findings.push({ ...x });
    for (const n of chosen.needs) findings.push({ status: 'clear', text: `Needs: ${n}` });
  } else {
    findings.push(noPathAdvice(i));
  }
  findings.push(...common);

  // One line for each other path so the pilot sees the alternatives.
  for (const p of paths) {
    if (p.id === path || (p.id === 'coa+cow' && path !== 'coa' && path !== 'cow')) continue;
    const first = p.issues.find((x) => x.status === 'stop') ?? p.issues.find((x) => x.status === 'unknown');
    const fitsToo = chosen && chosen.status !== 'stop' ? 'also fits' : 'fits';
    const verdict = p.status === 'stop' ? 'does not fit' : p.status === 'unknown' ? 'not confirmed' : fitsToo;
    findings.push({
      status: 'clear',
      text: `${PATH_LABEL[p.id]} ${verdict}${p.maxAltFt != null && p.status !== 'stop' ? ` (up to ${p.maxAltFt} ft AGL)` : ''}${first && p.status !== 'clear' && p.status !== 'caution' ? `: ${first.text}` : ''}`,
    });
  }

  const status = worst([chosen ? chosen.status : 'stop', ...common.map((c) => c.status)]);
  let summary: string;
  if (!chosen) summary = 'No path covers the flight as planned.';
  else if (chosen.status === 'stop')
    summary = `${PATH_TITLE[chosen.id]} does not cover the flight as planned${recommended && recommended !== chosen.id ? `. ${PATH_LABEL[recommended]} may.` : '.'}`;
  else if (chosen.status === 'unknown') summary = `${PATH_TITLE[chosen.id]}, if the unchecked items clear.`;
  else
    summary = `Fly under the ${PATH_TITLE[chosen.id]}${chosen.maxAltFt != null ? `, up to ${chosen.maxAltFt} ft AGL` : ''}${i.choice === 'auto' ? ' (recommended)' : ''}.`;
  if (status === 'stop' && chosen && chosen.status !== 'stop') summary += ' Approval needed first.';

  return {
    ...base,
    status,
    summary,
    findings,
    rules: chosen ? chosen.rules : ['COA-B10', 'CoW-30', 'CoW-31'],
    dataNote:
      i.choice === 'auto'
        ? 'Recommended in this order when more than one fits: COA, CoW, Part 107. Pick a path under Mission and crew to see its rules.'
        : undefined,
  };
}

function crewCard(i: AuthInput): CheckResult {
  const base = { id: 'auth-crew', title: 'Crew', rules: ['POL-V1k', 'POL-V1l', 'POL-IV2a'] };
  const findings: Finding[] = [];
  const reasons = [
    i.los === 'ELOS' && 'ELOS',
    i.los === 'BVLOS' && 'BVLOS',
    i.light === 'night' && 'night',
    i.mission === 'ignition' && 'aerial ignition',
  ].filter(Boolean) as string[];
  const trainee = i.pilot === 'trainee';
  const sup = i.supervisor.trim();

  if (isComplex(i)) {
    findings.push(
      i.hasVO
        ? { status: 'clear', text: `Two-person crew (RPIC and VO) for ${reasons.join(', ')}.` }
        : { status: 'stop', text: `${reasons.join(', ')} needs a two-person crew: the RPIC and a VO (POL V.1.k${i.mission === 'ignition' ? ', VI.1.e' : ''}).` },
    );
  }
  if (trainee) {
    if (isComplex(i) && !sup) {
      findings.push({ status: 'stop', text: `A UASP trainee may not fly a ${reasons.join(', ')} mission without direct supervision of a qualified UASP (POL V.1.l).`, detail: 'Enter the supervisor\'s name.' });
    } else if (i.mission === 'emergency' && !sup) {
      findings.push({ status: 'stop', text: 'A trainee flies without a qualified UASP only for training and proficiency, in non-emergency situations (POL IV.2.a.iv).', detail: 'Enter the supervisor\'s name.' });
    } else if (!sup && i.mission !== 'training') {
      findings.push({ status: 'caution', text: 'Without a qualified UASP present, a trainee may fly for training and proficiency only (POL IV.2.a.iv).' });
    } else if (sup) {
      findings.push({ status: 'clear', text: `Supervised by ${sup} (qualified UASP).` });
    }
  }
  if (i.mission === 'ignition') {
    findings.push({
      status: trainee ? 'caution' : 'clear',
      text: trainee
        ? `The ignition mission must be led by the qualified UASP${sup ? ` (${sup})` : ''}; the trainee may act as remote pilot under direct supervision (POL VI.1.c, VI.1.d).`
        : 'Ignition: the RPIC may not also be the Burn Boss or IC (POL VI.1.b), and needs the Burn Boss or IC\'s approval to start firing (VI.1.k, VI.1.p).',
    });
    base.rules.push('POL-VI1');
  }
  const status = findings.length ? worst(findings.map((x) => x.status)) : 'clear';
  return {
    ...base,
    status,
    summary:
      status === 'stop'
        ? 'Crew does not meet FFS policy for this mission.'
        : isComplex(i)
          ? 'Two-person crew in place.'
          : trainee && !sup
            ? 'Trainee flying without a qualified UASP.'
            : 'Single pilot allowed for a VLOS daytime flight.',
    findings,
  };
}

const HELPER: Finding = {
  status: 'clear',
  text: 'The NOTAM helper on the Tools tab fills in the center point (VOR fix/radial/distance and lat/long), radius, altitude, times and contact, ready for 1800wxbrief.com or the phone call.',
  link: { href: '#tool:notam-tool', label: 'Open the NOTAM helper' },
};

function notamCard(i: AuthInput, path: PathId | null): CheckResult {
  const base = { id: 'auth-notam', title: 'NOTAM', rules: ['FFS-NOTAM', 'COA-C1', 'COA-C2', 'COA-C3', 'COA-C4'] };
  const findings: Finding[] = [];
  const number = i.notamNumber.trim();
  const filed = !!i.notamFiled || !!number;
  const filedText = number ? `filed as ${number}` : 'filed';

  if (path === 'part107') {
    return {
      ...base,
      status: 'clear',
      summary: filed ? `Optional under Part 107; ${filedText}.` : 'Optional under Part 107 (FFS rule).',
      findings: [{ status: 'clear', text: 'FFS files a NOTAM for every COA or CoW flight. Under Part 107 it is optional.' }, HELPER],
    };
  }
  const required = path ? 'Required: FFS files a (D) NOTAM for every COA or CoW flight.' : 'Required if the flight goes ahead under the COA or CoW.';
  if (i.notam) {
    const r = Math.ceil((i.notam.radiusM / 1852) * 10) / 10;
    findings.push({
      status: 'clear',
      text: `File as a point and radius: ${i.notam.center[1].toFixed(4)}, ${i.notam.center[0].toFixed(4)}, ${r.toFixed(1)} NM, surface to ${i.altitudeFt} ft AGL (COA C.2).`,
      detail: 'Give FSS your name and contact number, the location, altitude and area, and the time and nature of the activity (COA C.1.b).',
      link: { href: 'tel:18774876867', label: 'Call NOTAM FSS 1-877-487-6867' },
    });
  }

  let status: Status;
  let summary: string;
  if (filed) {
    status = 'clear';
    summary = `NOTAM ${filedText}. Cancel it when the flight is done or will not happen (COA C.3).`;
  } else if (i.mission === 'emergency') {
    status = 'caution';
    summary = 'Emergency response: file as soon as practical before flight (COA C.4).';
    findings.unshift({
      status: 'caution',
      text: 'First responders may file as soon as practical before flight, not 24 hours ahead.',
      detail: 'If issuing the NOTAM would endanger people on the ground it may be left out, but be ready to justify that to the FAA (COA C.4).',
    });
  } else if (!i.flightStart) {
    status = 'caution';
    summary = 'Set the planned start time to see the 24 to 72 hour filing window.';
  } else {
    const start = i.flightStart.getTime();
    const open = new Date(start - 72 * 36e5);
    const close = new Date(start - 24 * 36e5);
    const now = i.now.getTime();
    const window = `Window: ${fmtWhen(open)} to ${fmtWhen(close)}.`;
    if (now >= start) {
      status = 'caution';
      summary = 'The planned start time has passed. Update it to check the filing window.';
    } else if (now > close.getTime()) {
      status = 'stop';
      summary = 'Less than 24 hours before the flight: too late for a routine NOTAM (COA C.1).';
      findings.unshift({
        status: 'stop',
        text: `${window} Move the start time, or if this is an emergency response set the mission type to Emergency (COA C.4).`,
      });
    } else if (now < open.getTime()) {
      status = 'caution';
      summary = `Filing opens ${fmtWhen(open)} and closes ${fmtWhen(close)}.`;
      findings.unshift({ status: 'caution', text: `Too early to file. ${window}` });
    } else {
      status = 'caution';
      summary = `File now. The window closes ${fmtWhen(close)}.`;
      findings.unshift({ status: 'caution', text: window });
    }
  }
  findings.push(HELPER);
  findings.push({ status: 'clear', text: 'Cancel the NOTAM when operations are done or will not happen (COA C.3).' });
  return { ...base, status, summary: path ? summary : `${required} ${summary}`, findings };
}

function docsCard(i: AuthInput, path: PathId | null): CheckResult {
  const on = i.flightStart ?? i.now;
  const docs: ('COA' | 'CoW')[] = path === 'coa' ? ['COA'] : path === 'cow' ? ['CoW'] : path === 'coa+cow' ? ['COA', 'CoW'] : [];
  const all: ('COA' | 'CoW')[] = ['COA', 'CoW'];
  // Both documents are listed; only the ones this path uses set the card's status.
  const findings: Finding[] = all.map((d) => docValidity(d, on));
  findings.push({
    status: 'clear',
    text: 'Keep a copy of the COA and CoW at the ground control station; a digital copy is fine (COA A.2, CoW 4).',
  });
  const status = docs.length ? worst(docs.map((d) => docValidity(d, on).status)) : 'clear';
  return {
    id: 'auth-docs',
    title: 'Authorization documents',
    status,
    summary:
      status === 'stop'
        ? 'An authorization this flight needs is not in effect on the flight date.'
        : status === 'caution'
          ? 'An authorization this flight needs expires within 90 days.'
          : docs.length
            ? `In effect on ${on.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.`
            : 'No FFS authorization document needed for this path.',
    findings,
    rules: ['COA-dates', 'CoW-dates', 'COA-A2', 'CoW-4'],
  };
}
