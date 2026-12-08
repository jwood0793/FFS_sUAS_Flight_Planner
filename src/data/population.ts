import { dataBase } from '../native/dataBase';
import { plainError } from './errors';
import { get, set, del } from 'idb-keyval';

/**
 * Census 2020 population grid for Florida (data/population.dat).
 *
 * The deploy workflow builds it once from the Census TIGER/Line 2020 block
 * file (scripts/pop-parse.mjs) and publishes it with the app. The app saves
 * the last copy it loaded on the device, so the ground risk hint works offline
 * anywhere in Florida once the app has loaded it (or the offline pack was
 * downloaded) with a connection.
 */

export const POPULATION_PATH = 'data/population.dat';
const MAGIC = 'FFSPOP1\n';
const KEY = 'pack:population';
const MIN_DENSITY = 0.05;
const STEPS_PER_DECADE = 32;

export interface PopulationHeader {
  version: string;
  source: string;
  vintage: string;
  west: number;
  south: number;
  cellDeg: number;
  cols: number;
  rows: number;
  people: number;
  builtAt: string;
}

export interface PopulationGrid {
  header: PopulationHeader;
  /** One byte per cell, row 0 at the south edge; see codeToDensity. */
  codes: Uint8Array;
}

export interface PopulationResult {
  grid: PopulationGrid | null;
  source: 'live' | 'saved copy' | 'unavailable';
  /** When this device saved the copy it is using (ISO). */
  savedAt: string | null;
  error?: string;
}

/** People per km² for a cell code (same scale as scripts/pop-parse.mjs). */
export function codeToDensity(c: number): number {
  return c === 0 ? 0 : MIN_DENSITY * 10 ** ((c - 1) / STEPS_PER_DECADE);
}

async function gunzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Parse population.dat. */
export async function decodePopulation(buf: ArrayBuffer): Promise<PopulationGrid> {
  const bytes = new Uint8Array(buf);
  const magic = new TextDecoder().decode(bytes.subarray(0, MAGIC.length));
  if (magic !== MAGIC) throw new Error('Population file is not in the expected format');
  const nl = bytes.indexOf(0x0a, MAGIC.length);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(MAGIC.length, nl))) as PopulationHeader;
  const codes = await gunzip(bytes.subarray(nl + 1));
  if (codes.length !== header.cols * header.rows) throw new Error('Population file is incomplete');
  return { header, codes };
}

interface Saved {
  buf: ArrayBuffer;
  savedAt: string;
}

let memo: PopulationResult | null = null;

/**
 * Load the grid: the published file when online (saved on the device for next
 * time), else this device's saved copy. Cached for the session once loaded.
 */
export async function loadPopulation(signal?: AbortSignal, force = false): Promise<PopulationResult> {
  if (memo?.grid && !force) return memo;
  let error: string | undefined;
  try {
    const res = await fetch(`${dataBase()}${POPULATION_PATH}`, { signal, cache: force ? 'no-cache' : 'default' });
    if (!res.ok) throw new Error(`Population data: HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    const grid = await decodePopulation(buf);
    const savedAt = new Date().toISOString();
    try {
      await set(KEY, { buf, savedAt } satisfies Saved);
    } catch {
      /* storage unavailable: still use it this session */
    }
    memo = { grid, source: 'live', savedAt };
    return memo;
  } catch (e) {
    error = plainError(e);
  }
  try {
    const saved = await get<Saved>(KEY);
    if (saved?.buf) {
      memo = { grid: await decodePopulation(saved.buf), source: 'saved copy', savedAt: saved.savedAt, error };
      return memo;
    }
  } catch {
    /* fall through */
  }
  return { grid: null, source: 'unavailable', savedAt: null, error };
}

/** What the offline pack has for population, for the Data tab. */
export async function populationSaved(): Promise<{ savedAt: string } | null> {
  try {
    const s = await get<Saved>(KEY);
    return s?.buf ? { savedAt: s.savedAt } : null;
  } catch {
    return null;
  }
}

export async function clearPopulation(): Promise<void> {
  memo = null;
  try {
    await del(KEY);
  } catch {
    /* storage unavailable */
  }
}
