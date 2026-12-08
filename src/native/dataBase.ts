/**
 * Where the data files the deploy workflow publishes (data/tfr.json, mtr.json,
 * wx.json, freq.json, ...) are loaded from. The web app finds them next to itself.
 * The Android app carries only the app files, so it loads them from the
 * GitHub Pages site, which the workflow refreshes about every 15 minutes.
 */
import { Capacitor } from '@capacitor/core';

export const PAGES_SITE = 'https://jwood0793.github.io/FFS_sUAS_Flight_Planner/';

export function dataBase(): string {
  return Capacitor.isNativePlatform() ? PAGES_SITE : import.meta.env.BASE_URL;
}
