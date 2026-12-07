/**
 * Sun position and daylight phases, computed on the device (no network).
 *
 * Solar position follows the NOAA Solar Calculator equations (Meeus,
 * "Astronomical Algorithms"), good to about a minute for sunrise and sunset
 * in Florida. Sunrise and sunset use the standard -0.833 deg sun altitude
 * (refraction plus the sun's radius). Civil twilight ends when the sun is
 * 6 deg below the horizon. 14 CFR 1.1 defines night as the time between the
 * end of evening civil twilight and the beginning of morning civil twilight.
 */

export type Phase = 'day' | 'twilight' | 'night';

const RAD = Math.PI / 180;
export const SUNRISE_ALT = -0.833;
export const CIVIL_ALT = -6;
const DAY_MS = 864e5;

/** Geometric sun altitude in degrees at a time and place. */
export function sunAltitude(t: Date | number, lat: number, lon: number): number {
  const ms = typeof t === 'number' ? t : t.getTime();
  const jd = ms / DAY_MS + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const L0 = (((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360) + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const Mr = M * RAD;
  const C =
    Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * Mr) * 0.000289;
  const omega = (125.04 - 1934.136 * T) * RAD;
  const lambda = (L0 + C - 0.00569 - 0.00478 * Math.sin(omega)) * RAD;
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = (eps0 + 0.00256 * Math.cos(omega)) * RAD;
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const y = Math.tan(eps / 2) ** 2;
  const L0r = L0 * RAD;
  const eqTimeMin =
    (4 / RAD) *
    (y * Math.sin(2 * L0r) -
      2 * e * Math.sin(Mr) +
      4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r) -
      0.5 * y * y * Math.sin(4 * L0r) -
      1.25 * e * e * Math.sin(2 * Mr));
  const utcMin = ((ms % DAY_MS) + DAY_MS) % DAY_MS / 60000;
  const tst = (((utcMin + eqTimeMin + 4 * lon) % 1440) + 1440) % 1440;
  const ha = (tst / 4 - 180) * RAD;
  const latr = lat * RAD;
  const cosZ = Math.sin(latr) * Math.sin(decl) + Math.cos(latr) * Math.cos(decl) * Math.cos(ha);
  return 90 - Math.acos(Math.min(1, Math.max(-1, cosZ))) / RAD;
}

export function phaseAt(t: Date | number, lat: number, lon: number): Phase {
  const alt = sunAltitude(t, lat, lon);
  if (alt >= SUNRISE_ALT) return 'day';
  if (alt >= CIVIL_ALT) return 'twilight';
  return 'night';
}

export interface SunTimes {
  /** Local solar noon of the day these times belong to. */
  noon: Date;
  civilDawn: Date | null;
  sunrise: Date | null;
  sunset: Date | null;
  civilDusk: Date | null;
  /** Sunset + 30 minutes, used on the PMS 250 out-of-district request form. */
  sunsetPlus30: Date | null;
}

/** Find when the sun crosses `alt` between t0 and t1 (ms), if it does. */
function crossing(t0: number, t1: number, alt: number, lat: number, lon: number): Date | null {
  let a = t0;
  let b = t1;
  let fa = sunAltitude(a, lat, lon) - alt;
  const fb = sunAltitude(b, lat, lon) - alt;
  if (fa === 0) return new Date(a);
  if (fa * fb > 0) return null;
  for (let i = 0; i < 40 && b - a > 500; i++) {
    const m = (a + b) / 2;
    const fm = sunAltitude(m, lat, lon) - alt;
    if (fa * fm <= 0) b = m;
    else {
      a = m;
      fa = fm;
    }
  }
  return new Date(Math.round((a + b) / 2));
}

/**
 * Sunrise, sunset and civil twilight for the solar day that contains `t`
 * (the day from local solar midnight to the next, at this longitude).
 */
export function sunTimes(t: Date, lat: number, lon: number): SunTimes {
  const offset = (lon / 15) * 36e5; // local mean solar time offset
  const dayStart = Math.floor((t.getTime() + offset) / DAY_MS) * DAY_MS - offset;
  const noon = dayStart + DAY_MS / 2;
  const sunrise = crossing(dayStart, noon, SUNRISE_ALT, lat, lon);
  const sunset = crossing(noon, dayStart + DAY_MS, SUNRISE_ALT, lat, lon);
  return {
    noon: new Date(noon),
    civilDawn: crossing(dayStart, noon, CIVIL_ALT, lat, lon),
    sunrise,
    sunset,
    civilDusk: crossing(noon, dayStart + DAY_MS, CIVIL_ALT, lat, lon),
    sunsetPlus30: sunset ? new Date(sunset.getTime() + 30 * 60000) : null,
  };
}

const PHASE_RANK: Record<Phase, number> = { day: 0, twilight: 1, night: 2 };

export interface WindowLight {
  /** Darkest phase reached during the window. */
  worst: Phase;
  /** Each phase the window touches, in time order, with the part of the window in it. */
  parts: { phase: Phase; from: Date; to: Date }[];
}

/** Which daylight phases a flight window [start, end] falls in (sampled every minute). */
export function windowLight(start: Date, end: Date, lat: number, lon: number): WindowLight {
  const s = start.getTime();
  const e = Math.max(s, end.getTime());
  const step = 60000;
  const parts: WindowLight['parts'] = [];
  let worst: Phase = 'day';
  for (let t = s; ; t = Math.min(e, t + step)) {
    const p = phaseAt(t, lat, lon);
    if (PHASE_RANK[p] > PHASE_RANK[worst]) worst = p;
    const last = parts[parts.length - 1];
    if (last && last.phase === p) last.to = new Date(t);
    else parts.push({ phase: p, from: new Date(t), to: new Date(t) });
    if (t >= e) break;
  }
  return { worst, parts };
}
