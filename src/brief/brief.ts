import type { AirspaceReport } from '../checks';
import type { AuthReport, Light, Los, Mission } from '../checks/authorization';
import { PATH_TITLE } from '../checks/authorization';
import type { WeatherReport } from '../checks/weather';
import type { CheckResult } from '../checks/types';
import { ON_SCENE_LABEL, type CrewedReport } from '../checks/crewed';
import { freqSummary, type FreqPlan } from '../checks/frequencies';
import { emptyEntry, GROUP_LABEL, LEVEL_LABEL, SEVERITY_LABEL, LIKELIHOOD_LABEL, type GroundType, type HazardEntry, type RiskAssessment } from './risk';

/**
 * Section D of the scope doc: the guided pre-flight brief (OG section 1),
 * the CoW 28 1-mile hazard checklist, aerial ignition extras, the landowner
 * reminder and the crew acknowledgment. Pure: the UI renders the sections
 * this builds and writes pilot input back into BriefState.
 */

export interface Ack {
  name: string;
  role: string;
  /** ISO time the person acknowledged. */
  at: string;
}

export interface BriefState {
  rpic: string;
  /** NWCG-style radio call sign, e.g. "Unmanned Romeo 41". */
  callSign: string;
  carded: boolean;
  ffsAircraft: boolean;
  uasNumber: string;
  objective: string;
  success: string;
  /** Why fly: the benefit weighed against the risk (NWCG PMS 515). */
  benefit: string;
  roles: string;
  dispatch: boolean;
  aerialSup: boolean;
  frequencies: string;
  /** Incident air-to-ground channels the UAS team monitors (OG resource order). */
  agPrimary: string;
  agSecondary: string;
  /** Radios set to the frequencies to monitor near the area. */
  radiosSet: boolean;
  contacts: boolean;
  /** Two-way contact tested with air and ground resources (NWCG comms go/no-go, POL V.2.a.ii). */
  commsTested: boolean;
  wxBriefed: boolean;
  deconflicted: boolean;
  planBriefed: boolean;
  aircraftCapable: boolean;
  emergencyPlan: boolean;
  lowLevel: string;
  lowLevelOk: boolean;
  traffic: string;
  obstacleOk: boolean;
  c2: boolean;
  lrzOk: boolean;
  incidentAc: string;
  sepPlan: string;
  ftaClearance: boolean;
  /** No aircraft on the fire: Dispatch and the IC confirmed none on scene or en route (PMS 515 Scenario 3). */
  noAcConfirmed: boolean;
  /** Blind call made on air-to-ground before launch (PMS 515 Scenario 3). */
  blindCall: boolean;
  adsbWatched: boolean;
  burnBoss: string;
  geofence: boolean;
  structures500: boolean;
  commSeq: boolean;
  landowner: '' | 'ffs' | 'form';
  /** After landing (PMS 515, POL V.2.c). Ticked after the flight; never holds up the launch. */
  afterNotify: boolean;
  afterFollowing: boolean;
  afterLog: boolean;
  afterInspect: boolean;
  afterDebrief: boolean;
  afterReport: boolean;
  ground: GroundType;
  risk: Record<string, HazardEntry>;
  approver: string;
  acks: Ack[];
  /** Fingerprint of the plan and assessment the crew acknowledged. */
  ackSig: string;
  log: { at: string; text: string }[];
}

export const DEFAULT_BRIEF: BriefState = {
  rpic: '',
  callSign: '',
  carded: false,
  ffsAircraft: false,
  uasNumber: '',
  objective: '',
  success: '',
  benefit: '',
  roles: '',
  dispatch: false,
  aerialSup: false,
  frequencies: '',
  agPrimary: '',
  agSecondary: '',
  radiosSet: false,
  contacts: false,
  commsTested: false,
  wxBriefed: false,
  deconflicted: false,
  planBriefed: false,
  aircraftCapable: false,
  emergencyPlan: false,
  lowLevel: '',
  lowLevelOk: false,
  traffic: '',
  obstacleOk: false,
  c2: false,
  lrzOk: false,
  incidentAc: '',
  sepPlan: '',
  ftaClearance: false,
  noAcConfirmed: false,
  blindCall: false,
  adsbWatched: false,
  burnBoss: '',
  geofence: false,
  structures500: false,
  commSeq: false,
  landowner: '',
  afterNotify: false,
  afterFollowing: false,
  afterLog: false,
  afterInspect: false,
  afterDebrief: false,
  afterReport: false,
  ground: '',
  risk: {},
  approver: '',
  acks: [],
  ackSig: '',
  log: [],
};

export function hazardEntry(b: BriefState, id: string): HazardEntry {
  return (b.risk[id] ??= emptyEntry());
}

/**
 * done: complete; todo: pilot still has to do it; stop: blocks the flight; na: does not apply;
 * info: optional and not done yet; note: reference text only (a radio script, an altitude to report).
 */
