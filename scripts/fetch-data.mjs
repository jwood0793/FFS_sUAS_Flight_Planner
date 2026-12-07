#!/usr/bin/env node
// Fetch the data the browser can't get on its own and write it next to the app.
//
//   node scripts/fetch-data.mjs <outDir>
//
// Writes <outDir>/tfr.json (FAA TFR areas), <outDir>/mtr.json (military
// training routes from the FAA NASR 28-day file) and <outDir>/wx.json (METARs
// and TAFs from aviationweather.gov, which also blocks browser requests) and
// <outDir>/population.dat (Census 2020 people per km² on a Florida grid, built
// once from the Census block file and then reused from the live site). Runs in the GitHub Pages
// workflow on every deploy and every 15 minutes. If a source fails, the copy
// already on the live site (SITE_URL) is kept, so the app sees its real age.

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCsv, buildMtrFeatures, nasrCycle } from './mtr-parse.mjs';
import { buildPopulation, readPopFile, tigerBlocks, POP_VERSION } from './pop-parse.mjs';

const TFR_WFS_URL =
  'https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&maxFeatures=2000&outputFormat=application/json&srsname=EPSG:4326';
/** Census TIGER/Line 2020 tabulation blocks for Florida (state FIPS 12), with 2020 population. Static: 2020 Census counts don't change. */
const CENSUS_BLOCKS_URL = 'https://www2.census.gov/geo/tiger/TIGER2020/TABBLOCK20/tl_2020_12_tabblock20.zip';
const NASR_BASE_URL = 'https://nfdc.faa.gov/webContent/28DaySub/extra/';
/** Keep MTR legs that reach this box (Florida plus neighbors), to keep the file small. [w, s, e, n] */
const MTR_COVERAGE = [-91, 23, -76, 34];
/**
 * METARs and TAFs for Florida, Georgia and Alabama, one state at a time.
 * AWC thins out large bbox queries (a Florida-sized box returned 43 of about
 * 97 Florida stations), and "@FL,@GA" in one call returns only the first state.
 */
const AWC_API = 'https://aviationweather.gov/api/data';
const WX_STATES = ['FL', 'GA', 'AL'];
const METAR_KEEP = ['icaoId', 'name', 'lat', 'lon', 'elev', 'obsTime', 'reportTime', 'rawOb', 'temp', 'dewp', 'wdir', 'wspd', 'wgst', 'visib', 'altim', 'clouds', 'wxString', 'fltCat'];
const TAF_KEEP = ['icaoId', 'name', 'lat', 'lon', 'issueTime', 'validTimeFrom', 'validTimeTo', 'rawTAF', 'fcsts'];
const TFR_KEEP = ['NOTAM_KEY', 'TITLE', 'LEGAL', 'STATE', 'CNS_LOCATION_ID', 'LAST_MODIFICATION_DATETIME'];

const outDir = process.argv[2] ?? 'dist/data';
const siteUrl = (process.env.SITE_URL ?? '').replace(/\/?$/, '/');
mkdirSync(outDir, { recursive: true });

