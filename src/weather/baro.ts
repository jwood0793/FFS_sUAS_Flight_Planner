/**
 * Phone barometer arithmetic for the altimeter tool (Android app only).
 * The sensor gives station pressure where the phone is. From it the tool works out
 * pressure altitude, the altitude an altimeter on a given setting would show,
 * and the altimeter setting the phone implies at a known ground elevation.
 * Pure functions; the native reading is in src/native/barometer.ts.
 */
import { M_PER_FT, pressureAltitudeFt, stationPressureHpa } from './physics';

/** Phone pressure sensors are usually within about 1 hPa, but some are off by 2-3 hPa (roughly 30 ft per hPa near sea level). */
export const PHONE_TYPICAL_ERROR_HPA = 1;
const FT_PER_HPA_NEAR_SURFACE = 27.3;

/** Altitude, ft MSL, that an altimeter set to settingHpa reads at stationHpa (the inverse of stationPressureHpa). */
export function indicatedAltitudeFt(stationHpa: number, settingHpa: number): number {
  const hM = (288.15 / 0.0065) * (1 - (stationHpa / settingHpa) ** (1 / 5.25588));
  return hM / M_PER_FT;
}

/** Altimeter setting, hPa, that makes an altimeter at elevationFt read that elevation at stationHpa. */
export function impliedSettingHpa(stationHpa: number, elevationFt: number): number {
  return stationHpa / stationPressureHpa(1, elevationFt);
}

export interface BaroReport {
  stationHpa: number;
  pressureAltFt: number;
  /** Altitude the phone reads on the entered altimeter setting, ft MSL; null without a setting. */
  indicatedMslFt: number | null;
  /** Indicated altitude minus ground elevation, ft; null without both. Phone height above ground is ignored. */
  offsetFt: number | null;
  /** Altimeter setting the phone implies at the ground elevation, hPa; null without a ground elevation. */
  impliedSettingHpa: number | null;
  /** About how many feet one hPa of sensor error moves the result. */
  ftPerHpa: number;
}

export function baroReport(stationHpa: number, settingHpa: number | null, groundFt: number | null): BaroReport {
  const indicated = settingHpa == null ? null : indicatedAltitudeFt(stationHpa, settingHpa);
  return {
    stationHpa,
    pressureAltFt: pressureAltitudeFt(stationHpa),
    indicatedMslFt: indicated,
    offsetFt: indicated != null && groundFt != null ? indicated - groundFt : null,
    impliedSettingHpa: groundFt == null ? null : impliedSettingHpa(stationHpa, groundFt),
    ftPerHpa: FT_PER_HPA_NEAR_SURFACE,
  };
}
