# FFS sUAS Flight Planner

An installable, offline-capable web app (PWA) for Florida Forest Service remote pilots. One codebase runs on Android and iPhone phones, Android tablets and laptops. It runs on the device: there is no agency server, and plans stay on the device.

This first module is **airspace and hazards** (scope doc section A). Authorization check, weather, and the brief and risk assessment come next.

## What it does

1. **Draw the flight area** as a circle (the NOTAM point and radius), a polygon, or a route corridor (waypoints plus total width). Drop launch/recovery zone (LRZ) pins.
2. **Buffered operating area.** The drawn area is grown by a SORA-style contingency margin (GNSS and position error, reaction time, stopping distance) and a 1:1 ground-risk buffer sized from the planned altitude and speed. Pilots can override either number. Every check runs on the buffered area.
3. **Airspace checks**, each with a status (Clear, Caution, Not covered, Not checked) and a **Why?** button that shows the COA, CoW or policy provision behind it:

| Check | Rule behind it | Data |
|---|---|---|
| TFRs, including 91.137 wildfire TFRs, over or within 10 NM | COA authorization paragraph; CoW 23; POL V.1.m.i | FAA TFR GeoServer (tfr.faa.gov) |
| Special use airspace: restricted/prohibited need approval; MOA, warning, alert need coordination | COA G.1, G.2; CoW 24, 28; POL I.3.f | FAA ADDS Special_Use_Airspace |
| Airspace class at the planned altitude (COA is Class G only) | COA cover page, B.4; CoW Ops Authorized, 10.b, 11, 30 | FAA ADDS Class_Airspace |
| UAS Facility Map ceilings | CoW 10.b, 11, 23, 30 | FAA UDDS UASFM grid |
| COA H standoff rings: 5 NM towered, 3 NM instrument procedure, 2 NM other public airports, 2 NM heliports | COA H; CoW 21 | FAA ADDS US_Airport + Class B/C/D (tower inferred) |
| MTRs drawn as corridors from their published left/right widths | COA G.1, G.2; OG section 12 | FAA ADDS MTRSegment |
| Airports, heliports and strips within 5 NM (adjustable), nearest public airport, 1 SM hazard list | POL V.1.f to j; CoW 21, 22, 28; OG section 7 | FAA ADDS US_Airport |
| Charted obstacles within 1 SM and the highest one | CoW 28.b.3 | FAA Digital Obstacle File |

4. **NOTAM shape**: the point and minimum radius that encloses the drawn area (COA C.2).
5. **KML export** of the flight area, buffered area, NOTAM circle and LRZ pins.
6. **Offline**: the app shell and viewed map tiles are cached by the service worker. The Data tab downloads a Florida pack of every FAA layer plus a TFR snapshot. Checks use live FAA data when online and fall back to the pack automatically, and show which source and FAA effective dates each check used.

Provision text lives in `src/rules/provisions.ts`. Update it when the COA (2026-ESA-19059) or CoW (91.113-2025-00043) is reissued.

## Run it

```bash
npm install
npm run dev        # development server
npm test           # unit tests for geometry and checks
npm run build      # production build in dist/
npm run preview    # serve the build on the local network (installable)
```

To install on a phone or tablet, open the served address in Chrome (Android) or Safari (iPhone) and use "Add to Home Screen". Browsers only allow install and offline mode over HTTPS or on `localhost`, so for field devices the `dist/` folder should be served from an HTTPS address (any static host works; nothing runs server-side).

## Known limits

- The FAA airport layer has no control tower field. Towers are inferred from Class B, C and D airspace around the airport. Part-time towers count as towered (the stricter 5 NM ring).
- MTR widths come from the FAA `WIDTHLEFT`/`WIDTHRIGHT` fields, read as NM relative to the direction of each segment. If a segment has no width, 5 NM each side is assumed and flagged.
- The TFR feed gives the area and type but not altitudes or times; the finding links to the NOTAM for those and its point of contact.
- Ag, tour and incident aircraft are not in any FAA dataset. The deconfliction check reminds the pilot to coordinate with Air Ops or the IC.
- The app advises. The RPIC keeps final authority (POL III.2.a).
