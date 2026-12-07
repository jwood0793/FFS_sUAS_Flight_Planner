#!/usr/bin/env node
// Temporary: list the NASR CSV files and show headers and Florida rows for the frequency-related ones.
import { writeFileSync, readFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nasrCycle, parseCsv } from './mtr-parse.mjs';
const c = nasrCycle();
const work = mkdtempSync(join(tmpdir(), 'n-'));
const res = await fetch('https://nfdc.faa.gov/webContent/28DaySub/extra/' + c.fileName);
writeFileSync(join(work, 'z.zip'), Buffer.from(await res.arrayBuffer()));
execFileSync('unzip', ['-o', '-q', '-j', join(work, 'z.zip'), '-d', work]);
const files = readdirSync(work).filter((f) => f.endsWith('.csv'));
const n = (msg) => console.log('::notice::' + msg.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
n(c.fileName + ' files: ' + files.join(' '));
const want = files.filter((f) => /^(FRQ|AWOS|ATC|FSS|COM|APT_BASE|APT_ATT|APT_RMK)/.test(f));
for (const f of want) {
  const rows = parseCsv(readFileSync(join(work, f), 'latin1'));
  const keys = Object.keys(rows[0] ?? {});
  const fl = rows.filter((r) => Object.values(r).some((v) => v === 'FL' || /GNV|TLH|42J|X60|JAX|CTY/.test(v)));
  const sample = (fl.length ? fl : rows).slice(0, f === 'FRQ.csv' ? 40 : 6).map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).filter(([, v]) => v !== '')))).join('\n');
  n(`${f}: ${rows.length} rows, ${fl.length} FL. cols: ${keys.join(',')}\n${sample}`.slice(0, 60000));
}
