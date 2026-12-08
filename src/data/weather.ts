import { dataBase } from '../native/dataBase';
import { plainError } from './errors';
import { get, set } from 'idb-keyval';
import type { LonLat } from '../geo/shapes';
import { kmhToMph, distanceNm } from '../weather/physics';
import { WX_DATA_PATH, NWS_API, OPEN_METEO_URL, SMOKE_IMAGE_SERVER } from './sources';

/**
 * Weather data for the weather check (scope section C).
 *
 * Browser-friendly sources, fetched by the app directly (each one was
 * checked from the live site's origin, Dec 7 2026):
 *   - NWS api.weather.gov gridpoint forecast: wind, gusts, visibility,
 *     ceiling, sky cover, weather (incl. smoke, haze, fog, thunder), hazards.
 *   - Open-Meteo: model winds at 10, 80, 120 and 180 m, gusts, temperature,
 *     dew point and surface pressure (for wind at altitude and density altitude).
 *     Free for non-commercial use under CC BY 4.0; attribution is shown.
 *   - NOAA NWS NDGD surface smoke forecast (mapservices.weather.noaa.gov).
 * METARs and TAFs come from aviationweather.gov, which refuses browser
 * requests from other sites, so the deploy workflow publishes them next to
 * the app as data/wx.json (scripts/fetch-data.mjs), like the TFR list.
 */

export interface Interval<T> {
  start: number;
  end: number;
  value: T;
}

export interface NwsWx {
  coverage: string | null;
  weather: string | null;
  intensity: string | null;
}

export interface NwsHazard {
  phenomenon: string;
  significance: string;
}

export interface GridForecast {
  office: string;
  updated: string;
  timeZone: string | null;
  windMph: Interval<number>[];
  gustMph: Interval<number>[];
  visSm: Interval<number>[];
  ceilingFt: Interval<number>[];
  skyPct: Interval<number>[];
  popPct: Interval<number>[];
  thunderPct: Interval<number>[];
  tempC: Interval<number>[];
  dewC: Interval<number>[];
  weather: Interval<NwsWx[]>[];
  hazards: Interval<NwsHazard[]>[];
}

export interface ModelWind {
  heightM: number;
  mph: number;
  dir: number | null;
}

export interface ModelHour {
  t: number;
  winds: ModelWind[];
  gust10Mph: number | null;
  tempC: number | null;
  dewC: number | null;
  surfacePressureHpa: number | null;
}

export interface ModelForecast {
  hours: ModelHour[];
}

export interface SmokeHour {
  start: number;
  end: number;
  ugm3: number;
}

export interface CloudLayer {
  cover: string;
  /** ft AGL at the station; null when not reported. */
  base: number | null;
}

export interface Metar {
  id: string;
  name: string;
  at: LonLat;
  elevFt: number | null;
  obsTime: number;
  raw: string;
  tempC: number | null;
  dewC: number | null;
  wdir: number | string | null;
  wspdKt: number | null;
  wgstKt: number | null;
  visSm: number | null;
  /** True when visibility was reported as "10+" or "6+" (that much or more). */
  visPlus: boolean;
  altimHpa: number | null;
  clouds: CloudLayer[];
  wx: string;
}

export interface TafPeriod {
  from: number;
  to: number;
  change: string | null;
  probability: number | null;
  wdir: number | string | null;
  wspdKt: number | null;
  wgstKt: number | null;
  visSm: number | null;
  visPlus: boolean;
  clouds: CloudLayer[];
  wx: string;
}

export interface Taf {
  id: string;
  name: string;
  at: LonLat;
  issued: number;
  validFrom: number;
  validTo: number;
  raw: string;
  periods: TafPeriod[];
}

export interface StationWx {
  metars: Metar[];
  tafs: Taf[];
  /** When the data job pulled them from aviationweather.gov (ISO), or ''. */
  fetchedAt: string;
  source: 'live' | 'saved copy' | 'unavailable';
  error?: string;
}

export interface WeatherData {
  fetchedAt: string;
  at: LonLat;
  grid: GridForecast | null;
  gridError?: string;
  model: ModelForecast | null;
  modelError?: string;
  smoke: SmokeHour[] | null;
  smokeError?: string;
  stations: StationWx;
}

// ---------- Parsing (pure, tested) ----------

/** ISO 8601 duration ("PT1H", "P1DT6H", "PT30M") to ms. */
export function isoDurationMs(d: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d);
  if (!m) return 36e5;
  const [, days, h, min, s] = m.map((x) => Number(x ?? 0));
  return ((days * 24 + h) * 60 + min) * 60000 + s * 1000;
}

