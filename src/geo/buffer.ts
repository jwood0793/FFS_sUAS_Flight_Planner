import { ftToM } from './units';

/**
 * SORA-style buffered operating area (FFS scope item A12).
 *
 * Follows the JARUS SORA 2.5 semantic model in simplified form:
 *   flight geography (drawn)  ->  + contingency volume  ->  + ground risk buffer
 *
 * Contingency volume (horizontal), for a multirotor:
 *   S_CV = S_GPS + S_pos + S_map + S_R + S_CM
 *     S_GPS  GNSS position error
 *     S_pos  position-holding error
 *     S_map  map / drawing error
 *     S_R    distance flown during the pilot reaction time: V * t_R
 *     S_CM   stopping distance at max pitch: V^2 / (2 g tan(theta))
 * Contingency height:
 *   H_CV = H_FG + H_baro + H_R + H_CM
 *     H_R   = V * 0.7 * t_R   (climb during reaction time)
 *     H_CM  = V^2 / (2 g)     (climb converting speed to height)
 * Ground risk buffer: the 1:1 rule for rotorcraft, S_GRB = H_CV.
 *
 * These are planning numbers that size a margin. They do not replace the
 * aircraft's own geofence or the pilot's judgment.
 */

export interface BufferInputs {
  /** Planned maximum altitude, ft AGL. */
  altitudeFt: number;
  /** Planned maximum ground speed, m/s. */
  speedMs: number;
  /** Pilot reaction time, s. */
  reactionS?: number;
  /** Maximum pitch angle used to stop, degrees. */
  maxPitchDeg?: number;
  gnssErrorM?: number;
  positionHoldM?: number;
  mapErrorM?: number;
  baroErrorM?: number;
  /** If set, replaces the computed contingency margin (m). */
  contingencyOverrideM?: number | null;
  /** If set, replaces the computed ground-risk buffer (m). */
  groundRiskOverrideM?: number | null;
}

export interface BufferResult {
  contingencyM: number;
  contingencyHeightM: number;
  groundRiskM: number;
  totalM: number;
  parts: { label: string; meters: number }[];
}

const G = 9.81;

export const BUFFER_DEFAULTS = {
  reactionS: 1,
  maxPitchDeg: 30,
  gnssErrorM: 3,
  positionHoldM: 3,
  mapErrorM: 1,
  baroErrorM: 1,
};

export function computeBuffer(input: BufferInputs): BufferResult {
  const t = input.reactionS ?? BUFFER_DEFAULTS.reactionS;
  const pitch = ((input.maxPitchDeg ?? BUFFER_DEFAULTS.maxPitchDeg) * Math.PI) / 180;
  const v = Math.max(0, input.speedMs);
  const sGps = input.gnssErrorM ?? BUFFER_DEFAULTS.gnssErrorM;
  const sPos = input.positionHoldM ?? BUFFER_DEFAULTS.positionHoldM;
  const sMap = input.mapErrorM ?? BUFFER_DEFAULTS.mapErrorM;
  const sR = v * t;
  const sCM = (v * v) / (2 * G * Math.tan(pitch));
  const computedCv = sGps + sPos + sMap + sR + sCM;

  const hFG = ftToM(Math.max(0, input.altitudeFt));
  const hBaro = input.baroErrorM ?? BUFFER_DEFAULTS.baroErrorM;
  const hR = v * 0.7 * t;
  const hCM = (v * v) / (2 * G);
  const hCV = hFG + hBaro + hR + hCM;

  const contingencyM = input.contingencyOverrideM ?? computedCv;
  const groundRiskM = input.groundRiskOverrideM ?? hCV;

  const parts =
    input.contingencyOverrideM != null
      ? [{ label: 'Contingency margin (set by pilot)', meters: contingencyM }]
      : [
          { label: 'GNSS error', meters: sGps },
          { label: 'Position holding', meters: sPos },
          { label: 'Map error', meters: sMap },
          { label: `Reaction (${t}s at ${v.toFixed(0)} m/s)`, meters: sR },
          { label: 'Stopping distance', meters: sCM },
        ];
  parts.push({
    label: input.groundRiskOverrideM != null ? 'Ground-risk buffer (set by pilot)' : 'Ground-risk buffer (1:1 with contingency height)',
    meters: groundRiskM,
  });

  return { contingencyM, contingencyHeightM: hCV, groundRiskM, totalM: contingencyM + groundRiskM, parts };
}
