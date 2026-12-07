import * as turf from '@turf/turf';
import type { CheckContext, CheckResult, Finding } from './types';
import type { TfrSnapshot } from '../data/tfr';
import { notamId, tfrDetailUrl } from '../data/tfr';
import { areaToAreaM, hitLevel, props, str } from './util';
import { fmtNm, nmToM } from '../geo/units';

const NEARBY_NM = 10;
/** The list refreshes about every 15 minutes; GitHub's scheduler can run late. */
const AGING_MIN = 60;
const STALE_MIN = 180;

export function ageText(min: number): string {
  if (!Number.isFinite(min)) return 'at an unknown time';
  if (min < 1) return 'just now';
  if (min < 90) return `${Math.round(min)} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}

const LEGAL_TEXT: Record<string, string> = {
  HAZARDS: '91.137 hazard TFR (wildfire, disaster or hazard area)',
  SECURITY: 'Security TFR (99.7)',
  VIP: 'VIP TFR (91.141)',
  SPECIAL: 'Special TFR',
  'SPACE OPERATIONS': 'Space operations TFR (91.143)',
  AIRSHOW: 'Air show TFR (91.145)',
  'UAS PUBLIC GATHERING': 'UAS public gathering TFR (99.7)',
};

/** A6: active and scheduled TFRs, including wildfire (91.137) TFRs. */
export function checkTfr(ctx: CheckContext, snap: TfrSnapshot): CheckResult {
  const base = { id: 'tfr', title: 'Temporary flight restrictions', rules: ['COA-auth', 'CoW-23', 'POL-V1m', 'CFR-91.137'] };
  if (snap.source === 'unavailable') {
    return {
      ...base,
      status: 'unknown',
      summary: 'Could not load the TFR list. Check tfr.faa.gov before flying.',
      findings: [{ status: 'unknown', text: snap.error ?? 'No connection', link: { href: 'https://tfr.faa.gov/tfr3/', label: 'Open tfr.faa.gov' } }],
    };
  }
  const findings: Finding[] = [];
  let inside = false;
  for (const f of snap.features) {
    const lvl = hitLevel(f, ctx);
    const p = props(f);
    const legal = str(p.LEGAL).toUpperCase();
    const kind = LEGAL_TEXT[legal] ?? (legal ? `${legal} TFR` : 'TFR');
    const id = notamId(p.NOTAM_KEY);
    const title = str(p.TITLE);
    const link = { href: tfrDetailUrl(p.NOTAM_KEY), label: `NOTAM ${id} details and point of contact` };
    if (lvl) {
      inside = true;
      findings.push({
        status: 'stop',
        text: `${kind} ${id} ${lvl === 'flight' ? 'covers the flight area' : 'covers part of the buffer'}`,
        detail:
          `${title}. The COA does not authorize flight in a TFR without pre-approval. ` +
          (legal === 'HAZARDS'
            ? 'For a wildfire TFR, get approval from the agency managing the incident (the point of contact in the NOTAM, usually the incident Air Ops or dispatch) and coordinate on the air-to-ground frequency. '
            : 'Get approval from the TFR point of contact or an SGI waiver (SOSC 202-267-8276). ') +
          'With TFR approval a NOTAM is not required but is highly recommended (POL V.1.m.i). Check altitudes and times in the NOTAM text.',
        link,
        shape: f,
      });
      continue;
    }
    try {
      const bb = turf.bbox(f);
      const [cx, cy] = ctx.center;
      if (bb[2] < cx - 1 || bb[0] > cx + 1 || bb[3] < cy - 1 || bb[1] > cy + 1) continue;
      const d = areaToAreaM(f, ctx.buffered);
      if (d <= nmToM(NEARBY_NM)) {
        findings.push({ status: 'caution', text: `${kind} ${id} is ${fmtNm(d)} away`, detail: title, link, shape: f });
      }
    } catch {
      /* skip malformed */
    }
  }

  const ageMin = snap.fetchedAt ? Math.max(0, (ctx.now.getTime() - new Date(snap.fetchedAt).getTime()) / 60000) : Infinity;
  const stale = ageMin > STALE_MIN;
  const aging = ageMin > AGING_MIN;
  const from = snap.source === 'saved copy' ? "this device's saved TFR list" : 'the TFR list';
  findings.push({
    status: stale ? 'unknown' : aging ? 'caution' : 'clear',
    text: stale
      ? `Using ${from}, pulled from the FAA ${ageText(ageMin)}. That is too old to rely on; check tfr.faa.gov.`
      : aging
        ? `Using ${from}, pulled from the FAA ${ageText(ageMin)}. It normally refreshes every 15 minutes; confirm on tfr.faa.gov.`
        : `TFR list pulled from the FAA ${ageText(ageMin)}. Fire TFRs can appear at any time; re-check tfr.faa.gov right before launch.`,
    detail: snap.error ? `Last refresh problem: ${snap.error}` : undefined,
    link: { href: 'https://tfr.faa.gov/tfr3/', label: 'Open tfr.faa.gov' },
  });
  const status = inside ? 'stop' : stale ? 'unknown' : findings.some((f) => f.status === 'caution') ? 'caution' : 'clear';
  return {
    ...base,
    status,
    summary: inside
      ? 'A TFR covers the area. Pre-approval required.'
      : stale
        ? `The TFR list was pulled ${ageText(ageMin)}. Check tfr.faa.gov before flying.`
        : findings.some((f) => f.text.includes(' away'))
          ? `No TFR over the area; ${findings.filter((f) => f.text.includes(' away')).length} within ${NEARBY_NM} NM.`
          : `No TFR within ${NEARBY_NM} NM.`,
    findings,
    dataNote: `${snap.features.length} TFR areas nationwide from the FAA TFR site (tfr.faa.gov), refreshed about every 15 minutes. Fire TFRs can be issued quickly; re-check right before launch (CoW 23).`,
  };
}
