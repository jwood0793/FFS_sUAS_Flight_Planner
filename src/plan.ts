import { flightGeography, grow, areaCenter, expandedBbox, enclosingCircle, type FlightShape, type Area, type LonLat } from './geo/shapes';
import { computeBuffer, type BufferResult } from './geo/buffer';
import { nmToM } from './geo/units';
import { loadLayer, type LayerResult } from './data/store';
import { loadTfrs } from './data/tfr';
import { groundElevation } from './data/elevation';
import { evaluate, type AirspaceReport } from './checks';
import type { CheckContext } from './checks/types';
import type { DatasetId } from './data/sources';
import type { Los, Light, Mission, NearStructure, PathChoice, AuthInput } from './checks/authorization';

export interface Plan {
  name: string;
  shape: FlightShape | null;
  altitudeFt: number;
  speedMs: number;
  contingencyOverrideM: number | null;
  groundRiskOverrideM: number | null;
  deconflictNm: number;
  lrz: { name: string; at: LonLat }[];
  // Mission and crew (authorization check, scope section B)
  los: Los;
  light: Light;
  mission: Mission;
  nearStructure: NearStructure;
  pilot: 'uasp' | 'trainee';
  supervisor: string;
  hasVO: boolean;
  /** Planned start, local time, as an <input type="datetime-local"> value; blank if not set. */
  flightStart: string;
  notamNumber: string;
  authChoice: PathChoice;
}

export const DEFAULT_PLAN: Plan = {
  name: 'Flight plan',
  shape: null,
  altitudeFt: 400,
  speedMs: 10,
  contingencyOverrideM: null,
  groundRiskOverrideM: null,
  deconflictNm: 5,
  lrz: [],
  los: 'VLOS',
  light: 'day',
  mission: 'routine',
  nearStructure: 'none',
  pilot: 'uasp',
  supervisor: '',
  hasVO: false,
  flightStart: '',
  notamNumber: '',
  authChoice: 'auto',
};

/** Inputs for the authorization check from the plan and its geometry. */
export function authInput(plan: Plan, geo: Geometry | null, now = new Date()): AuthInput {
  const start = plan.flightStart ? new Date(plan.flightStart) : null;
  return {
    altitudeFt: plan.altitudeFt,
    los: plan.los,
    light: plan.light,
    mission: plan.mission,
    nearStructure: plan.nearStructure,
    pilot: plan.pilot,
    supervisor: plan.supervisor,
    hasVO: plan.hasVO,
    flightStart: start && !Number.isNaN(start.getTime()) ? start : null,
    notamNumber: plan.notamNumber,
    choice: plan.authChoice,
    notam: geo ? geo.notam : null,
    now,
  };
}

export interface Geometry {
  flight: Area;
  buffered: Area;
  buffer: BufferResult;
  center: LonLat;
  notam: { center: LonLat; radiusM: number };
}

export function planGeometry(plan: Plan): Geometry | null {
  if (!plan.shape) return null;
  const flight = flightGeography(plan.shape);
  const buffer = computeBuffer({
    altitudeFt: plan.altitudeFt,
    speedMs: plan.speedMs,
    contingencyOverrideM: plan.contingencyOverrideM,
    groundRiskOverrideM: plan.groundRiskOverrideM,
  });
  const buffered = grow(flight, buffer.totalM);
  const notam = plan.shape.kind === 'circle' ? { center: plan.shape.center, radiusM: plan.shape.radiusM } : enclosingCircle(flight);
  return { flight, buffered, buffer, center: areaCenter(flight), notam };
}

/** How far beyond the buffered area to fetch each layer. */
const FETCH_MARGIN_NM: Record<DatasetId, number> = {
  classAirspace: 6, // also used to infer towers for the 5 NM ring
  sua: 1,
  mtr: 12, // corridor widths reach out from centerlines outside the area
  airports: 16, // standoff rings, deconfliction radius and nearest airport
  uasfm: 0.5,
  obstacles: 1.2,
};

export interface RunResult {
  report: AirspaceReport;
  layers: LayerResult[];
  tfrSource: string;
  tfrFetchedAt: string;
  groundFt: number;
  groundAssumed: boolean;
  ranAt: string;
}

export async function runChecks(plan: Plan, geo: Geometry, signal?: AbortSignal): Promise<RunResult> {
  const ids = Object.keys(FETCH_MARGIN_NM) as DatasetId[];
  const margin = (id: DatasetId) => Math.max(FETCH_MARGIN_NM[id], id === 'airports' ? plan.deconflictNm + 1 : 0);
  const [layers, tfr, ground] = await Promise.all([
    Promise.all(ids.map((id) => loadLayer(id, expandedBbox(geo.buffered, nmToM(margin(id))), signal))),
    loadTfrs(signal),
    groundElevation(geo.center, signal),
  ]);
  const get = (id: DatasetId) => layers.find((l) => l.id === id)!.features;
  const ctx: CheckContext = {
    flight: geo.flight,
    buffered: geo.buffered,
    center: geo.center,
    altitudeFt: plan.altitudeFt,
    groundFt: ground.ft,
    groundAssumed: ground.source === 'assumed',
    deconflictNm: plan.deconflictNm,
    now: new Date(),
  };
  const report = evaluate(ctx, {
    classAirspace: get('classAirspace'),
    sua: get('sua'),
    mtr: get('mtr'),
    airports: get('airports'),
    uasfm: get('uasfm'),
    obstacles: get('obstacles'),
    tfr,
  });
  return { report, layers, tfrSource: tfr.source, tfrFetchedAt: tfr.fetchedAt, groundFt: ground.ft, groundAssumed: ctx.groundAssumed, ranAt: ctx.now.toISOString() };
}
