import * as turf from '@turf/turf';
import type { CheckResult, Finding, Status } from './types';
import { worst } from './types';
import { pointToAreaM } from './util';
import type { Mission, PathId } from './authorization';
import type { Area, LonLat } from '../geo/shapes';
import { compass, fmtNm, nmToM } from '../geo/units';

/**
 * Crewed aircraft deconfliction (MVP addition, Dec 1 2026): crewed aircraft
 * working the area, such as helicopters and air tankers on an incident, and
 * how the crew coordinates with them.
 *
 * Rules: FFS UAS Policy V.1.f to V.1.j (give way; not alongside crewed
 * aircraft outside emergencies; fixed-wing needs an enforced TFR or IC
 * deconfliction; rotor-wing also needs 2 NM), CoW 20, 22, 34, 35 and 37,
 * COA B.2 and B.3, and the NWCG Fire Traffic Area protocol (PMS 515), which
 * the FFS policy adopts for UAS typing. Readings for the UAS program admin
 * are in docs/crewed-interpretations.md.
 *
 * The FAA airport data part (airports, heliports and strips nearby) stays in
 * checks/airports.ts. This check works on what the crew knows about aircraft
 * on scene, plus helicopter work-area pins the pilot drops on the map.
 *
 * Pure: no DOM, no network.
 */

/** '' = not asked yet. */
export type CrewedOnScene = '' | 'none' | 'fixed' | 'rotor' | 'both';
export type Separation = '' | 'geographic' | 'altitude' | 'time' | 'ground';
export type AdsbIn = '' | 'aircraft' | 'receiver' | 'utm' | 'none';

export interface HeloPin {
  name: string;
  at: LonLat;
}

export interface CrewedState {
  onScene: CrewedOnScene;
  /** The FFS IC or their designee (e.g. Air Ops, aerial supervision) has deconflicted the airspace with the UAS. */
  deconflicted: boolean;
  separation: Separation;
  adsbIn: AdsbIn;
  /** Another UAS flying nearby: '' = not asked. */
  otherUas: '' | 'no' | 'yes';
  /** Helicopter work areas: dip sites, helispots, bucket drops, helibase. */
  helo: HeloPin[];
  /** Aerial ignition is a burnout on a wildfire (an emergency), not a prescribed burn. */
  burnout: boolean;
  /** Emergency response that is not a wildland fire (hurricane, flood ...), so no Fire Traffic Area. */
  otherEmergency: boolean;
}

export const DEFAULT_CREWED: CrewedState = {
  onScene: '',
  deconflicted: false,
  separation: '',
  adsbIn: '',
  otherUas: '',
  helo: [],
  burnout: false,
  otherEmergency: false,
};

export const ON_SCENE_LABEL: Record<Exclude<CrewedOnScene, ''>, string> = {
  none: 'None reported',
  fixed: 'Fixed-wing (air tanker, air attack, recon)',
  rotor: 'Helicopters',
  both: 'Fixed-wing and helicopters',
};

export const SEPARATION_LABEL: Record<Exclude<Separation, ''>, string> = {
  geographic: 'Separate areas',
  altitude: 'Separate altitudes',
  time: 'Take turns (time separation)',
  ground: 'UAS lands when crewed aircraft come in',
};

export const ADSB_LABEL: Record<Exclude<AdsbIn, ''>, string> = {
  aircraft: 'Built into the aircraft or controller',
  receiver: 'Separate receiver the crew controls',
  utm: 'FAA-approved UTM data service',
  none: 'None',
};

/** Rotor-wing separation, POL V.1.i. */
export const ROTOR_NM = 2;

export interface CrewedInput {
  state: CrewedState;
  mission: Mission;
  /** Authorization path the flight is planned under, or null if none covers it. */
  path: PathId | null;
  /** A TFR covers the drawn area (airspace facts). 'unknown' if the TFR list could not be loaded. */
  tfrOverArea: Status;
  flight: Area;
  buffered: Area;
  center: LonLat;
}

export interface HeloDistance {
  pin: HeloPin;
  /** Meters from the pin to the drawn area and to the buffered area (0 inside). */
  toFlightM: number;
  toBufferM: number;
  bearing: string;
}

export interface CrewedReport extends CheckResult {
  helo: HeloDistance[];
  /** Crewed aircraft reported working the area. */
  present: boolean;
  /** Treated as an active emergency: emergency response, or aerial ignition for a wildfire burnout. */
  emergency: boolean;
  /** A wildland fire incident: the Fire Traffic Area protocol applies. */
  fta: boolean;
  usesCow: boolean;
}

