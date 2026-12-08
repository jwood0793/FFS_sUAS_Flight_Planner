# NOTAM filing helper: readings for review

The Tools tab has a NOTAM filing helper. It fills in what Flight Service asks
for from the flight area and the plan, ready to copy into 1800wxbrief.com or
read out on the phone. FFS pilots usually call Flight Service on
1-800-WX-BRIEF (James, Dec 8 2026); the 1800wxbrief UAS form only works on
the desktop site, so the phone readout comes first. These are the choices it makes. They are pending UAS
program admin review; keep this file current when the logic changes.

## When a NOTAM is needed

Unchanged from the authorization check: FFS files a (D) NOTAM for every flight
under the COA or the CoW; under Part 107 it is optional (FFS rule, confirmed
Dec 1 2026). POL V.1.m (ELOS, BVLOS, night, ignition) is covered by that rule.
The CoW itself has no NOTAM provision, so CoW flights follow the FFS rule and
the COA's C provisions.

## What it fills in

| Field | Reading |
|---|---|
| Center point, fix/radial/distance | Nearest operating VOR, VOR/DME or VORTAC in the NASR `NAV_BASE.csv` file. Radial = true bearing from the VOR minus the station's published magnetic variation (`MAG_VARN`, west adds), rounded to a whole degree, 001 to 360. Distance in NM to 0.1. Written as the 1800wxbrief form and FAA NOTAM examples do: `GNV130009.7`. The next two VORs are listed in case FSS asks for another. |
| Center point, lat/long | Same point as `DDMMSSN DDDMMSSW` (NIFC guidance: 6 and 7 digits, zero-padded), also shown in DMS and degrees-decimal-minutes. |
| Radius | COA C.2: a point and the minimum radius. The circle covers the flight area and its buffer (James, Dec 8 2026): a drawn circle's radius plus the buffer, or the smallest circle around the buffered polygon or route. The same circle is drawn on the map, shown on the Area tab and exported to KML. Rounded up to the next 0.1 NM, never below 0.1 NM. |
| Altitude | `SFC-<max altitude>FT AGL`, from the Area tab. When the checks have a ground elevation, an approximate MSL top (rounded up to 100 ft) is shown for FSS if asked. |
| Times | Planned start and start plus duration, shown in UTC (what FSS uses) and local time. |
| Authorization | Flight Service has not asked James for it on the main line, but the 1800wxbrief form does. `2026-ESA-19059-COA` for the COA (NIFC format: year, service center, number, COA); the CoW number for CoW flights; both for COA + CoW. Before the checks run, the COA is shown. |
| Nature of activity | "Florida Forest Service public aircraft UAS ..." by mission type (operations, emergency response, training, aerial ignition), with ELOS/BVLOS and night added, plus any extra words the pilot types. |
| Aircraft ID | Typed by the pilot: FAA registration number of the primary aircraft. |
| Contact | Pilot filing (defaults to the RPIC on the Brief tab) and a phone number reachable during the flight (COA C.1.b). |

## Warnings

- Filing window (COA C.1): opens 72 hours and closes 24 hours before the start. Emergency response: as soon as practical (C.4).
- More than 400 ft AGL on a COA or CoW flight.
- Window runs past local midnight: C.2 defines the area for each day, so one NOTAM per day.
- Radius over 3 NM: a nudge toward the minimum radius (C.2). The 3 NM figure is the app's, not FAA's.
- No VOR list on the device: lat/long only.
- Cancel the NOTAM when done or not flying (C.3).

## Settled with James (Dec 8 2026)

1. Filing: by phone to 1-800-WX-BRIEF. 1800wxbrief.com does not work well on phones.
2. Radius: covers the flight area plus the buffer.
3. COA number: not asked for on the phone so far; kept in the readout in case.
