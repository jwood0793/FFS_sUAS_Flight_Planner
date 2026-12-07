import type { Feature } from 'geojson';
import type { CheckContext, CheckResult, Status } from './types';
import { worst } from './types';
import { checkClassAirspace, checkUasfm, type ClassFacts } from './classAirspace';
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

/**
 * What the authorization check needs to know about the airspace, pulled out
 * of the individual check results. A null or 'unknown' value means the data
 * could not be loaded.
 */
export interface AirspaceFacts {
  /** Controlled airspace reached at the planned altitude, or null if unknown. */
  controlled: ClassFacts | null;
  /** Lowest UASFM grid ceiling touching the area; null if no grid cells; undefined if unknown. */
  uasfmMinFt: number | null | undefined;
  tfr: Status;
  /** 'stop' when a restricted or prohibited area reaches the drawn area at the planned altitude. */
  regulatorySua: Status;
  /** 'stop' when the drawn area is inside a COA H standoff ring. */
  coaStandoff: Status;
}

export interface AirspaceReport {
  overall: Status;
  facts: AirspaceFacts;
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
  const { facts: classFacts, ...clsResult } = cls;
  const { minCeilingFt, ...uasfmResult } = uasfm;
  const checks: CheckResult[] = [tfr, sua, clsResult, uasfmResult, standoffResult, mtrResult, decon, obstacles];
  const facts: AirspaceFacts = {
    controlled: classFacts,
    uasfmMinFt: minCeilingFt,
    tfr: tfr.status,
    regulatorySua: sua.status === 'unknown' ? 'unknown' : sua.findings.some((f) => f.status === 'stop') ? 'stop' : 'clear',
    coaStandoff: standoff.status,
  };
  return { overall: worst(checks.map((c) => c.status)), facts, checks, corridors, rings, airports: airports ?? [] };
}