/** NWS "2026-12-06T21:00:00+00:00/PT2H" to [start, end] ms. */
export function parseValidTime(v: string): [number, number] {
  const [iso, dur] = v.split('/');
  const start = Date.parse(iso);
  return [start, start + isoDurationMs(dur ?? 'PT1H')];
}

interface NwsSeries<T> {
  uom?: string;
  values?: { validTime: string; value: T | null }[];
}

function series(s: NwsSeries<number> | undefined, convert: (v: number) => number = (v) => v): Interval<number>[] {
  return (s?.values ?? [])
    .filter((x) => x.value != null && Number.isFinite(x.value))
    .map((x) => {
      const [start, end] = parseValidTime(x.validTime);
      return { start, end, value: convert(x.value as number) };
    });
}

const speedToMph = (uom?: string) => (v: number) => (/km_h/.test(uom ?? '') ? kmhToMph(v) : /m_s/.test(uom ?? '') ? v * 2.236936 : /kt|knot/i.test(uom ?? '') ? v * 1.150779 : v);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseNwsGrid(json: any, timeZone: string | null): GridForecast {
  const p = json?.properties ?? {};
  return {
    office: String(p.gridId ?? ''),
    updated: String(p.updateTime ?? ''),
    timeZone,
    windMph: series(p.windSpeed, speedToMph(p.windSpeed?.uom)),
    gustMph: series(p.windGust, speedToMph(p.windGust?.uom)),
    visSm: series(p.visibility, (m) => m / 1609.344),
    ceilingFt: series(p.ceilingHeight, (m) => m * 3.28084),
    skyPct: series(p.skyCover),
    popPct: series(p.probabilityOfPrecipitation),
    thunderPct: series(p.probabilityOfThunder),
    tempC: series(p.temperature),
    dewC: series(p.dewpoint),
    weather: (p.weather?.values ?? []).map((x: { validTime: string; value: NwsWx[] }) => {
      const [start, end] = parseValidTime(x.validTime);
      return { start, end, value: (x.value ?? []).filter((w) => w && w.weather) };
    }),
    hazards: (p.hazards?.values ?? []).map((x: { validTime: string; value: NwsHazard[] }) => {
      const [start, end] = parseValidTime(x.validTime);
      return { start, end, value: x.value ?? [] };
    }),
  };
}

