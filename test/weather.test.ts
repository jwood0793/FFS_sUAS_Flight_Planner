import { describe, expect, it } from 'vitest';
import { sunTimes, windowLight, sunAltitude } from '../src/weather/sun';
import { densityAltitudeFt, stationPressureHpa, windAtHeight, powerLawWind } from '../src/weather/physics';
import {
  isoDurationMs,
  parseValidTime,
  parseVis,
  parseNwsGrid,
  parseOpenMeteo,
  parseSmokeSamples,
  parseMetar,
  parseTaf,
  latestPerStation,
  type WeatherData,
  type ModelHour,
} from '../src/data/weather';
import {
  evaluateWeather,
  checkSurfaceWind,
  checkWindAloft,
  checkVisibility,
  checkSmoke,
  checkPrecip,
  checkDensity,
  checkDaylight,
  ceilingOf,
  tafPeriodsFor,
  type WeatherContext,
} from '../src/checks/weather';
import { AIRCRAFT_PRESETS, DEFAULT_AIRCRAFT } from '../src/weather/aircraft';
import { PROVISIONS } from '../src/rules/provisions';
import type { LonLat } from '../src/geo/shapes';

// Tallahassee. NWS api.weather.gov astronomicalData for 2026-12-07 at this point:
// civil dawn 06:54:50, sunrise 07:21:03, sunset 17:36:16, civil dusk 18:02:29 (EST).
const TLH: LonLat = [-84.28, 30.44];
const est = (hhmmss: string, day = '2026-12-07') => new Date(`${day}T${hhmmss}-05:00`);
const near = (a: Date | null, b: Date, sec = 90) => expect(Math.abs(a!.getTime() - b.getTime()) / 1000).toBeLessThan(sec);

describe('sun', () => {
  it('matches NWS sunrise, sunset and civil twilight within 90 s', () => {
    const t = sunTimes(est('12:00:00'), TLH[1], TLH[0]);
    near(t.civilDawn, est('06:54:50'));
    near(t.sunrise, est('07:21:03'));
    near(t.sunset, est('17:36:16'));
    near(t.civilDusk, est('18:02:29'));
    near(t.sunsetPlus30, est('18:06:16'));
  });
  it('gives the same day for a late-evening start', () => {
    const t = sunTimes(est('22:30:00'), TLH[1], TLH[0]);
    near(t.sunset, est('17:36:16'));
  });
  it('splits a window that runs past sunset into day, twilight and night', () => {
    const w = windowLight(est('17:00:00'), est('18:30:00'), TLH[1], TLH[0]);
    expect(w.worst).toBe('night');
    expect(w.parts.map((p) => p.phase)).toEqual(['day', 'twilight', 'night']);
    expect(windowLight(est('10:00:00'), est('11:00:00'), TLH[1], TLH[0]).worst).toBe('day');
    expect(windowLight(est('17:40:00'), est('17:55:00'), TLH[1], TLH[0]).worst).toBe('twilight');
  });
  it('has the sun high at local noon', () => {
    expect(sunAltitude(est('12:28:39'), TLH[1], TLH[0])).toBeGreaterThan(35);
  });
});

describe('physics', () => {
  it('density altitude is about 0 ft in a standard dry atmosphere', () => {
    expect(Math.abs(densityAltitudeFt(1013.25, 15, null))).toBeLessThan(30);
  });
  it('hot humid Florida summer air gives about 2,000 to 2,500 ft', () => {
    const da = densityAltitudeFt(1013.25, 33, 25);
    expect(da).toBeGreaterThan(2000);
    expect(da).toBeLessThan(2700);
    expect(da).toBeGreaterThan(densityAltitudeFt(1013.25, 33, null));
  });
  it('reduces an altimeter setting to station pressure', () => {
    expect(stationPressureHpa(1013.25, 1000)).toBeCloseTo(977.2, 0);
  });
  it('interpolates wind in log height', () => {
    const levels = [
      { heightM: 10, mph: 10 },
      { heightM: 80, mph: 20 },
      { heightM: 120, mph: 24 },
    ];
    expect(windAtHeight(levels, 5)).toBe(10);
    expect(windAtHeight(levels, 80)).toBe(20);
    expect(windAtHeight(levels, 100)).toBeGreaterThan(20);
    expect(windAtHeight(levels, 100)).toBeLessThan(24);
    expect(windAtHeight(levels, 500)).toBe(24);
    expect(windAtHeight([], 50)).toBeNull();
    expect(powerLawWind(10, 10, 122)).toBeCloseTo(14.3, 1);
  });
});