export function heloDistances(pins: HeloPin[], flight: Area, buffered: Area, center: LonLat): HeloDistance[] {
  return pins
    .map((pin) => ({
      pin,
      toFlightM: pointToAreaM(pin.at, flight),
      toBufferM: pointToAreaM(pin.at, buffered),
      bearing: compass(turf.bearing(center, pin.at)),
    }))
    .sort((a, b) => a.toFlightM - b.toFlightM);
}

/** Live traffic map centered on the area (community ADS-B feed, situational awareness only). */
export function liveTrafficLink(center: LonLat): { href: string; label: string } {
  return {
    href: `https://globe.adsb.lol/?lat=${center[1].toFixed(4)}&lon=${center[0].toFixed(4)}&zoom=11`,
    label: 'Open live ADS-B traffic map',
  };
}

/**
 * A wildland fire incident, so the NWCG Fire Traffic Area applies (PMS 515:
 * every wildland fire has an FTA, whether or not aircraft are on scene).
 * Emergency response counts unless the pilot marks it as another kind of
 * emergency; aerial ignition counts only as a burnout on a wildfire.
 */
export function ftaApplies(mission: Mission, s: Pick<CrewedState, 'burnout' | 'otherEmergency'>): boolean {
  return (mission === 'emergency' && !s.otherEmergency) || (mission === 'ignition' && !!s.burnout);
}

/** Fire Traffic Area rings, NM from the incident center (PMS 515, PMS 520). */
export const FTA_RINGS_NM = { icom: 12, nocom: 7 } as const;

/** Emergency response, or aerial ignition flagged as a burnout on a wildfire (James, Dec 7 2026). */
export function isEmergency(mission: Mission, s: Pick<CrewedState, 'burnout'>): boolean {
  return mission === 'emergency' || (mission === 'ignition' && !!s.burnout);
}

