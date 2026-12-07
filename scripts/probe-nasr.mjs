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
  const line = (r) => Object.values(r).slice(1).filter(Boolean).join(';');
  const fl = rows.filter((r) => r.SERVICED_STATE === 'FL');
  n('RCAG FL: ' + fl.filter((r) => r.FACILITY_TYPE === 'RCAG').slice(0, 40).map(line).join('\n'));
  n('ARTCC/FSS/RCO FL: ' + rows.filter((r) => ['ARTCC', 'FSS', 'RCO'].includes(r.FACILITY_TYPE) && (r.SERVICED_STATE === 'FL' || /^Z(JX|MA)$/.test(r.FACILITY))).slice(0, 40).map(line).join('\n'));
  n('serviced 24J/2J9/X60/CTY all: ' + rows.filter((r) => ['24J', '2J9', 'X60', 'CTY', '2IS'].includes(r.SERVICED_FACILITY)).map(line).join('\n'));
  n('FL helo/other uses: ' + fl.filter((r) => !/^(CTAF|UNICOM|LCL|GND|CD|ATIS|D-ATIS|APCH|DEP|CLASS|EMERG)/.test(r.FREQ_USE) && r.FACILITY_TYPE !== 'NAVAID').slice(0, 60).map(line).join('\n'));
  const agy = parseCsv(readFileSync(join(work, 'MTR_AGY.csv'), 'latin1'));
  n('MTR_AGY cols ' + Object.keys(agy[0]).join(',') + '\n' + agy.filter((r) => /VR1006|IR031|VR1098/.test(JSON.stringify(r))).map(line).join('\n'));
}
const want = [];
for (const f of want) {
  const rows = parseCsv(readFileSync(join(work, f), 'latin1'));
  const keys = Object.keys(rows[0] ?? {});
  const fl = rows.filter((r) => Object.values(r).some((v) => v === 'FL' || /GNV|TLH|42J|X60|JAX|CTY/.test(v)));
  const sample = (fl.length ? fl : rows).slice(0, f === 'FRQ.csv' ? 4 : 12).map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).filter(([, v]) => v !== '')))).join('\n');
  n(`${f}: ${rows.length} rows, ${fl.length} FL. cols: ${keys.join(',')}\n${sample}`.slice(0, 60000));
}
