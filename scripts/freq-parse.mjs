// Turn the FAA NASR 28-day frequency files into data/freq.json, the list of
// radio frequencies the app suggests monitoring near a flight area.
//
// Files used (from https://nfdc.faa.gov/webContent/28DaySub/extra/<DD_Mon_YYYY>_CSV.zip):
//   FRQ.csv   every published frequency, by the facility that runs it and the
//             site it serves (airport CTAF/UNICOM/tower/ground/ATIS, approach
//             and center frequencies for each airport, ASOS/AWOS broadcasts,
//             ARTCC remote sites (RCAG) and Flight Service outlets (RCO))
//   AWOS.csv  ASOS/AWOS phone numbers
//
// Only civil VHF voice frequencies (118.000 to 136.975 MHz, less 121.5) are kept: UHF
// military and VHF low band need radios crews don't carry, and navaids are not
// voice.
//
// NAV_BASE.csv adds the VORs (VOR, VOR/DME, VORTAC) with their magnetic
// variation, which the NOTAM helper uses to give the flight area as a
// fix/radial/distance (e.g. GNV123010.5). Procedure-specific rows (STARs, DPs) and 121.5 are dropped; the app
// lists 121.5 itself.

/** Bump to rebuild freq.json within a NASR cycle when the format changes. */
export const FREQ_VERSION = 2;

/** Florida plus neighbors, same as the MTR file. [w, s, e, n] */
export const FREQ_COVERAGE = [-91, 23, -76, 34];

const SITE_KINDS = new Set(['AIRPORT', 'HELIPORT', 'SEAPLANE BASE', 'ULTRALIGHT', 'GLIDERPORT', 'BALLOONPORT']);
const DROP_USE = /STAR\b|\bDP\b|RNAV|RCAG|EMERG|PMSV|METRO|COMD POST|CPDLC|PRE TAXI/;

/** "118.175" -> "118.175", "120.00" -> "120.0"; anything outside civil VHF voice -> null. */
export function vhf(raw) {
  const m = String(raw ?? '').trim().match(/^(\d{2,3}\.\d{1,4})$/);
  if (!m) return null;
  const f = Number(m[1]);
  if (!(f >= 118 && f < 137) || f === 121.5) return null;
  const t = String(f);
  return t.includes('.') ? t : `${t}.0`;
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 1e5) / 1e5 : null;
};

const inBox = (lat, lon, [w, s, e, n] = FREQ_COVERAGE) => lat != null && lon != null && lon >= w && lon <= e && lat >= s && lat <= n;

const title = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .trim();

/**
 * Build the compact frequency file.
 *   sites:  [{ id, name, kind, lat, lon, twr, hrs, f: [[freq, use, call, sect, prov, rmk]] }]
 *   wx:     [{ id, type, city, lat, lon, f, phone }]
 *   center: [{ name, artcc, lat, lon, f: [[freq, sect]] }]
 *   fss:    [{ name, fss, lat, lon, f }]
 *
 * @param {{ frq: Record<string, string>[], awos?: Record<string, string>[] }} files
 * @param {number[]} [box]
 */