describe('parsing', () => {
  it('reads ISO durations and NWS valid times', () => {
    expect(isoDurationMs('PT1H')).toBe(36e5);
    expect(isoDurationMs('P1DT6H')).toBe(30 * 36e5);
    expect(isoDurationMs('PT30M')).toBe(18e5);
    const [s, e] = parseValidTime('2026-12-06T21:00:00+00:00/PT2H');
    expect(new Date(s).toISOString()).toBe('2026-12-06T21:00:00.000Z');
    expect(e - s).toBe(2 * 36e5);
  });
  it('reads AWC visibility values', () => {
    expect(parseVis('10+')).toEqual({ sm: 10, plus: true });
    expect(parseVis('6+')).toEqual({ sm: 6, plus: true });
    expect(parseVis(1.75)).toEqual({ sm: 1.75, plus: false });
    expect(parseVis('1 1/2')).toEqual({ sm: 1.5, plus: false });
    expect(parseVis(null).sm).toBeNull();
  });
  it('converts the NWS grid to mph, statute miles and feet', () => {
    const g = parseNwsGrid(
      {
        properties: {
          gridId: 'TAE',
          windSpeed: { uom: 'wmoUnit:km_h-1', values: [{ validTime: '2026-12-07T15:00:00+00:00/PT1H', value: 32.18688 }] },
          visibility: { uom: 'wmoUnit:m', values: [{ validTime: '2026-12-07T15:00:00+00:00/PT1H', value: 1609.344 }] },
          ceilingHeight: { uom: 'wmoUnit:m', values: [{ validTime: '2026-12-07T15:00:00+00:00/PT1H', value: 304.8 }] },
          weather: { values: [{ validTime: '2026-12-07T15:00:00+00:00/PT1H', value: [{ coverage: null, weather: null, intensity: null }] }] },
          hazards: { values: [{ validTime: '2026-12-07T15:00:00+00:00/PT1H', value: [{ phenomenon: 'FW', significance: 'W' }] }] },
        },
      },
      'America/New_York',
    );
    expect(g.windMph[0].value).toBeCloseTo(20, 5);
    expect(g.visSm[0].value).toBeCloseTo(1, 5);
    expect(g.ceilingFt[0].value).toBeCloseTo(1000, 0);
    expect(g.weather[0].value).toEqual([]);
    expect(g.hazards[0].value[0].phenomenon).toBe('FW');
  });
  it('reads Open-Meteo hourly levels and skips missing ones', () => {
    const m = parseOpenMeteo({
      hourly: { time: [1796616000], wind_speed_10m: [8], wind_speed_80m: [14], wind_speed_120m: [null], wind_direction_80m: [200], wind_gusts_10m: [20], temperature_2m: [22], dew_point_2m: [21], surface_pressure: [1007] },
    });
    expect(m.hours[0].t).toBe(1796616000000);
    expect(m.hours[0].winds.map((w) => w.heightM)).toEqual([10, 80]);
    expect(m.hours[0].winds[1].dir).toBe(200);
  });
  it('converts NDGD smoke from kg/m3 and keeps the newest model run', () => {
    const s = parseSmokeSamples({
      samples: [
        { value: '0.000000011', attributes: { idp_validtime: 2000, idp_validendtime: 3000, idp_issueddate: 10 } },
        { value: '0.000000050', attributes: { idp_validtime: 1000, idp_validendtime: 2000, idp_issueddate: 5 } },
        { value: '0.000000020', attributes: { idp_validtime: 1000, idp_validendtime: 2000, idp_issueddate: 9 } },
      ],
    });
    expect(s.map((h) => h.start)).toEqual([1000, 2000]);
    expect(s[0].ugm3).toBeCloseTo(20, 5);
    expect(s[1].ugm3).toBeCloseTo(11, 5);
  });
  it('reads AWC METAR and TAF JSON', () => {
    const m = parseMetar({
      icaoId: 'KHEY', name: 'Hanchey, AL, US', lat: 31.348, lon: -85.655, elev: 95, obsTime: 1796615040, rawOb: 'SPECI KHEY 070344Z AUTO 20004KT 7SM -TSRA FEW008 BKN014',
      temp: 24, dewp: 23, wdir: 200, wspd: 4, visib: 7, altim: 1011.6, clouds: [{ cover: 'FEW', base: 800 }, { cover: 'BKN', base: 1400 }], wxString: '-TSRA',
    })!;
    expect(m.at).toEqual([-85.655, 31.348]);
    expect(m.obsTime).toBe(1796615040000);
    expect(ceilingOf(m.clouds)).toBe(1400);
    expect(m.elevFt).toBeCloseTo(312, 0);
    const t = parseTaf({
      icaoId: 'KVQQ', name: 'Jacksonville/Cecil', lat: 30.2, lon: -81.87, issueTime: '2026-12-07T02:03:00.000Z', validTimeFrom: 1796608800, validTimeTo: 1796688000, rawTAF: 'TAF KVQQ',
      fcsts: [
        { timeFrom: 1796608800, timeTo: 1796616000, fcstChange: null, visib: '6+', clouds: [{ cover: 'SCT', base: 25000 }] },
        { timeFrom: 1796630400, timeTo: 1796644800, fcstChange: 'TEMPO', visib: 0.25, wxString: 'FG', clouds: [{ cover: 'OVC', base: 300 }] },
      ],
    })!;
    expect(t.periods[0].visPlus).toBe(true);
    const tp = tafPeriodsFor(t, 1796630400000, 1796634000000);
    expect(tp.prevailing).toHaveLength(0);
    expect(tp.possible).toHaveLength(1);
  });
  it('keeps the newest METAR per station', () => {
    const a = parseMetar({ icaoId: 'KTLH', lat: 30.4, lon: -84.3, obsTime: 100 })!;
    const b = parseMetar({ icaoId: 'KTLH', lat: 30.4, lon: -84.3, obsTime: 200 })!;
    expect(latestPerStation([a, b])[0].obsTime).toBe(200000);
  });
});

