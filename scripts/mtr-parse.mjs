// Turn the FAA NASR 28-day MTR CSV files into GeoJSON corridor centerlines.
//
// Files used (from https://nfdc.faa.gov/webContent/28DaySub/extra/<DD_Mon_YYYY>_CSV.zip):
//   MTR_BASE.csv  route type, id, ARTCC, time of use
//   MTR_PT.csv    route points in order, NEXT_ROUTE_PT_ID, SEGMENT_TEXT (altitudes)
//   MTR_WDTH.csv  free-text corridor widths, split across numbered rows
//   MTR_AGY.csv   originating and scheduling agencies with phone numbers and hours
//
// Every guess leans wide: when widths overlap the larger one wins, and a leg
// whose width can't be read gets the route's widest published width.

export const DEFAULT_WIDTH_NM = 5;

/** Parse CSV text (quoted fields, embedded commas and quotes) into row objects keyed by header. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  if (!header) return [];
  const keys = header.map((h) => h.trim().replace(/^﻿/, ''));
  return body.map((r) => Object.fromEntries(keys.map((k, j) => [k, (r[j] ?? '').trim()])));
}

const ID = '([A-Z]{1,3}\\d{0,2})';
const RANGE = new RegExp(`(?<![A-Z0-9])${ID}(?:\\s+TO\\s+|\\s*-\\s*)(?:PT\\.?\\s+|POINT\\s+)?${ID}(?![A-Z0-9-])`);

/**
 * Read one route's width text into clauses: { left, right, from, to } with
 * from/to as route point ids, or null for the whole route.
 */
export function parseWidthText(text) {
  const clean = text.toUpperCase().replace(/\s+/g, ' ').trim();
  // New width statements start after ';' or after ',' / '.' followed by a number.
  const clauses = clean.split(/;|[,.]\s+(?=\d+(?:\.\d+)?\s*NM)/);
  const out = [];
  for (const raw of clauses) {
    const clause = raw.trim();
    if (!/NM/.test(clause)) continue;
    const at = clause.indexOf('CENTERLINE');
    const pre = at >= 0 ? clause.slice(0, at) : clause;
    const post = at >= 0 ? clause.slice(at + 'CENTERLINE'.length) : clause;
    let left = 0;
    let right = 0;
    const re = /(\d+(?:\.\d+)?)\s*NM\b(?:\s*(BEYOND|PRIOR|PAST|AFTER|BEFORE|SHORT)\b)?\s*(EITHER|LEFT\/RIGHT|LEFT|RIGHT|NORTH|SOUTH|EAST|WEST|[NSEW](?![A-Z]))?/g;
    for (const m of pre.matchAll(re)) {
      if (m[2]) continue; // a distance along the route, not a width
      const n = Number(m[1]);
      if (!Number.isFinite(n) || n <= 0 || n > 60) continue;
      const side = m[3] ?? '';
      if (side === 'LEFT') left = Math.max(left, n);
      else if (side === 'RIGHT') right = Math.max(right, n);
      else {
        // Either side, both, or a compass side we can't orient: apply to both.
        left = Math.max(left, n);
        right = Math.max(right, n);
      }
    }
    if (!left && !right) continue;
    // One side given only ("3 NM RIGHT ... AND 1 NM LEFT" split oddly): mirror the other.
    if (!left) left = right;
    if (!right) right = left;
    const r = /ENTIRE/.test(post) ? null : post.match(RANGE);
    out.push({ left, right, from: r ? r[1] : null, to: r ? r[2] : null });
  }
  return out;
}

const ALT = '(SFC|FL\\s?\\d{2,3}|\\d{1,3}\\s*(?:AGL|MSL)?)';
const ALT_RE = new RegExp(`^(?:CROSS(?:\\s+AT)?\\s+)?${ALT}(?:\\s*(?:B|-|TO)\\s*${ALT})?`);

