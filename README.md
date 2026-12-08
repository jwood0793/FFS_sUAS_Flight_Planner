# FFS sUAS Flight Planner

A flight planning app for Florida Forest Service (FFS) remote pilots. It answers "can I fly here, under which authorization, and what do I have to do first," and it shows the COA, waiver or policy rule behind every answer.

The app is an **installable, offline-capable web app (PWA)**. One codebase runs on Android and iPhone phones, Android tablets and laptops. It runs on the device: there is no agency server, no account, and plans stay on the device. At the drone trailer it uses live FAA data over Starlink, and away from the trailer it falls back to data the pilot downloaded beforehand.

> The app advises. The remote pilot in command keeps final authority for every flight and must confirm airspace, TFRs and NOTAMs from official FAA sources before launch (FFS UAS Policy III.2.a).

## Who it's for

FFS remote pilots only: qualified UAS pilots (UASP) and trainees. Visual observers, burn bosses, incident commanders, dispatch and the chain of command don't use the app. They receive what a pilot shares from it.

## Authorizations it is built around

| Document | Number | Effective |
|---|---|---|
| Blanket Public Agency sUAS COA | 2026-ESA-19059 | Oct 20, 2026 to Oct 19, 2028 |
| 14 CFR 91.113 Certificate of Waiver (BVLOS) | 91.113-2025-00043 | May 1, 2025 to May 31, 2029 |
| FFS UAS Policy and Procedures; FFS UAS Operator's Guide 2026 | | |

Part 107 is also an authorization path. When the COA and CoW are used together, the stricter provision applies (CoW 9).

## MVP scope and build order

The MVP has four sections, built in this order:

| | Section | What it covers | Status |
|---|---|---|---|
| A | **Airspace and hazards** | Draw the flight area (circle, polygon or route corridor) with a SORA-style buffer and KML export; airspace class, UAS Facility Map ceilings, MTRs drawn at their published widths, special use airspace, TFRs including wildfire TFRs, COA airport and heliport standoff rings, nearby airports and strips, obstacles within 1 SM | On `main`; field-tested Dec 2026 |
| B | **Authorization check** | From area, altitude, VLOS or BVLOS, day or night and mission type: Part 107, COA, CoW, COA + CoW, or SGI / ATO COA needed. Crew and trainee rules, NOTAM requirement and 24 to 72 hour filing window, authorization expiry warnings | On `main`; readings awaiting UAS program review |
| C | **Weather** | METAR/TAF and point forecast, wind and gusts at altitude, density altitude, visibility and cloud minimums, sunrise, sunset and twilight with night rules, smoke | On `main`; verified live |
| D | **Pre-flight brief and risk assessment** | Guided brief (Big 3, mission, communications, safety), CoW 1-mile hazard checklist, aerial ignition and landowner items, 12-hazard risk assessment with separate air, ground and operational ratings, residual risk and approval level, crew acknowledgment, shareable brief | On `main`; in field testing |

Later phases, after the MVP: NOTAM helper (built, see below), chain-of-command notifications, aerial ignition sphere calculator, battery planner, lost-link and emergency plan, crew currency and aircraft records (fed from Nova once FFS moves logging there in January 2027), and post-flight logging. The app supports Nova; it does not replace it.

Also on `main` from the MVP list: crewed aircraft deconfliction, the Census population ground-risk hint, frequencies to monitor, coordinate entry and a manual altimeter tool (details below).

The full scope and requirements are in the project's scope document (v0.8).

## Current status

As of December 2026 everything below is merged to `main` and live on GitHub Pages, with about 210 unit tests. Modules marked "in field testing" are being tried by FFS pilots; readings that need UAS program sign-off are listed in the `docs/*-interpretations.md` files.

- **Airspace and hazards (section A):** draw a circle, polygon or route corridor; the app buffers it and checks class airspace, UAS Facility Map ceilings, MTRs at their published widths, special use airspace, TFRs, airport and heliport standoffs, nearby strips and obstacles. The first field test (Dec 2026) found that tfr.faa.gov refuses requests from other websites and that the FAA's ArcGIS MTR layer has no VR routes; both now come from the data job described below. Flight area radius is entered in nautical miles.

