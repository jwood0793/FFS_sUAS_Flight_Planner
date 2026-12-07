import * as turf from '@turf/turf';
import type { Area, LonLat } from '../geo/shapes';
import type { Mission } from './authorization';
import type { MtrCorridor } from './mtr';
import type { FreqFile, FreqRow, FreqSite } from '../data/freq';
import { pointToAreaM } from './util';
import { compass, mToNm, nmToM } from '../geo/units';

/**
 * Radio frequencies worth monitoring for a flight area, built from the FAA
 * NASR frequency file (data/freq.json) plus the fixed fire and emergency
 * frequencies. Pure: no network. Readings behind each choice are in
 * docs/frequencies-interpretations.md.
 */

export type FreqGroupId = 'airports' | 'atc' | 'wx' | 'fss' | 'fire' | 'mtr';

export interface FreqItem {
  /** MHz as published, e.g. "122.8"; '' for a phone-only entry. */
  freq: string;
  /** What it is: CTAF, Tower, Approach, AWOS-3, Air Guard, ... */
  use: string;
  /** Who: "X60 Williston Rgnl", "Jacksonville Center", ... */
  who: string;
  detail?: string;
  phone?: string;
  /** Distance from the flight area, NM. */
  distNm?: number;
  /** Shown first and in the brief summary. */
  key?: boolean;
  /** The value comes from an old or unverified source; shown with an Unconfirmed tag. */
  unconfirmed?: boolean;
}

export interface FreqGroup {
  id: FreqGroupId;
  title: string;
  note?: string;
  items: FreqItem[];
}

export interface FreqPlan {
  groups: FreqGroup[];
  /** Where the airport data came from and how current it is. */
  dataNote: string;
  /** Set when the NASR list could not be loaded; the fixed fire frequencies still show. */
  missing?: string;
}

export interface FreqInput {
  flight: Area;
  buffered: Area;
  center: LonLat;
  /** Radius for listing nearby airports (A11), NM. The list uses at least AIRPORT_MIN_NM. */
  deconflictNm: number;
  mission: Mission;
  corridors: MtrCorridor[];
}

/** List traffic frequencies for airports and heliports at least this far out, NM. */
export const AIRPORT_MIN_NM = 10;
/** With nothing inside the airport radius, name the nearest two within this distance, NM. */
export const AIRPORT_FALLBACK_NM = 25;
/** Most airports listed. */
export const AIRPORT_MAX = 8;
/** Look this far for an approach control or center frequency, NM. */
export const ATC_NM = 40;
/** ASOS/AWOS broadcasts listed within this distance, NM. */
export const WX_NM = 25;
/** Flight Service outlets within this distance, NM. */
export const FSS_NM = 60;

/**
 * FFS flight following channel. UNCONFIRMED: taken from the Feb 2018 Florida
 * Wildfire Aviation Plan; James is checking whether it is current or being
 * changed (Dec 2026). To update it, change freq/detail here, set
 * unconfirmed to false, and update docs/frequencies-interpretations.md.
 */
export const FFS_FLIGHT_FOLLOWING: FreqItem = {
  freq: '159.300',
  use: 'FFS Flight Following',
  who: 'Florida Forest Service',
  detail: 'Transmit tone 156.7. Unconfirmed: from the 2018 Florida Wildfire Aviation Plan and may have changed. Confirm the current channel with dispatch.',
  unconfirmed: true,
};

/**
 * Fixed frequencies from national and Florida fire aviation guides. Sources:
 * NWCG/NIFC National Interagency Aviation Frequency Guide (Air Guard, National
 * Flight Following); USDA Forest Service National Forests in Florida 2026 UAS
 * aerial ignition MASP (statewide air-to-air); Florida Wildfire Aviation Plan
 * 2018 (FFS flight following, confirm current).
 */
