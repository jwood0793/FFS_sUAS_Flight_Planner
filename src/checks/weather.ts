import type { CheckResult, Finding, Status } from './types';
import { worst } from './types';
import type { LonLat } from '../geo/shapes';
import type { AircraftLimits } from '../weather/aircraft';
import type { WeatherData, Interval, Metar, Taf, TafPeriod, CloudLayer, NwsHazard, NwsWx } from '../data/weather';
import { sunTimes, windowLight, type Phase, type SunTimes, type WindowLight } from '../weather/sun';
import { windAtHeight, powerLawWind, densityAltitudeFt, stationPressureHpa, ktToMph, cToF, distanceNm, M_PER_FT } from '../weather/physics';
import { compass } from '../geo/units';

/**
 * Section C of the scope doc: the weather that decides go / no-go, judged
 * against the COA and CoW minimums and the aircraft's limits.
 *
 *   C1 current and forecast wind, gusts, visibility, ceiling, precipitation
 *   C2 visibility under 3 SM and clouds closer than 500 ft above the aircraft
 *   C3 wind against the aircraft's limits
 *   C4 sunrise, sunset, civil twilight, sunset + 30; night rules
 *   C5 wind at the planned altitude, gust spread, density altitude
 *   C6 smoke and haze
 *
 * Pure: takes already-loaded data, no network.
 */

export interface WeatherContext {
  center: LonLat;
  altitudeFt: number;
  /** Ground elevation at the site, ft MSL. */
  groundFt: number;
  start: Date;
  end: Date;
  now: Date;
  aircraft: AircraftLimits;
  /** IANA time zone for showing times (from NWS), or undefined for the device's. */
  timeZone?: string;
  /** The light the pilot picked on the Area tab, if not "auto". */
  declaredLight?: Phase;
}

export interface WeatherReport {
  overall: Status;
  checks: CheckResult[];
  sun: SunTimes;
  light: WindowLight;
}

/** METAR or TAF station farther than this is too far to stand for the site. */
export const STATION_RANGE_NM = 30;
/** Station observations count as "current conditions" for a flight starting within this long. */
export const OBS_WINDOW_MS = 2 * 36e5;
/** Wind at or above this share of the aircraft limit is a caution. */
export const WIND_CAUTION_SHARE = 0.8;
/** Gust minus sustained wind at or above this is a caution (gusty, turbulent). */
export const GUST_SPREAD_CAUTION_MPH = 12;
/** Temperatures within this of an aircraft limit are a caution. */
export const TEMP_MARGIN_F = 5;
/** Smoke (PM2.5, ug/m3): haze likely; heavy enough to bring visibility near or under 3 SM. */
export const SMOKE_HAZE_UG = 35.5;
export const SMOKE_HEAVY_UG = 125.5;

const MIN_VIS_SM = 3;
const CLOUD_CLEARANCE_FT = 500;

// ---------- formatting ----------

export function fmtTime(d: Date | null | undefined, tz?: string): string {
  if (!d) return 'none';
  try {
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz });
  } catch {
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
}

const mph = (v: number) => `${Math.round(v)} mph`;
const fmtVis = (sm: number, plus = false) => `${sm >= 1 ? Math.round(sm * 10) / 10 : sm.toFixed(2)}${plus ? '+' : ''} SM`;
const pct = (v: number) => `${Math.round(v)}%`;

// ---------- helpers ----------

/** Intervals that overlap [s, e]. */
export function overlapping<T>(xs: Interval<T>[] | undefined, s: number, e: number): Interval<T>[] {
  return (xs ?? []).filter((x) => x.end > s && x.start <= e);
}

const maxOf = (xs: Interval<number>[]) => (xs.length ? Math.max(...xs.map((x) => x.value)) : null);
const minOf = (xs: Interval<number>[]) => (xs.length ? Math.min(...xs.map((x) => x.value)) : null);

function nearest<T extends { at: LonLat }>(list: T[], at: LonLat, filter: (x: T) => boolean = () => true): { x: T; nm: number } | null {
  let best: { x: T; nm: number } | null = null;
  for (const x of list) {
    if (!filter(x)) continue;
    const nm = distanceNm(at, x.at);
    if (nm <= STATION_RANGE_NM && (!best || nm < best.nm)) best = { x, nm };
  }
  return best;
}

const where = (st: { id: string; at: LonLat }, nm: number, from: LonLat) =>
  `${st.id} (${nm < 1 ? 'on site' : `${Math.round(nm)} NM ${compass(bearing(from, st.at))}`})`;

function bearing(a: LonLat, b: LonLat): number {
  const r = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r);
  const x = Math.cos(a[1] * r) * Math.sin(b[1] * r) - Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r);
  return Math.atan2(y, x) / r;
}

/** Lowest broken, overcast or obscured layer (a ceiling), ft AGL. */
export function ceilingOf(clouds: CloudLayer[]): number | null {
  const c = clouds.filter((l) => /^(BKN|OVC|OVX|VV)$/.test(l.cover) && l.base != null).map((l) => l.base as number);
  return c.length ? Math.min(...c) : null;
}

