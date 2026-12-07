import { describe, expect, it } from 'vitest';
import {
  parseDbf, tigerBlocks, gridPeople, buildPopulation, readPopFile, densityToCode, codeToDensity as codeToDensityJob, POP_GRID, gridShape,
} from '../scripts/pop-parse.mjs';
import { codeToDensity, decodePopulation, type PopulationGrid } from '../src/data/population';
import { samplePopulation, populationReport, groundFromDensity, popBand, fmtPop, populationLine } from '../src/checks/population';
import { suggest, type RiskInput } from '../src/brief/risk';
import { flightGeography, grow, type LonLat } from '../src/geo/shapes';
import { PROVISIONS } from '../src/rules/provisions';

/** A minimal dBASE III file with the four TIGER fields the job reads. */
function dbf(rows: { pop: number; land: number; lat: number; lon: number }[], deleted: number[] = []): Buffer {
  const fields: [string, string, number][] = [['GEOID20', 'C', 15], ['POP20', 'N', 11], ['ALAND20', 'N', 14], ['INTPTLAT20', 'C', 11], ['INTPTLON20', 'C', 12]];
  const headerLen = 32 + fields.length * 32 + 1;
  const recLen = 1 + fields.reduce((a, f) => a + f[2], 0);
  const buf = Buffer.alloc(headerLen + rows.length * recLen + 1, 0x20);
  buf.fill(0, 0, headerLen);
  buf[0] = 3;
  buf.writeUInt32LE(rows.length, 4);
  buf.writeUInt16LE(headerLen, 8);
  buf.writeUInt16LE(recLen, 10);
  fields.forEach(([name, type, len], k) => {
    const p = 32 + k * 32;
    buf.write(name, p, 'latin1');
    buf.write(type, p + 11, 'latin1');
    buf[p + 16] = len;
  });
  buf[headerLen - 1] = 0x0d;
  rows.forEach((r, i) => {
    let p = headerLen + i * recLen;
    buf[p] = deleted.includes(i) ? 0x2a : 0x20;
    p++;
    const vals = [`12073${String(i).padStart(10, '0')}`, String(r.pop).padStart(11), String(r.land).padStart(14), (r.lat >= 0 ? '+' : '') + r.lat.toFixed(7), r.lon.toFixed(7)];
    vals.forEach((v, k) => {
      buf.write(v.slice(0, fields[k][2]), p, 'latin1');
      p += fields[k][2];
    });
  });
  buf[buf.length - 1] = 0x1a;
  return buf;
}

describe('Census block reader', () => {
  it('reads TIGER fields and skips empty and deleted blocks', () => {
    const b = dbf([
      { pop: 12, land: 250000, lat: 30.45, lon: -84.28 },
      { pop: 0, land: 900000, lat: 30.5, lon: -84.3 },
      { pop: 7, land: 1000, lat: 30.46, lon: -84.29 },
    ], [2]);
    expect(parseDbf(b).fields).toEqual(['GEOID20', 'POP20', 'ALAND20', 'INTPTLAT20', 'INTPTLON20']);
    expect([...tigerBlocks(b)]).toEqual([{ pop: 12, landM2: 250000, lat: 30.45, lon: -84.28 }]);
  });

  it('refuses a table without the population fields', () => {
    const b = dbf([{ pop: 1, land: 1, lat: 30, lon: -84 }]);
    expect(() => parseDbf(b, ['POP20', 'HOUSING20'])).toThrow(/HOUSING20/);
  });
});