export type ItemStatus = 'done' | 'todo' | 'stop' | 'na' | 'info' | 'note';

export type BoolField = { [K in keyof BriefState]: BriefState[K] extends boolean ? K : never }[keyof BriefState];
export type TextField = { [K in keyof BriefState]: BriefState[K] extends string ? K : never }[keyof BriefState];

export interface BriefItem {
  id: string;
  label: string;
  status: ItemStatus;
  /** Text from the checks, shown under the label. */
  detail?: string;
  input?:
    | { kind: 'check'; field: BoolField }
    | { kind: 'text'; field: TextField; placeholder?: string; multiline?: boolean }
    | { kind: 'select'; field: TextField; options: [string, string][] };
  /** Not required for this flight; shown as a recommendation. */
  optional?: boolean;
}

export interface BriefSection {
  id: string;
  title: string;
  rules: string[];
  items: BriefItem[];
  note?: string;
}

export interface BriefContext {
  mission: Mission;
  los: Los;
  light: Light;
  pilot: 'uasp' | 'trainee';
  supervisor: string;
  hasVO: boolean;
  altitudeFt: number;
  lrzCount: number;
  aircraftName: string;
  auth: AuthReport;
  report: AirspaceReport;
  weather: WeatherReport | null;
  risk: RiskAssessment;
  ranAt: string;
  /** Identifies the drawn area, so redrawing it calls for a new acknowledgment. */
  shapeKey: string;
  /** Crewed aircraft coordination check; null if the checks have not run. */
  crewed?: CrewedReport | null;
  /** What the pilot set about crewed aircraft on scene ('' = not set). */
  onScene?: string;
  /** Frequencies to monitor near the area; null if the list is not loaded. */
  freq?: FreqPlan | null;
  /** Ground elevation and altimeter setting, for the altitude to report in MSL (NWCG PMS 515). */
  radio?: RadioInfo | null;
}

export interface RadioInfo {
  /** Ground elevation at the area center, ft MSL. */
  groundFt: number;
  /** True when the ground elevation is a fallback, not a USGS lookup. */
  groundAssumed: boolean;
  /** Where the ground figure is from, e.g. "at the area center". */
  groundWhere: string;
  /** Altimeter setting from the Tools tab, inHg; null if none entered. */
  altimeterInHg: number | null;
  /** Where the setting came from (e.g. "KTLH METAR 1353Z"), or '' if typed in. */
  altimeterFrom: string;
}

/** Highest altitude to report, ft MSL, rounded up to the next 100 ft as pilots say it on the radio. */
export function reportAltitudeMsl(groundFt: number, aglFt: number): number {
  return Math.ceil((groundFt + aglFt) / 100) * 100;
}

const fmtFt = (v: number) => Math.round(v).toLocaleString('en-US');

/** Radio scripts in the NWCG PMS 515 pattern, filled in with this flight's call sign, altimeter and altitude. */
export function radioScripts(o: { callSign: string; altimeter: string; altitude: string; present: boolean; fta: boolean }): { first: string; blind: string; inbound: string } {
  const cs = o.callSign.trim() || 'Unmanned Romeo 4_';
  const alt = o.altimeter || '(altimeter)';
  return {
    first:
      `"${o.fta ? '(Air Attack / aerial supervision)' : '(Aircraft or aerial supervision)'}, ${cs} on air-to-ground." … ` +
      `"${cs}, on the ground at (location), requesting altimeter." … ` +
      `"${cs}, altimeter ${alt}, requesting ${o.altitude} and below for UAS mission in (area)." Then: "advise when your mission is complete."`,
    blind:
      `To Dispatch: "${cs} operating on the (incident), please advise any aircraft en route." ` +
      `Blind call: "${cs}, in the blind, altimeter ${alt}, at or below ${o.altitude}. Any aircraft in the vicinity of the (incident), please advise on air-to-ground."`,
    inbound: `If an aircraft calls inbound: "(Aircraft), ${cs}, altimeter ${alt}, at or below ${o.altitude}, over (location)." Then land or hold as they need.`,
  };
}

const checkOf = (r: AirspaceReport, id: string): CheckResult | undefined => r.checks.find((c) => c.id === id);

function boolItem(b: BriefState, id: string, label: string, field: BoolField, extra: Partial<BriefItem> = {}): BriefItem {
  const status: ItemStatus = b[field] ? 'done' : extra.optional ? 'info' : 'todo';
  return { id, label, status, input: { kind: 'check', field }, ...extra };
}

function textItem(b: BriefState, id: string, label: string, field: TextField, extra: Partial<BriefItem> & { placeholder?: string; multiline?: boolean } = {}): BriefItem {
  const { placeholder, multiline, ...rest } = extra;
  const status: ItemStatus = String(b[field]).trim() ? 'done' : rest.optional ? 'info' : 'todo';
  return { id, label, status, input: { kind: 'text', field, placeholder, multiline }, ...rest };
}

