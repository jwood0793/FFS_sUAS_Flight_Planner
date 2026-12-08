import * as turf from '@turf/turf';
import type { Feature, LineString, MultiLineString, Polygon } from 'geojson';
import type { CheckContext, CheckResult, Finding } from './types';
import { routeCorridor, MTR_DEFAULT_WIDTH_NM } from '../geo/corridor';
import { floorCeiling, props, str } from './util';
import { fmtNm } from '../geo/units';

export interface MtrAgency {
  role: string;
  name: string;
  station?: string;
  phone?: string;
  dsn?: string;
  hours?: string;
}

export interface MtrCorridor {
  ident: string;
  /** Route points this piece runs between, e.g. "L" to "N". */
  fromPt: string;
  toPt: string;
  altText: string;
  timeOfUse: string;
  agencies: MtrAgency[];
  routeType: string;
  leftNm: number;
  rightNm: number;
  widthAssumed: boolean;
  floor: string;
  ceiling: string;
  floorAgl: number;
  pieces: Feature<Polygon>[];
  centerline: Feature;
}

function width(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= 60 ? n : null;
}

/** Turn MTR centerline segments into corridors using the published widths. */
export function buildCorridors(features: Feature[], groundFt: number): MtrCorridor[] {
  const out: MtrCorridor[] = [];
  for (const f of features) {
    if (!f.geometry || (f.geometry.type !== 'LineString' && f.geometry.type !== 'MultiLineString')) continue;
    const p = props(f);
    const l = width(p.WIDTHLEFT);
    const r = width(p.WIDTHRIGHT);
    const widthAssumed = (l === null && r === null) || p.WIDTHASSUMED === true;
    const leftNm = l ?? r ?? MTR_DEFAULT_WIDTH_NM;
    const rightNm = r ?? l ?? MTR_DEFAULT_WIDTH_NM;
    const { floor, ceiling } = floorCeiling(p, groundFt);
    const ident = str(p.IDENT) || str(p.NAME) || 'MTR';
    const rt = str(p.ROUTETYPE).toUpperCase() || ident.replace(/[^A-Z]/gi, '').slice(0, 2).toUpperCase();
    out.push({
      ident,
      fromPt: str(p.FROM_PT),
      toPt: str(p.TO_PT),
      altText: str(p.ALT_TEXT),
      timeOfUse: str(p.TIME_OF_USE),
      agencies: Array.isArray(p.AGENCIES) ? (p.AGENCIES as MtrAgency[]) : [],
      routeType: rt,
      leftNm,
      rightNm,
      widthAssumed,
      floor: floor.label,
      ceiling: ceiling.label,
      floorAgl: floor.agl,
      pieces: routeCorridor(f.geometry as LineString | MultiLineString, leftNm, rightNm),
      centerline: f,
    });
  }
  return out;
}

const fmtWidth = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function agencyText(a: MtrAgency): string {
  const name = [a.name, a.station].filter(Boolean).join(', ');
  const phone = a.phone ? ` ${a.phone}` : '';
  const dsn = a.dsn ? ` (DSN ${a.dsn})` : '';
  const hours = a.hours ? `, hours ${a.hours}` : '';
  return name ? `${name}${phone}${dsn}${hours}` : '';
}

