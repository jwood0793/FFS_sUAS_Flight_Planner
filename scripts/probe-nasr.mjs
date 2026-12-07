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
const want = ['FRQ.csv', 'COM.csv', 'FSS_BASE.csv'];
{
  const rows = parseCsv(readFileSync(join(work, 'FRQ.csv'), 'latin1'));
  const count = (k) => { const m = {}; for (const r of rows) m[r[k]] = (m[r[k]] ?? 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([a, b]) => a + '=' + b).join(' | '); };
  n('FRQ FACILITY_TYPE: ' + count('FACILITY_TYPE'));
  n('FRQ SERVICED_SITE_TYPE: ' + count('SERVICED_SITE_TYPE'));
  n(('FRQ FREQ_USE: ' + count('FREQ_USE')).slice(0, 20000));
  const g = rows.filter((r) => ['GNV', 'X60', '42J', 'CTY', 'TLH', '24J', 'JAX'].includes(r.SERVICED_FACILITY) || ['GNV', 'X60', '42J', 'CTY', 'TLH', '24J', 'ZJX'].includes(r.FACILITY));
  n('FRQ sample: ' + g.slice(0, 120).map((r) => Object.values(r).slice(1).filter(Boolean).join(';')).join('\n'));
}
for (const f of want) {
  const rows = parseCsv(readFileSync(join(work, f), 'latin1'));
  const keys = Object.keys(rows[0] ?? {});
  const fl = rows.filter((r) => Object.values(r).some((v) => v === 'FL' || /GNV|TLH|42J|X60|JAX|CTY/.test(v)));
  const sample = (fl.length ? fl : rows).slice(0, f === 'FRQ.csv' ? 4 : 12).map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).filter(([, v]) => v !== '')))).join('\n');
  n(`${f}: ${rows.length} rows, ${fl.length} FL. cols: ${keys.join(',')}\n${sample}`.slice(0, 60000));
}
