import type { Feature, FeatureCollection } from 'geojson';
import type { ArcgisDataset } from './sources';

export type Bbox = [number, number, number, number];

export interface QueryOptions {
  pageSize?: number;
  maxPages?: number;
  signal?: AbortSignal;
  /** Decimal places kept in returned coordinates. */
  precision?: number;
  onPage?: (count: number) => void;
  /** Override the rate-limit retry waits (tests). */
  retryDelaysMs?: number[];
}

/** Build an ArcGIS FeatureServer query URL for features intersecting a bbox. */
export function queryUrl(ds: ArcgisDataset, bbox: Bbox, offset: number, pageSize: number, precision = 6): string {
  const p = new URLSearchParams({
    where: ds.where ?? '1=1',
    geometry: bbox.map((n) => n.toFixed(5)).join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: ds.outFields.join(','),
    returnGeometry: 'true',
    outSR: '4326',
    geometryPrecision: String(precision),
    resultOffset: String(offset),
    resultRecordCount: String(pageSize),
    f: 'geojson',
  });
  return `${ds.layerUrl}/query?${p.toString()}`;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });

type QueryJson = FeatureCollection & {
  error?: { code?: number; message?: string };
  exceededTransferLimit?: boolean;
  properties?: { exceededTransferLimit?: boolean };
};

/** Wait times before retrying a rate-limited request, ms. */
export const RETRY_DELAYS_MS = [2000, 5000, 12000];

/**
 * Fetch one query page. The FAA ArcGIS org shares a per-minute request quota;
 * when it's used up the service answers HTTP 429, or HTTP 200 with
 * {"error":{"code":429}}. Either way, wait and try again a few times.
 */
async function fetchPage(url: string, ds: ArcgisDataset, signal?: AbortSignal, delays = RETRY_DELAYS_MS): Promise<QueryJson> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal });
    let json: QueryJson | null = null;
    if (res.ok) json = (await res.json()) as QueryJson;
    const limited = res.status === 429 || json?.error?.code === 429;
    if (limited && attempt < delays.length) {
      await sleep(delays[attempt], signal);
      continue;
    }
    if (limited) throw new Error(`${ds.title}: FAA service busy (rate limit), try again in a minute`);
    if (!res.ok || !json) throw new Error(`${ds.title}: HTTP ${res.status}`);
    if (json.error) throw new Error(`${ds.title}: ${json.error.message ?? 'query error'}`);
    return json;
  }
}

/** Fetch every feature of a dataset that intersects the bbox, following pagination. */
export async function queryBbox(ds: ArcgisDataset, bbox: Bbox, opts: QueryOptions = {}): Promise<Feature[]> {
  const pageSize = opts.pageSize ?? 1000;
  const maxPages = opts.maxPages ?? 100;
  const out: Feature[] = [];
  for (let page = 0; page < maxPages; page++) {
    const json = await fetchPage(queryUrl(ds, bbox, page * pageSize, pageSize, opts.precision), ds, opts.signal, opts.retryDelaysMs);
    const feats = (json.features ?? []).filter((f) => f.geometry);
    out.push(...feats);
    opts.onPage?.(out.length);
    const more = json.exceededTransferLimit || json.properties?.exceededTransferLimit || feats.length === pageSize;
    if (!more || feats.length === 0) break;
  }
  return out;
}

/**
 * Read the layer's description and pull out the FAA effective-date range,
 * e.g. "0901Z 29 Oct 2026 to 0901Z 24 Dec 2026".
 */
export async function fetchEffectiveDates(ds: ArcgisDataset, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(`${ds.layerUrl}?f=json`, { signal });
    if (!res.ok) return null;
    const meta = (await res.json()) as { description?: string; serviceDescription?: string };
    return parseEffective(`${meta.description ?? ''} ${meta.serviceDescription ?? ''}`);
  } catch {
    return null;
  }
}

export function parseEffective(text: string): string | null {
  const clean = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const m = clean.match(/(\d{4}Z\s+\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4})\s+(?:to|-|through)\s+(\d{4}Z\s+\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4})/);
  return m ? `${m[1]} to ${m[2]}` : null;
}

/** Parse the end date out of an effective range string, if present. */
export function effectiveEnd(range: string | null): Date | null {
  if (!range) return null;
  const parts = range.split(' to ');
  const end = parts[1]?.match(/(\d{2})(\d{2})Z\s+(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/);
  if (!end) return null;
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const mo = months.indexOf(end[4].toLowerCase());
  if (mo < 0) return null;
  return new Date(Date.UTC(Number(end[5]), mo, Number(end[3]), Number(end[1]), Number(end[2])));
}
