import * as turf from '@turf/turf';
import type { Feature, Point } from 'geojson';
import type { CheckContext, CheckResult, Finding } from './types';
import { pointToAreaM, props, str } from './util';
import { compass, fmtNm, mToNm, nmToM, smToM } from '../geo/units';

export type StandoffCategory = 'towered' | 'instrument' | 'other' | 'heliport';

export const STANDOFF_NM: Record<StandoffCategory, number> = { towered: 5, instrument: 3, other: 2, heliport: 2 };

const CATEGORY_TEXT: Record<StandoffCategory, string> = {
  towered: 'airport with an operational control tower',
  instrument: 'airport with a published instrument procedure, no tower',
  other: 'airport without a tower or instrument procedure',
  heliport: 'heliport',
};

const TYPE_TEXT: Record<string, string> = {
  AD: 'Airport',
  HP: 'Heliport',
  SP: 'Seaplane base',
  GL: 'Gliderport',
  UL: 'Ultralight field',
  BP: 'Balloonport',
};

export interface Airport {
  ident: string;
  name: string;
  type: string;
  typeText: string;
  publicUse: boolean;
  instrument: boolean;
  towered: boolean;
  military: boolean;
  closed: boolean;
  point: Feature<Point>;
}

export function toAirport(f: Feature, toweredIdents: Set<string>): Airport | null {
  if (!f.geometry || f.geometry.type !== 'Point') return null;
  const p = props(f);
  const ident = str(p.IDENT);
  const icao = str(p.ICAO_ID);
  const type = str(p.TYPE_CODE).toUpperCase() || 'AD';
  const oper = str(p.OPERSTATUS).toUpperCase();
  return {
    ident: ident || icao,
    name: str(p.NAME),
    type,
    typeText: TYPE_TEXT[type] ?? type,
    publicUse: Number(p.PRIVATEUSE) !== 1,
    instrument: Number(p.IAPEXISTS) === 1,
    towered: toweredIdents.has(ident.toUpperCase()) || (!!icao && toweredIdents.has(icao.toUpperCase())),
    military: !!str(p.MIL_CODE) && str(p.MIL_CODE).toUpperCase() !== 'CIVIL',
    closed: /CLOSED/.test(oper),
    point: turf.point((f.geometry as Point).coordinates.slice(0, 2)),
  };
}

/**
 * Which airports have a control tower. The FAA airport layer has no tower field,
 * so a tower is inferred from Class B, C or D airspace: those exist only around
 * towered airports. Matches airspace IDENT to the airport; for Class D, an
 * airport inside the surface area is also treated as the towered field.
 */
export function toweredFromAirspace(classAirspace: Feature[] | null, airports: Feature[]): Set<string> {
  const set = new Set<string>();
  if (!classAirspace) return set;
  const surfaceD: Feature[] = [];
  for (const f of classAirspace) {
    const p = props(f);
    const cls = str(p.CLASS).toUpperCase();
    if (!['B', 'C', 'D'].includes(cls)) continue;
    const id = str(p.IDENT).toUpperCase();
    if (id) {
      set.add(id);
      if (id.length === 3) set.add(`K${id}`);
      if (id.length === 4 && id.startsWith('K')) set.add(id.slice(1));
    }
    if (cls === 'D') surfaceD.push(f);
  }
  for (const a of airports) {
    if (!a.geometry || a.geometry.type !== 'Point') continue;
    const p = props(a);
    if (str(p.TYPE_CODE).toUpperCase() === 'HP') continue;
    const pt = turf.point((a.geometry as Point).coordinates.slice(0, 2));
    if (surfaceD.some((d) => turf.booleanPointInPolygon(pt, d as never))) set.add(str(p.IDENT).toUpperCase());
  }
  return set;
}

export function standoffCategory(a: Airport): StandoffCategory {
  if (a.type === 'HP') return 'heliport';
  if (a.towered) return 'towered';
  if (a.instrument) return 'instrument';
  return 'other';
}

/** Airports that COA H applies to: public use, listed in the Chart Supplement, not closed. */
export function coaHApplies(a: Airport): boolean {
  return a.publicUse && !a.closed && ['AD', 'HP', 'SP', 'GL'].includes(a.type);
}

