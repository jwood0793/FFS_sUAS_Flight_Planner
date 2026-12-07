# Pre-flight brief and risk assessment: readings for UAS program review

The Brief tab (`src/brief/brief.ts`, `src/brief/risk.ts`, scope doc section D) turns the FFS pre-flight briefing (OG section 1), the CoW 28 1-mile hazard checklist and the provisionally accepted risk assessment into one guided screen. FFS has no risk assessment form of its own, so the form, scoring and approval levels come from the scope doc (accepted by James "for now" on Dec 1, 2026). Everything in the table below is a choice the app made where the documents are silent. The UAS program should confirm or change each one.

**Documents:** FFS UAS Policy and Procedures (POL); FFS UAS Operator's Guide 2026 (OG); COA 2026-ESA-19059 (COA); CoW 91.113-2025-00043 (CoW); SORA tool paper (Schnüriger et al. 2025).

## Form, scoring and approval (from the scope doc)

- 12 hazards, each scored severity 1 to 4 and likelihood 1 to 5 before mitigation, then rescored after mitigation (residual). The matrix and approval levels are the scope doc's, unchanged.
- Residual Low: RPIC accepts. Medium: RPIC accepts, with mitigations briefed to the crew. High: UAS Operations Manager, or the IC (emergency) / Burn Boss (aerial ignition), with their name recorded. Extremely High: no-go.
- Hazards are grouped SORA-style into air risk (1, 2), ground risk (6, 7, 12) and operational risk (3, 4, 5, 8 to 11), each with its own rating. The overall rating is the highest of the three.

## Readings for review

