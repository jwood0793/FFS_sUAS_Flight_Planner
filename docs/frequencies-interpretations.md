# Frequencies to monitor: readings for review

The Checks tab lists radio frequencies worth monitoring near the flight area,
and the brief's Communications section shows the key ones. These are the
choices the app makes. They are pending UAS program admin review; keep this
file current when the logic changes.

## Where the data comes from

- **FAA NASR 28-day subscription, `FRQ.csv` and `AWOS.csv`** (same zip the MTR
  file comes from). The deploy workflow builds `data/freq.json` once per
  cycle (`scripts/freq-parse.mjs`), for Florida and its neighbors.
- Only civil VHF voice frequencies, 118.000 to 136.975 MHz, are kept. UHF
  military, VHF low band and navaid frequencies are dropped, as are
  STAR/DP-specific approach frequencies. 121.5 is listed by the app itself.
- The app saves the last copy on the device, and the offline pack downloads
  it, so the list works without a connection.

## What the app lists

| Group | Rule |
|---|---|
| Airports and heliports | Every field with its own published frequency within the airport listing radius (at least 10 NM) of the buffered area, nearest 8. Towered fields: tower (with hours and the CTAF used when it closes), ground, ATIS. Non-towered: CTAF, plus UNICOM when different. Heliports are included because hospital helistops publish the UNICOM medevac crews use. If none are inside the radius, the nearest two within 25 NM are shown for reference. |
| Approach and center | Approach/departure frequencies that the nearest airports (within 40 NM) publish, keeping only the sector that covers the bearing from that airport to the area and dropping sectors marked above an altitude. Then up to three low-altitude frequencies from the nearest ARTCC remote sites (RCAG). |
| Weather broadcasts | Nearest three ASOS/AWOS within 25 NM, with their phone numbers. |
| Flight Service | Nearest two FSS outlets (RCO) within 60 NM, plus 1-800-WX-BRIEF. |
| Military training routes | Scheduling agency phone for each MTR corridor crossing the buffered area (no published radio frequency). |
| Fire aviation and emergency | Fixed list, see below. Shown first on emergency and ignition missions. |

## Fixed fire and emergency frequencies

| Frequency | Use | Source | Status |
|---|---|---|---|
| 168.625, Tx tone 110.9 | Air Guard, emergency only | NWCG/NIFC National Interagency Aviation Frequency Guide | National standard |
| 122.925 | Statewide air-to-air (primary) | USDA Forest Service, National Forests in Florida 2026 UAS aerial ignition MASP | Confirm FFS uses the same |
| 168.650, tone 110.9 | National Flight Following | National Interagency Aviation Frequency Guide | National standard |
| 159.300, Tx tone 156.7 | FFS Flight Following | Florida Wildfire Aviation Plan, Feb 2018 | **Unconfirmed.** James is checking (Dec 2026); the channel may be changing. Shown with an Unconfirmed tag in the app. To change it, edit `FFS_FLIGHT_FOLLOWING` in `src/checks/frequencies.ts`. |
| 121.5 | VHF emergency, listen only | 14 CFR / AIM | Standard |

## Brief

- New item: "Radios set to monitor the aviation frequencies near the area"
  (required), with the key frequencies as its detail.
- New item: "Air-to-ground channel the UAS team monitors (primary)", required
  on emergency missions (the OG resource order asks which A/G channel the UAS
  team will monitor), optional otherwise. Secondary A/G is optional.
- The old free-text "Radio frequencies" field is now "Dispatch, command and
  ground tactical channels".

## Open questions for the admin

1. Is 159.300 still the FFS flight following channel (James checking, Dec 2026; may be updated), and should any other
   FFS-wide aviation channels be listed?
2. Should the app suggest monitoring Air Guard on every fire mission, or only
   list it?
3. Is the 10 NM minimum airport radius right for frequencies, or should it
   follow the 5 NM deconfliction radius?
4. Transmitting: the app tells crews to listen, and to transmit only on
   channels their radio and role are authorized for. Does FFS want stricter
   wording?
