import { get, set } from 'idb-keyval';
import type { Feature, FeatureCollection } from 'geojson';
import { TFR_WFS_URL } from './sources';

export interface TfrSnapshot {
  features: Feature[];
  fetchedAt: string;
  source: 'live' | 'saved copy' | 'unavailable';
  error?: string;
}

const KEY = 'tfr:last';

/**
 * Load all current TFR areas from the FAA TFR GeoServer. Properties per area:
 * NOTAM_KEY ("6/0196-1-FDC-F"), TITLE, LEGAL (HAZARDS, SECURITY, VIP, SPECIAL,
 * SPACE OPERATIONS, AIRSHOW, UAS PUBLIC GATHERING), STATE, CNS_LOCATION_ID
 * (ARTCC), LAST_MODIFICATION_DATETIME (YYYYMMDDHHMM).
 * Falls back to the last saved copy if the FAA site can't be reached.
 */
export async function loadTfrs(signal?: AbortSignal): Promise<TfrSnapshot> {
  try {
    const res = await fetch(TFR_WFS_URL, { signal });
    if (!res.ok) throw new Error(`TFR service HTTP ${res.status}`);
    const json = (await res.json()) as FeatureCollection;
    const snap: TfrSnapshot = {
      features: (json.features ?? []).filter((f) => f.geometry),
      fetchedAt: new Date().toISOString(),
      source: 'live',
    };
    try {
      await set(KEY, snap);
    } catch {
      /* storage unavailable */
    }
    return snap;
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    let saved: TfrSnapshot | undefined;
    try {
      saved = await get<TfrSnapshot>(KEY);
    } catch {
      saved = undefined;
    }
    if (saved) return { ...saved, source: 'saved copy', error: msg };
    return { features: [], fetchedAt: '', source: 'unavailable', error: msg };
  }
}

/** "6/0196-1-FDC-F" -> "6/0196" */
export function notamId(key: unknown): string {
  return String(key ?? '').split('-')[0].trim();
}

export function tfrDetailUrl(key: unknown): string {
  const id = notamId(key);
  return id ? `https://tfr.faa.gov/tfr3/?page=detail_${id.replace('/', '_')}` : 'https://tfr.faa.gov/tfr3/';
}
