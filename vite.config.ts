import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH is set by the GitHub Pages workflow (site lives at /<repo>/). Locally it is '/'.
// CAP_BUILD=1 builds the copy bundled into the Android app, which serves it at '/'. The service
// worker stays on there too: Capacitor routes its requests, and it keeps map tiles and the last
// data files for use away from the trailer.
const capBuild = process.env.CAP_BUILD === '1';
const base = capBuild ? '/' : process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  server: { host: true },
  preview: { host: true },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'FFS sUAS Flight Planner',
        short_name: 'FFS sUAS',
        description: 'Airspace, authorization and hazard checks for Florida Forest Service remote pilots.',
        theme_color: '#1f3d2b',
        background_color: '#1f3d2b',
        display: 'standalone',
        orientation: 'any',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        runtimeCaching: [
          {
            // TFR, MTR and frequency files published by the deploy workflow: always try for the newest,
            // fall back to the last copy when offline.
            // The Android app loads them from the GitHub Pages site (src/native/dataBase.ts).
            urlPattern: ({ url, sameOrigin }) => (sameOrigin || url.hostname === 'jwood0793.github.io') && /\/data\/[a-z]+\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: { cacheName: 'ffs-data', networkTimeoutSeconds: 8, expiration: { maxEntries: 10 }, cacheableResponse: { statuses: [200] } },
          },
          {
            // Map tiles: keep what the pilot has viewed so the map works away from the trailer.
            urlPattern: ({ url }) => url.hostname === 'tile.openstreetmap.org' || url.hostname === 'server.arcgisonline.com',
            handler: 'CacheFirst',
            options: { cacheName: 'map-tiles', expiration: { maxEntries: 4000, maxAgeSeconds: 60 * 60 * 24 * 60 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
});
