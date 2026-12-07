#!/usr/bin/env node
// Build the population grid from the real Census file and print what it says
// for a few known Florida places, as GitHub annotations. Runs on pull requests
// that change the population builder (.github/workflows/population-check.yml).
//
//   node scripts/check-population.mjs [path/to/population.dat]

import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPopulation, codeToDensity, readPopFile, tigerBlocks } from './pop-parse.mjs';

const URL_ = 'https://www2.census.gov/geo/tiger/TIGER2020/TABBLOCK20/tl_2020_12_tabblock20.zip';
const PLACES = [
  ['Downtown Tallahassee', 30.4383, -84.2807],
  ['Downtown Miami', 25.7743, -80.1937],
  ['Gainesville, UF campus', 29.6436, -82.3549],
  ['Ocala National Forest interior', 29.17, -81.75],
  ['Apalachicola National Forest interior', 30.2, -84.68],
  ['Everglades, Shark Valley area', 25.65, -80.78],
  ['Rural Jefferson County', 30.42, -83.9],
  ['Suburban Brandon (Tampa)', 27.9378, -82.2859],
];

let file;
if (process.argv[2]) file = readFileSync(process.argv[2]);
else {
  const work = mkdtempSync(join(tmpdir(), 'census-'));
  const t0 = Date.now();
  const res = await fetch(URL_);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const zip = join(work, 'b.zip');
  writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  console.log(`downloaded ${(readFileSync(zip).length / 1e6).toFixed(0)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  execFileSync('unzip', ['-o', '-q', '-j', zip, 'tl_2020_12_tabblock20.dbf', '-d', work]);
  const t1 = Date.now();
  file = buildPopulation(tigerBlocks(readFileSync(join(work, 'tl_2020_12_tabblock20.dbf')))).file;
  console.log(`built in ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  writeFileSync('population.dat', file);
}
const { header, codes } = readPopFile(file, true);
const nonzero = codes.reduce((a, c) => a + (c > 0 ? 1 : 0), 0);
console.log(`::notice title=Population grid::${header.cols}x${header.rows} cells, ${nonzero} populated, ${header.people} people (${header.inGrid} in grid), file ${(file.length / 1e6).toFixed(2)} MB`);
for (const [name, lat, lon] of PLACES) {
  const i = Math.floor((lon - header.west) / header.cellDeg);
  const j = Math.floor((lat - header.south) / header.cellDeg);
  let max = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) max = Math.max(max, codeToDensity(codes[(j + dj) * header.cols + i + di]));
  const here = codeToDensity(codes[j * header.cols + i]);
  console.log(`::notice title=${name}::cell ${here.toFixed(1)} per km2; highest of 9 cells around ${max.toFixed(1)} per km2`);
}
