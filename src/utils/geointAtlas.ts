import type { RealTimeSatelliteFeedId } from './satelliteFeeds';

export type GeointLayerCategory =
  | 'satellite'
  | 'boundary'
  | 'terrain'
  | 'infrastructure'
  | 'maritime'
  | 'weather'
  | 'historical';

export interface GeointLayerMeta {
  id: string;
  name: string;
  category: GeointLayerCategory;
  provider: string;
  acquisitionDate: string;
  lastRefresh: string;
  resolution: string;
  license: string;
  limitations: string;
  defaultEnabled: boolean;
  satelliteFeedId?: RealTimeSatelliteFeedId;
}

export const GEOINT_LAYERS_CATALOG: GeointLayerMeta[] = [
  {
    id: 'layer-esri-imagery',
    name: 'Esri World Imagery (Maxar Mosaic)',
    category: 'satellite',
    provider: 'Esri / Maxar / Earthstar Geographics',
    acquisitionDate: '2024-2026 Mosaic',
    lastRefresh: 'Continuous Monthly',
    resolution: '0.3m - 0.5m (Sub-meter optical)',
    license: 'Esri Redistributable Basemap Terms (ArcGIS Online)',
    limitations: 'Varying cloud cover in tropical regions; optical daylight only.',
    defaultEnabled: true,
    satelliteFeedId: 'esri-world-imagery',
  },
  {
    id: 'layer-sentinel2',
    name: 'Sentinel-2 Cloudless Global Mosaic',
    category: 'satellite',
    provider: 'ESA / Copernicus / EOX',
    acquisitionDate: 'Annual 2024 Mosaic',
    lastRefresh: 'Annually Refreshed',
    resolution: '10m Multispectral',
    license: 'Creative Commons Attribution (CC BY 4.0)',
    limitations: 'Generalized cloudless mosaic; seasonal vegetation changes smoothed.',
    defaultEnabled: false,
    satelliteFeedId: 'eox-sentinel2-2024',
  },
  {
    id: 'layer-clarity-history',
    name: 'Esri Wayback Historical Archive (Clarity)',
    category: 'historical',
    provider: 'Esri Wayback Orthorectified Archive',
    acquisitionDate: 'Multiple Historical Passes (2018–2025)',
    lastRefresh: 'Archival Versioned',
    resolution: '0.5m - 1.0m Historical Ortho',
    license: 'Esri Wayback Terms',
    limitations: 'Historical snapshots reflect past state; not real-time telemetry.',
    defaultEnabled: false,
    satelliteFeedId: 'esri-clarity',
  },
  {
    id: 'layer-viirs-nightlights',
    name: 'VIIRS Black Marble Nightlights',
    category: 'satellite',
    provider: 'NASA Goddard Earth Sciences (GIBS)',
    acquisitionDate: 'Annual Composite 2016 / 2023',
    lastRefresh: 'Annual Update',
    resolution: '500m Nighttime Radiance',
    license: 'Public Domain (NASA US Government)',
    limitations: 'Moonlight and atmospheric scattering corrected; city-scale electricity proxy.',
    defaultEnabled: false,
    satelliteFeedId: 'nasa-black-marble',
  },
  {
    id: 'layer-viirs-thermal',
    name: 'VIIRS Thermal Anomalies & Wildfires',
    category: 'weather',
    provider: 'NASA FIRMS / SNPP',
    acquisitionDate: 'Daily Pass (Past 24-48 Hours)',
    lastRefresh: 'Every 3 Hours',
    resolution: '375m Thermal Pixel Footprint',
    license: 'Public Domain (NASA US Government)',
    limitations: 'Thermal proxy for high heat (fires, gas flares, industrial furnaces); sub-pixel sources may bloom.',
    defaultEnabled: false,
    satelliteFeedId: 'viirs-thermal',
  },
  {
    id: 'layer-esri-topo',
    name: 'Elevation Contours & Topography',
    category: 'terrain',
    provider: 'Esri / USGS / GEBCO',
    acquisitionDate: 'SRTM / 3DEP Digital Elevation Model',
    lastRefresh: 'Standard DEM Release',
    resolution: '30m - 90m Elevation Grid',
    license: 'Esri Basemap Terms',
    limitations: 'Topographic contour interpolation; local grading changes may not appear.',
    defaultEnabled: false,
    satelliteFeedId: 'esri-topo',
  },
  {
    id: 'layer-esri-ocean',
    name: 'Maritime Bathymetry & Chokepoints',
    category: 'maritime',
    provider: 'Esri Ocean / GEBCO Bathymetric Grid',
    acquisitionDate: 'GEBCO 2024 Grid',
    lastRefresh: 'Annual Grid Update',
    resolution: '15 arc-second Seafloor Grid',
    license: 'GEBCO Open Data Terms',
    limitations: 'Seafloor contours generalized for strategic maritime navigation.',
    defaultEnabled: false,
    satelliteFeedId: 'esri-ocean',
  },
];

export interface GeointMeasurement {
  type: 'distance' | 'area' | 'bearing';
  points: Array<{ lat: number; lng: number }>;
  resultLabel: string;
}

export function computeGeodesicDistanceKm(pts: Array<{ lat: number; lng: number }>): number {
  if (pts.length < 2) return 0;
  let totalKm = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const R = 6371; // Earth radius in km
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLng = ((b.lng - a.lng) * Math.PI) / 180;
    const lat1 = (a.lat * Math.PI) / 180;
    const lat2 = (b.lat * Math.PI) / 180;
    const sinDLat = Math.sin(dLat / 2);
    const sinDLng = Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng), Math.sqrt(1 - (sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng)));
    totalKm += R * c;
  }
  return totalKm;
}

export function exportMapToGeoJson(pins: any[], annotations: any[] = []): string {
  const features = [
    ...pins.map((p) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [p.lng, p.lat],
      },
      properties: {
        id: p.id,
        title: p.title,
        category: p.category,
        notes: p.notes,
        source: 'Meridian GEOINT Pin',
      },
    })),
    ...annotations.map((a) => ({
      type: 'Feature',
      geometry: {
        type: a.type || 'Point',
        coordinates: a.coordinates || [0, 0],
      },
      properties: {
        title: a.title,
        note: a.note,
        source: 'Meridian Map Annotation',
      },
    })),
  ];

  const fc = {
    type: 'FeatureCollection',
    features,
  };
  return JSON.stringify(fc, null, 2);
}