/** Lowest few or scattered layer, ft AGL. */
function lowestOpenLayer(clouds: CloudLayer[]): number | null {
  const c = clouds.filter((l) => /^(FEW|SCT)$/.test(l.cover) && l.base != null).map((l) => l.base as number);
  return c.length ? Math.min(...c) : null;
}

/** TAF periods in force during [s, e]. FM and BECMG lines replace the base; TEMPO and PROB lines are possible changes. */
export function tafPeriodsFor(taf: Taf, s: number, e: number): { prevailing: TafPeriod[]; possible: TafPeriod[] } {
  const inWin = taf.periods.filter((p) => p.to > s && p.from <= e);
  const temp = (p: TafPeriod) => p.change === 'TEMPO' || p.change === 'PROB' || (p.probability ?? 0) > 0;
  return { prevailing: inWin.filter((p) => !temp(p)), possible: inWin.filter(temp) };
}

const isObsCurrent = (ctx: WeatherContext) => ctx.start.getTime() - ctx.now.getTime() <= OBS_WINDOW_MS && ctx.end.getTime() >= ctx.now.getTime() - 36e5;

function windWord(speed: number, a: AircraftLimits): Status {
  if (speed > a.maxWindMph) return a.windIsGuide ? 'caution' : 'stop';
  if (speed >= a.maxWindMph * WIND_CAUTION_SHARE) return 'caution';
  return 'clear';
}

/** Detail line for a wind over a guide value (no published limit). */
const overGuide = (speed: number, a: AircraftLimits) =>
  a.windIsGuide && speed > a.maxWindMph
    ? `Above the ${mph(a.maxWindMph)} caution point for the ${a.name}. The manufacturer publishes no wind limit, so this is not a no-go; judge the aircraft's handling.`
    : undefined;

function forecastReaches(data: WeatherData, ctx: WeatherContext): boolean {
  const e = ctx.end.getTime();
  const lastGrid = data.grid ? Math.max(0, ...data.grid.windMph.map((x) => x.end)) : 0;
  const lastModel = data.model?.hours.length ? data.model.hours[data.model.hours.length - 1].t + 36e5 : 0;
  return Math.max(lastGrid, lastModel) >= e;
}

// ---------- C4: daylight ----------

export function checkDaylight(ctx: WeatherContext): CheckResult & { sun: SunTimes; light: WindowLight } {
  const [lon, lat] = ctx.center;
  const sun = sunTimes(ctx.start, lat, lon);
  const light = windowLight(ctx.start, ctx.end, lat, lon);
  const tz = ctx.timeZone;
  const base = { id: 'daylight', title: 'Daylight and night rules', rules: ['CFR-1.1-night', 'COA-E', 'CoW-12', 'CFR-107.29', 'FFS-PMS250'], sun, light };
  const times: Finding = {
    status: 'clear',
    text: `Civil dawn ${fmtTime(sun.civilDawn, tz)} · Sunrise ${fmtTime(sun.sunrise, tz)} · Sunset ${fmtTime(sun.sunset, tz)} · Civil dusk ${fmtTime(sun.civilDusk, tz)}`,
    detail: `Sunset + 30 min (PMS 250, out-of-district requests): ${fmtTime(sun.sunsetPlus30, tz)}.`,
  };
  const phaseText = { day: 'daylight', twilight: 'civil twilight', night: 'night' } as const;
  const parts = light.parts.map((p) => `${phaseText[p.phase]} ${fmtTime(p.from, tz)} to ${fmtTime(p.to, tz)}`).join(', then ');
  const findings: Finding[] = [times];
  let status: Status = 'clear';
  let summary = `The planned window (${fmtTime(ctx.start, tz)} to ${fmtTime(ctx.end, tz)}) is in daylight.`;
  if (light.worst === 'twilight') {
    status = 'caution';
    summary = `Part of the planned window is in civil twilight: ${parts}.`;
    findings.push({
      status: 'caution',
      text: 'Civil twilight: anti-collision lights visible 3 SM, and documented night training for the PIC and any VO under the CoW (12).',
      detail: 'Under Part 107, anti-collision lights visible 3 SM are needed in civil twilight too (107.29). The COA night rules (E) start at the end of civil twilight.',
    });
  } else if (light.worst === 'night') {
    status = 'caution';
    summary = `Part of the planned window is at night: ${parts}.`;
    findings.push({
      status: 'caution',
      text: 'Night: at least one VO under the COA (E.1), documented night training for the PIC and VO, anti-collision lights visible 3 SM plus position lights (COA E.3, CoW 12).',
      detail: 'Night is the time between the end of evening civil twilight and the beginning of morning civil twilight (14 CFR 1.1). Under POL V.1.k a night flight needs a two-person crew, and a trainee needs direct supervision (V.1.l).',
    });
  }
  if (ctx.declaredLight && ctx.declaredLight !== light.worst) {
    const rank = { day: 0, twilight: 1, night: 2 };
    const under = rank[ctx.declaredLight] < rank[light.worst];
    findings.push({
      status: under ? 'caution' : 'clear',
      text: `The Light setting on the Area tab says ${phaseText[ctx.declaredLight]}, but the sun says ${phaseText[light.worst]} for the planned window.`,
      detail: under ? 'The authorization check is using your setting. Set Light to "From planned time" or change it to match.' : undefined,
    });
    if (under) status = worst([status, 'caution']);
  }
  return { ...base, status, summary, findings, dataNote: 'Computed on this device from the sun position (NOAA solar equations); no network needed.' };
}