describe('Population grid', () => {
  it('keeps every person when spreading a block over cells', () => {
    const blocks = [
      { pop: 1000, landM2: 4e6, lat: 30.4512, lon: -84.2801 }, // 2 km square, spans several cells
      { pop: 50, landM2: 0, lat: 29.1, lon: -82.1 }, // water-only area: 100 m square
    ];
    const g = gridPeople(blocks);
    expect(g.total).toBe(1050);
    expect(g.placed).toBeCloseTo(1050, 6);
    expect([...g.people].filter((x) => x > 0).length).toBeGreaterThan(20);
  });

  it('drops blocks outside Florida from the grid but counts them', () => {
    const g = gridPeople([{ pop: 10, landM2: 1e6, lat: 40, lon: -75 }]);
    expect(g.total).toBe(10);
    expect(g.placed).toBe(0);
  });

  it('density codes round-trip within 8% and match between the job and the app', () => {
    for (const d of [0.06, 1, 4.9, 37, 480, 5200, 61000]) {
      const c = densityToCode(d);
      expect(codeToDensity(c)).toBeCloseTo(codeToDensityJob(c), 9);
      expect(Math.abs(codeToDensity(c) - d) / d).toBeLessThan(0.08);
    }
    expect(densityToCode(0)).toBe(0);
    expect(densityToCode(0.01)).toBe(0);
  });

  it('builds a file the app can read', async () => {
    const blocks = [{ pop: 2000, landM2: 1e6, lat: 30.44, lon: -84.28 }];
    const { header, file } = buildPopulation(blocks);
    expect(readPopFile(file).header.version).toBe(header.version);
    expect(header).toMatchObject({ ...gridShape(POP_GRID), people: 2000 });
    const grid = await decodePopulation(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
    expect(grid.codes.length).toBe(header.cols * header.rows);
    // 2,000 people on 1 km² -> about 2,000 per km² at the block.
    const flight = flightGeography({ kind: 'circle', center: [-84.28, 30.44], radiusM: 100 });
    const s = samplePopulation(grid, flight)!;
    expect(s.maxPerKm2).toBeGreaterThan(1500);
    expect(s.maxPerKm2).toBeLessThan(2600);
    expect(file.length).toBeLessThan(200000);
  });
});

/** A 10 x 10 grid of 0.004° cells starting at (-84.52, 30.28); one town cell, the rest woods. */
function testGrid(town: [number, number], townDensity = 2000, woods = 1): PopulationGrid {
  const cols = 10, rows = 10;
  const codes = new Uint8Array(cols * rows).fill(densityToCode(woods));
  codes[town[1] * cols + town[0]] = densityToCode(townDensity);
  return { header: { version: 't', source: 'test', vintage: '2020', west: -84.52, south: 30.28, cellDeg: 0.004, cols, rows, people: 0, builtAt: '' }, codes };
}
const cellCenter = (i: number, j: number): LonLat => [-84.52 + (i + 0.5) * 0.004, 30.28 + (j + 0.5) * 0.004];

describe('Population under the area', () => {
  const center = cellCenter(2, 5);
  const flight = flightGeography({ kind: 'circle', center, radiusM: 150 });

  it('finds the highest cell in the buffer even when the flight area is in the woods', () => {
    const g = testGrid([4, 5]); // two cells east: about 770 m away
    const near = populationReport(g, flight, grow(flight, 700));
    expect(near.flight!.maxPerKm2).toBeLessThan(2);
    expect(near.buffered!.maxPerKm2).toBeGreaterThan(1800);
    expect(near.suggested).toBe('populated');
    const far = populationReport(g, flight, grow(flight, 50));
    expect(far.suggested).toBe('remote');
  });

  it('counts residents from the average density', () => {
    const g = testGrid([9, 9], 2000, 40);
    const big = flightGeography({ kind: 'circle', center: cellCenter(3, 3), radiusM: 600 });
    const s = samplePopulation(g, big)!;
    expect(s.meanPerKm2).toBeCloseTo(40, -1);
    expect(s.people).toBeCloseTo(40 * s.areaKm2, -1);
  });

  it('a small area still reads the cell it sits in', () => {
    const tiny = flightGeography({ kind: 'circle', center: cellCenter(4, 5), radiusM: 20 });
    expect(samplePopulation(testGrid([4, 5]), tiny)!.maxPerKm2).toBeGreaterThan(1800);
  });

  it('returns nothing outside the grid', () => {
    const away = flightGeography({ kind: 'circle', center: [-80, 26], radiusM: 200 });
    const r = populationReport(testGrid([0, 0]), away, grow(away, 100));
    expect(r.flight).toBeNull();
    expect(r.suggested).toBeNull();
  });

  it('maps SORA 2.5 bands to the ground picker', () => {
    expect([0, 4.9, 5, 499, 500, 60000].map(groundFromDensity)).toEqual(['remote', 'remote', 'sparse', 'sparse', 'populated', 'populated']);
    expect(popBand(37).id).toBe('light');
    expect(popBand(5200).id).toBe('urban');
    expect([0.01, 0.6, 37.4, 1234, 61234].map(fmtPop)).toEqual(['0', 'under 1', '37', '1,230', '61,200']);
  });

  it('has a Why? rule', () => {
    expect(PROVISIONS['SORA-population']?.doc).toBe('SORA');
  });
});

describe('Hazard 6 with Census data', () => {
  const center = cellCenter(2, 5);
  const flight = flightGeography({ kind: 'circle', center, radiusM: 150 });
  const buffered = grow(flight, 700);
  const base = (over: Partial<RiskInput>): RiskInput => ({
    altitudeFt: 300, los: 'VLOS', light: 'day', mission: 'routine', pilot: 'uasp', nearStructure: 'none', ground: '',
    flight, buffered, center, lrz: [center], deconflictNm: 5, report: null, weather: null, ...over,
  });

  it('uses the Census suggestion when the pilot has not picked, and still asks to confirm', () => {
    const s = suggest('people', base({ population: populationReport(testGrid([4, 5]), flight, buffered) }));
    expect(s.likelihood).toBe(4);
    expect(s.needsInput).toMatch(/Confirm/);
    expect(s.reasons.join(' ')).toMatch(/Census 2020: Flight area: up to 1/);
  });

  it('raises a lower pilot pick to what the Census shows', () => {
    const s = suggest('people', base({ ground: 'remote', population: populationReport(testGrid([4, 5]), flight, buffered) }));
    expect(s.likelihood).toBe(4);
    expect(s.reasons.some((r) => /points higher than the pilot/.test(r))).toBe(true);
  });

  it("keeps a higher pilot pick (roads and events aren't in the Census)", () => {
    const s = suggest('people', base({ ground: 'populated', population: populationReport(testGrid([9, 9]), flight, grow(flight, 50)) }));
    expect(s.likelihood).toBe(4);
  });

  it('says when the data is missing', () => {
    expect(suggest('people', base({ ground: 'sparse' })).reasons.join(' ')).toMatch(/not loaded/);
    expect(suggest('people', base({})).likelihood).toBe(3);
  });

  it('names a route corridor', () => {
    const p = populationReport(testGrid([4, 5]), flight, buffered);
    expect(populationLine(p, true)).toMatch(/^Census 2020: Route corridor/);
  });
});
