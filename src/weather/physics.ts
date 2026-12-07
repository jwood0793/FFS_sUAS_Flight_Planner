/** Weather arithmetic used by the weather checks. Pure functions. */

export const KMH_PER_MPH = 1.609344;
export const MPH_PER_KT = 1.150779;
export const kmhToMph = (v: number) => v / KMH_PER_MPH;
export const ktToMph = (v: number) => v * MPH_PER_KT;
export const mphToKt = (v: number) => v / MPH_PER_KT;
export const cToF = (c: number) => (c * 9) / 5 + 32;
export const fToC = (f: number) => ((f - 32) * 5) / 9;
export const M_PER_FT = 0.3048;

/** Saturation vapor pressure, hPa (Magnus/Tetens). */
export function vaporPressureHpa(tempC: number): number {
  return 6.1078 * 10 ** ((7.5 * tempC) / (237.3 + tempC));
}

/** Station (surface) pressure from an altimeter setting or sea-level pressure and the elevation. */
export function stationPressureHpa(altimeterHpa: number, elevationFt: number): number {
  const h = elevationFt * M_PER_FT;
  return altimeterHpa * (1 - (0.0065 * h) / 288.15) ** 5.25588;
}

/**
 * Density altitude, ft, from station pressure, temperature and dew point.
 * Uses virtual temperature so humidity counts (humid Florida air is less
 * dense). Without a dew point the air is treated as dry, which reads a
 * little low.
 */
export function densityAltitudeFt(stationHpa: number, tempC: number, dewC: number | null): number {
  const e = dewC == null ? 0 : vaporPressureHpa(Math.min(dewC, tempC));
  const tv = (tempC + 273.15) / (1 - (0.378 * e) / stationHpa);
  const rho = (stationHpa * 100) / (287.05 * tv);
  return 145442.16 * (1 - (rho / 1.225) ** 0.234969);
}

/** Pressure altitude, ft, from station pressure. */
export function pressureAltitudeFt(stationHpa: number): number {
  return 145366.45 * (1 - (stationHpa / 1013.25) ** 0.190284);
}

export interface WindLevel {
  heightM: number;
  mph: number;
}

/**
 * Wind speed at a height from model levels (for example 10, 80, 120, 180 m),
 * interpolated in log-height, which follows the near-surface wind profile.
 * Below the lowest level it uses the lowest; above the highest, the highest.
 */
export function windAtHeight(levels: WindLevel[], heightM: number): number | null {
  const ls = levels.filter((l) => Number.isFinite(l.mph)).sort((a, b) => a.heightM - b.heightM);
  if (!ls.length) return null;
  if (heightM <= ls[0].heightM) return ls[0].mph;
  for (let i = 1; i < ls.length; i++) {
    const a = ls[i - 1];
    const b = ls[i];
    if (heightM <= b.heightM) {
      const f = (Math.log(heightM) - Math.log(a.heightM)) / (Math.log(b.heightM) - Math.log(a.heightM));
      return a.mph + f * (b.mph - a.mph);
    }
  }
  return ls[ls.length - 1].mph;
}

/**
 * Estimate wind at a height from a surface wind with the 1/7 power law
 * (open terrain, neutral air). Used only when model winds aloft are missing.
 */
export function powerLawWind(surfaceMph: number, surfaceHeightM: number, heightM: number): number {
  if (heightM <= surfaceHeightM) return surfaceMph;
  return surfaceMph * (heightM / surfaceHeightM) ** (1 / 7);
}

/** Distance in NM between two lon/lat points (haversine). */
export function distanceNm(a: [number, number], b: [number, number]): number {
  const R = 3440.065;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLon = ((b[0] - a[0]) * Math.PI) / 180;
  const la1 = (a[1] * Math.PI) / 180;
  const la2 = (b[1] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
