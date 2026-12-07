import type { Feature } from 'geojson';
import type { CheckContext, CheckResult, Finding } from './types';
import { floorCeiling, hitLevel, levelText, props, str } from './util';

/**
 * Controlled airspace that reaches the planned altitude. Feeds the
 * authorization check: 'B', 'C', 'D', 'E-surface', or 'E' (a Class E floor at
 * or below the planned altitude that is not a surface area).
 */
export interface ClassFacts {
  /** Classes reached inside the drawn area. Empty means Class G. */
  flight: string[];
  /** Classes reached only by the buffer. */
  buffer: string[];
}

/** A2: airspace class at the area; anything other than Class G is flagged. */
export function checkClassAirspace(ctx: CheckContext, features: Feature[] | null): CheckResult & { facts: ClassFacts | null } {
  const base = {
    id: 'class',
    title: 'Airspace class',
    rules: ['COA-cover', 'COA-B4', 'CoW-ops', 'CoW-10b', 'CoW-11', 'CoW-30'],
  };
  if (!features) {
    return { ...base, facts: null, status: 'unknown', summary: 'Could not load class airspace. Check a sectional or the UASFM before flying.', findings: [] };
  }
  const findings: Finding[] = [];
  const facts: ClassFacts = { flight: [], buffer: [] };
  let reachedFlight = false;
  let reachedBuffer = false;
  const above: string[] = [];

  for (const f of features) {
    const lvl = hitLevel(f, ctx);
    if (!lvl) continue;
    const p = props(f);
    const cls = str(p.CLASS).toUpperCase() || str(p.LOCAL_TYPE).replace(/^CLASS_?/i, '');
    const local = str(p.LOCAL_TYPE).toUpperCase();
    const { floor, ceiling } = floorCeiling(p, ctx.groundFt);
    const name = str(p.NAME) || `Class ${cls}`;
    const isSurfaceE = cls.startsWith('E') && (floor.agl <= 0 || /E2|SURFACE/.test(local));
    const label = isSurfaceE ? 'Class E surface area' : `Class ${cls}`;
    const reaches = floor.agl <= ctx.altitudeFt && ceiling.agl >= 0;
    const range = `${floor.label} to ${ceiling.label}`;
    if (reaches) {
      const key = isSurfaceE ? 'E-surface' : cls.charAt(0) || '?';
      const into = lvl === 'flight' ? facts.flight : facts.buffer;
      if (!into.includes(key)) into.push(key);
      if (lvl === 'flight') reachedFlight = true;
      else reachedBuffer = true;
      findings.push({
        status: lvl === 'flight' ? 'stop' : 'caution',
        text: `${label}: ${name} (${range}) ${levelText(lvl)}`,
        detail:
          (floor.uncertain ? 'Floor could not be read from the data, treated as the surface. ' : '') +
          (lvl === 'flight'
            ? 'The COA covers Class G only. Options: fly under the CoW at or below the UASFM ceiling, use Part 107 with LAANC, or apply for an ATO COA in CAPS.'
            : 'Only the contingency and ground-risk buffer reaches it. Keep the aircraft geofenced inside the drawn area or move the area.'),
        shape: f,
      });
    } else {
      above.push(`${label} ${name} begins at ${floor.label}`);
    }
  }

  if (above.length) {
    findings.push({ status: 'clear', text: `Overhead, above your planned ${ctx.altitudeFt} ft AGL: ${above.join('; ')}.` });
  }

  const status = reachedFlight ? 'stop' : reachedBuffer ? 'caution' : 'clear';
  const summary = reachedFlight
    ? 'Controlled airspace at your planned altitude. Not covered by the COA (Class G only).'
    : reachedBuffer
      ? 'Class G in the flight area, but the buffer reaches controlled airspace.'
      : `Class G from the surface to at least ${ctx.altitudeFt} ft AGL.`;
  return {
    ...base,
    facts,
    status,
    summary,
    findings,
    dataNote: ctx.groundAssumed
      ? 'Ground elevation unavailable; assumed 345 ft MSL (highest in Florida) when converting MSL floors.'
      : `MSL floors converted with ground elevation ${Math.round(ctx.groundFt)} ft MSL (USGS).`,
  };
}

/** A3: UAS Facility Map grid ceilings in B, C, D and E-surface areas. */
export function checkUasfm(
  ctx: CheckContext,
  features: Feature[] | null,
  classStatus: CheckResult['status'],
): CheckResult & { minCeilingFt: number | null | undefined } {
  const base = { id: 'uasfm', title: 'UAS Facility Map ceilings', rules: ['CoW-10b', 'CoW-11', 'CoW-23', 'CoW-30'] };
  if (!features) {
    return { ...base, minCeilingFt: undefined, status: 'unknown', summary: 'Could not load the UAS Facility Map. Review it at udds-faa.opendata.arcgis.com before flying (CoW 23).', findings: [] };
  }
  const cells = features.filter((f) => hitLevel(f, ctx) !== null);
  if (cells.length === 0) {
    return { ...base, minCeilingFt: null, status: 'clear', summary: 'No UASFM grid cells here (outside B, C, D and E-surface areas).', findings: [] };
  }
  const ceilings = cells.map((f) => Number(props(f).CEILING)).filter(Number.isFinite);
  const low = Math.min(...ceilings);
  const high = Math.max(...ceilings);
  const eff = str(props(cells[0]).MAP_EFF);
  const apt = str(props(cells[0]).APT1_NAME) || str(props(cells[0]).APT1_FAAID);
  const findings: Finding[] = [];
  let status: CheckResult['status'] = classStatus === 'stop' ? 'caution' : 'clear';
  if (low === 0) {
    status = 'stop';
    findings.push({
      status: 'stop',
      text: 'Part of the area has a 0 ft UASFM ceiling.',
      detail: 'The CoW gives no altitude in 0 ft cells. An ATO COA (CAPS) or further coordination is needed (CoW 30).',
      shape: cells.find((f) => Number(props(f).CEILING) === 0),
    });
  } else if (low < ctx.altitudeFt) {
    status = 'caution';
    findings.push({
      status: 'caution',
      text: `Under the CoW, cap altitude at ${low} ft AGL (lowest grid ceiling).`,
      detail: `Your planned ${ctx.altitudeFt} ft is above the ${low} ft ceiling. BVLOS is also limited to 200 ft AGL (CoW 11).`,
      shape: cells.find((f) => Number(props(f).CEILING) === low),
    });
  }
  return {
    ...base,
    minCeilingFt: ceilings.length ? low : undefined,
    status,
    summary: `${cells.length} grid cell${cells.length === 1 ? '' : 's'}, ceilings ${low === high ? `${low}` : `${low} to ${high}`} ft AGL${apt ? ` (${apt})` : ''}.`,
    findings,
    dataNote: eff ? `UASFM map effective ${eff}.` : undefined,
  };
}
