import type { Feature } from 'geojson';
import type { CheckContext, CheckResult, Finding, Status } from './types';
import { worst } from './types';
import { floorCeiling, hitLevel, levelText, props, str } from './util';

const TYPE_NAMES: Record<string, string> = {
  R: 'Restricted area',
  P: 'Prohibited area',
  W: 'Warning area',
  A: 'Alert area',
  MOA: 'Military operations area',
  M: 'Military operations area',
  NSA: 'National security area',
  D: 'Danger area',
};

/** Regulatory SUA (14 CFR part 73): restricted and prohibited areas. */
export function isRegulatory(typeCode: string): boolean {
  return typeCode === 'R' || typeCode === 'P';
}

/** A10: special use airspace in or near the area. */
export function checkSua(ctx: CheckContext, features: Feature[] | null): CheckResult {
  const base = { id: 'sua', title: 'Special use airspace', rules: ['COA-G1', 'COA-G2', 'COA-auth', 'CoW-24', 'CoW-28', 'POL-I3f'] };
  if (!features) {
    return { ...base, status: 'unknown', summary: 'Could not load special use airspace. Check the sectional before flying.', findings: [] };
  }
  const findings: Finding[] = [];
  for (const f of features) {
    const lvl = hitLevel(f, ctx);
    if (!lvl) continue;
    const p = props(f);
    const code = str(p.TYPE_CODE).toUpperCase();
    const typeName = TYPE_NAMES[code] ?? (code || 'SUA');
    const name = str(p.NAME);
    const { floor, ceiling } = floorCeiling(p, ctx.groundFt);
    const reaches = floor.agl <= ctx.altitudeFt;
    const times = str(p.TIMESOFUSE);
    const agency = str(p.CONT_AGENT);
    const comm = str(p.COMM_NAME);
    const regulatory = isRegulatory(code);
    let status: Status;
    let advice: string;
    if (regulatory && reaches) {
      status = lvl === 'flight' ? 'stop' : 'caution';
      advice =
        'Regulatory SUA. Permission from the using or controlling agency is required before flight (COA G.1, CoW 24). Scheduling agencies are in AP/1B and JO 7400.10.';
    } else if (regulatory) {
      status = 'caution';
      advice = `Floor is ${floor.label}, above your planned altitude. Stay below it and confirm with the controlling agency.`;
    } else {
      status = 'caution';
      advice =
        code === 'MOA' || code === 'M'
          ? `Non-regulatory. Contact the scheduling agency to coordinate; approval is not required (COA G.1).${floor.agl < 500 ? ' MOA below 500 ft AGL: list it on the CoW 1-mile hazard checklist (CoW 28).' : ''}`
          : 'Non-regulatory. Contact the scheduling agency to coordinate; approval is not required (COA G.1).';
    }
    const extra = [times && `Times: ${times}`, agency && `Controlling agency: ${agency}`, comm && `Contact: ${comm}`].filter(Boolean).join('. ');
    findings.push({
      status,
      text: `${typeName} ${name} (${floor.label} to ${ceiling.label}) ${levelText(lvl)}`,
      detail: `${advice}${extra ? ` ${extra}.` : ''}`,
      link: { href: 'https://www.daip.jcs.mil/pdf/ap1b.pdf', label: 'AP/1B scheduling agencies' },
      shape: f,
    });
  }
  const status = findings.length ? worst(findings.map((f) => f.status)) : 'clear';
  return {
    ...base,
    status,
    summary: findings.length
      ? `${findings.length} special use airspace area${findings.length === 1 ? '' : 's'} touch the buffered area.`
      : 'No special use airspace in the buffered area.',
    findings,
  };
}
