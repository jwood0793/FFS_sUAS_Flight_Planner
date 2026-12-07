/**
 * Aircraft weather limits for the weather check (scope C3 and C5).
 *
 * Presets are the FFS fleet James listed on Dec 6, 2026 (Skydio X10,
 * Freefly Astro, Freefly Alta X, Teledyne FLIR SIRAS), using manufacturer
 * published limits. FFS has not set its own limits yet. The pilot can edit
 * any value, and should use the lower of the manufacturer limit and any FFS
 * limit once one exists.
 */

export interface AircraftLimits {
  /** Preset id, or 'custom' once the pilot edits a value. */
  id: string;
  name: string;
  /** Highest wind or gust the aircraft is rated for, mph. */
  maxWindMph: number;
  /** True when maxWindMph is a guide, not a published limit: going over it is a caution, not a no-go. */
  windIsGuide?: boolean;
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
    id: 'freefly-astro',
    name: 'Freefly Astro',
    maxWindMph: 22.4,
    minTempF: -4,
    maxTempF: 122,
    maxDensityAltFt: 10000,
    ipRating: 'moderate rain (3 mm/hr)',
    source:
      'Freefly Astro Pilot\'s Operating Handbook, Limitations (docs.freeflysystems.com): "Operating Astro at winds greater than 8-10 m/s can be dangerous" (limit set to 10 m/s, so the caution starts near 8 m/s); operates -20 to 50 C; moderate rain about 3 mm/hr. Ceiling depends on payload weight; 10,000 ft is a placeholder.',
  },
  {
    id: 'freefly-alta-x',
    name: 'Freefly Alta X',
    maxWindMph: 22.4,
    minTempF: -4,
    maxTempF: 122,
    maxDensityAltFt: 10000,
    windIsGuide: true,
    ipRating: 'IP43',
    source:
      'Freefly Alta X specs (freeflysystems.com/alta-x/specs, Alta X Gen2 handbook): operates -20 to 50 C, tested to IP43 (light rain). Freefly publishes no wind limit. 10 m/s is the Astro guidance, used here as a caution point only (FFS pilots have flown the Alta X in gusts near 30 mph); wind above it is a caution, not a no-go. Ceiling depends on payload weight; 10,000 ft is a placeholder.',
  },
  {
    id: 'flir-siras',
    name: 'Teledyne FLIR SIRAS',
    maxWindMph: 22.4,
    minTempF: 14,
    maxTempF: 104,
    maxDensityAltFt: 10000,
    ipRating: 'IP54',
    source:
      'SIRAS Standard Bundle User Manual rev 17 (Teledyne FLIR, 2024), Table 2.B: max wind resistance 10 m/s hovering, operating -10 to 40 C, IP54. No service ceiling is listed; 10,000 ft is a placeholder.',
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
