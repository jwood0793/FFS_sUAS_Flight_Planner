import type { LonLat } from './shapes';

export type CoordFormat = 'DD' | 'DDM' | 'DMS';

export interface ParsedCoord {
  at: LonLat;
  format: CoordFormat;
  /** True when the longitude had no sign or E/W letter and was taken as West. */
  assumedWest: boolean;
}

export type ParseResult = ({ ok: true } & ParsedCoord) | { ok: false; error: string };

interface Group {
  nums: string[];
  sign: 1 | -1;
  hemi: 'N' | 'S' | 'E' | 'W' | null;
}

const FORMATS: CoordFormat[] = ['DD', 'DDM', 'DMS'];

/**
 * Reads a latitude/longitude typed by a pilot. Accepts decimal degrees
 * (29.6516, -82.3248), degrees and decimal minutes (29 39.096 N 82 19.488 W,
 * N29°39.096' W082°19.488', 29-39.096N 082-19.488W) and degrees, minutes and
 * seconds (29°39'05.8"N 82°19'29.3"W). Latitude comes first unless N/S/E/W
 * letters say otherwise. A longitude with no sign and no E/W is taken as West,
 * since every FFS flight is in the western hemisphere.
 */
export function parseCoordinates(input: string): ParseResult {
  const fail = (error: string): ParseResult => ({ ok: false, error });
  let s = input.trim().toUpperCase();
  if (!s) return fail('Type a latitude and longitude.');
  s = s
    .replace(/[°º˚]/g, ' ')
    .replace(/''/g, ' ')
    .replace(/[′'’‘`´″"“”]/g, ' ')
    .replace(/\bDEG\b/g, ' ')
    // "29-39.096N": a hyphen between digits separates degrees and minutes.
    .replace(/(\d)\s*-\s*(?=\d)/g, '$1 ');

  const tokens = s.match(/[NSEW]|[-+]?\d+(?:\.\d+)?|\.\d+|[,;/]|\S/g) ?? [];
  const bad = tokens.find((t) => !/^([NSEW]|[-+]?\d*\.?\d+|[,;/])$/.test(t));
  if (bad) return fail(`Didn't understand "${bad}". Use numbers and N, S, E or W.`);

  const hasLetters = tokens.some((t) => /^[NSEW]$/.test(t));
  const prefix = hasLetters && /^[NSEW]$/.test(tokens[0] ?? '');
  const groups: Group[] = [];
  let cur: Group = { nums: [], sign: 1, hemi: null };
  const close = () => {
    if (cur.nums.length || cur.hemi) groups.push(cur);
    cur = { nums: [], sign: 1, hemi: null };
  };
  for (const t of tokens) {
    if (/^[,;/]$/.test(t)) {
      close();
    } else if (/^[NSEW]$/.test(t)) {
      if (prefix) {
        close();
        cur.hemi = t as Group['hemi'];
      } else {
        cur.hemi = t as Group['hemi'];
        close();
      }
    } else {
      // Without letters or a comma, a minus sign starts the longitude: "29.65 -82.32".
      if (cur.nums.length && t.startsWith('-') && !hasLetters) close();
      if (!cur.nums.length && t.startsWith('-')) cur.sign = -1;
      else if (t.startsWith('-')) return fail('A minus sign can only go in front of the degrees.');
      cur.nums.push(t.replace(/^[-+]/, ''));
    }
  }
  close();

  // No letters and no comma: split the numbers evenly between the two halves.
  if (groups.length === 1 && !hasLetters) {
    const g = groups[0];
    if (g.nums.length % 2 !== 0 || g.nums.length > 6) {
      return fail('Put a comma between latitude and longitude, or add N/S and E/W.');
    }
    const half = g.nums.length / 2;
    groups.splice(0, 1, { nums: g.nums.slice(0, half), sign: g.sign, hemi: null }, { nums: g.nums.slice(half), sign: 1, hemi: null });
  }
  if (groups.length !== 2) return fail('Enter one latitude and one longitude.');

  const values: number[] = [];
  let format: CoordFormat | null = null;
  for (const g of groups) {
    if (!g.nums.length) return fail('A coordinate is missing its numbers.');
    if (g.nums.length > 3) return fail('Too many numbers in one coordinate.');
    const n = g.nums.map(Number);
    if (n.some((v) => !Number.isFinite(v))) return fail('A number could not be read.');
    if (g.nums.slice(0, -1).some((v) => v.includes('.'))) {
      return fail('Only the last number of a coordinate can have a decimal.');
    }
    if (n.length >= 2 && n[1] >= 60) return fail('Minutes must be less than 60.');
    if (n.length === 3 && n[2] >= 60) return fail('Seconds must be less than 60.');
    const f = FORMATS[n.length - 1];
    if (format && format !== f) return fail('Use the same format for latitude and longitude.');
    format = f;
    const deg = n[0] + (n[1] ?? 0) / 60 + (n[2] ?? 0) / 3600;
    const hemiSign = g.hemi === 'S' || g.hemi === 'W' ? -1 : 1;
    if (g.sign === -1 && g.hemi) return fail('Use a minus sign or a letter, not both.');
    values.push(deg * g.sign * hemiSign);
  }

  const isLat = (g: Group) => g.hemi === 'N' || g.hemi === 'S';
  const isLon = (g: Group) => g.hemi === 'E' || g.hemi === 'W';
  let [a, b] = groups;
  let [va, vb] = values;
  if (isLon(a) || isLat(b)) {
    [a, b] = [b, a];
    [va, vb] = [vb, va];
  }
  if (isLat(a) && isLat(b)) return fail('Both coordinates are marked N/S.');
  if (isLon(a) && isLon(b)) return fail('Both coordinates are marked E/W.');

  let lat = va;
  let lon = vb;
  let assumedWest = false;
  if (!b.hemi && b.sign === 1 && lon > 0) {
    lon = -lon;
    assumedWest = true;
  }
  if (Math.abs(lat) > 90) return fail('Latitude must be between 90 S and 90 N. Is the order latitude, longitude?');
  if (Math.abs(lon) > 180) return fail('Longitude must be between 180 W and 180 E.');
  return { ok: true, at: [lon, lat], format: format!, assumedWest };
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');

/** Degrees and decimal minutes, e.g. 29° 39.096' N, 082° 19.488' W. */
export function formatDDM([lon, lat]: LonLat): string {
  const part = (v: number, w: number, pos: string, neg: string) => {
    const abs = Math.abs(v);
    let d = Math.floor(abs);
    let m = Math.round((abs - d) * 60 * 1000) / 1000;
    if (m >= 60) {
      d += 1;
      m = 0;
    }
    const [mi, mf] = m.toFixed(3).split('.');
    return `${pad(d, w)}° ${pad(Number(mi), 2)}.${mf}' ${v < 0 ? neg : pos}`;
  };
  return `${part(lat, 2, 'N', 'S')}, ${part(lon, 3, 'E', 'W')}`;
}

/** Decimal degrees, e.g. 29.65160, -82.32480. */
export function formatDD([lon, lat]: LonLat): string {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}
