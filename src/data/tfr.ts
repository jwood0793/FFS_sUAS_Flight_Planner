import { dataBase } from '../native/dataBase';
import { plainError } from './errors';
import { get, set } from 'idb-keyval';
import type { Feature } from 'geojson';
import { TFR_DATA_PATH } from './sources';

export interface TfrSnapshot {
  features: Feature[];
  /** When the list was pulled from tfr.faa.gov (ISO), or '' if never. */
  fetchedAt: string;
  /** 'live': the published list was just loaded. 'saved copy': this device's last copy. */
  source: 'live' | 'saved copy' | 'unavailable';
  error?: string;
}

interface TfrFile {
  fetchedAt: string | null;
  features?: Feature[];
  error?: string;
}

const KEY = 'tfr:last';

export const tfrDataUrl = () => `${dataBase()}${TFR_DATA_PATH}`;

/**
 * Load all current TFR areas. The deploy workflow pulls them from the FAA TFR
 * GeoServer about every 15 minutes and publishes data/tfr.json with the app
 * (tfr.faa.gov doesn't allow direct browser requests). Properties per area:
 * NOTAM_KEY ("6/0196-1-FDC-F"), TITLE, LEGAL (HAZARDS, SECURITY, VIP, SPECIAL,
 * SPACE OPERATIONS, AIRSHOW, UAS PUBLIC GATHERING), STATE, CNS_LOCATION_ID,
 * LAST_MODIFICATION_DATETIME. Falls back to this device's last copy offline.
 */
export async function loadTfrs(signal?: AbortSignal): Promise<TfrSnapshot> {
  try {
    const res = await fetch(tfrDataUrl(), { signal, cache: 'no-cache' });
    if (!res.ok) throw new Error(`TFR list HTTP ${res.status}`);
    const json = (await res.json()) as TfrFile;
    if (!json.fetchedAt || !Array.isArray(json.features)) throw new Error(json.error ?? 'TFR list is empty');
    const snap: TfrSnapshot = {
      features: json.features.filter((f) => f.geometry),
      fetchedAt: json.fetchedAt,
      source: 'live',
      error: json.error,
    };
    try {
      await set(KEY, snap);
    } catch {
      /* storage unavailable */
    }
    return snap;
  } catch (e) {
    const msg = plainError(e);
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
