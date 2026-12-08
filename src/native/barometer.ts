/**
 * Bridge to the Android app's barometer plugin
 * (android/app/src/main/java/gov/fl/ffs/suasplanner/BarometerPlugin.java).
 * In the web version (GitHub Pages, iPhone, laptops) isNative() is false and the
 * altimeter tool hides the barometer section.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface BaroReading {
  available: boolean;
  hPa?: number;
  samples?: number;
  /** Android sensor accuracy: 3 high, 2 medium, 1 low, 0 unreliable, -1 not reported. */
  accuracy?: number;
  sensor?: string;
}

interface BarometerPlugin {
  isAvailable(): Promise<{ available: boolean; sensor?: string }>;
  read(opts?: { durationMs?: number }): Promise<BaroReading>;
}

const Barometer = registerPlugin<BarometerPlugin>('Barometer');

export const isNative = () => Capacitor.isNativePlatform();

let availability: Promise<boolean> | null = null;
/** Whether this device has a barometer the app can read (false on the web). */
export function barometerAvailable(): Promise<boolean> {
  if (!isNative()) return Promise.resolve(false);
  availability ??= Barometer.isAvailable()
    .then((r) => r.available)
    .catch(() => false);
  return availability;
}

/** Average the barometer over durationMs (default 2 s). */
export function readBarometer(durationMs = 2000): Promise<BaroReading> {
  return Barometer.read({ durationMs });
}
