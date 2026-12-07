import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as turf from '@turf/turf';
import type { Feature, Polygon } from 'geojson';
import { buildFrequencies, vhf } from '../scripts/freq-parse.mjs';
import { frequencyPlan, freqSummary, atcName, FIRE_FREQS, type FreqInput } from '../src/checks/frequencies';
import type { FreqFile } from '../src/data/freq';
import type { MtrCorridor } from '../src/checks/mtr';
import { flightGeography, grow, type LonLat } from '../src/geo/shapes';
import { PROVISIONS } from '../src/rules/provisions';

/** Real FAA NASR data (cycle 2026-11-26) within ~45 NM of Gainesville, Apalachicola NF and Ocala NF. */
const SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/freq-sample.json', import.meta.url), 'utf8')) as FreqFile;

function input(center: LonLat, over: Partial<FreqInput> = {}): FreqInput {
  const flight = flightGeography({ kind: 'circle', center, radiusM: 400 });
  return { flight, buffered: grow(flight, 150), center, deconflictNm: 5, mission: 'routine', corridors: [], ...over };
}

const row = (o: Record<string, string>) => ({
  FACILITY: '', FAC_NAME: '', FACILITY_TYPE: 'NON-ATCT', ARTCC_OR_FSS_ID: '', TOWER_HRS: '', SERVICED_FACILITY: '', SERVICED_FAC_NAME: '',
  SERVICED_SITE_TYPE: 'AIRPORT', LAT_DECIMAL: '29.35', LONG_DECIMAL: '-82.47', SERVICED_CITY: '', SERVICED_STATE: 'FL', TOWER_OR_COMM_CALL: '',
  PRIMARY_APPROACH_RADIO_CALL: '', FREQ: '', SECTORIZATION: '', FREQ_USE: '', REMARK: '', ...o,
});

describe('NASR frequency file builder', () => {
  it('keeps civil VHF voice frequencies only', () => {
    expect(vhf('118.175')).toBe('118.175');
    expect(vhf('120.00')).toBe('120.0');
    expect(vhf('119.0')).toBe('119.0');
    expect(vhf('254.3')).toBeNull(); // military UHF
    expect(vhf('46.7')).toBeNull(); // VHF low band
    expect(vhf('112.0/57X')).toBeNull(); // navaid
    expect(vhf('121.5')).toBeNull(); // listed by the app itself
  });

  it('groups airport, AWOS, center and FSS rows the way the FAA file lays them out', () => {
    const frq = [
      row({ FACILITY: 'X60', SERVICED_FACILITY: 'X60', SERVICED_FAC_NAME: 'WILLISTON RGNL', FREQ: '122.975', FREQ_USE: 'CTAF' }),
      row({ FACILITY: 'X60', SERVICED_FACILITY: 'X60', SERVICED_FAC_NAME: 'WILLISTON RGNL', FREQ: '122.975', FREQ_USE: 'UNICOM' }),
      row({ FACILITY: 'JAX', FACILITY_TYPE: 'ATCT-TRACON', SERVICED_FACILITY: 'X60', SERVICED_FAC_NAME: 'WILLISTON RGNL', FREQ: '118.6', FREQ_USE: 'APCH/P DEP/P', PRIMARY_APPROACH_RADIO_CALL: 'JACKSONVILLE' }),
      row({ FACILITY: 'JAX', FACILITY_TYPE: 'ATCT-TRACON', SERVICED_FACILITY: 'X60', FREQ: '251.15', FREQ_USE: 'APCH/P DEP/P' }),
      row({ FACILITY: 'X60', FACILITY_TYPE: 'ASOS_AWOS', SERVICED_FACILITY: 'X60', SERVICED_SITE_TYPE: 'AWOS-3T', SERVICED_CITY: 'WILLISTON', FREQ: '118.425', FREQ_USE: 'X60 AWOS-3T' }),
      row({ FACILITY: 'LAKE CITY', FAC_NAME: 'LAKE CITY', FACILITY_TYPE: 'RCAG', ARTCC_OR_FSS_ID: 'ZJX', SERVICED_FACILITY: 'X60', FREQ: '125.375', SECTORIZATION: 'LOW', FREQ_USE: 'LAKE CITY RCAG', TOWER_OR_COMM_CALL: 'JACKSONVILLE ARTCC' }),
      row({ FACILITY: 'LAKE CITY', FACILITY_TYPE: 'RCAG', ARTCC_OR_FSS_ID: 'ZJX', SERVICED_FACILITY: 'LAKE CITY', SERVICED_FAC_NAME: 'LAKE CITY', SERVICED_SITE_TYPE: 'RCAG', FREQ: '125.375', SECTORIZATION: 'LOW', FREQ_USE: 'LAKE CITY RCAG' }),
      row({ FACILITY: 'GNV', FACILITY_TYPE: 'RCO', ARTCC_OR_FSS_ID: 'GNV', SERVICED_FACILITY: 'GNV', SERVICED_SITE_TYPE: 'RCO', TOWER_OR_COMM_CALL: 'GATORS', FREQ: '122.2', FREQ_USE: 'GATORS RCO' }),
      row({ FACILITY: 'ABC', SERVICED_FACILITY: 'ABC', FREQ: '123.0', FREQ_USE: 'HOTAR STAR' }),
      row({ FACILITY: 'FAR', SERVICED_FACILITY: 'FAR', FREQ: '122.8', FREQ_USE: 'CTAF', LAT_DECIMAL: '40.0' }), // outside the coverage box
    ];
    const out = buildFrequencies({ frq, awos: [{ ASOS_AWOS_ID: 'X60', PHONE_NO: '352-528-9949' }] });
    expect(out.sites.map((s: { id: string }) => s.id)).toEqual(['X60']);
    const x60 = out.sites[0];
    expect(x60.name).toBe('Williston Rgnl');
    expect(x60.twr).toBe('');
    expect(x60.f).toEqual([
      ['122.975', 'CTAF'],
      ['122.975', 'UNICOM'],
      ['118.6', 'APCH/P DEP/P', 'JACKSONVILLE', '', 'JAX'],
      ['125.375', 'CENTER', '', 'LOW', 'ZJX', 'Lake City remote site'],
    ]);
    expect(out.wx).toEqual([{ id: 'X60', type: 'AWOS-3T', city: 'Williston', lat: 29.35, lon: -82.47, f: '118.425', phone: '352-528-9949' }]);
    expect(out.center).toEqual([{ name: 'Lake City', artcc: 'ZJX', lat: 29.35, lon: -82.47, f: [['125.375', 'LOW']] }]);
    expect(out.fss).toEqual([{ name: 'Gators', fss: 'GNV', lat: 29.35, lon: -82.47, f: '122.2' }]);
  });
});

