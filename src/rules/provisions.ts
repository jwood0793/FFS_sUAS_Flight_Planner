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
 *
 * Text is quoted or closely paraphrased from the documents. If a document is
 * reissued, update this file and the effective dates below.
 */

export interface Provision {
  id: string;
  doc: 'COA' | 'CoW' | 'POL' | 'OG' | 'CFR' | 'SORA';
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
];

export const PROVISIONS: Record<string, Provision> = Object.fromEntries(list.map((p) => [p.id, p]));

export function provision(id: string): Provision {
  const p = PROVISIONS[id];
  if (!p) throw new Error(`Unknown provision ${id}`);
  return p;
}
