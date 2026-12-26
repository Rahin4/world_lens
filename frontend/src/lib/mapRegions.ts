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
];

export function findRegion(id: string | null | undefined): MapRegion {
  return MAP_REGIONS.find((region) => region.id === id) ?? MAP_REGIONS[0];
}
