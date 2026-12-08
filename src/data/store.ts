import { dataBase } from '../native/dataBase';
import { plainError } from './errors';
import { get, set, del, keys } from 'idb-keyval';
import type { Feature } from 'geojson';
import * as turf from '@turf/turf';
import { DATASETS, FLORIDA_BBOX, type ArcgisDataset, type DatasetId } from './sources';
import { queryBbox, fetchEffectiveDates, type Bbox } from './arcgis';
import { loadTfrs, type TfrSnapshot } from './tfr';
import { loadPopulation, clearPopulation } from './population';
import { loadFrequencies, clearFrequencies } from './freq';

/**
 * Data loading with an offline fallback.
 *
 * Normal case (trailer on Starlink): query the FAA live for the plan's area.
 * Fallback: the offline pack, a whole-of-Florida copy of each dataset the
 * pilot downloads ahead of time, filtered to the plan's area.
 */

export interface LayerResult {
  id: DatasetId;
  features: Feature[] | null;
  source: 'live' | 'offline pack' | 'unavailable';
  fetchedAt: string | null;
  effective: string | null;
  error?: string;
}

export interface PackEntry {
  features: Feature[];
  fetchedAt: string;
  effective: string | null;
  bbox: Bbox;
}

const packKey = (id: DatasetId) => `pack:${id}`;

async function safeGet<T>(key: string): Promise<T | undefined> {
  try {
    return await get<T>(key);
  } catch {
    return undefined;
  }
}

export async function getPack(id: DatasetId): Promise<PackEntry | undefined> {
  return safeGet<PackEntry>(packKey(id));
}

interface StaticFile {
  features?: Feature[];
  effective?: string | null;
  error?: string;
}

const staticCache = new Map<DatasetId, { features: Feature[]; effective: string | null }>();

/** Load a dataset the deploy workflow publishes next to the app (data/*.json). */
async function loadStatic(ds: ArcgisDataset, signal?: AbortSignal): Promise<{ features: Feature[]; effective: string | null }> {
  const hit = staticCache.get(ds.id);
  if (hit) return hit;
  const res = await fetch(`${dataBase()}${ds.staticPath}`, { signal, cache: 'no-cache' });
  if (!res.ok) throw new Error(`${ds.title}: HTTP ${res.status}`);
  const json = (await res.json()) as StaticFile;
  if (!json.features?.length) throw new Error(`${ds.title}: ${json.error ?? 'no data published'}`);
  const out = { features: json.features.filter((f) => f.geometry), effective: json.effective ?? null };
  staticCache.set(ds.id, out);
  return out;
}

/** Features of a dataset in a bbox, plus the FAA effective dates. */
async function fetchDataset(ds: ArcgisDataset, bbox: Bbox, signal?: AbortSignal): Promise<{ features: Feature[]; effective: string | null }> {
  if (ds.staticPath) {
    const all = await loadStatic(ds, signal);
    return { features: filterToBbox(all.features, bbox), effective: all.effective };
  }
  const id = ds.id;
  const [features, effective] = await Promise.all([
    queryBbox(ds, bbox, { signal }),
    effectiveCache.has(id) ? Promise.resolve(effectiveCache.get(id)!) : fetchEffectiveDates(ds, signal),
  ]);
  effectiveCache.set(id, effective);
  return { features, effective };
}

function filterToBbox(features: Feature[], bbox: Bbox): Feature[] {
  const box = turf.bboxPolygon(bbox);
  return features.filter((f) => {
    try {
      const fb = turf.bbox(f);
      if (fb[0] > bbox[2] || fb[2] < bbox[0] || fb[1] > bbox[3] || fb[3] < bbox[1]) return false;
      return turf.booleanIntersects(f, box);
    } catch {
      return false;
    }
  });
}

const effectiveCache = new Map<DatasetId, string | null>();

export async function loadLayer(id: DatasetId, bbox: Bbox, signal?: AbortSignal): Promise<LayerResult> {
  const ds = DATASETS[id];
  try {
    const { features, effective } = await fetchDataset(ds, bbox, signal);
    return { id, features, source: 'live', fetchedAt: new Date().toISOString(), effective };
  } catch (e) {
    const pack = await getPack(id);
    if (pack) {
      return {
        id,
        features: filterToBbox(pack.features, bbox),
        source: 'offline pack',
        fetchedAt: pack.fetchedAt,
        effective: pack.effective,
        error: plainError(e),
      };
    }
    return { id, features: null, source: 'unavailable', fetchedAt: null, effective: null, error: plainError(e) };
  }
}

export async function downloadPack(
  onProgress: (msg: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const ids = Object.keys(DATASETS) as DatasetId[];
  for (const id of ids) {
    const ds = DATASETS[id];
    onProgress(`${ds.title}: downloading`);
    let features: Feature[];
    let effective: string | null;
    if (ds.staticPath) {
      staticCache.delete(id);
      ({ features, effective } = await fetchDataset(ds, FLORIDA_BBOX, signal));
    } else {
      features = await queryBbox(ds, FLORIDA_BBOX, {
        signal,
        precision: 5,
        maxPages: 200,
        onPage: (n) => onProgress(`${ds.title}: ${n.toLocaleString('en-US')} features`),
      });
      effective = await fetchEffectiveDates(ds, signal);
    }
    const entry: PackEntry = { features, fetchedAt: new Date().toISOString(), effective, bbox: FLORIDA_BBOX };
    await set(packKey(id), entry);
    onProgress(`${ds.title}: saved ${features.length.toLocaleString('en-US')}`);
  }
  onProgress('Census population: downloading');
  const pop = await loadPopulation(signal, true);
  onProgress(pop.source === 'live' ? 'Census population: saved' : `Census population: not updated (${pop.error ?? 'unavailable'})`);
  onProgress('Radio frequencies: downloading');
  const fq = await loadFrequencies(signal, true);
  onProgress(fq.source === 'live' ? 'Radio frequencies: saved' : `Radio frequencies: not updated (${fq.error ?? 'unavailable'})`);
  onProgress('TFRs: downloading');
  await loadTfrs(signal);
  onProgress('Offline pack saved');
}

export async function packSummary(): Promise<{ id: DatasetId; title: string; count: number; fetchedAt: string; effective: string | null }[]> {
  const out = [];
  for (const id of Object.keys(DATASETS) as DatasetId[]) {
    const p = await getPack(id);
    if (p) out.push({ id, title: DATASETS[id].title, count: p.features.length, fetchedAt: p.fetchedAt, effective: p.effective });
  }
  return out;
}

export async function clearPack(): Promise<void> {
  await clearPopulation();
  await clearFrequencies();
  try {
    for (const k of await keys()) if (String(k).startsWith('pack:') || String(k).startsWith('tfr:')) await del(k);
  } catch {
    /* storage unavailable */
  }
}

export type { TfrSnapshot };
