// Census 2020 block population -> a Florida population density grid.
//
// Input: the DBF table of the Census TIGER/Line 2020 tabulation block file for
// Florida (tl_2020_12_tabblock20.dbf). Each block has POP20 (2020 residents),
// ALAND20 (land area, m²) and an interior point (INTPTLAT20, INTPTLON20).
// Block outlines are not read: each block's people are spread evenly over a
// square of the block's land area centred on its interior point, then summed
// into a regular lat/lon grid. That keeps a big rural block from piling all of
// its people into one cell, without parsing 400,000 polygons.
//
// Output (population.dat): "FFSPOP1\n", one line of JSON header, then the
// gzip-compressed grid, one byte per cell, row 0 at the south edge.
// Byte 0 = under 0.05 people/km²; byte c > 0 = 0.05 × 10^((c-1)/32) people/km²
// (about 7% steps). The app decodes it in src/data/population.ts.

import { gzipSync, gunzipSync } from 'node:zlib';

export const POP_MAGIC = 'FFSPOP1\n';
/** Grid over Florida: [west, south, east, north], cell size in degrees (about 220 m north-south, 190 to 200 m east-west; SORA 2.5 guidance suggests about 200 m cells for low flights). */
export const POP_GRID = { west: -87.7, south: 24.4, east: -79.9, north: 31.05, cellDeg: 0.002 };
export const POP_VERSION = 'census2020-tabblock20-grid0.002-v1';
const M_PER_DEG = 111320;
const MIN_DENSITY = 0.05;
const STEPS_PER_DECADE = 32;

export function densityToCode(d) {
  if (!(d >= MIN_DENSITY)) return 0;
  return Math.min(255, 1 + Math.round(STEPS_PER_DECADE * Math.log10(d / MIN_DENSITY)));
}

export function codeToDensity(c) {
  return c === 0 ? 0 : MIN_DENSITY * 10 ** ((c - 1) / STEPS_PER_DECADE);
}

/** Read a dBASE III table (the .dbf of a shapefile). Returns the field list and a row reader. */
export function parseDbf(buf, wanted) {
  const n = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recLen = buf.readUInt16LE(10);
  const fields = [];
  let off = 1;
  for (let p = 32; p < headerLen - 1 && buf[p] !== 0x0d; p += 32) {
    const name = buf.toString('latin1', p, p + 11).replace(/\0.*$/s, '').trim();
    const len = buf[p + 16];
    fields.push({ name, type: String.fromCharCode(buf[p + 11]), len, off });
    off += len;
  }
  const pick = fields.filter((f) => !wanted || wanted.includes(f.name));
  const missing = (wanted ?? []).filter((w) => !fields.some((f) => f.name === w));
  if (missing.length) throw new Error(`DBF is missing field(s): ${missing.join(', ')}`);
  function* rows() {
    for (let i = 0; i < n; i++) {
      const base = headerLen + i * recLen;
      if (base + recLen > buf.length) break;
      if (buf[base] === 0x2a) continue; // deleted
      const row = {};
      for (const f of pick) row[f.name] = buf.toString('latin1', base + f.off, base + f.off + f.len).trim();
      yield row;
    }
  }
  return { count: n, fields: fields.map((f) => f.name), rows };
}

/** Blocks as { lat, lon, pop, landM2 } from the TIGER tabblock20 DBF. */
export function* tigerBlocks(dbfBuf) {
  const t = parseDbf(dbfBuf, ['POP20', 'ALAND20', 'INTPTLAT20', 'INTPTLON20']);
  for (const r of t.rows()) {
    const pop = Number(r.POP20);
    if (!(pop > 0)) continue;
    yield { lat: Number(r.INTPTLAT20), lon: Number(r.INTPTLON20), pop, landM2: Number(r.ALAND20) || 0 };
  }
}

