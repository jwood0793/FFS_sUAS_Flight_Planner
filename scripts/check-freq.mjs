#!/usr/bin/env node
// Build data/freq.json from this cycle's real NASR file and print what it has
// near a few Florida places, so a change to the builder can be checked before
// it reaches the live site. Runs on pull requests that change the builder
// (.github/workflows/freq-check.yml).
//
//   node scripts/check-freq.mjs [outFile]

import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { parseCsv, nasrCycle } from './mtr-parse.mjs';
import { buildFrequencies, buildNavaids, FREQ_VERSION } from './freq-parse.mjs';

const PLACES = [
  ['Gainesville Rgnl', 29.69, -82.272],
  ['Ocala National Forest interior', 29.17, -81.75],
  ['Apalachicola National Forest interior', 30.2, -84.68],
  ['Rural Jefferson County', 30.42, -83.9],
  ['Everglades, Shark Valley area', 25.65, -80.78],
];

const cycle = nasrCycle();
const work = mkdtempSync(join(tmpdir(), 'nasr-'));
const url = 'https://nfdc.faa.gov/webContent/28DaySub/extra/' + cycle.fileName;
const res = await fetch(url);
if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
writeFileSync(join(work, 'z.zip'), Buffer.from(await res.arrayBuffer()));
execFileSync('unzip', ['-o', '-q', '-j', join(work, 'z.zip'), 'FRQ.csv', 'AWOS.csv', 'NAV_BASE.csv', '-d', work]);
const read = (f) => parseCsv(readFileSync(join(work, f), 'latin1'));
const { stats, ...data } = buildFrequencies({ frq: read('FRQ.csv'), awos: read('AWOS.csv') });
const nav = buildNavaids(read('NAV_BASE.csv'));
const out = { version: FREQ_VERSION, cycle: cycle.id, effective: cycle.effective, source: url, generatedAt: new Date().toISOString(), ...data, nav };
const json = JSON.stringify(out);
writeFileSync(process.argv[2] ?? 'freq.json', json);

const notice = (msg) => console.log('::notice::' + msg.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
notice(`freq.json ${(json.length / 1e3).toFixed(0)} kB (${(gzipSync(json).length / 1e3).toFixed(0)} kB gzip): ${JSON.stringify({ ...stats, vors: nav.length })}`);

const nm = (a, b, c, d) => {
  const r = Math.PI / 180;
  const x = (d - b) * r * Math.cos(((a + c) / 2) * r);
  const y = (c - a) * r;
  return Math.sqrt(x * x + y * y) * 3440.065;
};
for (const [name, lat, lon] of PLACES) {
  const near = (list, n, max) =>
    list
      .map((s) => ({ s, d: nm(lat, lon, s.lat, s.lon) }))
      .filter((x) => x.d <= max)
      .sort((a, b) => a.d - b.d)
      .slice(0, n);
  const lines = [
    ...near(data.sites, 6, 15).map(({ s, d }) => `${s.id} ${s.name} ${d.toFixed(1)} NM ${s.twr || 'non-towered'}: ${s.f.map((x) => `${x[0]} ${x[1]}${x[2] ? ` (${x[2]})` : ''}`).join(', ')}`),
    ...near(data.wx, 3, 30).map(({ s, d }) => `WX ${s.id} ${s.type} ${s.f} ${s.phone} ${d.toFixed(1)} NM`),
    ...near(data.center, 2, 80).map(({ s, d }) => `CTR ${s.name} ${s.artcc} ${d.toFixed(1)} NM: ${s.f.map((x) => x.join(' ')).join(', ')}`),
    ...near(nav, 2, 60).map(({ s, d }) => `VOR ${s.id} ${s.type} ${s.name} var ${s.varn} ${d.toFixed(1)} NM`),
    ...near(data.fss, 2, 80).map(({ s, d }) => `FSS ${s.name} ${s.fss} ${s.f} ${d.toFixed(1)} NM`),
  ];
  notice(`${name}:\n${lines.join('\n')}`);
}
// The whole file, for building test fixtures from real data (read it from the job log).
console.log('FREQ_JSON_GZ_B64_BEGIN');
console.log(gzipSync(json).toString('base64'));
console.log('FREQ_JSON_GZ_B64_END');