export const FIRE_FREQS: FreqItem[] = [
  {
    freq: '168.625',
    use: 'Air Guard',
    who: 'National interagency emergency frequency',
    detail: 'Transmit tone 110.9. Emergency and initial contact with fire aircraft only, when no other frequency works. Fire aircraft and dispatch monitor it.',
    key: true,
  },
  {
    freq: '122.925',
    use: 'Air-to-air (statewide)',
    who: 'Florida fire aircraft',
    detail: 'Listed as the primary statewide air-to-air frequency for Florida fire aviation. Incidents may assign another; use the IAP / ICS-205.',
    key: true,
  },
  {
    freq: '168.650',
    use: 'National Flight Following',
    who: 'Federal fire aircraft and dispatch',
    detail: 'Tone 110.9 on transmit and receive. Flight following and dispatch traffic, not tactical.',
  },
  FFS_FLIGHT_FOLLOWING,
  {
    freq: '121.5',
    use: 'VHF emergency (guard)',
    who: 'All aircraft',
    detail: 'Listen only. Useful to hear an aircraft in distress nearby.',
  },
];

const KIND_WORD: Record<string, string> = { HELIPORT: 'heliport', 'SEAPLANE BASE': 'seaplane base', ULTRALIGHT: 'ultralight field', GLIDERPORT: 'gliderport', BALLOONPORT: 'balloonport' };

/** ARTCCs whose remote sites reach Florida and its neighbors. */
export const ARTCC_NAME: Record<string, string> = { ZJX: 'Jacksonville', ZMA: 'Miami', ZTL: 'Atlanta', ZHU: 'Houston', ZDC: 'Washington', ZME: 'Memphis' };

const cap = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());

function useOf(r: FreqRow): string {
  return r[1].toUpperCase();
}

/** A friendly name for a facility's radio call: "JACKSONVILLE ARTCC" -> "Jacksonville Center". */
export function atcName(call: string, kind: 'approach' | 'center' | 'tower' | 'ground' | 'clearance'): string {
  const c = cap(call.replace(/\s+(ARTCC|TOWER|APCH|APPROACH|CENTER)$/i, '').trim());
  if (/ARTCC$/i.test(call)) return `${c} Center`;
  return `${c} ${{ approach: 'Approach', center: 'Center', tower: 'Tower', ground: 'Ground', clearance: 'Clearance' }[kind]}`;
}

function distanceM(lon: number, lat: number, area: Area): number {
  try {
    return pointToAreaM([lon, lat], area);
  } catch {
    return Infinity;
  }
}

function where(site: { lon: number; lat: number }, center: LonLat, distM: number): string {
  if (distM === 0) return 'inside the area';
  const nm = mToNm(distM);
  const dir = compass(turf.bearing(center, [site.lon, site.lat]));
  return `${nm < 10 ? nm.toFixed(1) : Math.round(nm)} NM ${dir}`;
}

function siteLabel(s: FreqSite): string {
  const kind = KIND_WORD[s.kind];
  return `${s.id} ${cap(s.name)}${kind ? ` (${kind})` : ''}`;
}