function altValue(tok) {
  const t = tok.replace(/\s+/g, ' ').trim();
  if (t === 'SFC') return { val: 'SFC', uom: 'FT', code: 'SFC' };
  const fl = t.match(/^FL ?(\d+)/);
  if (fl) return { val: fl[1], uom: 'FL', code: 'STD' };
  const m = t.match(/^(\d+)\s*(AGL|MSL)?$/);
  if (!m || !m[2]) return null; // unitless: can't tell AGL from MSL
  return { val: String(Number(m[1]) * 100), uom: 'FT', code: m[2] };
}

/**
 * SEGMENT_TEXT gives altitudes in hundreds of feet for the leg starting at a
 * point, e.g. "(1) 10 AGL B 15 AGL TO" = 1,000 AGL to 1,500 AGL. Returns
 * ArcGIS-style LOWER_/UPPER_ fields; anything unreadable is left blank so the
 * app treats the floor as the surface.
 */
export function parseSegmentAltitude(text) {
  const t = String(text ?? '').toUpperCase().replace(/^\s*\(1\)\s*/, '').trim();
  const out = { LOWER_VAL: '', LOWER_UOM: '', LOWER_CODE: '', UPPER_VAL: '', UPPER_UOM: '', UPPER_CODE: '' };
  const m = t.match(ALT_RE);
  if (!m) return out;
  const a = altValue(m[1]);
  const b = m[2] ? altValue(m[2]) : null;
  if (m[2]) {
    if (a) Object.assign(out, { LOWER_VAL: a.val, LOWER_UOM: a.uom, LOWER_CODE: a.code });
    if (b) Object.assign(out, { UPPER_VAL: b.val, UPPER_UOM: b.uom, UPPER_CODE: b.code });
  } else if (a) {
    // A single altitude ("60 MSL TO", "CROSS AT 60 MSL") is a top, not a floor.
    Object.assign(out, { UPPER_VAL: a.val, UPPER_UOM: a.uom, UPPER_CODE: a.code });
  }
  return out;
}

function coord(p) {
  let lat = Math.abs(Number(p.LAT_DECIMAL));
  let lon = Math.abs(Number(p.LONG_DECIMAL));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return null;
  if (p.LAT_HEMIS === 'S') lat = -lat;
  if (p.LONG_HEMIS !== 'E') lon = -lon;
  return [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5];
}

const routeKey = (r) => `${r.ROUTE_TYPE_CODE}${r.ROUTE_ID}`;