- **Authorization check (section B):** `src/checks/authorization.ts` takes the mission and crew entered on the Area tab (mission type, VLOS/ELOS/BVLOS, day/twilight/night, closeness to a structure, pilot or trainee, VO, planned start, a NOTAM filed box and the NOTAM number) plus the airspace results, and reports which path covers the flight: the COA, the CoW, COA + CoW, or Part 107, or that an ATO COA or SGI is needed. With "Pick for me" it recommends COA, then CoW, then Part 107. It applies the FFS NOTAM rule (required for every COA or CoW flight, optional under Part 107) with the COA C.1 filing window and the C.4 first-responder exception. Where the documents leave room for more than one reading, the reading used is listed in [docs/authorization-interpretations.md](docs/authorization-interpretations.md) for UAS program review.

- **Weather check (section C):** `src/checks/weather.ts` runs with the airspace check and judges the planned window (planned start, or now, plus a duration) against the COA and CoW minimums and the aircraft's limits: surface wind and gusts, wind at the planned altitude, visibility and cloud clearance (3 SM, 500 ft below clouds), rain, thunderstorms and NWS advisories, smoke and haze, temperature and density altitude, and sunrise, sunset, civil twilight and sunset + 30 with the night rules. Sun times are computed on the device, and Light set to "From planned time" feeds the authorization check. Aircraft limits come from an editable profile on the Area tab, prefilled from manufacturer specs (FFS has not set fleet limits yet). Thresholds and readings are listed in [docs/weather-interpretations.md](docs/weather-interpretations.md).

- **Pre-flight brief and risk assessment (section D):** the Brief tab pulls in the authorization, weather and airspace results and walks the crew through the OG section 1 brief, the CoW 28 1-mile hazard checklist, aerial ignition items (POL VI.1) and the landowner reminder (POL V.1.e). In the 12-hazard risk assessment every score starts blank; each hazard shows what the checks found as a hint, and the pilot scores it, picks mitigations and rescores. Air, ground and operational risk are rated separately (SORA idea), and the highest residual risk sets who accepts it. Crew acknowledgments are recorded with times and go stale if the plan or a score changes. The brief can be shared as text or downloaded as an HTML file, and the KML export now includes a route's centerline and waypoints. Readings are listed in [docs/brief-risk-interpretations.md](docs/brief-risk-interpretations.md).

- **Crewed aircraft deconfliction:** `src/checks/crewed.ts` takes what the crew knows about crewed aircraft on scene (none, fixed-wing, helicopters, both), whether the IC or designee has deconflicted the airspace, the separation plan, the ADS-B In source and other UAS nearby, plus Helo pins dropped on the map for helicopter work areas. It applies POL V.1.f to V.1.j (not alongside crewed aircraft outside emergencies; on emergencies an enforced TFR or IC deconfliction, and 2 NM from helicopters), the NWCG Fire Traffic Area clearance, CoW 34/35 ADS-B In and CoW 37 close-call reporting, and links a live ADS-B traffic map for situational awareness. It feeds risk hazard 1 and a Crewed aircraft section in the brief. Readings are listed in [docs/crewed-interpretations.md](docs/crewed-interpretations.md).