describe('frequencies to monitor', () => {
  it('lists tower, ground and ATIS for a towered field, with the CTAF for when it closes', () => {
    const p = frequencyPlan(input([-82.2, 29.62]), SAMPLE);
    const apt = p.groups.find((g) => g.id === 'airports')!;
    const gnv = apt.items.filter((i) => i.who.startsWith('GNV '));
    expect(gnv.map((i) => `${i.use} ${i.freq}`)).toEqual(['Tower 119.55', 'Ground 121.7', 'ATIS 127.15', 'UNICOM 122.95']);
    expect(gnv[0].detail).toMatch(/Tower hours 0645-2230 local\. CTAF 119\.55 when the tower is closed/);
    expect(gnv[0].detail).toMatch(/^5\.\d NM NW/);
    // Hospital helistop UNICOM is where medevac helicopters call.
    expect(apt.items.some((i) => i.who.startsWith('FA12 ') && i.use === 'UNICOM' && i.freq === '123.05')).toBe(true);
  });

  it('names the approach control and the low-altitude center sectors', () => {
    const p = frequencyPlan(input([-82.2, 29.62]), SAMPLE);
    const atc = p.groups.find((g) => g.id === 'atc')!.items;
    expect(atc[0]).toMatchObject({ freq: '118.175', use: 'Approach', who: 'Jacksonville Approach', key: true });
    const centers = atc.filter((i) => i.use === 'Center');
    expect(centers.length).toBeGreaterThan(0);
    expect(centers.length).toBeLessThanOrEqual(3);
    expect(centers.every((i) => i.who === 'Jacksonville Center' && /Low-altitude/.test(i.detail ?? ''))).toBe(true);
  });

  it('falls back to the nearest fields when none are inside the radius', () => {
    const p = frequencyPlan(input([-84.68, 30.2]), SAMPLE);
    const apt = p.groups.find((g) => g.id === 'airports')!;
    expect(apt.note).toMatch(/Nearest beyond that/);
    expect(apt.items.length).toBeGreaterThan(0);
    const atc = p.groups.find((g) => g.id === 'atc')!.items;
    expect(atc.some((i) => i.who === 'Tallahassee Approach')).toBe(true);
  });

  it('lists ASOS/AWOS with phone numbers and the nearest FSS outlet', () => {
    const p = frequencyPlan(input([-82.2, 29.62]), SAMPLE);
    const wx = p.groups.find((g) => g.id === 'wx')!.items;
    expect(wx[0]).toMatchObject({ freq: '127.15', use: 'ASOS', who: 'GNV Gainesville', phone: '352-335-8672' });
    expect(wx.length).toBeLessThanOrEqual(3);
    expect(p.groups.find((g) => g.id === 'fss')!.items[0]).toMatchObject({ freq: '122.2', who: 'Gators Radio' });
  });

  it('puts Air Guard and statewide air-to-air up front on fire missions only', () => {
    const routine = frequencyPlan(input([-82.2, 29.62]), SAMPLE);
    const fire = frequencyPlan(input([-82.2, 29.62], { mission: 'emergency' }), SAMPLE);
    expect(freqSummary(routine).some((l) => l.startsWith('Air Guard'))).toBe(false);
    const sum = freqSummary(fire);
    expect(sum.some((l) => l.startsWith('Air Guard') && l.includes('168.625'))).toBe(true);
    expect(sum.some((l) => l.includes('122.925'))).toBe(true);
    expect(fire.groups.find((g) => g.id === 'fire')!.note).toMatch(/IAP \(ICS-205\)/);
    expect(FIRE_FREQS.find((f) => f.use === 'Air Guard')!.detail).toMatch(/110\.9/);
  });

  it('adds MTR scheduling contacts when a corridor crosses the buffered area', () => {
    const c: LonLat = [-82.2, 29.62];
    const piece = turf.buffer(turf.lineString([[-82.4, 29.62], [-82.0, 29.62]]), 2, { units: 'nauticalmiles' }) as Feature<Polygon>;
    const corridor = { ident: 'VR1006', agencies: [{ role: 'Scheduling', name: 'MOODY AFB', phone: '229-257-1234', hours: '0700-2300' }], pieces: [piece], timeOfUse: 'CONT' } as unknown as MtrCorridor;
    const p = frequencyPlan(input(c, { corridors: [corridor] }), SAMPLE);
    const mtr = p.groups.find((g) => g.id === 'mtr')!;
    expect(mtr.items[0]).toMatchObject({ freq: '', use: 'VR1006 scheduling', who: 'MOODY AFB', phone: '229-257-1234' });
    expect(freqSummary(p).some((l) => l.includes('VR1006') && l.includes('229-257-1234'))).toBe(true);
  });

  it('still lists the fire frequencies when the FAA list is not on the device', () => {
    const p = frequencyPlan(input([-82.2, 29.62]), null);
    expect(p.missing).toMatch(/not on this device/);
    expect(p.groups.map((g) => g.id)).toEqual(['fire']);
  });

  it('names facilities the way pilots say them', () => {
    expect(atcName('JACKSONVILLE ARTCC', 'approach')).toBe('Jacksonville Center');
    expect(atcName('JACKSONVILLE', 'approach')).toBe('Jacksonville Approach');
    expect(atcName('GAINESVILLE', 'tower')).toBe('Gainesville Tower');
  });

  it('has the rule text behind the list', () => {
    expect(PROVISIONS['NWCG-AirGuard'].text).toMatch(/168\.6250/);
  });
});