/** Traffic frequencies for one airport: tower, ground, ATIS when towered; CTAF/UNICOM always. */
function airportItems(s: FreqSite, distNm: number, at: string): FreqItem[] {
  const own = s.f.filter((r) => !r[4]);
  const out: FreqItem[] = [];
  const who = siteLabel(s);
  const add = (freq: string, use: string, detail?: string, key = false) => {
    if (out.some((x) => x.freq === freq && x.use === use)) return;
    out.push({ freq, use, who, detail: [at, detail].filter(Boolean).join('. '), distNm, key });
  };
  const ctaf = own.filter((r) => useOf(r) === 'CTAF').map((r) => r[0]);
  const unicom = own.filter((r) => useOf(r) === 'UNICOM').map((r) => r[0]);
  if (s.twr) {
    const towers = own.filter((r) => /^LCL\/P/.test(useOf(r)));
    for (const r of towers.length ? towers : own.filter((r) => /^LCL/.test(useOf(r)))) {
      add(r[0], 'Tower', [r[3] ? `Sector ${r[3]}` : '', s.hrs ? `Tower hours ${s.hrs} local` : '', ctaf.length && s.hrs ? `CTAF ${ctaf[0]} when the tower is closed` : ''].filter(Boolean).join('. '), true);
    }
    for (const r of own.filter((r) => /^GND\/P/.test(useOf(r)))) add(r[0], 'Ground');
    for (const r of own.filter((r) => /^(D-)?ATIS/.test(useOf(r)))) add(r[0], useOf(r).startsWith('D-') ? 'D-ATIS' : 'ATIS');
  } else {
    for (const f of ctaf) add(f, 'CTAF', 'Traffic calls for this field', true);
  }
  for (const f of unicom) if (!ctaf.includes(f)) add(f, 'UNICOM', '', !s.twr && !ctaf.length);
  // Military or range frequencies the field publishes (e.g. Camp Blanding range control).
  for (const r of own.filter((r) => /OPS|RANGE|BASE|ADZY|PTD|GCO|REMARK/.test(useOf(r)))) {
    add(r[0], cap(useOf(r)).replace(/^Apt Remark \d+ With /, ''), r[5] || (r[2] ? cap(r[2]) : ''));
  }
  return out;
}

/**
 * Does a sectorization like "181-360", "091-180 5000 FT & BLW" or "ABV 6000 FT"
 * cover a flight at low altitude on this bearing from the airport? Text it
 * can't read counts as covering.
 */
export function sectorCovers(sect: string, bearingDeg: number): boolean {
  const t = sect.toUpperCase();
  if (/\bABV\b|\bABOVE\b/.test(t)) return false;
  const m = t.match(/\b(\d{3})\s*-\s*(\d{3})\b/);
  if (!m) return true;
  const b = ((bearingDeg % 360) + 360) % 360;
  const from = Number(m[1]) % 360;
  const to = Number(m[2]) % 360;
  return from <= to ? b >= from && b <= to + 0.999 : b >= from || b <= to + 0.999;
}

/** Approach / departure (or center, where no approach serves the field) frequencies a nearby airport lists for the sector the area is in. */
function atcItems(s: FreqSite, bearingDeg: number): { item: FreqItem; primary: boolean }[] {
  const out: { item: FreqItem; primary: boolean }[] = [];
  for (const r of s.f) {
    const use = useOf(r);
    if (!/APCH|DEP|CLASS [BC]|TRSA|CENTER/.test(use)) continue;
    if (r[3] && !sectorCovers(r[3], bearingDeg)) continue;
    const primary = /APCH\/P|CENTER/.test(use);
    const center = /^Z[A-Z]{2}$/.test(r[4] ?? '');
    const name = center ? `${ARTCC_NAME[r[4]!] ?? r[4]} Center` : atcName(r[2] || r[4] || s.id, 'approach');
    const sect = r[3] ? (/^(LOW|HIGH|LOW\/HIGH|ULTRA-HIGH)$/.test(r[3]) ? '' : r[3]) : '';
    out.push({
      item: {
        freq: r[0],
        use: center ? 'Center' : /CLASS B/.test(use) ? 'Class B' : /CLASS C/.test(use) ? 'Class C' : 'Approach',
        who: name,
        detail: [`Serves ${s.id}`, sect ? `Sector ${sect}` : '', r[5] ?? ''].filter(Boolean).join('. '),
      },
      primary,
    });
  }
  return out;
}