/** A4: MTR corridors (not centerlines) overlapping the buffered area. */
export function checkMtr(ctx: CheckContext, features: Feature[] | null): CheckResult & { corridors: MtrCorridor[] } {
  const base = { id: 'mtr', title: 'Military training routes', rules: ['COA-G1', 'COA-G2', 'OG-12', 'PMS520-AP1'] };
  if (!features) {
    return {
      ...base,
      corridors: [],
      status: 'unknown',
      summary: 'Could not load MTRs. Check the sectional and AP/1B for IR, VR and SR routes.',
      findings: [],
    };
  }
  const corridors = buildCorridors(features, ctx.groundFt);
  type Hit = { c: MtrCorridor; level: 'flight' | 'buffer' };
  const hits = new Map<string, Hit>();
  let nearest: { ident: string; m: number } | null = null;

  for (const c of corridors) {
    let level: 'flight' | 'buffer' | null = null;
    for (const piece of c.pieces) {
      if (turf.booleanIntersects(piece, ctx.flight)) {
        level = 'flight';
        break;
      }
      if (!level && turf.booleanIntersects(piece, ctx.buffered)) level = 'buffer';
    }
    if (level) {
      const prev = hits.get(c.ident);
      if (!prev || (prev.level === 'buffer' && level === 'flight')) hits.set(c.ident, { c, level });
    } else {
      // Distance from the area to the corridor edge, for context.
      const line = c.centerline as Feature<LineString>;
      try {
        const d = turf.pointToLineDistance(ctx.center, line as never, { units: 'meters' }) - turf.convertLength(Math.max(c.leftNm, c.rightNm), 'nauticalmiles', 'meters');
        if (!nearest || d < nearest.m) nearest = { ident: c.ident, m: Math.max(0, d) };
      } catch {
        /* ignore */
      }
    }
  }

  const findings: Finding[] = [...hits.values()].map(({ c, level }) => {
    const sched = c.agencies.filter((a) => /sched/i.test(a.role));
    const contacts = (sched.length ? sched : c.agencies).map(agencyText).filter(Boolean);
    const leg = c.fromPt && c.toPt ? ` between points ${c.fromPt} and ${c.toPt}` : '';
    const alt = c.altText && /AS ASSIGNED/i.test(c.altText) ? 'altitude as assigned' : `${c.floor} to ${c.ceiling}`;
    return {
      status: 'caution' as const,
      text: `${c.ident} (${alt}) ${level === 'flight' ? 'corridor overlaps the flight area' : 'corridor overlaps the buffer only'}`,
      detail: [
        `Corridor${leg}: ${fmtWidth(c.leftNm)} NM left / ${fmtWidth(c.rightNm)} NM right of centerline${
          c.widthAssumed ? ' (width for this leg not stated in the FAA file; using the route\'s widest or ' + MTR_DEFAULT_WIDTH_NM + ' NM, confirm in AP/1B)' : ''
        }.`,
        c.altText ? `Published altitude: ${c.altText} (hundreds of feet).` : '',
        c.timeOfUse ? `Time of use: ${c.timeOfUse}.` : '',
        contacts.length ? `${sched.length ? 'Scheduling' : 'Contact'}: ${contacts.join('; ')}.` : '',
        'Contact the scheduling agency in advance to coordinate and deconflict. Approval is not required for MTRs; if there is no response, use extreme caution (COA G.1). ' +
          'If you can\'t reach them, email 9-AJV-115-UASOrganization@faa.gov with the route (COA G.2).',
      ]
        .filter(Boolean)
        .join(' '),
      link: { href: 'https://www.daip.jcs.mil/pdf/ap1b.pdf', label: 'AP/1B route and scheduling info' },
      shape: turf.featureCollection(c.pieces),
    };
  });
  if (hits.size) {
    findings.push({
      status: 'clear',
      text: 'Military crews are told to watch for fire aircraft and stay 5 NM from fires (DoD AP/1; Southeast fire season Mar to May and Sep to Nov). Treat that as background only.',
      detail: 'They may not know about a small fire or a drone. Your call to the scheduling agency, or a TFR, is what deconflicts the route. Dispatch can also ask the ARTCC or FSS whether the route is hot (NWCG PMS 520).',
    });
  }
  if (!hits.size && nearest) {
    findings.push({ status: 'clear', text: `Nearest MTR corridor: ${nearest.ident}, about ${fmtNm(nearest.m)} from the area center.` });
  }
  return {
    ...base,
    corridors,
    status: hits.size ? 'caution' : 'clear',
    summary: hits.size
      ? `${hits.size} MTR corridor${hits.size === 1 ? ' crosses' : 's cross'} the buffered area. Coordinate with the scheduling agency.`
      : 'No MTR corridors cross the buffered area.',
    findings,
    dataNote: 'IR, VR and SR routes from the FAA NASR 28-day route file, drawn at their published widths. Where two widths overlap, the wider one is used.',
  };
}
