/**
 * The authorization and policy provisions that each airspace check is based on.
 * Every check result lists one or more of these ids so the pilot can tap
 * "Why?" and read the rule behind it.
 *
 * Sources (FFS project scope doc v0.8 source key):
 *   COA = Blanket Public Agency sUAS COA 2026-ESA-19059 (eff. Oct 20 2026 to Oct 19 2028)
 *   CoW = 14 CFR 91.113 Certificate of Waiver 91.113-2025-00043 (eff. May 1 2025 to May 31 2029)
 *   POL = FFS UAS Policy and Procedures
 *   OG  = FFS UAS Operator's Guide 2026
 *   FFS = FFS UAS program decisions not yet written into the policy (confirmed by James, Dec 2026)
 *   MFR = aircraft manufacturer limits (FFS has not set fleet limits yet)
 *   FAA = FAA guidance (Pilot's Handbook of Aeronautical Knowledge, FAA-H-8083-25)
 *   NWCG = NWCG Standards for Fire UAS Operations (PMS 515), which the FFS policy adopts for UAS typing
 *
 * Text is quoted or closely paraphrased from the documents. If a document is
 * reissued, update this file and the effective dates below.
 */

export interface Provision {
  id: string;
  doc: 'COA' | 'CoW' | 'POL' | 'OG' | 'CFR' | 'SORA' | 'FFS' | 'MFR' | 'NWCG' | 'FAA';
  ref: string;
  title: string;
  text: string;
}

export const AUTHORIZATIONS = {
  COA: {
    number: '2026-ESA-19059',
    title: 'Blanket Area Public Agency sUAS COA',
    effective: '2026-10-20',
    expires: '2028-10-19',
  },
  CoW: {
    number: '91.113-2025-00043',
    title: '14 CFR 91.113 Certificate of Waiver (BVLOS)',
    effective: '2025-05-01',
    expires: '2029-05-31',
  },
} as const;

