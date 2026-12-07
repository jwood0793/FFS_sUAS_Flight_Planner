import * as turf from '@turf/turf';
import type { Feature, Point } from 'geojson';
import type { CheckContext, CheckResult, Finding } from './types';
import { pointToAreaM, props, str } from './util';
import { compass, mToNm, smToM } from '../geo/units';

/** A8 (part): charted obstacles within 1 SM, and the highest one (CoW 28.b.3). */
export function checkObstacles(ctx: CheckContext, features: Feature[] | null): CheckResult {
  const base = { id: 'obstacles', title: 'Obstacles within 1 SM', rules: ['CoW-28b3'] };
  if (!features) {
    return { ...base, status: 'unknown', summary: 'Could not load the FAA obstacle file. Identify towers and lines on the ground.', findings: [] };
  }
  const near = features
    .filter((f) => f.geometry?.type === 'Point')
    .map((f) => {
      const pt = turf.point((f.geometry as Point).coordinates.slice(0, 2));
      return { f, pt, d: pointToAreaM(pt, ctx.flight), agl: Number(props(f).AGL) || 0 };
    })
    .filter((x) => x.d <= smToM(1))
    .sort((a, b) => b.agl - a.agl);
  if (!near.length) {
    return {
      ...base,
      status: 'clear',
      summary: 'No charted obstacles within 1 SM. Uncharted trees, lines and towers under 200 ft may still be there.',
      findings: [],
    };
  }
  const top = near[0];
  const findings: Finding[] = near.slice(0, 8).map((x) => {
    const p = props(x.f);
    const type = str(p.Type_Code).toLowerCase() || 'obstacle';
    const lit = str(p.Lighting);
    const conflict = x.agl >= ctx.altitudeFt - 50 && x.d === 0;
    return {
      status: conflict ? 'caution' : 'clear',
      text: `${type} ${x.agl} ft AGL, ${x.d === 0 ? 'inside the area' : `${mToNm(x.d).toFixed(2)} NM`} ${compass(turf.bearing(ctx.center, x.pt))}${lit ? `, lighting ${lit}` : ''}`,
      detail: conflict ? `Within 50 ft of your planned ${ctx.altitudeFt} ft. Check RTH altitude clears it.` : undefined,
      shape: x.pt,
    };
  });
  return {
    ...base,
    status: 'caution',
    summary: `${near.length} charted obstacle${near.length === 1 ? '' : 's'} within 1 SM. Highest: ${top.agl} ft AGL. Brief it on the hazard checklist.`,
    findings,
    dataNote: 'FAA Digital Obstacle File. It lists most obstacles 200 ft AGL and taller, and some shorter ones.',
  };
}
