/**
 * Manual altimeter: the pilot enters an altimeter setting (from the nearest
 * METAR, ATIS/AWOS, or a local reading) and the app works out station
 * pressure, pressure altitude, density altitude and MSL/AGL conversions
 * against the ground elevation at the flight area or a launch point.
 * Pure functions; the UI is in src/main.ts.
 */
import type { LonLat } from '../geo/shapes';
import { stationPressureHpa, pressureAltitudeFt, densityAltitudeFt, fToC, cToF, distanceNm } from './physics';

export const HPA_PER_INHG = 33.8639;
export const hpaToInHg = (h: number) => h / HPA_PER_INHG;
export const inHgToHpa = (i: number) => i * HPA_PER_INHG;

/** Sensible range for a surface altimeter setting (record lows and highs sit inside it). */
const MIN_INHG = 27.5;
const MAX_INHG = 31.5;

export type ParsedSetting = { ok: true; hpa: number; inHg: number; unit: 'inHg' | 'hPa' } | { ok: false; error: string };

/**
 * Read an altimeter setting the way pilots write it:
 * 30.02, 3002, A3002 (inches of mercury), or 1016, Q1016, 1016 hPa / mb (hectopascals).
 */
export function parseAltimeterSetting(text: string): ParsedSetting {
  const t = text.trim().toUpperCase().replace(/\s+/g, '');
  if (!t) return { ok: false, error: 'Enter an altimeter setting, for example 30.02.' };
  let m: RegExpExecArray | null;
  let inHg: number | null = null;
  let hpa: number | null = null;
  if (t.startsWith('Q')) {
    m = /^Q(\d{3,4})$/.exec(t);
    if (m) hpa = Number(m[1]);
  } else if ((m = /^(\d{3,4}(?:\.\d+)?)(HPA|MB)$/.exec(t))) {
    hpa = Number(m[1]);
  } else if ((m = /^A?(\d{4})$/.exec(t))) {
    const n = Number(m[1]);
    // 4 digits: 2750-3150 is METAR inches x 100, 0930-1070 is hPa.
    if (n >= MIN_INHG * 100 && n <= MAX_INHG * 100) inHg = n / 100;
    else hpa = n;
  } else if ((m = /^(\d{2,4}(?:\.\d+)?)(INHG|IN|")?$/.exec(t))) {
    const n = Number(m[1]);
    if (n >= MIN_INHG && n <= MAX_INHG) inHg = n;
    else hpa = n;
  } else {
    return { ok: false, error: 'Could not read that. Enter inches (30.02 or A3002) or hectopascals (1016 hPa).' };
  }
  if (inHg != null) return { ok: true, inHg, hpa: inHgToHpa(inHg), unit: 'inHg' };
  const h = hpa as number;
  if (!(h >= inHgToHpa(MIN_INHG) && h <= inHgToHpa(MAX_INHG))) {
    return { ok: false, error: `That is outside the normal range (${MIN_INHG.toFixed(2)} to ${MAX_INHG.toFixed(2)} inHg). Check the number.` };
  }
  return { ok: true, hpa: h, inHg: hpaToInHg(h), unit: 'hPa' };
}

/** Standard-atmosphere temperature, °F, at an elevation. */
export function isaTempF(elevationFt: number): number {
  return cToF(15 - (1.98 * elevationFt) / 1000);
}

export interface AltimeterInput {
  settingHpa: number;
  /** Surface temperature at the site, °F; null if not entered. */
  tempF: number | null;
  /** Dew point, °F; null if not entered (air treated as dry). */
  dewF: number | null;
  /** Ground elevation at the chosen point, ft MSL. */
  groundFt: number;
  /** Planned max altitude, ft AGL. */
  maxAglFt: number;
}

export interface AltimeterResult {
  settingInHg: number;
  settingHpa: number;
  stationHpa: number;
  stationInHg: number;
  /** Pressure altitude at the ground (what an altimeter set to 29.92 would read there). */
  pressureAltFt: number;
  /** Pressure altitude at the planned max altitude. */
  pressureAltTopFt: number;
  densityAltGroundFt: number | null;
  densityAltTopFt: number | null;
  isaTempF: number;
  /** Temperature minus standard temperature at the ground, °F. */
  tempDevF: number | null;
  /** Planned max altitude in ft MSL. */
  maxMslFt: number;
}

export function altimeterReport(i: AltimeterInput): AltimeterResult {
  const stationHpa = stationPressureHpa(i.settingHpa, i.groundFt);
  const pressureAltFt = pressureAltitudeFt(stationHpa);
  const tempC = i.tempF == null ? null : fToC(i.tempF);
  const dewC = i.dewF == null || tempC == null ? null : Math.min(fToC(i.dewF), tempC);
  const daGround = tempC == null ? null : densityAltitudeFt(stationHpa, tempC, dewC);
  const isa = isaTempF(i.groundFt);
  return {
    settingInHg: hpaToInHg(i.settingHpa),
    settingHpa: i.settingHpa,
    stationHpa,
    stationInHg: hpaToInHg(stationHpa),
    pressureAltFt,
    pressureAltTopFt: pressureAltFt + i.maxAglFt,
    densityAltGroundFt: daGround,
    // Over a few hundred feet DA rises close to 1:1 with height; same approach as the weather check.
    densityAltTopFt: daGround == null ? null : daGround + i.maxAglFt,
    isaTempF: isa,
    tempDevF: i.tempF == null ? null : i.tempF - isa,
    maxMslFt: i.groundFt + i.maxAglFt,
  };
}

/** Altitude above ground from an altitude above sea level, at a ground elevation. */
export const mslToAgl = (mslFt: number, groundFt: number) => mslFt - groundFt;
export const aglToMsl = (aglFt: number, groundFt: number) => aglFt + groundFt;

/**
 * How far off an altimeter reads on the wrong setting, ft: positive when it
 * reads high (set too high, so the aircraft is lower than shown), negative
 * when it reads low. About 1,000 ft per inHg.
 */
export function settingErrorFt(usedHpa: number, actualHpa: number, elevationFt = 0): number {
  return pressureAltitudeFt(stationPressureHpa(actualHpa, elevationFt)) - pressureAltitudeFt(stationPressureHpa(usedHpa, elevationFt));
}

export interface MetarSetting {
  id: string;
  nm: number;
  obsTime: number;
  hpa: number;
  tempC: number | null;
  dewC: number | null;
  elevFt: number | null;
}

/** The nearest METAR within range that reports an altimeter setting. */
export function nearestAltimeter(
  metars: { id: string; at: LonLat; obsTime: number; altimHpa: number | null; tempC: number | null; dewC: number | null; elevFt: number | null }[],
  at: LonLat,
  rangeNm = 30,
): MetarSetting | null {
  let best: MetarSetting | null = null;
  for (const m of metars) {
    if (m.altimHpa == null) continue;
    const nm = distanceNm(at, m.at);
    if (nm <= rangeNm && (!best || nm < best.nm)) best = { id: m.id, nm, obsTime: m.obsTime, hpa: m.altimHpa, tempC: m.tempC, dewC: m.dewC, elevFt: m.elevFt };
  }
  return best;
}

/** What the pilot entered in the altimeter tool, saved with the plan. */
export interface AltimeterState {
  /** Setting as typed or prefilled, e.g. "30.02". */
  setting: string;
  /** Where the setting came from, e.g. "KTLH METAR 1753Z"; blank when typed by hand. */
  settingFrom: string;
  tempF: number | null;
  dewF: number | null;
  /** Where the temperature came from; blank when typed by hand. */
  tempFrom: string;
  /** Ground used for MSL/AGL: the flight area center, an LRZ pin (by index), or typed in. */
  groundAt: 'center' | 'manual' | number;
  manualGroundFt: number | null;
}

export const DEFAULT_ALTIMETER: AltimeterState = {
  setting: '',
  settingFrom: '',
  tempF: null,
  dewF: null,
  tempFrom: '',
  groundAt: 'center',
  manualGroundFt: null,
};