/** Does the chosen authorization path use the CoW? CoW 28 applies then. */
export function usesCow(auth: AuthReport): boolean {
  return auth.path === 'cow' || auth.path === 'coa+cow';
}

export function buildBrief(b: BriefState, c: BriefContext): BriefSection[] {
  const sections: BriefSection[] = [];
  const authCheck = c.auth.checks[0];
  const authOk = !!c.auth.path && authCheck.status !== 'stop';
  const emergency = c.mission === 'emergency';
  const ignition = c.mission === 'ignition';
  /** Wildland fire: the Fire Traffic Area applies (NWCG). */
  const fire = c.crewed?.fta ?? emergency;

  // ---------- Big 3 (D2) ----------
  sections.push({
    id: 'big3',
    title: 'Big 3',
    rules: ['OG-1', 'POL-I3a', 'POL-V2a1'],
    items: [
      {
        id: 'auth',
        label: c.auth.path ? `Airspace authorization: ${PATH_TITLE[c.auth.path]}` : 'Airspace authorization',
        status: authOk && c.auth.overall !== 'stop' ? (authCheck.status === 'unknown' ? 'todo' : 'done') : 'stop',
        detail: [
          authCheck.summary,
          ...c.auth.checks.filter((x) => x !== authCheck && x.status === 'stop').map((x) => `${x.title}: ${x.summary}`),
          c.auth.notam === 'required' ? 'NOTAM required.' : '',
        ].filter(Boolean).join(' '),
      },
      textItem(b, 'rpic', 'RPIC name', 'rpic'),
      boolItem(b, 'carded', `RPIC is a carded FFS remote pilot${c.pilot === 'trainee' ? ` (trainee, supervised by ${c.supervisor || 'a qualified UASP'})` : ''}`, 'carded'),
      boolItem(b, 'ffsAircraft', `FFS aircraft: ${c.aircraftName}`, 'ffsAircraft'),
      textItem(b, 'uasNumber', 'UAS number (tail or FFS number)', 'uasNumber', { placeholder: 'e.g. FFS-UAS-12' }),
    ],
  });

  // ---------- Mission ----------
  sections.push({
    id: 'mission',
    title: 'Mission',
    rules: ['OG-1', 'PMS515-Risk'],
    items: [
      textItem(b, 'objective', 'Objective and intent of this flight', 'objective', { multiline: true }),
      textItem(b, 'success', 'What success looks like', 'success', { optional: true, multiline: true }),
      textItem(b, 'benefit', 'Benefit: why fly, and is it worth the risk?', 'benefit', {
        optional: !(emergency || ignition),
        multiline: true,
        placeholder: 'e.g. Spot-fire detection on the east flank keeps crews out of heavy smoke',
        detail: emergency ? "Check the incident's tempo before asking to fly: the UAS mission may not be a priority right now (NWCG PMS 515)." : undefined,
      }),
      textItem(b, 'roles', 'Roles: who flies, who watches, who handles radio traffic', 'roles', { multiline: true, placeholder: 'RPIC: ..., VO: ..., Radio: ...' }),
    ],
  });

  // ---------- Communications ----------
  const fq = c.freq ? freqSummary(c.freq) : [];
  sections.push({
    id: 'comms',
    title: 'Communications',
    rules: ['OG-1', 'POL-V2a2', 'CoW-22', 'NWCG-AirGuard'],
    items: [
      boolItem(b, 'dispatch', emergency || ignition ? 'Dispatch and the IC / Burn Boss contacted' : 'Dispatch contacted', 'dispatch'),
      boolItem(b, 'aerialSup', 'Aerial supervision contacted, or none assigned', 'aerialSup', { optional: !(emergency || ignition) }),
      textItem(b, 'agPrimary', 'Air-to-ground channel the UAS team monitors (primary)', 'agPrimary', {
        optional: !emergency,
        placeholder: 'e.g. A/G 15 167.525',
        detail: emergency ? 'Assigned by the IC (resource order, IAP / ICS-205). Tell dispatch which channel you will monitor.' : undefined,
      }),
      textItem(b, 'agSecondary', 'Air-to-ground channel (secondary)', 'agSecondary', { optional: true, placeholder: 'e.g. A/G 71 168.675' }),
      textItem(b, 'frequencies', 'Dispatch, command and ground tactical channels', 'frequencies', { placeholder: 'e.g. Tac 2, Command A' }),
      {
        ...boolItem(b, 'radiosSet', 'Radios set to monitor the aviation frequencies near the area', 'radiosSet'),
        detail: fq.length ? `${fq.join('; ')}. Full list on the Checks tab.` : c.freq?.missing ?? 'Frequency list not loaded. Run the checks.',
      },
      boolItem(b, 'contacts', 'Contacts at hand: Dispatch, ATC, ARTCC (CoW 29 fly-away calls)', 'contacts'),
      {
        ...boolItem(b, 'commsTested', 'Radio check done: two-way contact with ground (and air) resources', 'commsTested', { optional: !(emergency || ignition) }),
        detail: 'Do not fly a mission if you cannot talk to the air and ground resources around you (NWCG PMS 515; POL V.2.a.ii).',
      },
    ],
  });

  // ---------- Radio calls and altitude (NWCG PMS 515) ----------
  const r = c.radio ?? null;
  const altMsl = r ? reportAltitudeMsl(r.groundFt, c.altitudeFt) : null;
  const altSay = altMsl != null ? `${fmtFt(altMsl)}` : '(altitude MSL)';
  const altimeter = r?.altimeterInHg != null ? r.altimeterInHg.toFixed(2) : '';
  const present = !!c.crewed?.present;
  const scripts = radioScripts({ callSign: b.callSign, altimeter, altitude: altSay, present, fta: fire });
  const radioItems: BriefItem[] = [
    textItem(b, 'callSign', 'Call sign', 'callSign', {
      optional: !(emergency || ignition),
      placeholder: 'e.g. Unmanned Romeo 41',
      detail: '"Unmanned", then R for rotor-wing (F fixed-wing), the NWCG type (FFS aircraft are Type 3 or 4) and the aircraft number on the incident. Keep it if you switch between Type 3 and 4 aircraft.',
    }),
    {
      id: 'altMsl',
      label: altMsl != null ? `Altitude to report: at or below ${fmtFt(altMsl)} ft MSL` : 'Altitude to report in MSL: run the checks first',
      status: 'note',
      detail:
        r && altMsl != null
          ? `${c.altitudeFt} ft AGL + ground ${fmtFt(r.groundFt)} ft MSL ${r.groundWhere}${r.groundAssumed ? ' (assumed: no ground lookup, so type it in on the Tools tab)' : ''} = ${fmtFt(r.groundFt + c.altitudeFt)} ft MSL, rounded up. Crewed pilots set to the same altimeter read MSL; your drone shows height above takeoff.`
          : undefined,
    },
    {
      id: 'altimeter',
      label: altimeter ? `Altimeter setting: ${altimeter} inHg${r?.altimeterFrom ? ` (${r.altimeterFrom})` : ''}` : 'Altimeter setting: none entered',
      status: 'note',
      detail: altimeter
        ? 'Use the setting aerial supervision gives you if it differs. Update it on the Tools tab.'
        : 'Ask aerial supervision for it on first contact, or enter the nearest METAR, ATIS or AWOS setting on the Tools tab.',
    },
  ];
  if (fire && c.onScene === 'none') {
    radioItems.push({ id: 'script-blind', label: 'Before launch: confirm with Dispatch, then call in the blind', status: 'note', detail: scripts.blind });
  } else {
    radioItems.push({ id: 'script-first', label: 'First call to aerial supervision or aircraft on scene', status: 'note', detail: scripts.first });
  }
  radioItems.push({ id: 'script-inbound', label: 'Answering an inbound aircraft', status: 'note', detail: scripts.inbound });
  sections.push({
    id: 'radio',
    title: 'Radio calls and altitude',
    rules: ['PMS515-Radio', 'PMS515-NoAircraft', 'FAA-altimeter'],
    note: emergency || ignition ? undefined : 'NWCG radio practice for incidents. Optional on this mission.',
    items: radioItems,
  });

  // ---------- Safety ----------
  const wxStop = c.weather?.checks.some((x) => x.status === 'stop');
  const airChecks = [...c.report.checks.filter((x) => ['tfr', 'sua', 'mtr', 'deconfliction'].includes(x.id)), ...(c.crewed ? [c.crewed] : [])];
  const airDetail = airChecks.filter((x) => x.status !== 'clear').map((x) => `${x.title}: ${x.summary}`).join(' ') || 'No TFR, SUA, MTR or nearby airport conflicts found.';
  sections.push({
    id: 'safety',
    title: 'Safety',
    rules: ['OG-1', 'POL-V2a3', 'POL-V1f', 'CoW-29', 'PMS515-LostLink', 'POL-V3'],
    items: [
      {
        id: 'wx',
        label: 'Weather: current and forecast',
        status: !c.weather ? 'todo' : wxStop ? 'stop' : b.wxBriefed ? 'done' : 'todo',
        detail: c.weather
          ? c.weather.checks.filter((x) => x.status !== 'clear').map((x) => `${x.title}: ${x.summary}`).join(' ') || 'Weather check found nothing near the limits.'
          : 'Weather not loaded. Refresh it on the Checks tab.',
        input: { kind: 'check', field: 'wxBriefed' },
      },
      {
        ...boolItem(b, 'deconflicted', 'Airspace deconflicted with agency, private and military aircraft', 'deconflicted'),
        ...(airChecks.some((x) => x.status === 'stop') ? { status: 'stop' as const } : {}),
        detail: airDetail,
      },
      {
        ...boolItem(b, 'planBriefed', 'Flight plan briefed: area, altitude, route and LRZ', 'planBriefed'),
        detail: `Max ${c.altitudeFt} ft AGL, ${c.los}, ${c.light}. ${c.lrzCount ? `${c.lrzCount} LRZ pin${c.lrzCount === 1 ? '' : 's'}.` : 'No LRZ pin yet.'}`,
      },
      boolItem(b, 'aircraftCapable', 'Aircraft capable of the mission: payload fitted, preflight checklist done, no open discrepancy', 'aircraftCapable'),
      {
        ...boolItem(b, 'emergencyPlan', `Emergency plans reviewed: fly-away, lost link, medical, safety zones and escape routes${ignition || emergency ? ', hang fire' : ''}`, 'emergencyPlan'),
        detail:
          'Lost link or lost sight: tell aerial supervision, aircraft and ground crews; clear the airspace; tell Dispatch; wait out the battery; then search. ' +
          'Mishap: District Dispatch, State OIC and UAS Operations Manager; NTSB 844-373-9922 for a serious accident. Full card on the Tools tab.',
      },
    ],
  });

  // ---------- Crewed aircraft (deconfliction module) ----------
  const cr = c.crewed ?? null;
  const tfrOver = c.report.facts.tfr === 'stop';
  const onScene = c.onScene ?? '';
  const crewedItems: BriefItem[] = [
    {
      id: 'crewed-check',
      label: `Crewed aircraft on scene: ${onScene && onScene in ON_SCENE_LABEL ? ON_SCENE_LABEL[onScene as keyof typeof ON_SCENE_LABEL] : 'not set'}`,
      status: !cr ? 'todo' : cr.status === 'stop' ? 'stop' : !onScene ? 'todo' : 'done',
      detail: !cr
        ? 'Run the checks.'
        : [cr.summary, ...cr.findings.filter((f) => f.status === 'stop' && f.text !== cr.summary).map((f) => f.text)].join(' ') +
          (onScene ? '' : ' Set it on the Area tab.'),
    },
    textItem(b, 'incidentAc', 'Aircraft on scene: type and tail number (incident aircraft, then media, medical and others)', 'incidentAc', {
      optional: !present,
      multiline: true,
      placeholder: 'e.g. Helo 2FS (Bell 407), Air Attack N123AB',
    }),
    textItem(b, 'sepPlan', 'Separation plan and the call to land or hold', 'sepPlan', {
      optional: !present,
      multiline: true,
      placeholder: 'e.g. UAS stays west of CR 12 below 300 ft; lands when Helo 2FS calls inbound',
    }),
  ];
  if ((cr?.emergency ?? emergency) && (present || tfrOver)) {
    crewedItems.push({
      ...boolItem(b, 'ftaClearance', 'Clearance from aerial supervision (ATGS, ASM or HLCO) before launch', 'ftaClearance'),
      detail: tfrOver
        ? 'Inside the TFR, clearance from the controlling aircraft is required.'
        : fire
          ? 'Fire Traffic Area protocol: contact, clearance, comply. Stay on the ground until cleared.'
          : 'Contact, clearance, comply. Stay on the ground until cleared.',
    });
  } else if (fire && onScene === 'none') {
    crewedItems.push(
      {
        ...boolItem(b, 'noAcConfirmed', 'Dispatch and the IC confirm no aircraft on scene or en route', 'noAcConfirmed'),
        detail: 'NWCG PMS 515, Scenario 3. Ask Dispatch to tell you of any aircraft heading to the incident.',
      },
      {
        ...boolItem(b, 'blindCall', 'Blind call made on air-to-ground before launch (and Victor AM if assigned)', 'blindCall'),
        detail: `${scripts.blind.replace(/^To Dispatch: "[^"]*" /, '')} While you fly, answer any inbound aircraft's call and land if they need the airspace.`,
      },
    );
  }
  crewedItems.push(
    boolItem(b, 'adsbWatched', 'ADS-B In on and watched by a crew member', 'adsbWatched', { optional: !cr?.usesCow, detail: cr?.usesCow ? 'Required under the CoW (CoW 34).' : 'Recommended.' }),
  );
  sections.push({
    id: 'crewed',
    title: 'Crewed aircraft',
    rules: ['POL-V1f', 'POL-V1j', 'PMS515-FTA', 'PMS515-NoAircraft', 'PMS515-VertSep', 'CoW-20', 'CoW-22', 'CoW-34', 'CoW-37'],
    note: [
      fire ? 'Wildland fire: Fire Traffic Area rings (12 NM, 7 NM) are on the map.' : '',
      cr?.usesCow ? 'Within 500 ft of a crewed aircraft? Report it to the FAA (CoW 37).' : '',
    ].filter(Boolean).join(' ') || undefined,
    items: crewedItems,
  });

  // ---------- CoW 28 1-mile hazard checklist (D4) ----------
  const cow = usesCow(c.auth);
  const optional = !cow || emergency;
  const decon = checkOf(c.report, 'deconfliction');
  const oneMile = decon?.findings.filter((f) => f.status === 'caution' && /within 1 statute mile/i.test(f.detail ?? '')).map((f) => f.text) ?? [];
  const sua = checkOf(c.report, 'sua');
  const obs = checkOf(c.report, 'obstacles');
  const lowDetail = [
    oneMile.length ? `Within 1 SM: ${oneMile.join('; ')}.` : decon?.status === 'unknown' ? 'Airport data not loaded.' : 'No airports, heliports or strips within 1 SM in FAA data.',
    sua && sua.status !== 'clear' ? `SUA: ${sua.summary}` : '',
    cr?.helo.length ? `Helo pins: ${cr.helo.map((h) => h.pin.name).join(', ')}.` : '',
    'Add ag fields, tour routes and helicopter landing spots you know of.',
  ].filter(Boolean).join(' ');
  sections.push({
    id: 'cow28',
    title: '1-mile hazard checklist (CoW 28)',
    rules: ['CoW-28', 'CoW-28b2', 'CoW-28b3', 'CoW-28b4', 'CoW-27'],
    note: !cow
      ? 'Required before any flight under the CoW. Recommended for this flight.'
      : emergency
        ? 'During critical or urgent emergency operations the checklist should be considered but is not required (CoW 28 note).'
        : 'Required before this flight (CoW 28). Brief it to the VOs and everyone flying.',
    items: [
      { ...textItem(b, 'lowLevel', 'Low-level aircraft areas: airports, heliports, strips, MOAs below 500 ft, tour flights, ag fields', 'lowLevel', { optional, multiline: true, placeholder: 'Ag fields, tour routes, helispots known locally (or "none known")' }), detail: lowDetail },
      textItem(b, 'traffic', 'Where to expect people and vehicles', 'traffic', { optional, multiline: true, placeholder: 'Roads, trails, crews, homes' }),
      {
        ...boolItem(b, 'obstacleOk', 'Highest obstacle identified and RTH altitude clears it', 'obstacleOk', { optional }),
        detail: obs ? obs.summary : 'Obstacle data not loaded.',
      },
      boolItem(b, 'c2', 'C2 signal strength checked for the whole route', 'c2', { optional }),
      {
        ...boolItem(b, 'lrzOk', 'Launch and recovery site checked as suitable', 'lrzOk', { optional }),
        detail: c.lrzCount ? undefined : 'Drop an LRZ pin on the Area tab so it is on the brief and the KML.',
      },
    ],
  });

  // ---------- Aerial ignition (D7) ----------
  if (ignition) {
    const sameAsRpic = !!b.burnBoss.trim() && b.burnBoss.trim().toLowerCase() === b.rpic.trim().toLowerCase();
    sections.push({
      id: 'ignition',
      title: 'Aerial ignition',
      rules: ['POL-VI1', 'POL-VI1h', 'POL-VI1i', 'OG-6', 'PMS520-RxTFR'],
      items: [
        {
          ...textItem(b, 'burnBoss', 'Burn Boss / IC on scene (not the RPIC)', 'burnBoss'),
          status: sameAsRpic ? 'stop' : b.burnBoss.trim() ? 'done' : 'todo',
          detail: sameAsRpic ? 'The RPIC may not also act as Burn Boss or IC (POL VI.1.b).' : 'Their approval is needed before takeoff and before firing (POL VI.1.k, p).',
        },
        boolItem(b, 'geofence', 'Geofence set at least 50 ft inside the burn unit boundary', 'geofence'),
        boolItem(b, 'structures500', 'At least 500 ft from any structure, or UAS Operations Manager approval', 'structures500'),
        {
          ...boolItem(b, 'commSeq', 'Communication sequence briefed with the Burn Boss / IC', 'commSeq'),
          detail: '"Requesting UAS takeoff to begin Aerial Ignition" / "Takeoff granted" / "Taking off" / "Firing began" … "Firing stopped" / "Returning to land" / "UAS landed" / "Confirm, UAS landed".',
        },
        ...(cr?.fta
          ? []
          : [
              {
                id: 'rxTfr',
                label: 'Prescribed fire TFR: request one through Dispatch if the burn needs more than the COA or CoW allows, or 3 or more aircraft',
                status: 'note' as const,
                detail: 'NWCG PMS 520: 1 NM radius or the burn unit, up to 1,200 ft above the highest terrain or obstacle (MSL), only for the hours UAS or helicopters fly. Ask early.',
              },
            ]),
      ],
    });
  }

  // ---------- Landowner (D8) ----------
  sections.push({
    id: 'land',
    title: 'Landowner permission',
    rules: ['POL-V1e'],
    items: [
      emergency
        ? { id: 'landowner', label: 'Emergency operation: landowner form not required', status: 'na' }
        : {
            id: 'landowner',
            label: 'Land the flight is over',
            status: b.landowner ? 'done' : 'todo',
            input: { kind: 'select', field: 'landowner', options: [['', 'Pick one'], ['ffs', 'Managed by FFS'], ['form', 'Not FFS land: FDACS Form 11009 signed']] },
          },
    ],
  });

  // ---------- After landing (NWCG PMS 515, POL V.2.c) ----------
  const tell = fire || present ? 'Told aerial supervision, aircraft in the area and ground crews the UAS is down' : 'Told Dispatch and ground crews the UAS is down';
  sections.push({
    id: 'after',
    title: 'After landing',
    rules: ['PMS515-AfterLanding', 'POL-V3', 'PMS515-Intrusion'],
    note: 'Tick these after the flight. They do not hold up the launch.',
    items: [
      boolItem(b, 'afterNotify', tell, 'afterNotify', { optional: true }),
      boolItem(b, 'afterFollowing', 'Flight following closed out with Dispatch', 'afterFollowing', { optional: true }),
      boolItem(b, 'afterInspect', 'Post-flight inspection done; any damage or discrepancy logged and the aircraft grounded if needed', 'afterInspect', { optional: true }),
      boolItem(b, 'afterLog', 'Landing time recorded; flight log and preflight checklist submitted within 48 hours', 'afterLog', { optional: true, detail: 'Alaris Pro now; Nova from January 2027 (POL V.2.c).' }),
      boolItem(b, 'afterDebrief', 'Crew debrief (AAR): what went well, what to change', 'afterDebrief', { optional: true }),
      boolItem(b, 'afterReport', 'Anything unsafe reported: mishap, close call or drone intrusion', 'afterReport', {
        optional: true,
        detail: 'FFS first: District Dispatch, State OIC and UAS Operations Manager (POL V.3). On interagency incidents, a SAFECOM too. Steps on the Tools tab.',
      }),
    ],
  });

  return sections;
}