export function frequencyPlan(x: FreqInput, data: FreqFile | null): FreqPlan {
  const groups: FreqGroup[] = [];
  const emergency = x.mission === 'emergency' || x.mission === 'ignition';

  if (data) {
    const near = <T extends { lon: number; lat: number }>(list: T[], maxNm: number) =>
      list
        .map((s) => ({ s, m: distanceM(s.lon, s.lat, x.buffered) }))
        .filter((v) => v.m <= nmToM(maxNm))
        .sort((a, b) => a.m - b.m);

    // ---- Airports, heliports and strips ----
    const radius = Math.max(x.deconflictNm, AIRPORT_MIN_NM);
    const withOwn = (list: { s: FreqSite; m: number }[]) => list.filter(({ s }) => s.f.some((r) => !r[4]));
    const sites = withOwn(near(data.sites, radius));
    // Nothing close: still name the nearest two fields, where traffic in the area is likely headed.
    const fallback = sites.length ? [] : withOwn(near(data.sites, AIRPORT_FALLBACK_NM)).slice(0, 2);
    const shown = sites.length ? sites.slice(0, AIRPORT_MAX) : fallback;
    const airportList = shown.flatMap(({ s, m }) => airportItems(s, mToNm(m), where(s, x.center, m)));
    groups.push({
      id: 'airports',
      title: 'Airports and heliports nearby',
      note: sites.length
        ? `Within ${radius} NM of the buffered area${sites.length > shown.length ? `, nearest ${shown.length} of ${sites.length}` : ''}. Monitor the CTAF or tower of the closest fields to hear traffic heading your way.`
        : fallback.length
          ? `No airports or heliports with published frequencies within ${radius} NM. Nearest beyond that, for reference.`
          : `No airports or heliports with published frequencies within ${AIRPORT_FALLBACK_NM} NM.`,
      items: airportList,
    });

    // ---- Approach and center ----
    const atc: FreqItem[] = [];
    const seen = new Set<string>();
    for (const { s } of near(data.sites, ATC_NM).slice(0, 12)) {
      // Sectors are magnetic bearings from the field; Florida's 5-6 degrees west variation is inside the sector edges' slack.
      const items = atcItems(s, turf.bearing([s.lon, s.lat], x.center));
      const prim = items.filter((i) => i.primary);
      for (const { item } of prim.length ? prim : items) {
        const k = `${item.who}|${item.freq}`;
        if (seen.has(k) || atc.length >= 4) continue;
        seen.add(k);
        atc.push({ ...item, key: atc.length === 0 });
      }
      if (atc.length >= 2) break;
    }
    // Low-altitude sectors only: high sectors work airliners far above the area.
    const rcag = near(data.center, 100)
      .map((v) => ({ ...v, low: v.s.f.filter(([, sect]) => /LOW/.test(sect)).map(([f]) => f) }))
      .filter((v) => v.low.length)
      .slice(0, 2);
    let centers = 0;
    for (const { s, m, low } of rcag) {
      for (const f of low.slice(0, 2)) {
        if (centers >= 3) break;
        const k = `${ARTCC_NAME[s.artcc] ?? s.artcc} Center|${f}`;
        if (seen.has(k)) continue;
        seen.add(k);
        atc.push({
          freq: f,
          use: 'Center',
          who: `${ARTCC_NAME[s.artcc] ?? s.artcc} Center`,
          detail: `${s.name} remote site, ${where(s, x.center, m)}. Low-altitude sector.`,
          distNm: mToNm(m),
        });
        centers++;
      }
    }
    groups.push({
      id: 'atc',
      title: 'Approach and center',
      note: 'Listen for IFR and VFR traffic working the area. The ATC phone numbers for a fly-away call (CoW 29) are in the COA/CoW contact list.',
      items: atc,
    });

    // ---- Weather broadcasts ----
    groups.push({
      id: 'wx',
      title: 'Weather broadcasts (ASOS / AWOS)',
      note: 'Current wind and altimeter by radio or phone.',
      items: near(data.wx, WX_NM)
        .slice(0, 3)
        .map(({ s, m }) => ({
          freq: s.f,
          use: s.type,
          who: `${s.id} ${cap(s.city)}`,
          detail: where(s, x.center, m),
          phone: s.phone || undefined,
          distNm: mToNm(m),
        })),
    });

    // ---- Flight service ----
    const fss = near(data.fss, FSS_NM).slice(0, 2);
    groups.push({
      id: 'fss',
      title: 'Flight Service',
      note: 'Leidos Flight Service: 1-800-992-7433 (1-800-WX-BRIEF) for briefings, NOTAMs and TFRs.',
      items: fss.map(({ s, m }) => ({
        freq: s.f,
        use: 'FSS outlet',
        who: `${cap(s.name)} Radio`,
        detail: `${where(s, x.center, m)}. Run by ${s.fss} FSS.`,
        distNm: mToNm(m),
      })),
    });
  }

  // ---- MTR scheduling (phone, no radio) ----
  const mtrItems: FreqItem[] = [];
  const mtrSeen = new Set<string>();
  for (const c of x.corridors) {
    if (mtrSeen.has(c.ident)) continue;
    let hit = false;
    for (const p of c.pieces) {
      try {
        if (turf.booleanIntersects(p, x.buffered)) {
          hit = true;
          break;
        }
      } catch {
        /* skip bad piece */
      }
    }
    if (!hit) continue;
    mtrSeen.add(c.ident);
    const sched = c.agencies.filter((a) => /sched/i.test(a.role));
    for (const a of (sched.length ? sched : c.agencies).slice(0, 2)) {
      mtrItems.push({
        freq: '',
        use: `${c.ident} scheduling`,
        who: [a.name, a.station].filter(Boolean).join(', '),
        phone: a.phone || undefined,
        detail: [a.dsn ? `DSN ${a.dsn}` : '', a.hours ? `Hours ${a.hours}` : '', c.timeOfUse ? `Route time of use: ${c.timeOfUse}` : ''].filter(Boolean).join('. '),
        key: true,
      });
    }
  }
  if (mtrItems.length) {
    groups.push({
      id: 'mtr',
      title: 'Military training routes',
      note: 'Call the scheduling agency to find out if the route is hot. MTR traffic is not on a published frequency.',
      items: mtrItems,
    });
  }

  // ---- Fire and emergency ----
  groups.push({
    id: 'fire',
    title: 'Fire aviation and emergency',
    note: emergency
      ? 'Use the incident air-to-ground, air-to-air and command channels from the IAP (ICS-205) or dispatch first. Air Guard is for emergencies only.'
      : 'For reference. On an incident, use the air-to-ground and air-to-air channels from the IAP (ICS-205) or dispatch.',
    items: FIRE_FREQS.map((f) => ({ ...f, key: emergency ? f.key : false })),
  });

  const dataNote = data
    ? `FAA NASR frequency file, cycle ${data.effective ?? data.cycle ?? 'unknown'}. Civil VHF only (118-137 MHz); military UHF is left out.`
    : '';
  return { groups, dataNote, missing: data ? undefined : 'The FAA frequency list is not on this device yet. Run the check with a connection, or download the Florida pack on the Tools tab.' };
}

/** One line per key frequency, for the brief and the shareable record. */
export function freqSummary(p: FreqPlan, max = 8): string[] {
  const out: string[] = [];
  const order: FreqGroupId[] = ['airports', 'atc', 'mtr', 'fire', 'wx', 'fss'];
  for (const id of order) {
    const g = p.groups.find((x) => x.id === id);
    if (!g) continue;
    const items = id === 'airports' ? g.items.filter((i) => i.key).slice(0, 3) : id === 'wx' || id === 'fss' ? g.items.slice(0, 1) : g.items.filter((i) => i.key || id === 'atc').slice(0, id === 'atc' ? 2 : 3);
    for (const i of items) {
      out.push(`${i.use}${i.unconfirmed ? ' (unconfirmed)' : ''}: ${i.who}${i.freq ? ` ${i.freq}` : ''}${i.phone ? ` (${i.freq ? 'phone ' : ''}${i.phone})` : ''}${i.distNm !== undefined && id === 'airports' ? `, ${i.distNm < 10 ? i.distNm.toFixed(1) : Math.round(i.distNm)} NM` : ''}`);
    }
  }
  return out.slice(0, max);
}