describe('approach sectors', () => {
  it('keeps the sector the area is in and drops high-altitude ones', async () => {
    const { sectorCovers } = await import('../src/checks/frequencies');
    expect(sectorCovers('181-360', 240)).toBe(true);
    expect(sectorCovers('001-180', 240)).toBe(false);
    expect(sectorCovers('270-090', 10)).toBe(true);
    expect(sectorCovers('270-090', 180)).toBe(false);
    expect(sectorCovers('091-180 5000 FT & BLW', 120)).toBe(true);
    expect(sectorCovers('ABV 6000 FT', 120)).toBe(false);
    expect(sectorCovers('10000 FT & BLW', 120)).toBe(true);
  });

  it('picks the Tallahassee sector southwest of the field for Apalachicola NF', () => {
    const p = frequencyPlan(input([-84.68, 30.2]), SAMPLE);
    const tlh = p.groups.find((g) => g.id === 'atc')!.items.filter((i) => i.who === 'Tallahassee Approach').map((i) => i.freq);
    expect(tlh).toContain('128.7');
    expect(tlh).not.toContain('135.8');
  });
});

describe('FFS flight following', () => {
  it('is tagged unconfirmed until James checks the channel', async () => {
    const { FFS_FLIGHT_FOLLOWING } = await import('../src/checks/frequencies');
    expect(FFS_FLIGHT_FOLLOWING).toMatchObject({ freq: '159.300', unconfirmed: true });
    expect(FIRE_FREQS).toContain(FFS_FLIGHT_FOLLOWING);
  });
});
