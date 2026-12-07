# Weather check: thresholds and readings for review

The weather check (`src/checks/weather.ts`, scope doc section C) judges the planned flight window against the COA and CoW minimums and the aircraft's limits. The COA and CoW set only the visibility, cloud and night rules. Everything else below is a threshold the app picked, so the UAS program should confirm or change it.

Status words: **Clear**, **Caution** (brief it or watch it), **No-go** (below a minimum or above an aircraft limit for part of the window), **Not checked** (data missing).

| # | Topic | App's reading | Basis | Admin decision |
|---|---|---|---|---|
| 1 | Visibility | Under 3 SM in a nearby METAR (current flights) or a prevailing TAF line is No-go. Under 3 SM in a TAF TEMPO/PROB line or in the NWS point forecast is Caution. | COA B.5, CoW 17, 14 CFR 107.51(c). The rule is visibility seen from the control station, so a forecast can only warn. | |
| 2 | Cloud clearance | A ceiling (BKN, OVC, VV) below planned altitude + 500 ft is No-go from a METAR or prevailing TAF line, Caution from the NWS forecast. FEW or SCT layers below that height are Caution (stay 500 ft below and 2,000 ft away). | CoW 18, 14 CFR 107.51(d). The COA has no cloud rule; the CoW and Part 107 do. Cloud heights are above the station's ground. | |
| 3 | Which station | Nearest METAR and nearest TAF within 30 NM. A METAR counts only for a flight starting within 2 hours. | App choice. A TAF covers about 5 SM around its airport. | |
| 4 | Wind limit | Wind or gust above the aircraft's limit is No-go; at 80% of the limit or more is Caution. Gust minus sustained wind of 12 mph or more is Caution. | Aircraft manual. FFS has no fleet wind limit yet (open question in the scope doc). | |
| 5 | Wind at altitude | Open-Meteo model wind at 10, 80, 120 and 180 m, interpolated to the planned altitude. Gusts aloft = wind aloft + the surface gust spread. Without model winds, a 1/7 power-law estimate from the surface forecast, always at least Caution. | App choice; no official FAA or NWS product gives wind at 100 to 400 ft AGL. | |
| 6 | Temperature | Outside the aircraft's operating range is No-go; within 5°F of a limit is Caution. | Aircraft manual. | |
| 7 | Density altitude | Computed from surface pressure, temperature and dew point (humidity counted), plus the planned height. Above the aircraft's ceiling is No-go; above 80% of it is Caution. In Florida it is mostly a performance note (shorter flights in summer heat). | Aircraft manual. | |
| 8 | Rain | Caution when the aircraft has no water resistance rating and rain is in the forecast, or when the chance of rain is 50% or more. | Aircraft manual. | |
| 9 | Thunderstorms and NWS hazards | Thunderstorms in the forecast, a 15% or higher chance of thunder, or any NWS watch, warning or advisory for the grid cell is Caution. Tornado, severe thunderstorm, hurricane, tropical storm and high wind warnings are No-go. | App choice; FFS policy says to monitor the weather (POL V.2.a.iii, V.2.b.iii) but sets no storm rule. | |
| 10 | Smoke | NOAA NDGD near-surface smoke forecast: 35.5 µg/m³ or more is Caution (haze, aircraft harder to see); 125.5 µg/m³ or more is Caution with a warning that visibility may drop near or under 3 SM. Smoke or haze in the NWS forecast or a nearby METAR (FU, HZ) is Caution; under 3 SM there is No-go. | Thresholds follow the EPA AQI breakpoints for "unhealthy for sensitive groups" and "unhealthy", which line up roughly with the 5 SM and 3 SM visibility guides used for wildfire smoke. The forecast misses new fires and the burn being flown. | |
| 11 | Night and twilight | Computed from the sun position: civil twilight is the sun between 0.833° and 6° below the horizon; night is darker than that (14 CFR 1.1). "From planned time" feeds the darkest phase of the window into the authorization check. | COA E, CoW 12, 14 CFR 107.29. Matches NWS sunrise and civil twilight times within a minute in testing. | |
| 12 | Aircraft presets | The FFS fleet (James, Dec 6 2026): Skydio X10, Freefly Astro, Freefly Alta X, Teledyne FLIR SIRAS, plus "Other aircraft". Values are from each manufacturer's specs or manual. Freefly publishes no wind limit for the Alta X, so the Astro's 10 m/s is used as a caution point only: wind above it is Caution, never No-go (James, Dec 6 2026: FFS has flown it in gusts near 30 mph). FFS has no wind limits of its own. No preset lists a density altitude ceiling except the X10, so 10,000 ft is a placeholder (not a factor in Florida). | Manufacturer specs; FFS has not set its own limits. | |
| 13 | Manual altimeter (Checks tab) | The pilot's altimeter setting (prefilled from the nearest METAR within 30 NM, or typed: 30.02, A3002, 1016 hPa) is reduced to station pressure at the ground elevation of the area center, an LRZ pin, or a typed value, using the standard atmosphere. Pressure altitude is from station pressure; density altitude uses temperature and dew point (virtual temperature) and adds the planned height above ground. Shows the max altitude in MSL and converts MSL to AGL both ways. A hand-typed setting that differs from the METAR shows the altimeter error in feet. It is information only and does not change any check status. | FAA Pilot's Handbook of Aeronautical Knowledge, ch. 8 and 11. A METAR more than 90 minutes old gets a warning. | |

## Data sources

| Data | Source | How the app gets it |
|---|---|---|
| Point forecast: wind, gusts, visibility, ceiling, weather, hazards | NWS api.weather.gov gridpoint forecast | Direct from the browser |
| Wind at height, temperature, dew point, surface pressure | Open-Meteo (HRRR/GFS blend), free for non-commercial use, CC BY 4.0 | Direct from the browser |
| Near-surface smoke | NOAA NWS NDGD smoke ImageServer, about 6 km grid, 48 h ahead | Direct from the browser |
| METAR and TAF | aviationweather.gov data API | Published by the data job as `data/wx.json` every 15 minutes (the site refuses browser requests from other sites) |
| Sun times | NOAA solar equations | Computed on the device |

The direct sources were checked from the live site's origin on Dec 7, 2026. If a source fails, its checks show Not checked. Offline, the last forecast saved for a point within 10 NM is used and labeled as a saved copy.
