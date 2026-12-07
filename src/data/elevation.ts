import { ELEVATION_URL } from './sources';
import type { LonLat } from '../geo/shapes';

/** Highest ground elevation in Florida is about 345 ft MSL (Britton Hill). */
export const FLORIDA_MAX_GROUND_FT = 345;

export interface GroundElevation {
  ft: number;
  source: 'USGS 3DEP' | 'assumed';
}

/** Ground elevation at a point from the USGS Elevation Point Query Service. */
export async function groundElevation(at: LonLat, signal?: AbortSignal): Promise<GroundElevation> {
  try {
    const p = new URLSearchParams({ x: String(at[0]), y: String(at[1]), wkid: '4326', units: 'Feet', includeDate: 'false' });
    const res = await fetch(`${ELEVATION_URL}?${p}`, { signal });
    if (!res.ok) throw new Error(String(res.status));
    const j = (await res.json()) as { value?: number | string };
    const v = Number(j.value);
    if (!Number.isFinite(v) || v < -1000) throw new Error('no value');
    return { ft: v, source: 'USGS 3DEP' };
  } catch {
    // Conservative: assume the highest ground in Florida so MSL floors are treated as lower.
    return { ft: FLORIDA_MAX_GROUND_FT, source: 'assumed' };
  }
}
