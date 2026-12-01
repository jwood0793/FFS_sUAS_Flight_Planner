import * as turf from '@turf/turf';
import type { Feature, Polygon, Position, LineString, MultiLineString } from 'geojson';
import { nmToM } from './units';

/** Width used when the FAA data has no width for a route segment. */
export const MTR_DEFAULT_WIDTH_NM = 5;

/**
 * Build the lateral corridor of a charted route segment (MTR) from its
 * centerline and published left/right widths (NM, relative to the direction of
 * flight along the line). Returns polygon pieces: one quad per leg plus a
 * circle at each interior turn point so the corridor has no gaps at turns.
 */
export function routeCorridor(
  line: LineString | MultiLineString,
  leftNm: number,
  rightNm: number,
): Feature<Polygon>[] {
  const lines: Position[][] = line.type === 'LineString' ? [line.coordinates] : line.coordinates;
  const pieces: Feature<Polygon>[] = [];
  const leftM = nmToM(leftNm);
  const rightM = nmToM(rightNm);
  const joinM = Math.max(leftM, rightM);
  for (const coords of lines) {
    const pts = coords.map((c) => [c[0], c[1]] as [number, number]);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (a[0] === b[0] && a[1] === b[1]) continue;
      const brg = turf.bearing(a, b);
      const aL = turf.destination(a, leftM, brg - 90, { units: 'meters' }).geometry.coordinates;
      const bL = turf.destination(b, leftM, brg - 90, { units: 'meters' }).geometry.coordinates;
      const bR = turf.destination(b, rightM, brg + 90, { units: 'meters' }).geometry.coordinates;
      const aR = turf.destination(a, rightM, brg + 90, { units: 'meters' }).geometry.coordinates;
      pieces.push(turf.polygon([[aL, bL, bR, aR, aL]]));
      if (i > 0 && joinM > 0) pieces.push(turf.circle(a, joinM, { units: 'meters', steps: 24 }));
    }
  }
  return pieces;
}
