import { dataBase } from '../native/dataBase';
import { plainError } from './errors';
import { get, set, del } from 'idb-keyval';

/**
 * Radio frequencies near each airport, ASOS/AWOS, ARTCC remote sites and
 * Flight Service outlets (data/freq.json). The deploy workflow builds the
 * file from the FAA NASR 28-day FRQ and AWOS files (scripts/freq-parse.mjs)
 * and publishes it with the app; the app saves the last copy it loaded on the
 * device, so the list works offline anywhere in Florida.
 */

export const FREQ_PATH = 'data/freq.json';
const KEY = 'pack:freq';

/** [frequency, use, call sign, sectorization, providing facility, remark]; trailing blanks dropped. */
export type FreqRow = [string, string, string?, string?, string?, string?];

export interface FreqSite {
  id: string;
  name: string;
  /** AIRPORT, HELIPORT, SEAPLANE BASE, ... */
  kind: string;
  lat: number;
  lon: number;
  /** 'ATCT' when the field has a tower, else ''. */
  twr: string;
  /** Tower hours, e.g. "0645-2230". */
  hrs: string;
  f: FreqRow[];
}

export interface FreqWx {
  id: string;
  type: string;
  city: string;
  lat: number;
  lon: number;
  f: string;
  phone: string;
}

export interface FreqCenter {
  name: string;
  artcc: string;
  lat: number;
  lon: number;
  /** [frequency, sectorization: LOW, HIGH, LOW/HIGH, ULTRA-HIGH] */
  f: [string, string][];
}

export interface FreqFss {
  name: string;
  fss: string;
  lat: number;
  lon: number;
  f: string;
}

/** A VOR, VOR/DME or VORTAC, for fix/radial/distance (NOTAM helper). */
export interface FreqNav {
  id: string;
  type: string;
  name: string;
  city: string;
  lat: number;
  lon: number;
  /** Magnetic variation the station's radials use, degrees; east positive, west negative. */
  varn: number;
}

export interface FreqFile {
  version?: number;
  cycle: string | null;
  effective: string | null;
  source?: string;
  generatedAt?: string;
  sites: FreqSite[];
  wx: FreqWx[];
  center: FreqCenter[];
  fss: FreqFss[];
  /** VORs (file version 2 and later). */
  nav?: FreqNav[];
  error?: string;
}

export interface FreqResult {
  data: FreqFile | null;
  source: 'live' | 'saved copy' | 'unavailable';
  /** When this device saved the copy it is using (ISO). */
  savedAt: string | null;
  error?: string;
}

let memo: FreqResult | null = null;

/** Load the published list (saved on the device for next time), else this device's saved copy. */
export async function loadFrequencies(signal?: AbortSignal, force = false): Promise<FreqResult> {
  if (memo?.data && memo.source === 'live' && !force) return memo;
  let error: string | undefined;
  try {
    const res = await fetch(`${dataBase()}${FREQ_PATH}`, { signal, cache: force ? 'no-cache' : 'default' });
    if (!res.ok) throw new Error(`Frequency list: HTTP ${res.status}`);
    const data = (await res.json()) as FreqFile;
    if (!Array.isArray(data.sites) || !data.sites.length) throw new Error(data.error ?? 'Frequency list is empty');
    const savedAt = new Date().toISOString();
    try {
      await set(KEY, { data, savedAt });
    } catch {
      /* storage unavailable: still use it this session */
    }
    memo = { data, source: 'live', savedAt, error: data.error };
    return memo;
  } catch (e) {
    error = plainError(e);
  }
  try {
    const saved = await get<{ data: FreqFile; savedAt: string }>(KEY);
    if (saved?.data) {
      memo = { data: saved.data, source: 'saved copy', savedAt: saved.savedAt, error };
      return memo;
    }
  } catch {
    /* fall through */
  }
  return { data: null, source: 'unavailable', savedAt: null, error };
}

/** What the device has saved, for the Data tab. */
export async function frequenciesSaved(): Promise<{ savedAt: string; cycle: string | null } | null> {
  try {
    const s = await get<{ data: FreqFile; savedAt: string }>(KEY);
    return s?.data ? { savedAt: s.savedAt, cycle: s.data.cycle } : null;
  } catch {
    return null;
  }
}

export async function clearFrequencies(): Promise<void> {
  memo = null;
  try {
    await del(KEY);
  } catch {
    /* storage unavailable */
  }
}