- **Population under the area (ground risk):** `src/checks/population.ts` reads the 2020 Census grid for the flight area (or route corridor) and the buffered area and shows the highest and average residents per km², a head count and the SORA 2.5 density band. The highest density in the buffered area suggests the "Ground under the area" pick, which the pilot applies with one tap, and feeds risk hazard 6. Readings are listed in [docs/population-interpretations.md](docs/population-interpretations.md).
- **Coordinate entry:** the "Go to coordinates" box on the Area tab takes decimal degrees, degrees and decimal minutes, or degrees minutes seconds (`src/geo/coords.ts`). A bare positive longitude is taken as West. It drops a pin and centers the map there.
- **Altimeter tool:** on the Tools tab. Enter an altimeter setting (or take the nearest METAR) to convert between MSL and AGL and see density altitude. It uses only what the pilot enters; it does not read the device's GPS or barometer.
- **NWCG fire-incident steps:** checked against NWCG PMS 515, 520 and 505, with FFS policy taking precedence. The brief adds a Radio calls and altitude section (call sign, altitude to report in MSL, altimeter setting, scripted first call and blind call), the no-aircraft-on-scene steps and Fire Traffic Area rings on wildfires, a comms go/no-go, a benefit line, human-factors questions on the crew hazard and an After landing section. The Tools tab has a field reference: lost link, mishap reporting, drone intrusion, where incident aircraft fly, and the FTA. Readings are in [docs/nwcg-interpretations.md](docs/nwcg-interpretations.md).
- **NOTAM filing helper:** on the Tools tab (`src/notam/notam.ts`). From the flight area and the plan it fills in what Flight Service asks for under COA C.1: the center as a VOR fix/radial/distance (e.g. `GNV130009.7`) and as NOTAM-style lat/long, the radius of a circle covering the flight area and its buffer, rounded up to 0.1 NM (COA C.2), `SFC-400FT AGL`, start and end in UTC and local time, the COA or CoW number, nature of activity, aircraft registration and the pilot's name and phone. Each value has a Copy button, and a plain-text version comes first, to read out when calling Flight Service (1-800-WX-BRIEF, or the COA's NOTAM line 1-877-487-6867); 1800wxbrief.com works on a laptop. It also shows the 24 to 72 hour filing window and warns about a missing phone number, more than 400 ft, a window past midnight (one NOTAM per day) or a large radius. VORs and their magnetic variation come from the NASR `NAV_BASE.csv` file, carried in `data/freq.json`. Readings are listed in [docs/notam-interpretations.md](docs/notam-interpretations.md).
- **Frequencies to monitor:** `src/checks/frequencies.ts` lists the radio frequencies near the flight area from the FAA NASR frequency file: CTAF/UNICOM, tower, ground and ATIS at nearby airports and heliports, the approach sector and low-altitude center frequencies that cover the area, ASOS/AWOS (with phone numbers), Flight Service outlets, MTR scheduling phones, and fixed fire frequencies (Air Guard, statewide air-to-air, flight following, 121.5). The brief's Communications section shows the key ones and asks for the incident air-to-ground channel on emergencies. Readings are listed in [docs/frequencies-interpretations.md](docs/frequencies-interpretations.md).

## Using it in the field

The screens are laid out for a phone held in one hand at the trailer, with gloves and bright sun in mind.

- **Tabs:** Area (draw the flight area and enter mission and crew), Checks, Brief and Tools. **Run checks** and **KML** stay pinned at the bottom of the Area tab.
- **Map size:** on phones the **Map** button in the header switches the map between half the screen, a small strip, and off. On laptops, and on tablets held upright that are 700 px or wider, the panel sits beside the map instead.
- **Checks tab:** a "Needs attention" list at the top shows every result that is not Clear, worst first; tap one to jump to it. A row of jump buttons stays at the top as you scroll.
- **Brief tab:** jump buttons for Next to do, Brief, Risk, Crew and Share, each with what's left. A section folds itself once it's done, and **Fold done** closes everything finished.
- **Data age:** the header shows how long ago the checks ran (amber after an hour) and whether the device is online. The Checks tab says when TFRs and weather were pulled and whether the offline pack was used.
- **Display:** the sun button in the header turns on **Sunlight** mode: black on white, heavier lines and larger text for a bright screen outdoors. The Tools tab also has Match device, Light and Dark, and a text size of Normal, Large or Larger. Larger text enlarges the panel only, not the map. Settings are kept on the device.

## Data sources

All aviation data comes from free FAA public sources:

| Data | Source |
|---|---|
| Class airspace, special use airspace, airports and heliports, obstacles | FAA Aeronautical Data Delivery Service (adds-faa.opendata.arcgis.com), 28/56-day cycle, loaded live by the app |
| Military training routes (IR, VR, SR), widths, altitudes, scheduling agencies and phone numbers | FAA NASR 28-day subscription CSV files (nfdc.faa.gov), published by the data job |
| UAS Facility Map ceilings | FAA UAS Data Delivery System (udds-faa.opendata.arcgis.com), named in CoW 23 |
| TFRs | FAA TFR site's GeoServer (tfr.faa.gov), published by the data job about every 15 minutes |
| Ground elevation | USGS Elevation Point Query Service |
| Point forecast (wind, gusts, visibility, ceiling, weather, NWS hazards) | NWS api.weather.gov, loaded live by the app |
| Winds at 10/80/120/180 m, temperature, dew point, surface pressure | Open-Meteo (free for non-commercial use, CC BY 4.0), loaded live by the app |
| Near-surface smoke forecast | NOAA NWS NDGD smoke guidance (mapservices.weather.noaa.gov), loaded live by the app |
| METARs and TAFs | aviationweather.gov, published by the data job |
| Sunrise, sunset, civil twilight | Computed on the device |
| SUA scheduling agencies, MTR cross-check | DoD AP/1B; FAA JO 7400.10 (linked from findings) |

