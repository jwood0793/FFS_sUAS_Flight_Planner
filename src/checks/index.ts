import type { Feature } from 'geojson';
import type { CheckContext, CheckResult, Status } from './types';
import { worst } from './types';
import { checkClassAirspace, checkUasfm } from './classAirspace';
import { checkSua } from './sua';
import { checkMtr, type MtrCorridor } from './mtr';
import { checkTfr } from './tfr';
import { checkStandoff, checkDeconfliction, toAirport, toweredFromAirspace, type Airport } from './airports';
import { checkObstacles } from './obstacles';
import type { TfrSnapshot } from '../data/tfr';

export interface AirspaceData {
  classAirspace: Feature[] | null;
  sua: Feature[] | null;
  mtr: Feature[] | null;
  airports: Feature[] | null;
  uasfm: Feature[] | null;
  obstacles: Feature[] | null;
  tfr: TfrSnapshot;
}

export interface AirspaceReport {
  overall: Status;
  checks: CheckResult[];
  corridors: MtrCorridor[];
  rings: { a: Airport; nm: number }[];
  airports: Airport[];
}

/** Run every airspace check against already-loaded data. Pure; no network. */
export function evaluate(ctx: CheckContext, data: AirspaceData): AirspaceReport {
  const towered = data.airports ? toweredFromAirspace(data.classAirspace, data.airports) : new Set<string>();
  const airports = data.airports ? (data.airports.map((f) => toAirport(f, towered)).filter(Boolean) as Airport[]) : null;

  const tfr = checkTfr(ctx, data.tfr);
  const sua = checkSua(ctx, data.sua);
  const cls = checkClassAirspace(ctx, data.classAirspace);
  const uasfm = checkUasfm(ctx, data.uasfm, cls.status);
  const standoff = checkStandoff(ctx, airports);
  const mtr = checkMtr(ctx, data.mtr);
  const decon = checkDeconfliction(ctx, airports);
  const obstacles = checkObstacles(ctx, data.obstacles);

  const { corridors, ...mtrResult } = mtr;
  const { rings, ...standoffResult } = standoff;
  const checks: CheckResult[] = [tfr, sua, cls, uasfm, standoffResult, mtrResult, decon, obstacles];
  return { overall: worst(checks.map((c) => c.status)), checks, corridors, rings, airports: airports ?? [] };
}