// ---------- C1, C3: surface wind ----------

export function checkSurfaceWind(ctx: WeatherContext, data: WeatherData): CheckResult {
  const base = { id: 'wind-surface', title: 'Surface wind and gusts', rules: ['MFR-limits', 'POL-V2a3'] };
  const s = ctx.start.getTime();
  const e = ctx.end.getTime();
  const lim = ctx.aircraft.maxWindMph;
  const findings: Finding[] = [];
  const statuses: Status[] = [];
  let summary = '';

  const g = data.grid;
  const wind = g ? maxOf(overlapping(g.windMph, s, e)) : null;
  const gust = g ? maxOf(overlapping(g.gustMph, s, e)) : null;
  if (wind != null) {
    const top = Math.max(wind, gust ?? 0);
    const st = windWord(top, ctx.aircraft);
    statuses.push(st);
    summary = `Forecast up to ${mph(wind)}${gust != null && gust > wind ? `, gusts ${mph(gust)}` : ''}. ${ctx.aircraft.name} limit ${mph(lim)}.`;
    findings.push({
      status: st,
      text: `NWS point forecast for the window: wind up to ${mph(wind)}${gust != null ? `, gusts up to ${mph(gust)}` : ''} (10 m above ground).`,
      detail: overGuide(top, ctx.aircraft) ?? (st === 'stop' ? `Above the ${ctx.aircraft.name} limit of ${mph(lim)}. Wait for lighter wind or change aircraft.` : st === 'caution' ? `Within ${Math.round((1 - WIND_CAUTION_SHARE) * 100)}% of the ${mph(lim)} limit. Plan for less endurance and a downwind recovery.` : undefined),
    });
    if (gust != null && gust - wind >= GUST_SPREAD_CAUTION_MPH) {
      statuses.push('caution');
      findings.push({ status: 'caution', text: `Gusty: gusts run ${mph(gust - wind)} above the sustained wind. Expect turbulence near trees and structures.` });
    }
  }

  const obs = nearest(data.stations.metars, ctx.center);
  if (obs && isObsCurrent(ctx)) {
    const m = obs.x;
    if (m.wspdKt != null) {
      const w = ktToMph(m.wspdKt);
      const gs = m.wgstKt != null ? ktToMph(m.wgstKt) : null;
      const st = windWord(Math.max(w, gs ?? 0), ctx.aircraft);
      statuses.push(st);
      findings.push({
        status: st,
        text: `Now at ${where(m, obs.nm, ctx.center)}: ${m.wdir === 'VRB' ? 'variable' : m.wdir != null ? `from ${m.wdir}°` : ''} ${mph(w)}${gs != null ? ` gusting ${mph(gs)}` : ''} (${Math.round(m.wspdKt)}${m.wgstKt != null ? `G${Math.round(m.wgstKt)}` : ''} kt), observed ${fmtTime(new Date(m.obsTime), ctx.timeZone)}.`,
      });
      if (!summary) summary = `Now ${mph(w)}${gs != null ? ` gusting ${mph(gs)}` : ''} at ${m.id}. ${ctx.aircraft.name} limit ${mph(lim)}.`;
    }
  }

  if (!statuses.length) {
    return {
      ...base,
      status: 'unknown',
      summary: forecastReaches(data, ctx) || !g ? 'No wind forecast or nearby observation. Check wind on site before launch.' : 'The forecast does not reach the planned time yet.',
      findings: data.gridError ? [{ status: 'unknown', text: `NWS forecast: ${data.gridError}` }] : [],
    };
  }
  return { ...base, status: worst(statuses), summary, findings, dataNote: 'NWS api.weather.gov point forecast; METAR from aviationweather.gov via the app\'s data job.' };
}

// ---------- C5: wind at altitude ----------

