# Population under the area: readings for UAS program review

The Brief tab now reads 2020 Census population for the flight area (or route corridor) and its buffered area, and suggests the "Ground under the area" pick for risk hazard 6 (people, vehicles or structures under the flight path). The scope doc (section D6) names population density as the source for ground risk; until now the pilot picked it with no data. FFS documents don't set population thresholds, so everything below is a choice the app made. The UAS program should confirm or change each one.

**Documents:** FFS UAS Policy and Procedures (POL); COA 2026-ESA-19059 (COA); CoW 91.113-2025-00043 (CoW); SORA tool paper (Schnüriger et al. 2025); JARUS SORA 2.5 (intrinsic ground risk bands).

## How the data is built

- Source: US Census Bureau, 2020 Census, TIGER/Line 2020 tabulation blocks for Florida (`POP20`, residents on April 1, 2020). Florida total in the file: 21,538,187.
- Each block's residents are spread evenly over a square of the block's land area, centered on the block's interior point, then summed into a grid of 0.002° cells (about 220 m north-south by 190 to 200 m east-west). Block outlines are not used, so a big oddly shaped block is smoothed into a square.
- Densities are stored in about 7% steps. Under 0.05 residents per km² reads as 0.
- The deploy job builds the file once (0.9 MB) and the app saves it on the device the first time it loads it, and with the offline pack.

## Readings for review

| # | Topic | App's reading | Basis | Admin decision |
|---|---|---|---|---|
| 1 | Which number sets the suggestion | The highest cell density anywhere in the buffered area (flight area plus contingency and ground risk buffer), not the average. The average and a head count are shown for context. | SORA 2.5 uses the maximum density in the footprint. | |
| 2 | Density to ground type | Under 5 per km² = "No people or roads"; 5 to under 500 = "A few people or roads"; 500 and up = "People, busy roads or buildings". | SORA 2.5 bands (under 5 is remote; 500 is where suburban starts). The cut points are the app's. | |
| 3 | Census is a hint, not the answer | The pilot's pick still drives hazard 6. The app shows the Census suggestion with a one-tap "Use" button. If no pick is made, the hazard 6 hint uses the Census suggestion and still asks the pilot to confirm. | James, Dec 7 2026 (scores start blank; app findings are hints). | |
| 4 | Census higher than the pilot's pick | The hazard 6 hint takes the higher of the two and says so ("check for homes in or near the buffer"). A pilot pick higher than the Census stands, since roads, work sites and events aren't in the Census. | App choice. | |
| 5 | What Census misses | Residents only, where they sleep. Not counted: traffic on roads, workers, campers, hunters, recreation, events, crews on the fire, and growth since 2020. The hint says so every time. | Census definition. | |
| 6 | Bands shown | Remote (under 5), Lightly populated (5 to 50), Sparsely populated (50 to 500), Suburban (500 to 5,000), Urban (5,000 to 50,000), Dense urban (over 50,000), per km². Shown for information; only the three-way split in row 2 feeds the risk hint. | SORA 2.5 intrinsic ground risk bands. | |
| 7 | Outside Florida | The grid covers Florida only. Out-of-state areas (PMS 250 requests) show no Census data and fall back to the pilot's pick. | Scope: FFS operations. | |

When the admin decides an item, record it in the last column and update `src/checks/population.ts`, `src/brief/risk.ts` and `test/population.test.ts`.