// ---------- checks ----------

const NOW = est('10:00:00');
const H = 36e5;

function ctx(over: Partial<WeatherContext> = {}): WeatherContext {
  return {
    center: TLH,
    altitudeFt: 400,
    groundFt: 100,
    start: NOW,
    end: new Date(NOW.getTime() + H),
    now: NOW,
    aircraft: { ...DEFAULT_AIRCRAFT },
    timeZone: 'America/New_York',
    ...over,
  };
}

const iv = (value: number, from = NOW.getTime() - H, hours = 4) => ({ start: from, end: from + hours * H, value });

function hour(t: number, w10: number, w120: number, gust10: number, over: Partial<ModelHour> = {}): ModelHour {
  return {
    t,
    winds: [
      { heightM: 10, mph: w10, dir: 180 },
      { heightM: 80, mph: (w10 + w120) / 2, dir: 190 },
      { heightM: 120, mph: w120, dir: 200 },
    ],
    gust10Mph: gust10,
    tempC: 22,
    dewC: 15,
    surfacePressureHpa: 1012,
    ...over,
  };
}

function data(over: Partial<WeatherData> = {}): WeatherData {
  return {
    fetchedAt: NOW.toISOString(),
    at: TLH,
    grid: {
      office: 'TAE',
      updated: NOW.toISOString(),
      timeZone: 'America/New_York',
      windMph: [iv(8)],
      gustMph: [iv(14)],
      visSm: [iv(10)],
      ceilingFt: [],
      skyPct: [iv(30)],
      popPct: [iv(5)],
      thunderPct: [iv(0)],
      tempC: [iv(22)],
      dewC: [iv(15)],
      weather: [{ ...iv(0), value: [] }],
      hazards: [{ ...iv(0), value: [] }],
    },
    model: { hours: [hour(NOW.getTime(), 8, 14, 14), hour(NOW.getTime() + H, 9, 15, 15)] },
    smoke: [{ start: NOW.getTime(), end: NOW.getTime() + H, ugm3: 4 }],
    stations: { metars: [], tafs: [], fetchedAt: NOW.toISOString(), source: 'live' },
    ...over,
  };
}

const metarAt = (over: Record<string, unknown> = {}) =>
  parseMetar({ icaoId: 'KTLH', name: 'Tallahassee', lat: 30.39, lon: -84.35, elev: 20, obsTime: NOW.getTime() / 1000 - 600, rawOb: 'KTLH ...', temp: 22, dewp: 15, wdir: 180, wspd: 6, visib: '10+', altim: 1015, clouds: [], ...over })!;