export function checkWindAloft(ctx: WeatherContext, data: WeatherData): CheckResult {
  const base = { id: 'wind-aloft', title: `Wind at ${ctx.altitudeFt} ft AGL`, rules: ['MFR-limits', 'POL-V2a3'] };
  const s = ctx.start.getTime();
  const e = ctx.end.getTime();
  const lim = ctx.aircraft.maxWindMph;
  const hM = Math.max(10, ctx.altitudeFt * M_PER_FT);

  const hours = (data.model?.hours ?? []).filter((h) => h.t + 36e5 > s && h.t <= e);
  if (hours.length) {
    let top = { speed: -1, gust: -1, dir: null as number | null, t: 0, spread: 0 };
    for (const h of hours) {
      const sp = windAtHeight(h.winds, hM);
      if (sp == null) continue;
      const w10 = h.winds.find((w) => w.heightM === 10)?.mph ?? null;
      const spread = h.gust10Mph != null && w10 != null ? Math.max(0, h.gust10Mph - w10) : 0;
      const gust = sp + spread;
      if (gust > top.gust) {
        const near = [...h.winds].sort((a, b) => Math.abs(a.heightM - hM) - Math.abs(b.heightM - hM))[0];
        top = { speed: sp, gust, dir: near?.dir ?? null, t: h.t, spread };
      }
    }
    if (top.speed >= 0) {
      const st = windWord(top.gust, ctx.aircraft);
      const findings: Finding[] = [
        {
          status: st,
          text: `Model wind at ${ctx.altitudeFt} ft: up to ${mph(top.speed)}${top.dir != null ? ` from ${compass(top.dir)} (${Math.round(top.dir)}°)` : ''}, gusts near ${mph(top.gust)}, around ${fmtTime(new Date(top.t), ctx.timeZone)}.`,
          detail:
            overGuide(top.gust, ctx.aircraft) ??
            (st === 'stop'
              ? `Above the ${ctx.aircraft.name} limit of ${mph(lim)}. Fly lower, wait, or change aircraft.`
              : st === 'caution'
                ? `Within ${Math.round((1 - WIND_CAUTION_SHARE) * 100)}% of the ${mph(lim)} limit. Wind at altitude is often much stronger than on the ground; check return-to-home into the wind.`
                : 'Wind usually strengthens with height. Watch the aircraft\'s wind warnings in flight.'),
        },
      ];
      if (top.spread >= GUST_SPREAD_CAUTION_MPH) findings.push({ status: 'caution', text: `Gust spread ${mph(top.spread)} near the surface: expect bumpy air on climb-out and landing.` });
      return {
        ...base,
        status: worst(findings.map((f) => f.status)),
        summary: `Up to ${mph(top.speed)}, gusts near ${mph(top.gust)} at ${ctx.altitudeFt} ft. ${ctx.aircraft.name} limit ${mph(lim)}.`,
        findings,
        dataNote: 'Open-Meteo model winds (HRRR/GFS blend) at 10, 80, 120 and 180 m, interpolated to your altitude. Gusts aloft are estimated by adding the surface gust spread. Weather data by Open-Meteo.com (CC BY 4.0).',
      };
    }
  }

  // Fallback: estimate from the NWS surface wind with the 1/7 power law.
  const g = data.grid;
  const wind = g ? maxOf(overlapping(g.windMph, s, e)) : null;
  const gust = g ? maxOf(overlapping(g.gustMph, s, e)) : null;
  if (wind != null) {
    const est = powerLawWind(wind, 10, hM);
    const estG = Math.max(est, gust != null ? powerLawWind(gust, 10, hM) : est);
    const st = windWord(estG, ctx.aircraft);
    return {
      ...base,
      status: st === 'clear' ? 'caution' : st,
      summary: `Estimated ${mph(est)}, gusts near ${mph(estG)} at ${ctx.altitudeFt} ft (model winds unavailable). Limit ${mph(lim)}.`,
      findings: [
        {
          status: st === 'clear' ? 'caution' : st,
          text: `Estimated from the surface forecast with a standard wind profile: about ${mph(est)}, gusts near ${mph(estG)}.`,
          detail: `Model winds aloft could not be loaded${data.modelError ? ` (${data.modelError})` : ''}. Real wind at altitude can be much stronger; climb in steps and watch the aircraft's wind warnings.`,
        },
      ],
    };
  }
  return {
    ...base,
    status: 'unknown',
    summary: 'No model or forecast wind for the planned time. Check wind at altitude with a test hover and climb.',
    findings: data.modelError ? [{ status: 'unknown', text: `Model winds: ${data.modelError}` }] : [],
  };
}

// ---------- C5: density altitude and temperature ----------