export function gridShape(g = POP_GRID) {
  return { cols: Math.round((g.east - g.west) / g.cellDeg), rows: Math.round((g.north - g.south) / g.cellDeg) };
}

/** Cell area in km² for a row (cells shrink east-west going north). */
export function cellAreaKm2(row, g = POP_GRID) {
  const lat = g.south + (row + 0.5) * g.cellDeg;
  const side = (g.cellDeg * M_PER_DEG) / 1000;
  return side * side * Math.cos((lat * Math.PI) / 180);
}

/** Spread each block's people over a square of its land area and sum into the grid. Returns people per cell. */
export function gridPeople(blocks, g = POP_GRID) {
  const { cols, rows } = gridShape(g);
  const people = new Float64Array(cols * rows);
  let total = 0;
  let placed = 0;
  for (const b of blocks) {
    total += b.pop;
    const side = Math.sqrt(Math.max(b.landM2, 10000)); // at least 100 m square
    const hLat = side / 2 / M_PER_DEG;
    const hLon = side / 2 / (M_PER_DEG * Math.cos((b.lat * Math.PI) / 180));
    const x0 = (b.lon - hLon - g.west) / g.cellDeg, x1 = (b.lon + hLon - g.west) / g.cellDeg;
    const y0 = (b.lat - hLat - g.south) / g.cellDeg, y1 = (b.lat + hLat - g.south) / g.cellDeg;
    if (x1 <= 0 || y1 <= 0 || x0 >= cols || y0 >= rows) continue;
    const span = (x1 - x0) * (y1 - y0);
    for (let j = Math.max(0, Math.floor(y0)); j < Math.min(rows, Math.ceil(y1)); j++) {
      const oy = Math.min(y1, j + 1) - Math.max(y0, j);
      for (let i = Math.max(0, Math.floor(x0)); i < Math.min(cols, Math.ceil(x1)); i++) {
        const ox = Math.min(x1, i + 1) - Math.max(x0, i);
        const p = (b.pop * ox * oy) / span;
        people[j * cols + i] += p;
        placed += p;
      }
    }
  }
  return { people, cols, rows, total, placed };
}

/** People per cell -> one density code per cell. */
export function encodeGrid(people, g = POP_GRID) {
  const { cols, rows } = gridShape(g);
  const codes = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    const a = cellAreaKm2(j, g);
    for (let i = 0; i < cols; i++) codes[j * cols + i] = densityToCode(people[j * cols + i] / a);
  }
  return codes;
}

export function writePopFile(header, codes) {
  return Buffer.concat([Buffer.from(POP_MAGIC + JSON.stringify(header) + '\n', 'utf8'), gzipSync(codes, { level: 9 })]);
}

/** Header only, or header plus codes. */
export function readPopFile(buf, withCodes = false) {
  if (buf.toString('utf8', 0, POP_MAGIC.length) !== POP_MAGIC) throw new Error('not a population grid file');
  const nl = buf.indexOf(0x0a, POP_MAGIC.length);
  const header = JSON.parse(buf.toString('utf8', POP_MAGIC.length, nl));
  return withCodes ? { header, codes: new Uint8Array(gunzipSync(buf.subarray(nl + 1))) } : { header };
}

/** Build the file from TIGER blocks. */
export function buildPopulation(blocks, meta = {}) {
  const g = POP_GRID;
  const { people, cols, rows, total, placed } = gridPeople(blocks, g);
  const codes = encodeGrid(people, g);
  const header = {
    version: POP_VERSION,
    source: 'US Census Bureau, 2020 Census, TIGER/Line 2020 tabulation blocks (POP20)',
    vintage: '2020',
    west: g.west,
    south: g.south,
    cellDeg: g.cellDeg,
    cols,
    rows,
    people: Math.round(total),
    inGrid: Math.round(placed),
    builtAt: new Date().toISOString(),
    ...meta,
  };
  return { header, codes, file: writePopFile(header, codes) };
}
