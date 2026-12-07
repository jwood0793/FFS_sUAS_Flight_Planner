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
  carded: boolean;
  ffsAircraft: boolean;
  uasNumber: string;
  objective: string;
  success: string;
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
  adsbWatched: boolean;
  burnBoss: string;
  geofence: boolean;
  structures500: boolean;
  commSeq: boolean;
  landowner: '' | 'ffs' | 'form';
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
  carded: false,
  ffsAircraft: false,
  uasNumber: '',
  objective: '',
  success: '',
  roles: '',
  dispatch: false,
  aerialSup: false,
  frequencies: '',
  agPrimary: '',
  agSecondary: '',
  radiosSet: false,
  contacts: false,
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
  adsbWatched: false,
  burnBoss: '',
  geofence: false,
  structures500: false,
  commSeq: false,
  landowner: '',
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

/** done: complete; todo: pilot still has to do it; stop: blocks the flight; na: does not apply; info: shown only. */
export type ItemStatus = 'done' | 'todo' | 'stop' | 'na' | 'info';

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
    rules: ['OG-1'],
    items: [
      textItem(b, 'objective', 'Objective and intent of this flight', 'objective', { multiline: true }),
      textItem(b, 'success', 'What success looks like', 'success', { optional: true, multiline: true }),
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
    ],
  });

  // ---------- Safety ----------
  const wxStop = c.weather?.checks.some((x) => x.status === 'stop');
  const airChecks = [...c.report.checks.filter((x) => ['tfr', 'sua', 'mtr', 'deconfliction'].includes(x.id)), ...(c.crewed ? [c.crewed] : [])];
  const airDetail = airChecks.filter((x) => x.status !== 'clear').map((x) => `${x.title}: ${x.summary}`).join(' ') || 'No TFR, SUA, MTR or nearby airport conflicts found.';
  sections.push({
    id: 'safety',
    title: 'Safety',
    rules: ['OG-1', 'POL-V2a3', 'POL-V1f', 'CoW-29'],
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
      boolItem(b, 'emergencyPlan', `Emergency plans reviewed: fly-away, lost link, medical, safety zones and escape routes${ignition || emergency ? ', hang fire' : ''}`, 'emergencyPlan'),
    ],
  });

  // ---------- Crewed aircraft (deconfliction module) ----------
  const cr = c.crewed ?? null;
  const present = !!cr?.present;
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
      detail: tfrOver ? 'Inside the TFR, clearance from the controlling aircraft is required.' : 'Fire Traffic Area protocol: contact, clearance, comply. Stay on the ground until cleared.',
    });
  }
  crewedItems.push(
    boolItem(b, 'adsbWatched', 'ADS-B In on and watched by a crew member', 'adsbWatched', { optional: !cr?.usesCow, detail: cr?.usesCow ? 'Required under the CoW (CoW 34).' : 'Recommended.' }),
  );
  sections.push({
    id: 'crewed',
    title: 'Crewed aircraft',
    rules: ['POL-V1f', 'POL-V1j', 'PMS515-FTA', 'CoW-20', 'CoW-22', 'CoW-34', 'CoW-37'],
    note: cr?.usesCow ? 'Within 500 ft of a crewed aircraft? Report it to the FAA (CoW 37).' : undefined,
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
      rules: ['POL-VI1', 'POL-VI1h', 'POL-VI1i', 'OG-6'],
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

const STATUS_WORD: Record<ItemStatus, string> = { done: '[x]', todo: '[ ]', stop: '[NO-GO]', na: '[n/a]', info: '[ ]' };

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