export function checkDensity(ctx: WeatherContext, data: WeatherData): CheckResult {
  const base = { id: 'density', title: 'Density altitude and temperature', rules: ['MFR-limits'] };
  const s = ctx.start.getTime();
  const e = ctx.end.getTime();
  const a = ctx.aircraft;
  const samples: { tempC: number; dewC: number | null; pHpa: number; src: string }[] = [];

  for (const h of (data.model?.hours ?? []).filter((h) => h.t + 36e5 > s && h.t <= e)) {
    if (h.tempC != null && h.surfacePressureHpa != null) samples.push({ tempC: h.tempC, dewC: h.dewC, pHpa: h.surfacePressureHpa, src: 'model' });
  }
  if (!samples.length && data.grid) {
    const t = maxOf(overlapping(data.grid.tempC, s, e));
    const d = maxOf(overlapping(data.grid.dewC, s, e));
    const obs = nearest(data.stations.metars, ctx.center, (m) => m.altimHpa != null);
    const p = stationPressureHpa(obs?.x.altimHpa ?? 1013.25, ctx.groundFt);
    if (t != null) samples.push({ tempC: t, dewC: d, pHpa: p, src: obs ? `NWS forecast, ${obs.x.id} altimeter` : 'NWS forecast, standard pressure' });
  }
  if (!samples.length && isObsCurrent(ctx)) {
    const obs = nearest(data.stations.metars, ctx.center, (m) => m.tempC != null && m.altimHpa != null);
    if (obs) samples.push({ tempC: obs.x.tempC as number, dewC: obs.x.dewC, pHpa: stationPressureHpa(obs.x.altimHpa as number, ctx.groundFt), src: `METAR ${obs.x.id}` });
  }
  if (!samples.length) {
    return { ...base, status: 'unknown', summary: 'No temperature or pressure for the planned time. Check the aircraft\'s temperature limits on site.', findings: [] };
  }

  const maxT = Math.max(...samples.map((x) => x.tempC));
  const minT = Math.min(...samples.map((x) => x.tempC));
  const daSite = Math.max(...samples.map((x) => densityAltitudeFt(x.pHpa, x.tempC, x.dewC)));
  const daTop = daSite + ctx.altitudeFt;
  const findings: Finding[] = [];

  const hiF = cToF(maxT);
  const loF = cToF(minT);
  let tStatus: Status = 'clear';
  if (hiF > a.maxTempF || loF < a.minTempF) tStatus = 'stop';
  else if (hiF > a.maxTempF - TEMP_MARGIN_F || loF < a.minTempF + TEMP_MARGIN_F) tStatus = 'caution';
  findings.push({
    status: tStatus,
    text: `Temperature ${Math.round(loF) === Math.round(hiF) ? `${Math.round(hiF)}°F` : `${Math.round(loF)} to ${Math.round(hiF)}°F`}. ${a.name} operates ${a.minTempF} to ${a.maxTempF}°F.`,
    detail: tStatus === 'stop' ? 'Outside the aircraft\'s operating range.' : tStatus === 'caution' ? 'Close to the aircraft limit. Keep batteries shaded or warm, and watch battery temperature warnings.' : undefined,
  });

  let daStatus: Status = 'clear';
  if (daTop > a.maxDensityAltFt) daStatus = 'stop';
  else if (daTop > a.maxDensityAltFt * WIND_CAUTION_SHARE) daStatus = 'caution';
  findings.push({
    status: daStatus,
    text: `Density altitude about ${Math.round(daSite / 10) * 10} ft at the site, ${Math.round(daTop / 10) * 10} ft at ${ctx.altitudeFt} ft AGL. ${a.name} ceiling ${a.maxDensityAltFt.toLocaleString('en-US')} ft.`,
    detail:
      daSite >= 2000
        ? 'Hot, humid air: props make less lift, so expect shorter flight times and slower climbs, especially with a payload.'
        : 'Little effect on performance.',
  });
  return {
    ...base,
    status: worst(findings.map((f) => f.status)),
    summary: `${Math.round(hiF)}°F, density altitude about ${Math.round(daSite / 10) * 10} ft at the site.`,
    findings,
    dataNote: `From ${samples[0].src === 'model' ? 'Open-Meteo model temperature, dew point and surface pressure' : samples[0].src}. Humidity counted (virtual temperature).`,
  };
}

// ---------- C1, C2: visibility and clouds ----------

function judgeVisClouds(visSm: number | null, visPlus: boolean, clouds: CloudLayer[], altFt: number, hard: boolean): { status: Status; notes: string[] } {
  const notes: string[] = [];
  const statuses: Status[] = [];
  const bad: Status = hard ? 'stop' : 'caution';
  if (visSm != null) {
    if (visSm < MIN_VIS_SM) {
      statuses.push(bad);
      notes.push(`visibility ${fmtVis(visSm)} is under the 3 SM minimum`);
    } else statuses.push('clear');
  }
  const need = altFt + CLOUD_CLEARANCE_FT;
  const ceil = ceilingOf(clouds);
  if (ceil != null && ceil < need) {
    statuses.push(bad);
    notes.push(`ceiling ${ceil.toLocaleString('en-US')} ft is below the ${need.toLocaleString('en-US')} ft needed to stay 500 ft below the clouds at ${altFt} ft`);
  }
  const open = lowestOpenLayer(clouds);
  if (open != null && open < need) {
    statuses.push('caution');
    notes.push(`scattered or few clouds at ${open.toLocaleString('en-US')} ft: stay 500 ft below and 2,000 ft horizontally from them`);
  }
  void visPlus;
  return { status: worst(statuses), notes };
}

function cloudText(clouds: CloudLayer[]): string {
  if (!clouds.length) return 'no clouds reported';
  return clouds.map((c) => (c.base != null ? `${c.cover} ${c.base.toLocaleString('en-US')} ft` : c.cover)).join(', ');
}

