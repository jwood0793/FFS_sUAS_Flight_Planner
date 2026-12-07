/**
 * FAA public data sources used by the airspace checks.
 *
 * ArcGIS layers come from the FAA Aeronautical Data Delivery Service (ADDS)
 * open data org, which republishes NASR data on the 28/56-day cycle:
 *   https://adds-faa.opendata.arcgis.com
 * UAS Facility Map grid comes from the FAA UAS Data Delivery System (UDDS),
 * the source CoW provision 23 names.
 * TFRs come from the FAA TFR site's public GeoServer (tfr.faa.gov).
 */

const ADDS = 'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services';

export type DatasetId = 'classAirspace' | 'sua' | 'mtr' | 'airports' | 'uasfm' | 'obstacles';

export interface ArcgisDataset {
  id: DatasetId;
  title: string;
  layerUrl: string;
  outFields: string[];
  /** Extra filter applied to every query. */
  where?: string;
  /** Normal FAA update cycle, days, for the staleness warning. */
  cycleDays: number;
  homepage: string;
}

export const DATASETS: Record<DatasetId, ArcgisDataset> = {
  classAirspace: {
    id: 'classAirspace',
    title: 'Class airspace (B, C, D, E)',
    layerUrl: `${ADDS}/Class_Airspace/FeatureServer/0`,
    outFields: ['IDENT', 'NAME', 'CLASS', 'LOCAL_TYPE', 'TYPE_CODE', 'LOWER_VAL', 'LOWER_UOM', 'LOWER_CODE', 'LOWER_DESC', 'UPPER_VAL', 'UPPER_UOM', 'UPPER_CODE', 'UPPER_DESC', 'WKHR_CODE', 'WKHR_RMK'],
    cycleDays: 56,
    homepage: 'https://adds-faa.opendata.arcgis.com/datasets/faa::class-airspace',
  },
  sua: {
    id: 'sua',
    title: 'Special use airspace',
    layerUrl: `${ADDS}/Special_Use_Airspace/FeatureServer/0`,
    outFields: ['NAME', 'TYPE_CODE', 'CLASS', 'LOWER_VAL', 'LOWER_UOM', 'LOWER_CODE', 'LOWER_DESC', 'UPPER_VAL', 'UPPER_UOM', 'UPPER_CODE', 'UPPER_DESC', 'TIMESOFUSE', 'CONT_AGENT', 'COMM_NAME', 'REMARKS', 'CITY', 'STATE'],
    cycleDays: 56,
    homepage: 'https://adds-faa.opendata.arcgis.com/datasets/faa::special-use-airspace',
  },
  mtr: {
    id: 'mtr',
    title: 'Military training routes',
    layerUrl: `${ADDS}/MTRSegment/FeatureServer/0`,
    outFields: ['IDENT', 'NAME', 'ROUTETYPE', 'MTR_TYPE', 'WIDTHLEFT', 'WIDTHRIGHT', 'LOWER_VAL', 'LOWER_UOM', 'LOWER_CODE', 'UPPER_VAL', 'UPPER_UOM', 'UPPER_CODE'],
    cycleDays: 56,
    homepage: 'https://adds-faa.opendata.arcgis.com/datasets/faa::military-training-routes',
  },
  airports: {
    id: 'airports',
    title: 'Airports, heliports and strips',
    layerUrl: `${ADDS}/US_Airport/FeatureServer/0`,
    outFields: ['IDENT', 'ICAO_ID', 'NAME', 'TYPE_CODE', 'SERVCITY', 'STATE', 'OPERSTATUS', 'PRIVATEUSE', 'IAPEXISTS', 'MIL_CODE', 'ELEVATION'],
    cycleDays: 56,
    homepage: 'https://adds-faa.opendata.arcgis.com/datasets/faa::airports',
  },
  uasfm: {
    id: 'uasfm',
    title: 'UAS Facility Map grid',
    layerUrl: `${ADDS}/FAA_UAS_FacilityMap_Data_V5/FeatureServer/0`,
    outFields: ['CEILING', 'UNIT', 'MAP_EFF', 'APT1_FAAID', 'APT1_NAME', 'AIRSPACE_1'],
    cycleDays: 56,
    homepage: 'https://udds-faa.opendata.arcgis.com',
  },
  obstacles: {
    id: 'obstacles',
    title: 'Obstacles (Digital Obstacle File)',
    layerUrl: `${ADDS}/Digital_Obstacle_File/FeatureServer/0`,
    outFields: ['OAS_Number', 'Type_Code', 'AGL', 'AMSL', 'Lighting', 'City', 'Verified'],
    cycleDays: 56,
    homepage: 'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dof/',
  },
};

export const TFR_WFS_URL =
  'https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&maxFeatures=1000&outputFormat=application/json&srsname=EPSG:4326';
export const TFR_LIST_URL = 'https://tfr.faa.gov/tfrapi/exportTfrList';
export const TFR_HOMEPAGE = 'https://tfr.faa.gov/tfr3/';

export const ELEVATION_URL = 'https://epqs.nationalmap.gov/v1/json';

/** Florida plus a margin, for the offline data pack. [w, s, e, n] */
export const FLORIDA_BBOX: [number, number, number, number] = [-88.0, 24.0, -79.5, 31.5];
