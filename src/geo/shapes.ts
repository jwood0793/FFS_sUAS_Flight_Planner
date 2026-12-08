import * as turf from '@turf/turf';
import type { Feature, Polygon, MultiPolygon, Position } from 'geojson';

/** [lon, lat] */
export type LonLat = [number, number];

export type FlightShape =
  | { kind: 'circle'; center: LonLat; radiusM: number }
  | { kind: 'polygon'; vertices: LonLat[] }
  | { kind: 'corridor'; waypoints: LonLat[]; widthM: number };

export type Area = Feature<Polygon | MultiPolygon>;

export function isComplete(shape: FlightShape | null): shape is FlightShape {
  if (!shape) return false;
  switch (shape.kind) {
    case 'circle':
      return shape.radiusM > 0;
    case 'polygon':
      return shape.vertices.length >= 3;
    case 'corridor':
      return shape.waypoints.length >= 2 && shape.widthM > 0;
  }
}

/** The flight geography: the area the pilot intends to fly, as drawn. */
export function flightGeography(shape: FlightShape): Area {
  switch (shape.kind) {
    case 'circle':
      return turf.circle(shape.center, shape.radiusM, { units: 'meters', steps: 72 });
    case 'polygon': {
      const ring: Position[] = [...shape.vertices, shape.vertices[0]];
      const poly = turf.polygon([ring]);
      // A self-crossing polygon would break intersection tests; buffer(0) style repair via unkink + union.
      if (turf.kinks(poly).features.length > 0) {
        const parts = turf.unkinkPolygon(poly).features;
        const merged = parts.length > 1 ? turf.union(turf.featureCollection(parts)) : parts[0];
        if (merged) return merged as Area;
      }
      return turf.rewind(poly) as Area;
    }
    case 'corridor': {
      const line = turf.lineString(shape.waypoints);
      const b = turf.buffer(line, shape.widthM / 2, { units: 'meters', steps: 16 });
      if (!b) throw new Error('Could not build corridor');
      return b as Area;
    }
  }
}

/** Grow an area outward by a distance in meters. */
export function grow(area: Area, meters: number): Area {
  if (meters <= 0) return area;
  const b = turf.buffer(area, meters, { units: 'meters', steps: 24 });
  if (!b) throw new Error('Could not buffer area');
  return b as Area;
}

/**
 * Smallest point + radius that encloses the area (approximate; the plan passes
 * the buffered area, so the NOTAM covers the buffer too). COA C.2 asks for
 * the NOTAM area as a point and the minimum radius needed for the operation.
 * Uses the bounding-box center refined toward the farthest vertex (a simple
 * enclosing-circle heuristic that is never smaller than needed).
 */
export function enclosingCircle(area: Area): { center: LonLat; radiusM: number } {
  const coords = turf.coordAll(area) as LonLat[];
  let center = turf.center(area).geometry.coordinates as LonLat;
  // Iteratively move the center toward the farthest point (Badoiu-Clarkson).
  for (let i = 1; i <= 200; i++) {
    let far = coords[0];
    let farD = -1;
    for (const c of coords) {
      const d = turf.distance(center, c, { units: 'meters' });
      if (d > farD) {
        farD = d;
        far = c;
      }
    }
    const step = 1 / (i + 1);
    center = [center[0] + (far[0] - center[0]) * step, center[1] + (far[1] - center[1]) * step];
  }
  let radiusM = 0;
  for (const c of coords) radiusM = Math.max(radiusM, turf.distance(center, c, { units: 'meters' }));
  return { center, radiusM };
}

export function areaCenter(area: Area): LonLat {
  return turf.centroid(area).geometry.coordinates as LonLat;
}

/** Bounding box [w, s, e, n] grown by a distance in meters. */
export function expandedBbox(area: Area, meters: number): [number, number, number, number] {
  const [w, s, e, n] = turf.bbox(area);
  const lat = (s + n) / 2;
  const dLat = meters / 111_320;
  const dLon = meters / (111_320 * Math.cos((lat * Math.PI) / 180));
  return [w - dLon, s - dLat, e + dLon, n + dLat];
}