async function fetchWithRetry(url, opts = {}, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(opts.timeoutMs ?? 60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      return res;
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw last;
}

async function previous(name) {
  if (siteUrl === '/') return null;
  try {
    const res = await fetchWithRetry(`${siteUrl}data/${name}`, { timeoutMs: 30000 }, 2);
    return await res.json();
  } catch {
    return null;
  }
}

const write = (name, obj) => writeFileSync(join(outDir, name), JSON.stringify(obj));

async function tfr() {
  try {
    const res = await fetchWithRetry(TFR_WFS_URL);
    const json = await res.json();
    if (!Array.isArray(json.features)) throw new Error('TFR service returned no feature list');
    const features = json.features
      .filter((f) => f.geometry)
      .map((f) => ({
        type: 'Feature',
        geometry: f.geometry,
        properties: Object.fromEntries(TFR_KEEP.map((k) => [k, f.properties?.[k] ?? null])),
      }));
    write('tfr.json', { type: 'FeatureCollection', fetchedAt: new Date().toISOString(), source: 'tfr.faa.gov', features });
    console.log(`tfr.json: ${features.length} areas`);
  } catch (e) {
    const msg = String(e?.message ?? e);
    const prev = await previous('tfr.json');
    if (prev?.features) {
      write('tfr.json', { ...prev, error: `Last refresh failed: ${msg}` });
      console.warn(`tfr.json: refresh failed (${msg}); kept copy from ${prev.fetchedAt}`);
    } else {
      write('tfr.json', { type: 'FeatureCollection', fetchedAt: null, source: 'tfr.faa.gov', features: [], error: msg });
      console.warn(`tfr.json: refresh failed (${msg}); no earlier copy`);
    }
  }
}

async function mtr() {
  const cycle = nasrCycle();
  const prev = await previous('mtr.json');
  if (prev?.cycle === cycle.id && prev.features?.length && !process.env.FORCE_NASR) {
    write('mtr.json', prev);
    console.log(`mtr.json: cycle ${cycle.id} already published, reused`);
    return;
  }
  const work = mkdtempSync(join(tmpdir(), 'nasr-'));
  try {
    const zip = join(work, 'nasr.zip');
    // File names use a two-digit day ("05_Feb_2027"); try the unpadded form too.
    const names = [cycle.fileName, cycle.fileName.replace(/^0/, '')].filter((n, i, a) => a.indexOf(n) === i);
    let res;
    for (const n of names) {
      try {
        res = await fetchWithRetry(NASR_BASE_URL + n, { timeoutMs: 300000 }, 2);
        cycle.fileName = n;
        break;
      } catch (e) {
        if (n === names[names.length - 1]) throw e;
      }
    }
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    execFileSync('unzip', ['-o', '-q', '-j', zip, 'MTR_BASE.csv', 'MTR_PT.csv', 'MTR_WDTH.csv', 'MTR_AGY.csv', '-d', work]);
    const read = (f) => parseCsv(readFileSync(join(work, f), 'latin1'));
    const { features: all, stats } = buildMtrFeatures({
      base: read('MTR_BASE.csv'),
      points: read('MTR_PT.csv'),
      widths: read('MTR_WDTH.csv'),
      agencies: read('MTR_AGY.csv'),
    });
    if (stats.routes < 100) throw new Error(`only ${stats.routes} routes parsed`);
    const [w, s, e, n] = MTR_COVERAGE;
    const features = all.filter((f) => f.geometry.coordinates.some(([x, y]) => x >= w && x <= e && y >= s && y <= n));
    write('mtr.json', {
      type: 'FeatureCollection',
      cycle: cycle.id,
      effective: cycle.effective,
      source: NASR_BASE_URL + cycle.fileName,
      generatedAt: new Date().toISOString(),
      features,
    });
    console.log(
      `mtr.json: cycle ${cycle.id}, ${stats.routes} routes, ${stats.legs} legs (${stats.legsAssumed} with width assumed), ${features.length} of ${all.length} features kept for the Southeast`,
    );
    if (stats.routesNoWidth.length) console.log(`  routes with no readable width: ${stats.routesNoWidth.join(', ')}`);
  } catch (e) {
    const msg = String(e?.message ?? e);
    if (prev?.features) {
      write('mtr.json', { ...prev, error: `Could not load NASR cycle ${cycle.id}: ${msg}` });
      console.warn(`mtr.json: NASR load failed (${msg}); kept cycle ${prev.cycle}`);
    } else {
      write('mtr.json', { type: 'FeatureCollection', cycle: null, effective: null, features: [], error: msg });
      console.error(`mtr.json: NASR load failed (${msg}) and no earlier copy`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined && o?.[k] !== null).map((k) => [k, o[k]]));

async function wx() {
  try {
    // AWC asks clients to identify themselves; no contact details are sent.
    const opts = { headers: { 'User-Agent': 'ffs-suas-flight-planner data job' } };
    // AWC answers 204 with an empty body when a state has nothing.
    const list = async (kind, st) => {
      const text = await (await fetchWithRetry(`${AWC_API}/${kind}?ids=@${st}&format=json`, opts)).text();
      return text.trim() ? JSON.parse(text) : [];
    };
    const metars = (await Promise.all(WX_STATES.map((st) => list('metar', st)))).flat();
    const tafs = (await Promise.all(WX_STATES.map((st) => list('taf', st)))).flat();
    if (!Array.isArray(metars) || !Array.isArray(tafs)) throw new Error('aviationweather.gov returned no list');
    // Keep only the newest METAR per station.
    const latest = new Map();
    for (const m of metars) if (!latest.has(m.icaoId) || m.obsTime > latest.get(m.icaoId).obsTime) latest.set(m.icaoId, m);
    const out = {
      fetchedAt: new Date().toISOString(),
      source: 'aviationweather.gov',
      metars: [...latest.values()].map((m) => pick(m, METAR_KEEP)),
      tafs: tafs.map((t) => pick(t, TAF_KEEP)),
    };
    if (!out.metars.length) throw new Error('no METARs returned');
    write('wx.json', out);
    console.log(`wx.json: ${out.metars.length} METARs, ${out.tafs.length} TAFs`);
  } catch (e) {
    const msg = String(e?.message ?? e);
    const prev = await previous('wx.json');
    if (prev?.metars) {
      write('wx.json', { ...prev, error: `Last refresh failed: ${msg}` });
      console.warn(`wx.json: refresh failed (${msg}); kept copy from ${prev.fetchedAt}`);
    } else {
      write('wx.json', { fetchedAt: null, source: 'aviationweather.gov', metars: [], tafs: [], error: msg });
      console.warn(`wx.json: refresh failed (${msg}); no earlier copy`);
    }
  }
}

/**
 * Population grid. The 2020 Census doesn't change, so the copy on the live
 * site is reused when its version matches; the Census file (a few hundred MB)
 * is downloaded only when the grid format changes or FORCE_POPULATION is set.
 */
async function population() {
  if (siteUrl !== '/' && !process.env.FORCE_POPULATION) {
    try {
      const res = await fetchWithRetry(`${siteUrl}data/population.dat`, { timeoutMs: 60000 }, 2);
      const buf = Buffer.from(await res.arrayBuffer());
      const { header } = readPopFile(buf);
      if (header.version === POP_VERSION) {
        writeFileSync(join(outDir, 'population.dat'), buf);
        console.log(`population.dat: ${POP_VERSION} already published, reused`);
        return;
      }
    } catch {
      /* not published yet, or an older format */
    }
  }
  const work = mkdtempSync(join(tmpdir(), 'census-'));
  try {
    const res = await fetchWithRetry(CENSUS_BLOCKS_URL, { timeoutMs: 600000 });
    const zip = join(work, 'blocks.zip');
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    execFileSync('unzip', ['-o', '-q', '-j', zip, 'tl_2020_12_tabblock20.dbf', '-d', work]);
    const dbf = readFileSync(join(work, 'tl_2020_12_tabblock20.dbf'));
    const { header, file } = buildPopulation(tigerBlocks(dbf), { url: CENSUS_BLOCKS_URL });
    writeFileSync(join(outDir, 'population.dat'), file);
    console.log(`population.dat: ${header.cols}x${header.rows} cells, ${header.people.toLocaleString('en-US')} people (${header.inGrid.toLocaleString('en-US')} in grid), ${(file.length / 1e6).toFixed(2)} MB`);
  } catch (e) {
    // Nothing to fall back to here: the app reports population data as unavailable and keeps the pilot's pick.
    console.warn(`population.dat: build failed (${String(e?.message ?? e)}); not published this run`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

await Promise.all([tfr(), mtr(), wx(), population()]);
