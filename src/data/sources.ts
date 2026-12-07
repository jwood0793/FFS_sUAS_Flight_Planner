/**
 * FAA public data sources used by the airspace checks.
 *
 * ArcGIS layers come from the FAA Aeronautical Data Delivery Service (ADDS)
 * open data org, which republishes NASR data on the 28/56-day cycle:
 *   https://adds-faa.opendata.arcgis.com
 * UAS Facility Map grid comes from the FAA UAS Data Delivery System (UDDS),
 * the source CoW provision 23 names.
 * TFRs and military training routes are fetched by the GitHub Pages workflow
 * (scripts/fetch-data.mjs) and published next to the app as data/tfr.json and
 * data/mtr.json, because tfr.faa.gov blocks browser requests from other sites
 * and the ADDS MTR layer has no VR routes.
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
  /** Published by the deploy workflow next to the app (path under the app base). Takes the place of layerUrl. */
  staticPath?: string;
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
    layerUrl: '',
    staticPath: 'data/mtr.json',
    outFields: [],
    cycleDays: 28,
    homepage: 'https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/',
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

/** TFR areas, refreshed about every 15 minutes by the deploy workflow. */
export const TFR_DATA_PATH = 'data/tfr.json';
export const TFR_LIST_URL = 'https://tfr.faa.gov/tfrapi/exportTfrList';
export const TFR_HOMEPAGE = 'https://tfr.faa.gov/tfr3/';

export const ELEVATION_URL = 'https://epqs.nationalmap.gov/v1/json';

/** Florida plus a margin, for the offline data pack. [w, s, e, n] */
export const FLORIDA_BBOX: [number, number, number, number] = [-88.0, 24.0, -79.5, 31.5];

/** METARs and TAFs for Florida and neighbors, refreshed by the deploy workflow (aviationweather.gov blocks browser requests). */
export const WX_DATA_PATH = 'data/wx.json';
export const NWS_API = 'https://api.weather.gov';
export const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
export const SMOKE_IMAGE_SERVER = 'https://mapservices.weather.noaa.gov/raster/rest/services/air_quality/ndgd_smoke_sfc_1hr_avg_time/ImageServer';
