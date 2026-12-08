import * as turf from '@turf/turf';
import type { LonLat } from '../geo/shapes';
import { formatDDM } from '../geo/coords';
import { mToNm } from '../geo/units';
import type { FreqNav } from '../data/freq';
import type { Mission, PathId, Los, Light } from '../checks/authorization';
import { AUTHORIZATIONS } from '../rules/provisions';
import type { Status } from '../checks/types';

/**
 * NOTAM filing helper. Turns the flight area and plan into the details Flight
 * Service asks for, ready to read out on the phone (FFS pilots usually call
 * 1-800-WX-BRIEF; COA C.1 also names the NOTAM line, 1-877-487-6867) or to
 * copy into 1800wxbrief.com (desktop site).
 *
 * COA 2026-ESA-19059 Special Provision C:
 *   C.1 (D) NOTAM 24 to 72 hours ahead; FSS needs the pilot's name and
 *       contact, location, altitude and operating area, time and nature of
 *       the activity.
 *   C.2 area = the area flown each day, as a point and the minimum radius.
 *   C.3 cancel when done or not flying.
 *   C.4 first responders: as soon as practical.
 * The 1800wxbrief UAS form takes the center as a fix/radial/distance from a
 * VOR (e.g. GNV123010.5: 10.5 NM from GNV on the 123 radial), the radius in
 * NM, the altitude, start and end, contact, aircraft and COA number.
 * Pure: everything comes in through NotamInput.
 */

export interface NotamState {
  /** Pilot filing the NOTAM; blank = the RPIC named on the Brief tab. */
  contactName: string;
  contactPhone: string;
  /** FAA registration number of the aircraft (e.g. FA3XXXXXXX). */
  aircraftId: string;
  /** Extra words for the "nature of activity" line; blank = from the mission type. */
  remarks: string;
}

export const DEFAULT_NOTAM: NotamState = { contactName: '', contactPhone: '', aircraftId: '', remarks: '' };

export interface NotamInput {
  center: LonLat;
  radiusM: number;
  altitudeFt: number;
  /** Ground elevation at the center, ft MSL, if known. */
  groundFt: number | null;
  start: Date | null;
  end: Date | null;
  path: PathId | null;
  mission: Mission;
  los: Los;
  light: Light;
  state: NotamState;
  /** RPIC name from the Brief tab. */
  rpic: string;
  aircraftName: string;
  /** VORs from the NASR file, or null if not loaded. */
  navaids: FreqNav[] | null;
  now: Date;
}

export interface Frd {
  nav: FreqNav;
  /** Magnetic radial from the VOR to the point, 1 to 360. */
  radial: number;
  distNm: number;
  /** e.g. GNV123010.5 */
  text: string;
}

export interface NotamField {
  id: string;
  label: string;
  value: string;
  note?: string;
}

export interface NotamNote {
  status: Status;
  text: string;
}