export function buildFrequencies({ frq, awos = [] }, box = FREQ_COVERAGE) {
  const sites = new Map();
  const wx = new Map();
  const center = new Map();
  const fss = new Map();
  const phones = new Map(awos.map((a) => [a.ASOS_AWOS_ID, a.PHONE_NO || a.SECOND_PHONE_NO || '']));
  const stats = { rows: frq.length, kept: 0 };

  for (const r of frq) {
    const f = vhf(r.FREQ);
    if (!f) continue;
    const lat = num(r.LAT_DECIMAL);
    const lon = num(r.LONG_DECIMAL);
    if (!inBox(lat, lon, box)) continue;
    const use = String(r.FREQ_USE ?? '').trim().toUpperCase();
    const kind = String(r.SERVICED_SITE_TYPE ?? '').trim().toUpperCase();
    const ftype = String(r.FACILITY_TYPE ?? '').trim().toUpperCase();

    if (ftype === 'ASOS_AWOS') {
      const id = r.SERVICED_FACILITY || r.FACILITY;
      if (!wx.has(id)) wx.set(id, { id, type: kind, city: title(r.SERVICED_CITY), lat, lon, f, phone: phones.get(id) || '' });
      stats.kept++;
      continue;
    }
    if (kind === 'RCAG') {
      const key = r.SERVICED_FACILITY || r.FACILITY;
      const c = center.get(key) ?? { name: title(r.SERVICED_FAC_NAME || key), artcc: r.ARTCC_OR_FSS_ID || '', lat, lon, f: [] };
      if (!c.f.some(([x]) => x === f)) c.f.push([f, String(r.SECTORIZATION ?? '').trim()]);
      center.set(key, c);
      stats.kept++;
      continue;
    }
    if (kind === 'RCO' && ftype === 'RCO') {
      const key = `${r.SERVICED_FACILITY}|${f}`;
      if (!fss.has(key)) fss.set(key, { name: title(r.TOWER_OR_COMM_CALL || r.SERVICED_FAC_NAME), fss: r.ARTCC_OR_FSS_ID || '', lat, lon, f });
      stats.kept++;
      continue;
    }
    if (!SITE_KINDS.has(kind)) continue;
    // Center frequencies reach an airport through a remote site (RCAG); the
    // use column then holds the site's name ("LAKE CITY RCAG").
    const viaRcag = ftype === 'RCAG';
    if (!viaRcag && (!use || DROP_USE.test(use))) continue;
    const id = r.SERVICED_FACILITY;
    const s = sites.get(id) ?? { id, name: title(r.SERVICED_FAC_NAME), kind, lat, lon, twr: '', hrs: '', f: [] };
    if (r.FACILITY === id) {
      if (ftype.startsWith('ATCT')) s.twr = 'ATCT';
      else if (!s.twr) s.twr = ftype;
      if (r.TOWER_HRS && !s.hrs) s.hrs = r.TOWER_HRS.trim();
    }
    const own = r.FACILITY === id;
    const tc = String(r.TOWER_OR_COMM_CALL ?? '').trim();
    const ac = String(r.PRIMARY_APPROACH_RADIO_CALL ?? '').trim();
    // For center rows, name the ARTCC as the provider and the site in the remark.
    const row = [
      f,
      viaRcag ? 'CENTER' : use,
      viaRcag ? '' : /APCH|DEP|CLASS|TRSA/.test(use) || !own ? ac || tc : tc || ac,
      String(r.SECTORIZATION ?? '').trim(),
      own ? '' : viaRcag ? String(r.ARTCC_OR_FSS_ID ?? '').trim() : String(r.FACILITY ?? '').trim(),
      /APT REMARK|GCO/.test(use) ? String(r.REMARK ?? '').trim().slice(0, 160) : viaRcag ? `${title(r.FAC_NAME)} remote site` : '',
    ];
    if (!s.f.some((x) => x[0] === row[0] && x[1] === row[1] && x[3] === row[3])) s.f.push(row);
    sites.set(id, s);
    stats.kept++;
  }
  // A towered airport's CTAF row comes with FACILITY_TYPE ATCT too; an airport
  // with a tower frequency (LCL) is towered whatever the row said.
  for (const s of sites.values()) {
    if (s.f.some((x) => /^LCL/.test(x[1]))) s.twr = 'ATCT';
    if (s.twr !== 'ATCT') s.twr = '';
    // Trim trailing empty fields to keep the file small.
    s.f = s.f.map((x) => {
      const y = [...x];
      while (y.length > 2 && !y[y.length - 1]) y.pop();
      return y;
    });
  }
  return {
    sites: [...sites.values()],
    wx: [...wx.values()],
    center: [...center.values()],
    fss: [...fss.values()],
    stats: { ...stats, sites: sites.size, wx: wx.size, center: center.size, fss: fss.size },
  };
}

/** NAV_TYPE values a fix/radial/distance can be taken from. */
const VOR_TYPES = new Set(['VOR', 'VOR/DME', 'VORTAC']);

/**
 * VORs in the box from NAV_BASE.csv, for fix/radial/distance.
 *   [{ id, type, name, city, lat, lon, varn }]  varn: magnetic variation in
 *   degrees, east positive, west negative (Florida is about 5 to 7 W).
 * Shut down and decommissioned stations are dropped.
 *
 * @param {Record<string, string>[]} navBase
 * @param {number[]} [box]
 */
export function buildNavaids(navBase, box = FREQ_COVERAGE) {
  const out = new Map();
  for (const r of navBase) {
    const type = String(r.NAV_TYPE ?? '').trim().toUpperCase();
    if (!VOR_TYPES.has(type)) continue;
    const status = String(r.NAV_STATUS ?? '').trim().toUpperCase();
    if (status && !status.startsWith('OPERATIONAL')) continue;
    const lat = num(r.LAT_DECIMAL);
    const lon = num(r.LONG_DECIMAL);
    if (!inBox(lat, lon, box)) continue;
    const v = Number(r.MAG_VARN);
    if (!Number.isFinite(v)) continue;
    const hemis = String(r.MAG_VARN_HEMIS ?? '').trim().toUpperCase();
    const id = String(r.NAV_ID ?? '').trim().toUpperCase();
    if (!id) continue;
    out.set(id, { id, type, name: title(r.NAME), city: title(r.CITY), lat, lon, varn: hemis === 'W' ? -v : v });
  }
  return [...out.values()];
}