export function checkVisibility(ctx: WeatherContext, data: WeatherData): CheckResult {
  const base = { id: 'visibility', title: 'Visibility and clouds', rules: ['COA-B5', 'CoW-17', 'CoW-18', 'CFR-107.51cd'] };
  const s = ctx.start.getTime();
  const e = ctx.end.getTime();
  const findings: Finding[] = [];

  const obs = nearest(data.stations.metars, ctx.center);
  if (obs && isObsCurrent(ctx)) {
    const m: Metar = obs.x;
    const j = judgeVisClouds(m.visSm, m.visPlus, m.clouds, ctx.altitudeFt, true);
    findings.push({
      status: j.status,
      text: `Now at ${where(m, obs.nm, ctx.center)}: visibility ${m.visSm != null ? fmtVis(m.visSm, m.visPlus) : 'not reported'}, ${cloudText(m.clouds)}${m.wx ? `, ${m.wx}` : ''}.`,
      detail: [j.notes.join('; '), m.raw].filter(Boolean).join('. '),
    });
  }

  const tafHit = nearest(data.stations.tafs, ctx.center, (t) => t.validTo > s && t.validFrom <= e);
  if (tafHit) {
    const t = tafHit.x;
    const { prevailing, possible } = tafPeriodsFor(t, s, e);
    const pj = prevailing.map((p) => ({ p, j: judgeVisClouds(p.visSm, p.visPlus, p.clouds, ctx.altitudeFt, true) }));
    const qj = possible.map((p) => ({ p, j: judgeVisClouds(p.visSm, p.visPlus, p.clouds, ctx.altitudeFt, false) }));
    const all = [...pj, ...qj];
    const st = worst(all.map((x) => x.j.status));
    const worstVis = Math.min(...prevailing.map((p) => p.visSm ?? 99));
    const ceilings = prevailing.map((p) => ceilingOf(p.clouds)).filter((c): c is number => c != null);
    findings.push({
      status: st,
      text: `TAF ${where(t, tafHit.nm, ctx.center)} for the window: visibility ${worstVis < 99 ? `${fmtVis(worstVis)}${prevailing.every((p) => p.visPlus || (p.visSm ?? 0) >= 6) ? '+' : ''}` : 'not given'}, ${ceilings.length ? `lowest ceiling ${Math.min(...ceilings).toLocaleString('en-US')} ft` : 'no ceiling'}${possible.length ? `; ${possible.length} TEMPO/PROB change${possible.length === 1 ? '' : 's'}` : ''}.`,
      detail: [...all.flatMap((x) => x.j.notes.map((n) => `${x.p.change === 'TEMPO' || x.p.change === 'PROB' ? `${x.p.change}${x.p.probability ? ` ${x.p.probability}%` : ''}: ` : ''}${n}`)), t.raw].join('. '),
    });
  }

  const g = data.grid;
  if (g) {
    const vis = minOf(overlapping(g.visSm, s, e));
    const ceil = minOf(overlapping(g.ceilingFt, s, e));
    if (vis != null || ceil != null) {
      const clouds: CloudLayer[] = ceil != null ? [{ cover: 'BKN', base: Math.round(ceil / 100) * 100 }] : [];
      const j = judgeVisClouds(vis, false, clouds, ctx.altitudeFt, false);
      findings.push({
        status: j.status,
        text: `NWS point forecast: lowest visibility ${vis != null ? fmtVis(vis) : 'not given'}, lowest ceiling ${ceil != null ? `${(Math.round(ceil / 100) * 100).toLocaleString('en-US')} ft` : 'none'}.`,
        detail: j.notes.length ? `${j.notes.join('; ')}.` : undefined,
      });
    }
  }

  if (!findings.length) {
    return {
      ...base,
      status: 'unknown',
      summary: 'No observation or forecast of visibility and clouds for the planned time. Confirm 3 SM visibility from the control station.',
      findings: data.gridError ? [{ status: 'unknown', text: `NWS forecast: ${data.gridError}` }] : [],
    };
  }
  const status = worst(findings.map((f) => f.status));
  const summary = {
    clear: 'At least 3 SM and clouds well above the planned altitude.',
    caution: 'Visibility or clouds may get close to the minimums. Confirm 3 SM and 500 ft below clouds on site.',
    stop: 'Below the 3 SM visibility or 500 ft cloud clearance minimum for part of the window.',
    unknown: 'Not checked.',
  }[status];
  return {
    ...base,
    status,
    summary,
    findings,
    dataNote: `Cloud heights are above the reporting station's ground. TAFs describe 5 SM around the airport. The rule is what you see from the control station. METAR/TAF ${data.stations.source === 'live' ? `pulled ${data.stations.fetchedAt ? fmtTime(new Date(data.stations.fetchedAt), ctx.timeZone) : ''}` : data.stations.source}.`,
  };
}

// ---------- C1: rain, storms, advisories ----------

const HAZARD_NAMES: Record<string, string> = {
  'FG.Y': 'Dense Fog Advisory',
  'SM.Y': 'Dense Smoke Advisory',
  'WI.Y': 'Wind Advisory',
  'HW.A': 'High Wind Watch',
  'HW.W': 'High Wind Warning',
  'FW.A': 'Fire Weather Watch',
  'FW.W': 'Red Flag Warning',
  'SV.A': 'Severe Thunderstorm Watch',
  'SV.W': 'Severe Thunderstorm Warning',
  'TO.A': 'Tornado Watch',
  'TO.W': 'Tornado Warning',
  'TR.A': 'Tropical Storm Watch',
  'TR.W': 'Tropical Storm Warning',
  'HU.A': 'Hurricane Watch',
  'HU.W': 'Hurricane Warning',
  'FA.A': 'Flood Watch',
  'FF.W': 'Flash Flood Warning',
  'HT.Y': 'Heat Advisory',
  'EH.W': 'Extreme Heat Warning',
  'FZ.W': 'Freeze Warning',
  'FR.Y': 'Frost Advisory',
  'AS.Y': 'Air Stagnation Advisory',
};
export const hazardName = (h: NwsHazard) => HAZARD_NAMES[`${h.phenomenon}.${h.significance}`] ?? `${h.phenomenon}.${h.significance} hazard`;