// ---------- Readiness and acknowledgment ----------

/** Short, stable fingerprint of what the crew is agreeing to. */
export function briefSignature(c: BriefContext): string {
  const key = JSON.stringify([
    c.auth.path,
    c.mission,
    c.los,
    c.light,
    c.altitudeFt,
    c.shapeKey,
    c.onScene ?? '',
    c.crewed?.summary ?? '',
    c.risk.overall,
    c.risk.hazards.map((h) => `${h.severity}${h.likelihood}${h.resSeverity}${h.resLikelihood}`).join(''),
  ]);
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export interface Readiness {
  status: 'ready' | 'todo' | 'stop';
  headline: string;
  blockers: string[];
  missing: string[];
  acksFresh: boolean;
}

export function readiness(b: BriefState, sections: BriefSection[], c: BriefContext): Readiness {
  const blockers: string[] = [];
  const missing: string[] = [];
  for (const s of sections) {
    for (const it of s.items) {
      if (it.status === 'stop') blockers.push(`${s.title}: ${it.label}`);
      else if (it.status === 'todo' && !it.optional) missing.push(`${s.title}: ${it.label}`);
    }
  }
  if (c.risk.blocked) blockers.push('Risk assessment: a hazard is Extremely High');
  missing.push(...c.risk.missing.map((m) => `Risk assessment: ${m}`));
  const acksFresh = b.acks.length > 0 && b.ackSig === briefSignature(c);
  if (!b.acks.length) missing.push('Crew acknowledgment: at least the RPIC');
  else if (!acksFresh) missing.push('Crew acknowledgment: the plan or risk changed since the crew acknowledged; brief again');
  const status = blockers.length ? 'stop' : missing.length ? 'todo' : 'ready';
  const headline =
    status === 'stop'
      ? 'No-go as planned. Fix the items marked No-go.'
      : status === 'todo'
        ? `${missing.length} item${missing.length === 1 ? '' : 's'} left before launch.`
        : `Brief complete. Risk ${LEVEL_LABEL[c.risk.overall!]}, accepted by ${c.risk.approval!.who === 'RPIC' ? 'the RPIC' : b.approver || c.risk.approval!.who}.`;
  return { status, headline, blockers, missing, acksFresh };
}

// ---------- Shareable record ----------

const STATUS_WORD: Record<ItemStatus, string> = { done: '[x]', todo: '[ ]', stop: '[NO-GO]', na: '[n/a]', info: '[ ]', note: '  -' };

function itemValue(b: BriefState, it: BriefItem): string {
  if (!it.input || it.input.kind === 'check') return '';
  const v = String(b[it.input.field] ?? '').trim();
  if (it.input.kind === 'select') return it.input.options.find(([k]) => k === v)?.[1] ?? '';
  return v;
}

export interface BriefDocInput {
  planName: string;
  b: BriefState;
  c: BriefContext;
  sections: BriefSection[];
  ready: Readiness;
  now: Date;
}

/** Plain-text brief and risk assessment for sharing, printing or the flight record. */
export function briefText(x: BriefDocInput): string {
  const { b, c } = x;
  const L: string[] = [];
  L.push(`FFS sUAS PRE-FLIGHT BRIEF: ${x.planName}`);
  L.push(`Generated ${x.now.toLocaleString()} · checks run ${new Date(c.ranAt).toLocaleString()}`);
  L.push(`Status: ${x.ready.headline}`);
  L.push('');
  for (const s of x.sections) {
    L.push(s.title.toUpperCase());
    if (s.note) L.push(`  (${s.note})`);
    for (const it of s.items) {
      const v = itemValue(b, it);
      L.push(`  ${STATUS_WORD[it.status]} ${it.label}${v ? `: ${v}` : ''}${it.optional && it.status !== 'done' ? ' (optional)' : ''}`);
      if (it.detail) L.push(`      ${it.detail}`);
    }
    L.push('');
  }
  L.push('RISK ASSESSMENT');
  const lv = (l: typeof c.risk.overall) => (l ? LEVEL_LABEL[l] : 'not scored');
  L.push(`  Overall: ${lv(c.risk.overall)} (${GROUP_LABEL.air} ${lv(c.risk.groups.air)}, ${GROUP_LABEL.ground} ${lv(c.risk.groups.ground)}, ${GROUP_LABEL.ops} ${lv(c.risk.groups.ops)})`);
  if (c.risk.approval) L.push(`  Acceptance: ${c.risk.approval.text}${c.risk.approval.needsName ? ` Approved by: ${b.approver || '(not recorded)'}` : ''}`);
  for (const h of c.risk.hazards) {
    L.push(
      h.scored
        ? `  ${h.def.n}. ${h.def.title} [${GROUP_LABEL[h.def.group]}]: ${SEVERITY_LABEL[h.severity!]} x ${LIKELIHOOD_LABEL[h.likelihood!]} = ${LEVEL_LABEL[h.level!]} -> residual ${LEVEL_LABEL[h.resLevel!]}`
        : `  ${h.def.n}. ${h.def.title} [${GROUP_LABEL[h.def.group]}]: not scored`,
    );
    if (h.mitigations.length) L.push(`      Mitigations: ${h.mitigations.join('; ')}`);
  }
  L.push('');
  L.push('CREW ACKNOWLEDGMENT');
  if (!b.acks.length) L.push('  (none)');
  for (const a of b.acks) L.push(`  ${a.name} (${a.role}) ${new Date(a.at).toLocaleString()}`);
  if (b.acks.length && !x.ready.acksFresh) L.push('  NOTE: the plan or risk changed after these acknowledgments.');
  if (b.log.length) {
    L.push('');
    L.push('HISTORY');
    for (const e of b.log) L.push(`  ${new Date(e.at).toLocaleString()} ${e.text}`);
  }
  L.push('');
  L.push('This tool advises. The RPIC keeps final authority and can abort at any time (POL III.2.a).');
  return L.join('\n');
}

const escHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** Printable standalone HTML version of briefText. */
export function briefHtml(x: BriefDocInput): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(`Pre-flight brief: ${x.planName}`)}</title>
<style>body{font:14px/1.45 system-ui,sans-serif;max-width:800px;margin:16px auto;padding:0 12px}pre{white-space:pre-wrap;font:13px/1.45 ui-monospace,monospace}</style>
</head><body><pre>${escHtml(briefText(x))}</pre></body></html>`;
}

// ---------- Clearing ----------

/** Blank every pilot entry in one brief section, back to the defaults. */
export function clearSection(b: BriefState, s: BriefSection): void {
  const target = b as unknown as Record<string, unknown>;
  const defaults = DEFAULT_BRIEF as unknown as Record<string, unknown>;
  for (const it of s.items) {
    if (it.input) target[it.input.field] = defaults[it.input.field];
  }
}

/** Blank the scores, mitigations and residuals of the given hazards. */
export function clearHazards(b: BriefState, ids: string[]): void {
  for (const id of ids) delete b.risk[id];
}

/** Blank the whole risk assessment: every hazard, the ground type and the approver. */
export function clearRisk(b: BriefState): void {
  b.risk = {};
  b.ground = '';
  b.approver = '';
}