const list: Provision[] = [
  {
    id: 'COA-cover',
    doc: 'COA',
    ref: 'Operations Authorized (cover page)',
    title: 'Class G at or below 400 ft AGL',
    text: 'Operation of sUAS weighing less than 55 pounds and operating at speeds of less than 87 kts (100 mph) in Class G airspace at or below 400 feet AGL for the purpose of public aircraft operations.',
  },
  {
    id: 'COA-B4',
    doc: 'COA',
    ref: 'Special Provision B.4',
    title: 'Altitude and Class G only',
    text: 'Maximum altitude of 400 feet AGL or, if higher than 400 feet AGL, remain within 400 foot radius of a structure\'s upper most limit. In all cases, the UAS must remain within Class G airspace.',
  },
  {
    id: 'COA-B10',
    doc: 'COA',
    ref: 'Special Provision B.10',
    title: 'Outside the approved area: SGI',
    text: 'Requests to operate outside the approved operating area should be limited to emergency and/or life-threatening operations. Coordinate through the special government interest (SGI) process by calling the System Operations Support Center (SOSC) at 202-267-8276, or apply at https://waivers.faa.gov.',
  },
  {
    id: 'COA-C2',
    doc: 'COA',
    ref: 'Special Provision C.2',
    title: 'NOTAM area is a point and minimum radius',
    text: 'The area of operation defined in the (D) NOTAM must only be for the actual area to be flown for each day defined by a point and the minimum radius required to conduct the operation.',
  },
  {
    id: 'COA-G1',
    doc: 'COA',
    ref: 'Special Provision G.1',
    title: 'MTR and SUA deconfliction is the operator\'s job',
    text: 'Coordination and de-confliction between Military Training Routes (MTR) and Special Use Airspace (SUA) is the operator\'s responsibility. When identifying an operational area the operator must evaluate whether an MTR or SUA will be affected. If the UAS operational area overlaps an MTR or SUA, the operator will contact the scheduling agency as soon as practicable in advance to coordinate and de-conflict. Approval from the scheduling agency is required for regulatory SUA, but not for MTRs and non-regulatory SUA. If no response to coordination efforts, the operator must exercise extreme caution and remain vigilant of all MTRs and/or non-regulatory SUAs.',
  },
  {
    id: 'COA-G2',
    doc: 'COA',
    ref: 'Special Provision G.2',
    title: 'Where to find scheduling agencies',
    text: 'Scheduling agencies for MTRs are listed in the Area Planning AP/1B Military Training Routes North and South America. If unable to access AP/1B, email 9-AJV-115-UASOrganization@faa.gov with the IR/VR routes affected and the FAA will provide the scheduling agency. Scheduling agencies for SUAs are listed in FAA JO 7400.10.',
  },
  {
    id: 'COA-H',
    doc: 'COA',
    ref: 'Special Provision H',
    title: 'Airport and heliport standoff',
    text: 'Operations must only be conducted beyond the following distances from the airport reference point of a public use airport, heliport, gliderport, or water landing port listed in the Chart Supplement: (1) 5 NM from an airport having an operational control tower; (2) 3 NM from an airport having a published instrument flight procedure but no operational control tower; (3) 2 NM from an airport without a published instrument flight procedure or operational control tower; (4) 2 NM from a heliport.',
  },
  {
    id: 'COA-I1b',
    doc: 'COA',
    ref: 'Special Provision I.1.b, I.1.d',
    title: 'Lost link stays inside the operating area',
    text: 'Rally and home locations will be programmed to remain within the area defined in the NOTAM where flight operations are being conducted. Lost link procedures will be programmed to remain within the operations area and altitude.',
  },
  {
    id: 'COA-auth',
    doc: 'COA',
    ref: 'Authorization paragraph (page 6)',
    title: 'No TFR, SFRA or regulatory SUA without pre-approval',
    text: 'This COA does not authorize flight within Temporary Flight Restrictions, Special Flight Rule Areas, regulatory Special Use Airspace or the Washington DC Flight Restricted Zone (FRZ) without pre-approval.',
  },
  {
    id: 'CoW-ops',
    doc: 'CoW',
    ref: 'Operations Authorized',
    title: 'Where the CoW applies',
    text: 'BVLOS operations are permitted at or below 200 feet AGL, or within 50 feet of an object, in Class G airspace, and at or below the UASFM altitudes in Class B, C, D or E (Surface Area) airspace, whichever is lower. No part of this waiver functions as an airspace authorization for prohibited or restricted airspace.',
  },
  {
    id: 'CoW-10b',
    doc: 'CoW',
    ref: 'Provision 10.b',
    title: 'VLOS altitude under the CoW',
    text: 'During a VLOS operation, the UA may be operated up to 400 feet AGL, or UASFM grid height altitude, whichever is lower.',
  },
  {
    id: 'CoW-11',
    doc: 'CoW',
    ref: 'Provision 11',
    title: 'BVLOS altitude under the CoW',
    text: 'BVLOS operations may occur without a VO, provided the UA remains at or below 200 feet above the ground, or within 50 feet of an obstruction in Class G airspace, and at or below the UASFM altitudes in Class B, C, D or E (Surface Area) airspace.',
  },
  {
    id: 'CoW-21',
    doc: 'CoW',
    ref: 'Provision 21',
    title: 'Stay clear of airport traffic',
    text: 'The remote PIC must ensure there is always a safe operating distance between other aviation activities and their UA. The sUAS shall not be operated in a manner that interferes with operations or traffic patterns at any airport, heliport, or seaplane base.',
  },
  {
    id: 'CoW-22',
    doc: 'CoW',
    ref: 'Provision 22',
    title: 'Coordinate with crewed response aircraft',
    text: 'The operator must coordinate and deconflict their activities with other known first responder and emergency response entities flying manned aircraft and must give way to all other manned aircraft.',
  },
  {
    id: 'CoW-23',
    doc: 'CoW',
    ref: 'Provision 23',
    title: 'Review the UASFM and TFRs before each flight',
    text: 'The operator is responsible for reviewing the current UAS Facility Map (UASFM) prior to each flight, noting any changes to the area of operations (e.g., airspace modifications or temporary flight restrictions [TFR]). UASFM: https://udds-faa.opendata.arcgis.com.',
  },
  {
    id: 'CoW-24',
    doc: 'CoW',
    ref: 'Provision 24',
    title: 'Prohibited and restricted areas need permission',
    text: 'No person may operate a UA in a prohibited area or restricted area unless that person has permission from the using or controlling agency, as appropriate. The AP/1A and AP/1B (DoD FLIP) list agencies scheduling special use airspace: https://www.daip.jcs.mil/pdf/ap1b.pdf.',
  },
  {
    id: 'CoW-28',
    doc: 'CoW',
    ref: 'Provision 28.b.1',
    title: '1-mile hazard checklist: aviation hazards',
    text: 'Before any flight under the waiver, a checklist must identify ground and air hazards within 1 statute mile of the intended operating area or route of flight, including areas or routes of low-level helicopter and airplane operations, such as helipads, grass airstrips, airports, military operations areas below 500 feet AGL, tour operator flights, and farmland suitable for agricultural aircraft operations. It must be briefed to VOs and persons flying the drone.',
  },
  {
    id: 'CoW-28b3',
    doc: 'CoW',
    ref: 'Provision 28.b.3',
    title: '1-mile hazard checklist: highest obstacle',
    text: 'The pre-flight checklist must identify the highest obstacle or obstruction that may be encountered within 1 statute mile of the intended operating area or route of flight.',
  },
  {
    id: 'CoW-30',
    doc: 'CoW',
    ref: 'Provision 30',
    title: 'Above the UASFM: ATO COA',
    text: 'For all sUAS requests in controlled airspace above the UASFM altitudes, above 400 feet AGL, or further than 50 feet from an object in Class G airspace, the operator must apply for an ATO COA at https://caps.faa.gov/coaportal.',
  },
  {
    id: 'POL-I3f',
    doc: 'POL',
    ref: 'Section I.3.f',
    title: 'Restricted, prohibited and special areas',
    text: 'All UAS operations within restricted, prohibited and special areas must be authorized by the controlling authority. FFS UAS Remote Pilots must comply with any restrictions placed on the operation by the controlling authority for the airspace in which the UAS mission is taking place.',
  },
  {
    id: 'POL-V1f',
    doc: 'POL',
    ref: 'Section V.1.f to V.1.j',
    title: 'Give way to and separate from crewed aircraft',
    text: 'Always give way to manned aviation. UAS may not fly alongside manned aircraft outside active emergency operations. During emergencies, flying alongside fixed-wing aircraft needs an enforced TFR or deconfliction by the FFS IC or designee; alongside rotor-wing aircraft it also requires operations no closer than 2 nautical miles from one another. Multiple UAS in proximity need IC approval.',
  },
  {
    id: 'POL-V1m',
    doc: 'POL',
    ref: 'Section V.1.m.i',
    title: 'Flying in a TFR',
    text: 'UAS operations flown in a TFR, with proper approval from the TFR scheduling agency, do not require a NOTAM, but one is highly recommended. (Definitions: an SGI waiver is required for UAS wanting access to fly within a TFR.)',
  },
  {
    id: 'OG-12',
    doc: 'OG',
    ref: 'Section 12, dispatch form MTR/SUA and Aircraft Hazard fields',
    title: 'MTR/SUA and hazards on the dispatch form',
    text: 'The UAS dispatch request records MTR/SUA conflicts and aircraft hazards for the operating area.',
  },
  {
    id: 'OG-7',
    doc: 'OG',
    ref: 'Section 7, Flight Log Organizer',
    title: 'Nearest airport',
    text: 'The Flight Log Organizer records the nearest airport for each mission.',
  },
  {
    id: 'CFR-91.137',
    doc: 'CFR',
    ref: '14 CFR 91.137',
    title: 'Disaster and hazard area TFRs (wildfire)',
    text: 'Temporary flight restrictions in the vicinity of disaster or hazard areas, including wildfires. Only aircraft participating in relief activities under the direction of the official in charge, or as otherwise allowed by the TFR, may operate in the area.',
  },
  {
    id: 'SORA-buffer',
    doc: 'SORA',
    ref: 'JARUS SORA semantic model; FFS scope A12',
    title: 'Buffered operating area',
    text: 'The drawn flight area (flight geography) is grown by a contingency margin (GPS and position-holding error, reaction time, and stopping distance) and then by a ground-risk buffer (1:1 with the maximum height for multirotors). Every airspace check runs on the buffered area, so a hazard just outside the drawn line is still caught. FFS adopted this idea from the SORA paper (Schnüriger et al. 2025) without adopting full SORA.',
  },
  // ---------- Authorization check (scope section B) ----------
  {
    id: 'COA-dates',
    doc: 'COA',
    ref: 'Cover page',
    title: 'COA effective dates',
    text: 'The certificate is effective from October 20, 2026, to October 19, 2028, inclusive, and is subject to cancellation at any time upon notice by the Administrator.',
  },
  {
    id: 'COA-A2',
    doc: 'COA',
    ref: 'Special Provision A.2',
    title: 'Copy at each operating location',
    text: 'A copy of the COA including the special limitations must be immediately available to all operational personnel at each operating location whenever UAS operations are conducted.',
  },
  {
    id: 'COA-B1',
    doc: 'COA',
    ref: 'Special Provision B.1',
    title: 'Visual line of sight',
    text: 'The UA must be operated within visual line of sight (VLOS) of the Pilot in Command (PIC) and the person manipulating the flight controls at all times, using human vision unaided by any device other than corrective lenses. Visual observers allow the PIC to conduct other mission-critical duties (such as checking displays) while still ensuring situational awareness of the UA.',
  },
  {
    id: 'COA-C1',
    doc: 'COA',
    ref: 'Special Provision C.1',
    title: '(D) NOTAM 24 to 72 hours ahead',
    text: 'A Distant (D) NOTAM must be issued prior to conducting UAS operations not more than 72 hours in advance, but not less than 24 hours prior to the operation for routine operations. File through local base operations or the (D) NOTAM issuing authority, or call the NOTAM Flight Service Station at 1-877-4-US-NTMS (1-877-487-6867). They need: (1) name and contact information of the pilot filing; (2) location, altitude and operating area; (3) time and nature of the activity.',
  },
  {
    id: 'COA-C3',
    doc: 'COA',
    ref: 'Special Provision C.3',
    title: 'Cancel the NOTAM',
    text: 'Operator must cancel (D) NOTAMs when UAS operations are completed or will not be conducted.',
  },
  {
    id: 'COA-C4',
    doc: 'COA',
    ref: 'Special Provision C.4',
    title: 'First responder NOTAM exception',
    text: 'For first responders only. Due to the immediacy of some emergency management operations, the (D) NOTAM may be issued as soon as practical before flight, and if the issuance of a (D) NOTAM may endanger the safety of persons on the ground, it may be excluded. If the (D) NOTAM is not issued, the proponent must be prepared to provide justification to the FAA upon request.',
  },
  {
    id: 'COA-E',
    doc: 'COA',
    ref: 'Special Provision E',
    title: 'Night operations',
    text: 'Small UAS operations may be conducted at night, as defined in 14 CFR 1.1, provided: (1) all operations use one or more VOs; (2) the remote PIC and VO are trained, with documentation, to recognize and overcome visual illusions caused by darkness and understand physiological conditions which may degrade night vision; (3) the sUA has lighted anti-collision lighting visible from no less than 3 statute miles, and position lighting per 91.209.',
  },
  {
    id: 'CoW-dates',
    doc: 'CoW',
    ref: 'Cover page',
    title: 'CoW effective dates',
    text: 'This Certificate of Waiver is effective from May 1, 2025, to May 31, 2029, and is subject to cancellation at any time upon notice by the Administrator.',
  },
  {
    id: 'CoW-2',
    doc: 'CoW',
    ref: 'Provision 2',
    title: 'Not combined with other waivers',
    text: 'This Waiver may not be combined with any other waiver(s), authorization(s), or exemption(s) without specific authorization from the FAA.',
  },
  {
    id: 'CoW-4',
    doc: 'CoW',
    ref: 'Provision 4',
    title: 'Copy at the ground control station',
    text: 'A copy of this Waiver must be accessible and available to the remote PIC at the ground control station during sUA operations under this Waiver. A digital copy is acceptable.',
  },
  {
    id: 'CoW-9',
    doc: 'CoW',
    ref: 'Provision 9',
    title: 'With a COA, the most restrictive provision applies',
    text: 'If operations under this Waiver are being conducted in conjunction with a COA or grant of exemption, then all provisions of those documents must be complied with in addition to the provisions of this Waiver. If there is a conflict in provisions between the documents, the Operator is responsible to comply with the most restrictive provision.',
  },
  {
    id: 'CoW-12',
    doc: 'CoW',
    ref: 'Provision 12',
    title: 'Anti-collision lighting and night training',
    text: 'The sUA must be equipped with anti-collision lighting visible to 1 statute mile for daytime operations and 3 statute miles for civil twilight and/or night operations, plus position lighting per 91.209. Before civil twilight or night operations the remote PIC and VO (if used) must be trained, with documentation, to recognize and overcome visual illusions caused by darkness.',
  },
  {
    id: 'CoW-31',
    doc: 'CoW',
    ref: 'Provision 31',
    title: 'Emergencies beyond the CoW: SGI',
    text: 'For emergency operations where the operator needs to exceed the limitations of this CoW, a request for a Special Governmental Interest COA/Waiver must be submitted to the FAA\'s System Operations Support Center: https://www.faa.gov/uas/advanced_operations/emergency_situations/.',
  },
  {
    id: 'CoW-34',
    doc: 'CoW',
    ref: 'Provisions 34 and 35',
    title: 'ADS-B In detection',
    text: 'Must use a detection system to identify aircraft that are transmitting on ADS-B Out (978 MHz and 1090 MHz). ADS-B Out transmissions must be received through a sensor or receiver owned, operated or controlled by the Operator, onboard the UA itself, or an FAA approved UTM third party data service provider.',
  },
  {
    id: 'FFS-NOTAM',
    doc: 'FFS',
    ref: 'FFS NOTAM rule (scope doc, confirmed Dec 1 2026)',
    title: 'NOTAM for every COA or CoW flight',
    text: 'FFS files a (D) NOTAM for every flight under the COA or the CoW. A flight under Part 107 does not need one, though filing is optional. (POL V.1.m currently ties the NOTAM to ELOS, BVLOS, night and aerial ignition missions; this FFS rule is broader for COA and CoW flights.)',
  },
  {
    id: 'POL-I3a',
    doc: 'POL',
    ref: 'Section I.3',
    title: 'Authorization paths FFS may fly under',
    text: 'FFS UAS operations may be conducted: (a) under 14 CFR Part 107; (b) under 14 CFR Part 91 for public aircraft operations; (c) under an active FAA UAS Certificate of Waiver (CoW) or Certificate of Authorization (COA); (d) under a standalone CoW or COA for a specific mission, reviewed and coordinated with the UAS Operations Manager before submittal to the FAA.',
  },
  {
    id: 'POL-IV2a',
    doc: 'POL',
    ref: 'Section IV.2.a.iv',
    title: 'Trainees without a qualified UASP',
    text: 'Trainees must be observed completing all Taskbook tasks by a fully qualified FFS UASP. An FFS UASP (T) may operate the UAS for training and proficiency purposes without the presence of a fully qualified UASP, in non-emergency situations only.',
  },
  {
    id: 'POL-V1k',
    doc: 'POL',
    ref: 'Section V.1.k',
    title: 'Two-person crew',
    text: 'All UAS operations conducting Extended Visual Line of Sight (ELOS), Beyond Visual Line of Sight (BVLOS), Nighttime Operations, and Aerial Ignition missions will always consist of, at minimum, a two person UAS flight crew: the RPIC and a VO. Additional Remote Pilots and VOs may be appointed by the RPIC if necessary for mission success.',
  },
  {
    id: 'POL-V1l',
    doc: 'POL',
    ref: 'Section V.1.l',
    title: 'Trainee supervision',
    text: 'A UASP(T) may not conduct an Extended Visual Line of Sight (ELOS), Beyond Visual Line of Sight (BVLOS), Nighttime Operation, or Aerial Ignition mission without the direct supervision of a fully qualified UASP.',
  },
  {
    id: 'POL-VI1',
    doc: 'POL',
    ref: 'Section VI.1.b to VI.1.e, VI.1.k',
    title: 'Aerial ignition crew',
    text: 'No person may act as Remote Pilot or RPIC while also performing the duties of Burn Boss/IC. Aerial ignition missions may only be led by a fully qualified FFS UASP; a UASP(T) may act as Remote Pilot under direct supervision of a fully qualified UASP. Ignition missions always have at least a two person crew (RPIC and VO). The RPIC may not execute any aerial ignition without the approval of the assigned Burn Boss/IC on scene.',
  },
  {
    id: 'CFR-107.29',
    doc: 'CFR',
    ref: '14 CFR 107.29',
    title: 'Part 107 night and civil twilight',
    text: 'No person may operate a small UAS at night, or during civil twilight, unless the small unmanned aircraft has lighted anti-collision lighting visible for at least 3 statute miles with a flash rate sufficient to avoid a collision. For night operations the remote pilot must also have completed the current knowledge test or recurrent training.',
  },
  {
    id: 'CFR-107.31',
    doc: 'CFR',
    ref: '14 CFR 107.31',
    title: 'Part 107 visual line of sight',
    text: 'With vision unaided by any device other than corrective lenses, the remote PIC, the VO (if one is used), and the person manipulating the controls must be able to see the unmanned aircraft throughout the entire flight. Throughout the flight, that ability must be exercised by either the VO or the remote PIC and person manipulating the controls. BVLOS needs a waiver.',
  },
  {
    id: 'CFR-107.36',
    doc: 'CFR',
    ref: '14 CFR 107.36',
    title: 'No hazardous material under Part 107',
    text: 'A small unmanned aircraft may not carry hazardous material.',
  },
  {
    id: 'CFR-107.41',
    doc: 'CFR',
    ref: '14 CFR 107.41',
    title: 'Part 107 in controlled airspace',
    text: 'No person may operate a small unmanned aircraft in Class B, Class C, or Class D airspace or within the lateral boundaries of the surface area of Class E airspace designated for an airport unless that person has prior authorization from Air Traffic Control (LAANC up to the UAS Facility Map ceiling, or FAADroneZone).',
  },
  {
    id: 'CFR-107.51',
    doc: 'CFR',
    ref: '14 CFR 107.51(b)',
    title: 'Part 107 altitude',
    text: 'The altitude of the small unmanned aircraft cannot be higher than 400 feet above ground level, unless the small unmanned aircraft is flown within a 400-foot radius of a structure and does not fly higher than 400 feet above the structure\'s immediate uppermost limit.',
  },
  // ---- Weather (scope section C) ----
  {
    id: 'COA-B5',
    doc: 'COA',
    ref: 'Special Provision B.5',
    title: 'Visibility 3 SM',
    text: 'Minimum visibility of 3 statute miles from control station.',
  },
  {
    id: 'CoW-17',
    doc: 'CoW',
    ref: 'Provision 17',
    title: 'Flight visibility 3 SM',
    text: 'The minimum flight visibility, as observed from the location of the control station, must be no less than 3 statute miles. Flight visibility means the average slant distance from the control station at which prominent unlighted objects may be seen and identified by day and prominent lighted objects may be seen and identified by night.',
  },
  {
    id: 'CoW-18',
    doc: 'CoW',
    ref: 'Provision 18',
    title: 'Distance from clouds',
    text: 'The minimum distance of the sUA from clouds must be no less than: (a) 500 feet below the cloud; and (b) 2,000 feet horizontally from the cloud.',
  },
  {
    id: 'CFR-107.51cd',
    doc: 'CFR',
    ref: '14 CFR 107.51(c) and (d)',
    title: 'Part 107 visibility and cloud clearance',
    text: 'The minimum flight visibility, as observed from the location of the control station, must be no less than 3 statute miles. The minimum distance of the small unmanned aircraft from clouds must be no less than 500 feet below the cloud and 2,000 feet horizontally from the cloud.',
  },
  {
    id: 'CFR-1.1-night',
    doc: 'CFR',
    ref: '14 CFR 1.1',
    title: 'Definition of night',
    text: 'Night means the time between the end of evening civil twilight and the beginning of morning civil twilight, as published in the Air Almanac, converted to local time. (The app computes civil twilight as the sun 6 degrees below the horizon.)',
  },
  {
    id: 'POL-V2a3',
    doc: 'POL',
    ref: 'Sections V.2.a.iii and V.2.b.iii',
    title: 'Monitor the weather before and after takeoff',
    text: 'Before takeoff and after takeoff: monitor forecasted and current weather conditions to ensure the UAS can safely and effectively perform the intended operations.',
  },
  {
    id: 'FFS-PMS250',
    doc: 'FFS',
    ref: 'PMS 250 (scope doc C4)',
    title: 'Sunset + 30 minutes',
    text: 'The PMS 250 dispatch form, required only when requesting an out-of-district UAS, asks for the time of sunset plus 30 minutes.',
  },
  {
    id: 'MFR-limits',
    doc: 'MFR',
    ref: 'Aircraft manual',
    title: 'Fly within the aircraft\'s limits',
    text: 'Wind, temperature and density altitude limits come from the aircraft profile picked on the Area tab, which starts from the manufacturer\'s published specs. FFS has not set fleet-wide weather limits yet (open question in the scope doc); use the lower of the manufacturer limit and any FFS limit. The app flags wind at 80% of the limit as a caution and above the limit as a stop.',
  },
  {
    id: 'FAA-altimeter',
    doc: 'FAA',
    ref: "Pilot's Handbook of Aeronautical Knowledge, ch. 8 and 11",
    title: 'Altimeter setting, pressure altitude and density altitude',
    text: 'The altimeter setting is the station pressure corrected to sea level. An altimeter set to it reads the field elevation on the ground and close to true altitude (MSL) in flight; a setting about 1 inHg wrong puts the reading about 1,000 ft off, and set too high it reads high. Pressure altitude is what an altimeter set to 29.92 inHg reads. Density altitude is pressure altitude corrected for non-standard temperature; high density altitude means less lift and thrust. The app reduces the setting to station pressure at the chosen ground elevation (standard atmosphere), counts humidity with virtual temperature, and adds the planned height above ground to the ground values. It is a planning aid: drones show height above the takeoff point, and Part 107 altitude limits are above ground level.',
  },
  // ---------- Pre-flight brief and risk assessment (scope section D) ----------
  {
    id: 'OG-1',
    doc: 'OG',
    ref: 'Section 1, Pre-Flight Briefing',
    title: 'Pre-flight briefing',
    text: 'Big 3: airspace authorization (COA/CoW/NOTAM/SGI), FFS carded pilot, FFS aircraft. Mission: objectives and intent, what success looks like, roles and responsibilities of the flight crew (who is responsible for the aircraft, who for radio traffic). Communications: dispatch/IC contacted, aerial supervision contacted if applicable, radios on the correct frequencies. Safety: weather current and forecast; airspace deconflicted with agency, private and military aircraft; contact information at hand (Dispatch, ATC, ARTCC); flight plans; aircraft capable of the mission; known obstacles, hazards or issues; emergency plans (fly-away, hang fire, medical, safety zones and escape routes). Ensure a full understanding of chain of command and assigned roles (CRM).',
  },
  {
    id: 'OG-5',
    doc: 'OG',
    ref: 'Section 5',
    title: 'Aircraft preflight checklist',
    text: 'Each UAS model has its own preflight checklist that must be performed for each flight, in the logging app or on the paper/PDF copy.',
  },
  {
    id: 'OG-6',
    doc: 'OG',
    ref: 'Section 6',
    title: 'Aerial ignition communication sequence',
    text: 'Start: RPIC "Requesting UAS takeoff to begin Aerial Ignition"; Supervisor "Takeoff Granted, Begin Aerial Ignition"; RPIC "Taking Off"; RPIC "Firing Began". End (battery swap, hopper reload, mission end): RPIC "Firing stopped"; "Returning to Land"; "UAS/Drone Landed"; Supervisor "Confirm, UAS/Drone Landed". A proper RPIC to Supervisor briefing is required before all aerial ignition operations.',
  },
  {
    id: 'POL-III',
    doc: 'POL',
    ref: 'Section III (introduction)',
    title: 'Mission risk assessments',
    text: 'The number of personnel required varies with the mission. Mission-specific operations and risk assessments establish the staffing roles and responsibilities for those missions.',
  },
  {
    id: 'POL-V1e',
    doc: 'POL',
    ref: 'Section V.1.e',
    title: 'Landowner permission',
    text: 'When operating over land not managed directly by FFS, during non-emergency operations, the RPIC must receive permission using FDACS Form #11009, Permission for UAS Operations.',
  },
  {
    id: 'POL-V2a1',
    doc: 'POL',
    ref: 'Section V.2.a.i',
    title: 'Confirm authorizations',
    text: 'Before takeoff: confirm authorizations (agency, incident, airspace).',
  },
  {
    id: 'POL-V2a2',
    doc: 'POL',
    ref: 'Section V.2.a.ii',
    title: 'Confirm communications',
    text: 'Before takeoff: confirm and test communications (AM/FM/cell/satellite), if applicable.',
  },
  {
    id: 'POL-V2a8',
    doc: 'POL',
    ref: 'Section V.2.a.viii',
    title: 'Discrepancies ground the aircraft',
    text: 'If a discrepancy or mechanical issue found during the pre-flight inspection would make the aircraft unsafe, it is grounded until the appropriate maintenance is performed and logged.',
  },
  {
    id: 'POL-V2b4',
    doc: 'POL',
    ref: 'Section V.2.b.iii to v',
    title: 'Keep reassessing after takeoff',
    text: 'After takeoff: monitor forecast and current weather; actively monitor battery status so the aircraft can always return to its origination point under its own power; actively monitor the airspace near the operation for all other aircraft.',
  },
  {
    id: 'POL-VI1h',
    doc: 'POL',
    ref: 'Section VI.1.h',
    title: 'Ignition geofence',
    text: 'The RPIC must use the Geofence settings in the Drone Amplified app for all aerial ignition missions. The geofence must be set at least 50 feet inside the burn unit boundary.',
  },
  {
    id: 'POL-VI1i',
    doc: 'POL',
    ref: 'Section VI.1.i',
    title: 'Ignition 500 ft from structures',
    text: 'All UAS aerial ignition missions must be performed at least 500 ft from any structure, unless approved by the UAS Operations Manager.',
  },
  {
    id: 'CoW-19',
    doc: 'CoW',
    ref: 'Provision 19',
    title: 'Over people and moving vehicles',
    text: 'Operations over people and moving vehicles are only authorized if the sUA is Part 107 subpart D Category 1 to 4 compliant (FAA Declaration of Compliance list), or a small sUA with prop guards, or a heavier sUA with an ASTM F3322 parachute and prop guards, or where needed to safeguard human life (then no lower or longer than necessary).',
  },
  {
    id: 'CoW-27',
    doc: 'CoW',
    ref: 'Provision 27',
    title: 'Return-to-home altitude',
    text: 'Before takeoff the sUAS must be programmed to return home if the signal is lost. The RTH altitude must avoid any obstructions along the RTH route, and stay at or below 200 ft AGL or within 50 ft of an obstruction in Class G, and at or below the UASFM altitudes in Class B, C, D or E surface areas.',
  },
  {
    id: 'CoW-28b2',
    doc: 'CoW',
    ref: 'Provision 28.b.2',
    title: '1-mile hazard checklist: people and vehicles',
    text: 'The pre-flight checklist must identify the locations of expected pedestrian and/or vehicular traffic within 1 statute mile of the operating area or route.',
  },
  {
    id: 'CoW-28b4',
    doc: 'CoW',
    ref: 'Provision 28.b.4 and 28.b.5; note',
    title: '1-mile hazard checklist: C2 and launch site',
    text: 'The checklist must validate that command and control (C2) signal strength is sufficient through the entire route, and validate a suitable launch/recovery site. Note: during critical/urgent emergency management operations the checklist should be considered but is not required.',
  },
  {
    id: 'CoW-29',
    doc: 'CoW',
    ref: 'Provision 29',
    title: 'Emergency and fly-away',
    text: 'If an emergency or fly-away heads toward an area or airport where the UA may create a hazard to aviation, the PIC immediately contacts the ATC facility with jurisdiction and gives the nature of the emergency, last known UA position, altitude and direction, and maximum remaining flight time.',
  },
  {
    id: 'FFS-risk',
    doc: 'FFS',
    ref: 'Scope doc risk assessment (provisionally accepted Dec 1, 2026)',
    title: 'Risk assessment and approval levels',
    text: 'FFS has no risk assessment form, so the app uses this one: 12 hazards scored for severity (1 Negligible to 4 Catastrophic) and likelihood (1 Improbable to 5 Frequent), mitigations recorded, residual risk rescored. The highest residual risk sets who accepts it: Low and Medium, the RPIC (Medium with mitigations briefed to the crew); High, the UAS Operations Manager, or the IC / Burn Boss on an incident or burn; Extremely High, no-go. Accepted for now by James on Dec 1, 2026, pending field use and UAS program review.',
  },
  {
    id: 'SORA-population',
    doc: 'SORA',
    ref: 'JARUS SORA 2.5 intrinsic ground risk; FFS scope D6',
    title: 'Population density under the area',
    text: 'SORA 2.5 rates ground risk from the highest population density anywhere in the flight area plus its ground risk buffer, in bands of under 5, 50, 500, 5,000 and 50,000 people per km². The app reads 2020 Census block counts, spread over a grid of about 200 m cells, and suggests a ground type from the highest cell in the buffered area: under 5 per km² = no people or roads; under 500 = a few people or roads; 500 and up = people, busy roads or buildings. Census counts residents at home, so roads, work sites, campgrounds, events and growth since 2020 are not in it. The pilot confirms what is actually there.',
  },
  {
    id: 'SORA-groups',
    doc: 'SORA',
    ref: 'JARUS SORA idea; FFS scope D6',
    title: 'Air, ground and operational risk rated separately',
    text: 'Borrowed from SORA (Schnüriger et al. 2025): the hazards are grouped into air risk (1, 2), ground risk (6, 7, 12) and operational risk (3, 4, 5, 8 to 11), each with its own rating, so the pilot can see where the risk comes from. The overall rating is still the highest of the three. FFS did not adopt full SORA; its COA and CoW already authorize the operations.',
  },
  {
    id: 'COA-B2',
    doc: 'COA',
    ref: 'Special Provisions B.2 and B.3',
    title: 'Yield right of way; FPV is not see-and-avoid',
    text: 'Must yield right of way to other aircraft, manned or unmanned. A first-person view camera cannot satisfy the see-and-avoid requirement, but can be used as long as the visual requirement is satisfied in other ways.',
  },
  {
    id: 'CoW-20',
    doc: 'CoW',
    ref: 'Provision 20',
    title: 'Situational awareness of air traffic',
    text: 'The remote PIC must have situational awareness of air traffic in the vicinity of the operation, and be in compliance with 14 CFR 91.111(a), Operating Near Other Aircraft.',
  },
  {
    id: 'CoW-37',
    doc: 'CoW',
    ref: 'Provision 37.a',
    title: 'Report close calls with crewed aircraft',
    text: 'The operator must report to the FAA by email (9-AVS-AFS-750-91.113Waivers@faa.gov) each event where a UA was operated less than 500 feet vertically and/or horizontally from an aircraft with at least one person onboard, including the closest point of approach as straight-line, horizontal and vertical distances.',
  },
  {
    id: 'POL-V1j',
    doc: 'POL',
    ref: 'Section V.1.j',
    title: 'Multiple UAS on an emergency',
    text: 'Operations where multiple UAS are requesting to fly within proximity during emergency operations must be approved by the FFS Incident Commander.',
  },
  {
    id: 'POL-II2',
    doc: 'POL',
    ref: 'Section II.2, UAS Typing',
    title: 'FFS UAS are not visible to crewed aircraft electronically',
    text: 'Type 3 and 4 aircraft are generally agency operated and perform situational awareness, mapping and aerial ignition missions on or near the fireline. They do not carry Mode C transponders or ADS-B Out equipment, and none have Automated Flight Following.',
  },
  {
    id: 'NWCG-AirGuard',
    doc: 'NWCG',
    ref: 'National Interagency Aviation Frequency Guide',
    title: 'Air Guard and flight following frequencies',
    text: 'Air Guard, 168.6250 MHz with a 110.9 Hz transmit tone, is a national interagency frequency for emergency air-to-air and ground-to-air contact and for initial call, recall and redirection of aircraft when no other frequency is available. Dispatch centers and assigned aircraft monitor it. National Flight Following, 168.6500 MHz with tone 110.9, carries flight following and dispatch traffic, not tactical traffic. Incident air-to-ground, air-to-air and command channels come from the IAP (ICS-205) or dispatch. Statewide air-to-air in Florida: 122.925 MHz, as listed in the National Forests in Florida 2026 aviation plans.',
  },
  {
    id: 'PMS515-FTA',
    doc: 'NWCG',
    ref: 'PMS 515, Airspace Coordination: Fire Traffic Area',
    title: 'Fire Traffic Area: communication, clearance, comply',
    text: 'The FTA is a 12 NM radius around the incident, with an initial-contact ring at 12 NM and a no-communication ring at 7 NM. UAS are usually launched inside the FTA, so the UAS crew follows the FTA protocol before launch: make contact with aerial supervision (ATGS, ASM or HLCO) on the assigned frequency, get clearance, and comply. The UAS holds on the ground until clearance is received and understood. Inside an active TFR, clearance from the controlling aircraft is required before UAS operations. With no aerial supervision on scene, the first aircraft on scene sets up the FTA. Applied here as a reading, since the FFS policy adopts PMS 515 for UAS typing; pending UAS program review.',
  },
];

export const PROVISIONS: Record<string, Provision> = Object.fromEntries(list.map((p) => [p.id, p]));

export function provision(id: string): Provision {
  const p = PROVISIONS[id];
  if (!p) throw new Error(`Unknown provision ${id}`);
  return p;
}