/** A7: COA H airport and heliport standoff rings. */
export function checkStandoff(ctx: CheckContext, airports: Airport[] | null): CheckResult & { rings: { a: Airport; nm: number }[] } {
  const base = { id: 'standoff', title: 'Airport standoff (COA H)', rules: ['COA-H', 'CoW-21'] };
  if (!airports) {
    return { ...base, rings: [], status: 'unknown', summary: 'Could not load airports. Measure COA H distances on the sectional.', findings: [] };
  }
  const rings: { a: Airport; nm: number }[] = [];
  const findings: Finding[] = [];
  for (const a of airports) {
    if (!coaHApplies(a)) continue;
    const cat = standoffCategory(a);
    const nm = STANDOFF_NM[cat];
    rings.push({ a, nm });
    const dFlight = pointToAreaM(a.point, ctx.flight);
    const dBuf = pointToAreaM(a.point, ctx.buffered);
    if (dBuf < nmToM(nm)) {
      const inFlight = dFlight < nmToM(nm);
      findings.push({
        status: inFlight ? 'stop' : 'caution',
        text: `${a.ident} ${a.name}: ${inFlight ? 'flight area is' : 'buffer is'} ${fmtNm(inFlight ? dFlight : dBuf)} from the airport reference point, inside the ${nm} NM ring`,
        detail:
          `${a.typeText}, ${CATEGORY_TEXT[cat]}${cat === 'towered' && a.towered ? ' (tower inferred from Class B/C/D airspace)' : ''}. ` +
          (inFlight
            ? `The COA requires operations beyond ${nm} NM. Move the area, or fly under the CoW or Part 107 if eligible. Under the CoW, do not interfere with airport traffic patterns (CoW 21).`
            : 'Only the buffer reaches the ring. Keep the aircraft geofenced inside the drawn area.'),
        shape: turf.circle(a.point, nm, { units: 'nauticalmiles', steps: 64 }),
      });
    }
  }
  findings.sort((x, y) => (x.status === 'stop' ? 0 : 1) - (y.status === 'stop' ? 0 : 1));
  const status = findings.some((f) => f.status === 'stop') ? 'stop' : findings.length ? 'caution' : 'clear';
  return {
    ...base,
    rings,
    status,
    summary:
      status === 'stop'
        ? 'Inside a COA H standoff ring. Not covered by the COA as drawn.'
        : status === 'caution'
          ? 'The buffer reaches a COA H standoff ring.'
          : 'Outside all COA H standoff rings (5 NM towered, 3 NM instrument, 2 NM other airports and heliports).',
    findings,
    dataNote: 'Tower status is inferred from Class B, C and D airspace; confirm part-time towers in the Chart Supplement.',
  };
}

/** A8, A9, A11: airports, heliports and strips nearby, and the nearest airport. */
export function checkDeconfliction(ctx: CheckContext, airports: Airport[] | null): CheckResult {
  const base = {
    id: 'deconfliction',
    title: 'Crewed aircraft nearby',
    rules: ['POL-V1f', 'CoW-21', 'CoW-22', 'CoW-28', 'OG-7'],
  };
  if (!airports) {
    return { ...base, status: 'unknown', summary: 'Could not load airports and heliports.', findings: [] };
  }
  const open = airports.filter((a) => !a.closed);
  const withDist = open
    .map((a) => ({
      a,
      d: pointToAreaM(a.point, ctx.buffered),
      brg: turf.bearing(ctx.center, a.point),
      dCenter: turf.distance(ctx.center, a.point, { units: 'meters' }),
    }))
    .sort((x, y) => x.d - y.d);

  const findings: Finding[] = [];
  const nearestPublic = withDist.filter((x) => x.a.type === 'AD' && x.a.publicUse).sort((x, y) => x.dCenter - y.dCenter)[0];
  if (nearestPublic) {
    findings.push({
      status: 'clear',
      text: `Nearest public airport: ${nearestPublic.a.ident} ${nearestPublic.a.name}, ${fmtNm(nearestPublic.dCenter)} ${compass(nearestPublic.brg)} of the area center.`,
      detail: 'Record this on the Flight Log Organizer (OG section 7).',
    });
  }
  const within = withDist.filter((x) => x.d <= nmToM(ctx.deconflictNm));
  const oneMile = within.filter((x) => x.d <= smToM(1));
  for (const x of within) {
    const use = x.a.publicUse ? 'public' : 'private';
    findings.push({
      status: x.d <= smToM(1) ? 'caution' : 'clear',
      text: `${x.a.typeText} ${x.a.ident} ${x.a.name} (${use}${x.a.military ? ', military' : ''}): ${x.d === 0 ? 'inside the area' : `${mToNm(x.d).toFixed(1)} NM`} ${compass(x.brg)}`,
      detail: x.d <= smToM(1) ? 'Within 1 statute mile: list it on the CoW 1-mile hazard checklist and brief the crew (CoW 28.b.1).' : undefined,
      shape: x.a.point,
    });
  }
  findings.push({
    status: 'caution',
    text: 'Coordinate with Air Ops or the IC on the incident air-to-ground frequency, and give way to all crewed aircraft.',
    detail:
      'On an emergency, fly alongside crewed fixed-wing aircraft only with an enforced TFR or IC deconfliction; keep 2 NM from rotor-wing aircraft. Outside active emergencies, do not fly alongside crewed aircraft (POL V.1.f to V.1.j). Ag, tour and other low-level flights are not in this data; ask locally.',
  });
  return {
    ...base,
    status: oneMile.length ? 'caution' : within.length ? 'caution' : 'clear',
    summary: within.length
      ? `${within.length} airport${within.length === 1 ? '' : 's'}, heliport${within.length === 1 ? '' : 's'} or strip${within.length === 1 ? '' : 's'} within ${ctx.deconflictNm} NM${oneMile.length ? `, ${oneMile.length} within 1 SM` : ''}.`
      : `No airports, heliports or strips within ${ctx.deconflictNm} NM.`,
    findings,
    dataNote: 'Hospital and private heliports appear only if they are in the FAA airport database.',
  };
}