function groupBy(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = routeKey(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

const ROLE = { O: 'Originating', S: 'Scheduling' };

/**
 * Build the GeoJSON features. Inputs are the parsed CSV rows of each file.
 * One feature per run of legs that share width and altitudes.
 */
export function buildMtrFeatures({ base, points, widths, agencies }) {
  const ptsBy = groupBy(points);
  const wBy = groupBy(widths);
  const aBy = groupBy(agencies);
  const features = [];
  const stats = { routes: 0, legs: 0, legsAssumed: 0, routesNoWidth: [] };

  for (const b of base) {
    const ident = routeKey(b);
    const pts = (ptsBy.get(ident) ?? []).slice().sort((x, y) => Number(x.ROUTE_PT_SEQ) - Number(y.ROUTE_PT_SEQ));
    if (pts.length < 2) continue;
    stats.routes++;
    const order = new Map(pts.map((p, i) => [p.ROUTE_PT_ID, i]));
    const byId = new Map(pts.map((p) => [p.ROUTE_PT_ID, p]));

    const widthText = (wBy.get(ident) ?? [])
      .sort((x, y) => Number(x.WIDTH_SEQ_NO) - Number(y.WIDTH_SEQ_NO))
      .map((w) => w.WIDTH_TEXT)
      .join(' ');
    const clauses = parseWidthText(widthText);
    const maxL = Math.max(0, ...clauses.map((c) => c.left));
    const maxR = Math.max(0, ...clauses.map((c) => c.right));
    if (!clauses.length) stats.routesNoWidth.push(ident);

    const agencyList = (aBy.get(ident) ?? []).map((a) => ({
      role: ROLE[String(a.AGENCY_TYPE).charAt(0)] ?? a.AGENCY_TYPE,
      name: a.AGENCY_NAME,
      station: a.STATION,
      phone: a.COMMERCIAL_NO,
      dsn: a.DSN_NO,
      hours: a.HOURS,
    }));

    // Legs: each point to its NEXT_ROUTE_PT_ID (covers alternate entries/exits too).
    const legs = [];
    for (const p of pts) {
      const n = p.NEXT_ROUTE_PT_ID && byId.get(p.NEXT_ROUTE_PT_ID);
      const a = coord(p);
      const c = n && coord(n);
      if (!n || !a || !c) continue;
      const i = order.get(p.ROUTE_PT_ID);
      const j = order.get(n.ROUTE_PT_ID);
      let left = 0;
      let right = 0;
      for (const cl of clauses) {
        let applies = true;
        if (cl.from && cl.to && order.has(cl.from) && order.has(cl.to)) {
          const lo = Math.min(order.get(cl.from), order.get(cl.to));
          const hi = Math.max(order.get(cl.from), order.get(cl.to));
          applies = Math.min(i, j) >= lo && Math.max(i, j) <= hi;
        }
        if (applies) {
          left = Math.max(left, cl.left);
          right = Math.max(right, cl.right);
        }
      }
      const assumed = !left && !right;
      if (assumed) {
        left = maxL || DEFAULT_WIDTH_NM;
        right = maxR || DEFAULT_WIDTH_NM;
      }
      stats.legs++;
      if (assumed) stats.legsAssumed++;
      legs.push({
        from: p.ROUTE_PT_ID,
        to: n.ROUTE_PT_ID,
        coords: [a, c],
        left,
        right,
        assumed,
        alt: parseSegmentAltitude(p.SEGMENT_TEXT),
        altText: String(p.SEGMENT_TEXT ?? '').replace(/^\s*\(1\)\s*/, '').replace(/\s+TO$/, '').trim(),
      });
    }

    // Merge consecutive legs that share width and altitude into one line.
    let run = null;
    const flush = () => {
      if (!run) return;
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: run.coords },
        properties: {
          IDENT: ident,
          ROUTETYPE: b.ROUTE_TYPE_CODE,
          FROM_PT: run.from,
          TO_PT: run.to,
          WIDTHLEFT: run.left,
          WIDTHRIGHT: run.right,
          WIDTHASSUMED: run.assumed,
          ...run.alt,
          ALT_TEXT: run.altText,
          ARTCC: b.ARTCC,
          TIME_OF_USE: b.TIME_OF_USE,
          AGENCIES: agencyList,
        },
      });
      run = null;
    };
    for (const leg of legs) {
      const same =
        run &&
        run.to === leg.from &&
        run.left === leg.left &&
        run.right === leg.right &&
        run.assumed === leg.assumed &&
        run.altText === leg.altText;
      if (same) {
        run.coords.push(leg.coords[1]);
        run.to = leg.to;
      } else {
        flush();
        run = { ...leg, coords: [...leg.coords] };
      }
    }
    flush();
  }
  return { features, stats };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A known NASR effective date; cycles repeat every 28 days. */
export const NASR_BASE = Date.UTC(2026, 9, 29);
const DAY = 86400000;

/** The NASR cycle in effect at `now` (cycles start 0901Z on the effective date). */
export function nasrCycle(now = new Date()) {
  const t = now.getTime() - 9 * 3600000 - 60000;
  const n = Math.floor((t - NASR_BASE) / (28 * DAY));
  const start = new Date(NASR_BASE + n * 28 * DAY);
  const end = new Date(start.getTime() + 28 * DAY);
  const d = (x) => `${String(x.getUTCDate()).padStart(2, '0')} ${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
  return {
    id: start.toISOString().slice(0, 10),
    start,
    end,
    fileName: `${d(start).replace(/ /g, '_')}_CSV.zip`,
    effective: `0901Z ${d(start)} to 0901Z ${d(end)}`,
  };
}
