# Authorization check: interpretations for UAS program review

The app's authorization check (`src/checks/authorization.ts`) applies the documents below. Where they leave room for more than one reading, the app uses the reading listed here. James accepted these readings for development on Dec 6, 2026. They still need review by the FFS UAS program administrator, so treat them as provisional until then.

**Documents:** Blanket Public Agency sUAS COA 2026-ESA-19059 (COA); 14 CFR 91.113 Certificate of Waiver 91.113-2025-00043 (CoW); FFS UAS Policy and Procedures (POL); 14 CFR Part 107.

| # | Question | App's reading | Basis | Admin decision |
|---|---|---|---|---|
| 1 | Can an ELOS flight (VO keeps the aircraft in sight, PIC does not) be flown under the COA? | No. ELOS and BVLOS go to the CoW, where they get the BVLOS limits: 200 ft AGL, or within 50 ft of an object in Class G. | COA B.1: the PIC and the person on the controls must be able to see the aircraft at all times. CoW 10.a and 11. | |
| 2 | Can a BVLOS flight be flown under the COA and CoW together? | No. Fly BVLOS under the CoW by itself. | CoW 9: when used with a COA, the most restrictive provision applies, and COA B.1 requires VLOS. | |
| 3 | What is the BVLOS altitude limit in Class B, C, D or E surface areas under the CoW? | The lower of 200 ft AGL and the UAS Facility Map ceiling. | CoW Operations Authorized and 11 ("whichever is lower"). CoW 11 alone could be read as the UASFM ceiling only; the app uses the stricter reading. | |
| 4 | What is the VLOS altitude limit in Class G under the CoW? | 400 ft AGL. | CoW 10.b (VLOS up to 400 ft or the UASFM ceiling, whichever is lower). The CoW's airspace authorization paragraph mentions 200 ft; the app treats that as the BVLOS limit. | |
| 5 | When more than one path covers a flight, which does the app recommend? | COA, then CoW, then Part 107. Other paths that fit are listed as alternatives (for example, Part 107 with LAANC in Class D below the grid). | FFS preference for its own authorizations (assumed). POL I.3 allows all three. | |
| 6 | When is a NOTAM required? | For every flight under the COA or CoW; optional under Part 107. Routine flights: file 24 to 72 hours ahead. Emergency response: as soon as practical before flight (first-responder exception). Ticking NOTAM filed on the Area tab (or entering a number) clears the NOTAM check (James, Dec 8 2026). | FFS rule decided Dec 1, 2026; COA C.1 and C.4. Differs from POL V.1.m as written, which ties the NOTAM to ELOS, BVLOS, night and ignition on any path, and from V.1.m.i, which says a flight in a TFR with the agency's approval doesn't need one. POL V.1.m may need rewording to match. | |
| 7 | Can aerial ignition be flown under Part 107? | No. Ignition goes to the COA or CoW, with LOA 363L-2025-00005. | 14 CFR 107.36: a small UA may not carry hazardous material. | |

## Related rules the app enforces as written

- Two-person crew (RPIC and VO) for ELOS, BVLOS, night and aerial ignition (POL V.1.k, VI.1.e).
- A trainee needs a named qualified UASP supervisor for ELOS, BVLOS, night and ignition (POL V.1.l) and for emergency missions (POL IV.2.a.iv). A qualified UASP leads ignition missions (POL VI.1.c).
- Night under the COA requires a VO (COA E.1), even though the CoW allows BVLOS without one (CoW 11).
- Authorization documents get a caution 90 days before expiry and a stop after expiry or before the effective date.

When the admin decides an item, record the decision in the last column, update `src/checks/authorization.ts` and its tests if the reading changes, and update the provision text in `src/rules/provisions.ts`.
