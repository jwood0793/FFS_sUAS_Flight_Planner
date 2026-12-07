import type { Feature, FeatureCollection } from 'geojson';
import type { Area, LonLat } from '../geo/shapes';

/**
 * clear   nothing found that limits the flight
 * caution something to coordinate, brief or watch; flight can proceed
 * stop    not covered by the COA as planned; needs approval, a different
 *         authorization path, or a change to the plan
 * unknown the data could not be loaded, so the check was not done
 */
export type Status = 'clear' | 'caution' | 'stop' | 'unknown';

export const STATUS_RANK: Record<Status, number> = { clear: 0, caution: 1, unknown: 2, stop: 3 };

export function worst(statuses: Status[]): Status {
  return statuses.reduce<Status>((a, b) => (STATUS_RANK[b] > STATUS_RANK[a] ? b : a), 'clear');
}

export interface Finding {
  status: Status;
  text: string;
  detail?: string;
  link?: { href: string; label: string };
  /** Shape to highlight on the map for this finding. */
  shape?: Feature | FeatureCollection;
}

export interface CheckResult {
  id: string;
  title: string;
  status: Status;
  summary: string;
  findings: Finding[];
  /** Provision ids (see rules/provisions.ts) behind this check. */
  rules: string[];
  /** Where the data came from and how current it is. */
  dataNote?: string;
}

export interface CheckContext {
  /** Area as drawn (flight geography). */
  flight: Area;
  /** Flight area plus contingency margin and ground-risk buffer. */
  buffered: Area;
  center: LonLat;
  altitudeFt: number;
  groundFt: number;
  groundAssumed: boolean;
  /** Radius for listing airports, heliports and strips (A11). */
  deconflictNm: number;
  now: Date;
}