describe('weather checks', () => {
  it('all clear on a calm, clear morning', () => {
    const r = evaluateWeather(ctx(), data({ stations: { metars: [metarAt()], tafs: [], fetchedAt: NOW.toISOString(), source: 'live' } }));
    expect(r.checks.map((c) => [c.id, c.status])).toEqual([
      ['daylight', 'clear'],
      ['wind-surface', 'clear'],
      ['wind-aloft', 'clear'],
      ['visibility', 'clear'],
      ['precip', 'clear'],
      ['smoke', 'clear'],
      ['density', 'clear'],
    ]);
    expect(r.overall).toBe('clear');
  });

  it('every rule a weather check cites exists', () => {
    const r = evaluateWeather(ctx(), data());
    for (const c of r.checks) for (const id of c.rules) expect(PROVISIONS[id], id).toBeTruthy();
  });

  it('surface gusts over the aircraft limit are a no-go; near the limit a caution', () => {
    const lim = DEFAULT_AIRCRAFT.maxWindMph;
    const g = data().grid!;
    expect(checkSurfaceWind(ctx(), data({ grid: { ...g, gustMph: [iv(lim + 2)] } })).status).toBe('stop');
    expect(checkSurfaceWind(ctx(), data({ grid: { ...g, gustMph: [iv(lim * 0.85)] } })).status).toBe('caution');
  });

  it('wind over a guide value (no published limit, Alta X) is a caution, not a no-go', () => {
    const alta = AIRCRAFT_PRESETS.find((a) => a.id === 'freefly-alta-x')!;
    const g = data().grid!;
    const c = checkSurfaceWind(ctx({ aircraft: alta }), data({ grid: { ...g, gustMph: [iv(30)] } }));
    expect(c.status).toBe('caution');
    expect(c.findings[0].detail).toMatch(/not a no-go/);
    const astro = AIRCRAFT_PRESETS.find((a) => a.id === 'freefly-astro')!;
    expect(checkSurfaceWind(ctx({ aircraft: astro }), data({ grid: { ...g, gustMph: [iv(30)] } })).status).toBe('stop');
  });

  it('wind at altitude uses the model and adds the surface gust spread', () => {
    const lim = DEFAULT_AIRCRAFT.maxWindMph;
    const c = checkWindAloft(ctx(), data({ model: { hours: [hour(NOW.getTime(), 10, lim - 4, 18)] } }));
    expect(c.status).toBe('stop'); // (lim - 4) + 8 gust spread > lim
    const calm = checkWindAloft(ctx({ altitudeFt: 100 }), data());
    expect(calm.status).toBe('clear');
  });

  it('falls back to a power-law estimate (as a caution) when model winds are missing', () => {
    const c = checkWindAloft(ctx(), data({ model: null, modelError: 'HTTP 503' }));
    expect(c.status).toBe('caution');
    expect(c.summary).toMatch(/Estimated/);
  });

  it('nearby METAR under 3 SM or with a ceiling too low is a no-go', () => {
    const st = (m: ReturnType<typeof metarAt>) => checkVisibility(ctx(), data({ stations: { metars: [m], tafs: [], fetchedAt: '', source: 'live' } })).status;
    expect(st(metarAt({ visib: 2 }))).toBe('stop');
    expect(st(metarAt({ clouds: [{ cover: 'OVC', base: 700 }] }))).toBe('stop'); // 400 + 500 = 900 needed
    expect(st(metarAt({ clouds: [{ cover: 'SCT', base: 700 }] }))).toBe('caution');
    expect(st(metarAt({ clouds: [{ cover: 'BKN', base: 3000 }] }))).toBe('clear');
  });

  it('ignores a METAR more than 30 NM away and one for a flight days away', () => {
    const far = metarAt({ lat: 29.0, lon: -82.0, visib: 1 });
    expect(checkVisibility(ctx(), data({ stations: { metars: [far], tafs: [], fetchedAt: '', source: 'live' } })).status).toBe('clear');
    const later = ctx({ start: new Date(NOW.getTime() + 48 * H), end: new Date(NOW.getTime() + 49 * H) });
    const g = data().grid!;
    const d = data({ grid: { ...g, visSm: [iv(10, NOW.getTime() + 47 * H)] }, stations: { metars: [metarAt({ visib: 1 })], tafs: [], fetchedAt: '', source: 'live' } });
    expect(checkVisibility(later, d).status).toBe('clear');
  });

  it('TAF TEMPO fog is a caution; prevailing fog is a no-go', () => {
    const taf = (change: string | null) =>
      parseTaf({
        icaoId: 'KTLH', lat: 30.39, lon: -84.35, issueTime: NOW.toISOString(), validTimeFrom: NOW.getTime() / 1000 - 3600, validTimeTo: NOW.getTime() / 1000 + 20 * 3600, rawTAF: 'TAF KTLH',
        fcsts: [
          { timeFrom: NOW.getTime() / 1000 - 3600, timeTo: NOW.getTime() / 1000 + 20 * 3600, fcstChange: null, visib: '6+', clouds: [{ cover: 'SCT', base: 5000 }] },
          { timeFrom: NOW.getTime() / 1000, timeTo: NOW.getTime() / 1000 + 3 * 3600, fcstChange: change, visib: 0.5, wxString: 'FG', clouds: [{ cover: 'OVC', base: 200 }] },
        ],
      })!;
    const run = (change: string | null, c = ctx()) => checkVisibility(c, data({ stations: { metars: [], tafs: [taf(change)], fetchedAt: '', source: 'live' } })).status;
    expect(run('TEMPO')).toBe('caution');
    expect(run('FM')).toBe('stop');
  });

  it('flags heavy smoke and smoke in the NWS forecast', () => {
    expect(checkSmoke(ctx(), data({ smoke: [{ start: NOW.getTime(), end: NOW.getTime() + H, ugm3: 150 }] })).status).toBe('caution');
    expect(checkSmoke(ctx(), data({ smoke: [{ start: NOW.getTime(), end: NOW.getTime() + H, ugm3: 40 }] })).status).toBe('caution');
    const g = data().grid!;
    const c = checkSmoke(ctx(), data({ grid: { ...g, weather: [{ ...iv(0), value: [{ coverage: 'areas', weather: 'smoke', intensity: null }] }] } }));
    expect(c.status).toBe('caution');
    expect(checkSmoke(ctx(), data({ smoke: null, smokeError: 'HTTP 500', grid: null })).status).toBe('unknown');
  });

  it('lists NWS hazards; a tornado warning is a no-go', () => {
    const g = data().grid!;
    const rf = checkPrecip(ctx(), data({ grid: { ...g, hazards: [{ ...iv(0), value: [{ phenomenon: 'FW', significance: 'W' }] }] } }));
    expect(rf.status).toBe('caution');
    expect(rf.findings[0].text).toMatch(/Red Flag Warning/);
    const to = checkPrecip(ctx(), data({ grid: { ...g, hazards: [{ ...iv(0), value: [{ phenomenon: 'TO', significance: 'W' }] }] } }));
    expect(to.status).toBe('stop');
  });

  it('rain is a caution for an aircraft without a water rating', () => {
    const g = data().grid!;
    const wet = { ...g, popPct: [iv(40)], weather: [{ ...iv(0), value: [{ coverage: 'chance', weather: 'rain_showers', intensity: null }] }] };
    const other = AIRCRAFT_PRESETS.find((a) => a.id === 'custom')!;
    expect(checkPrecip(ctx({ aircraft: other }), data({ grid: wet })).status).toBe('caution');
    expect(checkPrecip(ctx(), data({ grid: wet })).status).toBe('clear'); // X10 is IP55, 40% chance
  });

  it('temperature outside the aircraft range is a no-go', () => {
    const hot = data({ model: { hours: [hour(NOW.getTime(), 5, 8, 8, { tempC: 46 })] } });
    expect(checkDensity(ctx(), hot).status).toBe('stop');
    const warm = data({ model: { hours: [hour(NOW.getTime(), 5, 8, 8, { tempC: 43 })] } });
    expect(checkDensity(ctx(), warm).status).toBe('caution');
  });

  it('warns when the Light setting is lighter than the sun says', () => {
    const evening = ctx({ start: est('17:30:00'), end: est('18:30:00'), declaredLight: 'day' });
    const d = checkDaylight(evening);
    expect(d.light.worst).toBe('night');
    expect(d.status).toBe('caution');
    expect(d.findings.some((f) => /Light setting/.test(f.text))).toBe(true);
  });

  it('marks every forecast check unknown when nothing loaded', () => {
    const none: WeatherData = { fetchedAt: '', at: TLH, grid: null, model: null, smoke: null, stations: { metars: [], tafs: [], fetchedAt: '', source: 'unavailable' } };
    const r = evaluateWeather(ctx(), none);
    expect(r.checks.filter((c) => c.id !== 'daylight').every((c) => c.status === 'unknown')).toBe(true);
  });

  it('works without any weather data (daylight only)', () => {
    const r = evaluateWeather(ctx(), null);
    expect(r.checks.map((c) => c.id)).toEqual(['daylight']);
  });
});