export function checkCrewed(i: CrewedInput): CrewedReport {
  const s = i.state;
  const emergency = isEmergency(i.mission, s);
  const fta = ftaApplies(i.mission, s);
  const present = s.onScene === 'fixed' || s.onScene === 'rotor' || s.onScene === 'both';
  const fixed = s.onScene === 'fixed' || s.onScene === 'both';
  const rotor = s.onScene === 'rotor' || s.onScene === 'both';
  const usesCow = i.path === 'cow' || i.path === 'coa+cow';
  const tfr = i.tfrOverArea === 'stop';
  const basis = tfr || s.deconflicted;
  const basisText = [tfr ? 'a TFR covers the area' : '', s.deconflicted ? 'the IC or designee has deconflicted the airspace' : ''].filter(Boolean).join(' and ');
  const helo = heloDistances(s.helo, i.flight, i.buffered, i.center);
  const findings: Finding[] = [];

  // ---------- Aircraft working the area (POL V.1.f to V.1.i) ----------
  if (s.onScene === '') {
    findings.push({
      status: 'caution',
      text: 'Crewed aircraft on scene not set. Ask Dispatch, the IC or Air Ops whether aircraft are working or expected, then set it on the Area tab.',
    });
  } else if (s.onScene === 'none') {
    findings.push({
      status: 'clear',
      text: 'No crewed aircraft reported working the area.',
      detail: 'Aircraft can arrive at any time (medical, law enforcement, ag, media). Give way to all of them, and land or hold if one comes near (POL V.1.f, COA B.2).',
    });
    if (fta) {
      findings.push({
        status: 'caution',
        text: 'No aircraft on the fire yet: before launch, confirm with Dispatch and the IC that none are on scene or en route, then make a blind call on air-to-ground.',
        detail:
          'Give your call sign, altimeter setting and altitude in MSL: "Unmanned Romeo 41, in the blind, altimeter 30.02, at or below 500. Any aircraft in the vicinity of the fire, please advise on air-to-ground." ' +
          'Use the Victor (AM) frequency too if one is assigned. While you fly, answer any inbound aircraft\'s blind call with call sign, altimeter, altitude and location, and land if they need the airspace. ' +
          'With no aerial supervision on scene, the first aircraft on scene sets up the Fire Traffic Area (NWCG PMS 515, Scenarios 3 and 4).',
      });
    }
  } else if (!emergency) {
    findings.push({
      status: 'stop',
      text: `${ON_SCENE_LABEL[s.onScene]} working the area. Outside an active emergency, UAS may not fly alongside crewed aircraft (POL V.1.g).`,
      detail:
        i.mission === 'ignition'
          ? 'Prescribed burns count as non-emergency. If this is a burnout on a wildfire, set "Burnout on a wildfire" on the Area tab. Otherwise wait until they leave, or move well away from where they work.'
          : 'Wait until they leave, or move the flight well away from where they work. Training counts as non-emergency.',
    });
  } else {
    if (fixed) {
      findings.push(
        basis
          ? { status: 'clear', text: `Fixed-wing aircraft on scene: allowed during the emergency because ${basisText} (POL V.1.h).` }
          : {
              status: 'stop',
              text: 'Fixed-wing aircraft on scene: flying alongside them needs an enforced TFR over the area, or deconfliction by the FFS IC or designee (POL V.1.h).',
              detail: 'Once the IC, Air Ops or aerial supervision has deconflicted the UAS, tick "Airspace deconflicted by IC or designee" on the Area tab.',
            },
      );
    }
    if (rotor) {
      findings.push(
        basis
          ? { status: 'clear', text: `Helicopters on scene: ${basisText} (POL V.1.i). Keep ${ROTOR_NM} NM from them as well.` }
          : {
              status: 'stop',
              text: `Helicopters on scene: flying alongside them needs an enforced TFR or deconfliction by the FFS IC or designee, and ${ROTOR_NM} NM between the UAS and the helicopters (POL V.1.i).`,
            },
      );
      if (!helo.length) {
        findings.push({
          status: 'caution',
          text: `Confirm with Air Ops or the helicopter manager that helicopter work stays at least ${ROTOR_NM} NM from the flight area.`,
          detail: 'Drop Helo pins on the Area tab for dip sites, helispots, bucket drop areas and the helibase, and the app will measure the distance.',
        });
      }
    }
  }

  // ---------- Helicopter work areas: 2 NM (POL V.1.i) ----------
  for (const h of helo) {
    const name = h.pin.name;
    const where = `${fmtNm(h.toFlightM)} ${h.bearing} of the area`;
    const close = h.toFlightM < nmToM(ROTOR_NM);
    const bufClose = !close && h.toBufferM < nmToM(ROTOR_NM);
    const binding = emergency && rotor;
    findings.push({
      status: close ? (binding ? 'stop' : 'caution') : bufClose ? 'caution' : 'clear',
      text: close
        ? `${name} is ${h.toFlightM === 0 ? 'inside the flight area' : where}, inside the ${ROTOR_NM} NM helicopter separation.`
        : bufClose
          ? `${name} is ${where}; only the buffer is within ${ROTOR_NM} NM.`
          : `${name} is ${where}, outside ${ROTOR_NM} NM.`,
      detail: close
        ? binding
          ? `POL V.1.i requires ${ROTOR_NM} NM between the UAS and helicopters. Move or shrink the area, or agree with Air Ops that helicopters will not work there while the UAS flies.`
          : 'If helicopters work there while you fly, keep 2 NM or land.'
        : bufClose
          ? 'Keep the aircraft geofenced inside the drawn area.'
          : undefined,
      shape: turf.circle(h.pin.at, ROTOR_NM, { units: 'nauticalmiles', steps: 48 }),
    });
  }

  // ---------- Separation plan and the Fire Traffic Area ----------
  if (present) {
    findings.push(
      s.separation
        ? { status: 'clear', text: `Separation plan: ${SEPARATION_LABEL[s.separation]}. Brief it and the call to land or hold.` }
        : {
            status: 'caution',
            text: 'Agree a separation plan with Air Ops: separate areas, separate altitudes, taking turns, or landing when crewed aircraft come in.',
          },
    );
  }
  if (emergency && (present || tfr)) {
    findings.push({
      status: 'caution',
      text: fta
        ? 'Fire Traffic Area: contact aerial supervision (ATGS, ASM or HLCO) on the air-to-ground frequency and get clearance before launch. Stay on the ground until cleared.'
        : 'Contact aerial supervision, or the crewed aircraft on scene, on the air-to-ground frequency and get clearance before launch. Stay on the ground until cleared.',
      detail:
        `${tfr ? 'Inside the TFR, clearance from the controlling aircraft is required before UAS operations. ' : ''}` +
        `Give call sign, location, mission and the altitude you want in MSL; ask for the altimeter. ${fta ? 'With no aerial supervision on scene, the first aircraft on scene runs the FTA. ' : ''}` +
        'Helicopters work from the ground to 500 ft, the same band as the UAS, so separate by area or time, not altitude. Monitor air-to-ground the whole flight (NWCG PMS 515).',
    });
  }
  if (fta) {
    findings.push({
      status: 'clear',
      text: `Fire Traffic Area: ${FTA_RINGS_NM.icom} NM initial contact ring and ${FTA_RINGS_NM.nocom} NM no-communication ring, drawn on the map around the flight area.`,
      detail: 'Inbound aircraft call aerial supervision by 12 NM and hold outside 7 NM until cleared. A UAS launched inside the FTA follows the same contact, clearance, comply steps before lifting off (NWCG PMS 515).',
    });
  }

  // ---------- Other UAS (POL V.1.j) ----------
  if (s.otherUas === 'yes') {
    findings.push({
      status: 'caution',
      text: emergency
        ? 'Another UAS is flying nearby: multiple UAS in proximity during an emergency need FFS IC approval (POL V.1.j).'
        : 'Another UAS is flying nearby: agree separate areas or altitudes with its pilot and give way as agreed.',
      detail: 'Each pilot and VO handles one aircraft at a time (COA B.6, CoW 14).',
    });
  }

  // ---------- ADS-B In (CoW 34, 35) ----------
  const adsbNote = 'Many crewed aircraft do not show on ADS-B In (ag aircraft, some helicopters, aircraft without ADS-B Out). FFS Type 3 and 4 UAS carry no transponder or ADS-B Out, so crewed pilots will not see the drone on their displays (POL II.2). Keep eyes out.';
  if (usesCow) {
    findings.push(
      s.adsbIn && s.adsbIn !== 'none'
        ? { status: 'clear', text: `ADS-B In: ${ADSB_LABEL[s.adsbIn]} (CoW 34, 35). Have a crew member watch it.`, detail: adsbNote }
        : {
            status: 'stop',
            text: 'The CoW requires an ADS-B In detection system (CoW 34): one built into the aircraft, a receiver the crew controls, or an FAA-approved UTM service (CoW 35). Set it on the Area tab.',
            detail: 'A public website traffic map does not count: it is not a receiver the crew controls or an FAA-approved UTM provider.',
          },
    );
  } else {
    findings.push({
      status: 'clear',
      text: s.adsbIn && s.adsbIn !== 'none' ? `ADS-B In: ${ADSB_LABEL[s.adsbIn]}.` : 'ADS-B In is not required under this authorization, but recommended.',
      detail: adsbNote,
    });
  }
  findings.push({
    status: 'clear',
    text: 'Look at live ADS-B traffic around the area before launch.',
    detail: 'Community feed, for situational awareness only (CoW 20). It lags, misses low aircraft, and does not meet CoW 34.',
    link: liveTrafficLink(i.center),
  });

  // ---------- Reporting (CoW 37) ----------
  if (usesCow) {
    findings.push({
      status: 'clear',
      text: 'If the drone comes within 500 ft of a crewed aircraft, report it to the FAA at 9-AVS-AFS-750-91.113Waivers@faa.gov with the closest point of approach (CoW 37).',
    });
  }

  const status = worst(findings.map((f) => f.status));
  const stopF = findings.find((f) => f.status === 'stop');
  const summary =
    status === 'stop'
      ? stopF!.text
      : s.onScene === ''
        ? 'Find out whether crewed aircraft are working the area.'
        : present
          ? `${ON_SCENE_LABEL[s.onScene as 'fixed']} on scene. Coordinate with Air Ops and keep the agreed separation.`
          : status === 'caution'
            ? 'No crewed aircraft reported. Work through the items marked Caution.'
            : 'No crewed aircraft reported. Give way to any that arrive.';
  return {
    id: 'crewed',
    title: 'Crewed aircraft coordination',
    status,
    summary,
    findings,
    rules: ['POL-V1f', 'POL-V1j', 'COA-B2', 'CoW-20', 'CoW-22', 'PMS515-FTA', 'PMS515-NoAircraft', 'PMS515-VertSep', 'CoW-34', 'CoW-37', 'POL-II2'],
    dataNote: 'Based on what the crew reports about aircraft on scene and the Helo pins. Air tankers, helicopters and ag aircraft are not in FAA data.',
    helo,
    present,
    emergency,
    fta,
    usesCow,
  };
}
