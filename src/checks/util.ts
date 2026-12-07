import * as turf from '@turf/turf';
import type { Feature, Point } from 'geojson';
import type { Area } from '../geo/shapes';
import type { CheckContext } from './types';

export type Props = Record<string, unknown>;
export const props = (f: Feature): Props => (f.properties ?? {}) as Props;
export const str = (v: unknown): string => (v == null ? '' : String(v).trim());

/** Does a feature touch the drawn area, only the buffer around it, or neither? */
export function hitLevel(f: Feature, ctx: CheckContext): 'flight' | 'buffer' | null {
  try {
    if (!turf.booleanIntersects(f, ctx.buffered)) return null;
    return turf.booleanIntersects(f, ctx.flight) ? 'flight' : 'buffer';
  } catch {
    return null;
  }
}

/** Shortest distance in meters from a point to an area (0 if inside). */
export function pointToAreaM(pt: Feature<Point> | [number, number], area: Area): number {
  const p = Array.isArray(pt) ? turf.point(pt) : pt;
  if (turf.booleanPointInPolygon(p, area)) return 0;
  const d = turf.pointToPolygonDistance(p, area, { units: 'meters' });
  return Math.abs(d);
}

/** Shortest distance in meters between two areas (0 if they touch). */
export function areaToAreaM(a: Feature, b: Area): number {
  if (turf.booleanIntersects(a, b)) return 0;
  let best = Infinity;
  const aLine = turf.polygonToLine(a as never);
  for (const c of turf.coordAll(b)) {
    const d = turf.pointToLineDistance(c, aLine as never, { units: 'meters' });
    if (d < best) best = d;
  }
  for (const c of turf.coordAll(a)) {
    const d = pointToAreaM(c as [number, number], b);
    if (d < best) best = d;
  }
  return best;
}

export interface VerticalLimit {
  /** Height above ground, ft. Infinity for unlimited. */
  agl: number;
  label: string;
  /** True when the value had to be guessed (missing or unparsed). */
  uncertain: boolean;
}

/**
 * Convert an FAA airspace vertical limit (value, unit, code) to ft AGL at the
 * planned site. Codes: SFC (surface), AGL/HEI (height), MSL/ALT (altitude),
 * STD (flight level). Missing floors are treated as the surface (conservative).
 */
export function verticalLimit(
  val: unknown,
  uom: unknown,
  code: unknown,
  groundFt: number,
  kind: 'floor' | 'ceiling',
): VerticalLimit {
  const v = str(val).toUpperCase();
  const u = str(uom).toUpperCase();
  const c = str(code).toUpperCase();
  if (v === 'SFC' || c === 'SFC' || c === 'GND' || v === 'GND') return { agl: 0, label: 'SFC', uncertain: false };
  if (v === 'UNLTD' || c === 'UNLTD' || v === 'UNL') return { agl: Infinity, label: 'UNLTD', uncertain: false };
  let n = Number(v.replace(/[^0-9.-]/g, ''));
  if (!v || !Number.isFinite(n)) {
    return kind === 'floor'
      ? { agl: 0, label: 'unknown (treated as SFC)', uncertain: true }
      : { agl: Infinity, label: 'unknown', uncertain: true };
  }
  if (u === 'FL' || c === 'STD') {
    if (n < 1000) n *= 100;
    return { agl: n - groundFt, label: `FL${Math.round(n / 100)}`, uncertain: false };
  }
  if (c === 'AGL' || c === 'HEI' || c === 'SFC_AGL' || /AGL/.test(v)) return { agl: n, label: `${n.toLocaleString('en-US')} AGL`, uncertain: false };
  if (n === 0) return { agl: 0, label: 'SFC', uncertain: false };
  // MSL, ALT, or no code given: treat as MSL.
  return { agl: n - groundFt, label: `${n.toLocaleString('en-US')} MSL`, uncertain: !c };
}

export function floorCeiling(p: Props, groundFt: number) {
  return {
    floor: verticalLimit(p.LOWER_VAL, p.LOWER_UOM, p.LOWER_CODE, groundFt, 'floor'),
    ceiling: verticalLimit(p.UPPER_VAL, p.UPPER_UOM, p.UPPER_CODE, groundFt, 'ceiling'),
  };
}

export const levelText = (lvl: 'flight' | 'buffer') => (lvl === 'flight' ? 'overlaps the flight area' : 'overlaps the buffer only');
