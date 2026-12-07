import * as turf from '@turf/turf';
import type { Area, LonLat } from '../geo/shapes';
import { codeToDensity, type PopulationGrid } from '../data/population';
import type { GroundType } from '../brief/risk';

/**
 * Census 2020 population under the flight area and the buffered area.
 *
 * SORA 2.5 sets ground risk from the highest population density inside the
 * footprint (flight geography plus ground risk buffer), not the average, so the
 * suggestion uses the highest cell in the buffered area. The average and a
 * head count are shown for context. Bands are the SORA 2.5 density bands.
 */

export type PopBand = 'remote' | 'light' | 'sparse' | 'suburban' | 'urban' | 'dense';

/** SORA 2.5 population density bands, people per km². */
export const POP_BANDS: { id: PopBand; below: number; label: string }[] = [
  { id: 'remote', below: 5, label: 'Remote (under 5 per km²)' },
  { id: 'light', below: 50, label: 'Lightly populated (5 to 50 per km²)' },
  { id: 'sparse', below: 500, label: 'Sparsely populated (50 to 500 per km²)' },
  { id: 'suburban', below: 5000, label: 'Suburban (500 to 5,000 per km²)' },
  { id: 'urban', below: 50000, label: 'Urban (5,000 to 50,000 per km²)' },
  { id: 'dense', below: Infinity, label: 'Dense urban (over 50,000 per km²)' },
];

export function popBand(perKm2: number): (typeof POP_BANDS)[number] {
  return POP_BANDS.find((b) => perKm2 < b.below)!;
}

/** Ground type the density points to. Under 5/km² = no people or roads; under 500 = a few; 500 and up = populated. */
export function groundFromDensity(perKm2: number): Exclude<GroundType, ''> {
  return perKm2 < 5 ? 'remote' : perKm2 < 500 ? 'sparse' : 'populated';
}

export interface PopStats {
  /** Highest cell density touching the area, people per km². */
  maxPerKm2: number;
  /** Where that cell is (center). */
  maxAt: LonLat | null;
  /** Average density over the area, people per km². */
  meanPerKm2: number;
  /** Estimated residents inside the area. */
  people: number;
  areaKm2: number;
  cells: number;
}

const M_PER_DEG = 111320;
/** Larger areas are sampled at cell centers only, to keep the phone responsive. */
const MAX_EDGE_TESTS = 20000;

function cellAreaKm2(g: PopulationGrid, row: number): number {
  const h = g.header;
  const lat = h.south + (row + 0.5) * h.cellDeg;
  const side = (h.cellDeg * M_PER_DEG) / 1000;
  return side * side * Math.cos((lat * Math.PI) / 180);
}

/** Population statistics for an area, or null if it lies outside the grid (outside Florida). */
export function samplePopulation(g: PopulationGrid, area: Area): PopStats | null {
  const h = g.header;
  const [w, s, e, n] = turf.bbox(area);
  const i0 = Math.max(0, Math.floor((w - h.west) / h.cellDeg));
  const i1 = Math.min(h.cols - 1, Math.floor((e - h.west) / h.cellDeg));
  const j0 = Math.max(0, Math.floor((s - h.south) / h.cellDeg));
  const j1 = Math.min(h.rows - 1, Math.floor((n - h.south) / h.cellDeg));
  if (i0 > i1 || j0 > j1) return null;
  const edgeTests = (i1 - i0 + 1) * (j1 - j0 + 1) <= MAX_EDGE_TESTS;
  let max = 0;
  let maxAt: LonLat | null = null;
  let sumPeople = 0;
  let sumArea = 0;
  let cells = 0;
  // Fallback for an area smaller than a cell: average over the cells it touches.
  let touchPeople = 0;
  let touchArea = 0;
  for (let j = j0; j <= j1; j++) {
    const ca = cellAreaKm2(g, j);
    const lat0 = h.south + j * h.cellDeg;
    for (let i = i0; i <= i1; i++) {
      const lon0 = h.west + i * h.cellDeg;
      const c: LonLat = [lon0 + h.cellDeg / 2, lat0 + h.cellDeg / 2];
      const centerIn = turf.booleanPointInPolygon(c, area);
      const touches =
        centerIn ||
        (edgeTests && turf.booleanIntersects(turf.bboxPolygon([lon0, lat0, lon0 + h.cellDeg, lat0 + h.cellDeg]), area));
      if (!touches) continue;
      const d = codeToDensity(g.codes[j * h.cols + i]);
      cells++;
      if (d > max || !maxAt) {
        max = d;
        maxAt = c;
      }
      touchPeople += d * ca;
      touchArea += ca;
      if (centerIn) {
        sumPeople += d * ca;
        sumArea += ca;
      }
    }
  }
  if (!cells) return null;
  const mean = sumArea > 0 ? sumPeople / sumArea : touchPeople / touchArea;
  const areaKm2 = turf.area(area) / 1e6;
  return { maxPerKm2: max, maxAt, meanPerKm2: mean, people: mean * areaKm2, areaKm2, cells };
}

export interface PopulationReport {
  flight: PopStats | null;
  buffered: PopStats | null;
  /** Ground type the buffered area's highest density points to; null if no data covers the area. */
  suggested: Exclude<GroundType, ''> | null;
  vintage: string;
  source: string;
  /** 'live' or 'saved copy'. */
  from: string;
}

export function populationReport(g: PopulationGrid, flight: Area, buffered: Area, from = 'live'): PopulationReport {
  const f = samplePopulation(g, flight);
  const b = samplePopulation(g, buffered);
  const peak = Math.max(f?.maxPerKm2 ?? 0, b?.maxPerKm2 ?? 0);
  return {
    flight: f,
    buffered: b,
    suggested: f || b ? groundFromDensity(peak) : null,
    vintage: g.header.vintage,
    source: g.header.source,
    from,
  };
}

/** "about 1,200" style number for densities and head counts. */
export function fmtPop(x: number): string {
  if (x < 1) return x < 0.05 ? '0' : 'under 1';
  const r = x < 100 ? Math.round(x) : x < 10000 ? Math.round(x / 10) * 10 : Math.round(x / 100) * 100;
  return r.toLocaleString('en-US');
}

/** One-line summary for the brief and the hazard 6 findings. */
export function populationLine(p: PopulationReport, corridor = false): string {
  const name = corridor ? 'Route corridor' : 'Flight area';
  const parts: string[] = [];
  if (p.flight) parts.push(`${name}: up to ${fmtPop(p.flight.maxPerKm2)} residents per km², average ${fmtPop(p.flight.meanPerKm2)}, about ${fmtPop(p.flight.people)} residents`);
  if (p.buffered) parts.push(`with the buffer: up to ${fmtPop(p.buffered.maxPerKm2)} per km² (${popBand(p.buffered.maxPerKm2).label})`);
  return `Census ${p.vintage}: ${parts.join('; ')}`;
}