The app shows which source and FAA effective dates each check used, and warns when cached data is past its cycle.

### Data job

`scripts/fetch-data.mjs` runs in the Pages workflow on every deploy and every 15 minutes. It writes these files next to the app:

- `data/tfr.json`: all current TFR areas. The TFR check shows how long ago the list was pulled; it turns to caution after an hour and unknown after three hours, and always points to tfr.faa.gov for the final check.
- `data/wx.json`: the latest METAR for each station and current TAFs for Florida, Georgia and Alabama (queried one state at a time). aviationweather.gov refuses browser requests from other sites, like tfr.faa.gov. The weather check uses the nearest station within 30 NM and shows how old the observation is.
- `data/mtr.json`: MTR legs for Florida and neighboring states, rebuilt when a new NASR cycle starts. Width text such as "1 NM EITHER SIDE OF CENTERLINE FROM L TO N" is read leg by leg. Where widths overlap the wider one wins, and a leg with no readable width gets the route's widest width (flagged in the finding).
- `data/freq.json`: civil VHF frequencies for airports, ASOS/AWOS, ARTCC remote sites and FSS outlets in Florida and neighboring states (about 210 kB), plus the VORs and their magnetic variation for the NOTAM helper, built from the NASR `FRQ.csv`, `AWOS.csv` and `NAV_BASE.csv` files in the same zip (`scripts/freq-parse.mjs`) once per cycle. The app saves it on the device so the list works offline. `scripts/check-freq.mjs` builds it from the real file and prints a few known places; it runs on pull requests that change the builder.
- `data/population.dat`: 2020 Census residents per km² on a Florida grid of about 200 m cells (0.9 MB), built from the Census TIGER/Line 2020 block file (`scripts/pop-parse.mjs`). The Census doesn't change, so the job reuses the copy on the live site and downloads the Census file again only when the grid format changes (or with `FORCE_POPULATION=1`). The app saves it on the device the first time it loads, so the ground risk hint works offline. `scripts/check-population.mjs` builds it from the real file and prints a few known places; it runs on pull requests that change the builder.

If the FAA is down, the job keeps the copy already on the site, so the app reports its true age. GitHub pauses scheduled workflows in a public repository after 60 days without a commit; re-enable it from the Actions tab if the TFR age warning appears every time. To try the data locally, run `node scripts/fetch-data.mjs public/data` (needs internet access to the FAA sites) before `npm run dev`.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev        # development server at http://localhost:5173
npm test           # unit tests
npm run build      # type check and production build into dist/
npm run preview    # serve the production build on your local network
```

## Install on a phone, tablet or laptop

The app is published by GitHub Pages at **https://jwood0793.github.io/FFS_sUAS_Flight_Planner/** (the workflow in `.github/workflows/pages.yml` rebuilds it on every merge to `main`). Browsers only allow install and offline mode over HTTPS, which Pages provides.

1. Open that address on the device while online.
   - **Android (Chrome):** menu (three dots), then **Install app** or **Add to Home screen**.
   - **iPhone (Safari only):** Share button, then **Add to Home Screen**, then **Add**.
   - **Laptop (Chrome or Edge):** the install icon at the right end of the address bar.
2. Open the app from its home-screen icon. It runs full screen like a regular app.
3. Before heading out of coverage, open the **Tools** tab and tap **Download Florida pack**. Pan around your work area once so the map tiles are saved too.
4. Updates install themselves the next time the app is opened with a connection.

### Android app (test builds)

There is also an Android app built from the same code with Capacitor. It adds device hardware the browser can't reach, starting with the phone barometer in the altimeter tool. Test APKs come from the **Android app** workflow under Actions. See [docs/android.md](docs/android.md) for installing, building and adding hardware features.

## Repository layout

```
src/rules/provisions.ts   COA, CoW and policy text behind each check ("Why?" button)
src/geo/                  shapes, SORA-style buffer, MTR corridors, KML export
src/data/                 FAA data loading, offline pack, TFRs, elevation
src/checks/               one pure function per check; evaluate() runs them all
src/brief/                pre-flight brief and risk assessment (pure)
src/notam/                NOTAM filing helper (pure)
src/ui/, src/main.ts      map, screens, brief view and display settings
src/native/               Android app bridges (barometer, data file location)
android/                  Android app project (Capacitor); see docs/android.md
test/                     unit tests
```

When the COA or CoW is reissued, update `src/rules/provisions.ts` and the effective dates in it.