export interface NotamDraft {
  required: 'required' | 'optional' | 'unknown';
  frd: Frd | null;
  /** The next nearest VORs, if FSS asks for another one. */
  otherFrd: Frd[];
  fields: NotamField[];
  /** About what the NOTAM will read; FSS writes the final text. */
  preview: string;
  /** Plain text for a phone call or to paste anywhere. */
  script: string;
  notes: NotamNote[];
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');

function dms(v: number): [number, number, number] {
  const total = Math.round(Math.abs(v) * 3600);
  return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
}

/** NOTAM-style lat/long, e.g. 293906N0821929W (DDMMSS, DDDMMSS). */
export function latLonCompact([lon, lat]: LonLat): string {
  const [ad, am, as] = dms(lat);
  const [od, om, os] = dms(lon);
  return `${pad(ad, 2)}${pad(am, 2)}${pad(as, 2)}${lat < 0 ? 'S' : 'N'}${pad(od, 3)}${pad(om, 2)}${pad(os, 2)}${lon < 0 ? 'W' : 'E'}`;
}

/** Degrees, minutes, seconds, e.g. 29°39'06"N 082°19'29"W. */
export function latLonDms([lon, lat]: LonLat): string {
  const [ad, am, as] = dms(lat);
  const [od, om, os] = dms(lon);
  return `${pad(ad, 2)}°${pad(am, 2)}'${pad(as, 2)}"${lat < 0 ? 'S' : 'N'} ${pad(od, 3)}°${pad(om, 2)}'${pad(os, 2)}"${lon < 0 ? 'W' : 'E'}`;
}

/** Radius for the NOTAM: rounded up to the next 0.1 NM, at least 0.1 NM. */
export function notamRadiusNm(radiusM: number): number {
  return Math.max(0.1, Math.ceil(Math.round(mToNm(radiusM) * 1000) / 100) / 10);
}

/** Magnetic bearing from a true bearing and a variation (east positive), 1 to 360. */
export function magnetic(trueDeg: number, varnDeg: number): number {
  const m = Math.round((((trueDeg - varnDeg) % 360) + 360) % 360);
  return m === 0 ? 360 : m;
}

/** Fix/radial/distance from one VOR, e.g. GNV123010.5. */
export function frdFrom(nav: FreqNav, at: LonLat): Frd {
  const from: LonLat = [nav.lon, nav.lat];
  const distNm = Math.round(turf.distance(from, at, { units: 'nauticalmiles' }) * 10) / 10;
  const radial = distNm === 0 ? 360 : magnetic(turf.bearing(from, at), nav.varn);
  return { nav, radial, distNm, text: `${nav.id}${pad(radial, 3)}${distNm.toFixed(1).padStart(5, '0')}` };
}

/** Nearest VORs to a point, closest first. */
export function nearestFrd(navaids: FreqNav[], at: LonLat, n = 3): Frd[] {
  return navaids
    .map((nav) => frdFrom(nav, at))
    .sort((a, b) => a.distNm - b.distNm)
    .slice(0, n);
}

/** NOTAM time group, UTC: YYMMDDHHMM. */
export function notamTime(d: Date): string {
  return `${pad(d.getUTCFullYear() % 100, 2)}${pad(d.getUTCMonth() + 1, 2)}${pad(d.getUTCDate(), 2)}${pad(d.getUTCHours(), 2)}${pad(d.getUTCMinutes(), 2)}`;
}

const utcText = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)} ${pad(d.getUTCHours(), 2)}${pad(d.getUTCMinutes(), 2)}Z`;
const localText = (d: Date) =>
  d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

/** The authorization FSS asks for, by path. */
export function authorizationRef(path: PathId | null): string {
  const coa = `${AUTHORIZATIONS.COA.number}-COA`;
  const cow = `CoW ${AUTHORIZATIONS.CoW.number}`;
  switch (path) {
    case 'coa':
      return coa;
    case 'cow':
      return cow;
    case 'coa+cow':
      return `${coa} with ${cow}`;
    case 'part107':
      return '14 CFR Part 107';
    default:
      return coa;
  }
}

const MISSION_TEXT: Record<Mission, string> = {
  routine: 'UAS operations',
  emergency: 'UAS emergency response operations',
  training: 'UAS training flights',
  ignition: 'UAS aerial ignition (prescribed fire)',
};

/** "Nature of activity" line: Florida Forest Service public aircraft UAS ... */
export function activityText(i: Pick<NotamInput, 'mission' | 'los' | 'light' | 'state'>): string {
  const extras = [i.los !== 'VLOS' ? i.los : '', i.light === 'night' ? 'night' : ''].filter(Boolean);
  const base = `Florida Forest Service public aircraft ${MISSION_TEXT[i.mission]}${extras.length ? ` (${extras.join(', ')})` : ''}`;
  return i.state.remarks.trim() ? `${base}. ${i.state.remarks.trim()}` : base;
}

/** When the NOTAM can be filed (COA C.1, C.4). */
export function filingWindow(start: Date | null, mission: Mission, now: Date): NotamNote {
  if (mission === 'emergency') return { status: 'caution', text: 'Emergency response: file as soon as practical before flight (COA C.4).' };
  if (!start) return { status: 'caution', text: 'Set the planned start on the Area tab to fill in the times and the 24 to 72 hour filing window.' };
  const open = new Date(start.getTime() - 72 * 36e5);
  const close = new Date(start.getTime() - 24 * 36e5);
  const when = `${localText(open)} to ${localText(close)}`;
  if (now >= start) return { status: 'caution', text: 'The planned start has passed. Update it on the Area tab.' };
  if (now > close) return { status: 'stop', text: `Less than 24 hours to the start: too late for a routine NOTAM (COA C.1). The window was ${when}.` };
  if (now < open) return { status: 'caution', text: `Too early to file. The window is ${when}. 1800wxbrief holds a request made earlier and files it for you.` };
  return { status: 'clear', text: `Inside the filing window (${when}).` };
}

/** Build everything the NOTAM helper shows. */
export function notamDraft(i: NotamInput): NotamDraft {
  const required = i.path == null ? 'unknown' : i.path === 'part107' ? 'optional' : 'required';
  const near = i.navaids?.length ? nearestFrd(i.navaids, i.center, 3) : [];
  const frd = near[0] ?? null;
  const r = notamRadiusNm(i.radiusM);
  const rText = `${r.toFixed(1)}`;
  const top = Math.round(i.altitudeFt);
  const topMsl = i.groundFt != null ? Math.ceil((i.groundFt + top) / 100) * 100 : null;
  const name = i.state.contactName.trim() || i.rpic.trim();
  const phone = i.state.contactPhone.trim();
  const auth = authorizationRef(i.path);
  const activity = activityText(i);
  const notes: NotamNote[] = [];

  notes.push(filingWindow(i.start, i.mission, i.now));
  if (!frd) notes.push({ status: 'caution', text: 'VOR list not loaded, so no fix/radial/distance. Give FSS the lat/long, or open the app with a connection once to load it.' });
  if (!name || !phone) notes.push({ status: 'caution', text: 'Add the pilot name and a phone number FSS and ATC can reach during the flight (COA C.1.b).' });
  if (i.path !== 'part107' && top > 400) notes.push({ status: 'stop', text: `${top} ft AGL is above the COA's 400 ft limit. Lower the max altitude on the Area tab.` });
  if (i.start && i.end && i.start.toDateString() !== i.end.toDateString()) {
    notes.push({ status: 'caution', text: 'The flight window runs past midnight. COA C.2 defines the area flown each day, so file one NOTAM per day.' });
  }
  if (r > 3) notes.push({ status: 'caution', text: `A ${rText} NM radius is large. COA C.2 asks for the minimum radius needed; split the work into smaller areas or days if you can.` });

  const times = i.start && i.end ? `${notamTime(i.start)}-${notamTime(i.end)}` : 'YYMMDDHHMM-YYMMDDHHMM';
  const where = frd ? `${latLonCompact(i.center)} (${frd.text})` : latLonCompact(i.center);
  const preview = `AIRSPACE UAS WI AN AREA DEFINED AS ${rText}NM RADIUS OF ${where} SFC-${top}FT AGL ${times}`;

  const fields: NotamField[] = [
    {
      id: 'frd',
      label: 'Center point (fix/radial/distance)',
      value: frd ? frd.text : '',
      note: frd
        ? `${frd.distNm.toFixed(1)} NM from ${frd.nav.id} ${frd.nav.type} (${frd.nav.name}) on its ${pad(frd.radial, 3)} radial, magnetic variation ${Math.abs(frd.nav.varn)}°${frd.nav.varn < 0 ? 'W' : 'E'}.`
        : 'Not available: VOR list not loaded.',
    },
    { id: 'latlon', label: 'Center point (lat/long, NOTAM format)', value: latLonCompact(i.center), note: `${latLonDms(i.center)} · ${formatDDM(i.center)}` },
    { id: 'radius', label: 'Radius (NM)', value: rText, note: 'Smallest circle around the flight area and its buffer, rounded up to 0.1 NM (COA C.2).' },
    {
      id: 'alt',
      label: 'Altitude',
      value: `SFC-${top}FT AGL`,
      note: topMsl != null ? `Surface to ${top} ft AGL, about ${topMsl.toLocaleString('en-US')} ft MSL (ground ${Math.round(i.groundFt!)} ft MSL).` : `Surface to ${top} ft AGL.`,
    },
    {
      id: 'start',
      label: 'Start (UTC)',
      value: i.start ? utcText(i.start) : '',
      note: i.start ? `${localText(i.start)} local` : 'Set the planned start on the Area tab.',
    },
    {
      id: 'end',
      label: 'End (UTC)',
      value: i.end ? utcText(i.end) : '',
      note: i.end ? `${localText(i.end)} local` : '',
    },
    {
      id: 'auth',
      label: 'Authorization (COA ID)',
      value: auth,
      note: `${i.path == null ? 'Run the checks to confirm the authorization path; shown for the COA. ' : ''}Flight Service seldom asks on the phone; the 1800wxbrief form does.`,
    },
    { id: 'activity', label: 'Nature of activity', value: activity },
    { id: 'aircraft', label: 'Aircraft ID', value: i.state.aircraftId.trim(), note: `${i.aircraftName}. Use the FAA registration number of the primary aircraft.` },
    { id: 'contact', label: 'Contact', value: [name, phone].filter(Boolean).join(', ') },
  ];

  const script = [
    `UAS (D) NOTAM request: ${activity}.`,
    `Pilot: ${name || '(name)'}, ${phone || '(phone)'}, Florida Forest Service.`,
    `Authorization: ${auth}.`,
    `Location: ${frd ? `${frd.text}, ${frd.distNm.toFixed(1)} NM from ${frd.nav.id} (${frd.nav.name}) on the ${pad(frd.radial, 3)} radial; ` : ''}${latLonCompact(i.center)} (${formatDDM(i.center)}).`,
    `Radius: ${rText} NM.`,
    `Altitude: surface to ${top} ft AGL${topMsl != null ? ` (about ${topMsl} ft MSL)` : ''}.`,
    i.start && i.end ? `Time: ${utcText(i.start)} to ${utcText(i.end)} (${localText(i.start)} to ${localText(i.end)}).` : 'Time: (set the planned start).',
    `Aircraft: ${i.aircraftName}${i.state.aircraftId.trim() ? `, ${i.state.aircraftId.trim()}` : ''}.`,
  ].join('\n');

  return { required, frd, otherFrd: near.slice(1), fields, preview, script, notes };
}
