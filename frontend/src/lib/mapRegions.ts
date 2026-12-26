// Region maps: each region is a fixed starting view. The user can pan and zoom in,
// but zoom-out stops at these bounds, so the map never shrinks past its first view.

export interface MapRegion {
  id: string;
  label: string;
  shortLabel: string;
  lon: [number, number];
  lat: [number, number];
}

export const MAP_REGIONS: MapRegion[] = [
  { id: 'world', label: 'World', shortLabel: 'World', lon: [-180, 180], lat: [-58, 84] },
  { id: 'africa', label: 'Africa', shortLabel: 'Africa', lon: [-26, 57], lat: [-36, 38] },
  { id: 'asia', label: 'Asia', shortLabel: 'Asia', lon: [25, 180], lat: [-12, 78] },
  { id: 'europe', label: 'Europe', shortLabel: 'Europe', lon: [-25, 45], lat: [34, 72] },
  { id: 'north-america', label: 'North America', shortLabel: 'N. America', lon: [-170, -50], lat: [5, 75] },
  { id: 'south-america', label: 'South America', shortLabel: 'S. America', lon: [-85, -33], lat: [-57, 14] },
  { id: 'oceania', label: 'Oceania', shortLabel: 'Oceania', lon: [110, 180], lat: [-50, 10] },
  // Finer sub-regions
  { id: 'east-asia', label: 'East Asia', shortLabel: 'East Asia', lon: [73, 150], lat: [18, 54] },
  { id: 'south-asia', label: 'South Asia', shortLabel: 'South Asia', lon: [60, 98], lat: [5, 38] },
  { id: 'southeast-asia', label: 'Southeast Asia', shortLabel: 'SE Asia', lon: [92, 142], lat: [-12, 29] },
  { id: 'middle-east', label: 'Middle East', shortLabel: 'Middle East', lon: [25, 64], lat: [12, 43] },
  { id: 'central-asia', label: 'Central Asia', shortLabel: 'C. Asia', lon: [46, 88], lat: [35, 56] },
  { id: 'western-europe', label: 'Western Europe', shortLabel: 'W. Europe', lon: [-12, 16], lat: [35, 62] },
  { id: 'eastern-europe', label: 'Eastern Europe', shortLabel: 'E. Europe', lon: [14, 50], lat: [40, 72] },
  { id: 'north-africa', label: 'North Africa', shortLabel: 'N. Africa', lon: [-18, 38], lat: [15, 38] },
  { id: 'sub-saharan-africa', label: 'Sub-Saharan Africa', shortLabel: 'Sub-Saharan Africa', lon: [-20, 52], lat: [-36, 22] },
  { id: 'central-america', label: 'Central America & Caribbean', shortLabel: 'C. America', lon: [-120, -59], lat: [5, 33] },
  { id: 'nordics', label: 'Nordics & Baltics', shortLabel: 'Nordics', lon: [4, 32], lat: [53, 72] },
  { id: 'pacific-islands', label: 'Pacific Islands', shortLabel: 'Pacific', lon: [130, 180], lat: [-28, 12] },
];

export function findRegion(id: string | null | undefined): MapRegion {
  return MAP_REGIONS.find((region) => region.id === id) ?? MAP_REGIONS[0];
}
