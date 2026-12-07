export const FT_PER_M = 3.28084;
export const M_PER_NM = 1852;
export const M_PER_SM = 1609.344;

export const ftToM = (ft: number) => ft / FT_PER_M;
export const mToFt = (m: number) => m * FT_PER_M;
export const nmToM = (nm: number) => nm * M_PER_NM;
export const mToNm = (m: number) => m / M_PER_NM;
export const smToM = (sm: number) => sm * M_PER_SM;
export const mToSm = (m: number) => m / M_PER_SM;
export const ktToMs = (kt: number) => (kt * M_PER_NM) / 3600;
export const mphToMs = (mph: number) => (mph * M_PER_SM) / 3600;

export function fmtNm(m: number): string {
  const nm = mToNm(m);
  return nm < 10 ? `${nm.toFixed(1)} NM` : `${Math.round(nm)} NM`;
}

export function fmtFt(m: number): string {
  return `${Math.round(mToFt(m)).toLocaleString('en-US')} ft`;
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

/** Bearing in degrees (any range) to a 16-point compass label. */
export function compass(bearingDeg: number): string {
  const b = ((bearingDeg % 360) + 360) % 360;
  return COMPASS[Math.round(b / 22.5) % 16];
}