| # | Topic | App's reading | Basis | Admin decision |
|---|---|---|---|---|
| 1 | Blank scores, with findings as a hint | Every severity and likelihood starts empty (James, Dec 7 2026: don't prefill values). Under each hazard the app shows what the checks found and the score those findings point to (rows 2 to 13); the pilot can apply it with one tap or pick their own. A group gets a rating once all its hazards are scored; the overall rating and who accepts it appear once all 12 are scored. | James, Dec 7 2026. Scope doc: the pilot confirms or changes each score. | James decided Dec 7 2026 |
| 2 | Check status to likelihood | Clear = 1 Improbable, Caution = 3 Occasional, No-go / Not covered = 5 Frequent (weather) or 4 Probable (TFR or restricted area you are inside, until approval is in hand). Data that could not load = 3 Occasional. | App choice. | |
| 3 | Crewed aircraft (1) | Severity 4 always. Likelihood 1 with no airport, heliport or strip within the search radius; 2 within the radius; 3 within 1 SM; 4 inside the buffered area. +1 in controlled airspace at the planned altitude. At least 3 on emergency and ignition missions. | Severity scale ("collision with a crewed aircraft" is Catastrophic). | |
| 4 | Every flight ends up at least Medium | Because crewed-aircraft conflict is Catastrophic, even an Improbable score (4 x 1) is Medium on the matrix. So if the pilot scores hazard 1 as the app's findings suggest, every flight's overall risk is at least Medium, and the RPIC briefs mitigations to the crew. That matches the brief FFS already requires. If the program wants routine flights to come out Low, the matrix cell 4 x 1 or hazard 1's severity would have to change. | Scope doc matrix. | |
| 5 | MTR, SUA, TFR (2) | Marked "not found" (still 4 x 1, but shown as not present) when the MTR, SUA and TFR checks are all clear. Any MTR corridor in the buffered area = 3; a nearby TFR, SUA, or aging TFR data = 2. | App choice. | |
| 6 | Wind (3), visibility and smoke (4) | Severity 2 for wind (aircraft loss), 3 for visibility (possible near miss). Likelihood from the weather check results. Aerial ignition puts visibility at 3 or more, since the burn's own smoke is not in any forecast. | Severity scale; weather-interpretations.md. | |
| 7 | Night (5) | Severity 3. Likelihood 1 day, 2 civil twilight, 3 night, from the planned window. | App choice. | |
| 8 | People and structures (6) | The pilot picks what is under the area: no people or roads = 1; a few people or roads = 2; people, busy roads or buildings = 4. 2020 Census population under the buffered area suggests a pick and raises the hint if it shows more than the pilot picked (see [population-interpretations.md](population-interpretations.md)). Within 400 ft of a structure raises it to at least 2, within 50 ft to at least 3. ELOS or BVLOS adds 1 when it is 2 or more. Severity 3. | Scope doc names population density as the source. | |
| 9 | Obstacles (7) | Severity 2. Likelihood 4 if a charted obstacle inside the area is within 50 ft of the planned altitude; 2 if any charted obstacle is within 1 SM; at least 2 at or below 150 ft AGL (tree canopy); at least 3 within 50 ft of a structure. | App choice. | |
| 10 | Control link (8) | Likelihood 1 VLOS, 2 ELOS, 3 BVLOS; +1 when the farthest point of the area is more than 1 SM from the first LRZ pin. Severity 3 for BVLOS (fly-away out of sight), else 2. | App choice. | |
| 11 | Complexity (9) | Severity 3. Likelihood 1 + one for each of: ELOS/BVLOS, night, aerial ignition, emergency response, trainee pilot. | POL V.1.k to m list the complex missions; the count is an app choice. | |
| 12 | Crew (10) and aircraft (11) | The app has no crew or aircraft records yet. Starting scores: crew 3 x 1 (qualified UASP) or 3 x 2 (trainee); aircraft 2 x 1. The pilot must rate these. | Scope doc: pilot input (Nova later). | |
| 13 | Fire (12) | Aerial ignition 4 x 3; emergency response 3 x 3; other missions not applicable (1 x 1). | App choice. | |
| 14 | Mitigation and residual | Residual is "same as starting" until the pilot rescores it. It can only go down, never up. A lower residual with no mitigation listed is not accepted. Changing a starting score resets that hazard's residual. | App choice; keeps the record honest. | |
| 15 | CoW 28 1-mile checklist | Required when the flight is under the CoW or COA + CoW. Shown as recommended (not required) under the COA alone or Part 107, and on emergency missions (CoW 28 note: "should be considered, but is not required"). The app fills in airports, heliports and strips within 1 SM, SUA and the highest charted obstacle; the pilot adds people and vehicle locations, ag fields and tour routes, and confirms C2 and the LRZ. | CoW 28. | |
| 16 | Landowner (POL V.1.e) | Non-emergency flights must say whether the land is FFS-managed or Form 11009 is signed. Emergency response skips it. | POL V.1.e ("during non-emergency operations"). | |
| 17 | Crew acknowledgment | Each crew member's name, role and time is recorded. If the area, LRZ, authorization path, mission, line of sight, light, altitude or any score changes afterward, the acknowledgments are marked stale and the crew must acknowledge again. A short history of acknowledgments is kept with the brief. | CoW 28.a (brief to VOs and pilots); CoW 1 note and COA A.4 (records for inspection); POL V.2.b (keep reassessing). | |
| 18 | What blocks the brief | No-go when the authorization check has any stop (path, crew, NOTAM or documents), any weather No-go, a TFR/SUA/MTR/airport stop, an Extremely High hazard, or the Burn Boss / IC named as the RPIC (POL VI.1.b). | Earlier modules' readings. | |
| 19 | Records | "Download brief" saves a standalone HTML file; "Share or copy brief" opens the phone's share sheet or copies plain text. Plans stay on the device; nothing is sent to a server. FDACS records retention (policy 4-18) is up to the pilot for now. | POL V.6.b, c. | |

## Brief items, by source

- **Big 3** (OG 1): authorization from the authorization check; RPIC name; carded pilot; FFS aircraft and UAS number.
- **Mission** (OG 1): objective, what success looks like (optional), roles.
- **Communications** (OG 1, POL V.2.a.ii): dispatch (and IC / Burn Boss on emergencies and burns), aerial supervision (required on emergencies and burns), frequencies, Dispatch / ATC / ARTCC contacts (CoW 29).
- **Safety** (OG 1): weather (from the weather check), airspace deconfliction (from the TFR, SUA, MTR and airport checks), flight plan, aircraft capable, emergency plans (hang fire added on emergencies and burns).
- **Aerial ignition** (POL VI.1, OG 6): Burn Boss / IC named and not the RPIC, geofence 50 ft inside the boundary, 500 ft from structures or Ops Manager approval, communication sequence.

When the admin decides an item, record it in the last column and update `src/brief/risk.ts` or `src/brief/brief.ts` and `test/brief.test.ts`.