const COVERAGE_RANK: Record<string, number> = { slight_chance: 1, isolated: 1, patchy: 1, chance: 2, scattered: 2, areas: 2, likely: 3, numerous: 3, occasional: 3, definite: 4, widespread: 4, frequent: 4 };
const wxLabel = (w: NwsWx) => `${(w.coverage ?? '').replace(/_/g, ' ')} ${(w.intensity && w.intensity !== 'moderate' ? `${w.intensity} ` : '') + (w.weather ?? '').replace(/_/g, ' ')}`.trim();

export function checkPrecip(ctx: WeatherContext, data: WeatherData): CheckResult {
  const base = { id: 'precip', title: 'Rain, storms and advisories', rules: ['MFR-limits', 'POL-V2a3'] };
  const s = ctx.start.getTime();
  const e = ctx.end.getTime();
  const findings: Finding[] = [];
  const g = data.grid;

  if (g) {
    const hazards = new Map<string, NwsHazard>();
    for (const iv of overlapping(g.hazards, s, e)) for (const h of iv.value) hazards.set(`${h.phenomenon}.${h.significance}`, h);
    for (const h of hazards.values()) {
      const warn = h.significance === 'W';
      findings.push({
        status: warn && /^(TO|SV|HU|TR|HW|EW)$/.test(h.phenomenon) ? 'stop' : 'caution',
        text: `${hazardName(h)} in effect for the area during the window.`,
        link: { href: `https://forecast.weather.gov/MapClick.php?lat=${ctx.center[1].toFixed(4)}&lon=${ctx.center[0].toFixed(4)}`, label: 'NWS forecast and alerts' },
      });
    }
    const wx = new Map<string, NwsWx>();
    for (const iv of overlapping(g.weather, s, e)) for (const w of iv.value) {
      const k = w.weather ?? '';
      const cur = wx.get(k);
      if (!cur || (COVERAGE_RANK[w.coverage ?? ''] ?? 0) > (COVERAGE_RANK[cur.coverage ?? ''] ?? 0)) wx.set(k, w);
    }
    const thunder = maxOf(overlapping(g.thunderPct, s, e));
    const pop = maxOf(overlapping(g.popPct, s, e));
    const ts = wx.get('thunderstorms');
    if (ts || (thunder ?? 0) >= 15) {
      findings.push({
        status: 'caution',
        text: `Thunderstorms possible${ts ? ` (${wxLabel(ts)})` : ''}${thunder != null ? `, ${pct(thunder)} chance of thunder` : ''}.`,
        detail: 'Lightning and outflow gusts can arrive well ahead of a storm. Land when thunder is heard or the aircraft reports gusts.',
      });
    }
    const wet = [...wx.values()].filter((w) => /rain|drizzle|showers|snow|sleet|freezing/.test(w.weather ?? '') && w.weather !== 'thunderstorms');
    if (wet.length || (pop ?? 0) >= 30) {
      const noIp = !ctx.aircraft.ipRating;
      findings.push({
        status: noIp || (pop ?? 0) >= 50 ? 'caution' : 'clear',
        text: `${wet.length ? wet.map(wxLabel).join(', ') : 'Precipitation possible'}${pop != null ? `, ${pct(pop)} chance` : ''}.`,
        detail: noIp ? `${ctx.aircraft.name} has no water resistance rating. Do not fly in rain.` : `${ctx.aircraft.name} is rated for ${ctx.aircraft.ipRating}, which is not waterproof. Avoid heavy rain.`,
      });
    }
    const fog = wx.get('fog') ?? wx.get('freezing_fog');
    if (fog) findings.push({ status: 'caution', text: `Fog in the forecast (${wxLabel(fog)}). Check visibility on site.` });
    if (!findings.length) findings.push({ status: 'clear', text: `No rain, storms or advisories in the forecast for the window${pop != null ? ` (${pct(pop)} chance of precipitation)` : ''}.` });
  }

  const obs = nearest(data.stations.metars, ctx.center);
  if (obs && isObsCurrent(ctx) && obs.x.wx) {
    const ts = /TS/.test(obs.x.wx);
    findings.push({
      status: ts || /RA|DZ|SN|PL|GR|GS|FG/.test(obs.x.wx) ? 'caution' : 'clear',
      text: `Now at ${where(obs.x, obs.nm, ctx.center)}: ${obs.x.wx}${ts ? ' (thunderstorm)' : ''}.`,
    });
  }

  if (!findings.length) {
    return { ...base, status: 'unknown', summary: 'No forecast for rain, storms or advisories. Check the NWS forecast before launch.', findings: data.gridError ? [{ status: 'unknown', text: `NWS forecast: ${data.gridError}` }] : [] };
  }
  const status = worst(findings.map((f) => f.status));
  return {
    ...base,
    status,
    summary: status === 'clear' ? 'No rain, storms or weather advisories expected.' : findings.filter((f) => f.status !== 'clear').map((f) => f.text).join(' '),
    findings,
    dataNote: 'NWS api.weather.gov point forecast and active hazards for the forecast grid cell.',
  };
}

