import type { CapacitorConfig } from '@capacitor/cli';

// Android app wrapper. `npm run android:build` builds the web app with CAP_BUILD=1
// (base '/', no service worker) into dist/, and `cap sync` copies it into android/.
const config: CapacitorConfig = {
  appId: 'gov.fl.ffs.suasplanner',
  appName: 'FFS sUAS Planner',
  webDir: 'dist',
};

export default config;