const MODEL_HEIGHTS = [10, 80, 120, 180];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseOpenMeteo(json: any): ModelForecast {
  const h = json?.hourly ?? {};
  const times: number[] = h.time ?? [];
  const num = (arr: unknown[] | undefined, i: number): number | null => {
    const v = arr?.[i];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  return {
    hours: times.map((t, i) => ({
      t: t * 1000,
      winds: MODEL_HEIGHTS.map((m) => ({ heightM: m, mph: num(h[`wind_speed_${m}m`], i), dir: num(h[`wind_direction_${m}m`], i) }))
        .filter((w): w is ModelWind => w.mph != null),
      gust10Mph: num(h.wind_gusts_10m, i),
      tempC: num(h.temperature_2m, i),
      dewC: num(h.dew_point_2m, i),
      surfacePressureHpa: num(h.surface_pressure, i),
    })),
  };
}

/** AWC visibility: 7, 1.75, "10+", "6+", "1/2" -> statute miles. */
export function parseVis(v: unknown): { sm: number | null; plus: boolean } {
  if (v == null || v === '') return { sm: null, plus: false };
  if (typeof v === 'number') return { sm: v, plus: false };
  const s = String(v).trim();
  const plus = s.endsWith('+') || s.startsWith('P');
  const body = s.replace(/[+P]/g, '').replace(/SM$/i, '').trim();
  let sm: number;
  const frac = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(body);
  if (frac) sm = Number(frac[1] ?? 0) + Number(frac[2]) / Number(frac[3]);
  else sm = Number(body);
  return { sm: Number.isFinite(sm) ? sm : null, plus };
}

const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function clouds(list: any): CloudLayer[] {
  return Array.isArray(list) ? list.map((c) => ({ cover: String(c?.cover ?? ''), base: numOrNull(c?.base) })).filter((c) => c.cover) : [];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseMetar(m: any): Metar | null {
  if (!m?.icaoId || !Number.isFinite(m.lat) || !Number.isFinite(m.lon)) return null;
  const vis = parseVis(m.visib);
  return {
    id: String(m.icaoId),
    name: String(m.name ?? ''),
    at: [Number(m.lon), Number(m.lat)],
    elevFt: numOrNull(m.elev) != null ? (numOrNull(m.elev) as number) * 3.28084 : null,
    obsTime: typeof m.obsTime === 'number' ? m.obsTime * 1000 : Date.parse(m.reportTime),
    raw: String(m.rawOb ?? ''),
    tempC: numOrNull(m.temp),
    dewC: numOrNull(m.dewp),
    wdir: m.wdir ?? null,
    wspdKt: numOrNull(m.wspd),
    wgstKt: numOrNull(m.wgst),
    visSm: vis.sm,
    visPlus: vis.plus,
    altimHpa: numOrNull(m.altim),
    clouds: clouds(m.clouds),
    wx: String(m.wxString ?? ''),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseTaf(t: any): Taf | null {
  if (!t?.icaoId || !Number.isFinite(t.lat) || !Number.isFinite(t.lon)) return null;
  return {
    id: String(t.icaoId),
    name: String(t.name ?? ''),
    at: [Number(t.lon), Number(t.lat)],
    issued: Date.parse(t.issueTime),
    validFrom: Number(t.validTimeFrom) * 1000,
    validTo: Number(t.validTimeTo) * 1000,
    raw: String(t.rawTAF ?? ''),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    periods: (t.fcsts ?? []).map((f: any) => {
      const vis = parseVis(f.visib);
      return {
        from: Number(f.timeFrom) * 1000,
        to: Number(f.timeTo) * 1000,
        change: f.fcstChange ?? null,
        probability: numOrNull(f.probability),
        wdir: f.wdir ?? null,
        wspdKt: numOrNull(f.wspd),
        wgstKt: numOrNull(f.wgst),
        visSm: vis.sm,
        visPlus: vis.plus,
        clouds: clouds(f.clouds),
        wx: String(f.wxString ?? ''),
      };
    }),
  };
}

/** Latest METAR per station. */
export function latestPerStation(ms: Metar[]): Metar[] {
  const by = new Map<string, Metar>();
  for (const m of ms) {
    const cur = by.get(m.id);
    if (!cur || m.obsTime > cur.obsTime) by.set(m.id, m);
  }
  return [...by.values()];
}

/**
 * NDGD smoke getSamples response to hourly ug/m3. The service stores
 * kg/m3 (values like 1.2e-8 = 12 ug/m3). Where two model runs cover the same
 * hour, the newer run wins.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseSmokeSamples(json: any): SmokeHour[] {
  const best = new Map<number, { issued: number; h: SmokeHour }>();
  for (const s of json?.samples ?? []) {
    const a = s?.attributes ?? {};
    const start = Number(a.idp_validtime);
    const end = Number(a.idp_validendtime) || start + 36e5;
    const v = Number(s?.value);
    if (!Number.isFinite(start) || !Number.isFinite(v)) continue;
    const issued = Number(a.idp_issueddate) || 0;
    const cur = best.get(start);
    if (!cur || issued > cur.issued) best.set(start, { issued, h: { start, end, ugm3: Math.max(0, v * 1e9) } });
  }
  return [...best.values()].map((x) => x.h).sort((a, b) => a.start - b.start);
}

// ---------- Fetching ----------

async function getJson(url: string, signal?: AbortSignal, init?: RequestInit): Promise<unknown> {
  const res = await fetch(url, { ...init, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json();
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

async function loadGrid(at: LonLat, signal?: AbortSignal): Promise<GridForecast> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pt = (await getJson(`${NWS_API}/points/${round(at[1])},${round(at[0])}`, signal)) as any;
  const url = pt?.properties?.forecastGridData;
  if (!url) throw new Error('NWS has no forecast grid for this point');
  return parseNwsGrid(await getJson(url, signal), pt.properties.timeZone ?? null);
}

async function loadModel(at: LonLat, signal?: AbortSignal): Promise<ModelForecast> {
  const vars = [
    ...MODEL_HEIGHTS.flatMap((m) => [`wind_speed_${m}m`, `wind_direction_${m}m`]),
    'wind_gusts_10m',
    'temperature_2m',
    'dew_point_2m',
    'surface_pressure',
  ];
  const q = new URLSearchParams({
    latitude: String(round(at[1])),
    longitude: String(round(at[0])),
    hourly: vars.join(','),
    wind_speed_unit: 'mph',
    timeformat: 'unixtime',
    past_hours: '2',
    forecast_days: '7',
  });
  const m = parseOpenMeteo(await getJson(`${OPEN_METEO_URL}?${q}`, signal));
  if (!m.hours.length) throw new Error('Open-Meteo returned no hours');
  return m;
}

/**
 * The smoke service returns at most about 20 rasters per getSamples call and
 * skips hours when asked for a long range, so ask in 12-hour pieces.
 */
async function loadSmoke(at: LonLat, signal?: AbortSignal): Promise<SmokeHour[]> {
  const now = Date.now();
  const pieces: [number, number][] = [];
  for (let t = now - 2 * 36e5; t < now + 70 * 36e5; t += 12 * 36e5) pieces.push([t, t + 12 * 36e5]);
  const parts = await Promise.all(
    pieces.map(async ([t0, t1]) => {
      const body = new URLSearchParams({
        geometry: JSON.stringify({ x: at[0], y: at[1], spatialReference: { wkid: 4326 } }),
        geometryType: 'esriGeometryPoint',
        time: `${t0},${t1}`,
        returnFirstValueOnly: 'false',
        outFields: 'idp_validtime,idp_validendtime,idp_issueddate',
        f: 'json',
      });
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const json = (await getJson(`${SMOKE_IMAGE_SERVER}/getSamples`, signal, { method: 'POST', body })) as any;
        // A piece past the end of the forecast answers with an error; that is normal.
        if (json?.error) throw new Error(json.error.message ?? 'smoke service error');
        return { samples: json?.samples ?? [] };
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        return { samples: [], error: plainError(e) };
      }
    }),
  );
  if (parts.every((p) => p.error)) throw new Error(parts[0].error);
  return parseSmokeSamples({ samples: parts.flatMap((p) => p.samples) });
}

const STATION_KEY = 'wx:stations';

/** METARs and TAFs published by the deploy workflow, with this device's last copy as fallback. */
export async function loadStations(signal?: AbortSignal): Promise<StationWx> {
  try {
    const res = await fetch(`${dataBase()}${WX_DATA_PATH}`, { signal, cache: 'no-cache' });
    if (!res.ok) throw new Error(`METAR/TAF file HTTP ${res.status}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as any;
    if (!json.fetchedAt) throw new Error(json.error ?? 'METAR/TAF file is empty');
    const snap: StationWx = {
      metars: latestPerStation((json.metars ?? []).map(parseMetar).filter(Boolean) as Metar[]),
      tafs: (json.tafs ?? []).map(parseTaf).filter(Boolean) as Taf[],
      fetchedAt: json.fetchedAt,
      source: 'live',
      error: json.error,
    };
    try {
      await set(STATION_KEY, snap);
    } catch {
      /* storage unavailable */
    }
    return snap;
  } catch (e) {
    const msg = plainError(e);
    let saved: StationWx | undefined;
    try {
      saved = await get<StationWx>(STATION_KEY);
    } catch {
      saved = undefined;
    }
    if (saved) return { ...saved, source: 'saved copy', error: msg };
    return { metars: [], tafs: [], fetchedAt: '', source: 'unavailable', error: msg };
  }
}

const LAST_KEY = 'wx:last';

/**
 * Load every weather source for a point. A source that fails is left null
 * with its error, so the checks can say what was not checked. Offline, the
 * last copy for a point within 10 NM is used.
 */
export async function loadWeather(at: LonLat, signal?: AbortSignal): Promise<WeatherData> {
  const settle = async <T>(p: Promise<T>): Promise<{ v: T | null; err?: string }> => {
    try {
      return { v: await p };
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      return { v: null, err: plainError(e) };
    }
  };
  const [grid, model, smoke, stations] = await Promise.all([
    settle(loadGrid(at, signal)),
    settle(loadModel(at, signal)),
    settle(loadSmoke(at, signal)),
    loadStations(signal),
  ]);
  let data: WeatherData = {
    fetchedAt: new Date().toISOString(),
    at,
    grid: grid.v,
    gridError: grid.err,
    model: model.v,
    modelError: model.err,
    smoke: smoke.v,
    smokeError: smoke.err,
    stations,
  };
  if (!data.grid && !data.model) {
    let last: WeatherData | undefined;
    try {
      last = await get<WeatherData>(LAST_KEY);
    } catch {
      last = undefined;
    }
    if (last && distanceNm(last.at, at) <= 10) {
      const why = `${grid.err ?? 'no connection'}; showing the forecast saved ${new Date(last.fetchedAt).toLocaleString()}`;
      data = { ...last, stations, gridError: last.grid ? `Saved copy (${why})` : last.gridError, modelError: last.model ? `Saved copy (${why})` : last.modelError };
    }
  } else {
    try {
      await set(LAST_KEY, data);
    } catch {
      /* storage unavailable */
    }
  }
  return data;
}