// ---------- C6: smoke ----------

export function checkSmoke(ctx: WeatherContext, data: WeatherData): CheckResult {
  const base = { id: 'smoke', title: 'Smoke and haze', rules: ['COA-B5', 'CoW-17', 'CFR-107.51cd', 'CFR-107.31', 'POL-V2a3'] };
  const s = ctx.start.getTime();
  const e = ctx.end.getTime();
  const findings: Finding[] = [];

  const hours = (data.smoke ?? []).filter((h) => h.end > s && h.start <= e);
  if (hours.length) {
    const peak = hours.reduce((a, b) => (b.ugm3 > a.ugm3 ? b : a));
    const v = peak.ugm3;
    let st: Status = 'clear';
    let txt = 'little or no smoke';
    let detail: string | undefined;
    if (v >= SMOKE_HEAVY_UG) {
      st = 'caution';
      txt = 'heavy smoke';
      detail = 'Heavy enough to bring visibility near or under 3 SM. Confirm visibility from the control station, and keep the aircraft close enough to see through the smoke.';
    } else if (v >= SMOKE_HAZE_UG) {
      st = 'caution';
      txt = 'noticeable smoke haze';
      detail = 'Haze can make a small aircraft hard to see well before visibility drops under 3 SM. Consider a VO or a shorter range.';
    } else if (v >= 12) txt = 'light smoke';
    findings.push({
      status: st,
      text: `Near-surface smoke forecast: ${txt}, peak about ${Math.round(v)} µg/m³ around ${fmtTime(new Date(peak.start), ctx.timeZone)}.`,
      detail,
    });
  } else if (data.smoke && data.smoke.length) {
    findings.push({ status: 'unknown', text: 'The smoke forecast does not reach the planned time yet (it runs about 48 hours ahead).' });
  }

  const g = data.grid;
  if (g) {
    const hz = new Set<string>();
    for (const iv of overlapping(g.weather, s, e)) for (const w of iv.value) if (/smoke|haze|blowing_dust|dust/.test(w.weather ?? '')) hz.add(wxLabel(w));
    for (const iv of overlapping(g.hazards, s, e)) for (const h of iv.value) if (h.phenomenon === 'SM') hz.add(hazardName(h));
    if (hz.size) findings.push({ status: 'caution', text: `NWS forecast mentions ${[...hz].join(', ')}.` });
  }

  const obs = nearest(data.stations.metars, ctx.center);
  if (obs && isObsCurrent(ctx) && /FU|HZ|DU/.test(obs.x.wx)) {
    findings.push({
      status: (obs.x.visSm ?? 10) < MIN_VIS_SM ? 'stop' : 'caution',
      text: `Now at ${where(obs.x, obs.nm, ctx.center)}: ${obs.x.wx.replace('FU', 'FU (smoke)').replace('HZ', 'HZ (haze)')}, visibility ${obs.x.visSm != null ? fmtVis(obs.x.visSm, obs.x.visPlus) : 'not reported'}.`,
    });
  }

  if (!findings.length) {
    return {
      ...base,
      status: 'unknown',
      summary: 'Smoke forecast unavailable. Judge smoke and visibility on site.',
      findings: data.smokeError ? [{ status: 'unknown', text: `Smoke forecast: ${data.smokeError}` }] : [],
    };
  }
  const status = worst(findings.map((f) => f.status));
  return {
    ...base,
    status,
    summary:
      status === 'clear'
        ? 'No significant smoke forecast. Smoke from the burn or fire you are flying is not in the forecast.'
        : status === 'unknown'
          ? 'No smoke forecast for the planned time. Judge smoke and visibility on site.'
          : 'Smoke or haze may cut visibility. Confirm 3 SM and that you can keep the aircraft in sight.',
    findings,
    dataNote: 'NOAA NWS NDGD surface smoke forecast (about 6 km grid, issued daily). It models smoke from fires detected by satellite, so it misses new fires and the burn you are flying.',
  };
}

// ---------- all ----------

export function evaluateWeather(ctx: WeatherContext, data: WeatherData | null): WeatherReport {
  const day = checkDaylight(ctx);
  const { sun, light, ...dayResult } = day;
  if (!data) return { overall: dayResult.status, checks: [dayResult], sun, light };
  const checks = [
    dayResult,
    checkSurfaceWind(ctx, data),
    checkWindAloft(ctx, data),
    checkVisibility(ctx, data),
    checkPrecip(ctx, data),
    checkSmoke(ctx, data),
    checkDensity(ctx, data),
  ];
  return { overall: worst(checks.map((c) => c.status)), checks, sun, light };
}
