/**
 * Aircraft weather limits for the weather check (scope C3 and C5).
 *
 * The FFS fleet list and FFS's own limits are still an open question in the
 * scope doc, so these presets are manufacturer published specs only. The
 * pilot can edit any value, and should use the lower of the manufacturer
 * limit and any FFS limit once one exists.
 */

export interface AircraftLimits {
  /** Preset id, or 'custom' once the pilot edits a value. */
  id: string;
  name: string;
  /** Highest wind or gust the aircraft is rated for, mph. */
  maxWindMph: number;
  minTempF: number;
  maxTempF: number;
  /** Highest density altitude (service ceiling), ft. */
  maxDensityAltFt: number;
  /** Ingress protection rating, or '' if none. Rain is a caution without one. */
  ipRating: string;
  source: string;
}

export const AIRCRAFT_PRESETS: AircraftLimits[] = [
  {
    id: 'skydio-x10',
    name: 'Skydio X10',
    maxWindMph: 28.6,
    minTempF: -4,
    maxTempF: 113,
    maxDensityAltFt: 15000,
    ipRating: 'IP55',
    source: 'Skydio X10 technical specs (skydio.com/x10/technical-specs): max gust handling 12.8 m/s, operating -20 to 45 C, 15,000 ft density altitude, IP55.',
  },
  {
    id: 'dji-m30t',
    name: 'DJI Matrice 30T',
    maxWindMph: 33.5,
    minTempF: -4,
    maxTempF: 122,
    maxDensityAltFt: 22966,
    ipRating: 'IP55',
    source: 'DJI Matrice 30 series specs: max wind resistance 15 m/s, operating -20 to 50 C, max service ceiling 7,000 m, IP55. Confirm against your aircraft manual.',
  },
  {
    id: 'dji-m350',
    name: 'DJI Matrice 350 RTK',
    maxWindMph: 26.8,
    minTempF: -4,
    maxTempF: 122,
    maxDensityAltFt: 22966,
    ipRating: 'IP55',
    source: 'DJI Matrice 350 RTK specs: max wind resistance 12 m/s, operating -20 to 50 C, max service ceiling 7,000 m, IP55. Confirm against your aircraft manual.',
  },
  {
    id: 'dji-m3e',
    name: 'DJI Mavic 3 Enterprise / 3T',
    maxWindMph: 26.8,
    minTempF: 14,
    maxTempF: 104,
    maxDensityAltFt: 19685,
    ipRating: '',
    source: 'DJI Mavic 3 Enterprise specs: max wind resistance 12 m/s, operating -10 to 40 C, max takeoff altitude 6,000 m, no IP rating. Confirm against your aircraft manual.',
  },
  {
    id: 'custom',
    name: 'Other aircraft',
    maxWindMph: 22,
    minTempF: 32,
    maxTempF: 104,
    maxDensityAltFt: 10000,
    ipRating: '',
    source: 'Placeholder values. Enter the limits from your aircraft manual.',
  },
];

export const DEFAULT_AIRCRAFT: AircraftLimits = AIRCRAFT_PRESETS[0];

export function preset(id: string): AircraftLimits | undefined {
  return AIRCRAFT_PRESETS.find((a) => a.id === id);
}
